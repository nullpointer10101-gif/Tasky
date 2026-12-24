import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  ArrowLeft,
  Rocket,
  Loader2,
  Plus,
  X,
  Copy,
  Check,
  RefreshCw,
  ArrowUpRight,
  Flame,
  Users,
} from 'lucide-react';
import { useTonConnectUI, useTonAddress } from '@tonconnect/ui-react';
import Card from './Card';
import Button from './Button';
import { useToast } from '../App';
import {
  getCrashOverview,
  startCrashRound,
  cashoutCrashRound,
  autoVerifyDeposit,
} from '../api';
import triggerConfetti from '../confetti';

const GROWTH_RATE = 0.065;
const DEPOSIT_WALLET = 'UQA8f9SLFDfZy3-MbKJrA7cyDX_lea8E4aAm425WKkPVerc6';

export default function CrashGame({ telegramId, onExit, refreshUser }) {
  const { showToast } = useToast();
  const [tonConnectUI] = useTonConnectUI();
  const connectedWallet = useTonAddress();

  const [overview, setOverview] = useState(null);
  const [loading, setLoading] = useState(true);
  const [currency, setCurrency] = useState('DOGS');
  const [betAmount, setBetAmount] = useState('1000');
  const [autoCashout, setAutoCashout] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Smooth 60fps display state
  const [displayMult, setDisplayMult] = useState(1.0);
  const [countdownSec, setCountdownSec] = useState(0);

  // Deposit GRAM Modal state
  const [depositOpen, setDepositOpen] = useState(false);
  const [depositAmount, setDepositAmount] = useState('0.5');
  const [depositTxHash, setDepositTxHash] = useState('');
  const [verifyingDeposit, setVerifyingDeposit] = useState(false);
  const [copiedField, setCopiedField] = useState(null);

  const serverOffsetRef = useRef(0);
  const globalRoundRef = useRef(null);
  const myBetRef = useRef(null);
  const cashoutLockRef = useRef(false);
  const lastPhaseRef = useRef(null);

  const loadOverview = useCallback(async (silent = false) => {
    if (!telegramId) return;
    if (!silent) setLoading(true);
    try {
      const { data } = await getCrashOverview(telegramId);
      if (data?.success) {
        if (data.server_now) {
          serverOffsetRef.current = new Date(data.server_now).getTime() - Date.now();
        }
        globalRoundRef.current = data.global_round || null;
        myBetRef.current = data.my_active_bet || null;
        setOverview(data);

        const gStatus = data.global_round?.status;
        if (gStatus === 'crashed' && lastPhaseRef.current !== 'crashed') {
          lastPhaseRef.current = 'crashed';
          setDisplayMult(Number(data.global_round?.crash_point || 1.0));
        } else if (gStatus === 'betting') {
          lastPhaseRef.current = 'betting';
          setDisplayMult(1.0);
        } else if (gStatus === 'flying') {
          lastPhaseRef.current = 'flying';
        }
      }
    } catch (_) {
    } finally {
      if (!silent) setLoading(false);
    }
  }, [telegramId]);

  // Poll global round state every 650ms (fast during flight, seamless auto-loop)
  useEffect(() => {
    loadOverview(false);
    const interval = setInterval(() => {
      loadOverview(true);
    }, 650);
    return () => clearInterval(interval);
  }, [loadOverview]);

  // 60fps animation loop synced to server timestamps
  useEffect(() => {
    let rafId;
    const tick = () => {
      const g = globalRoundRef.current;
      if (g) {
        const serverNow = Date.now() + serverOffsetRef.current;
        if (g.status === 'betting') {
          const left = Math.max(0, (g.countdown_ms || 0) - 0);
          setCountdownSec(left / 1000);
          setDisplayMult(1.0);
        } else if (g.status === 'flying' && g.launched_at_ms) {
          const elapsedSec = Math.max(0, (serverNow - g.launched_at_ms) / 1000);
          const m = Math.max(1.0, Math.floor(Math.exp(GROWTH_RATE * elapsedSec) * 100) / 100);
          setDisplayMult(m);
        } else if (g.status === 'crashed') {
          setDisplayMult(Number(g.crash_point || 1.0));
        }
      }
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, []);

  const handleSelectCurrency = (curr) => {
    setCurrency(curr);
    setBetAmount(curr === 'DOGS' ? '1000' : '0.1');
  };

  const handlePlaceBet = async () => {
    if (!telegramId || submitting) return;
    const minBet = currency === 'DOGS'
      ? Number(overview?.limits?.min_dogs_bet ?? 1000)
      : Number(overview?.limits?.min_gram_bet ?? 0.1);
    const avail = currency === 'DOGS'
      ? Number(overview?.dogs_balance ?? 0)
      : Number(overview?.gram_balance ?? 0);

    const amt = parseFloat(betAmount);
    if (!Number.isFinite(amt) || amt < minBet) {
      return showToast(`Minimum bet is ${minBet} ${currency}`, 'error');
    }
    if (amt > avail) {
      if (currency === 'GRAM') {
        setDepositOpen(true);
      }
      return showToast(
        currency === 'GRAM'
          ? `Insufficient GRAM balance. Deposit GRAM to play!`
          : `Insufficient DOGS balance`,
        'error'
      );
    }

    const autoVal = autoCashout.trim() !== '' ? parseFloat(autoCashout) : null;
    if (autoVal !== null && (!Number.isFinite(autoVal) || autoVal < 1.05 || autoVal > 15)) {
      return showToast('Auto Cashout must be between 1.05x and 15.00x', 'error');
    }

    setSubmitting(true);
    try {
      const { data, error } = await startCrashRound(telegramId, currency, amt, autoVal);
      if (error || !data?.success) {
        showToast(error || 'Could not place bet', 'error');
        return;
      }
      showToast(data.message || 'Bet placed!', 'success');
      await loadOverview(true);
      refreshUser?.();
    } catch (_) {
      showToast('Network error placing bet', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCashout = async () => {
    const active = myBetRef.current;
    if (!active || cashoutLockRef.current || submitting) return;
    cashoutLockRef.current = true;
    setSubmitting(true);

    try {
      const { data, error } = await cashoutCrashRound(telegramId, active.round_token);
      if (error || !data?.success) {
        showToast(error || 'Cashout failed', 'error');
        return;
      }
      if (data.crashed) {
        showToast(`💥 Crashed at ${Number(data.crash_point || 1.0).toFixed(2)}x!`, 'error');
      } else {
        triggerConfetti({ particleCount: 80, spread: 70, origin: { y: 0.6 } });
        showToast(data.message || `Cashed out at ${Number(data.cashout_multiplier).toFixed(2)}x!`, 'success');
      }
      await loadOverview(true);
      refreshUser?.();
    } catch (_) {
      showToast('Network error during cashout', 'error');
    } finally {
      setSubmitting(false);
      cashoutLockRef.current = false;
    }
  };

  const copyText = (val, key) => {
    navigator.clipboard?.writeText(val);
    setCopiedField(key);
    showToast('Copied!', 'success');
    setTimeout(() => setCopiedField(null), 1800);
  };

  const handlePayDepositTon = async () => {
    const amt = parseFloat(depositAmount);
    if (!Number.isFinite(amt) || amt < 0.05) {
      return showToast('Enter at least 0.05 TON / GRAM', 'error');
    }
    const memo = `VERIFY_${telegramId}`;
    const nano = String(Math.round(amt * 1e9));

    try {
      if (connectedWallet && tonConnectUI) {
        await tonConnectUI.sendTransaction({
          validUntil: Math.floor(Date.now() / 1000) + 300,
          messages: [{ address: DEPOSIT_WALLET, amount: nano }],
        });
        showToast('Transfer sent! Click "Verify Deposit" in ~15 seconds.', 'success');
        return;
      }
    } catch (_) {}

    const url = `https://app.tonkeeper.com/transfer/${DEPOSIT_WALLET}?amount=${nano}&text=${encodeURIComponent(memo)}`;
    try {
      if (window.Telegram?.WebApp?.openLink) {
        window.Telegram.WebApp.openLink(url);
      } else {
        window.open(url, '_blank', 'noopener,noreferrer');
      }
    } catch (_) {
      window.open(url, '_blank', 'noopener,noreferrer');
    }
  };

  const handleVerifyDeposit = async () => {
    if (!telegramId || verifyingDeposit) return;
    setVerifyingDeposit(true);
    try {
      const { data, error } = await autoVerifyDeposit(telegramId, depositTxHash.trim(), 'general');
      if (error || !data?.success) {
        showToast(error || 'Deposit not detected yet. Wait 15–30s after sending.', 'error');
        return;
      }
      triggerConfetti({ particleCount: 90, spread: 70, origin: { y: 0.6 } });
      showToast(data.message || 'Deposit verified!', 'success');
      setDepositOpen(false);
      setDepositTxHash('');
      await loadOverview(true);
      refreshUser?.();
    } catch (_) {
      showToast('Failed to verify deposit', 'error');
    } finally {
      setVerifyingDeposit(false);
    }
  };

  const dogsBal = Number(overview?.dogs_balance ?? 0);
  const gramBal = Number(overview?.gram_balance ?? 0);
  const minDogs = Number(overview?.limits?.min_dogs_bet ?? 1000);
  const minGram = Number(overview?.limits?.min_gram_bet ?? 0.1);
  const gRound = overview?.global_round;
  const gStatus = gRound?.status || 'betting';
  const myBet = overview?.my_active_bet;
  const trends = overview?.trends || [];
  const liveBets = overview?.live_bets || [];

  // Rocket flight curve & tilt angle
  const progressNorm = gStatus === 'betting'
    ? 0
    : Math.min(1, Math.log(Math.max(1, displayMult)) / Math.log(4));
  const endX = 24 + progressNorm * 250;
  const endY = 138 - Math.pow(progressNorm, 1.35) * 108;
  const curvePath = `M 24 138 Q ${24 + progressNorm * 135} 138, ${endX} ${endY}`;
  const rocketAngle = gStatus === 'flying' ? -28 - progressNorm * 24 : gStatus === 'crashed' ? 35 : -20;

  const presets = currency === 'DOGS' ? ['1000', '2000', '5000', '10000'] : ['0.1', '0.25', '0.5', '1.0'];

  if (loading && !overview) {
    return (
      <div className="py-16 flex flex-col items-center justify-center gap-3">
        <Loader2 size={28} className="animate-spin text-warning" />
        <span className="text-xs font-mono text-ink-soft">Connecting to Live Rocket Arena...</span>
      </div>
    );
  }

  return (
    <div className="space-y-3.5">
      {/* Top Bar: Back + Balances + Deposit GRAM */}
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <button
          type="button"
          onClick={onExit}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-surface border border-border text-xs font-semibold text-ink-soft hover:text-ink"
        >
          <ArrowLeft size={14} /> Games
        </button>

        <div className="flex items-center gap-1.5 flex-wrap">
          <span className="px-2.5 py-1.5 rounded-xl bg-surface border border-border font-mono text-[11px] font-bold text-ink">
            🦴 {Math.floor(dogsBal).toLocaleString()}
          </span>
          <span className="px-2.5 py-1.5 rounded-xl bg-surface border border-emerald-500/30 font-mono text-[11px] font-bold text-emerald-400">
            💎 {gramBal.toFixed(3)}
          </span>
          <button
            type="button"
            onClick={() => setDepositOpen(true)}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-black font-mono text-[11px] font-extrabold shadow-sm transition-colors"
          >
            <Plus size={12} /> Deposit GRAM
          </button>
        </div>
      </div>

      {/* LIVE TRENDS BAR (Global Crash Multipliers) */}
      <div className="bg-surface border border-border rounded-2xl px-3 py-2 flex items-center gap-2">
        <span className="text-[10px] font-mono font-extrabold uppercase tracking-wider text-ink-soft shrink-0 flex items-center gap-1">
          <Flame size={12} className="text-warning" /> Trends
        </span>
        <div className="flex items-center gap-1.5 overflow-x-auto hide-scrollbar flex-1">
          {trends.length === 0 ? (
            <span className="text-[11px] font-mono text-ink-faint">Waiting for first round...</span>
          ) : (
            trends.map((tr, idx) => {
              const cp = Number(tr.crash_point || 1.0);
              const badgeCls =
                cp >= 3.0
                  ? 'bg-amber-500/20 text-amber-300 border-amber-500/40'
                  : cp >= 1.5
                  ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/35'
                  : 'bg-rose-500/15 text-rose-400 border-rose-500/30';
              return (
                <span
                  key={`${tr.round_number}_${idx}`}
                  className={`shrink-0 px-2 py-0.5 rounded-lg font-mono text-[11px] font-extrabold border ${badgeCls}`}
                >
                  {cp.toFixed(2)}x
                </span>
              );
            })
          )}
        </div>
      </div>

      {/* ROCKET SPACE ARENA */}
      <div
        className={`relative overflow-hidden rounded-3xl border p-4 sm:p-5 shadow-xl transition-colors ${
          gStatus === 'crashed'
            ? 'border-rose-500/60 bg-gradient-to-b from-rose-950/80 via-slate-950 to-slate-950'
            : gStatus === 'flying'
            ? 'border-emerald-500/45 bg-gradient-to-b from-indigo-950/80 via-slate-950 to-slate-950'
            : 'border-amber-500/40 bg-gradient-to-b from-slate-900 via-slate-950 to-slate-950'
        }`}
      >
        {/* Ambient Starfield */}
        <div className="absolute inset-0 pointer-events-none opacity-40">
          <span className="absolute top-6 left-10 w-1 h-1 bg-white rounded-full" />
          <span className="absolute top-12 right-14 w-1.5 h-1.5 bg-amber-300 rounded-full" />
          <span className="absolute top-24 left-1/3 w-1 h-1 bg-cyan-300 rounded-full" />
          <span className="absolute bottom-14 right-1/4 w-1 h-1 bg-white rounded-full" />
          <span className="absolute top-8 left-2/3 w-1 h-1 bg-purple-300 rounded-full" />
        </div>

        {/* Round Header */}
        <div className="relative z-10 flex items-center justify-between mb-1">
          <span className="font-mono text-[10px] font-bold text-slate-400">
            ROUND #{gRound?.round_number || '—'}
          </span>
          <span
            className={`font-mono text-[10px] font-extrabold px-2.5 py-0.5 rounded-full border ${
              gStatus === 'flying'
                ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                : gStatus === 'crashed'
                ? 'bg-rose-500/20 text-rose-300 border-rose-500/40'
                : 'bg-amber-500/20 text-amber-300 border-amber-500/40'
            }`}
          >
            {gStatus === 'flying'
              ? '🚀 IN FLIGHT'
              : gStatus === 'crashed'
              ? '💥 CRASHED'
              : `⏱️ BETTING ${countdownSec.toFixed(1)}s`}
          </span>
        </div>

        {/* Flight Graph + Animated Rocket */}
        <div className="relative h-44 w-full flex items-center justify-center">
          <svg viewBox="0 0 300 155" className="absolute inset-0 w-full h-full overflow-visible">
            <defs>
              <linearGradient id="rocketTrail" x1="0" y1="1" x2="1" y2="0">
                <stop offset="0%" stopColor="#f59e0b" stopOpacity="0.4" />
                <stop offset="100%" stopColor={gStatus === 'crashed' ? '#f43f5e' : '#34d399'} />
              </linearGradient>
              <linearGradient id="rocketArea" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={gStatus === 'crashed' ? '#f43f5e' : '#10b981'} stopOpacity="0.22" />
                <stop offset="100%" stopColor="#000000" stopOpacity="0" />
              </linearGradient>
            </defs>

            <line x1="20" y1="138" x2="285" y2="138" stroke="#ffffff" strokeOpacity="0.12" strokeWidth="1" />
            <line x1="24" y1="20" x2="24" y2="138" stroke="#ffffff" strokeOpacity="0.12" strokeWidth="1" />

            {gStatus !== 'betting' && (
              <>
                <path
                  d={`${curvePath} L ${endX} 138 Z`}
                  fill="url(#rocketArea)"
                />
                <path
                  d={curvePath}
                  fill="none"
                  stroke="url(#rocketTrail)"
                  strokeWidth="4.5"
                  strokeLinecap="round"
                />
                {/* Rocket / Explosion Marker */}
                <g transform={`translate(${endX}, ${endY}) rotate(${rocketAngle})`}>
                  {gStatus === 'crashed' ? (
                    <text x="-12" y="8" fontSize="22">💥</text>
                  ) : (
                    <>
                      <circle cx="-6" cy="4" r="6" fill="#f59e0b" opacity="0.45" />
                      <text x="-11" y="7" fontSize="22">🚀</text>
                    </>
                  )}
                </g>
              </>
            )}
          </svg>

          {/* Center Multiplier / Countdown */}
          <div className="relative z-10 text-center">
            {gStatus === 'betting' ? (
              <div className="space-y-1.5">
                <p className="font-mono text-[11px] font-bold uppercase tracking-widest text-amber-300">
                  Next Rocket Launching
                </p>
                <div className="font-mono text-4xl font-black text-white tabular-nums">
                  {countdownSec.toFixed(1)}s
                </div>
                <div className="w-40 h-1.5 bg-slate-800 rounded-full overflow-hidden mx-auto">
                  <div
                    className="h-full bg-amber-400 transition-all duration-150"
                    style={{
                      width: `${Math.min(100, Math.max(0, (countdownSec / 9) * 100))}%`,
                    }}
                  />
                </div>
              </div>
            ) : (
              <div>
                <div
                  className={`font-mono text-5xl font-black tracking-tight tabular-nums drop-shadow ${
                    gStatus === 'crashed' ? 'text-rose-400' : 'text-emerald-300'
                  }`}
                >
                  {displayMult.toFixed(2)}x
                </div>
                {gStatus === 'crashed' && (
                  <p className="font-mono text-xs font-extrabold text-rose-300 mt-1">
                    CRASHED AT {Number(gRound?.crash_point || displayMult).toFixed(2)}x
                  </p>
                )}
                {gStatus === 'flying' && myBet && myBet.status === 'running' && (
                  <p className="font-mono text-xs font-bold text-amber-300 mt-1 tabular-nums">
                    Win: {(myBet.bet_amount * displayMult).toFixed(myBet.currency === 'GRAM' ? 4 : 0)} {myBet.currency}
                  </p>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* BETTING CONTROLS */}
      <Card padding="p-4" className="space-y-3.5 rounded-3xl">
        {/* Currency Switcher */}
        <div className="grid grid-cols-2 gap-2 p-1 rounded-2xl bg-surface-soft border border-border">
          <button
            type="button"
            onClick={() => handleSelectCurrency('DOGS')}
            className={`py-2 px-3 rounded-xl text-xs font-bold transition-all ${
              currency === 'DOGS' ? 'bg-warning text-black shadow-sm' : 'text-ink-soft hover:text-ink'
            }`}
          >
            🦴 DOGS (Min {minDogs.toLocaleString()})
          </button>
          <button
            type="button"
            onClick={() => handleSelectCurrency('GRAM')}
            className={`py-2 px-3 rounded-xl text-xs font-bold transition-all ${
              currency === 'GRAM' ? 'bg-emerald-500 text-black shadow-sm' : 'text-ink-soft hover:text-ink'
            }`}
          >
            💎 GRAM (Min {minGram})
          </button>
        </div>

        {/* Bet & Auto Cashout Inputs */}
        <div className="grid grid-cols-2 gap-2.5">
          <div>
            <label className="block text-[10px] font-bold uppercase text-ink-soft mb-1">
              Bet ({currency})
            </label>
            <input
              type="number"
              step={currency === 'GRAM' ? '0.05' : '100'}
              min={currency === 'GRAM' ? minGram : minDogs}
              value={betAmount}
              onChange={(e) => setBetAmount(e.target.value)}
              className="w-full bg-surface-soft border border-border rounded-xl px-3 py-2 text-sm font-mono font-bold text-ink focus:outline-none focus:border-brand"
            />
          </div>
          <div>
            <label className="block text-[10px] font-bold uppercase text-ink-soft mb-1">
              Auto Cashout (x)
            </label>
            <input
              type="number"
              step="0.05"
              min="1.05"
              max="15"
              value={autoCashout}
              onChange={(e) => setAutoCashout(e.target.value)}
              placeholder="Manual"
              className="w-full bg-surface-soft border border-border rounded-xl px-3 py-2 text-sm font-mono font-bold text-ink placeholder:text-ink-faint focus:outline-none focus:border-brand"
            />
          </div>
        </div>

        {/* Quick Stake Presets */}
        <div className="grid grid-cols-4 gap-2">
          {presets.map((p) => (
            <button
              key={p}
              type="button"
              onClick={() => setBetAmount(p)}
              className="py-1.5 rounded-xl bg-surface-soft hover:bg-surface-hover border border-border text-xs font-mono font-bold text-ink"
            >
              {currency === 'DOGS' ? `${Number(p) / 1000}K` : p}
            </button>
          ))}
        </div>

        {/* Smart Primary Action Button */}
        {myBet && myBet.status === 'running' && gStatus === 'flying' ? (
          <Button
            variant="emerald"
            onClick={handleCashout}
            disabled={submitting}
            className="w-full py-3.5 text-sm font-black shadow-lg"
          >
            {submitting ? (
              <Loader2 size={17} className="animate-spin" />
            ) : (
              <>
                ⚡ CASHOUT {(myBet.bet_amount * displayMult).toFixed(myBet.currency === 'GRAM' ? 4 : 0)} {myBet.currency} ({displayMult.toFixed(2)}x)
              </>
            )}
          </Button>
        ) : myBet ? (
          <div className="w-full py-3 px-4 rounded-2xl bg-emerald-500/15 border border-emerald-500/35 text-center font-mono text-xs font-extrabold text-emerald-400">
            ✅ Bet Placed: {myBet.bet_amount} {myBet.currency}
            {myBet.auto_cashout ? ` · Auto @ ${myBet.auto_cashout}x` : ''}
            {myBet.is_next_round ? ' (Queued for Next Round)' : ' (Launching...)'}
          </div>
        ) : (
          <Button
            variant="primary"
            onClick={handlePlaceBet}
            disabled={submitting}
            className="w-full py-3.5 text-sm font-black shadow-lg"
          >
            {submitting ? (
              <Loader2 size={17} className="animate-spin" />
            ) : (
              <>
                <Rocket size={17} />
                {gStatus === 'flying'
                  ? `BET NEXT ROUND (${betAmount || 0} ${currency})`
                  : `PLACE BET (${betAmount || 0} ${currency})`}
              </>
            )}
          </Button>
        )}
      </Card>

      {/* LIVE BETS & CASHOUTS FEED */}
      <Card padding="p-4" className="space-y-2.5 rounded-3xl">
        <div className="flex items-center justify-between">
          <span className="text-xs font-bold text-ink flex items-center gap-1.5">
            <Users size={14} className="text-brand-ink" /> Live Round Bets ({liveBets.length})
          </span>
          <span className="text-[10px] font-mono text-ink-soft">Auto-updates live</span>
        </div>

        <div className="space-y-1.5 max-h-48 overflow-y-auto pr-1">
          {liveBets.map((b) => (
            <div
              key={b.id}
              className={`flex items-center justify-between px-3 py-2 rounded-xl border text-xs font-mono ${
                b.is_me
                  ? 'bg-brand-soft border-brand/40'
                  : b.status === 'cashed_out'
                  ? 'bg-emerald-500/10 border-emerald-500/25'
                  : b.status === 'crashed'
                  ? 'bg-rose-500/10 border-rose-500/20 opacity-75'
                  : 'bg-surface-soft border-border'
              }`}
            >
              <div className="flex items-center gap-2 min-w-0">
                <span className="font-bold text-ink truncate max-w-[110px]">
                  {b.is_me ? `${b.player} (You)` : b.player}
                </span>
                <span className="text-[11px] text-ink-soft">
                  {b.bet_amount} {b.currency}
                </span>
              </div>
              <div>
                {b.status === 'cashed_out' ? (
                  <span className="text-emerald-400 font-extrabold">
                    +{b.payout_amount} {b.currency} ({Number(b.cashout_multiplier).toFixed(2)}x)
                  </span>
                ) : b.status === 'crashed' ? (
                  <span className="text-rose-400 font-bold">💥 Lost</span>
                ) : (
                  <span className="text-amber-400 font-bold">🚀 Flying</span>
                )}
              </div>
            </div>
          ))}
        </div>
      </Card>

      {/* DEPOSIT GRAM MODAL */}
      {depositOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setDepositOpen(false)}
        >
          <div
            className="w-full max-w-sm bg-surface border border-emerald-500/35 rounded-3xl p-5 space-y-4 shadow-2xl relative"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => setDepositOpen(false)}
              className="absolute top-4 right-4 w-8 h-8 rounded-xl bg-surface-soft flex items-center justify-center text-ink-soft hover:text-ink"
            >
              <X size={16} />
            </button>

            <div>
              <span className="font-mono text-[10px] font-bold uppercase text-emerald-400">
                Instant Blockchain Credit
              </span>
              <h3 className="text-base font-bold text-ink mt-0.5">💎 Deposit GRAM to Play</h3>
              <p className="text-[11px] text-ink-soft mt-1">
                Send TON or GRAM Jetton to the deposit address with your required memo, then tap Verify.
              </p>
            </div>

            <div className="space-y-2">
              <label className="block text-[10px] font-bold uppercase text-ink-soft">
                Amount (GRAM / TON)
              </label>
              <div className="grid grid-cols-4 gap-1.5">
                {['0.1', '0.5', '1.0', '2.5'].map((v) => (
                  <button
                    key={v}
                    type="button"
                    onClick={() => setDepositAmount(v)}
                    className={`py-1.5 rounded-xl font-mono text-xs font-bold border ${
                      depositAmount === v
                        ? 'bg-emerald-500 text-black border-emerald-400'
                        : 'bg-surface-soft text-ink border-border'
                    }`}
                  >
                    {v}
                  </button>
                ))}
              </div>
              <input
                type="number"
                step="0.05"
                min="0.05"
                value={depositAmount}
                onChange={(e) => setDepositAmount(e.target.value)}
                className="w-full bg-surface-soft border border-border rounded-xl px-3 py-2 text-sm font-mono font-bold text-ink"
              />
            </div>

            <div className="bg-surface-soft border border-border rounded-2xl p-3 space-y-1.5">
              <div className="flex justify-between items-center">
                <span className="font-mono text-[10px] font-bold uppercase text-ink-soft">Deposit Address</span>
                <button
                  type="button"
                  onClick={() => copyText(DEPOSIT_WALLET, 'addr')}
                  className="text-[11px] font-bold text-brand-ink flex items-center gap-1"
                >
                  {copiedField === 'addr' ? <Check size={12} /> : <Copy size={12} />} Copy
                </button>
              </div>
              <div className="font-mono text-[10.5px] text-ink break-all select-all">{DEPOSIT_WALLET}</div>
            </div>

            <div className="bg-surface-soft border border-border rounded-2xl p-3 space-y-1.5">
              <div className="flex justify-between items-center">
                <span className="font-mono text-[10px] font-bold uppercase text-warning">Required Memo</span>
                <button
                  type="button"
                  onClick={() => copyText(`VERIFY_${telegramId}`, 'memo')}
                  className="text-[11px] font-bold text-warning flex items-center gap-1"
                >
                  {copiedField === 'memo' ? <Check size={12} /> : <Copy size={12} />} Copy
                </button>
              </div>
              <div className="font-mono text-xs font-bold text-warning select-all">
                VERIFY_{telegramId}
              </div>
            </div>

            <input
              type="text"
              value={depositTxHash}
              onChange={(e) => setDepositTxHash(e.target.value)}
              placeholder="Optional: Paste TX hash if memo was omitted"
              className="w-full bg-surface-soft border border-border rounded-xl px-3 py-2 text-xs font-mono text-ink placeholder:text-ink-faint"
            />

            <div className="space-y-2">
              <Button variant="primary" className="w-full" onClick={handlePayDepositTon}>
                Pay {depositAmount || '0.5'} via Wallet <ArrowUpRight size={14} />
              </Button>
              <Button
                variant="emerald"
                className="w-full"
                onClick={handleVerifyDeposit}
                disabled={verifyingDeposit}
              >
                {verifyingDeposit ? (
                  <>
                    <Loader2 size={14} className="animate-spin" /> Checking TON Blockchain...
                  </>
                ) : (
                  <>
                    <RefreshCw size={14} /> I Have Deposited — Verify
                  </>
                )}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
