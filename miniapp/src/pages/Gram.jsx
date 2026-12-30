import React, { useState, useEffect, useRef, useCallback } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Coins,
  Wallet,
  CheckCircle2,
  Clock,
  AlertCircle,
  Loader2,
  Sparkles,
  Play,
  Lock,
  Gem,
  Trophy,
  Copy,
  RefreshCw,
  ShieldCheck,
  Flame,
  ExternalLink,
  X,
  Check,
  Users,
} from 'lucide-react';
import { useTonAddress, useTonConnectUI } from '@tonconnect/ui-react';
import { useToast } from '../App';
import { useTranslation } from '../i18n/I18nContext';
import { getGramStatus, claimGramReward, watchGramAd, startWatchGramAd, verifyGramSuffix } from '../api';
import triggerConfetti from '../confetti';
import { showRewardedAd, prefetchGramAd } from '../adUtils';
import Card from '../components/Card';
import Button from '../components/Button';

const SUFFIX = '| Tasky 🐾';

export default function Gram({ user, refreshUser }) {
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isWatchingAd, setIsWatchingAd] = useState(false);
  const adStageTimerRef = useRef(null);
  const [status, setStatus] = useState(null);
  const [loading, setLoading] = useState(true);
  const [showSuccessModal, setShowSuccessModal] = useState(false);
  const [claimCountdown, setClaimCountdown] = useState('');
  const [streakCount, setStreakCount] = useState(0);
  const [rewardCelebration, setRewardCelebration] = useState(null);
  const [copiedRef, setCopiedRef] = useState(false);
  const { showToast } = useToast();
  const { t } = useTranslation();

  const refCode = status?.referral_code || user?.referral_code || user?.telegram_id || '';
  const refLink = `https://t.me/TaskyAppbot?start=${refCode}`;

  const handleShareReferral = () => {
    const text = encodeURIComponent('Join Tasky & claim free 0.02 GRAM daily directly to your TON wallet!');
    const shareUrl = `https://t.me/share/url?url=${encodeURIComponent(refLink)}&text=${text}`;
    if (window.Telegram?.WebApp?.openTelegramLink) {
      window.Telegram.WebApp.openTelegramLink(shareUrl);
    } else {
      window.open(shareUrl, '_blank');
    }
  };

  const handleCopyReferral = () => {
    navigator.clipboard
      .writeText(refLink)
      .then(() => {
        setCopiedRef(true);
        showToast('Referral link copied!', 'success');
        setTimeout(() => setCopiedRef(false), 2500);
      })
      .catch(() => showToast('Failed to copy link', 'error'));
  };

  const [suffixOk, setSuffixOk] = useState(false);
  const [suffixChecking, setSuffixChecking] = useState(false);
  const [suffixCopied, setSuffixCopied] = useState(false);
  const [suffixError, setSuffixError] = useState('');
  const [showSuffixErrorModal, setShowSuffixErrorModal] = useState(false);

  const checkSuffix = useCallback(
    async (silent = false) => {
      if (!user?.telegram_id) return false;
      setSuffixChecking(true);
      if (!silent) setSuffixError('');
      try {
        const { data, error } = await verifyGramSuffix(user.telegram_id);
        if (error) {
          setSuffixOk(false);
          if (!silent) setSuffixError(error);
          return false;
        }
        const ok = !!data?.has_suffix;
        setSuffixOk(ok);
        if (!silent) {
          if (ok) showToast('Name suffix confirmed! Ready to claim.', 'success');
          else setSuffixError("Suffix not found in your Telegram name. Please add '| Tasky 🐾' to the end of your name.");
        }
        return ok;
      } catch {
        setSuffixOk(false);
        if (!silent) setSuffixError('Could not verify name. Please try again.');
        return false;
      } finally {
        setSuffixChecking(false);
      }
    },
    [user?.telegram_id]
  );

  useEffect(() => {
    checkSuffix(true);
  }, [checkSuffix]);
  useEffect(() => {
    prefetchGramAd();
  }, []);

  useEffect(() => {
    if (!isWatchingAd) return;
    const t = setTimeout(() => {
      setIsWatchingAd(false);
      showToast('Ad session ended. Tap to try again.', 'info');
    }, 80000);
    return () => clearTimeout(t);
  }, [isWatchingAd]);

  const recheckName = useCallback(() => checkSuffix(false), [checkSuffix]);

  const copySuffix = () => {
    navigator.clipboard
      .writeText(SUFFIX)
      .then(() => {
        setSuffixCopied(true);
        setTimeout(() => setSuffixCopied(false), 2500);
      })
      .catch(() => showToast('Copy failed – paste manually: | Tasky 🐾', 'error'));
  };

  const tonAddress = useTonAddress();
  const [tonConnectUI] = useTonConnectUI();
  const isWalletConnected = !!tonAddress || !!status?.gram_wallet_address;

  const fetchStatus = async () => {
    try {
      if (status === null) setLoading(true);
      const res = await getGramStatus(user?.telegram_id || '123456');
      if (res.data) setStatus(res.data);
    } catch (err) {
      console.error('Failed to fetch Gram status:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (user?.telegram_id) fetchStatus();
  }, [user?.telegram_id]);

  const reqAdexium = 50;
  const totalAdsNeeded = 50;
  const currentAdexium = Math.min(reqAdexium, status?.adexium_ads_watched_today ?? status?.monetag_ads_watched_today ?? 0);

  useEffect(() => {
    const claimTimeStr = status?.last_claim_time || status?.recent_claim?.requested_at;
    if (!status?.claimed_in_last_24h || !claimTimeStr) {
      setClaimCountdown('');
      return;
    }
    let intervalId;
    const updateTimer = () => {
      const claimTime = new Date(claimTimeStr).getTime();
      const unlockTime = claimTime + 24 * 60 * 60 * 1000;
      const diff = unlockTime - Date.now();
      if (diff <= 0) {
        clearInterval(intervalId);
        setClaimCountdown('');
        fetchStatus();
      } else {
        const h = Math.floor(diff / (1000 * 60 * 60));
        const m = Math.floor((diff % (1000 * 60 * 60)) / (1000 * 60));
        const s = Math.floor((diff % (1000 * 60)) / 1000);
        setClaimCountdown(`${h.toString().padStart(2, '0')}:${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`);
      }
    };
    updateTimer();
    intervalId = setInterval(updateTimer, 1000);
    return () => clearInterval(intervalId);
  }, [status]);

  const handleWatchAd = async () => {
    if (status?.last_ad_time) {
      const secs = (Date.now() - new Date(status.last_ad_time).getTime()) / 1000;
      if (secs < 1) {
        showToast('Wait a second before next ad.', 'info');
        return;
      }
    }

    if (currentAdexium >= reqAdexium) {
      showToast(`You have already completed all ${reqAdexium} ads today!`, 'info');
      return;
    }

    setIsWatchingAd(true);
    try {
      // Ensure server ad session is created BEFORE showing the ad so valid views always credit
      const startRes = await startWatchGramAd(user?.telegram_id, 'adexium').catch(() => null);
      const sessionToken = startRes?.data?.session_token || null;
      if (!sessionToken) {
        showToast(startRes?.error || 'Could not start ad verification. Please tap Watch Ad again.', 'error');
        return;
      }

      const adResult = await showRewardedAd('adexium');
      if (!adResult.success) {
        showToast(adResult.error || 'You must watch the entire ad to get progress.', 'error');
        return;
      }

      const networkName = adResult.network === 'miniads'
        ? 'Mini Ads'
        : adResult.network === 'gigapub'
          ? 'GigaPub'
          : 'Adexium';

      const res = await watchGramAd(user?.telegram_id, adResult.network || 'adexium', sessionToken);
      const resPayload = res?.data || res;
      const resError = res?.error || (resPayload && resPayload.error);

      if (resError) {
        showToast(resError, 'error');
      } else {
        showToast(`+1 Ad Verified via ${networkName}!`, 'success');
        const newCount = (status?.ads_watched_today || 0) + 1;
        const newStreak = streakCount + 1;
        setStreakCount(newStreak);

        const serverAdexium =
          resPayload?.adexium_ads_watched_today !== undefined
            ? resPayload?.adexium_ads_watched_today
            : resPayload?.monetag_ads_watched_today;
        const updatedAdexium = serverAdexium !== undefined ? serverAdexium : currentAdexium + 1;
        const isComplete = updatedAdexium >= reqAdexium;

        if (isComplete) {
          triggerConfetti({ particleCount: 200, spread: 100, origin: { y: 0.5 } });
        } else {
          triggerConfetti({ particleCount: 60, spread: 60, origin: { y: 0.65 } });
        }

        setRewardCelebration({
          count: newCount,
          left: Math.max(0, totalAdsNeeded - updatedAdexium),
          pct: Math.min(100, Math.round((updatedAdexium / totalAdsNeeded) * 100)),
          streak: newStreak,
          network: networkName,
          message: isComplete
            ? `${totalAdsNeeded}/${totalAdsNeeded} reached! 0.02 GRAM is ready to claim.`
            : `${updatedAdexium} ads completed — ${totalAdsNeeded - updatedAdexium} remaining.`,
        });

        await fetchStatus();
        if (refreshUser) refreshUser();
      }
    } catch {
      showToast('Failed to log ad completion', 'error');
    } finally {
      if (Array.isArray(adStageTimerRef.current)) adStageTimerRef.current.forEach(clearTimeout);
      setIsWatchingAd(false);
    }
  };

  const handleClaim = async () => {
    setIsSubmitting(true);
    setSuffixError('');
    try {
      if (status?.requires_referrals && !status?.referral_requirement_met) {
        showToast(
          `Invite at least 2 friends to unlock your 0.02 GRAM reward! (${status?.total_referrals || 0}/2 invited)`,
          'error'
        );
        setIsSubmitting(false);
        return;
      }

      const ok = await checkSuffix(true);
      if (!ok) {
        setSuffixError("Suffix not found in your Telegram name. Please add '| Tasky 🐾' to the end of your name.");
        setShowSuffixErrorModal(true);
        return;
      }
      const targetWallet = tonAddress || status?.gram_wallet_address || user?.wallet_address || '';
      const { data, error } = await claimGramReward(user?.telegram_id || '123456', targetWallet);
      if (error) {
        showToast(error, 'error');
      } else if (data?.success) {
        triggerConfetti({ particleCount: 150, spread: 90, origin: { y: 0.6 } });
        setShowSuccessModal(true);
        fetchStatus();
      }
    } catch {
      showToast('Connection error. Please try again.', 'error');
    } finally {
      setIsSubmitting(false);
    }
  };

  const adexiumCount = Math.min(reqAdexium, status?.adexium_ads_watched_today ?? status?.monetag_ads_watched_today ?? 0);
  const isQuestFinished = adexiumCount >= reqAdexium;
  const pct = Math.min(100, (adexiumCount / totalAdsNeeded) * 100);
  const claimsHistory = status?.claims_history || (status?.recent_claim ? [status.recent_claim] : []);

  if (loading) {
    return (
      <div className="p-10 flex items-center justify-center min-h-[60vh]">
        <Loader2 size={28} className="animate-spin text-brand" />
      </div>
    );
  }

  return (
    <div className="p-4 md:p-6 space-y-5 pb-24 md:pb-10">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.18em] text-success">
            {t('gram.eyebrow')}
          </span>
          <h1 className="font-display text-2xl font-bold text-ink tracking-tight mt-0.5">
            {t('gram.title')}
          </h1>
          <p className="text-xs text-ink-soft mt-0.5">
            {t('gram.subtitle')}
          </p>
        </div>

        {/* Linked Wallet Pill */}
        {status?.gram_wallet_address ? (
          <div className="inline-flex items-center gap-2.5 bg-surface border border-border rounded-xl px-3.5 py-2">
            <Wallet size={15} className="text-success" />
            <span className="font-mono text-xs font-semibold text-ink">
              {status.gram_wallet_address.slice(0, 6)}...{status.gram_wallet_address.slice(-4)}
            </span>
            <span className="text-[10px] font-mono font-bold bg-success-soft text-success px-2 py-0.5 rounded-full">
              {t('gram.autoPayout')}
            </span>
          </div>
        ) : (
          <Button variant="secondary" size="sm" onClick={() => tonConnectUI.openModal()}>
            <Wallet size={14} /> {t('gram.connectTonWallet')}
          </Button>
        )}
      </div>

      {/* Main Quest Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-7">
          {claimCountdown ? (
            <div className="hero-mesh-card rounded-3xl p-6 text-center space-y-4">
              <div className="w-14 h-14 rounded-2xl bg-warning-soft border border-warning/25 text-warning flex items-center justify-center mx-auto">
                <Lock size={24} />
              </div>
              <div>
                <h2 className="font-display text-lg font-bold text-ink">{t('gram.quotaCompleted')}</h2>
                <p className="text-xs text-ink-soft mt-0.5">{t('gram.nextQuestIn')}</p>
              </div>
              <div className="bg-surface-soft border border-border rounded-2xl py-4 px-6 font-mono text-3xl font-bold text-ink tabular-nums">
                {claimCountdown}
              </div>
            </div>
          ) : (
            <div className="hero-mesh-card rounded-3xl p-5 sm:p-6 space-y-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <div
                    className={`w-11 h-11 rounded-xl border flex items-center justify-center ${isQuestFinished ? 'bg-success-soft border-success/25 text-success' : 'bg-brand-soft border-brand/25 text-brand-ink'
                      }`}
                  >
                    {isQuestFinished ? <Trophy size={20} /> : <Coins size={20} />}
                  </div>
                  <div>
                    <h2 className="text-base font-bold text-ink">{t('gram.questProgress')}</h2>
                    <p className="text-xs text-ink-soft">{t('gram.rewardLabel')}</p>
                  </div>
                </div>
                <span className="font-mono text-lg font-bold text-ink tabular-nums">
                  {adexiumCount} <span className="text-xs text-ink-soft">/ {totalAdsNeeded}</span>
                </span>
              </div>

              <div className="w-full h-3 bg-surface-soft rounded-full overflow-hidden border border-border">
                <motion.div
                  className={`h-full rounded-full ${isQuestFinished ? 'bg-success' : 'bg-brand'}`}
                  animate={{ width: `${pct}%` }}
                  transition={{ duration: 0.5 }}
                />
              </div>

              <div className="flex justify-between items-center px-1">
                {[10, 20, 30, 40, 50].map((m) => (
                  <span
                    key={m}
                    className={`font-mono text-[10px] font-bold ${adexiumCount >= m ? 'text-success' : 'text-ink-faint'}`}
                  >
                    {m}
                  </span>
                ))}
              </div>

              {!isQuestFinished ? (
                <Button variant="primary" className="w-full py-3.5" onClick={handleWatchAd} disabled={isWatchingAd}>
                  {isWatchingAd ? (
                    <>
                      <Loader2 size={15} className="animate-spin" /> {t('gram.openingAd')}
                    </>
                  ) : (
                    <>
                      <Play size={15} /> {t('gram.watchAdLeft', { left: reqAdexium - adexiumCount })}
                    </>
                  )}
                </Button>
              ) : (
                <div className="space-y-3 pt-1">
                  {!suffixOk && (
                    <div className="bg-warning-soft border border-warning/25 rounded-2xl p-4 space-y-2.5">
                      <p className="text-xs font-bold text-warning">{t('gram.addSuffixPrompt')}</p>
                      <div className="flex items-center gap-2">
                        <div className="flex-1 bg-surface border border-border rounded-xl px-3 py-2 flex items-center justify-between">
                          <span className="font-mono text-xs font-bold text-ink">{SUFFIX}</span>
                          <button onClick={copySuffix} className="text-xs font-semibold text-brand-ink">
                            {suffixCopied ? t('common.copied') : t('common.copy')}
                          </button>
                        </div>
                        <Button variant="secondary" size="sm" onClick={recheckName} disabled={suffixChecking}>
                          {suffixChecking ? <Loader2 size={13} className="animate-spin" /> : <RefreshCw size={13} />} {t('gram.recheck')}
                        </Button>
                      </div>
                    </div>
                  )}

                  {status?.requires_referrals && !status?.referral_requirement_met && (
                    <div className="bg-warning-soft border border-warning/25 rounded-2xl p-4 space-y-2.5">
                      <p className="text-xs font-bold text-warning">
                        {t('gram.invite2Friends', { count: status?.total_referrals || 0 })}
                      </p>
                      <div className="flex gap-2">
                        <Button variant="primary" size="sm" className="flex-1" onClick={handleShareReferral}>
                          <Users size={13} /> {t('plans.inviteFriends')}
                        </Button>
                        <Button variant="secondary" size="sm" onClick={handleCopyReferral}>
                          {copiedRef ? <Check size={13} /> : <Copy size={13} />}
                        </Button>
                      </div>
                    </div>
                  )}

                  <Button
                    variant="emerald"
                    className="w-full py-3.5"
                    onClick={handleClaim}
                    disabled={
                      !isWalletConnected ||
                      isSubmitting ||
                      !suffixOk ||
                      (status?.requires_referrals && !status?.referral_requirement_met)
                    }
                  >
                    {isSubmitting
                      ? t('gram.processingClaim')
                      : !isWalletConnected
                        ? t('gram.connectWalletFirst')
                        : !suffixOk
                          ? t('gram.addSuffixBtn')
                          : status?.requires_referrals && !status?.referral_requirement_met
                            ? t('gram.complete2RefBtn')
                            : t('gram.claimNow')}
                  </Button>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Right Column: History & Rules */}
        <div className="lg:col-span-5 space-y-4">
          <Card padding="p-5" className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-ink">{t('gram.claimHistory')}</h3>
              <span className="font-mono text-[10px] text-ink-soft">{t('gram.dailyAmount')}</span>
            </div>

            {claimsHistory.length > 0 ? (
              <div className="space-y-2">
                {claimsHistory.map((claim) => {
                  const isApproved = claim.status === 'approved' || claim.status === 'done';
                  const isPending = claim.status === 'pending' || claim.status === 'processing';
                  return (
                    <div
                      key={claim.id}
                      className="p-3 rounded-xl bg-surface-soft border border-border flex items-center justify-between gap-2 text-xs"
                    >
                      <div className="flex items-center gap-2.5">
                        {isApproved ? (
                          <CheckCircle2 size={15} className="text-success shrink-0" />
                        ) : isPending ? (
                          <Clock size={15} className="text-warning shrink-0" />
                        ) : (
                          <AlertCircle size={15} className="text-danger shrink-0" />
                        )}
                        <div>
                          <p className="font-mono font-bold text-ink">{claim.amount || '0.02'} GRAM</p>
                          <p className="text-[10px] text-ink-soft">
                            {claim.requested_at ? new Date(claim.requested_at).toLocaleDateString() : 'Recent'}
                          </p>
                        </div>
                      </div>

                      {isApproved && claim.tx_hash ? (
                        <a
                          href={`https://tonviewer.com/transaction/${claim.tx_hash}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-brand-ink font-semibold inline-flex items-center gap-1 hover:underline"
                        >
                          TX <ExternalLink size={11} />
                        </a>
                      ) : (
                        <span className="capitalize font-semibold text-ink-soft">{claim.status}</span>
                      )}
                    </div>
                  );
                })}
              </div>
            ) : (
              <p className="text-xs text-ink-soft py-4 text-center">{t('gram.noHistory')}</p>
            )}
          </Card>

          <Card padding="p-4" className="border-danger/30 bg-danger-soft/40 space-y-1.5">
            <h4 className="text-xs font-bold text-danger uppercase tracking-wider flex items-center gap-1.5">
              <AlertCircle size={14} /> {t('gram.proofRuleTitle')}
            </h4>
            <p className="text-xs text-ink-soft leading-relaxed">
              {t('gram.proofRuleDesc')}{' '}
              <a
                href="https://t.me/TaskyOfficialCommunity"
                target="_blank"
                rel="noopener noreferrer"
                className="text-brand-ink underline font-semibold"
              >
                @TaskyOfficialCommunity
              </a>
            </p>
          </Card>
        </div>
      </div>

      {/* Modals (Success, Suffix Error, Post-Ad Progress) */}
      {showSuccessModal && (
        <div className="fixed inset-0 z-[99999] flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm">
          <div className="bg-surface border border-border-strong rounded-3xl p-6 w-full max-w-sm text-center space-y-4 shadow-float">
            <div className="w-12 h-12 rounded-2xl bg-success-soft text-success flex items-center justify-center mx-auto">
              <CheckCircle2 size={24} />
            </div>
            <h3 className="font-display text-lg font-bold text-ink">Claim Requested</h3>
            <p className="text-xs text-ink-soft">
              Your 0.02 GRAM payout is queued for your TON wallet. Share your proof screenshot in @TaskyOfficialCommunity once received.
            </p>
            <Button variant="primary" className="w-full" onClick={() => setShowSuccessModal(false)}>
              Got it
            </Button>
          </div>
        </div>
      )}

      {showSuffixErrorModal && (
        <div className="fixed inset-0 z-[99999] flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm">
          <div className="bg-surface border border-border-strong rounded-3xl p-6 w-full max-w-sm space-y-4 shadow-float">
            <h3 className="font-display text-lg font-bold text-ink text-center">Name Suffix Required</h3>
            {suffixError && <p className="text-xs text-danger bg-danger-soft p-3 rounded-xl">{suffixError}</p>}
            <div className="bg-surface-soft border border-border rounded-xl px-3 py-2.5 flex items-center justify-between">
              <span className="font-mono text-sm font-bold text-ink">{SUFFIX}</span>
              <button onClick={copySuffix} className="text-xs font-semibold text-brand-ink">
                {suffixCopied ? 'Copied' : 'Copy'}
              </button>
            </div>
            <div className="flex gap-2">
              <Button variant="secondary" className="flex-1" onClick={() => setShowSuffixErrorModal(false)}>
                Cancel
              </Button>
              <Button
                variant="primary"
                className="flex-1"
                disabled={suffixChecking}
                onClick={async () => {
                  const ok = await checkSuffix(false);
                  if (ok) {
                    setShowSuffixErrorModal(false);
                    handleClaim();
                  }
                }}
              >
                {suffixChecking ? 'Checking...' : 'Recheck'}
              </Button>
            </div>
          </div>
        </div>
      )}

      <AnimatePresence>
        {rewardCelebration && (
          <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm">
            <motion.div
              initial={{ opacity: 0, scale: 0.94 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.94 }}
              className="bg-surface border border-border-strong rounded-3xl p-6 max-w-sm w-full text-center space-y-4 shadow-float relative"
            >
              <button
                onClick={() => setRewardCelebration(null)}
                className="absolute top-4 right-4 p-2 text-ink-soft rounded-xl bg-surface-soft"
              >
                <X size={16} />
              </button>
              <div className="w-12 h-12 rounded-2xl bg-success-soft text-success flex items-center justify-center mx-auto">
                <Sparkles size={22} />
              </div>
              <div>
                <h3 className="font-display text-lg font-bold text-ink">Ad Verified</h3>
                <p className="text-xs text-ink-soft mt-1">{rewardCelebration.message}</p>
              </div>
              <div className="bg-surface-soft border border-border rounded-xl p-3 space-y-2">
                <div className="flex justify-between text-xs font-mono">
                  <span className="text-ink-soft flex items-center gap-1">
                    <Flame size={13} className="text-warning" /> {rewardCelebration.streak}x streak
                  </span>
                  <span className="font-bold text-ink">
                    {rewardCelebration.count}/{totalAdsNeeded}
                  </span>
                </div>
                <div className="w-full h-2 bg-bg rounded-full overflow-hidden">
                  <div className="h-full bg-success rounded-full" style={{ width: `${rewardCelebration.pct}%` }} />
                </div>
              </div>
              {rewardCelebration.left > 0 ? (
                <Button
                  variant="primary"
                  className="w-full"
                  onClick={() => {
                    setRewardCelebration(null);
                    setTimeout(() => handleWatchAd(), 180);
                  }}
                >
                  <Play size={14} /> Watch Next ({reqAdexium - currentAdexium} Left)
                </Button>
              ) : (
                <Button
                  variant="emerald"
                  className="w-full"
                  onClick={() => {
                    setRewardCelebration(null);
                    handleClaim();
                  }}
                >
                  Claim 0.02 GRAM Now
                </Button>
              )}
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}
