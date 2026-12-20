import React, { useState, useEffect } from 'react';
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
} from 'lucide-react';
import { useToast } from '../App';
import { verifyChannels } from '../api';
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

  const [verifying, setVerifying] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    try {
      localStorage.setItem(storageKey, JSON.stringify(clickedChannels));
    } catch {
      // ignore storage errors
    }
  }, [clickedChannels, storageKey]);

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

  const allClicked = CHANNELS.every((c) => clickedChannels.includes(c.id));
  const completedCount = CHANNELS.filter((c) => clickedChannels.includes(c.id)).length;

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
        const msg =
          error ||
          data?.error ||
          'Could not verify membership in all 4 channels yet. Please ensure you joined each channel.';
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
            style={{ width: `${(completedCount / CHANNELS.length) * 100}%` }}
          />
        </div>

        <div className="p-6">
          {/* Header */}
          <div className="flex items-start justify-between gap-3 mb-5">
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-2xl bg-brand-soft border border-brand/25 flex items-center justify-center text-brand-ink shrink-0">
                <ShieldCheck size={22} />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <span className="text-[10px] font-mono font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-brand-soft text-brand-ink">
                    {isReturningUser ? 'One-Time Check' : 'Onboarding Gate'}
                  </span>
                  <span className="text-[11px] font-mono tabular-nums text-ink-faint">
                    {completedCount}/{CHANNELS.length}
                  </span>
                </div>
                <h1 className="font-display text-lg font-bold tracking-tight text-ink mt-1">
                  Join Official Channels
                </h1>
              </div>
            </div>
          </div>

          <p className="text-xs text-ink-soft leading-relaxed mb-5">
            {isReturningUser ? (
              <>
                One-time confirmation: make sure you&apos;ve joined all 4 official Tasky channels (Main, Community, Payouts &amp; AlphaDrop) to keep your account active and receive daily drops.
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
              const isClicked = clickedChannels.includes(ch.id);
              return (
                <button
                  key={ch.id}
                  type="button"
                  onClick={() => handleOpenChannel(ch)}
                  className={`w-full flex items-center justify-between gap-3 p-3.5 rounded-2xl border text-left transition-all active:scale-[0.99] ${
                    isClicked
                      ? 'bg-success-soft/60 border-success/35 hover:bg-success-soft'
                      : 'bg-surface-soft border-border hover:border-border-strong hover:bg-surface-hover'
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div
                      className={`w-8 h-8 rounded-xl flex items-center justify-center text-xs font-mono font-bold shrink-0 ${
                        isClicked
                          ? 'bg-success/15 text-success'
                          : 'bg-surface border border-border text-ink-soft'
                      }`}
                    >
                      {isClicked ? <CheckCircle2 size={16} /> : `0${idx + 1}`}
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-semibold text-ink truncate">{ch.name}</span>
                        <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-surface border border-border text-ink-faint">
                          {ch.tag}
                        </span>
                      </div>
                      <p className="text-xs font-mono text-ink-faint truncate">{ch.handle}</p>
                    </div>
                  </div>

                  <span
                    className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-xs font-semibold shrink-0 ${
                      isClicked
                        ? 'bg-success-soft text-success border border-success/25'
                        : 'bg-brand text-white'
                    }`}
                  >
                    {isClicked ? 'Joined' : 'Join'}
                    <ExternalLink size={12} />
                  </span>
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
            disabled={!allClicked || verifying}
            className={`w-full py-3.5 px-4 rounded-2xl font-semibold text-sm flex items-center justify-center gap-2 transition-all ${
              allClicked && !verifying
                ? 'bg-brand hover:opacity-95 text-white shadow-sm active:scale-[0.99]'
                : 'bg-surface-soft border border-border text-ink-faint cursor-not-allowed'
            }`}
          >
            {verifying ? (
              <>
                <Loader2 size={16} className="animate-spin" />
                Checking Membership...
              </>
            ) : allClicked ? (
              <>
                <Sparkles size={16} />
                {isReturningUser ? 'Verify All 4 Channels & Continue' : 'Verify & Claim +200 TASKY'}
                <ArrowRight size={15} />
              </>
            ) : (
              <>
                <RefreshCw size={15} />
                Open all 4 channels ({completedCount}/4)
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
