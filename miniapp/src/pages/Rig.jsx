import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Gem,
  Zap,
  Info,
  ChevronDown,
  ChevronUp,
  CheckCircle2,
  Cpu,
  Crown,
  HelpCircle,
  X,
  Lock,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import Card from '../components/Card';
import Button from '../components/Button';
import { useToast } from '../App';
import { getMiningStatus, startMiningSession, claimMiningSession, getMiningLevels, getMachines, markMachineSeen } from '../api';
import { useTonConnectUI, useTonAddress } from '@tonconnect/ui-react';
import triggerConfetti from '../confetti';
import CyberMiningCore from '../components/CyberMiningCore';
import { showMiniAdsInterstitial } from '../adUtils';

const getRarityConfig = (rarity) => {
  switch (rarity) {
    case 'rare':
      return { color: 'text-sky', border: 'border-sky/35', bg: 'bg-sky/10', Icon: Zap };
    case 'epic':
      return { color: 'text-brand-ink', border: 'border-brand/35', bg: 'bg-brand-soft', Icon: Gem };
    case 'legendary':
      return { color: 'text-warning', border: 'border-warning/40', bg: 'bg-warning-soft', Icon: Crown };
    default:
      return { color: 'text-ink-soft', border: 'border-border', bg: 'bg-surface-soft', Icon: Cpu };
  }
};

export default function Rig({ user, refreshUser }) {
  const [status, setStatus] = useState(null);
  const [levelsData, setLevelsData] = useState(null);
  const [machinesData, setMachinesData] = useState(null);
  const [activeSession, setActiveSession] = useState(null);
  const [liveEarnings, setLiveEarnings] = useState(0);
  const [timeLeft, setTimeLeft] = useState('');
  const [actionLoading, setActionLoading] = useState(false);
  const [tiersExpanded, setTiersExpanded] = useState(false);
  const [selectedMachine, setSelectedMachine] = useState(null);
  const [revealQueue, setRevealQueue] = useState([]);
  const [shakingId, setShakingId] = useState(null);

  const { showToast } = useToast();
  const [tonConnectUI] = useTonConnectUI();
  const walletAddress = useTonAddress();

  const fetchStatus = async (_showLoad = true, isMounted = { current: true }) => {
    try {
      const [statusRes, levelsRes, machinesRes] = await Promise.all([
        getMiningStatus(user?.telegram_id || '123456'),
        getMiningLevels(),
        getMachines(user?.telegram_id || '123456'),
      ]);

      if (!isMounted.current) return;

      if (statusRes.data) {
        setStatus(statusRes.data);
        setActiveSession(statusRes.data.active_session);
        if (statusRes.data.active_session?.is_ready_to_claim) {
          setLiveEarnings(statusRes.data.active_session.estimated_current_earned);
          setTimeLeft('00:00:00');
        }
      }
      if (levelsRes.data) setLevelsData(levelsRes.data);
      if (machinesRes.data) {
        setMachinesData(machinesRes.data);
        if (machinesRes.data.unrevealed_new_machines?.length > 0) {
          setRevealQueue((prev) => {
            const newIds = machinesRes.data.unrevealed_new_machines.filter((id) => !prev.includes(id));
            return [...prev, ...newIds];
          });
        }
      }
    } catch (err) {
      if (!isMounted.current) return;
      console.error('Rig fetchStatus error:', err);
      showToast(err.message || 'Error loading rig data', 'error');
    }
  };

  useEffect(() => {
    const isMounted = { current: true };
    fetchStatus(true, isMounted);
    return () => {
      isMounted.current = false;
    };
  }, [user]);

  useEffect(() => {
    if (!activeSession || activeSession.is_ready_to_claim) return;

    let timeoutId;
    const tick = () => {
      const now = new Date();
      const end = new Date(activeSession.expected_claim_at);
      if (now >= end) {
        fetchStatus(false);
      } else {
        const diff = end - now;
        const h = Math.floor((diff / (1000 * 60 * 60)) % 24);
        const m = Math.floor((diff / 1000 / 60) % 60);
        const s = Math.floor((diff / 1000) % 60);
        setTimeLeft(`${h.toString().padStart(2, '0')}:${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`);
        timeoutId = setTimeout(tick, 1000);
      }
    };

    tick();
    return () => clearTimeout(timeoutId);
  }, [activeSession]);

  const handleStartMining = async () => {
    try {
      window.Telegram?.WebApp?.HapticFeedback?.impactOccurred('medium');
    } catch (_) {}

    try {
      setActionLoading(true);
      const { data, error } = await startMiningSession(user?.telegram_id || '123456', walletAddress);
      if (data) {
        showToast('Mining session started!');
        await fetchStatus(false, { current: true });
      } else {
        showToast(error || 'Failed to start mining', 'error');
      }
    } catch (err) {
      showToast(err.message || 'Error starting mining', 'error');
    } finally {
      setActionLoading(false);
    }
  };

  const handleClaim = async () => {
    try {
      window.Telegram?.WebApp?.HapticFeedback?.impactOccurred('medium');
    } catch (_) {}

    try {
      setActionLoading(true);
      const { data, error } = await claimMiningSession(user?.telegram_id || '123456', walletAddress);
      if (data) {
        try {
          triggerConfetti({ particleCount: 100, spread: 80, origin: { y: 0.6 } });
        } catch (_) {}
        showToast(`+${data.tasky_earned} TASKY mined!`, 'success');
        await refreshUser();
        await fetchStatus(false, { current: true });
        showMiniAdsInterstitial();
      } else {
        showToast(error || 'Failed to claim', 'error');
      }
    } catch (err) {
      showToast(err.message || 'Error claiming rewards', 'error');
    } finally {
      setActionLoading(false);
    }
  };

  const handleMachineTap = (m) => {
    if (m.status === 'hidden') {
      try {
        window.Telegram?.WebApp?.HapticFeedback?.notificationOccurred('warning');
      } catch (_) {}
      setShakingId(m.id);
      setTimeout(() => setShakingId(null), 300);
      showToast('Keep growing your Rig balance to discover this machine', 'info');
    } else {
      setSelectedMachine(m);
    }
  };

  const handleAcknowledgeReveal = async () => {
    const activeRevealId = revealQueue[0];
    if (!activeRevealId) return;
    try {
      await markMachineSeen(user?.telegram_id || '123456', activeRevealId);
      setRevealQueue((prev) => prev.slice(1));
    } catch (err) {
      showToast(err.message || 'Error confirming reveal', 'error');
    }
  };

  const { levels, efficiency_tiers } = levelsData || { levels: [], efficiency_tiers: [] };
  const safeLevels = levels || [];
  const safeTiers = efficiency_tiers || [];

  const currentEff = status?.efficiency_percent || 100;
  let nextTier = null;
  for (const tier of safeTiers) {
    if (tier.multiplier_percent > currentEff) {
      nextTier = tier;
      break;
    }
  }

  let effProgress = 100;
  let effMessage = '';
  const daysStable = status?.days_stable || 0;
  if (nextTier) {
    const currentTier = [...safeTiers].reverse().find((t) => t.min_days <= daysStable) || safeTiers[0] || { min_days: 0 };
    const range = nextTier.min_days - currentTier.min_days;
    const currentProgress = daysStable - currentTier.min_days;
    effProgress = Math.max(0, (currentProgress / (range || 1)) * 100);
    const daysLeft = nextTier.min_days - daysStable;
    effMessage = `${daysStable} days stable — ${daysLeft} day${daysLeft > 1 ? 's' : ''} until ${nextTier.multiplier_percent}% Efficiency`;
  } else {
    effMessage = `${daysStable} days stable — Maximum Efficiency reached`;
  }

  const isReset = daysStable < 2;
  const displayLevel = status?.level_name || 'No Vault';
  const displaySpeed = Number(status?.effective_speed || 0).toFixed(2);
  const displayHolding = Math.floor(Number(status?.balance || 0)).toLocaleString();
  const displayEff = status?.efficiency_percent || 100;

  const machines = machinesData?.machines || [];
  const ownedCount = machines.filter((m) => m.status === 'owned').length;
  const totalMachines = machines.length;
  const activeRevealId = revealQueue.length > 0 ? revealQueue[0] : null;
  const activeRevealMachine = activeRevealId ? machines.find((m) => m.id === activeRevealId) : null;

  const currentLevelInfo = safeLevels.find((l) => l.level === status?.mining_level) || safeLevels[0];
  const baseSpeed = currentLevelInfo ? Number(currentLevelInfo.base_speed_per_hour) : 0;
  const boostedSpeed = baseSpeed * (1 + (machinesData?.total_bonus_percent || 0) / 100);

  return (
    <div className="p-4 md:p-6 space-y-5 pb-24 md:pb-10">
      <div>
        <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.18em] text-brand-ink">
          Compute Rig
        </span>
        <h1 className="font-display text-2xl font-bold text-ink tracking-tight mt-0.5">
          Passive Mining &amp; Multipliers
        </h1>
        <p className="text-xs text-ink-soft mt-0.5">
          Holding TASKY increases your tier speed and unlocks bonus hardware nodes.
        </p>
      </div>

      {/* Top Grid: Core Console + Telemetry Stats */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-7">
          <CyberMiningCore
            activeSession={activeSession}
            baseMined={liveEarnings}
            speedPerHour={boostedSpeed || displaySpeed}
            currentLevel={status?.mining_level || 1}
            onClaim={handleClaim}
            onStart={handleStartMining}
            claiming={actionLoading}
            starting={actionLoading}
            timeLeft={timeLeft}
            isConnected={!!walletAddress}
            onConnect={() => tonConnectUI.openModal()}
          />
        </div>

        <Card padding="p-5" className="lg:col-span-5 flex flex-col justify-between gap-4 rounded-3xl">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-brand-soft text-brand-ink text-[11px] font-mono font-bold">
              <Gem size={12} /> {displayLevel}
            </span>
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-warning-soft text-warning text-[11px] font-mono font-bold">
              <Zap size={12} /> {displayEff}% EFF
            </span>
          </div>

          <div>
            <p className="font-mono text-[10px] uppercase tracking-widest text-ink-soft">Effective Rate</p>
            <div className="flex items-baseline gap-2 mt-1">
              <span className="font-display text-4xl font-bold text-ink tabular-nums">{displaySpeed}</span>
              <span className="font-mono text-xs font-semibold text-ink-soft">TASKY / hr</span>
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex justify-between text-[11px] font-medium">
              <span className={isReset ? 'text-warning font-semibold' : 'text-ink-soft'}>
                {isReset ? 'Hold steadily to build efficiency bonus' : effMessage}
              </span>
              {!isReset && nextTier && <span className="font-mono font-bold text-ink">{nextTier.multiplier_percent}%</span>}
            </div>
            <div className="h-2 w-full bg-surface-soft rounded-full overflow-hidden border border-border">
              <motion.div
                className="h-full bg-brand rounded-full"
                initial={{ width: 0 }}
                animate={{ width: `${effProgress}%` }}
                transition={{ duration: 0.8 }}
              />
            </div>
          </div>

          <div className="bg-surface-soft border border-border rounded-xl px-3.5 py-2.5 flex items-center justify-between">
            <span className="text-xs font-medium text-ink-soft">TASKY Balance</span>
            <span className="font-mono text-sm font-bold text-ink tabular-nums">{displayHolding}</span>
          </div>
        </Card>
      </div>

      {/* Collapsible Tiers & Multipliers */}
      <Card padding="p-0">
        <button
          type="button"
          className="w-full p-4 flex items-center justify-between hover:bg-surface-soft/50 transition-colors"
          onClick={() => setTiersExpanded(!tiersExpanded)}
        >
          <div className="flex items-center gap-2.5">
            <Gem size={16} className="text-brand-ink" />
            <span className="text-sm font-bold text-ink">Rig Tiers &amp; Holding Multipliers</span>
          </div>
          {tiersExpanded ? <ChevronUp size={18} className="text-ink-soft" /> : <ChevronDown size={18} className="text-ink-soft" />}
        </button>

        <AnimatePresence>
          {tiersExpanded && (
            <motion.div
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: 'auto', opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              className="overflow-hidden border-t border-border"
            >
              <div className="p-4 grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="bg-surface-soft rounded-xl overflow-hidden border border-border">
                  <table className="w-full text-xs text-left">
                    <thead className="bg-surface text-ink-soft uppercase text-[10px] font-mono border-b border-border">
                      <tr>
                        <th className="px-3 py-2">Level</th>
                        <th className="px-3 py-2">Min Hold</th>
                        <th className="px-3 py-2 text-right">Speed/hr</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border font-mono tabular-nums">
                      {safeLevels.map((lvl) => {
                        const isCurrent = status?.mining_level === lvl.level;
                        return (
                          <tr key={lvl.level} className={isCurrent ? 'bg-brand-soft' : ''}>
                            <td className="px-3 py-2.5 font-sans font-semibold text-ink">{lvl.name}</td>
                            <td className="px-3 py-2.5 text-ink-soft">{Number(lvl.min_holding).toLocaleString()}</td>
                            <td className="px-3 py-2.5 font-bold text-right text-brand-ink">{lvl.base_speed_per_hour}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                <div className="bg-surface-soft rounded-xl overflow-hidden border border-border">
                  <table className="w-full text-xs text-left">
                    <thead className="bg-surface text-ink-soft uppercase text-[10px] font-mono border-b border-border">
                      <tr>
                        <th className="px-3 py-2">Days Held</th>
                        <th className="px-3 py-2 text-right">Multiplier</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border font-mono tabular-nums">
                      {safeTiers.map((tier, idx) => {
                        const next = safeTiers[idx + 1];
                        const label = next ? `${tier.min_days}-${next.min_days - 1} days` : `${tier.min_days}+ days`;
                        const isCurrent =
                          status?.days_stable !== undefined &&
                          (next
                            ? status.days_stable >= tier.min_days && status.days_stable < next.min_days
                            : status.days_stable >= tier.min_days);
                        return (
                          <tr key={tier.min_days} className={isCurrent ? 'bg-brand-soft' : ''}>
                            <td className="px-3 py-2.5 font-sans font-semibold text-ink">{label}</td>
                            <td className="px-3 py-2.5 font-bold text-right text-success">{tier.multiplier_percent}%</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </Card>

      {/* Hardware Nodes Grid */}
      <Card padding="p-5" className="space-y-4">
        <div className="flex items-start justify-between gap-2">
          <div>
            <h2 className="text-base font-bold text-ink">Compute Hardware</h2>
            <p className="text-xs text-ink-soft">
              {ownedCount} of {totalMachines} unlocked automatically by balance
            </p>
          </div>
          {(machinesData?.total_bonus_percent || 0) > 0 && (
            <span className="font-mono text-[11px] font-bold px-2.5 py-1 rounded-full bg-brand-soft text-brand-ink border border-brand/25">
              +{machinesData.total_bonus_percent}% Boost
            </span>
          )}
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
          {machines.map((m, idx) => {
            const isOwned = m.status === 'owned';
            const isHidden = m.status === 'hidden';
            const conf = isHidden ? getRarityConfig('hidden') : getRarityConfig(m.rarity);
            const RarityIcon = isHidden ? HelpCircle : conf.Icon;
            const isShaking = shakingId === m.id;

            return (
              <motion.button
                key={m.id}
                type="button"
                animate={{ x: isShaking ? [0, -4, 4, -4, 4, 0] : 0 }}
                transition={{ duration: 0.25, delay: Math.min(idx, 6) * 0.03 }}
                onClick={() => handleMachineTap(m)}
                className={`relative flex flex-col items-center p-4 rounded-2xl border text-center transition-all ${
                  isOwned
                    ? `bg-surface ${conf.border} hover:border-border-strong`
                    : isHidden
                    ? 'bg-surface-soft/50 border-border opacity-55'
                    : 'bg-surface-soft border-dashed border-border-strong opacity-85 hover:opacity-100'
                }`}
              >
                {isOwned && (
                  <span className={`absolute top-2.5 right-2.5 font-mono text-[10px] font-bold px-1.5 py-0.5 rounded ${conf.bg} ${conf.color}`}>
                    +{m.bonus}%
                  </span>
                )}
                <div className={`w-11 h-11 rounded-xl border flex items-center justify-center mb-2.5 ${conf.bg} ${conf.border}`}>
                  <RarityIcon size={20} className={isHidden ? 'text-ink-faint' : conf.color} />
                </div>
                <p className="text-xs font-bold text-ink truncate w-full">{isHidden ? 'Mystery Node' : m.name}</p>
                {isHidden ? (
                  <span className="inline-flex items-center gap-1 text-[10px] font-mono text-ink-faint mt-1">
                    <Lock size={10} /> Locked
                  </span>
                ) : isOwned ? (
                  <span className="text-[10px] font-mono uppercase text-ink-soft mt-1">{m.rarity}</span>
                ) : (
                  <span className="text-[10px] font-mono text-ink-soft mt-1">
                    Hold {Number(m.min_holding).toLocaleString()}
                  </span>
                )}
              </motion.button>
            );
          })}
        </div>
      </Card>

      {/* Explainer */}
      <Card padding="p-5" className="space-y-3">
        <div className="flex items-center gap-2">
          <Info size={16} className="text-brand-ink" />
          <h3 className="text-sm font-bold text-ink">How Compute Rig Works</h3>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs text-ink-soft">
          <div className="bg-surface-soft border border-border rounded-xl p-3">
            <strong className="text-ink">1. Hold TASKY:</strong> Unlocks higher base tiers and hardware bonuses automatically.
          </div>
          <div className="bg-surface-soft border border-border rounded-xl p-3">
            <strong className="text-ink">2. Stay Undisturbed:</strong> Consecutive holding increases efficiency multiplier.
          </div>
          <div className="bg-surface-soft border border-border rounded-xl p-3">
            <strong className="text-danger">3. Withdrawals:</strong> Moving balance resets efficiency multiplier to 100%.
          </div>
          <div className="bg-surface-soft border border-border rounded-xl p-3">
            <strong className="text-ink">4. 4-Hour Cycles:</strong> Start a session and claim when timer completes.
          </div>
        </div>
      </Card>

      {/* Machine Detail Modal */}
      <AnimatePresence>
        {selectedMachine && (
          <>
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="fixed inset-0 bg-black/65 backdrop-blur-sm z-40"
              onClick={() => setSelectedMachine(null)}
            />
            <motion.div
              initial={{ y: '100%' }}
              animate={{ y: 0 }}
              exit={{ y: '100%' }}
              className="fixed bottom-0 left-0 right-0 md:bottom-auto md:top-1/2 md:left-1/2 md:-translate-x-1/2 md:-translate-y-1/2 md:max-w-md md:rounded-3xl bg-surface rounded-t-3xl p-6 z-50 border border-border-strong shadow-float pb-8 md:pb-6"
            >
              <button
                onClick={() => setSelectedMachine(null)}
                className="absolute top-4 right-4 p-2 bg-surface-soft rounded-xl text-ink-soft"
              >
                <X size={16} />
              </button>
              {(() => {
                const m = selectedMachine;
                const isOwned = m.status === 'owned';
                const conf = getRarityConfig(m.rarity);
                const RarityIcon = conf.Icon;
                const holding = Number(status?.balance || 0);
                const required = Number(m.min_holding);
                const progress = Math.min(100, (holding / required) * 100);

                return (
                  <div className="flex flex-col items-center text-center pt-2">
                    <div className={`w-16 h-16 rounded-2xl border flex items-center justify-center mb-3 ${conf.bg} ${conf.border}`}>
                      <RarityIcon size={32} className={conf.color} />
                    </div>
                    <h2 className="font-display text-xl font-bold text-ink">{m.name}</h2>
                    <span className={`font-mono text-[10px] font-bold uppercase px-2.5 py-0.5 rounded-full mt-1 mb-4 ${conf.bg} ${conf.color}`}>
                      {m.rarity}
                    </span>

                    <div className="w-full bg-surface-soft border border-border rounded-2xl p-4 space-y-2.5 mb-5 text-xs">
                      <div className="flex justify-between">
                        <span className="text-ink-soft flex items-center gap-1.5">
                          <Wallet size={14} /> Requirement
                        </span>
                        <span className="font-mono font-bold text-ink">Hold {required.toLocaleString()} TASKY</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-ink-soft flex items-center gap-1.5">
                          <Zap size={14} /> Speed Bonus
                        </span>
                        <span className={`font-mono font-bold ${conf.color}`}>+{m.bonus}%</span>
                      </div>
                      <div className="flex justify-between">
                        <span className="text-ink-soft flex items-center gap-1.5">
                          <TrendingUp size={14} /> Hourly Benefit
                        </span>
                        <span className="font-mono font-bold text-success">+{(baseSpeed * (m.bonus / 100)).toFixed(2)} /hr</span>
                      </div>
                    </div>

                    {!isOwned && (
                      <div className="w-full space-y-1.5 mb-5">
                        <div className="flex justify-between text-xs">
                          <span className="text-ink-soft">Progress</span>
                          <span className="font-mono font-bold text-ink tabular-nums">
                            {holding.toLocaleString()} / {required.toLocaleString()}
                          </span>
                        </div>
                        <div className="h-2 w-full bg-surface-soft rounded-full overflow-hidden border border-border">
                          <div className="h-full bg-brand rounded-full" style={{ width: `${progress}%` }} />
                        </div>
                      </div>
                    )}

                    {isOwned ? (
                      <div className="w-full bg-success-soft text-success border border-success/25 rounded-xl py-2.5 text-xs font-bold flex justify-center items-center gap-1.5">
                        <CheckCircle2 size={15} /> Active in Rig
                      </div>
                    ) : (
                      <Button variant="primary" className="w-full" onClick={() => setSelectedMachine(null)}>
                        Close
                      </Button>
                    )}
                  </div>
                );
              })()}
            </motion.div>
          </>
        )}
      </AnimatePresence>

      {/* Unlock Reveal Modal */}
      <AnimatePresence>
        {activeRevealMachine && (
          <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm">
            <motion.div
              initial={{ opacity: 0, scale: 0.92 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.92 }}
              className="bg-surface border border-border-strong rounded-3xl p-6 text-center w-full max-w-sm shadow-float"
            >
              {(() => {
                const m = activeRevealMachine;
                const conf = getRarityConfig(m.rarity);
                const RarityIcon = conf.Icon;
                return (
                  <div className="space-y-4">
                    <div className={`w-20 h-20 rounded-2xl mx-auto flex items-center justify-center border ${conf.bg} ${conf.border}`}>
                      <RarityIcon size={40} className={conf.color} />
                    </div>
                    <div>
                      <p className="font-mono text-[10px] uppercase tracking-widest text-ink-soft">New Node Unlocked</p>
                      <h2 className="font-display text-2xl font-bold text-ink mt-1">{m.name}</h2>
                    </div>
                    <div className="flex items-center justify-center gap-2">
                      <span className={`font-mono text-xs font-bold uppercase px-3 py-1 rounded-full ${conf.bg} ${conf.color}`}>
                        {m.rarity}
                      </span>
                      <span className="font-mono text-xs font-bold px-3 py-1 rounded-full bg-surface-soft text-ink border border-border">
                        +{m.bonus}% Speed
                      </span>
                    </div>
                    <Button variant="primary" className="w-full" onClick={handleAcknowledgeReveal}>
                      Activate Node
                    </Button>
                  </div>
                );
              })()}
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}
