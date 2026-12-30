import React, { useState, useEffect, useCallback } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Clock,
  CheckCircle2,
  ShieldCheck,
  Users,
  Wallet,
  ExternalLink,
  Copy,
  Check,
  ArrowUpRight,
  RefreshCw,
  Loader2,
  X,
  Lock,
  Sparkles,
  AlertCircle,
  Info,
  ChevronRight,
} from 'lucide-react';
import { useTonConnectUI, useTonAddress } from '@tonconnect/ui-react';
import { createPortal } from 'react-dom';
import Card from '../components/Card';
import Button from '../components/Button';
import { useToast } from '../App';
import { useTranslation } from '../i18n/I18nContext';
import {
  getDogsPlansOverview,
  activateFreeDogsPlan,
  createDogsPlanInvoice,
  verifyDogsPlanPayment,
  claimDogsPlanReward,
} from '../api';
import triggerConfetti from '../confetti';

const DEFAULT_ADMIN_WALLET = 'UQA8f9SLFDfZy3-MbKJrA7cyDX_lea8E4aAm425WKkPVerc6';

const FALLBACK_CATALOG = [
  {
    plan_key: 'exclusive_50g',
    name: 'Royal Sovereign 50G',
    subtitle: 'Ultra-Exclusive 2-Slot Miner · 150,000 DOGS daily for 10 days',
    description:
      'Strictly limited to 2 holders worldwide! Deposit 50.0 GRAM from your external TON wallet to unlock +150,000 DOGS every 24h for 10 days (1,500,000 DOGS total).',
    badge: '50 GRAM · 2 SLOTS ONLY',
    tier_tag: 'EXCLUSIVE · 2 SLOTS',
    image: '/plans/top-dog.jpg',
    payment_type: 'wallet_gram',
    price_gram: 50.0,
    required_valid_referrals: 0,
    daily_dogs: 150000,
    validity_days: 10,
    max_claims: 10,
    total_dogs: 1500000,
    max_global_slots: 2,
    slots_remaining: 2,
    is_exclusive: true,
    is_purchasable: true,
  },
  {
    plan_key: 'whale_10g',
    name: 'Whale King Pack',
    subtitle: 'High-yield pack · 30,000 DOGS daily for 10 days via TON wallet',
    description:
      'High-yield DOGS pack! Deposit 10.0 GRAM from your external TON wallet to unlock +30,000 DOGS every 24h for 10 days (300,000 DOGS total).',
    badge: '10.0 GRAM · BEST VALUE',
    tier_tag: 'BEST VALUE',
    image: '/plans/top-dog.jpg',
    payment_type: 'wallet_gram',
    price_gram: 10.0,
    required_valid_referrals: 0,
    daily_dogs: 30000,
    validity_days: 10,
    max_claims: 10,
    total_dogs: 300000,
    is_purchasable: true,
  },
  {
    plan_key: 'legend_8g',
    name: 'Legend Pack',
    subtitle: 'VIP yield pack · 20,000 DOGS daily for 10 days via TON wallet',
    description:
      'Built for serious earners! Deposit 8.0 GRAM from your external TON wallet and claim +20,000 DOGS every 24h for 10 days (200,000 DOGS total).',
    badge: '8.0 GRAM · VIP TIER',
    tier_tag: 'VIP TIER',
    image: '/plans/alpha-pack.jpg',
    payment_type: 'wallet_gram',
    price_gram: 8.0,
    required_valid_referrals: 0,
    daily_dogs: 20000,
    validity_days: 10,
    max_claims: 10,
    total_dogs: 200000,
    is_purchasable: true,
  },
  {
    plan_key: 'titan_5g',
    name: 'Titan Pack',
    subtitle: 'High-yield pack · 13,000 DOGS daily for 10 days via TON wallet',
    description:
      'Step up your daily DOGS yield! Deposit 5.0 GRAM from your external TON wallet and claim +13,000 DOGS every 24h for 10 days (130,000 DOGS total).',
    badge: '5.0 GRAM · PRO TIER',
    tier_tag: 'PRO TIER',
    image: '/plans/hound-boost.jpg',
    payment_type: 'wallet_gram',
    price_gram: 5.0,
    required_valid_referrals: 0,
    daily_dogs: 13000,
    validity_days: 10,
    max_claims: 10,
    total_dogs: 130000,
    is_purchasable: true,
  },
  {
    plan_key: 'top_dog_5000',
    name: 'Top Dog Pack',
    subtitle: 'Most popular pack · 6,000 DOGS daily for 10 days via TON wallet',
    description:
      'Our most popular DOGS pack! Deposit 2.5 GRAM from your external TON wallet to unlock +6,000 DOGS every 24h for 10 days (60,000 DOGS total).',
    badge: '2.5 GRAM · MOST POPULAR',
    tier_tag: 'MOST POPULAR',
    image: '/plans/top-dog.jpg',
    payment_type: 'wallet_gram',
    price_gram: 2.5,
    required_valid_referrals: 0,
    daily_dogs: 6000,
    validity_days: 10,
    max_claims: 10,
    total_dogs: 60000,
    is_purchasable: true,
  },
  {
    plan_key: 'alpha_2500',
    name: 'Alpha Pack',
    subtitle: 'Starter paid pack · 4,400 DOGS daily for 5 days via TON wallet',
    description:
      'Entry-level paid DOGS pack! Deposit 1.0 GRAM from your external TON wallet and claim +4,400 DOGS every 24h for 5 days (22,000 DOGS total).',
    badge: '1.0 GRAM · STARTER',
    tier_tag: 'STARTER',
    image: '/plans/alpha-pack.jpg',
    payment_type: 'wallet_gram',
    price_gram: 1.0,
    required_valid_referrals: 0,
    daily_dogs: 4400,
    validity_days: 5,
    max_claims: 5,
    total_dogs: 22000,
    is_purchasable: true,
  },
  {
    plan_key: 'free_500',
    name: 'Pup Starter Pack',
    subtitle: 'Free referral pack · Invite 10 valid friends to unlock +500 DOGS/day',
    description:
      'Invite 10 new active friends who complete at least 3 tasks. Once unlocked, claim +500 DOGS every 24h straight to your DOGS balance for 3 days (1,500 DOGS total).',
    badge: 'FREE · 10 VALID REFS',
    tier_tag: 'FREE PACK',
    image: '/plans/pup-starter.jpg',
    payment_type: 'free',
    price_gram: 0,
    required_valid_referrals: 10,
    daily_dogs: 500,
    validity_days: 3,
    max_claims: 3,
    total_dogs: 1500,
    is_purchasable: true,
  },
  {
    plan_key: 'apex_coming_soon',
    name: 'Apex Pack',
    subtitle: 'High-tier VIP DOGS pack launching soon · Stay tuned!',
    description:
      'A next-level DOGS earning pack is arriving soon with boosted daily payouts and exclusive perks.',
    badge: 'COMING SOON',
    tier_tag: 'COMING SOON',
    image: '/plans/apex-coming-soon.jpg',
    payment_type: 'coming_soon',
    price_gram: null,
    required_valid_referrals: 0,
    daily_dogs: null,
    validity_days: null,
    max_claims: null,
    total_dogs: null,
    is_purchasable: false,
    coming_soon: true,
  },
];

function formatHms(totalSeconds) {
  const sec = Math.max(0, Math.floor(totalSeconds || 0));
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function formatExpiry(totalSeconds) {
  const sec = Math.max(0, Math.floor(totalSeconds || 0));
  const d = Math.floor(sec / 86400);
  const h = Math.floor((sec % 86400) / 3600);
  const m = Math.floor((sec % 3600) / 60);
  if (d > 0) return `${d}d ${h}h ${m}m left`;
  return `${h}h ${m}m left`;
}

function getTierAccent(planKey) {
  switch (planKey) {
    case 'free_500':
      return {
        border: 'border-success/30 hover:border-success/60',
        pill: 'bg-success-soft text-success border-success/30',
        glow: 'from-emerald-500/15 to-teal-500/5',
      };
    case 'alpha_2500':
      return {
        border: 'border-sky/35 hover:border-sky/70',
        pill: 'bg-sky/10 text-sky-700 dark:text-cyan-300 border-sky/30',
        glow: 'from-cyan-500/10 to-blue-500/5',
      };
    case 'top_dog_5000':
      return {
        border: 'border-purple-500/40 hover:border-purple-500/80',
        pill: 'bg-purple-500/15 text-purple-700 dark:text-purple-300 border-purple-500/35',
        glow: 'from-purple-500/10 to-fuchsia-500/5',
      };
    case 'titan_5g':
      return {
        border: 'border-indigo-500/40 hover:border-indigo-500/80',
        pill: 'bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 border-indigo-500/35',
        glow: 'from-indigo-500/15 to-blue-500/5',
      };
    case 'legend_8g':
      return {
        border: 'border-rose-500/40 hover:border-rose-500/80',
        pill: 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/35',
        glow: 'from-rose-500/15 to-pink-500/5',
      };
    case 'exclusive_50g':
      return {
        border: 'border-amber-400/70 hover:border-amber-300',
        pill: 'bg-amber-500/20 text-amber-300 border-amber-400/50',
        glow: 'from-amber-500/20 via-pink-500/10 to-violet-500/10',
      };
    case 'whale_10g':
      return {
        border: 'border-warning/45 hover:border-warning/80',
        pill: 'bg-warning-soft text-warning border-warning/40',
        glow: 'from-amber-500/20 to-orange-500/5',
      };
    default:
      return {
        border: 'border-border hover:border-border-strong',
        pill: 'bg-surface-soft text-ink-faint border-border',
        glow: 'from-slate-500/10 to-slate-800/5',
      };
  }
}

export default function DogsPlans({ user, refreshUser, navigate }) {
  const { showToast } = useToast();
  const { t } = useTranslation();

  const getPlanName = (plan) => {
    const key = `plans.items.${plan.plan_key}.name`;
    const val = t(key);
    return val !== key ? val : plan.name;
  };
  const getPlanDesc = (plan) => {
    const key = `plans.items.${plan.plan_key}.description`;
    const val = t(key);
    return val !== key ? val : (plan.description || plan.subtitle);
  };
  const getPlanTag = (plan) => {
    const key = `plans.items.${plan.plan_key}.tierTag`;
    const val = t(key);
    return val !== key ? val : (plan.tier_tag || plan.badge);
  };
  const [tonConnectUI] = useTonConnectUI();
  const connectedAddress = useTonAddress();
  const telegramId = user?.telegram_id || window.Telegram?.WebApp?.initDataUnsafe?.user?.id;

  const [overview, setOverview] = useState(null);
  const [loading, setLoading] = useState(true);
  const [activatingFree, setActivatingFree] = useState(false);
  const [creatingInvoice, setCreatingInvoice] = useState(false);
  const [claimingPlanId, setClaimingPlanId] = useState(null);

  // Selected plan for "Know More" Detail Modal
  const [selectedPlan, setSelectedPlan] = useState(null);

  // External TON wallet checkout modal state
  const [paymentModalOpen, setPaymentModalOpen] = useState(false);
  const [checkoutPlan, setCheckoutPlan] = useState(null);
  const [invoice, setInvoice] = useState(null);
  const [verifyingPay, setVerifyingPay] = useState(false);
  const [txHashInput, setTxHashInput] = useState('');
  const [copiedWallet, setCopiedWallet] = useState(false);
  const [copiedMemo, setCopiedMemo] = useState(false);

  const [nowMs, setNowMs] = useState(Date.now());
  const [serverOffsetMs, setServerOffsetMs] = useState(0);
  const [awaitingPayPoll, setAwaitingPayPoll] = useState(false);
  const actionLockRef = React.useRef(false);

  useEffect(() => {
    const iv = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(iv);
  }, []);

  const effectiveNowMs = nowMs + serverOffsetMs;

  const loadOverview = useCallback(
    async (silent = false) => {
      if (!telegramId) return;
      if (!silent) setLoading(true);
      try {
        const { data, error } = await getDogsPlansOverview(telegramId);
        if (!error && data) {
          if (data.server_now) {
            const sMs = new Date(data.server_now).getTime();
            if (!Number.isNaN(sMs)) setServerOffsetMs(sMs - Date.now());
          }
          setOverview(data);
          if (data.pending_invoice) {
            setInvoice((prev) => prev || { ...data.pending_invoice, admin_wallet: data.admin_wallet });
          } else {
            setInvoice(null);
          }
        }
      } catch (err) {
        console.error('Failed to load DOGS plans:', err);
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [telegramId]
  );

  const autoCheckedInvRef = React.useRef(null);

  useEffect(() => {
    loadOverview(false);
  }, [loadOverview]);

  useEffect(() => {
    const pendInv = overview?.pending_invoice;
    if (!telegramId || !pendInv) return;
    if (autoCheckedInvRef.current === pendInv.id) return;
    autoCheckedInvRef.current = pendInv.id;

    verifyDogsPlanPayment(telegramId, pendInv.id, '', connectedAddress || '')
      .then(({ data }) => {
        if (data?.success && data?.status === 'active') {
          triggerConfetti({ particleCount: 110, spread: 80, origin: { y: 0.6 } });
          showToast(data.message || 'DOGS Pack activated!', 'success');
          loadOverview(true);
          refreshUser?.();
        }
      })
      .catch(() => {});
  }, [telegramId, overview?.pending_invoice, connectedAddress, loadOverview, refreshUser, showToast]);

  const activeValidRefs = Number(overview?.active_valid_referrals ?? 0);
  const dogsBalance = Number(overview?.dogs_balance ?? user?.dogs_balance ?? 0);
  const freePlanUsed = Boolean(overview?.free_plan_used);
  const adminWallet = overview?.admin_wallet || DEFAULT_ADMIN_WALLET;
  const rawCatalog = overview?.catalog?.length ? overview.catalog : FALLBACK_CATALOG;
  const catalog = freePlanUsed
    ? rawCatalog.filter((c) => c.plan_key !== 'free_500')
    : rawCatalog;

  const plansList = overview?.plans || [];
  const activePlans = plansList.filter((p) => {
    const expMs = new Date(p.expires_at).getTime();
    return p.status === 'active' && p.claims_made < p.max_claims && effectiveNowMs < expMs;
  });
  const pastPlans = plansList.filter((p) => !activePlans.some((a) => a.id === p.id));

  const isPlanActive = (planKey) => activePlans.some((p) => p.plan_key === planKey);
  const isOneTimeUsed = (plan) => {
    if (!plan?.one_time_only) return false;
    if (plan.plan_key === 'alpha_2500') {
      return plansList.some((p) => p.plan_key === 'alpha_2500' || p.plan_key === 'top_dog_5000');
    }
    return plansList.some((p) => p.plan_key === plan.plan_key);
  };

  const handleActivateFree = async () => {
    if (!telegramId || actionLockRef.current || activatingFree) return;
    if (activeValidRefs < 10) {
      showToast(`Need 10 new active valid referrals to activate (you have ${activeValidRefs}/10).`, 'error');
      return;
    }
    actionLockRef.current = true;
    setActivatingFree(true);
    try {
      const { data, error } = await activateFreeDogsPlan(telegramId);
      if (error || !data?.success) {
        showToast(error || data?.error || 'Could not activate Pup Starter Pack.', 'error');
        return;
      }
      triggerConfetti({ particleCount: 90, spread: 70, origin: { y: 0.6 } });
      showToast(data.message || 'Pup Starter Pack activated!', 'success');
      setSelectedPlan(null);
      await loadOverview(true);
      refreshUser?.();
    } catch {
      showToast('Connection error activating Pup Starter Pack.', 'error');
    } finally {
      setActivatingFree(false);
      actionLockRef.current = false;
    }
  };

  const handleOpenPaidCheckout = async (plan) => {
    if (!telegramId || !plan || actionLockRef.current || creatingInvoice) return;
    if (isPlanActive(plan.plan_key)) {
      showToast(`You already have an active ${plan.name}.`, 'info');
      return;
    }
    if (isOneTimeUsed(plan)) {
      showToast(`${plan.name} (${plan.price_gram} GRAM) is a one-time plan and has already been purchased on your account.`, 'info');
      return;
    }
    actionLockRef.current = true;
    setCreatingInvoice(true);
    try {
      const { data, error } = await createDogsPlanInvoice(telegramId, plan.plan_key);
      if (error || !data?.success) {
        showToast(error || data?.error || 'Could not create payment invoice.', 'error');
        return;
      }
      setSelectedPlan(null);
      setCheckoutPlan(plan);
      setInvoice(data.invoice);
      setAwaitingPayPoll(false);
      setPaymentModalOpen(true);
    } catch {
      showToast('Network error creating invoice.', 'error');
    } finally {
      setCreatingInvoice(false);
      actionLockRef.current = false;
    }
  };

  const handlePayWithWallet = async () => {
    if (!invoice) return;
    const price = parseFloat(invoice.price_gram || checkoutPlan?.price_gram || 0.5);
    const nanoAmount = Math.round(price * 1e9);
    const wallet = invoice.admin_wallet || adminWallet;
    const memo = invoice.memo || '';

    try {
      await navigator.clipboard.writeText(memo);
      showToast('Memo copied! Opening external TON wallet...', 'info');
    } catch {}

    setAwaitingPayPoll(true);
    const tonkeeperUrl = `https://app.tonkeeper.com/transfer/${wallet}?amount=${nanoAmount}&text=${encodeURIComponent(
      memo
    )}`;

    if (window.Telegram?.WebApp?.openLink) {
      window.Telegram.WebApp.openLink(tonkeeperUrl);
    } else {
      window.open(tonkeeperUrl, '_blank', 'noopener,noreferrer');
    }
  };

  const handlePayWithTonConnect = async () => {
    if (!invoice || actionLockRef.current) return;
    const price = parseFloat(invoice.price_gram || checkoutPlan?.price_gram || 0.5);
    const nanoAmount = Math.round(price * 1e9);
    const wallet = invoice.admin_wallet || adminWallet;

    if (!connectedAddress) {
      try {
        tonConnectUI.openModal();
      } catch {}
      return;
    }

    actionLockRef.current = true;
    try {
      setVerifyingPay(true);
      const msg = { address: wallet, amount: nanoAmount.toString() };
      if (invoice.tonconnect_payload) {
        msg.payload = invoice.tonconnect_payload;
      }
      await tonConnectUI.sendTransaction({
        validUntil: Math.floor(Date.now() / 1000) + 600,
        messages: [msg],
      });
      setAwaitingPayPoll(true);
      showToast('Transaction sent! Auto-checking blockchain...', 'success');
    } catch (err) {
      console.warn('[TonConnect] cancel/error:', err?.message);
      showToast('Cancelled or failed — you can also pay via Tonkeeper button above.', 'info');
    } finally {
      setVerifyingPay(false);
      actionLockRef.current = false;
    }
  };

  const handleVerifyPayment = useCallback(
    async (silent = false) => {
      if (!telegramId || !invoice || actionLockRef.current) return;
      actionLockRef.current = true;
      if (!silent) setVerifyingPay(true);
      try {
        const { data, error } = await verifyDogsPlanPayment(
          telegramId,
          invoice.id,
          txHashInput.trim(),
          connectedAddress || ''
        );
        if (error) {
          if (!silent) showToast(error, 'error');
          return;
        }
        if (data?.success && data?.status === 'active') {
          triggerConfetti({ particleCount: 110, spread: 80, origin: { y: 0.6 } });
          showToast(data.message || 'DOGS Pack activated!', 'success');
          setAwaitingPayPoll(false);
          setPaymentModalOpen(false);
          setTxHashInput('');
          await loadOverview(true);
          refreshUser?.();
        } else if (!silent) {
          showToast(
            data?.message || 'Transfer not detected yet. Wait 15–30s after paying and tap Verify again.',
            'info'
          );
        }
      } catch {
        if (!silent) showToast('Network error verifying payment.', 'error');
      } finally {
        if (!silent) setVerifyingPay(false);
        actionLockRef.current = false;
      }
    },
    [telegramId, invoice, txHashInput, connectedAddress, loadOverview, refreshUser, showToast]
  );

  useEffect(() => {
    if (!paymentModalOpen || !awaitingPayPoll || !invoice) return;
    const iv = setInterval(() => {
      handleVerifyPayment(true);
    }, 7000);
    return () => clearInterval(iv);
  }, [paymentModalOpen, awaitingPayPoll, invoice, handleVerifyPayment]);

  const handleClaimPlan = async (planId) => {
    if (!telegramId || actionLockRef.current || claimingPlanId !== null) return;
    actionLockRef.current = true;
    setClaimingPlanId(planId);
    try {
      const { data, error } = await claimDogsPlanReward(telegramId, planId);
      if (error || !data?.success) {
        showToast(error || data?.error || 'Could not claim daily reward.', 'error');
        await loadOverview(true);
        return;
      }
      triggerConfetti({ particleCount: 100, spread: 75, origin: { y: 0.6 } });
      showToast(data.message || `+${data.claimed_dogs} DOGS added to your balance!`, 'success');
      await loadOverview(true);
      refreshUser?.();
    } catch {
      showToast('Connection error claiming reward.', 'error');
    } finally {
      setClaimingPlanId(null);
      actionLockRef.current = false;
    }
  };

  const copyText = (text, which) => {
    navigator.clipboard.writeText(text);
    if (which === 'wallet') {
      setCopiedWallet(true);
      setTimeout(() => setCopiedWallet(false), 2000);
    } else {
      setCopiedMemo(true);
      setTimeout(() => setCopiedMemo(false), 2000);
    }
    showToast(`Copied ${which}!`, 'info');
  };

  if (loading && !overview) {
    return (
      <div className="p-4 md:p-6 space-y-4">
        <div className="h-28 bg-surface border border-border rounded-3xl skeleton-pulse" />
        <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
          <div className="h-56 bg-surface border border-border rounded-3xl skeleton-pulse" />
          <div className="h-56 bg-surface border border-border rounded-3xl skeleton-pulse" />
          <div className="h-56 bg-surface border border-border rounded-3xl skeleton-pulse" />
        </div>
      </div>
    );
  }

  return (
    <>
      <div className="p-4 md:p-6 space-y-5 pb-24 md:pb-10">
        {/* Top Header */}
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
          <div>
            <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.18em] text-warning">
              {t('plans.eyebrow')}
            </span>
            <h1 className="font-display text-2xl font-bold text-ink tracking-tight mt-0.5">
              {t('plans.title')}
            </h1>
            <p className="text-xs text-ink-faint mt-1">
              {t('plans.subtitle')}
            </p>
          </div>
          <div className="flex items-center gap-2 self-start sm:self-auto">
            <button
              type="button"
              onClick={() => loadOverview(false)}
              className="p-2.5 rounded-xl bg-surface border border-border text-ink-faint hover:text-ink transition-colors"
              title={t('plans.refresh')}
            >
              <RefreshCw size={15} />
            </button>
            <Button variant="secondary" size="sm" onClick={() => navigate?.('wallet')}>
              {t('plans.withdrawDogs')} <ArrowUpRight size={14} />
            </Button>
          </div>
        </div>

        {/* Compact DOGS Balance Bar */}
        <Card padding="p-4" className="bg-surface border-border">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-2xl bg-warning-soft border border-warning/25 flex items-center justify-center text-lg">
                🦴
              </div>
              <div>
                <span className="font-mono text-[10px] uppercase tracking-wider text-ink-faint block">
                  {t('plans.yourDogsBalance')}
                </span>
                <p className="font-display text-lg font-bold text-ink tabular-nums">
                  {dogsBalance.toLocaleString(undefined, { maximumFractionDigits: 2 })}{' '}
                  <span className="text-xs font-mono text-warning">DOGS</span>
                </p>
              </div>
            </div>
            <span className="font-mono text-[11px] font-bold text-success bg-success-soft border border-success/20 px-2.5 py-1 rounded-full shrink-0">
              {t('plans.upTo50k')}
            </span>
          </div>
        </Card>

        {/* ACTIVE PLANS SECTION (Includes Legacy 0.2 GRAM holders who still have remaining days) */}
        {activePlans.length > 0 && (
          <div className="space-y-3">
            <div className="flex items-center gap-2">
              <Sparkles size={15} className="text-success" />
              <h2 className="font-display text-sm font-bold text-ink uppercase tracking-wider">
                {t('plans.myActivePacks', { count: activePlans.length })}
              </h2>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {activePlans.map((plan) => {
                const expMs = new Date(plan.expires_at).getTime();
                const expirySec = Math.max(0, Math.floor((expMs - effectiveNowMs) / 1000));
                let nextSec = 0;
                let canClaimNow = false;
                if (!plan.last_claimed_at) {
                  canClaimNow = true;
                } else {
                  const nextMs = new Date(plan.last_claimed_at).getTime() + 24 * 3600 * 1000;
                  if (effectiveNowMs >= nextMs) {
                    canClaimNow = true;
                  } else {
                    nextSec = Math.max(0, Math.ceil((nextMs - effectiveNowMs) / 1000));
                  }
                }
                const progressPct = Math.min(100, Math.round((plan.claims_made / plan.max_claims) * 100));

                return (
                  <Card key={plan.id} padding="p-5" className="border-success/35 bg-surface space-y-4">
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-center gap-3">
                        <img
                          src={plan.image || '/plans/hound-boost.jpg'}
                          alt={plan.plan_name}
                          className="w-12 h-12 rounded-2xl object-cover border border-border shrink-0"
                        />
                        <div>
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="font-mono text-[10px] font-bold uppercase tracking-wider text-success">
                              {t('plans.activeClaimed', { made: plan.claims_made, max: plan.max_claims })}
                            </span>
                            {plan.is_legacy && (
                              <span className="font-mono text-[9px] font-bold uppercase px-1.5 py-0.5 rounded bg-warning-soft text-warning">
                                {t('plans.legacyHolder')}
                              </span>
                            )}
                          </div>
                          <h3 className="font-display text-base font-bold text-ink">{getPlanName(plan)}</h3>
                        </div>
                      </div>
                      <span className="px-2.5 py-1 rounded-full bg-surface-soft border border-border font-mono text-[10px] text-ink-soft tabular-nums shrink-0">
                        {formatExpiry(expirySec)}
                      </span>
                    </div>

                    <div>
                      <div className="flex justify-between text-[11px] font-mono text-ink-faint mb-1.5">
                        <span>+{plan.daily_dogs.toLocaleString()} {t('plans.dogsPerDay')}</span>
                        <span>{plan.total_claimed_dogs.toLocaleString()} {t('plans.dogsClaimed')}</span>
                      </div>
                      <div className="h-2 rounded-full bg-surface-soft overflow-hidden border border-border">
                        <div
                          className="h-full bg-gradient-to-r from-emerald-500 to-teal-400 transition-all duration-500"
                          style={{ width: `${progressPct}%` }}
                        />
                      </div>
                    </div>

                    {canClaimNow ? (
                      <Button
                        variant="emerald"
                        className="w-full py-3"
                        onClick={() => handleClaimPlan(plan.id)}
                        disabled={claimingPlanId === plan.id}
                      >
                        {claimingPlanId === plan.id ? (
                          <>
                            <Loader2 size={15} className="animate-spin" /> {t('plans.claiming')}
                          </>
                        ) : (
                          <>
                            <CheckCircle2 size={15} /> {t('plans.claimToday', { amount: plan.daily_dogs.toLocaleString() })}
                          </>
                        )}
                      </Button>
                    ) : (
                      <div className="w-full py-3 px-4 rounded-2xl bg-surface-soft border border-border flex items-center justify-center gap-2 font-mono text-xs text-ink-soft tabular-nums">
                        <Clock size={14} className="text-warning" />
                        <span>{t('plans.nextClaimIn', { time: formatHms(nextSec) })}</span>
                      </div>
                    )}
                  </Card>
                );
              })}
            </div>
          </div>
        )}

        {/* EXCLUSIVE 50 GRAM 2-SLOT HIGHLIGHTED BANNER (ABOVE GRID WITH BORDER CROSS) */}
        {(() => {
          const exclusivePlan = catalog.find((p) => p.plan_key === 'exclusive_50g' || p.is_exclusive);
          if (!exclusivePlan) return null;
          const slotsLeft = exclusivePlan.slots_remaining ?? exclusivePlan.max_global_slots ?? 2;
          const maxSlots = exclusivePlan.max_global_slots ?? 2;
          const soldOut = slotsLeft <= 0 || exclusivePlan.is_purchasable === false;
          const activeNow = isPlanActive(exclusivePlan.plan_key);

          return (
            <div className="relative p-[2px] rounded-3xl bg-gradient-to-r from-amber-400 via-pink-500 to-violet-500 shadow-xl shadow-amber-500/15 overflow-hidden">
              {/* Diagonal Crossed Border Accent */}
              <div className="pointer-events-none absolute -top-6 -right-6 w-28 h-28 rotate-45 bg-gradient-to-br from-amber-300/40 via-pink-500/30 to-transparent border border-amber-300/50" />
              <div className="pointer-events-none absolute -bottom-6 -left-6 w-24 h-24 rotate-45 bg-gradient-to-tr from-violet-500/35 via-amber-400/25 to-transparent border border-pink-400/40" />

              <button
                type="button"
                disabled={soldOut}
                onClick={() => !soldOut && setSelectedPlan(exclusivePlan)}
                className="relative w-full text-left rounded-[22px] bg-gradient-to-br from-[#140e24] via-[#111827] to-[#1f1218] p-4 sm:p-5 flex flex-col sm:flex-row items-center gap-4 transition-all hover:brightness-110 disabled:opacity-75"
              >
                <div className="relative w-24 h-24 sm:w-28 sm:h-28 rounded-2xl overflow-hidden border-2 border-amber-400/70 shrink-0 shadow-lg">
                  <img
                    src={exclusivePlan.image || '/plans/top-dog.jpg'}
                    alt={exclusivePlan.name}
                    className="w-full h-full object-cover"
                  />
                  <span className="absolute top-1.5 left-1.5 px-1.5 py-0.5 rounded-md bg-amber-400 text-black font-mono text-[8.5px] font-black uppercase">
                    VIP 50G
                  </span>
                  {activeNow && (
                    <span className="absolute top-1.5 right-1.5 w-2.5 h-2.5 rounded-full bg-emerald-400 ring-2 ring-black" />
                  )}
                </div>

                <div className="flex-1 min-w-0 space-y-2 text-center sm:text-left">
                  <div className="flex items-center justify-center sm:justify-start gap-2 flex-wrap">
                    <span className="px-2.5 py-0.5 rounded-full bg-gradient-to-r from-amber-400 to-pink-500 text-black font-mono text-[9.5px] font-black uppercase tracking-wider">
                      👑 EXCLUSIVE · {maxSlots} SLOTS ONLY
                    </span>
                    <span
                      className={`px-2.5 py-0.5 rounded-full font-mono text-[9.5px] font-black border ${
                        soldOut
                          ? 'bg-rose-500/20 text-rose-300 border-rose-500/40'
                          : 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                      }`}
                    >
                      {soldOut ? 'SOLD OUT (0/2)' : `🔥 ${slotsLeft}/${maxSlots} SLOTS LEFT`}
                    </span>
                  </div>

                  <h3 className="font-display text-lg sm:text-xl font-black text-white tracking-tight">
                    {exclusivePlan.name}
                  </h3>

                  <div className="flex items-baseline justify-center sm:justify-start gap-2 flex-wrap">
                    <span className="font-display text-2xl font-black text-amber-300 tabular-nums">
                      {Number(exclusivePlan.total_dogs || 1500000).toLocaleString()} DOGS
                    </span>
                    <span className="font-mono text-[11px] font-bold text-slate-300">
                      (+{Number(exclusivePlan.daily_dogs || 150000).toLocaleString()}/d × {exclusivePlan.validity_days || 10}d)
                    </span>
                  </div>
                </div>

                <div className="w-full sm:w-auto shrink-0">
                  <div
                    className={`px-5 py-3 rounded-2xl font-mono text-xs font-black text-center shadow-lg ${
                      soldOut
                        ? 'bg-slate-800 text-slate-400 border border-slate-700'
                        : 'bg-gradient-to-r from-amber-400 via-orange-400 to-pink-500 text-black'
                    }`}
                  >
                    {soldOut ? 'SOLD OUT' : `${exclusivePlan.price_gram} GRAM →`}
                  </div>
                </div>
              </button>
            </div>
          );
        })()}

        {/* AVAILABLE PACKS BOX GRID */}
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-sm font-bold text-ink uppercase tracking-wider">
              {t('plans.explorePacks')}
            </h2>
            <span className="font-mono text-[10px] text-ink-faint">{t('plans.tapForDetails')}</span>
          </div>

          <div className="grid grid-cols-2 md:grid-cols-3 gap-3.5">
            {catalog.filter((p) => p.plan_key !== 'exclusive_50g' && !p.is_exclusive && !isOneTimeUsed(p)).map((plan) => {
              const accent = getTierAccent(plan.plan_key);
              const activeNow = isPlanActive(plan.plan_key);
              const oneTimeUsed = !activeNow && isOneTimeUsed(plan);
              const isFree = plan.payment_type === 'free';
              const isComingSoon = Boolean(plan.coming_soon || plan.payment_type === 'coming_soon');

              return (
                <motion.button
                  key={plan.plan_key}
                  type="button"
                  whileHover={{ y: -2 }}
                  whileTap={{ scale: 0.98 }}
                  onClick={() => setSelectedPlan(plan)}
                  className={`text-left rounded-3xl bg-gradient-to-b ${accent.glow} bg-surface border ${accent.border} p-3.5 flex flex-col justify-between gap-3 transition-all shadow-sm relative overflow-hidden`}
                >
                  {/* Clean Square Image + Single Corner Badge (Fast Eager Load) */}
                  <div className="relative w-full aspect-square rounded-2xl overflow-hidden border border-border bg-surface-soft">
                    <img
                      src={plan.image || '/plans/hound-boost.jpg'}
                      alt={plan.name}
                      loading="eager"
                      decoding="async"
                      className={`w-full h-full object-cover ${isComingSoon ? 'opacity-65 grayscale-[30%]' : ''}`}
                    />
                    <span
                      className={`absolute top-2 left-2 px-2 py-0.5 rounded-full border backdrop-blur-md font-mono text-[8.5px] font-bold uppercase tracking-wider bg-surface/95 shadow-sm ${accent.pill}`}
                    >
                      {getPlanTag(plan)}
                    </span>
                    {activeNow && (
                      <span className="absolute top-2 right-2 w-2.5 h-2.5 rounded-full bg-success ring-2 ring-surface" title="Active" />
                    )}
                    {isComingSoon && (
                      <div className="absolute inset-0 bg-black/40 flex items-center justify-center">
                        <span className="px-2.5 py-1 rounded-full bg-black/75 border border-white/20 font-mono text-[10px] font-bold text-white flex items-center gap-1">
                          <Lock size={11} /> {t('plans.soonBadge')}
                        </span>
                      </div>
                    )}
                  </div>

                  {/* Dominant Dopamine Reward + Bold Price */}
                  <div className="space-y-2 w-full">
                    <h3 className="font-display text-sm font-extrabold text-ink leading-tight truncate">
                      {getPlanName(plan)}
                    </h3>

                    {!isComingSoon ? (
                      <>
                        {/* Dominant Total Reward Hero Pill */}
                        <div className="rounded-xl bg-gradient-to-r from-emerald-500/15 via-emerald-500/10 to-teal-500/15 border border-success/35 px-2.5 py-2 text-center">
                          <span className="font-display text-base sm:text-lg font-black text-success leading-none block tabular-nums">
                            {Number(plan.total_dogs || 0).toLocaleString()} DOGS
                          </span>
                          <span className="font-mono text-[9.5px] font-semibold text-ink-soft block mt-0.5 tabular-nums">
                            +{Number(plan.daily_dogs || 0).toLocaleString()}/d × {plan.validity_days}{t('plans.daysShort')}
                          </span>
                        </div>

                        {/* Dominant Price + CTA Row */}
                        <div
                          className={`w-full py-2 px-2.5 rounded-xl font-mono text-xs font-extrabold text-center shadow-sm ${
                            oneTimeUsed
                              ? 'bg-surface-soft border border-border text-ink-faint'
                              : plan.plan_key === 'top_dog_5000' || plan.plan_key === 'titan_5g'
                              ? 'bg-gradient-to-r from-purple-600 to-indigo-600 text-white'
                              : plan.plan_key === 'legend_8g'
                              ? 'bg-gradient-to-r from-rose-600 to-pink-600 text-white'
                              : plan.plan_key === 'whale_10g'
                              ? 'bg-gradient-to-r from-amber-500 to-orange-500 text-black'
                              : isFree
                              ? 'bg-success text-white'
                              : 'bg-brand text-white'
                          }`}
                        >
                          {oneTimeUsed ? 'One-Time Used ✓' : isFree ? t('plans.free10Refs') : `${plan.price_gram} GRAM${plan.one_time_only ? ' · 1x' : ''} →`}
                        </div>
                      </>
                    ) : (
                      <>
                        <div className="rounded-xl bg-surface-soft border border-border px-2.5 py-2 text-center">
                          <span className="font-display text-sm font-bold text-ink-faint block">
                            ??? DOGS
                          </span>
                          <span className="font-mono text-[9.5px] text-ink-faint block mt-0.5">
                            {t('plans.newVipTier')}
                          </span>
                        </div>
                        <div className="w-full py-2 px-2.5 rounded-xl bg-surface-soft border border-border font-mono text-[11px] font-bold text-ink-faint text-center">
                          {t('plans.comingSoon')}
                        </div>
                      </>
                    )}
                  </div>
                </motion.button>
              );
            })}
          </div>
        </div>

        {/* PAST / COMPLETED / EXPIRED PLANS */}
        {pastPlans.length > 0 && (
          <Card padding="p-5" className="space-y-3">
            <h3 className="text-sm font-bold text-ink">{t('plans.planHistory')}</h3>
            <div className="space-y-2">
              {pastPlans.map((p) => (
                <div
                  key={p.id}
                  className="px-3.5 py-2.5 rounded-xl bg-surface-soft border border-border flex items-center justify-between gap-2 text-xs"
                >
                  <div className="flex items-center gap-2.5">
                    <img
                      src={p.image || '/plans/hound-boost.jpg'}
                      alt={getPlanName(p)}
                      className="w-8 h-8 rounded-lg object-cover border border-border shrink-0"
                    />
                    <div>
                      <span className="font-semibold text-ink block">{getPlanName(p)}</span>
                      <span className="font-mono text-[10px] text-ink-faint tabular-nums">
                        {t('plans.claimedSummary', { made: p.claims_made, max: p.max_claims, dogs: p.total_claimed_dogs.toLocaleString() })}
                      </span>
                    </div>
                  </div>
                  <span
                    className={`font-mono text-[10px] font-bold uppercase px-2 py-0.5 rounded-full ${
                      p.is_completed
                        ? 'bg-success-soft text-success'
                        : 'bg-surface border border-border text-ink-faint'
                    }`}
                  >
                    {p.is_completed ? t('plans.completed') : t('plans.expired')}
                  </span>
                </div>
              ))}
            </div>
          </Card>
        )}
      </div>

      {/* PLAN DETAIL MODAL ("KNOW MORE") */}
      {createPortal(
        <AnimatePresence>
          {selectedPlan && (
            <div
              className="fixed inset-0 z-[65] flex items-end sm:items-center justify-center bg-black/65 backdrop-blur-sm p-0 sm:p-4"
              onClick={() => setSelectedPlan(null)}
            >
              <motion.div
                initial={{ opacity: 0, y: 24, scale: 0.97 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 24, scale: 0.97 }}
                onClick={(e) => e.stopPropagation()}
                className="w-full sm:max-w-md bg-surface border border-border rounded-t-3xl sm:rounded-3xl p-6 shadow-2xl space-y-4 max-h-[90vh] overflow-y-auto"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3.5">
                    <img
                      src={selectedPlan.image || '/plans/hound-boost.jpg'}
                      alt={selectedPlan.name}
                      className="w-16 h-16 rounded-2xl object-cover border border-border shadow-md shrink-0"
                    />
                    <div>
                      <span
                        className={`inline-block px-2 py-0.5 rounded-full border font-mono text-[9px] font-bold uppercase tracking-wider mb-1 ${
                          getTierAccent(selectedPlan.plan_key).pill
                        }`}
                      >
                        {getPlanTag(selectedPlan)}
                      </span>
                      <h2 className="font-display text-xl font-bold text-ink leading-tight">
                        {getPlanName(selectedPlan)}
                      </h2>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSelectedPlan(null)}
                    className="p-2 rounded-xl text-ink-faint hover:text-ink hover:bg-surface-soft"
                  >
                    <X size={18} />
                  </button>
                </div>

                <p className="text-xs text-ink-soft leading-relaxed">
                  {getPlanDesc(selectedPlan)}
                </p>

                {!selectedPlan.coming_soon && selectedPlan.payment_type !== 'coming_soon' ? (
                  <div className="grid grid-cols-2 gap-2.5 text-center">
                    <div className="p-3 rounded-2xl bg-surface-soft border border-border">
                      <span className="text-[10px] font-mono text-ink-faint uppercase block">
                        {t('plans.investment')}
                      </span>
                      <span className="font-display text-sm font-bold text-warning">
                        {selectedPlan.payment_type === 'free'
                          ? t('plans.validRefsCount', { count: selectedPlan.required_valid_referrals || 10 })
                          : `${selectedPlan.price_gram} GRAM`}
                      </span>
                    </div>
                    <div className="p-3 rounded-2xl bg-surface-soft border border-border">
                      <span className="text-[10px] font-mono text-ink-faint uppercase block">
                        {t('plans.dailyDogs')}
                      </span>
                      <span className="font-display text-sm font-bold text-success">
                        +{Number(selectedPlan.daily_dogs || 0).toLocaleString()} DOGS
                      </span>
                    </div>
                    <div className="p-3 rounded-2xl bg-surface-soft border border-border">
                      <span className="text-[10px] font-mono text-ink-faint uppercase block">
                        {t('plans.validity')}
                      </span>
                      <span className="font-display text-sm font-bold text-ink">
                        {selectedPlan.validity_days} {t('plans.days')}
                      </span>
                    </div>
                    <div className="p-3 rounded-2xl bg-surface-soft border border-border">
                      <span className="text-[10px] font-mono text-ink-faint uppercase block">
                        {t('plans.totalReturn')}
                      </span>
                      <span className="font-display text-sm font-bold text-ink">
                        {Number(selectedPlan.total_dogs || 0).toLocaleString()} DOGS
                      </span>
                    </div>
                  </div>
                ) : (
                  <div className="p-4 rounded-2xl bg-surface-soft border border-border text-center space-y-1">
                    <Lock size={20} className="mx-auto text-ink-faint" />
                    <p className="text-xs font-semibold text-ink">{t('plans.launchingSoon')}</p>
                    <p className="text-[11px] text-ink-faint">
                      {t('plans.launchingSoonDesc')}
                    </p>
                  </div>
                )}

                {/* Action Section */}
                {selectedPlan.payment_type === 'free' && (
                  <div className="space-y-3 pt-1">
                    <div className="p-3 rounded-2xl bg-surface-soft border border-border space-y-2">
                      <div className="flex items-center justify-between text-xs">
                        <span className="text-ink-soft flex items-center gap-1.5 font-medium">
                          <Users size={13} className="text-success" /> {t('plans.newValidRefs')}
                        </span>
                        <span className="font-mono font-bold text-ink tabular-nums">
                          {Math.min(activeValidRefs, 10)} / 10
                        </span>
                      </div>
                      <div className="h-2 rounded-full bg-surface overflow-hidden border border-border">
                        <div
                          className="h-full bg-gradient-to-r from-emerald-500 to-teal-400 transition-all duration-500"
                          style={{ width: `${Math.min(100, (activeValidRefs / 10) * 100)}%` }}
                        />
                      </div>
                    </div>

                    <div className="flex gap-2">
                      <Button
                        variant="secondary"
                        className="flex-1 py-3"
                        onClick={() => {
                          setSelectedPlan(null);
                          navigate?.('referral');
                        }}
                      >
                        <Users size={14} /> {t('plans.inviteFriends')}
                      </Button>
                      <Button
                        variant={freePlanUsed ? 'secondary' : 'emerald'}
                        className="flex-1 py-3"
                        onClick={handleActivateFree}
                        disabled={freePlanUsed || activatingFree || activeValidRefs < 10}
                      >
                        {activatingFree ? (
                          <>
                            <Loader2 size={14} className="animate-spin" /> {t('plans.activating')}
                          </>
                        ) : freePlanUsed ? (
                          <>
                            <CheckCircle2 size={14} /> {t('plans.alreadyClaimed')}
                          </>
                        ) : activeValidRefs < 10 ? (
                          <>
                            <Lock size={14} /> {t('plans.needMore', { count: 10 - activeValidRefs })}
                          </>
                        ) : (
                          t('plans.activateFreePack')
                        )}
                      </Button>
                    </div>
                  </div>
                )}

                {selectedPlan.payment_type === 'wallet_gram' && (
                  <div className="space-y-3 pt-1">
                    <div className="p-3 rounded-2xl bg-gradient-to-r from-emerald-500/15 via-warning/10 to-purple-500/15 border border-success/30 text-center">
                      <span className="font-mono text-[10px] font-bold uppercase tracking-wider text-success block">
                        {t('plans.guaranteedCycleReward')}
                      </span>
                      <span className="font-display text-lg font-extrabold text-ink">
                        +{Number(selectedPlan.total_dogs || 0).toLocaleString()} DOGS 🦴
                      </span>
                    </div>

                    <div className="p-3 rounded-2xl bg-surface-soft border border-border space-y-1.5 text-[11px] text-ink-soft">
                      <div className="flex items-center gap-2">
                        <CheckCircle2 size={13} className="text-success shrink-0" />
                        <span>{t('plans.checkInstant')}</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <CheckCircle2 size={13} className="text-success shrink-0" />
                        <span>{t('plans.checkDirect')}</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <CheckCircle2 size={13} className="text-success shrink-0" />
                        <span>{t('plans.checkRenewable', { days: selectedPlan.validity_days })}</span>
                      </div>
                    </div>

                    <div className="p-3 rounded-2xl bg-warning-soft/50 border border-warning/25 flex items-start gap-2 text-[11px] text-ink-soft">
                      <AlertCircle size={14} className="text-warning shrink-0 mt-0.5" />
                      <span>
                        {t('plans.walletOnlyNotice', { price: selectedPlan.price_gram })}
                      </span>
                    </div>

                    <Button
                      variant={isPlanActive(selectedPlan.plan_key) || isOneTimeUsed(selectedPlan) ? 'secondary' : 'primary'}
                      className="w-full py-3.5"
                      onClick={() => handleOpenPaidCheckout(selectedPlan)}
                      disabled={isPlanActive(selectedPlan.plan_key) || isOneTimeUsed(selectedPlan) || creatingInvoice}
                    >
                      {creatingInvoice ? (
                        <>
                          <Loader2 size={15} className="animate-spin" /> {t('plans.preparingCheckout')}
                        </>
                      ) : isPlanActive(selectedPlan.plan_key) ? (
                        <>
                          <CheckCircle2 size={15} /> {t('plans.packCurrentlyActive')}
                        </>
                      ) : isOneTimeUsed(selectedPlan) ? (
                        <>
                          <Lock size={15} /> One-Time Plan Already Purchased
                        </>
                      ) : (
                        <>
                          <Wallet size={15} /> {t('plans.unlockDogsBtn', { dogs: Number(selectedPlan.total_dogs || 0).toLocaleString(), price: selectedPlan.price_gram })}
                        </>
                      )}
                    </Button>
                  </div>
                )}

                {Boolean(selectedPlan.coming_soon || selectedPlan.payment_type === 'coming_soon') && (
                  <Button variant="secondary" className="w-full py-3" disabled>
                    <Lock size={14} /> {t('plans.comingSoon')}
                  </Button>
                )}
              </motion.div>
            </div>
          )}
        </AnimatePresence>,
        document.body
      )}

      {/* EXTERNAL TON WALLET CHECKOUT MODAL */}
      {createPortal(
        <AnimatePresence>
          {paymentModalOpen && invoice && (
            <div
              className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center bg-black/65 backdrop-blur-sm p-0 sm:p-4"
              onClick={() => setPaymentModalOpen(false)}
            >
              <motion.div
                initial={{ opacity: 0, y: 24, scale: 0.97 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 24, scale: 0.97 }}
                onClick={(e) => e.stopPropagation()}
                className="w-full sm:max-w-md bg-surface border border-border rounded-t-3xl sm:rounded-3xl p-6 shadow-2xl space-y-4 max-h-[90vh] overflow-y-auto"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <img
                      src={
                        checkoutPlan?.image ||
                        catalog.find((c) => c.plan_key === invoice.plan_key)?.image ||
                        '/plans/hound-boost.jpg'
                      }
                      alt={checkoutPlan?.name || 'DOGS Pack'}
                      className="w-12 h-12 rounded-2xl object-cover border border-border shrink-0"
                    />
                    <div>
                      <span className="font-mono text-[10px] font-bold uppercase tracking-wider text-warning">
                        {t('plans.externalWalletOnly')}
                      </span>
                      <h2 className="font-display text-lg font-bold text-ink">
                        {(checkoutPlan ? getPlanName(checkoutPlan) : null) ||
                          (catalog.find((c) => c.plan_key === invoice.plan_key)
                            ? getPlanName(catalog.find((c) => c.plan_key === invoice.plan_key))
                            : 'DOGS Pack')}{' '}
                        · {invoice.price_gram} GRAM
                      </h2>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setPaymentModalOpen(false)}
                    className="p-2 rounded-xl text-ink-faint hover:text-ink hover:bg-surface-soft"
                  >
                    <X size={18} />
                  </button>
                </div>

                <div className="p-3.5 rounded-2xl bg-warning-soft/50 border border-warning/25 flex items-start gap-2 text-xs text-ink-soft">
                  <AlertCircle size={15} className="text-warning shrink-0 mt-0.5" />
                  <span>
                    {t('plans.checkoutInstructions', { price: invoice.price_gram })}
                  </span>
                </div>

                <div className="space-y-2.5">
                  <Button variant="primary" className="w-full py-3" onClick={handlePayWithWallet}>
                    <Wallet size={15} /> {t('plans.payViaWallet', { price: invoice.price_gram })}{' '}
                    <ExternalLink size={13} />
                  </Button>

                  {connectedAddress && (
                    <Button
                      variant="secondary"
                      className="w-full py-2.5 text-xs"
                      onClick={handlePayWithTonConnect}
                      disabled={verifyingPay}
                    >
                      {t('plans.quickSendTonConnect')}
                    </Button>
                  )}
                </div>

                <div className="space-y-2 pt-2 border-t border-border">
                  <div>
                    <label className="text-[11px] font-medium text-ink-faint block mb-1">
                      {t('plans.destinationWallet')}
                    </label>
                    <div className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-surface-soft border border-border text-xs font-mono text-ink">
                      <span className="truncate">{invoice.admin_wallet || adminWallet}</span>
                      <button
                        type="button"
                        onClick={() => copyText(invoice.admin_wallet || adminWallet, 'wallet')}
                        className="p-1.5 rounded-lg bg-brand-soft text-brand-ink shrink-0"
                      >
                        {copiedWallet ? <Check size={13} /> : <Copy size={13} />}
                      </button>
                    </div>
                  </div>

                  <div>
                    <label className="text-[11px] font-semibold text-warning block mb-1">
                      {t('plans.requiredMemo')}
                    </label>
                    <div className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-warning-soft border border-warning/30 text-xs font-mono text-warning font-bold">
                      <span>{invoice.memo}</span>
                      <button
                        type="button"
                        onClick={() => copyText(invoice.memo, 'memo')}
                        className="p-1.5 rounded-lg bg-surface text-warning shrink-0"
                      >
                        {copiedMemo ? <Check size={13} /> : <Copy size={13} />}
                      </button>
                    </div>
                  </div>

                  <div>
                    <label className="text-[11px] font-medium text-ink-faint block mb-1">
                      {t('plans.txHashLabel')}
                    </label>
                    <input
                      type="text"
                      value={txHashInput}
                      onChange={(e) => setTxHashInput(e.target.value)}
                      placeholder={t('plans.txHashPlaceholder')}
                      className="w-full px-3 py-2 rounded-xl bg-surface-soft border border-border text-xs font-mono text-ink placeholder:text-ink-faint focus:outline-none focus:border-brand"
                    />
                  </div>
                </div>

                <Button
                  variant="emerald"
                  className="w-full py-3.5"
                  onClick={() => handleVerifyPayment(false)}
                  disabled={verifyingPay}
                >
                  {verifyingPay ? (
                    <>
                      <Loader2 size={15} className="animate-spin" /> {t('plans.checkingBlockchain')}
                    </>
                  ) : (
                    <>
                      <ShieldCheck size={15} /> {t('plans.verifyAndActivate')}
                    </>
                  )}
                </Button>
                {awaitingPayPoll && !verifyingPay && (
                  <p className="text-[11px] font-mono text-success text-center flex items-center justify-center gap-1.5">
                    <Loader2 size={11} className="animate-spin" /> {t('plans.autoChecking')}
                  </p>
                )}
              </motion.div>
            </div>
          )}
        </AnimatePresence>,
        document.body
      )}
    </>
  );
}
