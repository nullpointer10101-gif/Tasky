import React, { useState, useEffect, useCallback } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  X,
  Trophy,
  RefreshCw,
  Share2,
  Copy,
  Check,
  Flame,
  Crown,
  Sparkles,
  Clock,
  Users,
} from 'lucide-react';
import { getCampaignTournament } from '../api';
import { useToast } from '../App';

function pad(n) {
  return String(Math.max(0, n)).padStart(2, '0');
}

const PRIZE_BREAKDOWN = [
  { rank: '#4', prize: '3,000' },
  { rank: '#5', prize: '2,500' },
  { rank: '#6', prize: '2,000' },
  { rank: '#7', prize: '1,500' },
  { rank: '#8', prize: '1,250' },
  { rank: '#9–10', prize: '1,000 ea' },
  { rank: '#11–15', prize: '950 ea' },
  { rank: '#16–20', prize: '600 ea' },
];

export default function WeeklyAdTournamentModal({ isOpen, onClose, user }) {
  const { showToast } = useToast();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [timeLeftMs, setTimeLeftMs] = useState(0);
  const [copied, setCopied] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await getCampaignTournament(user?.telegram_id);
      if (res?.data && !res.error) {
        setData(res.data);
        const tInfo = res.data.tournament || {};
        const computedLeft = Number(
          tInfo.time_left_ms ??
          res.data.time_left_ms ??
          (tInfo.end_at ? Math.max(0, new Date(tInfo.end_at).getTime() - Date.now()) : 0)
        );
        setTimeLeftMs(Number.isFinite(computedLeft) ? Math.max(0, computedLeft) : 0);
      }
    } catch (_) {
    } finally {
      setLoading(false);
    }
  }, [user?.telegram_id]);

  useEffect(() => {
    if (!isOpen) return;
    setLoading(true);
    load();
    const poll = setInterval(load, 15000);
    return () => clearInterval(poll);
  }, [isOpen, load]);

  useEffect(() => {
    if (!isOpen) return;
    const t = setInterval(() => {
      setTimeLeftMs((ms) => Math.max(0, ms - 1000));
    }, 1000);
    return () => clearInterval(t);
  }, [isOpen]);

  const referralLink = `https://t.me/TaskyAppbot?start=${user?.referral_code || user?.telegram_id || ''}`;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(referralLink);
      setCopied(true);
      showToast('Invite link copied!', 'success');
      setTimeout(() => setCopied(false), 1800);
    } catch {
      showToast('Could not copy link', 'error');
    }
  };

  const handleShare = () => {
    const text = '🏆 Join Tasky 10-Day 100,000 DOGS Referral Championship! Complete 3 tasks & climb the leaderboard:';
    const shareUrl = `https://t.me/share/url?url=${encodeURIComponent(referralLink)}&text=${encodeURIComponent(text)}`;
    try {
      if (window.Telegram?.WebApp?.openTelegramLink) {
        window.Telegram.WebApp.openTelegramLink(shareUrl);
      } else {
        window.open(shareUrl, '_blank', 'noopener,noreferrer');
      }
    } catch {
      window.open(shareUrl, '_blank', 'noopener,noreferrer');
    }
  };

  const totalSec = Math.floor(timeLeftMs / 1000);
  const days = Math.floor(totalSec / 86400);
  const hrs = Math.floor((totalSec % 86400) / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;

  const lb = data?.leaderboard || [];
  const me = data?.user_stats || data?.my_stats || { rank: null, score: 0, estimated_dogs: 0 };
  const myScore = Number(me.score ?? me.ads_watched ?? 0);
  const myPrizeTier = me.rank
    ? (data?.prize_structure || []).find((p) => me.rank >= p.rankMin && me.rank <= p.rankMax)
    : null;
  const myEstDogs = Number(me.estimated_dogs ?? me.prize_dogs ?? myPrizeTier?.dogs ?? 0);
  const maxWinners = data?.tournament?.winners_count || 20;
  const hasLoaded = Boolean(data?.tournament);
  const isEnded = hasLoaded && (data.tournament.status !== 'active' || timeLeftMs <= 0);
  const endDateLabel = data?.tournament?.end_at
    ? new Date(data.tournament.end_at).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
    : '';

  const first = lb[0] || null;
  const second = lb[1] || null;
  const third = lb[2] || null;

  const formatUser = (row, fallback) => {
    if (!row) return fallback;
    const raw = row.username ? `@${String(row.username).replace(/^@+/, '')}` : (row.first_name || fallback);
    return raw.length > 12 ? `${raw.slice(0, 10)}..` : raw;
  };

  return (
    <AnimatePresence>
      {isOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-sm p-0 sm:p-4"
          onClick={onClose}
        >
          <motion.div
            initial={{ opacity: 0, y: 28, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 28, scale: 0.98 }}
            transition={{ duration: 0.2 }}
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-lg max-h-[92vh] bg-surface border border-warning/35 rounded-t-3xl sm:rounded-3xl shadow-2xl flex flex-col overflow-hidden"
          >
            {/* Header */}
            <div className="p-4 sm:p-5 bg-gradient-to-br from-amber-500/20 via-purple-500/10 to-surface border-b border-border flex items-start justify-between gap-3 shrink-0">
              <div className="min-w-0">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="px-2 py-0.5 rounded-full bg-warning text-black font-mono text-[9.5px] font-black uppercase tracking-wider inline-flex items-center gap-1">
                    <Flame size={10} /> 10-Day Event
                  </span>
                  <span className="px-2 py-0.5 rounded-full bg-success-soft text-success border border-success/30 font-mono text-[9.5px] font-extrabold">
                    TOP {maxWinners} PAID
                  </span>
                </div>
                <h2 className="font-display text-lg sm:text-xl font-black text-ink tracking-tight mt-1.5">
                  🏆 100,000 DOGS Championship
                </h2>
                <p className="text-[11px] text-ink-soft mt-0.5">
                  Invite valid friends (3+ tasks) to win your share of 100K DOGS!
                </p>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={load}
                  className="w-8 h-8 rounded-xl bg-surface-soft hover:bg-surface-hover border border-border flex items-center justify-center text-ink-soft hover:text-ink"
                  title="Refresh Leaderboard"
                >
                  <RefreshCw size={14} />
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="w-8 h-8 rounded-xl bg-surface-soft hover:bg-surface-hover border border-border flex items-center justify-center text-ink-soft hover:text-ink"
                  aria-label="Close"
                >
                  <X size={16} />
                </button>
              </div>
            </div>

            {/* Scrollable Body */}
            <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
              {/* Live Countdown Strip */}
              <div className="rounded-2xl bg-gradient-to-r from-surface-soft via-surface-soft to-warning/5 border border-border px-3.5 py-2.5 flex items-center justify-between gap-2">
                <div className="flex flex-col">
                  <span className="text-[11px] font-bold text-ink flex items-center gap-1.5">
                    {!isEnded && hasLoaded && (
                      <span className="w-2 h-2 rounded-full bg-success animate-pulse" />
                    )}
                    <Clock size={13} className="text-warning" />
                    {!hasLoaded ? 'Syncing Timer…' : isEnded ? 'Campaign Ended' : 'Time Remaining'}
                  </span>
                  {endDateLabel && !isEnded && (
                    <span className="text-[9.5px] font-mono text-ink-soft pl-5">
                      Ends {endDateLabel} · Auto-locks for payout
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-1 font-mono text-xs font-black text-ink tabular-nums">
                  <span className="px-1.5 py-0.5 rounded-lg bg-surface border border-border">{hasLoaded ? `${pad(days)}d` : '--d'}</span>
                  <span>:</span>
                  <span className="px-1.5 py-0.5 rounded-lg bg-surface border border-border">{hasLoaded ? `${pad(hrs)}h` : '--h'}</span>
                  <span>:</span>
                  <span className="px-1.5 py-0.5 rounded-lg bg-surface border border-border">{hasLoaded ? `${pad(mins)}m` : '--m'}</span>
                  <span>:</span>
                  <span className="px-1.5 py-0.5 rounded-lg bg-surface border border-warning/40 text-warning">{hasLoaded ? `${pad(secs)}s` : '--s'}</span>
                </div>
              </div>

              {/* 3D Olympic Podium Stage (2nd | 1st | 3rd) */}
              <div className="grid grid-cols-3 gap-2 items-end pt-2">
                {/* 2nd Place */}
                <div className="rounded-2xl p-2.5 bg-gradient-to-b from-slate-400/15 to-surface-soft border border-slate-400/40 text-center space-y-1">
                  <div className="text-lg leading-none">🥈</div>
                  <div className="font-mono text-[9.5px] font-bold uppercase text-slate-300">2nd Place</div>
                  <div className="font-display text-sm font-black text-ink tabular-nums">20,000</div>
                  <div className="font-mono text-[9px] font-bold text-warning">DOGS</div>
                  <div className="pt-1 border-t border-border/60 text-[10px] font-bold text-ink truncate">
                    {formatUser(second, 'Open Spot')}
                  </div>
                  <div className="font-mono text-[9px] text-ink-soft">
                    {second ? `${second.score} refs` : '0 refs'}
                  </div>
                </div>

                {/* 1st Place (Elevated Center) */}
                <div className="rounded-2xl p-3 bg-gradient-to-b from-amber-500/25 via-amber-500/10 to-surface-soft border-2 border-warning text-center space-y-1 shadow-lg relative">
                  <span className="absolute -top-2.5 left-1/2 -translate-x-1/2 px-2 py-0.5 rounded-full bg-warning text-black font-mono text-[8.5px] font-black uppercase">
                    CHAMPION
                  </span>
                  <div className="text-2xl leading-none pt-1">🥇</div>
                  <div className="font-mono text-[10px] font-black uppercase text-warning">1st Place</div>
                  <div className="font-display text-base font-black text-ink tabular-nums">50,000</div>
                  <div className="font-mono text-[9.5px] font-extrabold text-warning">DOGS</div>
                  <div className="pt-1 border-t border-warning/30 text-[10.5px] font-extrabold text-ink truncate">
                    {formatUser(first, 'Open Spot')}
                  </div>
                  <div className="font-mono text-[9.5px] font-bold text-success">
                    {first ? `${first.score} refs` : '0 refs'}
                  </div>
                </div>

                {/* 3rd Place */}
                <div className="rounded-2xl p-2.5 bg-gradient-to-b from-orange-500/15 to-surface-soft border border-orange-500/35 text-center space-y-1">
                  <div className="text-lg leading-none">🥉</div>
                  <div className="font-mono text-[9.5px] font-bold uppercase text-orange-300">3rd Place</div>
                  <div className="font-display text-sm font-black text-ink tabular-nums">10,000</div>
                  <div className="font-mono text-[9px] font-bold text-warning">DOGS</div>
                  <div className="pt-1 border-t border-border/60 text-[10px] font-bold text-ink truncate">
                    {formatUser(third, 'Open Spot')}
                  </div>
                  <div className="font-mono text-[9px] text-ink-soft">
                    {third ? `${third.score} refs` : '0 refs'}
                  </div>
                </div>
              </div>

              {/* Ranks 4–20 Full Breakdown */}
              <div className="rounded-2xl bg-surface-soft border border-border p-3 space-y-2">
                <div className="flex items-center justify-between text-[10px] font-mono font-bold uppercase text-ink-soft">
                  <span>Ranks #4 – #20 Rewards</span>
                  <span className="text-success">20,000 DOGS Pool</span>
                </div>
                <div className="grid grid-cols-4 gap-1.5">
                  {PRIZE_BREAKDOWN.map((tier) => (
                    <div
                      key={tier.rank}
                      className="rounded-xl bg-surface border border-border px-2 py-1.5 text-center"
                    >
                      <div className="font-mono text-[9px] font-bold text-ink-soft">{tier.rank}</div>
                      <div className="font-mono text-[10.5px] font-extrabold text-warning tabular-nums">
                        {tier.prize}
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Your Live Position + CTA */}
              <div className="rounded-2xl bg-gradient-to-r from-brand-soft via-surface-soft to-warning-soft border border-brand/30 p-3.5 space-y-3">
                <div className="grid grid-cols-3 gap-2 items-center">
                  <div>
                    <span className="font-mono text-[9.5px] font-bold uppercase text-ink-soft block">
                      Your Rank
                    </span>
                    <span className="font-display text-xl font-black text-ink">
                      {me.rank ? `#${me.rank}` : 'Unranked'}
                    </span>
                  </div>
                  <div className="text-center border-x border-border/70 px-2">
                    <span className="font-mono text-[9.5px] font-bold uppercase text-ink-soft block">
                      Valid Refs
                    </span>
                    <span className="font-mono text-xl font-black text-success tabular-nums">
                      {myScore}
                    </span>
                  </div>
                  <div className="text-right">
                    <span className="font-mono text-[9.5px] font-bold uppercase text-ink-soft block">
                      Est. Prize
                    </span>
                    <span className="font-mono text-sm font-black text-warning tabular-nums">
                      {myEstDogs > 0 ? `${myEstDogs.toLocaleString()} DOGS` : 'Top 20 Win'}
                    </span>
                  </div>
                </div>

                {(() => {
                  const topScore = Number(first?.score ?? first?.ads_watched ?? 0);
                  const isCurrentFirst =
                    me.rank === 1 || (first && String(first.telegram_id) === String(user?.telegram_id));
                  const refsNeededToTop = Math.max(1, topScore - myScore + 1);

                  let targetMsg = 'Hurry up! You only need to activate one valid friend to achieve the number one spot.';
                  if (first && topScore > 0) {
                    targetMsg = isCurrentFirst
                      ? '👑 You are currently #1! Keep inviting valid friends to defend your 50,000 DOGS lead.'
                      : `🔥 You need ${refsNeededToTop} more valid friend${refsNeededToTop === 1 ? '' : 's'} to overtake #1 (${topScore} refs) and claim 50,000 DOGS!`;
                  }

                  return (
                    <div className="text-[11px] font-semibold text-ink flex items-center gap-2 bg-warning/15 rounded-xl px-2.5 py-2 border border-warning/35">
                      <Crown size={14} className="text-warning shrink-0" />
                      <span>{targetMsg}</span>
                    </div>
                  );
                })()}

                <div className="text-[11px] text-ink-soft flex items-center gap-1.5 bg-surface/70 rounded-xl px-2.5 py-1.5 border border-border">
                  <Sparkles size={13} className="text-brand-ink shrink-0" />
                  <span>
                    Friends must complete <strong>3+ tasks</strong> during the 10-day event to count!
                  </span>
                </div>

                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={handleShare}
                    className="flex-1 py-2.5 px-3 rounded-xl bg-warning hover:opacity-95 text-black font-bold text-xs flex items-center justify-center gap-1.5 shadow-sm transition-opacity"
                  >
                    <Share2 size={14} /> Invite &amp; Climb
                  </button>
                  <button
                    type="button"
                    onClick={handleCopy}
                    className="px-3.5 py-2.5 rounded-xl bg-surface border border-border text-ink font-bold text-xs flex items-center justify-center gap-1.5 hover:bg-surface-hover"
                  >
                    {copied ? <Check size={14} className="text-success" /> : <Copy size={14} />}
                    {copied ? 'Copied' : 'Copy'}
                  </button>
                </div>
              </div>

              {/* Top 20 Standings List */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-ink flex items-center gap-1.5">
                    <Users size={14} className="text-warning" /> Live Top {maxWinners} Standings
                  </span>
                  <span className="text-[10px] font-mono text-ink-soft">Auto-updates</span>
                </div>

                {loading ? (
                  <div className="py-8 text-center text-xs font-mono text-ink-soft">
                    Loading leaderboard...
                  </div>
                ) : lb.length === 0 ? (
                  <div className="rounded-2xl bg-surface-soft border border-border p-6 text-center space-y-1">
                    <div className="text-2xl">🚀</div>
                    <p className="text-xs font-bold text-ink">Be the first to claim #1!</p>
                    <p className="text-[11px] text-ink-soft">
                      Invite friends today — 50,000 DOGS goes to 1st place!
                    </p>
                  </div>
                ) : (
                  <div className="space-y-1.5">
                    {lb.map((row) => {
                      const isMe = String(row.telegram_id) === String(user?.telegram_id);
                      const prizeDogs = Number(row.prize_dogs || 0);
                      const medal =
                        row.rank === 1 ? '🥇' : row.rank === 2 ? '🥈' : row.rank === 3 ? '🥉' : `#${row.rank}`;

                      return (
                        <div
                          key={row.telegram_id}
                          className={`flex items-center justify-between px-3 py-2.5 rounded-2xl border text-xs ${
                            isMe
                              ? 'bg-brand-soft border-brand/45'
                              : row.rank <= 3
                              ? 'bg-warning-soft/60 border-warning/35'
                              : 'bg-surface-soft border-border'
                          }`}
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <span className="w-7 text-center font-mono font-black text-sm shrink-0">
                              {medal}
                            </span>
                            <div className="min-w-0">
                              <div className="font-bold text-ink truncate flex items-center gap-1.5">
                                <span>{formatUser(row, 'Champion')}</span>
                                {isMe && (
                                  <span className="px-1.5 py-0.5 rounded-md bg-brand text-white text-[9px] font-black">
                                    YOU
                                  </span>
                                )}
                              </div>
                              <div className="font-mono text-[10px] text-ink-soft">
                                {row.score ?? row.ads_watched ?? 0} valid refs
                              </div>
                            </div>
                          </div>

                          <div className="text-right shrink-0">
                            <div className="font-mono font-black text-warning tabular-nums">
                              {prizeDogs.toLocaleString()} DOGS
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
