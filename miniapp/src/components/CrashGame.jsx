import React, { useState, useEffect, useRef, useCallback } from 'react';
import { ArrowLeft, Rocket, Flame, RefreshCw, Loader2, ShieldAlert } from 'lucide-react';
import Card from './Card';
import Button from './Button';
import { useToast } from '../App';
import {
  getCrashOverview,
  startCrashRound,
  cashoutCrashRound,
  checkCrashRound,
} from '../api';
import triggerConfetti from '../confetti';

const GROWTH_RATE = 0.065;

export default function CrashGame({ telegramId, onExit, refreshUser, muted }) {
  const { showToast } = useToast();

  const [overview, setOverview] = useState(null);
  const [loading, setLoading] = useState(true);
  const [currency, setCurrency] = useState('DOGS'); // 'DOGS' | 'GRAM'
  const [betAmount, setBetAmount] = useState('1000');
  const [autoCashout, setAutoCashout] = useState('');

  // Round state: 'idle' | 'flying' | 'cashed_out' | 'crashed'
  const [phase, setPhase] = useState('idle');
  const [liveMult, setLiveMult] = useState(1.0);
  const [resultInfo, setResultInfo] = useState(null);
  const [submitting, setSubmitting] = useState(false);

  const roundRef = useRef(null);
  const rafRef = useRef(null);
  const cashoutLockRef = useRef(false);
  const checkTimerRef = useRef(null);

  const loadOverview = useCallback(async (silent = false) => {
    if (!telegramId) return;
    if (!silent) setLoading(true);
    try {
      const { data } = await getCrashOverview(telegramId);
      if (data?.success) {
        setOverview(data);
      }
    } catch (_) {
    } finally {
      if (!silent) setLoading(false);
    }
  }, [telegramId]);

  useEffect(() => {
    loadOverview(false);
    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      if (checkTimerRef.current) clearTimeout(checkTimerRef.current);
    };
  }, [loadOverview]);

  // Switch default bet amount when toggling DOGS <-> GRAM
  const handleSelectCurrency = (curr) => {
    if (phase === 'flying') return;
    setCurrency(curr);
    setBetAmount(curr === 'DOGS' ? '1000' : '0.1');
  };

  const handleCashout = useCallback(async (isAuto = false) => {
    const active = roundRef.current;
    if (!active || cashoutLockRef.current) return;
    cashoutLockRef.current = true;
    setSubmitting(true);

    try {
      const { data, error } = await cashoutCrashRound(telegramId, active.round_token);
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      if (checkTimerRef.current) clearTimeout(checkTimerRef.current);

      if (error || !data?.success) {
        showToast(error || 'Cashout failed', 'error');
        setPhase('idle');
        roundRef.current = null;
        return;
      }

      if (data.crashed) {
        setPhase('crashed');
        setLiveMult(Number(data.crash_point || 1.0));
        setResultInfo({
          crashed: true,
          crash_point: Number(data.crash_point || 1.0),
          currency: active.currency,
          bet_amount: active.bet_amount,
        });
        showToast(`💥 Crashed at ${Number(data.crash_point || 1.0).toFixed(2)}x!`, 'error');
      } else {
        const cm = Number(data.cashout_multiplier || liveMult);
        setPhase('cashed_out');
        setLiveMult(cm);
        setResultInfo({
          crashed: false,
          cashout_multiplier: cm,
          payout_amount: Number(data.payout_amount || 0),
          profit: Number(data.profit || 0),
          currency: active.currency,
          bet_amount: active.bet_amount,
        });
        triggerConfetti({ particleCount: 80, spread: 70, origin: { y: 0.6 } });
        showToast(
          data.message || `${isAuto ? '⚡ Auto ' : ''}Cashed out at ${cm.toFixed(2)}x!`,
          'success'
        );
      }

      roundRef.current = null;
      await loadOverview(true);
      refreshUser?.();
    } catch (_) {
      showToast('Network error during cashout', 'error');
    } finally {
      setSubmitting(false);
      cashoutLockRef.current = false;
    }
  }, [telegramId, liveMult, loadOverview, refreshUser, showToast]);

  const handleServerCrashCheck = useCallback(async () => {
    const active = roundRef.current;
    if (!active || cashoutLockRef.current) return;
    try {
      const { data } = await checkCrashRound(telegramId, active.round_token);
      if (data?.crashed) {
        if (rafRef.current) cancelAnimationFrame(rafRef.current);
        setPhase('crashed');
        setLiveMult(Number(data.crash_point || 1.0));
        setResultInfo({
          crashed: true,
          crash_point: Number(data.crash_point || 1.0),
          currency: active.currency,
          bet_amount: active.bet_amount,
        });
        roundRef.current = null;
        showToast(`💥 Rocket crashed at ${Number(data.crash_point || 1.0).toFixed(2)}x!`, 'error');
        await loadOverview(true);
        refreshUser?.();
      } else if (data?.status === 'running' && roundRef.current?.round_token === active.round_token) {
        checkTimerRef.current = setTimeout(handleServerCrashCheck, 500);
      }
    } catch (_) {}
  }, [telegramId, loadOverview, refreshUser, showToast]);

  const handleStart = async () => {
    if (!telegramId || phase === 'flying' || submitting) return;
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
      return showToast(`Insufficient ${currency} balance`, 'error');
    }

    const autoVal = autoCashout.trim() !== '' ? parseFloat(autoCashout) : null;
    if (autoVal !== null && (!Number.isFinite(autoVal) || autoVal < 1.05 || autoVal > 15)) {
      return showToast('Auto Cashout must be between 1.05x and 15.00x', 'error');
    }

    setSubmitting(true);
    setResultInfo(null);
    cashoutLockRef.current = false;

    try {
      const { data, error } = await startCrashRound(telegramId, currency, amt, autoVal);
      if (error || !data?.success) {
        showToast(error || 'Could not start round', 'error');
        return;
      }

      const startMs = Date.now();
      const maxMs = Number(data.expected_max_ms || 1500);
      const rate = Number(data.growth_rate || GROWTH_RATE);

      roundRef.current = {
        round_token: data.round_token,
        currency,
        bet_amount: amt,
        auto_cashout: autoVal,
        startMs,
        maxMs,
      };

      setOverview((prev) =>
        prev
          ? {
              ...prev,
              dogs_balance: data.dogs_balance,
              gram_balance: data.gram_balance,
            }
          : prev
      );
      setPhase('flying');
      setLiveMult(1.0);

      // Schedule server crash verification right when expected_max_ms elapses
      if (checkTimerRef.current) clearTimeout(checkTimerRef.current);
      checkTimerRef.current = setTimeout(handleServerCrashCheck, Math.max(250, maxMs + 60));

      const tick = () => {
        const active = roundRef.current;
        if (!active) return;
        const elapsed = Date.now() - active.startMs;

        if (elapsed >= active.maxMs) {
          // Stop visual climb right at crash threshold & let server /check confirm
          const crashMult = Math.floor(Math.exp(rate * (active.maxMs / 1000)) * 100) / 100;
          setLiveMult(Math.max(1.0, crashMult));
          return;
        }

        const currentMult = Math.max(1.0, Math.floor(Math.exp(rate * (elapsed / 1000)) * 100) / 100);
        setLiveMult(currentMult);

        if (active.auto_cashout && currentMult >= active.auto_cashout && !cashoutLockRef.current) {
          handleCashout(true);
          return;
        }

        rafRef.current = requestAnimationFrame(tick);
      };

      rafRef.current = requestAnimationFrame(tick);
    } catch (_) {
      showToast('Network error starting round', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const dogsBal = Number(overview?.dogs_balance ?? 0);
  const gramBal = Number(overview?.gram_balance ?? 0);
  const minDogs = Number(overview?.limits?.min_dogs_bet ?? 1000);
  const minGram = Number(overview?.limits?.min_gram_bet ?? 0.1);
  const recentRounds = overview?.recent_rounds || [];

  // SVG curve coordinates
  const progressNorm = Math.min(1, Math.log(Math.max(1, liveMult)) / Math.log(4));
  const endX = 20 + progressNorm * 260;
  const endY = 135 - Math.pow(progressNorm, 1.35) * 110;
  const curvePath = `M 20 135 Q ${20 + progressNorm * 140} 135, ${endX} ${endY}`;

  const presets = currency === 'DOGS' ? ['1000', '2000', '5000', '10000'] : ['0.1', '0.25', '0.5', '1.0'];

  if (loading && !overview) {
    return (
      <div className="py-16 flex flex-col items-center justify-center gap-3">
        <Loader2 size={28} className="animate-spin text-warning" />
        <span className="text-xs font-mono text-ink-soft">Loading To The Moon...</span>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Top Bar */}
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={onExit}
          disabled={phase === 'flying'}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-surface border border-border text-xs font-semibold text-ink-soft hover:text-ink disabled:opacity-40"
        >
          <ArrowLeft size={14} /> Back to Games
        </button>
        <div className="flex items-center gap-2">
          <span className="px-2.5 py-1 rounded-xl bg-surface border border-border font-mono text-[11px] font-bold text-ink">
            🦴 {Math.floor(dogsBal).toLocaleString()}
          </span>
          <span className="px-2.5 py-1 rounded-xl bg-surface border border-border font-mono text-[11px] font-bold text-success">
            💎 {gramBal.toFixed(3)}
          </span>
        </div>
      </div>

      {/* Recent Crash Multipliers Strip */}
      {recentRounds.length > 0 && (
        <div className="flex items-center gap-1.5 overflow-x-auto pb-1 hide-scrollbar">
          {recentRounds.map((r) => {
            const val = r.status === 'cashed_out' ? Number(r.cashout_multiplier) : Number(r.crash_point);
            const isWin = r.status === 'cashed_out';
            return (
              <span
                key={r.id}
                className={`shrink-0 px-2.5 py-1 rounded-full font-mono text-[10.5px] font-extrabold border ${
                  isWin
                    ? 'bg-success-soft text-success border-success/30'
                    : val >= 2
                    ? 'bg-amber-500/15 text-warning border-warning/30'
                    : 'bg-danger/10 text-danger border-danger/25'
                }`}
              >
                {val.toFixed(2)}x
              </span>
            );
          })}
        </div>
      )}

      {/* Main Rocket Arena */}
      <Card
        padding="p-5"
        className={`relative overflow-hidden rounded-3xl border ${
          phase === 'crashed'
            ? 'border-danger/50 bg-gradient-to-b from-danger/10 via-surface to-surface'
            : phase === 'cashed_out'
            ? 'border-success/50 bg-gradient-to-b from-success/10 via-surface to-surface'
            : 'border-warning/35 bg-gradient-to-b from-slate-950 via-surface to-surface'
        }`}
      >
        <div className="flex items-center justify-between mb-2">
          <div className="flex items-center gap-2">
            <Rocket size={16} className="text-warning" />
            <span className="font-display font-bold text-sm text-ink">To The Moon</span>
          </div>
          <span className="font-mono text-[10px] font-bold px-2 py-0.5 rounded-full bg-surface-soft border border-border text-ink-soft">
            {phase === 'flying' ? '🟢 FLYING' : phase === 'crashed' ? '💥 CRASHED' : phase === 'cashed_out' ? '✅ CASHED OUT' : '🚀 READY'}
          </span>
        </div>

        {/* Live Curve + Center Multiplier */}
        <div className="relative h-40 w-full flex items-center justify-center">
          <svg viewBox="0 0 300 150" className="absolute inset-0 w-full h-full overflow-visible">
            <defs>
              <linearGradient id="crashStroke" x1="0" y1="1" x2="1" y2="0">
                <stop offset="0%" stopColor="#f59e0b" />
                <stop offset="100%" stopColor={phase === 'crashed' ? '#ef4444' : '#10b981'} />
              </linearGradient>
            </defs>
            <line x1="20" y1="135" x2="285" y2="135" stroke="currentColor" strokeOpacity="0.1" strokeWidth="1" />
            <path
              d={curvePath}
              fill="none"
              stroke="url(#crashStroke)"
              strokeWidth="4"
              strokeLinecap="round"
            />
            <circle
              cx={endX}
              cy={endY}
              r="5"
              fill={phase === 'crashed' ? '#ef4444' : '#fbbf24'}
            />
          </svg>

          <div className="relative z-10 text-center">
            <div
              className={`font-mono text-4xl sm:text-5xl font-black tracking-tight tabular-nums ${
                phase === 'crashed'
                  ? 'text-danger'
                  : phase === 'cashed_out'
                  ? 'text-success'
                  : 'text-ink'
              }`}
            >
              {liveMult.toFixed(2)}x
            </div>
            {phase === 'flying' && roundRef.current && (
              <p className="font-mono text-xs font-bold text-success mt-1 tabular-nums">
                Est. Payout: {(roundRef.current.bet_amount * liveMult).toFixed(currency === 'GRAM' ? 4 : 0)} {currency}
              </p>
            )}
            {resultInfo && (
              <p className={`font-mono text-xs font-bold mt-1 ${resultInfo.crashed ? 'text-danger' : 'text-success'}`}>
                {resultInfo.crashed
                  ? `Lost ${resultInfo.bet_amount} ${resultInfo.currency}`
                  : `Won +${resultInfo.profit.toFixed(resultInfo.currency === 'GRAM' ? 4 : 0)} ${resultInfo.currency}!`}
              </p>
            )}
          </div>
        </div>
      </Card>

      {/* Controls */}
      <Card padding="p-4 sm:p-5" className="space-y-4 rounded-3xl">
        {/* Currency Switcher */}
        <div className="grid grid-cols-2 gap-2 p-1 rounded-2xl bg-surface-soft border border-border">
          <button
            type="button"
            disabled={phase === 'flying'}
            onClick={() => handleSelectCurrency('DOGS')}
            className={`py-2 px-3 rounded-xl text-xs font-bold transition-all ${
              currency === 'DOGS'
                ? 'bg-warning text-black shadow-sm'
                : 'text-ink-soft hover:text-ink'
            }`}
          >
            🦴 DOGS (Min {minDogs.toLocaleString()})
          </button>
          <button
            type="button"
            disabled={phase === 'flying'}
            onClick={() => handleSelectCurrency('GRAM')}
            className={`py-2 px-3 rounded-xl text-xs font-bold transition-all ${
              currency === 'GRAM'
                ? 'bg-emerald-500 text-black shadow-sm'
                : 'text-ink-soft hover:text-ink'
            }`}
          >
            💎 GRAM (Min {minGram})
          </button>
        </div>

        {/* Bet Amount + Auto Cashout */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-[10px] font-bold uppercase text-ink-soft mb-1">
              Stake ({currency})
            </label>
            <input
              type="number"
              step={currency === 'GRAM' ? '0.05' : '100'}
              min={currency === 'GRAM' ? minGram : minDogs}
              disabled={phase === 'flying'}
              value={betAmount}
              onChange={(e) => setBetAmount(e.target.value)}
              className="w-full bg-surface-soft border border-border rounded-xl px-3.5 py-2.5 text-sm font-mono font-bold text-ink focus:outline-none focus:border-brand"
            />
          </div>
          <div>
            <label className="block text-[10px] font-bold uppercase text-ink-soft mb-1">
              Auto Cashout (Optional, e.g. 1.50x)
            </label>
            <input
              type="number"
              step="0.05"
              min="1.05"
              max="15"
              disabled={phase === 'flying'}
              value={autoCashout}
              onChange={(e) => setAutoCashout(e.target.value)}
              placeholder="Manual"
              className="w-full bg-surface-soft border border-border rounded-xl px-3.5 py-2.5 text-sm font-mono font-bold text-ink placeholder:text-ink-faint focus:outline-none focus:border-brand"
            />
          </div>
        </div>

        {/* Quick Stake Presets */}
        <div className="grid grid-cols-4 gap-2">
          {presets.map((p) => (
            <button
              key={p}
              type="button"
              disabled={phase === 'flying'}
              onClick={() => setBetAmount(p)}
              className="py-1.5 rounded-xl bg-surface-soft hover:bg-surface-hover border border-border text-xs font-mono font-bold text-ink disabled:opacity-40"
            >
              {currency === 'DOGS' ? `${Number(p) >= 1000 ? `${Number(p) / 1000}K` : p}` : p}
            </button>
          ))}
        </div>

        {/* Main Action Button */}
        {phase === 'flying' ? (
          <Button
            variant="emerald"
            onClick={() => handleCashout(false)}
            disabled={submitting}
            className="w-full py-3.5 text-base font-black shadow-lg"
          >
            {submitting ? (
              <Loader2 size={18} className="animate-spin" />
            ) : (
              <>
                ⚡ CASHOUT {( (roundRef.current?.bet_amount || 0) * liveMult ).toFixed(currency === 'GRAM' ? 4 : 0)} {currency} ({liveMult.toFixed(2)}x)
              </>
            )}
          </Button>
        ) : (
          <Button
            variant="primary"
            onClick={handleStart}
            disabled={submitting}
            className="w-full py-3.5 text-base font-black shadow-lg"
          >
            {submitting ? (
              <Loader2 size={18} className="animate-spin" />
            ) : (
              <>
                <Rocket size={18} /> LAUNCH ROCKET ({betAmount || 0} {currency})
              </>
            )}
          </Button>
        )}

        <p className="text-[10.5px] text-ink-faint text-center">
          Min bet: {minDogs.toLocaleString()} DOGS or {minGram} GRAM · Cash out before the rocket crashes!
        </p>
      </Card>
    </div>
  );
}
