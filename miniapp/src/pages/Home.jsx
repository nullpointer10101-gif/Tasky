import React, { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import {
  Wallet,
  Trophy,
  CheckCircle2,
  Users,
  Zap,
  ChevronRight,
  Rocket,
  Sparkles,
  Gift,
  ArrowRightLeft,
  ListChecks,
  BookOpen,
} from 'lucide-react';
import DopamineBalanceTicker from '../components/DopamineBalanceTicker';
import StreakFlameBadge from '../components/StreakFlameBadge';
import DailyCheckin from '../components/DailyCheckin';
import WelcomeBackModal from '../components/WelcomeBackModal';
import SwapProgressCard from '../components/SwapProgressCard';
import TokenListingModal from '../components/TokenListingModal';
import CyberReactorModal, { useReactorTimer } from '../components/CyberReactorModal';

import { useTranslation } from '../i18n/I18nContext';
import { getReferral, getSwapRates, getMiningStatus } from '../api';
import { useToast } from '../App';

function getGreeting() {
  const h = new Date().getHours();
  if (h < 12) return 'Good morning';
  if (h < 18) return 'Good afternoon';
  return 'Good evening';
}

export default function Home({ user, refreshUser, navigate, onOpenDogsCampaign, onOpenPromoModal }) {
  const { t } = useTranslation();
  const { showToast } = useToast();
  const reactorTimer = useReactorTimer();
  const [swapRates, setSwapRates] = useState([]);
  const [referralData, setReferralData] = useState(null);
  const [miningSpeed, setMiningSpeed] = useState(5.0);
  const [showListingModal, setShowListingModal] = useState(false);
  const [showReactorModal, setShowReactorModal] = useState(false);

  useEffect(() => {
    let isMounted = true;
    const fetchData = async () => {
      try {
        const [refRes, ratesRes, miningRes] = await Promise.all([
          getReferral(user?.telegram_id || '123456'),
          getSwapRates(),
          getMiningStatus(user?.telegram_id || '123456'),
        ]);
        if (!isMounted) return;
        if (refRes.data) setReferralData(refRes.data);
        if (ratesRes.data) setSwapRates(ratesRes.data);
        if (miningRes.data?.current_level?.rate_per_hour) {
          setMiningSpeed(Number(miningRes.data.current_level.rate_per_hour) || 5.0);
        }
      } catch (err) {
        if (!isMounted) return;
        console.error('Home fetchData error:', err);
      }
    };
    fetchData();
    return () => {
      isMounted = false;
    };
  }, [user]);

  if (!user) return null;

  const usdtRate = swapRates.find((r) => r.token_name === 'USDT' && r.is_active);
  const taskyPerUsdt = usdtRate ? Number(usdtRate.tasky_per_unit) : 10000 / 1.5;
  const dogsBal = parseFloat(user?.dogs_balance || 0);
  const dogsGoalPct = Math.min(100, Math.round((dogsBal / 300) * 100));

  const quickActions = [
    {
      label: 'Missions',
      sub: '+10 DOGS each',
      icon: ListChecks,
      tone: 'text-success bg-success-soft border-success/20',
      onClick: () => navigate && navigate('tasks'),
    },
    {
      label: 'Redeem Code',
      sub: '+50 DOGS daily',
      icon: Gift,
      tone: 'text-warning bg-warning-soft border-warning/20',
      onClick: () => (onOpenPromoModal ? onOpenPromoModal() : navigate && navigate('tasks')),
    },
    {
      label: 'Treasury',
      sub: 'Withdraw TON',
      icon: ArrowRightLeft,
      tone: 'text-brand-ink bg-brand-soft border-brand/20',
      onClick: () => navigate && navigate('wallet'),
    },
    {
      label: 'Invite',
      sub: '+100 DOGS / ref',
      icon: Users,
      tone: 'text-sky bg-sky/10 border-sky/20',
      onClick: () => (onOpenDogsCampaign ? onOpenDogsCampaign() : navigate && navigate('referral')),
    },
  ];

  const ledgerStats = [
    {
      label: t('home.taskyBalance') || 'TASKY Balance',
      value: Math.floor(Number(user.balance || 0)).toLocaleString(),
      icon: Wallet,
      color: 'text-brand-ink bg-brand-soft border-brand/20',
    },
    {
      label: t('home.totalEarned') || 'Total Earned',
      value: Number(user.total_earned || 0).toLocaleString(),
      icon: Trophy,
      color: 'text-warning bg-warning-soft border-warning/20',
    },
    {
      label: t('home.taskEarnings') || 'Task Income',
      value: Number(user.task_earnings || 0).toLocaleString(),
      icon: CheckCircle2,
      color: 'text-success bg-success-soft border-success/20',
    },
    {
      label: t('home.referralEarnings') || 'Referral Income',
      value: Number(user.referral_earnings || 0).toLocaleString(),
      icon: Users,
      color: 'text-sky bg-sky/10 border-sky/20',
    },
  ];

  return (
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.2 }}
      className="p-4 md:p-6 space-y-4 pb-24 md:pb-10"
    >
      {/* Welcome & Roadmap Header Strip */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <p className="text-xs font-medium text-ink-soft">
            {getGreeting()}, <span className="text-ink font-semibold">{user.first_name || 'Member'}</span>
          </p>
          <h1 className="font-display text-xl sm:text-2xl font-bold tracking-tight text-ink">
            Portfolio &amp; Daily Operations
          </h1>
        </div>

        <button
          type="button"
          onClick={() => setShowListingModal(true)}
          className="flex items-center justify-between sm:justify-start gap-3 bg-surface hover:bg-surface-soft border border-border rounded-xl px-3.5 py-2 transition-colors text-left"
        >
          <div className="flex items-center gap-2">
            <Rocket size={15} className="text-brand-ink" />
            <span className="text-xs font-semibold text-ink">Listing Roadmap</span>
          </div>
          <div className="flex items-center gap-2">
            <span className="font-mono text-[11px] font-bold text-brand-ink bg-brand-soft px-2 py-0.5 rounded-full">
              Phase 1 · 87%
            </span>
            <ChevronRight size={14} className="text-ink-faint" />
          </div>
        </button>
      </div>

      {/* Primary Bento Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Left Hero: Portfolio + Quick Actions (7 cols) */}
        <div className="lg:col-span-7 bg-surface border border-border rounded-2xl p-4 sm:p-5 shadow-soft flex flex-col justify-between gap-5 architectural-grid">
          <DopamineBalanceTicker
            balance={user.balance}
            gramBalance={user.gram_balance}
            dogsBalance={user.dogs_balance}
            speedPerHour={miningSpeed}
            usdtRate={taskyPerUsdt}
            onNavigate={navigate}
          />

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {quickActions.map((act) => {
              const Icon = act.icon;
              return (
                <button
                  key={act.label}
                  type="button"
                  onClick={act.onClick}
                  className="bg-surface hover:bg-surface-soft border border-border hover:border-border-strong rounded-xl p-2.5 text-left transition-all active:scale-[0.98] flex items-center gap-2.5"
                >
                  <div className={`w-8 h-8 rounded-lg border flex items-center justify-center shrink-0 ${act.tone}`}>
                    <Icon size={15} />
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-ink truncate">{act.label}</p>
                    <p className="text-[10px] font-medium text-ink-soft truncate">{act.sub}</p>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Right Hero: Swap Readiness & Streak Status (5 cols) */}
        <div className="lg:col-span-5 flex flex-col gap-3.5">
          <SwapProgressCard
            balance={user.balance}
            taskyPerUsdt={taskyPerUsdt}
            targetUsd={1.0}
            onNavigate={navigate}
          />
          <StreakFlameBadge streakDays={user.streak_days} lastCheckin={user.last_checkin} />
        </div>
      </div>

      {/* 7-Day Continuous DOGS Check-In */}
      <DailyCheckin user={user} refreshUser={refreshUser} />

      {/* Active Programs & Campaigns Matrix */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
        {/* DOGS Referral Vault */}
        <button
          type="button"
          onClick={() => (onOpenDogsCampaign ? onOpenDogsCampaign() : navigate && navigate('referral'))}
          className="bg-surface hover:bg-surface-soft/70 border border-border hover:border-warning/40 rounded-2xl p-4 text-left transition-all flex items-center justify-between gap-3 shadow-soft"
        >
          <div className="flex items-center gap-3.5 min-w-0 flex-1">
            <div className="w-11 h-11 rounded-xl bg-warning-soft border border-warning/25 flex items-center justify-center text-xl shrink-0">
              🦴
            </div>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-sm font-bold text-ink">DOGS Referral Vault</span>
                <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded-full bg-warning-soft text-warning">
                  +100 / Ref
                </span>
              </div>
              <p className="text-[11px] text-ink-soft mt-0.5 truncate">
                1 task per friend · Auto-payout to TON at 300 DOGS
              </p>
              <div className="mt-2 flex items-center gap-2">
                <div className="flex-1 h-1.5 bg-surface-soft rounded-full overflow-hidden border border-border">
                  <div className="h-full bg-warning rounded-full" style={{ width: `${dogsGoalPct}%` }} />
                </div>
                <span className="font-mono text-[10px] font-bold text-ink-soft tabular-nums">
                  {dogsBal.toFixed(0)}/300
                </span>
              </div>
            </div>
          </div>
          <ChevronRight size={16} className="text-ink-faint shrink-0" />
        </button>

        {/* Daily 50 DOGS Bounty Code */}
        <button
          type="button"
          onClick={() => (onOpenPromoModal ? onOpenPromoModal() : navigate && navigate('tasks'))}
          className="bg-surface hover:bg-surface-soft/70 border border-border hover:border-brand/40 rounded-2xl p-4 text-left transition-all flex items-center justify-between gap-3 shadow-soft"
        >
          <div className="flex items-center gap-3.5 min-w-0">
            <div className="w-11 h-11 rounded-xl bg-brand-soft border border-brand/25 flex items-center justify-center text-brand-ink shrink-0">
              <Gift size={20} />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="text-sm font-bold text-ink">Redeem Bounty Code</span>
                <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded-full bg-success-soft text-success">
                  +50 DOGS
                </span>
              </div>
              <p className="text-[11px] text-ink-soft mt-0.5 truncate">
                Daily code dropped in @Tasky_Official · Enter to claim
              </p>
            </div>
          </div>
          <ChevronRight size={16} className="text-ink-faint shrink-0" />
        </button>

        {/* Cyber Ad Reactor (when active) */}
        {!reactorTimer.isExpired && (
          <button
            type="button"
            onClick={() => setShowReactorModal(true)}
            className="bg-surface hover:bg-surface-soft/70 border border-border hover:border-sky/40 rounded-2xl p-4 text-left transition-all flex items-center justify-between gap-3 shadow-soft"
          >
            <div className="flex items-center gap-3.5 min-w-0">
              <div className="w-11 h-11 rounded-xl bg-sky/10 border border-sky/25 flex items-center justify-center text-sky shrink-0">
                <Zap size={20} />
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-sm font-bold text-ink">Cyber Ad Reactor</span>
                  <span className="font-mono text-[10px] font-bold px-2 py-0.5 rounded-full bg-sky/10 text-sky tabular-nums">
                    {reactorTimer.formatted}
                  </span>
                </div>
                <p className="text-[11px] text-ink-soft mt-0.5 truncate">
                  Watch 1,000 Ads for 2.00 GRAM + 20K TASKY jackpot
                </p>
              </div>
            </div>
            <ChevronRight size={16} className="text-ink-faint shrink-0" />
          </button>
        )}

        {/* NFT Digital Miners */}
        <button
          type="button"
          onClick={() => navigate && navigate('nft')}
          className="bg-surface hover:bg-surface-soft/70 border border-border hover:border-success/40 rounded-2xl p-4 text-left transition-all flex items-center justify-between gap-3 shadow-soft"
        >
          <div className="flex items-center gap-3.5 min-w-0">
            <div className="w-11 h-11 rounded-xl bg-success-soft border border-success/25 flex items-center justify-center text-success shrink-0">
              <Sparkles size={20} />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="text-sm font-bold text-ink">NFT Digital Miners</span>
                <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded-full bg-success-soft text-success">
                  10-Day Yield
                </span>
              </div>
              <p className="text-[11px] text-ink-soft mt-0.5 truncate">
                Automated daily GRAM distributions directly to balance
              </p>
            </div>
          </div>
          <ChevronRight size={16} className="text-ink-faint shrink-0" />
        </button>
      </div>

      {/* 4-Metric Ledger Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {ledgerStats.map((stat) => {
          const Icon = stat.icon;
          return (
            <div
              key={stat.label}
              className="bg-surface border border-border rounded-2xl p-4 shadow-soft flex items-center gap-3"
            >
              <div className={`w-9 h-9 rounded-xl border flex items-center justify-center shrink-0 ${stat.color}`}>
                <Icon size={17} />
              </div>
              <div className="min-w-0">
                <p className="font-mono text-base sm:text-lg font-bold text-ink tabular-nums leading-tight truncate">
                  {stat.value}
                </p>
                <p className="text-[11px] font-medium text-ink-soft truncate mt-0.5">{stat.label}</p>
              </div>
            </div>
          );
        })}
      </div>

      {/* Workspace Guide Footer Card */}
      <div className="bg-surface border border-border rounded-2xl p-4 sm:p-5 shadow-soft">
        <div className="flex items-center justify-between gap-2 mb-4">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-surface-soft border border-border flex items-center justify-center text-ink-soft">
              <BookOpen size={15} />
            </div>
            <div>
              <h2 className="text-sm font-bold text-ink">How Tasky Works</h2>
              <p className="text-[11px] text-ink-soft">Three pillars of daily rewards</p>
            </div>
          </div>
          <span className="font-mono text-[10.5px] font-semibold text-ink-soft bg-surface-soft px-2.5 py-1 rounded-lg border border-border tabular-nums">
            Min Swap: {swapRates.find((r) => r.is_active)?.min_tasky || 3000} TSK
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <div className="bg-surface-soft border border-border rounded-xl p-3.5">
            <span className="font-mono text-[10px] font-bold text-brand-ink">01 · MISSIONS</span>
            <h4 className="text-xs font-bold text-ink mt-1">Earn +10 DOGS per Task</h4>
            <p className="text-[11px] text-ink-soft mt-1 leading-relaxed">
              Complete quick tasks daily. Auto-verified tasks pay instantly; manual proofs auto-clear in 1h.
            </p>
          </div>
          <div className="bg-surface-soft border border-border rounded-xl p-3.5">
            <span className="font-mono text-[10px] font-bold text-warning">02 · CHECK-IN &amp; CODES</span>
            <h4 className="text-xs font-bold text-ink mt-1">Daily Streak + 50 DOGS Drop</h4>
            <p className="text-[11px] text-ink-soft mt-1 leading-relaxed">
              Check in 7 consecutive days (up to 100 DOGS) and redeem our daily 50 DOGS channel code.
            </p>
          </div>
          <div className="bg-surface-soft border border-border rounded-xl p-3.5">
            <span className="font-mono text-[10px] font-bold text-success">03 · AUTO-PAYOUTS</span>
            <h4 className="text-xs font-bold text-ink mt-1">Withdraw on TON</h4>
            <p className="text-[11px] text-ink-soft mt-1 leading-relaxed">
              Cash out DOGS from 50 DOGS, GRAM from 0.05 GRAM, or earn +{referralData?.reward_per_referral || 100} via referrals.
            </p>
          </div>
        </div>
      </div>

      {/* Modals */}
      <WelcomeBackModal
        user={user}
        speedPerHour={miningSpeed}
        onClaim={(claimedAmount) => {
          showToast(`+${claimedAmount} TASKY collected from passive mining! ⚡`, 'success');
          refreshUser();
        }}
      />

      <TokenListingModal isOpen={showListingModal} onClose={() => setShowListingModal(false)} />

      <CyberReactorModal
        isOpen={showReactorModal}
        onClose={() => {
          setShowReactorModal(false);
          refreshUser && refreshUser();
        }}
        user={user}
      />
    </motion.div>
  );
}
