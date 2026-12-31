import React, { useState, useEffect } from 'react';
import { showRewardedAd } from '../adUtils';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'framer-motion';
import {
  ArrowRightLeft,
  History,
  CheckCircle2,
  Clock,
  Wallet as WalletIcon,
  ExternalLink,
  Coins,
  Lock,
  X,
  ArrowDown,
  Gem,
  ShieldCheck,
  AlertCircle,
  Loader2,
  ArrowUpRight,
  Copy,
  RefreshCw,
  Flame,
  Sparkles,
  Check,
  Play,
} from 'lucide-react';
import Card from '../components/Card';
import Button from '../components/Button';
import EmptyState from '../components/EmptyState';
import {
  getSwapRates,
  getSwapHistory,
  saveWalletAddress,
  getWithdrawalSettings,
  notifyUsdtUnlock,
  watchWithdrawalAd,
  getGramCurrencyBalance,
  requestGramWithdrawal,
  verifyGramSuffix,
  autoVerifyDeposit,
  getDogsStatus,
  requestDogsWithdrawal,
  startDogsWithdrawalAd,
  watchDogsWithdrawalAd,
} from '../api';
import triggerConfetti from '../confetti';
import { useToast } from '../App';
import { useTranslation } from '../i18n/I18nContext';
import { useTonAddress, useTonConnectUI } from '@tonconnect/ui-react';

export default function Wallet({ user, refreshUser, navigate }) {
  const { t } = useTranslation();
  const [activeTab, setActiveTab] = useState('withdraw');
  const [rates, setRates] = useState([]);
  const [history, setHistory] = useState([]);
  const [loading, setLoading] = useState(true);
  const [swapAmount, setSwapAmount] = useState('');
  const [isSwapping, setIsSwapping] = useState(false);
  const [withdrawalSettings, setWithdrawalSettings] = useState(null);
  const [selectedDestination] = useState('USDT');
  const [isUsdtTeaserOpen, setIsUsdtTeaserOpen] = useState(false);
  const [isNotified, setIsNotified] = useState(false);
  const [isWatchingAd, setIsWatchingAd] = useState(false);
  const [localAdsWatched, setLocalAdsWatched] = useState(user?.withdrawal_ads_watched || 0);
  const [adCooldown, setAdCooldown] = useState(0);

  // ── GRAM WITHDRAWAL STATE ──
  const [gramInfo, setGramInfo] = useState(null);
  const [withdrawGramAmount, setWithdrawGramAmount] = useState('');
  const [isWithdrawingGram, setIsWithdrawingGram] = useState(false);
  const [showGram60AdsModal, setShowGram60AdsModal] = useState(false);
  const [suffixOk, setSuffixOk] = useState(false);
  const [suffixChecking, setSuffixChecking] = useState(false);
  const [suffixCopied, setSuffixCopied] = useState(false);

  // ── DOGS CURRENCY WITHDRAWAL STATE (Min 100 DOGS) ──
  const [dogsInfo, setDogsInfo] = useState(null);
  const [withdrawDogsAmount, setWithdrawDogsAmount] = useState('');
  const [withdrawDogsWallet, setWithdrawDogsWallet] = useState('');
  const [isWithdrawingDogs, setIsWithdrawingDogs] = useState(false);
  const [dogsCooldownStr, setDogsCooldownStr] = useState('');
  const [dogsUnlockTimeStr, setDogsUnlockTimeStr] = useState('');
  const [currentTimeStr, setCurrentTimeStr] = useState('');
  const [dogsQueuedModal, setDogsQueuedModal] = useState(null);
  const [dogsMaxLimitModal, setDogsMaxLimitModal] = useState(null);
  const [dogsAdsModal, setDogsAdsModal] = useState(null);
  const [watchingDogsAd, setWatchingDogsAd] = useState(false);
  const dogsInfoRef = React.useRef(null);

  const { showToast } = useToast();
  const tonAddressRaw = useTonAddress();
  const [tonConnectUI] = useTonConnectUI();
  const walletAddress = tonAddressRaw || user?.wallet_address;
  const isConnected = !!tonAddressRaw;

  const fetchDogsData = async () => {
    try {
      const tid = user?.telegram_id || window.Telegram?.WebApp?.initDataUnsafe?.user?.id;
      if (!tid) return;
      const { data } = await getDogsStatus(tid);
      if (data) {
        const prevLatest = dogsInfoRef.current?.withdrawals?.[0];
        const nextLatest = data?.withdrawals?.[0];
        const becamePaid = Boolean(
          prevLatest &&
            nextLatest &&
            prevLatest.id === nextLatest.id &&
            (prevLatest.status === 'pending' || prevLatest.status === 'processing') &&
            nextLatest.status === 'approved'
        );
        dogsInfoRef.current = data;
        setDogsInfo(data);
        if (becamePaid) {
          triggerConfetti({ particleCount: 90, spread: 70, origin: { y: 0.6 } });
          showToast('DOGS sent automatically to your TON wallet!', 'success');
          refreshUser?.();
        }
        setWithdrawDogsWallet(
          (curr) => curr || data.wallet_address || tonAddressRaw || user?.gram_wallet_address || user?.wallet_address || ''
        );
      }
    } catch (_) {}
  };

  useEffect(() => {
    if (activeTab !== 'withdraw' || !dogsInfo?.has_pending_withdrawal) return;
    const iv = setInterval(() => {
      fetchDogsData();
    }, 15000);
    return () => clearInterval(iv);
  }, [activeTab, dogsInfo?.has_pending_withdrawal]);

  useEffect(() => {
    if (!dogsInfo?.has_reached_daily_limit || (!dogsInfo?.next_withdrawal_at && !dogsInfo?.seconds_until_next_withdrawal)) {
      setDogsCooldownStr('');
      setDogsUnlockTimeStr('');
      setCurrentTimeStr('');
      return;
    }

    const serverNowMs = dogsInfo?.server_now ? new Date(dogsInfo.server_now).getTime() : Date.now();
    const serverOffset = Number.isFinite(serverNowMs) ? serverNowMs - Date.now() : 0;
    const rawTargetMs = dogsInfo?.next_withdrawal_at ? new Date(dogsInfo.next_withdrawal_at).getTime() : NaN;
    const fallbackTargetMs = Number.isFinite(Number(dogsInfo?.seconds_until_next_withdrawal))
      ? Date.now() + Number(dogsInfo.seconds_until_next_withdrawal) * 1000
      : NaN;
    const targetMs = Number.isFinite(rawTargetMs) ? rawTargetMs - serverOffset : fallbackTargetMs;

    if (!Number.isFinite(targetMs)) {
      setDogsCooldownStr('');
      setDogsUnlockTimeStr('');
      return;
    }

    setDogsUnlockTimeStr(
      new Date(targetMs).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    );

    const tick = () => {
      const now = Date.now();
      setCurrentTimeStr(
        new Date(now).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })
      );
      const diff = Math.max(0, targetMs - now);
      if (diff <= 0) {
        setDogsCooldownStr('00:00:00');
        fetchDogsData();
        return;
      }
      const h = Math.floor(diff / 3600000);
      const m = Math.floor((diff % 3600000) / 60000);
      const s = Math.floor((diff % 60000) / 1000);
      setDogsCooldownStr(
        `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
      );
    };
    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, [dogsInfo?.has_reached_daily_limit, dogsInfo?.next_withdrawal_at, dogsInfo?.seconds_until_next_withdrawal, dogsInfo?.server_now]);

  const submitDogsWithdrawalConfirmed = async (tid, amt, targetWallet) => {
    setIsWithdrawingDogs(true);
    try {
      const { data, error, raw } = await requestDogsWithdrawal(tid, amt, targetWallet, 'wallet');
      if (error) {
        if (raw?.requires_withdrawal_ads) {
          setDogsAdsModal({
            watched: Number(raw.dogs_withdrawal_ads_watched ?? 0),
            required: Number(raw.min_ads_required ?? 5),
            amount: amt,
            wallet: targetWallet,
          });
        } else {
          showToast(error, 'error');
        }
      } else if (data?.success) {
        const netAmt = Number(data.net_amount ?? amt);
        showToast(data.message || (data.auto_payout_started ? `Queued! ${netAmt} DOGS will be auto-paid within 30 minutes.` : `Withdrawal request for ${netAmt} DOGS submitted! Pending manual admin approval.`), 'success');
        triggerConfetti({ particleCount: 90, spread: 70, origin: { y: 0.6 } });
        setDogsAdsModal(null);
        setDogsQueuedModal({ amount: netAmt, wallet: targetWallet, autoPayout: Boolean(data.auto_payout_started) });
        setWithdrawDogsAmount('');
        await fetchDogsData();
        refreshUser?.();
      }
    } catch (_) {
      showToast('Failed to submit DOGS withdrawal', 'error');
    } finally {
      setIsWithdrawingDogs(false);
    }
  };

  const handleWatchDogsAd = async () => {
    const tid = user?.telegram_id || window.Telegram?.WebApp?.initDataUnsafe?.user?.id;
    if (!tid || watchingDogsAd || !dogsAdsModal) return;

    setWatchingDogsAd(true);
    try {
      const { data: startData, error: startErr } = await startDogsWithdrawalAd(tid);
      if (startErr || !startData?.session_token) {
        showToast(startErr || 'Could not start ad verification. Please try again.', 'error');
        return;
      }

      const adResult = await showRewardedAd('adexium');
      if (!adResult.success) {
        showToast(adResult.error || 'Watch the full ad to unlock your DOGS withdrawal.', 'error');
        return;
      }

      const { data, error } = await watchDogsWithdrawalAd(tid, adResult.network || 'adexium', startData.session_token);
      if (error) {
        showToast(error, 'error');
        return;
      }

      const newWatched = Number(data?.dogs_withdrawal_ads_watched ?? (dogsAdsModal.watched + 1));
      const req = Number(data?.min_ads_required ?? dogsAdsModal.required ?? 5);
      setDogsAdsModal((prev) => (prev ? { ...prev, watched: newWatched, required: req } : null));
      setDogsInfo((prev) => (prev ? { ...prev, dogs_withdrawal_ads_watched: newWatched } : prev));

      if (newWatched >= req) {
        showToast('5/5 Ads completed! Submitting your DOGS withdrawal...', 'success');
        await submitDogsWithdrawalConfirmed(tid, dogsAdsModal.amount, dogsAdsModal.wallet);
      } else {
        showToast(`Ad ${newWatched}/${req} verified! Watch ${req - newWatched} more.`, 'success');
      }
    } catch (_) {
      showToast('Ad verification failed. Please try again.', 'error');
    } finally {
      setWatchingDogsAd(false);
    }
  };

  const handleWithdrawDogs = async () => {
    const tid = user?.telegram_id || window.Telegram?.WebApp?.initDataUnsafe?.user?.id;
    if (!tid) return showToast('Telegram user ID required', 'error');

    const minWalletDogs = Number(dogsInfo?.effective_min_withdrawal ?? dogsInfo?.wallet_min_withdrawal ?? 100);
    const maxWalletDogs =
      dogsInfo?.max_withdrawal !== undefined && dogsInfo?.max_withdrawal !== null
        ? Number(dogsInfo.max_withdrawal)
        : null;
    const isFirstWithdraw = Boolean(dogsInfo?.is_first_withdrawal);
    const availDogs = parseFloat(dogsInfo?.dogs_balance ?? user?.dogs_balance ?? 0);
    const amt = parseFloat(withdrawDogsAmount);

    if (!amt || amt < minWalletDogs) {
      return showToast(
        isFirstWithdraw
          ? `Minimum 1st DOGS withdrawal is ${minWalletDogs} DOGS`
          : `Minimum DOGS withdrawal from your 2nd withdrawal onwards is ${minWalletDogs} DOGS`,
        'error'
      );
    }
    if (maxWalletDogs !== null && amt > maxWalletDogs) {
      setDogsMaxLimitModal({ maxLimit: maxWalletDogs, requested: amt });
      return;
    }
    if (amt > availDogs) {
      return showToast(`Insufficient DOGS balance (${availDogs.toFixed(0)} DOGS available)`, 'error');
    }
    if (dogsInfo?.has_pending_withdrawal) {
      return showToast('You already have a DOGS withdrawal in progress.', 'info');
    }
    const dogsDailyLimit = Number(dogsInfo?.daily_withdrawal_limit ?? 1);
    const dogsDailyUsed = Number(dogsInfo?.daily_withdrawals_used ?? 0);
    if (dogsInfo?.has_reached_daily_limit || dogsDailyUsed >= dogsDailyLimit) {
      return showToast(`Daily limit reached (${dogsDailyUsed}/${dogsDailyLimit}). You can withdraw DOGS up to ${dogsDailyLimit} times every 24 hours.`, 'error');
    }

    const targetWallet = (
      withdrawDogsWallet ||
      tonAddressRaw ||
      dogsInfo?.wallet_address ||
      user?.gram_wallet_address ||
      user?.wallet_address ||
      ''
    ).trim();
    if (!targetWallet || targetWallet.length < 10) {
      return showToast('Please enter or connect your TON wallet address first.', 'error');
    }

    const adsWatched = Number(dogsInfo?.dogs_withdrawal_ads_watched ?? 0);
    const minAdsReq = Number(dogsInfo?.min_ads_required ?? 5);
    if (adsWatched < minAdsReq) {
      setDogsAdsModal({
        watched: adsWatched,
        required: minAdsReq,
        amount: amt,
        wallet: targetWallet,
      });
      return;
    }

    await submitDogsWithdrawalConfirmed(tid, amt, targetWallet);
  };

  useEffect(() => {
    if (user) {
      setLocalAdsWatched(user.withdrawal_ads_watched || 0);
    }
  }, [user?.withdrawal_ads_watched]);

  useEffect(() => {
    let interval;
    if (adCooldown > 0) {
      interval = setInterval(() => {
        setAdCooldown((prev) => prev - 1);
      }, 1000);
    }
    return () => clearInterval(interval);
  }, [adCooldown]);

  useEffect(() => {
    if (tonAddressRaw && tonAddressRaw !== user?.wallet_address) {
      saveWalletAddress(user?.telegram_id || '123456', tonAddressRaw).then(() => refreshUser());
    }
  }, [tonAddressRaw, user?.wallet_address]);

  const fetchGramData = async () => {
    if (!user?.telegram_id) return;
    try {
      const [gramRes, suffixRes] = await Promise.all([
        getGramCurrencyBalance(user.telegram_id),
        verifyGramSuffix(user.telegram_id),
      ]);
      if (gramRes?.data) setGramInfo(gramRes.data);
      if (suffixRes?.data) setSuffixOk(!!suffixRes.data.has_suffix);
    } catch (e) {
      console.error('Error fetching GRAM wallet info:', e);
    }
  };

  const fetchData = async () => {
    try {
      setLoading(true);
      if (activeTab === 'swap') {
        const { data } = await getSwapRates();
        if (data) setRates(data);
      } else if (activeTab === 'withdraw') {
        const { data } = await getWithdrawalSettings();
        if (data) setWithdrawalSettings(data);
        await Promise.all([fetchGramData(), fetchDogsData()]);
      } else {
        const { data } = await getSwapHistory(user?.telegram_id || '123456');
        if (data) setHistory(data);
      }
    } catch (err) {
      console.error('Wallet fetchData error:', err);
      showToast(err.message || 'Error loading wallet data', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, [user?.telegram_id, activeTab]);

  const checkSuffixLive = async (silent = false) => {
    if (!user?.telegram_id) return false;
    setSuffixChecking(true);
    try {
      const { data, error } = await verifyGramSuffix(user.telegram_id);
      if (error) {
        setSuffixOk(false);
        if (!silent) showToast(error, 'error');
        return false;
      }
      const ok = !!data?.has_suffix;
      setSuffixOk(ok);
      if (!silent) {
        if (ok) showToast('Name suffix confirmed!', 'success');
        else showToast("Suffix not found in your Telegram name. Please add '| Tasky 🐾' to your name.", 'error');
      }
      return ok;
    } catch {
      setSuffixOk(false);
      return false;
    } finally {
      setSuffixChecking(false);
    }
  };

  const copySuffix = () => {
    navigator.clipboard
      .writeText('| Tasky 🐾')
      .then(() => {
        setSuffixCopied(true);
        setTimeout(() => setSuffixCopied(false), 2500);
        showToast('Suffix copied! Add to your Telegram name.', 'success');
      })
      .catch(() => showToast('Copy failed – paste manually: | Tasky 🐾', 'error'));
  };

  const handleWithdrawGram = async () => {
    if (!isConnected && !gramInfo?.gram_wallet_address) {
      try {
        tonConnectUI.openModal();
      } catch (_) {}
      return;
    }
    const amt = parseFloat(withdrawGramAmount);
    if (!amt || amt < 0.5) {
      showToast('Minimum withdrawal is 0.5 GRAM', 'error');
      return;
    }
    const maxLimit = gramInfo?.max_withdrawal || 0.02;
    if (amt > maxLimit) {
      showToast(`Daily limit for this tier is ${maxLimit} GRAM.`, 'error');
      return;
    }
    if (gramInfo?.has_reached_daily_limit || (gramInfo?.withdrawals_today_count || 0) >= 1) {
      showToast('Daily limit reached! Only 1 withdrawal allowed per day.', 'error');
      return;
    }
    if (gramInfo?.has_completed_daily_claim === false) {
      setShowGram60AdsModal(true);
      return;
    }

    const ok = await checkSuffixLive(true);
    if (!ok) {
      showToast("Verification failed. Please add '| Tasky 🐾' to your Telegram name before withdrawing!", 'error');
      return;
    }

    setIsWithdrawingGram(true);
    try {
      const { data, error } = await requestGramWithdrawal(user?.telegram_id, amt);
      if (error) showToast(error, 'error');
      else if (data?.success) {
        showToast('GRAM withdrawal request submitted successfully!', 'success');
        triggerConfetti({ particleCount: 100, spread: 70, origin: { y: 0.6 } });
        setWithdrawGramAmount('');
        fetchGramData();
        refreshUser();
      }
    } catch {
      showToast('Connection error. Please try again.', 'error');
    } finally {
      setIsWithdrawingGram(false);
    }
  };

  const usdtRate = rates.find((r) => r.token_name === 'USDT' && r.is_active);
  const currentRate = rates.find((r) => r.token_name === selectedDestination) || usdtRate;
  const taskyPerUnit = currentRate && Number(currentRate.tasky_per_unit) > 0 ? Number(currentRate.tasky_per_unit) : 20000;
  const minSwap = currentRate && Number(currentRate.min_tasky) > 0 ? Number(currentRate.min_tasky) : 20000;

  const balance = Number(user?.balance || 0);
  const amount = Number(swapAmount || 0);
  const receiveAmount = swapAmount ? (amount / taskyPerUnit).toFixed(4) : '0.0000';
  const minSwapUsd = (minSwap / taskyPerUnit).toFixed(2);
  const oneTaskyUsd = (1 / taskyPerUnit).toFixed(5);

  const hasGramDeposit = Number(user?.gram_balance || 0) >= 5 || Boolean(user?.has_verified_swaps);
  const meetsSwapRequirements = hasGramDeposit;
  const hasPendingSwap = history.some((h) => h.status === 'pending');

  const DEPOSIT_WALLET = 'UQA8f9SLFDfZy3-MbKJrA7cyDX_lea8E4aAm425WKkPVerc6';
  const [showSwapVerificationModal, setShowSwapVerificationModal] = useState(false);
  const [addressCopied, setAddressCopied] = useState(false);
  const [memoCopied, setMemoCopied] = useState(false);
  const [isCheckingDeposit, setIsCheckingDeposit] = useState(false);

  const handleCopyDepositAddress = () => {
    navigator.clipboard.writeText(DEPOSIT_WALLET);
    setAddressCopied(true);
    showToast('Deposit address copied!', 'success');
    setTimeout(() => setAddressCopied(false), 2500);
  };

  const handleCopyMemo = () => {
    const memo = `TASKY_${user?.telegram_id || ''}`;
    navigator.clipboard.writeText(memo);
    setMemoCopied(true);
    showToast('Memo / Comment copied!', 'success');
    setTimeout(() => setMemoCopied(false), 2500);
  };

  const handleCheckDepositStatus = async () => {
    if (isCheckingDeposit || !user?.telegram_id) return;
    setIsCheckingDeposit(true);
    try {
      const { data, error } = await autoVerifyDeposit(user.telegram_id, '', 'swap_verify', 4.9);
      const freshUser = await refreshUser();
      const verifiedNow = Boolean(data?.success) && Number(freshUser?.gram_balance || 0) >= 5;
      const alreadyEligible = !error && (Number(freshUser?.gram_balance || 0) >= 5 || Boolean(freshUser?.has_verified_swaps));

      if (verifiedNow || alreadyEligible) {
        triggerConfetti();
        showToast('Verification Confirmed! Lifetime Unlimited Swaps Unlocked!', 'success');
        setShowSwapVerificationModal(false);
      } else {
        showToast(
          error || '5 GRAM deposit not detected on TON blockchain yet. Send 5 GRAM with your TASKY_ memo first.',
          'info'
        );
      }
    } catch (e) {
      console.error('Failed to check deposit status:', e);
      showToast('Could not verify deposit right now. Please try again.', 'error');
    } finally {
      setIsCheckingDeposit(false);
    }
  };

  const handlePayVerificationDeposit = (walletType = 'tonkeeper') => {
    const amountGram = 5;
    const nanoAmount = Math.round(amountGram * 1e9);
    const comment = encodeURIComponent(`TASKY_${user?.telegram_id || ''}`);

    const url =
      walletType === 'tonkeeper'
        ? `https://app.tonkeeper.com/transfer/${DEPOSIT_WALLET}?amount=${nanoAmount}&text=${comment}`
        : `ton://transfer/${DEPOSIT_WALLET}?amount=${nanoAmount}&text=${comment}`;

    if (window.Telegram?.WebApp?.openLink) {
      window.Telegram.WebApp.openLink(url);
    } else {
      window.open(url, '_blank');
    }

    showToast('Opening Tonkeeper for 5 GRAM account verification...', 'success');
  };

  const handleSwap = async () => {
    if (!isConnected) {
      try {
        tonConnectUI.openModal();
      } catch (_) {
        showToast('Connect your wallet first', 'error');
      }
      return;
    }
    if (!swapAmount || Number(swapAmount) < minSwap) {
      return showToast(`Minimum swap is ${minSwap} TASKY`, 'error');
    }
    if (Number(swapAmount) > balance) {
      return showToast('Insufficient balance', 'error');
    }
    if (hasPendingSwap) return showToast('You already have a pending swap request.', 'error');
    setShowSwapVerificationModal(true);
  };

  const truncateAddress = (address) => {
    if (!address) return '';
    return `${address.slice(0, 6)}...${address.slice(-4)}`;
  };

  const tabs = [
    { id: 'withdraw', label: t('wallet.tabWithdraw'), icon: WalletIcon },
    { id: 'swap', label: t('wallet.tabSwap'), icon: ArrowRightLeft },
  ];

  const dogsAvail = parseFloat(dogsInfo?.dogs_balance ?? user?.dogs_balance ?? 0);
  const minDogs = Number(dogsInfo?.effective_min_withdrawal ?? dogsInfo?.wallet_min_withdrawal ?? 100);
  const isFirstDogsWithdraw = Boolean(dogsInfo?.is_first_withdrawal);
  const dogsHistory = dogsInfo?.withdrawals || [];

  return (
    <div className="p-4 md:p-6 space-y-4 pb-24 md:pb-10">
      {/* Clean Header & Switcher */}
      <div className="flex items-center justify-between gap-3">
        <h1 className="font-display text-2xl font-bold text-ink tracking-tight">
          {t('wallet.title')}
        </h1>

        <div className="inline-flex p-1 rounded-xl bg-surface-soft border border-border shrink-0">
          {tabs.map((tab) => {
            const Icon = tab.icon;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`flex items-center justify-center gap-1.5 px-4 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                  activeTab === tab.id
                    ? 'bg-surface text-ink shadow-sm border border-border'
                    : 'text-ink-soft hover:text-ink border border-transparent'
                }`}
              >
                <Icon size={13} />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Compact Balance Strip */}
      <div className="grid grid-cols-3 gap-2.5">
        <div className="bg-surface border border-border rounded-2xl p-3">
          <span className="text-[10px] font-semibold uppercase tracking-wide text-warning block">
            {t('wallet.dogsBalance')}
          </span>
          <span className="font-mono text-base font-bold text-ink tabular-nums mt-0.5 block truncate">
            {dogsAvail.toFixed(0)} 🦴
          </span>
        </div>
        <div className="bg-surface border border-border rounded-2xl p-3">
          <span className="text-[10px] font-semibold uppercase tracking-wide text-success block">
            {t('wallet.gramBalance')}
          </span>
          <span className="font-mono text-base font-bold text-ink tabular-nums mt-0.5 block truncate">
            {parseFloat(gramInfo?.gram_balance || 0).toFixed(4)}
          </span>
        </div>
        <div className="bg-surface border border-border rounded-2xl p-3">
          <span className="text-[10px] font-semibold uppercase tracking-wide text-brand-ink block">
            {t('wallet.taskyVault')}
          </span>
          <span className="font-mono text-base font-bold text-ink tabular-nums mt-0.5 block truncate">
            {Math.floor(Number(balance || 0)).toLocaleString()}
          </span>
        </div>
      </div>

      {/* Main Views */}
      {activeTab === 'withdraw' ? (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* 1. DOGS CURRENCY CASHOUT CARD (Min 100 DOGS) */}
            <Card padding="p-5" className="flex flex-col justify-between gap-4">
              <div>
                <div className="flex items-start justify-between gap-3 mb-4">
                  <div className="flex items-center gap-2.5">
                    <div className="w-10 h-10 rounded-xl bg-warning-soft border border-warning/25 flex items-center justify-center text-lg shrink-0">
                      🦴
                    </div>
                    <div>
                      <span className="font-mono text-[10px] font-semibold uppercase tracking-wider text-warning">
                        {t('wallet.autoJettonPayout')}
                      </span>
                      <h3 className="text-base font-bold text-ink leading-tight">{t('wallet.dogsWithdrawal')}</h3>
                    </div>
                  </div>
                  <div className="text-right">
                    <p className="text-[10px] font-medium uppercase text-ink-soft">{t('wallet.available')}</p>
                    <p className="font-mono text-base font-bold text-ink tabular-nums">
                      {dogsAvail.toFixed(0)} <span className="text-xs text-ink-soft">DOGS</span>
                    </p>
                  </div>
                </div>

                <div className="space-y-3">
                  <div className="flex gap-2">
                    <input
                      type="number"
                      min={minDogs}
                      step="1"
                      value={withdrawDogsAmount}
                      onChange={(e) => setWithdrawDogsAmount(e.target.value)}
                      placeholder={t('wallet.minDogsPlaceholder', { min: minDogs })}
                      className="flex-1 bg-surface-soft border border-border rounded-xl px-3.5 py-2.5 text-ink font-mono text-sm font-semibold placeholder:text-ink-faint focus:outline-none focus:border-brand"
                    />
                    <button
                      type="button"
                      onClick={() => setWithdrawDogsAmount(String(Math.floor(dogsAvail)))}
                      className="px-3.5 py-2.5 rounded-xl bg-surface-soft hover:bg-surface-hover border border-border text-ink text-xs font-mono font-bold transition-colors"
                    >
                      {t('wallet.max')}
                    </button>
                  </div>

                  <input
                    type="text"
                    value={withdrawDogsWallet}
                    onChange={(e) => setWithdrawDogsWallet(e.target.value)}
                    placeholder={t('wallet.tonAddressPlaceholder')}
                    className="w-full bg-surface-soft border border-border rounded-xl px-3.5 py-2.5 text-xs text-ink font-mono placeholder:text-ink-faint focus:outline-none focus:border-brand"
                  />

                  <div className="flex justify-between items-center text-[11px] font-medium text-ink-soft px-0.5 tabular-nums">
                    <span>
                      {isFirstDogsWithdraw
                        ? `1st Min: ${minDogs} DOGS`
                        : `Min: ${minDogs} DOGS`}
                      {' · Daily: '}
                      <strong className={dogsInfo?.has_reached_daily_limit ? 'text-danger' : 'text-ink'}>
                        {Number(dogsInfo?.daily_withdrawals_used ?? 0)}/{Number(dogsInfo?.daily_withdrawal_limit ?? 1)}
                      </strong>
                    </span>
                    <span className="text-success font-semibold">Auto-paid under 30m</span>
                  </div>

                  {(() => {
                    const feePct = Number(dogsInfo?.withdrawal_fee_percent ?? 10);
                    const reqAmt = parseFloat(withdrawDogsAmount);
                    if (!Number.isFinite(reqAmt) || reqAmt <= 0 || feePct <= 0) return null;
                    const feeAmt = parseFloat(((reqAmt * feePct) / 100).toFixed(2));
                    const netAmt = parseFloat((reqAmt - feeAmt).toFixed(2));
                    return (
                      <div className="rounded-xl bg-surface-soft border border-border px-3 py-2 flex items-center justify-between text-[11px] font-mono tabular-nums">
                        <span className="text-ink-soft">
                          Fee ({feePct}%): <strong className="text-danger">-{feeAmt} DOGS</strong>
                        </span>
                        <span className="text-ink-soft">
                          You receive: <strong className="text-success">{netAmt} DOGS</strong>
                        </span>
                      </div>
                    );
                  })()}

                  {(() => {
                    const adsWatched = Number(dogsInfo?.total_ads_watched ?? user?.total_ads_watched ?? 0);
                    const minAdsReq = Number(dogsInfo?.min_ads_required ?? 5);
                    if (adsWatched < minAdsReq) {
                      return (
                        <div className="rounded-xl bg-warning-soft border border-warning/30 px-3 py-2 flex items-center justify-between gap-2">
                          <span className="text-[11px] font-medium text-ink leading-snug">
                            🛡️ Watch at least <strong>{minAdsReq} ads</strong> in the Mini App before withdrawing DOGS (
                            <strong className="font-mono">{adsWatched}/{minAdsReq}</strong> watched).
                          </span>
                          {navigate && (
                            <button
                              type="button"
                              onClick={() => navigate('gram')}
                              className="shrink-0 px-2.5 py-1 rounded-lg bg-warning text-black text-[11px] font-bold hover:opacity-90 transition-opacity"
                            >
                              Watch Ads
                            </button>
                          )}
                        </div>
                      );
                    }
                    return (
                      <div className="text-[11px] font-medium text-success px-0.5">
                        ✓ Account verified ({adsWatched} ads watched)
                      </div>
                    );
                  })()}

                  {dogsInfo?.requires_valid_ref_milestone && !dogsInfo?.has_met_valid_ref_milestone && (
                    <div className="rounded-xl bg-amber-500/10 border border-amber-400/40 p-3 space-y-2">
                      <div className="flex items-start justify-between gap-2">
                        <div className="space-y-1">
                          <p className="text-xs font-bold text-amber-300">
                            🎯 #{Number(dogsInfo?.approved_withdrawals_count || 10)} Payout Milestone: Invite 1 Valid Friend
                          </p>
                          <p className="text-[11px] text-ink-soft leading-relaxed">
                            You have reached <strong className="text-ink">10+ DOGS payouts</strong>. To unlock further withdrawals, invite <strong className="text-ink">1 valid friend</strong>.
                          </p>
                          <p className="text-[10.5px] text-ink-soft leading-relaxed">
                            <strong className="text-ink">How your friend verifies their ID:</strong> ① Open @TaskyAppbot via your link ② Join &amp; verify all 4 official channels ③ Complete at least <strong>3 tasks</strong> (or 1 Gram claim).
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        {dogsInfo?.referral_link && (
                          <button
                            type="button"
                            onClick={() => {
                              navigator.clipboard?.writeText(dogsInfo.referral_link);
                              showToast('Referral link copied! Share it with 1 friend.', 'success');
                            }}
                            className="flex-1 py-1.5 px-2.5 rounded-lg bg-amber-400 text-black text-[11px] font-bold hover:opacity-90 transition-opacity"
                          >
                            Copy Invite Link
                          </button>
                        )}
                        {navigate && (
                          <button
                            type="button"
                            onClick={() => navigate('referral')}
                            className="py-1.5 px-2.5 rounded-lg bg-surface-soft border border-border text-ink text-[11px] font-bold hover:bg-surface transition-colors"
                          >
                            Referral Tab →
                          </button>
                        )}
                      </div>
                    </div>
                  )}

                  <Button
                    variant="primary"
                    onClick={handleWithdrawDogs}
                    disabled={
                      isWithdrawingDogs ||
                      dogsInfo?.has_pending_withdrawal ||
                      dogsInfo?.has_reached_daily_limit ||
                      (dogsInfo?.requires_valid_ref_milestone && !dogsInfo?.has_met_valid_ref_milestone) ||
                      Number(dogsInfo?.total_ads_watched ?? user?.total_ads_watched ?? 0) < Number(dogsInfo?.min_ads_required ?? 5) ||
                      !withdrawDogsAmount ||
                      parseFloat(withdrawDogsAmount) < minDogs
                    }
                    className="w-full"
                  >
                    {isWithdrawingDogs ? (
                      <>
                        <Loader2 size={15} className="animate-spin" /> Processing...
                      </>
                    ) : dogsInfo?.has_pending_withdrawal ? (
                      <>
                        <Clock size={15} /> Queued · Auto-paid within 30m
                      </>
                    ) : dogsInfo?.has_reached_daily_limit ? (
                      <span className="inline-flex items-center gap-1.5 font-mono text-xs tabular-nums">
                        <Clock size={14} />
                        {dogsCooldownStr
                          ? `Next Withdraw in ${dogsCooldownStr} (${Number(dogsInfo?.daily_withdrawals_used ?? 1)}/${Number(dogsInfo?.daily_withdrawal_limit ?? 1)})`
                          : `Daily Limit Reached (${Number(dogsInfo?.daily_withdrawals_used ?? 1)}/${Number(dogsInfo?.daily_withdrawal_limit ?? 1)} Today)`}
                      </span>
                    ) : Number(dogsInfo?.total_ads_watched ?? user?.total_ads_watched ?? 0) < Number(dogsInfo?.min_ads_required ?? 5) ? (
                      <>
                        Watch {Number(dogsInfo?.min_ads_required ?? 5) - Number(dogsInfo?.total_ads_watched ?? user?.total_ads_watched ?? 0)} More Ad(s) to Withdraw
                      </>
                    ) : (
                      <>
                        <ArrowUpRight size={15} /> Withdraw DOGS to TON
                      </>
                    )}
                  </Button>

                  {dogsInfo?.has_pending_withdrawal ? (
                    <p className="text-[11px] font-mono text-warning text-center tabular-nums">
                      Queued · Auto-paid within <strong className="text-ink">30 mins</strong>
                    </p>
                  ) : dogsInfo?.has_reached_daily_limit && dogsHistory[0] ? (
                    <p className="text-[11px] font-mono text-ink-soft text-center tabular-nums">
                      Paid at{' '}
                      <strong className="text-ink">
                        {new Date(dogsHistory[0].processed_at || dogsHistory[0].requested_at).toLocaleTimeString([], {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </strong>
                    </p>
                  ) : null}
                </div>
              </div>

              {dogsHistory.length > 0 && (
                <div className="border-t border-border pt-3 space-y-1.5">
                  <p className="font-mono text-[10px] font-semibold uppercase tracking-wider text-ink-faint">
                    Recent DOGS Payouts
                  </p>
                  {dogsHistory.slice(0, 3).map((w) => (
                    <div
                      key={w.id}
                      className="flex items-center justify-between px-3 py-2 rounded-xl bg-surface-soft border border-border text-xs"
                    >
                      <span className="font-mono font-bold text-ink tabular-nums">
                        {parseFloat(w.dogs_amount).toFixed(0)} DOGS
                      </span>
                      <div className="flex items-center gap-2">
                        <span
                          className={`font-semibold capitalize ${
                            w.status === 'approved'
                              ? 'text-success'
                              : w.status === 'rejected'
                              ? 'text-danger'
                              : 'text-warning'
                          }`}
                        >
                          {w.status === 'approved' ? 'paid' : w.status}
                        </span>
                        {w.tx_hash && (
                          <a
                            href={
                              w.tx_hash.startsWith('http')
                                ? w.tx_hash
                                : `https://tonviewer.com/transaction/${w.tx_hash}`
                            }
                            target="_blank"
                            rel="noreferrer"
                            className="text-brand-ink hover:underline"
                          >
                            <ExternalLink size={12} />
                          </a>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </Card>

            {/* 2. GRAM CURRENCY CASHOUT CARD */}
            <Card padding="p-5" className="flex flex-col justify-between gap-4">
              <div>
                <div className="flex items-start justify-between gap-3 mb-4">
                  <div className="flex items-center gap-2.5">
                    <div className="w-10 h-10 rounded-xl bg-success-soft border border-success/25 flex items-center justify-center text-success shrink-0">
                      <Gem size={18} />
                    </div>
                    <div>
                      <span className="font-mono text-[10px] font-semibold uppercase tracking-wider text-success">
                        TON Network
                      </span>
                      <h3 className="text-base font-bold text-ink leading-tight">GRAM Withdrawal</h3>
                    </div>
                  </div>
                  <div className="text-right">
                    <p className="text-[10px] font-medium uppercase text-ink-soft">Available</p>
                    <p className="font-mono text-base font-bold text-ink tabular-nums">
                      {parseFloat(gramInfo?.gram_balance || 0).toFixed(4)}{' '}
                      <span className="text-xs text-ink-soft">GRAM</span>
                    </p>
                  </div>
                </div>

                <div className="space-y-3">
                  <div className="flex gap-2">
                    <input
                      type="number"
                      step="0.05"
                      min="0.5"
                      value={withdrawGramAmount}
                      onChange={(e) => setWithdrawGramAmount(e.target.value)}
                      placeholder="Min 0.5 GRAM"
                      className="flex-1 bg-surface-soft border border-border rounded-xl px-3.5 py-2.5 text-ink font-mono text-sm font-semibold placeholder:text-ink-faint focus:outline-none focus:border-brand"
                    />
                    <button
                      type="button"
                      onClick={() => setWithdrawGramAmount(String(gramInfo?.gram_balance || 0))}
                      className="px-3.5 py-2.5 rounded-xl bg-surface-soft hover:bg-surface-hover border border-border text-ink text-xs font-mono font-bold transition-colors"
                    >
                      MAX
                    </button>
                  </div>

                  <div className="flex justify-between items-center text-[11px] font-medium text-ink-soft px-0.5 tabular-nums">
                    <span>Limit: 1 Withdrawal / Day</span>
                    {gramInfo?.withdrawals_today_count !== undefined && (
                      <span>Today: {gramInfo.withdrawals_today_count}/1</span>
                    )}
                  </div>

                  {suffixOk ? (
                    <div className="bg-success-soft border border-success/25 rounded-xl p-2.5 flex items-center gap-2">
                      <ShieldCheck size={15} className="text-success shrink-0" />
                      <span className="text-xs text-success font-semibold">
                        Name Suffix Confirmed (| Tasky 🐾)
                      </span>
                    </div>
                  ) : (
                    <div className="bg-warning-soft border border-warning/25 rounded-xl p-2.5 flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <AlertCircle size={15} className="text-warning shrink-0" />
                        <span className="text-xs text-warning font-semibold truncate">
                          Requires | Tasky 🐾 in Telegram Name
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={copySuffix}
                        className="text-[11px] bg-surface border border-warning/30 text-warning px-2.5 py-1 rounded-lg font-semibold shrink-0"
                      >
                        {suffixCopied ? 'Copied' : 'Copy'}
                      </button>
                    </div>
                  )}

                  <Button
                    variant="emerald"
                    onClick={handleWithdrawGram}
                    disabled={
                      isWithdrawingGram ||
                      !withdrawGramAmount ||
                      parseFloat(withdrawGramAmount) < 0.5 ||
                      gramInfo?.has_reached_daily_limit
                    }
                    className="w-full"
                  >
                    {isWithdrawingGram ? (
                      <>
                        <Loader2 size={15} className="animate-spin" /> Processing...
                      </>
                    ) : gramInfo?.has_reached_daily_limit ? (
                      <>
                        <Clock size={15} /> Daily Limit Reached (1/1)
                      </>
                    ) : (
                      <>
                        <ArrowUpRight size={15} /> Withdraw to TON Wallet
                      </>
                    )}
                  </Button>
                </div>
              </div>

              {gramInfo?.history?.length > 0 && (
                <div className="border-t border-border pt-3 space-y-1.5">
                  <p className="font-mono text-[10px] font-semibold uppercase tracking-wider text-ink-faint">
                    Recent GRAM Payouts
                  </p>
                  {gramInfo.history.slice(0, 3).map((w) => (
                    <div
                      key={w.id}
                      className="flex items-center justify-between px-3 py-2 rounded-xl bg-surface-soft border border-border text-xs"
                    >
                      <span className="font-mono font-bold text-ink tabular-nums">{w.amount} GRAM</span>
                      <span
                        className={`font-semibold capitalize ${
                          w.status === 'approved'
                            ? 'text-success'
                            : w.status === 'rejected'
                            ? 'text-danger'
                            : 'text-warning'
                        }`}
                      >
                        {w.status}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </Card>
        </div>
      ) : activeTab === 'swap' ? (
        <div className="max-w-xl mx-auto space-y-4">
          <Card padding="p-6" className="space-y-4">
            <div className="flex items-center justify-between">
              <span className="font-mono text-[11px] font-semibold uppercase tracking-wider text-ink-soft">
                You Send (TASKY)
              </span>
              <span className="font-mono text-xs text-ink-soft tabular-nums">
                Avail: <strong className="text-ink">{Math.floor(balance).toLocaleString()}</strong>
              </span>
            </div>

            <div className="flex items-center gap-3">
              <input
                type="number"
                value={swapAmount}
                onChange={(e) => setSwapAmount(e.target.value)}
                placeholder="0"
                className="w-full bg-transparent font-display text-4xl font-bold text-ink focus:outline-none placeholder:text-ink-faint tabular-nums"
              />
              <button
                type="button"
                onClick={() => setSwapAmount(String(Math.floor(balance)))}
                className="px-3 py-1.5 rounded-lg bg-brand-soft text-brand-ink font-mono text-xs font-bold shrink-0"
              >
                MAX
              </button>
            </div>

            <div className="flex items-center justify-center py-1">
              <div className="w-9 h-9 rounded-full bg-surface-soft border border-border flex items-center justify-center text-ink-soft">
                <ArrowDown size={16} />
              </div>
            </div>

            <div className="bg-surface-soft border border-border rounded-2xl p-4 flex items-center justify-between gap-3">
              <div>
                <p className="font-mono text-[10px] font-semibold uppercase tracking-wider text-ink-soft">
                  You Receive
                </p>
                <p className="font-display text-2xl font-bold text-success tabular-nums mt-0.5">
                  ≈ {receiveAmount} USDT
                </p>
              </div>
              <div className="bg-surface border border-border rounded-xl px-3 py-2 flex items-center gap-2 shrink-0">
                <span className="w-5 h-5 rounded-full bg-success text-white text-[10px] font-bold flex items-center justify-center">
                  ₮
                </span>
                <span className="text-xs font-bold text-ink">USDT (TON)</span>
              </div>
            </div>

            <div className="bg-surface-soft border border-border rounded-2xl p-3.5 space-y-2">
              <div className="flex items-center justify-between text-[11px] font-mono">
                <span className="text-ink-faint">Conversion Rate</span>
                <span className="font-semibold text-ink tabular-nums">
                  {Math.round(taskyPerUnit).toLocaleString()} TASKY = 1.00 {selectedDestination}
                </span>
              </div>
              <div className="flex items-center justify-between text-[11px] font-mono">
                <span className="text-ink-faint">Unit Price</span>
                <span className="text-ink-soft tabular-nums">
                  1 TASKY = ${oneTaskyUsd} {selectedDestination}
                </span>
              </div>
              <div className="flex items-center justify-between text-[11px] font-mono pt-1.5 border-t border-border">
                <span className="text-ink-faint">Minimum Swap (0% Fee)</span>
                <span className="font-semibold text-brand-ink tabular-nums">
                  {Number(minSwap).toLocaleString()} TASKY (${minSwapUsd})
                </span>
              </div>
            </div>
          </Card>

          {/* Bound Wallet & Verification */}
          {!isConnected ? (
            <Card padding="p-4" className="flex items-center justify-between gap-3">
              <div>
                <p className="text-sm font-bold text-ink">Connect TON Wallet</p>
                <p className="text-xs text-ink-soft">Bind your destination address for swaps</p>
              </div>
              <Button variant="primary" size="sm" onClick={() => tonConnectUI.openModal()}>
                Connect
              </Button>
            </Card>
          ) : (
            <Card padding="p-4" className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-xl bg-brand-soft text-brand-ink flex items-center justify-center">
                  <WalletIcon size={16} />
                </div>
                <div>
                  <p className="text-[11px] text-ink-soft">Connected TON Address</p>
                  <p className="font-mono text-xs font-bold text-ink">{truncateAddress(walletAddress)}</p>
                </div>
              </div>
              <CheckCircle2 size={16} className="text-success" />
            </Card>
          )}

          {!meetsSwapRequirements && (
            <Card padding="p-4" className="space-y-3 border-sky/30">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-xl bg-sky/10 text-sky flex items-center justify-center">
                    <ShieldCheck size={18} />
                  </div>
                  <div>
                    <h4 className="text-xs font-bold text-ink uppercase tracking-wide">
                      Account Verification Required
                    </h4>
                    <p className="text-[11px] text-ink-soft">100% refundable 5 GRAM verification deposit</p>
                  </div>
                </div>
                <span className="font-mono text-xs font-bold text-sky bg-sky/10 px-2.5 py-1 rounded-full">
                  5 GRAM
                </span>
              </div>
              <Button variant="primary" className="w-full" onClick={() => setShowSwapVerificationModal(true)}>
                Deposit 5 GRAM to Unlock Swaps <ArrowUpRight size={14} />
              </Button>
            </Card>
          )}

          {hasPendingSwap ? (
            <div className="w-full py-3.5 rounded-xl bg-warning-soft border border-warning/30 text-warning font-bold text-sm text-center">
              Pending Swap in Progress
            </div>
          ) : (
            <Button
              variant="primary"
              className="w-full py-3.5"
              onClick={handleSwap}
              disabled={
                isSwapping ||
                !isConnected ||
                !swapAmount ||
                Number(swapAmount) < minSwap ||
                Number(swapAmount) > balance ||
                !meetsSwapRequirements
              }
            >
              {isSwapping
                ? 'Processing...'
                : !isConnected
                ? 'Connect Wallet First'
                : !meetsSwapRequirements
                ? 'Deposit 5 GRAM to Unlock'
                : !swapAmount
                ? 'Enter Amount'
                : Number(swapAmount) < minSwap
                ? `Minimum ${minSwap} TASKY`
                : Number(swapAmount) > balance
                ? 'Insufficient Balance'
                : 'Submit Swap Request'}
            </Button>
          )}
        </div>
      ) : null}

      {/* DOGS Withdrawal Queued Popup Modal */}
      {dogsQueuedModal
        ? createPortal(
            <div className="fixed inset-0 z-[999999] flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm">
              <div className="bg-surface border border-border-strong rounded-3xl p-6 max-w-sm w-full shadow-float relative text-center space-y-4">
                <button
                  type="button"
                  onClick={() => setDogsQueuedModal(null)}
                  className="absolute top-4 right-4 w-8 h-8 rounded-xl bg-surface-soft flex items-center justify-center text-ink-soft hover:text-ink"
                >
                  <X size={16} />
                </button>

                <div className="w-16 h-16 rounded-2xl bg-warning-soft border border-warning/30 flex items-center justify-center mx-auto relative">
                  <Clock size={30} className="text-warning" />
                  <span className="absolute -bottom-1 -right-1 w-6 h-6 rounded-full bg-success text-white flex items-center justify-center text-xs shadow">
                    ✓
                  </span>
                </div>

                <div className="space-y-1">
                  <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-warning-soft text-warning font-mono text-[10px] font-bold uppercase tracking-wider">
                    {dogsQueuedModal.autoPayout !== false ? 'Auto-Paid Under 30 Mins' : 'Pending Manual Review'}
                  </span>
                  <h3 className="font-display text-xl font-bold text-ink pt-1">
                    Withdrawal Queued!
                  </h3>
                  <p className="font-mono text-2xl font-extrabold text-warning tabular-nums">
                    {Number(dogsQueuedModal.amount).toLocaleString()} DOGS
                  </p>
                </div>

                <div className="bg-surface-soft border border-border rounded-2xl p-3.5 text-xs text-ink-soft space-y-2 text-left">
                  <p className="leading-relaxed">
                    {dogsQueuedModal.autoPayout !== false
              ? <>Your withdrawal is <strong className="text-ink">in processing</strong> inside our automatic batch queue. It will be sent straight to your TON wallet <strong className="text-success">within 30 minutes</strong>.</>
              : <>Your withdrawal is <strong className="text-ink">pending manual review</strong> by our team. Once approved, it will be sent straight to your TON wallet.</>
            }
                  </p>
                  <div className="flex items-center justify-between pt-2 border-t border-border font-mono text-[11px]">
                    <span className="text-ink-faint">Wallet</span>
                    <span className="text-ink font-semibold">{truncateAddress(dogsQueuedModal.wallet)}</span>
                  </div>
                </div>

                <Button
                  variant="primary"
                  className="w-full"
                  onClick={() => setDogsQueuedModal(null)}
                >
                  Got It
                </Button>
              </div>
            </div>,
            document.body
          )
        : null}

      {/* USDT Teaser Modal */}
      {isUsdtTeaserOpen
        ? createPortal(
            <AnimatePresence>
              <div className="fixed inset-0 z-[999999] flex items-center justify-center p-4">
                <div
                  className="absolute inset-0 bg-black/65 backdrop-blur-sm"
                  onClick={() => setIsUsdtTeaserOpen(false)}
                />
                <motion.div
                  initial={{ scale: 0.95, opacity: 0 }}
                  animate={{ scale: 1, opacity: 1 }}
                  exit={{ scale: 0.95, opacity: 0 }}
                  className="relative w-full max-w-sm bg-surface rounded-3xl p-6 border border-border-strong shadow-float z-10 text-center"
                >
                  <button
                    onClick={() => setIsUsdtTeaserOpen(false)}
                    className="absolute top-4 right-4 p-2 bg-surface-soft rounded-xl text-ink-soft"
                  >
                    <X size={16} />
                  </button>
                  <div className="w-12 h-12 rounded-2xl bg-brand-soft text-brand-ink flex items-center justify-center mx-auto mb-4">
                    <Coins size={22} />
                  </div>
                  <h2 className="font-display text-xl font-bold text-ink mb-2">USDT Swap Unlock</h2>
                  <p className="text-xs text-ink-soft mb-6 leading-relaxed">
                    Phase 2 swap liquidity is rolling out soon. Get notified as soon as direct USDT swaps unlock.
                  </p>
                  <Button
                    variant={isNotified ? 'secondary' : 'primary'}
                    className="w-full"
                    disabled={isNotified}
                    onClick={async () => {
                      if (isNotified) return;
                      await notifyUsdtUnlock(user?.telegram_id || '123456');
                      setIsNotified(true);
                    }}
                  >
                    {isNotified ? "We'll notify you!" : 'Notify Me When Live'}
                  </Button>
                </motion.div>
              </div>
            </AnimatePresence>,
            document.body
          )
        : null}

      {/* 50-Ads Requirement Modal */}
      {showGram60AdsModal && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm">
          <div className="bg-surface border border-border-strong rounded-3xl p-6 max-w-sm w-full space-y-4 shadow-float relative text-left">
            <button
              onClick={() => setShowGram60AdsModal(false)}
              className="absolute top-4 right-4 w-8 h-8 rounded-xl bg-surface-soft flex items-center justify-center text-ink-soft"
            >
              <X size={16} />
            </button>

            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-xl bg-warning-soft border border-warning/25 flex items-center justify-center text-warning shrink-0">
                <Flame size={20} />
              </div>
              <div>
                <h3 className="text-sm font-bold text-ink">Complete Today&apos;s 50 Ads First</h3>
                <p className="text-xs text-ink-soft mt-0.5">Daily GRAM quest prerequisite</p>
              </div>
            </div>

            <p className="text-xs text-ink-soft leading-relaxed">
              To withdraw GRAM, complete today&apos;s 50-ad quest inside the Gram tab first.
            </p>

            <div className="space-y-2 pt-1">
              <Button
                variant="primary"
                className="w-full"
                onClick={() => {
                  setShowGram60AdsModal(false);
                  if (navigate) navigate('gram');
                }}
              >
                Go to Gram Quest <ArrowUpRight size={14} />
              </Button>
              <Button variant="ghost" className="w-full" onClick={() => setShowGram60AdsModal(false)}>
                Cancel
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* 5 GRAM Swap Verification Modal */}
      {showSwapVerificationModal && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm">
          <div className="bg-surface border border-border-strong rounded-3xl p-5 max-w-sm w-full space-y-3.5 shadow-float relative text-left max-h-[92vh] overflow-y-auto">
            <button
              onClick={() => setShowSwapVerificationModal(false)}
              className="absolute top-4 right-4 w-8 h-8 rounded-xl bg-surface-soft flex items-center justify-center text-ink-soft"
            >
              <X size={16} />
            </button>

            <div className="flex items-center gap-3 pr-8">
              <div className="w-10 h-10 rounded-xl bg-sky/10 border border-sky/25 flex items-center justify-center text-sky shrink-0">
                <ShieldCheck size={20} />
              </div>
              <div>
                <h3 className="text-sm font-bold text-ink">Account Verification</h3>
                <p className="text-xs text-ink-soft">Unlock lifetime unlimited swaps</p>
              </div>
            </div>

            <div className="bg-surface-soft border border-border rounded-2xl p-3.5 space-y-2">
              <div className="flex justify-between items-center text-xs">
                <span className="text-ink-soft font-medium">Verification Amount</span>
                <span className="font-mono font-bold text-sky text-sm">5.00 GRAM</span>
              </div>
              <p className="text-[11px] text-ink-soft leading-relaxed">
                100% refundable human verification deposit (only 0.10 GRAM network fee deducted on withdrawal).
              </p>
            </div>

            <div className="bg-surface-soft border border-border rounded-2xl p-3 space-y-1.5">
              <div className="flex justify-between items-center">
                <span className="font-mono text-[10px] font-semibold uppercase text-ink-soft">
                  Official TON Address
                </span>
                <button
                  onClick={handleCopyDepositAddress}
                  className="text-[11px] font-semibold text-brand-ink flex items-center gap-1"
                >
                  {addressCopied ? <Check size={12} /> : <Copy size={12} />}
                  {addressCopied ? 'Copied' : 'Copy'}
                </button>
              </div>
              <div className="font-mono text-[11px] text-ink bg-bg px-2.5 py-2 rounded-xl border border-border break-all select-all">
                {DEPOSIT_WALLET}
              </div>
            </div>

            <div className="bg-surface-soft border border-border rounded-2xl p-3 space-y-1.5">
              <div className="flex justify-between items-center">
                <span className="font-mono text-[10px] font-semibold uppercase text-warning">
                  Required Memo / Comment
                </span>
                <button
                  onClick={handleCopyMemo}
                  className="text-[11px] font-semibold text-warning flex items-center gap-1"
                >
                  {memoCopied ? <Check size={12} /> : <Copy size={12} />}
                  {memoCopied ? 'Copied' : 'Copy'}
                </button>
              </div>
              <div className="font-mono text-xs font-bold text-warning bg-bg px-2.5 py-2 rounded-xl border border-border select-all">
                TASKY_{user?.telegram_id || ''}
              </div>
            </div>

            <div className="space-y-2 pt-1">
              <Button variant="primary" className="w-full" onClick={() => handlePayVerificationDeposit('tonkeeper')}>
                Pay 5 GRAM via Tonkeeper <ArrowUpRight size={14} />
              </Button>
              <Button
                variant="secondary"
                className="w-full"
                onClick={handleCheckDepositStatus}
                disabled={isCheckingDeposit}
              >
                {isCheckingDeposit ? (
                  <>
                    <Loader2 size={14} className="animate-spin" /> Checking TON Network...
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

      {/* DOGS 5-Ad Anti-Bot Verification Popup (shown ONLY when clicking Withdraw DOGS) */}
      {dogsAdsModal && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => !watchingDogsAd && setDogsAdsModal(null)}
        >
          <div
            className="w-full max-w-sm bg-surface border border-brand/35 rounded-3xl p-6 space-y-4 shadow-2xl relative"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              disabled={watchingDogsAd}
              onClick={() => setDogsAdsModal(null)}
              className="absolute top-4 right-4 w-8 h-8 rounded-xl bg-surface-soft flex items-center justify-center text-ink-soft hover:text-ink disabled:opacity-40"
            >
              <X size={16} />
            </button>

            <div className="flex items-center gap-3 pr-8">
              <div className="w-11 h-11 rounded-2xl bg-brand-soft border border-brand/30 flex items-center justify-center text-brand-ink shrink-0">
                <ShieldCheck size={22} />
              </div>
              <div>
                <h3 className="text-base font-bold text-ink leading-tight">Human Verification</h3>
                <p className="text-xs text-ink-soft mt-0.5">
                  Watch {dogsAdsModal.required} ads to withdraw{' '}
                  <strong className="text-ink">{Number(dogsAdsModal.amount || 0).toLocaleString()} DOGS</strong>
                </p>
              </div>
            </div>

            <div className="bg-surface-soft border border-border rounded-2xl p-4 space-y-3">
              <div className="flex items-center justify-between">
                <span className="font-mono text-[11px] font-bold uppercase tracking-wider text-ink-soft">
                  Ads Watched
                </span>
                <span className="font-mono text-lg font-black text-brand-ink tabular-nums">
                  {Math.min(dogsAdsModal.watched, dogsAdsModal.required)} / {dogsAdsModal.required}
                </span>
              </div>

              <div className="grid grid-cols-5 gap-1.5">
                {Array.from({ length: dogsAdsModal.required }).map((_, i) => (
                  <div
                    key={i}
                    className={`h-2.5 rounded-full transition-all duration-300 ${
                      i < dogsAdsModal.watched
                        ? 'bg-gradient-to-r from-emerald-500 to-teal-400'
                        : 'bg-surface border border-border'
                    }`}
                  />
                ))}
              </div>

              <p className="text-[11px] text-ink-soft leading-relaxed">
                Required on every daily DOGS withdrawal to block automated bots and keep instant payouts safe.
              </p>
            </div>

            <Button
              variant="primary"
              className="w-full py-3.5"
              onClick={handleWatchDogsAd}
              disabled={watchingDogsAd || isWithdrawingDogs}
            >
              {watchingDogsAd || isWithdrawingDogs ? (
                <>
                  <Loader2 size={16} className="animate-spin" />
                  {isWithdrawingDogs ? 'Submitting Withdrawal...' : 'Verifying Ad...'}
                </>
              ) : (
                <>
                  <Play size={16} />
                  Watch Ad ({Math.min(dogsAdsModal.watched, dogsAdsModal.required)}/{dogsAdsModal.required})
                </>
              )}
            </Button>
          </div>
        </div>
      )}

      {/* DOGS Max Withdrawal Limit Popup (shown only when normal user tries > 2,000 DOGS) */}
      {dogsMaxLimitModal && (
        <div
          className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setDogsMaxLimitModal(null)}
        >
          <div
            className="w-full max-w-sm bg-surface border border-warning/30 rounded-3xl p-6 space-y-4 shadow-2xl relative"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => setDogsMaxLimitModal(null)}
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
                  {Number(dogsMaxLimitModal.maxLimit || 2000).toLocaleString()} DOGS
                </strong>{' '}
                per withdrawal.
              </p>
              <p>
                You entered{' '}
                <strong className="text-warning font-mono">
                  {Number(dogsMaxLimitModal.requested || 0).toLocaleString()} DOGS
                </strong>
                . Lower your amount to{' '}
                <strong className="text-ink font-mono">
                  {Number(dogsMaxLimitModal.maxLimit || 2000).toLocaleString()} DOGS
                </strong>{' '}
                or purchase any <strong className="text-ink">DOGS Plan</strong> to remove the maximum withdrawal limit.
              </p>
            </div>

            <div className="space-y-2 pt-1">
              <Button
                variant="primary"
                className="w-full"
                onClick={() => {
                  setDogsMaxLimitModal(null);
                  navigate?.('plans');
                }}
              >
                👑 View DOGS Plans
              </Button>
              <Button
                variant="secondary"
                className="w-full"
                onClick={() => {
                  setWithdrawDogsAmount(String(dogsMaxLimitModal.maxLimit || 2000));
                  setDogsMaxLimitModal(null);
                }}
              >
                Set Amount to {Number(dogsMaxLimitModal.maxLimit || 2000).toLocaleString()} DOGS
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
