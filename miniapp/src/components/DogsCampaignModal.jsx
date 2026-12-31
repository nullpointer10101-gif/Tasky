import React, { useState, useEffect, useCallback } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  X,
  Copy,
  Check,
  Share2,
  Users,
  Wallet,
  ArrowUpRight,
  Clock,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Sparkles,
  RefreshCw,
} from 'lucide-react';
import { getDogsStatus, requestDogsWithdrawal } from '../api';
import { useToast } from '../App';
import triggerConfetti from '../confetti';

export function DogsCampaignFloatingBubble({ user, onOpen, inline = false }) {
  if (!user) return null;

  return (
    <motion.button
      type="button"
      onClick={onOpen}
      initial={{ opacity: 0, scale: 0.9, y: 10 }}
      animate={{ opacity: 1, scale: 1, y: 0 }}
      whileTap={{ scale: 0.94 }}
      className={`${inline ? 'relative' : 'fixed z-40 bottom-[82px] right-2.5 md:bottom-6 md:right-6'} w-12 h-12 rounded-2xl bg-surface/90 backdrop-blur-md border border-warning/45 shadow-lg hover:bg-surface-hover transition-all flex flex-col items-center justify-center gap-0.5`}
      aria-label="Open 100 DOGS Referral Campaign"
    >
      <span className="absolute -top-1.5 -right-1.5 px-1.5 py-0.5 rounded-full bg-warning text-black text-[8px] font-mono font-black leading-none shadow">
        100
      </span>
      <span className="text-base leading-none" aria-hidden="true">
        🦴
      </span>
      <span className="text-[8.5px] font-mono font-bold text-warning leading-none">
        DOGS
      </span>
    </motion.button>
  );
}

export default function DogsCampaignModal({ isOpen, onClose, user, tgUser, refreshUser }) {
  const { showToast } = useToast();
  const telegramId = user?.telegram_id || tgUser?.id;

  const [status, setStatus] = useState(null);
  const [loading, setLoading] = useState(true);
  const [walletAddress, setWalletAddress] = useState('');
  const [withdrawing, setWithdrawing] = useState(false);
  const [maxLimitModal, setMaxLimitModal] = useState(null);
  const [activeTab, setActiveTab] = useState('claims'); // 'claims' | 'friends'
  const [copied, setCopied] = useState(false);
  const [cooldownStr, setCooldownStr] = useState('');
  const [unlockTimeStr, setUnlockTimeStr] = useState('');
  const [currentTimeStr, setCurrentTimeStr] = useState('');

  const loadCampaign = useCallback(async (silent = false) => {
    if (!telegramId) return;
    if (!silent) setLoading(true);
    try {
      const { data, error } = await getDogsStatus(telegramId);
      if (!error && data) {
        setStatus(data);
        if (data.wallet_address) {
          setWalletAddress((prev) => prev || data.wallet_address);
        }
      }
    } catch (err) {
      console.error('Failed to fetch DOGS campaign status:', err);
    } finally {
      if (!silent) setLoading(false);
    }
  }, [telegramId]);

  useEffect(() => {
    if (isOpen && telegramId) {
      loadCampaign(false);
    }
  }, [isOpen, telegramId, loadCampaign]);

  const withdrawals = status?.withdrawals || [];
  const hasInFlight = withdrawals.some(
    (w) => w.status === 'pending' || w.status === 'processing'
  );

  useEffect(() => {
    if (!isOpen || !hasInFlight || !telegramId) return;
    const interval = setInterval(() => {
      loadCampaign(true);
    }, 4000);
    return () => clearInterval(interval);
  }, [isOpen, hasInFlight, telegramId, loadCampaign]);

  const dogsBalance = Number(status?.dogs_balance ?? user?.dogs_balance ?? 0);
  const minWithdrawal = Number(status?.effective_min_withdrawal ?? status?.min_withdrawal ?? 100);
  const maxWithdrawal =
    status?.max_withdrawal !== undefined && status?.max_withdrawal !== null
      ? Number(status.max_withdrawal)
      : null;
  const isFirstWithdrawal = Boolean(status?.is_first_withdrawal);
  const withdrawalFeePercent = Number(status?.withdrawal_fee_percent ?? 10);
  const campaignWithdrawAmount =
    maxWithdrawal !== null ? Math.min(dogsBalance, maxWithdrawal) : dogsBalance;
  const campaignFeeAmount = parseFloat(((campaignWithdrawAmount * withdrawalFeePercent) / 100).toFixed(2));
  const campaignNetAmount = parseFloat((campaignWithdrawAmount - campaignFeeAmount).toFixed(2));
  const rewardPerReferral = Number(status?.reward_per_referral ?? 100);
  const tasksRequired = Number(status?.tasks_required ?? 3);
  const validReferrals = Number(status?.valid_referrals ?? status?.dogs_referrals_count ?? 0);
  const totalReferrals = Number(status?.total_referrals ?? 0);
  const adsWatched = Number(status?.total_ads_watched ?? user?.total_ads_watched ?? 0);
  const minAdsRequired = Number(status?.min_ads_required ?? 5);
  const hasEnoughAds = adsWatched >= minAdsRequired;
  const dailyLimit = Number(status?.daily_withdrawal_limit ?? 1);
  const dailyUsed = Number(status?.daily_withdrawals_used ?? 0);
  const hasReachedDailyLimit = Boolean(status?.has_reached_daily_limit || dailyUsed >= dailyLimit);
  const nextWithdrawalAt = status?.next_withdrawal_at || null;
  const serverNow = status?.server_now || null;
  const secondsUntilNextWithdrawal = status?.seconds_until_next_withdrawal ?? null;
  const recentRewards = status?.recent_rewards || [];
  const canWithdraw = dogsBalance >= minWithdrawal && !hasInFlight && !hasReachedDailyLimit && hasEnoughAds;

  useEffect(() => {
    if (!isOpen || !hasReachedDailyLimit || (!nextWithdrawalAt && !secondsUntilNextWithdrawal)) {
      setCooldownStr('');
      setUnlockTimeStr('');
      setCurrentTimeStr('');
      return;
    }

    const serverNowMs = serverNow ? new Date(serverNow).getTime() : Date.now();
    const serverOffset = Number.isFinite(serverNowMs) ? serverNowMs - Date.now() : 0;
    const rawTargetMs = nextWithdrawalAt ? new Date(nextWithdrawalAt).getTime() : NaN;
    const fallbackTargetMs = Number.isFinite(Number(secondsUntilNextWithdrawal))
      ? Date.now() + Number(secondsUntilNextWithdrawal) * 1000
      : NaN;
    const targetMs = Number.isFinite(rawTargetMs) ? rawTargetMs - serverOffset : fallbackTargetMs;

    if (!Number.isFinite(targetMs)) {
      setCooldownStr('');
      setUnlockTimeStr('');
      return;
    }

    setUnlockTimeStr(
      new Date(targetMs).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    );

    const tick = () => {
      const now = Date.now();
      setCurrentTimeStr(
        new Date(now).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })
      );
      const diff = Math.max(0, targetMs - now);
      if (diff <= 0) {
        setCooldownStr('00:00:00');
        loadCampaign(true);
        return;
      }
      const h = Math.floor(diff / 3600000);
      const m = Math.floor((diff % 3600000) / 60000);
      const s = Math.floor((diff % 60000) / 1000);
      setCooldownStr(
        `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
      );
    };
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [isOpen, hasReachedDailyLimit, nextWithdrawalAt, secondsUntilNextWithdrawal, serverNow, loadCampaign]);

  const referralLink = `https://t.me/TaskyAppbot?start=${user?.referral_code || telegramId || ''}`;

  const handleCopyLink = async () => {
    try {
      await navigator.clipboard.writeText(referralLink);
      setCopied(true);
      showToast('Invite link copied!', 'success');
      setTimeout(() => setCopied(false), 2000);
    } catch {
      showToast('Could not copy link', 'error');
    }
  };

  const handleShare = () => {
    const shareText = `Earn ${rewardPerReferral} DOGS per friend & daily DOGS rewards on Tasky! Join via my link:`;
    const shareUrl = `https://t.me/share/url?url=${encodeURIComponent(referralLink)}&text=${encodeURIComponent(shareText)}`;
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

  const executeCampaignWithdraw = async (amountToWithdraw, cleanWallet) => {
    setWithdrawing(true);
    try {
      const { data, error } = await requestDogsWithdrawal(
        telegramId,
        amountToWithdraw,
        cleanWallet,
        'campaign'
      );
      if (error || !data?.success) {
        showToast(error || data?.error || 'Withdrawal request failed.', 'error');
        return;
      }

      triggerConfetti({ particleCount: 100, spread: 75, origin: { y: 0.6 } });
      const netAmt = Number(data.net_amount ?? amountToWithdraw);
      showToast(data.message || `Queued! ${netAmt} DOGS will be auto-paid.`, 'success');
      await loadCampaign(true);
      if (refreshUser) refreshUser();
    } catch (err) {
      console.error('DOGS campaign withdraw error:', err);
      showToast('Network error submitting withdrawal.', 'error');
    } finally {
      setWithdrawing(false);
    }
  };

  const handleWithdraw = async () => {
    const cleanWallet = walletAddress.trim();
    if (!cleanWallet || cleanWallet.length < 15) {
      showToast('Enter a valid TON wallet address for DOGS payout.', 'error');
      return;
    }
    if (hasReachedDailyLimit) {
      showToast(`Daily limit reached (${dailyUsed}/${dailyLimit}). You can withdraw DOGS up to ${dailyLimit} times per 24h.`, 'error');
      return;
    }
    if (!hasEnoughAds) {
      showToast(`Watch at least ${minAdsRequired} ads first (${adsWatched}/${minAdsRequired} watched) to verify your account before withdrawing DOGS.`, 'error');
      return;
    }
    if (dogsBalance < minWithdrawal) {
      showToast(
        isFirstWithdrawal
          ? `Minimum 1st withdrawal is ${minWithdrawal} DOGS.`
          : `Minimum withdrawal from your 2nd withdrawal onwards is ${minWithdrawal} DOGS.`,
        'error'
      );
      return;
    }

    if (maxWithdrawal !== null && dogsBalance > maxWithdrawal) {
      setMaxLimitModal({ maxLimit: maxWithdrawal, requested: dogsBalance, wallet: cleanWallet });
      return;
    }

    await executeCampaignWithdraw(campaignWithdrawAmount, cleanWallet);
  };

  return (
    <AnimatePresence>
      {isOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-sm p-0 sm:p-4"
          onClick={onClose}
        >
          <motion.div
            initial={{ opacity: 0, y: 24, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 24, scale: 0.98 }}
            transition={{ duration: 0.2 }}
            onClick={(e) => e.stopPropagation()}
            className="w-full sm:max-w-md bg-surface border border-border rounded-t-3xl sm:rounded-3xl shadow-2xl overflow-hidden max-h-[90vh] flex flex-col"
          >
            {/* Header */}
            <div className="px-5 py-4 border-b border-border flex items-center justify-between gap-3 shrink-0">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-2xl bg-warning/10 border border-warning/25 flex items-center justify-center text-lg">
                  🦴
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <h2 className="font-display text-base font-bold text-ink">DOGS Sprint</h2>
                    <span className="text-[10px] font-mono font-semibold px-2 py-0.5 rounded-full bg-success/10 text-success border border-success/20">
                      Auto Payout
                    </span>
                  </div>
                  <p className="text-xs text-ink-faint">
                    +{rewardPerReferral} DOGS per friend ({tasksRequired} tasks completed)
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="p-2 rounded-xl text-ink-soft hover:text-ink hover:bg-surface-soft transition-colors"
                aria-label="Close DOGS Campaign"
              >
                <X size={18} />
              </button>
            </div>

            {/* Body */}
            <div className="p-5 overflow-y-auto space-y-4 flex-1">
              {loading ? (
                <div className="py-12 flex flex-col items-center justify-center gap-2 text-ink-faint">
                  <Loader2 size={22} className="animate-spin text-brand" />
                  <span className="text-xs font-mono">Loading campaign telemetry...</span>
                </div>
              ) : (
                <>
                  {/* Stats Bento */}
                  <div className="grid grid-cols-2 gap-3">
                    <div className="p-3.5 rounded-2xl bg-surface-soft border border-border">
                      <span className="text-[11px] font-medium text-ink-faint block">
                        Campaign Balance
                      </span>
                      <div className="flex items-baseline gap-1 mt-1">
                        <span className="font-mono text-2xl font-bold text-ink tabular-nums">
                          {dogsBalance.toLocaleString()}
                        </span>
                        <span className="text-xs font-mono font-semibold text-warning">DOGS</span>
                      </div>
                      <span className="text-[10px] font-mono text-ink-faint mt-1 block">
                        Min payout: {minWithdrawal} DOGS
                      </span>
                    </div>

                    <div className="p-3.5 rounded-2xl bg-surface-soft border border-border">
                      <span className="text-[11px] font-medium text-ink-faint block">
                        Qualified Friends
                      </span>
                      <div className="flex items-baseline gap-1.5 mt-1">
                        <span className="font-mono text-2xl font-bold text-ink tabular-nums">
                          {validReferrals}
                        </span>
                        <span className="text-xs font-mono text-ink-faint">
                          / {totalReferrals} joined
                        </span>
                      </div>
                      <span className="text-[10px] font-mono text-success mt-1 block">
                        {tasksRequired} tasks = +{rewardPerReferral} DOGS
                      </span>
                    </div>
                  </div>

                  {/* Progress toward Min Withdrawal */}
                  <div className="p-3.5 rounded-2xl bg-surface-soft border border-border">
                    <div className="flex items-center justify-between text-xs mb-2">
                      <span className="font-medium text-ink-soft">Claim Threshold</span>
                      <span className="font-mono font-semibold text-ink tabular-nums">
                        {Math.min(dogsBalance, minWithdrawal)} / {minWithdrawal} DOGS
                      </span>
                    </div>
                    <div className="w-full h-2 rounded-full bg-surface border border-border overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all duration-300 ${
                          dogsBalance >= minWithdrawal ? 'bg-success' : 'bg-brand'
                        }`}
                        style={{
                          width: `${Math.min(100, (dogsBalance / Math.max(1, minWithdrawal)) * 100)}%`,
                        }}
                      />
                    </div>
                  </div>

                  {/* Invite Share Row */}
                  <div className="p-4 rounded-2xl bg-surface-soft border border-border space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-ink flex items-center gap-1.5">
                        <Users size={14} className="text-brand" />
                        Campaign Referral Link
                      </span>
                      <span className="text-[10px] font-mono text-ink-faint">Instant credit</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <div className="flex-1 px-3 py-2 rounded-xl bg-surface border border-border text-xs font-mono text-ink-soft truncate">
                        {referralLink}
                      </div>
                      <button
                        type="button"
                        onClick={handleCopyLink}
                        className="p-2.5 rounded-xl bg-surface border border-border hover:bg-surface-hover text-ink transition-colors shrink-0"
                        aria-label="Copy link"
                      >
                        {copied ? <Check size={15} className="text-success" /> : <Copy size={15} />}
                      </button>
                      <button
                        type="button"
                        onClick={handleShare}
                        className="px-3.5 py-2.5 rounded-xl bg-brand text-white text-xs font-semibold inline-flex items-center gap-1.5 shrink-0 hover:opacity-95"
                      >
                        <Share2 size={14} />
                        Invite
                      </button>
                    </div>
                  </div>

                  {/* Campaign Withdrawal Form */}
                  <div className="p-4 rounded-2xl bg-surface-soft border border-border space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <label className="text-xs font-semibold text-ink flex items-center gap-1.5">
                        <Wallet size={14} className="text-warning" />
                        TON Wallet for DOGS
                      </label>
                      {hasInFlight ? (
                        <span className="text-[10px] font-mono text-brand-ink inline-flex items-center gap-1">
                          <RefreshCw size={10} className="animate-spin" />
                          Syncing payout...
                        </span>
                      ) : (
                        <span className={`text-[10px] font-mono font-semibold tabular-nums ${hasReachedDailyLimit ? 'text-danger' : 'text-ink-faint'}`}>
                          Daily Limit: {dailyUsed}/{dailyLimit}
                        </span>
                      )}
                    </div>
                    <input
                      type="text"
                      value={walletAddress}
                      onChange={(e) => setWalletAddress(e.target.value)}
                      placeholder="UQ... or EQ... TON wallet address"
                      className="w-full px-3.5 py-2.5 rounded-xl bg-surface border border-border text-xs font-mono text-ink placeholder:text-ink-faint focus:outline-none focus:border-brand"
                    />
                    {!hasEnoughAds && (
                      <p className="text-[11px] font-medium text-warning bg-warning-soft border border-warning/30 rounded-lg px-2.5 py-1.5 text-center">
                        🛡️ Watch at least <strong>{minAdsRequired} ads</strong> in the Mini App before withdrawing DOGS (
                        <strong className="font-mono">{adsWatched}/{minAdsRequired}</strong> watched).
                      </p>
                    )}

                    {dogsBalance >= minWithdrawal && withdrawalFeePercent > 0 && (
                      <div className="rounded-xl bg-surface border border-border px-3 py-2 flex items-center justify-between text-[11px] font-mono tabular-nums">
                        <span className="text-ink-soft">
                          Fee ({withdrawalFeePercent}%): <strong className="text-danger">-{campaignFeeAmount} DOGS</strong>
                        </span>
                        <span className="text-ink-soft">
                          Receive: <strong className="text-success">{campaignNetAmount} DOGS</strong>
                        </span>
                      </div>
                    )}

                    <button
                      type="button"
                      onClick={handleWithdraw}
                      disabled={!canWithdraw || withdrawing}
                      className={`w-full py-3 rounded-xl font-semibold text-xs flex items-center justify-center gap-2 transition-all ${
                        canWithdraw && !withdrawing
                          ? 'bg-brand text-white hover:opacity-95 active:scale-[0.99]'
                          : 'bg-surface border border-border text-ink-faint cursor-not-allowed'
                      }`}
                    >
                      {withdrawing ? (
                        <>
                          <Loader2 size={14} className="animate-spin" />
                          Processing Auto-Payout...
                        </>
                      ) : hasInFlight ? (
                        <>
                          <Clock size={14} />
                          Payout In Progress...
                        </>
                      ) : hasReachedDailyLimit ? (
                        <span className="inline-flex items-center gap-1.5 font-mono tabular-nums">
                          <Clock size={14} />
                          {cooldownStr
                            ? `Next Withdraw in ${cooldownStr} (${dailyUsed}/${dailyLimit})`
                            : `Daily Limit Reached (${dailyUsed}/${dailyLimit} Today)`}
                        </span>
                      ) : !hasEnoughAds ? (
                        <>Watch {minAdsRequired - adsWatched} More Ad(s) to Unlock ({adsWatched}/{minAdsRequired})</>
                      ) : dogsBalance < minWithdrawal ? (
                        <>Need {minWithdrawal - dogsBalance} more DOGS to withdraw</>
                      ) : (
                        <>
                          <Sparkles size={14} />
                          Claim {dogsBalance.toLocaleString()} DOGS Now
                          <ArrowUpRight size={14} />
                        </>
                      )}
                    </button>
                    {hasReachedDailyLimit && unlockTimeStr && (
                      <p className="text-[11px] font-mono text-ink-soft text-center tabular-nums">
                        Unlocks at <strong className="text-ink">{unlockTimeStr}</strong> · Current time: {currentTimeStr}
                      </p>
                    )}
                  </div>

                  {/* Activity Tabs */}
                  <div>
                    <div className="flex items-center gap-1 p-1 rounded-xl bg-surface-soft border border-border mb-3">
                      <button
                        type="button"
                        onClick={() => setActiveTab('claims')}
                        className={`flex-1 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                          activeTab === 'claims'
                            ? 'bg-surface text-ink shadow-sm border border-border'
                            : 'text-ink-faint hover:text-ink'
                        }`}
                      >
                        Payouts ({withdrawals.length})
                      </button>
                      <button
                        type="button"
                        onClick={() => setActiveTab('friends')}
                        className={`flex-1 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                          activeTab === 'friends'
                            ? 'bg-surface text-ink shadow-sm border border-border'
                            : 'text-ink-faint hover:text-ink'
                        }`}
                      >
                        Credits ({recentRewards.length})
                      </button>
                    </div>

                    {activeTab === 'claims' ? (
                      withdrawals.length === 0 ? (
                        <p className="text-center text-xs text-ink-faint py-4">
                          No DOGS campaign payouts yet.
                        </p>
                      ) : (
                        <div className="space-y-2">
                          {withdrawals.slice(0, 6).map((w) => (
                            <div
                              key={w.id}
                              className="px-3.5 py-2.5 rounded-xl bg-surface-soft border border-border flex items-center justify-between gap-2"
                            >
                              <div className="min-w-0">
                                <span className="font-mono text-xs font-bold text-ink block tabular-nums">
                                  {Number(w.dogs_amount || 0).toLocaleString()} DOGS
                                </span>
                                <span className="font-mono text-[10px] text-ink-faint truncate block">
                                  {w.wallet_address}
                                </span>
                              </div>
                              <span
                                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-mono font-semibold ${
                                  w.status === 'paid' || w.status === 'approved'
                                    ? 'bg-success/10 text-success'
                                    : w.status === 'rejected' || w.status === 'failed'
                                    ? 'bg-danger/10 text-danger'
                                    : 'bg-warning/10 text-warning'
                                }`}
                              >
                                {w.status === 'paid' || w.status === 'approved' ? (
                                  <CheckCircle2 size={10} />
                                ) : w.status === 'rejected' || w.status === 'failed' ? (
                                  <AlertCircle size={10} />
                                ) : (
                                  <Clock size={10} />
                                )}
                                {w.status}
                              </span>
                            </div>
                          ))}
                        </div>
                      )
                    ) : recentRewards.length === 0 ? (
                      <p className="text-center text-xs text-ink-faint py-4">
                        Invite friends to earn +{rewardPerReferral} DOGS when they complete {tasksRequired} tasks.
                      </p>
                    ) : (
                      <div className="space-y-2">
                        {recentRewards.slice(0, 8).map((r, i) => (
                          <div
                            key={r.id || i}
                            className="px-3.5 py-2.5 rounded-xl bg-surface-soft border border-border flex items-center justify-between"
                          >
                            <span className="text-xs font-medium text-ink truncate">
                              {r.referred_username ? `@${r.referred_username}` : `Friend #${i + 1}`}
                            </span>
                            <span className="font-mono text-xs font-bold text-success tabular-nums">
                              +{Number(r.amount || rewardPerReferral)} DOGS
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </>
              )}
            </div>
          </motion.div>

          {maxLimitModal && (
            <div
              className="fixed inset-0 z-[60] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
              onClick={(e) => {
                e.stopPropagation();
                setMaxLimitModal(null);
              }}
            >
              <div
                className="w-full max-w-sm bg-surface border border-warning/30 rounded-3xl p-6 space-y-4 shadow-2xl relative"
                onClick={(e) => e.stopPropagation()}
              >
                <button
                  type="button"
                  onClick={() => setMaxLimitModal(null)}
                  className="absolute top-4 right-4 w-8 h-8 rounded-xl bg-surface-soft flex items-center justify-center text-ink-soft hover:text-ink"
                >
                  <X size={16} />
                </button>
                <div className="flex items-center gap-3 pr-8">
                  <div className="w-11 h-11 rounded-2xl bg-warning-soft border border-warning/30 flex items-center justify-center text-xl shrink-0">
                    🦴
                  </div>
                  <div>
                    <h3 className="text-base font-bold text-ink leading-tight">Withdrawal Limit Reached</h3>
                    <p className="text-xs text-ink-soft mt-0.5">Standard Account Limit</p>
                  </div>
                </div>
                <div className="bg-surface-soft border border-border rounded-2xl p-4 space-y-2 text-xs text-ink-soft leading-relaxed">
                  <p>
                    Normal accounts can withdraw up to{' '}
                    <strong className="text-ink font-mono">
                      {Number(maxLimitModal.maxLimit || 2000).toLocaleString()} DOGS
                    </strong>{' '}
                    per withdrawal.
                  </p>
                  <p>
                    Your balance is{' '}
                    <strong className="text-warning font-mono">
                      {Number(maxLimitModal.requested || 0).toLocaleString()} DOGS
                    </strong>
                    . You can withdraw{' '}
                    <strong className="text-ink font-mono">
                      {Number(maxLimitModal.maxLimit || 2000).toLocaleString()} DOGS
                    </strong>{' '}
                    now or purchase a <strong className="text-ink">DOGS Plan</strong> to remove the maximum withdrawal limit.
                  </p>
                </div>
                <div className="space-y-2 pt-1">
                  <button
                    type="button"
                    onClick={async () => {
                      const { maxLimit, wallet } = maxLimitModal;
                      setMaxLimitModal(null);
                      await executeCampaignWithdraw(maxLimit, wallet);
                    }}
                    className="w-full py-2.5 px-4 rounded-xl bg-brand text-black font-bold text-xs hover:opacity-90 transition-opacity"
                  >
                    Withdraw {Number(maxLimitModal.maxLimit || 2000).toLocaleString()} DOGS Now
                  </button>
                  <button
                    type="button"
                    onClick={() => setMaxLimitModal(null)}
                    className="w-full py-2.5 px-4 rounded-xl bg-surface-soft border border-border text-ink font-semibold text-xs hover:bg-surface-hover transition-colors"
                  >
                    Close
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </AnimatePresence>
  );
}
