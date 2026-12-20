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
  Crown,
  Gift,
  AlertCircle,
} from 'lucide-react';
import { useTonConnectUI, useTonAddress } from '@tonconnect/ui-react';
import { createPortal } from 'react-dom';
import Card from '../components/Card';
import Button from '../components/Button';
import { useToast } from '../App';
import {
  getDogsPlansOverview,
  activateFreeDogsPlan,
  createDogsPlanInvoice,
  verifyDogsPlanPayment,
  claimDogsPlanReward,
} from '../api';
import triggerConfetti from '../confetti';

const DEFAULT_ADMIN_WALLET = 'UQDAqNQO65I06uJT4oxnfQPAQoE3qnMYYSeXtat_fF-JioNR';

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

function DogsPlanBadgeIcon({ variant = 'free' }) {
  const isPro = variant === 'pro';
  return (
    <div
      className={`relative w-12 h-12 rounded-2xl flex items-center justify-center shrink-0 border shadow-sm ${
        isPro
          ? 'bg-gradient-to-br from-amber-500/20 via-orange-500/15 to-yellow-500/20 border-warning/40 text-warning'
          : 'bg-gradient-to-br from-emerald-500/20 to-teal-500/15 border-success/40 text-success'
      }`}
    >
      <span className="text-xl leading-none select-none" aria-hidden="true">
        🦴
      </span>
      <span
        className={`absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full flex items-center justify-center border border-surface shadow-sm ${
          isPro ? 'bg-warning text-black' : 'bg-success text-white'
        }`}
      >
        {isPro ? <Crown size={11} strokeWidth={2.5} /> : <Gift size={11} strokeWidth={2.5} />}
      </span>
    </div>
  );
}

export default function DogsPlans({ user, refreshUser, navigate }) {
  const { showToast } = useToast();
  const [tonConnectUI] = useTonConnectUI();
  const connectedAddress = useTonAddress();
  const telegramId = user?.telegram_id || window.Telegram?.WebApp?.initDataUnsafe?.user?.id;

  const [overview, setOverview] = useState(null);
  const [loading, setLoading] = useState(true);
  const [activatingFree, setActivatingFree] = useState(false);
  const [creatingInvoice, setCreatingInvoice] = useState(false);
  const [claimingPlanId, setClaimingPlanId] = useState(null);

  // Payment modal state for Paid Pro 1500 Plan (0.2 GRAM external wallet only)
  const [paymentModalOpen, setPaymentModalOpen] = useState(false);
  const [invoice, setInvoice] = useState(null);
  const [verifyingPay, setVerifyingPay] = useState(false);
  const [txHashInput, setTxHashInput] = useState('');
  const [copiedWallet, setCopiedWallet] = useState(false);
  const [copiedMemo, setCopiedMemo] = useState(false);

  // Tick every second so active timers count down live (server-synced)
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

  // If user returns to DOGS Plans with a pending invoice (e.g., already paid via external wallet), auto-verify once silently
  useEffect(() => {
    const pendInv = overview?.pending_invoice;
    if (!telegramId || !pendInv || overview?.has_active_paid_plan) return;
    if (autoCheckedInvRef.current === pendInv.id) return;
    autoCheckedInvRef.current = pendInv.id;

    verifyDogsPlanPayment(telegramId, pendInv.id, '', connectedAddress || '')
      .then(({ data }) => {
        if (data?.success && data?.status === 'active') {
          triggerConfetti({ particleCount: 110, spread: 80, origin: { y: 0.6 } });
          showToast(data.message || 'Pro 1500 Plan activated!', 'success');
          loadOverview(true);
          refreshUser?.();
        }
      })
      .catch(() => {});
  }, [telegramId, overview?.pending_invoice, overview?.has_active_paid_plan, connectedAddress, loadOverview, refreshUser, showToast]);

  const activeValidRefs = Number(overview?.active_valid_referrals ?? 0);
  const dogsBalance = Number(overview?.dogs_balance ?? user?.dogs_balance ?? 0);
  const freePlanUsed = Boolean(overview?.free_plan_used);
  const hasActivePaidPlan = Boolean(overview?.has_active_paid_plan);
  const adminWallet = overview?.admin_wallet || DEFAULT_ADMIN_WALLET;

  const plansList = overview?.plans || [];
  const activePlans = plansList.filter((p) => {
    const expMs = new Date(p.expires_at).getTime();
    return p.status === 'active' && p.claims_made < p.max_claims && effectiveNowMs < expMs;
  });
  const pastPlans = plansList.filter((p) => !activePlans.some((a) => a.id === p.id));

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
        showToast(error || data?.error || 'Could not activate Free Plan.', 'error');
        return;
      }
      triggerConfetti({ particleCount: 90, spread: 70, origin: { y: 0.6 } });
      showToast(data.message || 'Starter 500 Plan activated!', 'success');
      await loadOverview(true);
      refreshUser?.();
    } catch {
      showToast('Connection error activating Free Plan.', 'error');
    } finally {
      setActivatingFree(false);
      actionLockRef.current = false;
    }
  };

  const handleOpenPaidCheckout = async () => {
    if (!telegramId || actionLockRef.current || creatingInvoice) return;
    if (hasActivePaidPlan) {
      showToast('You already have an active Pro 1500 Plan.', 'info');
      return;
    }
    actionLockRef.current = true;
    setCreatingInvoice(true);
    try {
      const { data, error } = await createDogsPlanInvoice(telegramId);
      if (error || !data?.success) {
        showToast(error || data?.error || 'Could not create payment invoice.', 'error');
        return;
      }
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
    const price = parseFloat(invoice.price_gram || 0.2);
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
    const price = parseFloat(invoice.price_gram || 0.2);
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

  const handleVerifyPayment = useCallback(async (silent = false) => {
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
        showToast(data.message || 'Pro 1500 Plan activated!', 'success');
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
  }, [telegramId, invoice, txHashInput, connectedAddress, loadOverview, refreshUser, showToast]);

  // Background auto-poll inside modal after user opens wallet to pay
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
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="h-64 bg-surface border border-border rounded-3xl skeleton-pulse" />
          <div className="h-64 bg-surface border border-border rounded-3xl skeleton-pulse" />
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
              Daily Yield Vaults
            </span>
            <h1 className="font-display text-2xl font-bold text-ink tracking-tight mt-0.5">
              DOGS Plans
            </h1>
            <p className="text-xs text-ink-soft mt-0.5">
              Activate a plan to earn daily DOGS straight into your DOGS balance, then withdraw anytime via Wallet.
            </p>
          </div>

          <div className="flex items-center gap-2 self-start sm:self-auto">
            <div className="bg-surface border border-border rounded-xl px-3.5 py-2 flex items-center gap-2">
              <span className="text-sm leading-none">🦴</span>
              <span className="font-mono text-xs font-bold text-ink tabular-nums">
                {dogsBalance.toLocaleString()} DOGS
              </span>
            </div>
            <Button variant="secondary" size="sm" onClick={() => navigate && navigate('wallet')}>
              Withdraw <ArrowUpRight size={13} />
            </Button>
          </div>
        </div>

        {/* Rule Strip */}
        <div className="bg-surface border border-border rounded-2xl p-3.5 flex flex-wrap items-center justify-between gap-2 text-xs text-ink-soft">
          <span className="inline-flex items-center gap-2">
            <ShieldCheck size={15} className="text-success shrink-0" />
            <span>
              Plan claims credit your <strong className="text-ink">DOGS Balance</strong> (use Wallet Auto-Payout from 100 DOGS).
            </span>
          </span>
          <span className="font-mono text-[10.5px] font-semibold text-warning bg-warning-soft px-2.5 py-1 rounded-full">
            24h Claim Cycle
          </span>
        </div>

        {/* ACTIVE PLANS SECTION */}
        {activePlans.length > 0 && (
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-sm font-bold text-ink uppercase tracking-wider">
                Active Vaults ({activePlans.length})
              </h2>
              <button
                type="button"
                onClick={() => loadOverview(true)}
                className="text-xs text-ink-soft hover:text-ink inline-flex items-center gap-1"
              >
                <RefreshCw size={12} /> Sync
              </button>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {activePlans.map((plan) => {
                const isPro = plan.plan_key === 'pro_1500';
                const expMs = new Date(plan.expires_at).getTime();
                const expirySec = Math.max(0, Math.floor((expMs - effectiveNowMs) / 1000));
                const nextClaimSec = plan.last_claimed_at
                  ? Math.max(0, Math.ceil((new Date(plan.last_claimed_at).getTime() + 86400000 - effectiveNowMs) / 1000))
                  : 0;
                const canClaimNow = !plan.last_claimed_at || nextClaimSec <= 0;

                return (
                  <div
                    key={plan.id}
                    className={`rounded-3xl p-5 space-y-4 border ${
                      isPro ? 'spotlight-card' : 'hero-mesh-card'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-center gap-3">
                        <DogsPlanBadgeIcon variant={isPro ? 'pro' : 'free'} />
                        <div>
                          <div className="flex items-center gap-2 flex-wrap">
                            <h3 className="font-display text-base font-bold text-ink">{plan.plan_name}</h3>
                            <span
                              className={`font-mono text-[10px] font-bold px-2 py-0.5 rounded-full ${
                                isPro
                                  ? 'bg-warning-soft text-warning border border-warning/25'
                                  : 'bg-success-soft text-success border border-success/25'
                              }`}
                            >
                              Active
                            </span>
                          </div>
                          <p className="text-xs font-mono text-ink-soft mt-0.5 tabular-nums">
                            +{plan.daily_dogs.toLocaleString()} DOGS / day · {formatExpiry(expirySec)}
                          </p>
                        </div>
                      </div>

                      <div className="text-right shrink-0">
                        <span className="text-[10px] font-mono uppercase text-ink-faint block">Claims</span>
                        <span className="font-mono text-sm font-bold text-ink tabular-nums">
                          {plan.claims_made}/{plan.max_claims}
                        </span>
                      </div>
                    </div>

                    {/* Day Stepper */}
                    <div
                      className="grid gap-1.5"
                      style={{ gridTemplateColumns: `repeat(${plan.max_claims}, minmax(0, 1fr))` }}
                    >
                      {Array.from({ length: plan.max_claims }).map((_, i) => {
                        const done = i < plan.claims_made;
                        const isNext = i === plan.claims_made;
                        return (
                          <div
                            key={i}
                            className={`py-2 px-1 rounded-xl border text-center font-mono text-[10px] font-bold tabular-nums ${
                              done
                                ? 'bg-success-soft border-success/30 text-success'
                                : isNext && canClaimNow
                                ? 'bg-brand-soft border-brand text-brand-ink'
                                : 'bg-surface-soft border-border text-ink-faint'
                            }`}
                          >
                            {done ? '✓' : `D${i + 1}`}
                          </div>
                        );
                      })}
                    </div>

                    <div className="flex items-center justify-between text-[11px] font-mono text-ink-soft bg-surface-soft/80 border border-border rounded-xl px-3.5 py-2 tabular-nums">
                      <span>Collected: {plan.total_claimed_dogs.toLocaleString()} DOGS</span>
                      <span>
                        Max: {(plan.daily_dogs * plan.max_claims).toLocaleString()} DOGS
                      </span>
                    </div>

                    <button
                      type="button"
                      onClick={() => handleClaimPlan(plan.id)}
                      disabled={!canClaimNow || claimingPlanId === plan.id}
                      className={`w-full py-3.5 rounded-2xl font-semibold text-sm flex items-center justify-center gap-2 transition-all ${
                        canClaimNow && claimingPlanId !== plan.id
                          ? 'bg-success text-white hover:opacity-95 active:scale-[0.99] shadow-sm'
                          : 'bg-surface-soft border border-border text-ink-soft cursor-not-allowed'
                      }`}
                    >
                      {claimingPlanId === plan.id ? (
                        <>
                          <Loader2 size={16} className="animate-spin" />
                          Crediting {plan.daily_dogs.toLocaleString()} DOGS...
                        </>
                      ) : canClaimNow ? (
                        <>
                          <Sparkles size={16} />
                          Claim +{plan.daily_dogs.toLocaleString()} DOGS to Balance
                        </>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 font-mono tabular-nums">
                          <Clock size={15} />
                          Next Claim in {formatHms(nextClaimSec)}
                        </span>
                      )}
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* TWO PLANS SHOWCASE */}
        <div className="space-y-3">
          <h2 className="font-display text-sm font-bold text-ink uppercase tracking-wider">
            Available DOGS Plans
          </h2>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* PLAN 1: FREE STARTER 500 PLAN */}
            <div className="bg-surface border border-success/35 rounded-3xl p-5 sm:p-6 flex flex-col justify-between gap-5 shadow-soft relative overflow-hidden">
              <div className="space-y-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3.5">
                    <DogsPlanBadgeIcon variant="free" />
                    <div>
                      <span className="inline-flex items-center gap-1 font-mono text-[10px] font-bold uppercase tracking-wider px-2.5 py-0.5 rounded-full bg-success-soft text-success border border-success/25 mb-1">
                        FREE · 10 New Valid Referrals
                      </span>
                      <h3 className="font-display text-lg font-bold text-ink leading-tight">
                        Starter 500 Plan
                      </h3>
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-2.5">
                  <div className="bg-surface-soft border border-border rounded-2xl p-3">
                    <span className="text-[10px] font-mono uppercase text-ink-faint block">Daily</span>
                    <span className="font-mono text-sm sm:text-base font-bold text-success tabular-nums mt-0.5 block">
                      500 🦴
                    </span>
                  </div>
                  <div className="bg-surface-soft border border-border rounded-2xl p-3">
                    <span className="text-[10px] font-mono uppercase text-ink-faint block">Validity</span>
                    <span className="font-mono text-sm sm:text-base font-bold text-ink tabular-nums mt-0.5 block">
                      3 Days
                    </span>
                  </div>
                  <div className="bg-surface-soft border border-border rounded-2xl p-3">
                    <span className="text-[10px] font-mono uppercase text-ink-faint block">Total</span>
                    <span className="font-mono text-sm sm:text-base font-bold text-ink tabular-nums mt-0.5 block">
                      1,500 🦴
                    </span>
                  </div>
                </div>

                {/* Referral Eligibility Bar */}
                <div className="p-3.5 rounded-2xl bg-surface-soft border border-border space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-ink-soft font-medium flex items-center gap-1.5">
                      <Users size={13} className="text-success" />
                      New Valid Referrals
                    </span>
                    <span className="font-mono font-bold text-ink tabular-nums">
                      {Math.min(activeValidRefs, 10)} / 10
                    </span>
                  </div>
                  <div className="h-2 rounded-full bg-surface border border-border overflow-hidden">
                    <div
                      className="h-full bg-success rounded-full transition-all duration-500"
                      style={{ width: `${Math.min(100, (activeValidRefs / 10) * 100)}%` }}
                    />
                  </div>
                  <p className="text-[10.5px] text-ink-faint leading-snug">
                    Counts only new friends invited after DOGS Plans launch who complete 3 tasks (old referrals excluded).
                  </p>
                </div>
              </div>

              {freePlanUsed ? (
                <button
                  type="button"
                  disabled
                  className="w-full py-3.5 rounded-2xl bg-surface-soft border border-border text-ink-faint font-semibold text-xs flex items-center justify-center gap-2 cursor-not-allowed"
                >
                  <CheckCircle2 size={15} className="text-success" />
                  Free Plan Activated on Account
                </button>
              ) : activeValidRefs >= 10 ? (
                <Button
                  variant="emerald"
                  onClick={handleActivateFree}
                  disabled={activatingFree}
                  className="w-full py-3.5 rounded-2xl"
                >
                  {activatingFree ? (
                    <>
                      <Loader2 size={15} className="animate-spin" /> Activating...
                    </>
                  ) : (
                    <>
                      <Sparkles size={15} /> Activate Free 500 Plan
                    </>
                  )}
                </Button>
              ) : (
                <Button
                  variant="secondary"
                  onClick={() => navigate && navigate('referral')}
                  className="w-full py-3.5 rounded-2xl"
                >
                  <Users size={15} /> Invite {10 - activeValidRefs} More New Friends
                </Button>
              )}
            </div>

            {/* PLAN 2: PAID PRO 1500 PLAN (0.2 GRAM WALLET ONLY) */}
            <div className="spotlight-card rounded-3xl p-5 sm:p-6 flex flex-col justify-between gap-5 relative overflow-hidden">
              <div className="space-y-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3.5">
                    <DogsPlanBadgeIcon variant="pro" />
                    <div>
                      <span className="inline-flex items-center gap-1 font-mono text-[10px] font-bold uppercase tracking-wider px-2.5 py-0.5 rounded-full bg-warning-soft text-warning border border-warning/30 mb-1">
                        PRO · 0.2 GRAM (TON Wallet)
                      </span>
                      <h3 className="font-display text-lg font-bold text-ink leading-tight">
                        Pro 1500 Plan
                      </h3>
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-2.5">
                  <div className="bg-surface-soft border border-border rounded-2xl p-3">
                    <span className="text-[10px] font-mono uppercase text-ink-faint block">Daily</span>
                    <span className="font-mono text-sm sm:text-base font-bold text-warning tabular-nums mt-0.5 block">
                      1,500 🦴
                    </span>
                  </div>
                  <div className="bg-surface-soft border border-border rounded-2xl p-3">
                    <span className="text-[10px] font-mono uppercase text-ink-faint block">Validity</span>
                    <span className="font-mono text-sm sm:text-base font-bold text-ink tabular-nums mt-0.5 block">
                      5 Days
                    </span>
                  </div>
                  <div className="bg-surface-soft border border-border rounded-2xl p-3">
                    <span className="text-[10px] font-mono uppercase text-ink-faint block">Total</span>
                    <span className="font-mono text-sm sm:text-base font-bold text-ink tabular-nums mt-0.5 block">
                      7,500 🦴
                    </span>
                  </div>
                </div>

                <div className="p-3.5 rounded-2xl bg-warning-soft/50 border border-warning/25 flex items-start gap-2.5">
                  <Wallet size={15} className="text-warning shrink-0 mt-0.5" />
                  <p className="text-[11px] text-ink-soft leading-relaxed">
                    <strong className="text-ink">External Wallet Payment Only (0.2 GRAM):</strong> Paid via your TON wallet on-chain. In-game GRAM balance cannot be used.
                  </p>
                </div>
              </div>

              <Button
                variant="primary"
                onClick={handleOpenPaidCheckout}
                disabled={creatingInvoice || hasActivePaidPlan}
                className="w-full py-3.5 rounded-2xl"
              >
                {creatingInvoice ? (
                  <>
                    <Loader2 size={15} className="animate-spin" /> Preparing Invoice...
                  </>
                ) : hasActivePaidPlan ? (
                  <>
                    <CheckCircle2 size={15} /> Pro 1500 Plan Active
                  </>
                ) : (
                  <>
                    <Wallet size={15} /> Activate with 0.2 GRAM (Wallet)
                  </>
                )}
              </Button>
            </div>
          </div>
        </div>

        {/* PAST / COMPLETED / EXPIRED PLANS */}
        {pastPlans.length > 0 && (
          <Card padding="p-5" className="space-y-3">
            <h3 className="text-sm font-bold text-ink">Plan History</h3>
            <div className="space-y-2">
              {pastPlans.map((p) => (
                <div
                  key={p.id}
                  className="px-3.5 py-2.5 rounded-xl bg-surface-soft border border-border flex items-center justify-between gap-2 text-xs"
                >
                  <div>
                    <span className="font-semibold text-ink block">{p.plan_name}</span>
                    <span className="font-mono text-[10px] text-ink-faint tabular-nums">
                      Claimed {p.claims_made}/{p.max_claims} · +{p.total_claimed_dogs.toLocaleString()} DOGS
                    </span>
                  </div>
                  <span
                    className={`font-mono text-[10px] font-bold uppercase px-2 py-0.5 rounded-full ${
                      p.is_completed
                        ? 'bg-success-soft text-success'
                        : 'bg-surface border border-border text-ink-faint'
                    }`}
                  >
                    {p.is_completed ? 'Completed' : 'Expired'}
                  </span>
                </div>
              ))}
            </div>
          </Card>
        )}
      </div>

      {/* EXTERNAL TON WALLET CHECKOUT MODAL FOR PRO 1500 PLAN */}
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
                    <DogsPlanBadgeIcon variant="pro" />
                    <div>
                      <span className="font-mono text-[10px] font-bold uppercase tracking-wider text-warning">
                        External Wallet Only
                      </span>
                      <h2 className="font-display text-lg font-bold text-ink">
                        Pro 1500 Plan · 0.2 GRAM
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
                    Send <strong className="text-ink">0.2 GRAM / TON</strong> from your external TON wallet with the exact Memo below. In-game balance is not accepted.
                  </span>
                </div>

                <div className="space-y-2.5">
                  <Button variant="primary" className="w-full py-3" onClick={handlePayWithWallet}>
                    <Wallet size={15} /> Pay 0.2 GRAM via Wallet (Auto-Memo) <ExternalLink size={13} />
                  </Button>

                  {connectedAddress && (
                    <Button
                      variant="secondary"
                      className="w-full py-2.5 text-xs"
                      onClick={handlePayWithTonConnect}
                      disabled={verifyingPay}
                    >
                      Quick Send via Connected TonConnect Wallet
                    </Button>
                  )}
                </div>

                <div className="space-y-2 pt-2 border-t border-border">
                  <div>
                    <label className="text-[11px] font-medium text-ink-faint block mb-1">
                      Destination Wallet Address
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
                      Required Memo / Comment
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
                      Transaction Hash (Optional if Memo was included)
                    </label>
                    <input
                      type="text"
                      value={txHashInput}
                      onChange={(e) => setTxHashInput(e.target.value)}
                      placeholder="Paste TON TX hash if memo was omitted"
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
                      <Loader2 size={15} className="animate-spin" /> Checking Blockchain...
                    </>
                  ) : (
                    <>
                      <ShieldCheck size={15} /> Verify Payment &amp; Activate Pro Plan
                    </>
                  )}
                </Button>
                {awaitingPayPoll && !verifyingPay && (
                  <p className="text-[11px] font-mono text-success text-center flex items-center justify-center gap-1.5">
                    <Loader2 size={11} className="animate-spin" /> Auto-checking TON blockchain for your transfer...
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
