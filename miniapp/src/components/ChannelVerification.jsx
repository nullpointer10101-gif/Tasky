import React, { useState, useEffect, useCallback } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  CheckCircle2,
  ExternalLink,
  ShieldCheck,
  Loader2,
  ArrowRight,
  RefreshCw,
  MessageCircle,
  Sparkles,
  AlertCircle,
} from 'lucide-react';
import { useToast } from '../App';
import { getChannelStatus, verifyChannels } from '../api';
import triggerConfetti from '../confetti';

const CHANNELS = [
  {
    id: 'tasky_official',
    name: 'Tasky Main Channel',
    handle: '@Tasky_Official',
    url: 'https://t.me/Tasky_Official',
    tag: 'Main',
  },
  {
    id: 'community',
    name: 'Tasky Community Group',
    handle: '@TaskyOfficialCommunity',
    url: 'https://t.me/TaskyOfficialCommunity',
    tag: 'Community',
  },
  {
    id: 'tasky_payouts',
    name: 'Tasky Payouts Channel',
    handle: '@TaskyPayouts',
    url: 'https://t.me/TaskyPayouts',
    tag: 'Payouts',
  },
  {
    id: 'alphadrop',
    name: 'AlphaDrop Daily',
    handle: '@AlphaDropDaily',
    url: 'https://t.me/AlphaDropDaily',
    tag: 'Partner',
  },
];

export default function ChannelVerification({ user, setUser, refreshUser, tgUser, onDismiss }) {
  const { showToast } = useToast();
  const telegramId = user?.telegram_id || tgUser?.id;
  const storageKey = `tasky_channels_clicked_v3_${telegramId || 'guest'}`;
  const isReturningUser = Boolean(user?.has_verified_channels);

  const [clickedChannels, setClickedChannels] = useState(() => {
    try {
      const saved = localStorage.getItem(storageKey);
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  // Live membership map from Telegram Bot API: { [channelId]: boolean | null }
  const [liveStatus, setLiveStatus] = useState(() => {
    const initial = {};
    const preMissing = Array.isArray(user?.missing_channels) ? user.missing_channels : null;
    if (preMissing) {
      for (const ch of CHANNELS) {
        initial[ch.id] = !preMissing.includes(ch.id);
      }
    }
    return initial;
  });
  const [checkingLive, setCheckingLive] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    try {
      localStorage.setItem(storageKey, JSON.stringify(clickedChannels));
    } catch {
      // ignore storage errors
    }
  }, [clickedChannels, storageKey]);

  const fetchLiveMembership = useCallback(async () => {
    if (!telegramId) return;
    setCheckingLive(true);
    try {
      const { data } = await getChannelStatus(telegramId);
      if (data) {
        const errKeys = Array.isArray(data.api_error_keys) ? data.api_error_keys : [];
        const nextStatus = {};
        for (const ch of CHANNELS) {
          if (data[ch.id] === true) {
            nextStatus[ch.id] = true;
          } else if (!errKeys.includes(ch.id) && data[ch.id] === false) {
            nextStatus[ch.id] = false;
          }
        }
        setLiveStatus(nextStatus);
      }
    } catch {
      // silent fallback
    } finally {
      setCheckingLive(false);
    }
  }, [telegramId]);

  useEffect(() => {
    fetchLiveMembership();
    const onFocusOrVisible = () => {
      if (document.visibilityState === 'visible') {
        fetchLiveMembership();
      }
    };
    window.addEventListener('focus', fetchLiveMembership);
    document.addEventListener('visibilitychange', onFocusOrVisible);
    return () => {
      window.removeEventListener('focus', fetchLiveMembership);
      document.removeEventListener('visibilitychange', onFocusOrVisible);
    };
  }, [fetchLiveMembership]);

  const handleOpenChannel = (channel) => {
    setErrorMsg('');
    if (!clickedChannels.includes(channel.id)) {
      setClickedChannels((prev) => [...prev, channel.id]);
    }
    try {
      if (window.Telegram?.WebApp?.openTelegramLink) {
        window.Telegram.WebApp.openTelegramLink(channel.url);
      } else {
        window.open(channel.url, '_blank', 'noopener,noreferrer');
      }
    } catch {
      window.open(channel.url, '_blank', 'noopener,noreferrer');
    }
  };

  // A channel counts as ready if Telegram confirms membership OR the user opened it (API fallback)
  const isChannelJoinedLive = (id) => liveStatus[id] === true;
  const isChannelMissingLive = (id) => liveStatus[id] === false;

  const joinedCount = CHANNELS.filter(
    (c) => isChannelJoinedLive(c.id) || (liveStatus[c.id] === undefined && clickedChannels.includes(c.id))
  ).length;
  const allReady = CHANNELS.every((c) => isChannelJoinedLive(c.id) || clickedChannels.includes(c.id));

  const handleVerify = async () => {
    if (!telegramId) {
      showToast('Session initializing, please try again.', 'error');
      return;
    }
    setVerifying(true);
    setErrorMsg('');

    try {
      const { data, error } = await verifyChannels(telegramId);

      if (data?.retry) {
        setErrorMsg(data.error || 'Telegram verification timed out. Please tap Verify again.');
        return;
      }

      if (error || !data?.success) {
        if (data?.status) {
          setLiveStatus({
            tasky_official: Boolean(data.status.tasky_official),
            community: Boolean(data.status.community),
            tasky_payouts: Boolean(data.status.tasky_payouts),
            alphadrop: Boolean(data.status.alphadrop),
          });
        }
        if (Array.isArray(data?.missing) && data.missing.length > 0) {
          setClickedChannels((prev) => prev.filter((id) => !data.missing.includes(id)));
        }
        const msg =
          error ||
          data?.error ||
          'Please join the highlighted channel(s) below before verifying.';
        setErrorMsg(msg);
        try {
          window.Telegram?.WebApp?.HapticFeedback?.notificationOccurred('error');
        } catch {}
        return;
      }

      try {
        window.Telegram?.WebApp?.HapticFeedback?.notificationOccurred('success');
      } catch {}
      triggerConfetti({ particleCount: 90, spread: 70, origin: { y: 0.6 } });
      showToast(
        data.message ||
          (data.reward_granted
            ? 'Verified! +200 TASKY credited to your workspace.'
            : 'All 4 official channels verified!'),
        'success'
      );

      if (setUser) {
        setUser((prev) =>
          prev
            ? {
                ...prev,
                balance: data.new_balance !== undefined ? data.new_balance : prev.balance,
                has_verified_channels: true,
                channels_v3_verified: true,
                missing_channels: [],
              }
            : prev
        );
      }
      if (refreshUser) await refreshUser();
      if (onDismiss) onDismiss();
    } catch (err) {
      console.error('Channel verification failed:', err);
      setErrorMsg('Network error during verification. Please try again.');
    } finally {
      setVerifying(false);
    }
  };

  return (
    <div className="min-h-screen bg-bg text-ink flex items-center justify-center p-4 md:p-6 architectural-grid overflow-y-auto">
      <motion.div
        initial={{ opacity: 0, y: 14 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.25 }}
        className="w-full max-w-md bg-surface border border-border rounded-3xl shadow-2xl overflow-hidden my-auto"
      >
        {/* Top Progress Strip */}
        <div className="h-1 w-full bg-surface-soft">
          <div
            className="h-full bg-brand transition-all duration-300"
            style={{ width: `${(joinedCount / CHANNELS.length) * 100}%` }}
          />
        </div>

        <div className="p-6">
          {/* Header */}
          <div className="flex items-start justify-between gap-3 mb-4">
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-2xl bg-brand-soft border border-brand/25 flex items-center justify-center text-brand-ink shrink-0">
                <ShieldCheck size={22} />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <span className="text-[10px] font-mono font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-brand-soft text-brand-ink">
                    {isReturningUser ? 'Membership Check' : 'Onboarding Gate'}
                  </span>
                  <span className="text-[11px] font-mono tabular-nums text-ink-faint">
                    {joinedCount}/{CHANNELS.length}
                  </span>
                </div>
                <h1 className="font-display text-lg font-bold tracking-tight text-ink mt-1">
                  Official Channels Check
                </h1>
              </div>
            </div>

            <button
              type="button"
              onClick={fetchLiveMembership}
              disabled={checkingLive}
              title="Refresh Membership Status"
              className="p-2 rounded-xl bg-surface-soft border border-border text-ink-soft hover:text-ink hover:bg-surface-hover transition-colors shrink-0"
            >
              <RefreshCw size={15} className={checkingLive ? 'animate-spin text-brand-ink' : ''} />
            </button>
          </div>

          <p className="text-xs text-ink-soft leading-relaxed mb-5">
            {isReturningUser ? (
              <>
                Already-joined channels are marked green below. Join any channel highlighted in amber/red and tap verify to continue.
              </>
            ) : (
              <>
                Join all 4 official Tasky channels below to unlock your workspace, claim{' '}
                <span className="font-mono font-bold text-ink">+200 TASKY</span> welcome bonus, and enable instant DOGS &amp; GRAM rewards.
              </>
            )}
          </p>

          {/* Channels List */}
          <div className="space-y-2.5 mb-5">
            {CHANNELS.map((ch, idx) => {
              const joinedLive = isChannelJoinedLive(ch.id);
              const missingLive = isChannelMissingLive(ch.id);
              const isClicked = clickedChannels.includes(ch.id);

              let cardClasses =
                'bg-surface-soft border-border hover:border-border-strong hover:bg-surface-hover';
              let badgeEl = (
                <span className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-xs font-semibold shrink-0 bg-brand text-white">
                  Join <ExternalLink size={12} />
                </span>
              );

              if (joinedLive) {
                cardClasses = 'bg-success-soft/60 border-success/35 hover:bg-success-soft';
                badgeEl = (
                  <span className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-xs font-semibold shrink-0 bg-success-soft text-success border border-success/25">
                    Joined ✓
                  </span>
                );
              } else if (missingLive) {
                cardClasses = isClicked
                  ? 'bg-warning-soft/50 border-warning/40 hover:bg-warning-soft/70'
                  : 'bg-danger-soft/50 border-danger/35 hover:bg-danger-soft/70';
                badgeEl = (
                  <span
                    className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-xs font-semibold shrink-0 ${
                      isClicked
                        ? 'bg-warning text-black'
                        : 'bg-danger text-white'
                    }`}
                  >
                    {isClicked ? 'Recheck' : 'Join Now'} <ExternalLink size={12} />
                  </span>
                );
              } else if (isClicked) {
                cardClasses = 'bg-brand-soft/40 border-brand/30 hover:bg-brand-soft/60';
                badgeEl = (
                  <span className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-xs font-semibold shrink-0 bg-brand-soft text-brand-ink border border-brand/25">
                    Opened <ExternalLink size={12} />
                  </span>
                );
              }

              return (
                <button
                  key={ch.id}
                  type="button"
                  onClick={() => handleOpenChannel(ch)}
                  className={`w-full flex items-center justify-between gap-3 p-3.5 rounded-2xl border text-left transition-all active:scale-[0.99] ${cardClasses}`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div
                      className={`w-8 h-8 rounded-xl flex items-center justify-center text-xs font-mono font-bold shrink-0 ${
                        joinedLive
                          ? 'bg-success/15 text-success'
                          : missingLive && !isClicked
                          ? 'bg-danger/15 text-danger'
                          : 'bg-surface border border-border text-ink-soft'
                      }`}
                    >
                      {joinedLive ? (
                        <CheckCircle2 size={16} />
                      ) : missingLive && !isClicked ? (
                        <AlertCircle size={16} />
                      ) : (
                        `0${idx + 1}`
                      )}
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-sm font-semibold text-ink truncate">{ch.name}</span>
                        <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-surface border border-border text-ink-faint">
                          {ch.tag}
                        </span>
                      </div>
                      <div className="flex items-center gap-2 mt-0.5">
                        <p className="text-xs font-mono text-ink-faint truncate">{ch.handle}</p>
                        {missingLive && !isClicked && (
                          <span className="text-[10px] font-semibold text-danger">
                            Not Joined
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  {badgeEl}
                </button>
              );
            })}
          </div>

          <AnimatePresence>
            {errorMsg && (
              <motion.div
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: 'auto' }}
                exit={{ opacity: 0, height: 0 }}
                className="mb-4 p-3 rounded-xl bg-danger-soft border border-danger/25 text-xs text-danger leading-relaxed"
              >
                {errorMsg}
              </motion.div>
            )}
          </AnimatePresence>

          {/* Action CTA */}
          <button
            type="button"
            onClick={handleVerify}
            disabled={!allReady || verifying}
            className={`w-full py-3.5 px-4 rounded-2xl font-semibold text-sm flex items-center justify-center gap-2 transition-all ${
              allReady && !verifying
                ? 'bg-brand hover:opacity-95 text-white shadow-sm active:scale-[0.99]'
                : 'bg-surface-soft border border-border text-ink-faint cursor-not-allowed'
            }`}
          >
            {verifying ? (
              <>
                <Loader2 size={16} className="animate-spin" />
                Verifying Membership...
              </>
            ) : allReady ? (
              <>
                <Sparkles size={16} />
                {isReturningUser ? 'Verify All 4 Channels & Continue' : 'Verify & Claim +200 TASKY'}
                <ArrowRight size={15} />
              </>
            ) : (
              <>
                <RefreshCw size={15} />
                Join missing channels ({joinedCount}/4)
              </>
            )}
          </button>

          {/* Support footer */}
          <div className="mt-4 pt-3 border-t border-border flex items-center justify-between text-[11px] text-ink-faint">
            <span>Having trouble verifying?</span>
            <a
              href="https://t.me/Bonkcs99"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 font-medium text-brand-ink hover:underline"
            >
              <MessageCircle size={12} />
              @Bonkcs99
            </a>
          </div>
        </div>
      </motion.div>
    </div>
  );
}
