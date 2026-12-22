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
  Crown,
  Gift,
  ArrowRightLeft,
  ListChecks,
  ArrowUpRight,
  Gamepad2,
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

function getGreetingKey() {
  const h = new Date().getHours();
  if (h < 12) return 'home.goodMorning';
  if (h < 18) return 'home.goodAfternoon';
  return 'home.goodEvening';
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
  const taskyPerUsdt = usdtRate && Number(usdtRate.tasky_per_unit) > 0 ? Number(usdtRate.tasky_per_unit) : 20000;
  const minSwapTasky = usdtRate && Number(usdtRate.min_tasky) > 0 ? Number(usdtRate.min_tasky) : 20000;
  const targetSwapUsd = Number((minSwapTasky / taskyPerUsdt).toFixed(2)) || 1.0;
  const dogsBal = parseFloat(user?.dogs_balance || 0);
  const dogsGoalPct = Math.min(100, Math.round((dogsBal / 300) * 100));

  const quickActions = [
    {
      label: t('home.missions'),
      badge: '+10 🦴',
      icon: ListChecks,
      tone: 'bg-success-soft text-success border-success/25',
      onClick: () => navigate && navigate('tasks'),
    },
    {
      label: t('home.dailyCode'),
      badge: '+50 🦴',
      icon: Gift,
      tone: 'bg-warning-soft text-warning border-warning/25',
      onClick: () => (onOpenPromoModal ? onOpenPromoModal() : navigate && navigate('tasks')),
    },
    {
      label: t('home.cashOut'),
      badge: 'TON',
      icon: ArrowRightLeft,
      tone: 'bg-brand-soft text-brand-ink border-brand/25',
      onClick: () => navigate && navigate('wallet'),
    },
    {
      label: t('home.invite'),
      badge: '+100 🦴',
      icon: Users,
      tone: 'bg-sky/10 text-sky border-sky/25',
      onClick: () => (onOpenDogsCampaign ? onOpenDogsCampaign() : navigate && navigate('referral')),
    },
  ];

  const ledgerStats = [
    {
      label: t('home.taskyBalance') || 'TASKY Balance',
      value: Math.floor(Number(user.balance || 0)).toLocaleString(),
      icon: Wallet,
      color: 'text-brand-ink',
    },
    {
      label: t('home.totalEarned') || 'Total Mined',
      value: Number(user.total_earned || 0).toLocaleString(),
      icon: Trophy,
      color: 'text-warning',
    },
    {
      label: t('home.taskEarnings') || 'Mission Yield',
      value: Number(user.task_earnings || 0).toLocaleString(),
      icon: CheckCircle2,
      color: 'text-success',
    },
    {
      label: t('home.referralEarnings') || 'Squad Bonus',
      value: Number(user.referral_earnings || 0).toLocaleString(),
      icon: Users,
      color: 'text-sky',
    },
  ];

  return (
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.22 }}
      className="p-4 md:p-6 space-y-5 pb-24 md:pb-10"
    >
      {/* Editorial Header & TGE Roadmap Pill */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <p className="text-xs font-medium text-ink-soft">
            {t(getGreetingKey())},{' '}
            <span className="text-ink font-semibold">{user.first_name || t('header.member')}</span>
          </p>
          <h1 className="font-display text-2xl sm:text-[26px] font-bold tracking-tight text-ink">
            {t('home.commandCenter')}
          </h1>
        </div>

        <button
          type="button"
          onClick={() => setShowListingModal(true)}
          className="flex items-center justify-between sm:justify-start gap-3 bg-surface hover:bg-surface-soft border border-border-strong rounded-full pl-3.5 pr-2.5 py-1.5 transition-all text-left shadow-sm self-start sm:self-auto"
        >
          <div className="flex items-center gap-2">
            <Rocket size={14} className="text-brand-ink" />
            <span className="text-xs font-semibold text-ink">{t('home.tgeRoadmap')}</span>
          </div>
          <span className="font-mono text-[10.5px] font-bold text-brand-ink bg-brand-soft px-2 py-0.5 rounded-full">
            87%
          </span>
        </button>
      </div>

      {/* Always-Visible High-Dopamine DOGS Packs Spotlight Banner (Top of Home) */}
      <button
        type="button"
        onClick={() => navigate && navigate('plans')}
        className="w-full text-left rounded-3xl p-4 sm:p-5 bg-gradient-to-r from-amber-500/20 via-purple-500/15 to-cyan-500/15 border border-warning/40 hover:border-warning/80 shadow-soft transition-all flex items-center justify-between gap-4 relative overflow-hidden group"
      >
        <div className="flex items-center gap-3.5 min-w-0">
          <div className="flex -space-x-2.5 shrink-0">
            <img
              src="/plans/hound-boost.jpg"
              alt="Hound Boost Pack"
              className="w-10 h-10 rounded-xl object-cover border-2 border-surface shadow-sm"
            />
            <img
              src="/plans/alpha-pack.jpg"
              alt="Alpha Pack"
              className="w-11 h-11 rounded-xl object-cover border-2 border-warning shadow-md z-10"
            />
            <img
              src="/plans/top-dog.jpg"
              alt="Top Dog Pack"
              className="w-10 h-10 rounded-xl object-cover border-2 border-surface shadow-sm"
            />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="px-2 py-0.5 rounded-full bg-warning text-black font-mono text-[9px] font-extrabold uppercase tracking-wider animate-pulse">
                {t('home.newPacksLive')}
              </span>
              <span className="font-mono text-[10px] font-bold text-success">
                {t('home.upTo50kDogs')} 🦴
              </span>
            </div>
            <h3 className="font-display text-sm sm:text-base font-bold text-ink mt-1 truncate">
              {t('home.packsSpotlightTitle')}
            </h3>
            <p className="text-[11px] text-ink-soft truncate">
              {t('home.packsSpotlightDesc')}
            </p>
          </div>
        </div>
        <div className="shrink-0 flex items-center gap-1 px-3 py-2 rounded-2xl bg-warning text-black font-bold text-xs shadow-sm group-hover:scale-105 transition-transform">
          <span className="hidden sm:inline">{t('home.viewPacks')}</span>
          <ChevronRight size={15} />
        </div>
      </button>

      {/* Primary Hero Bento Row */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Flagship Portfolio Vault (7 cols) */}
        <div className="lg:col-span-7 hero-mesh-card rounded-3xl p-5 sm:p-6 flex flex-col justify-between gap-6">
          <DopamineBalanceTicker
            balance={user.balance}
            gramBalance={user.gram_balance}
            dogsBalance={user.dogs_balance}
            speedPerHour={miningSpeed}
            usdtRate={taskyPerUsdt}
            onNavigate={navigate}
          />

          {/* Fintech Icon Action Dock */}
          <div className="pt-2 border-t border-border grid grid-cols-4 gap-2">
            {quickActions.map((act) => {
              const Icon = act.icon;
              return (
                <button
                  key={act.label}
                  type="button"
                  onClick={act.onClick}
                  className="group flex flex-col items-center gap-1.5 py-2 px-1 rounded-2xl hover:bg-surface-soft/70 active:scale-95 transition-all"
                >
                  <div
                    className={`w-11 h-11 rounded-2xl border flex items-center justify-center transition-transform group-hover:-translate-y-0.5 ${act.tone}`}
                  >
                    <Icon size={18} />
                  </div>
                  <span className="text-[11px] font-semibold text-ink leading-none">
                    {act.label}
                  </span>
                  <span className="text-[9.5px] font-mono text-ink-faint leading-none">
                    {act.badge}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Right Stack: Swap Gauge + Streak Status (5 cols) */}
        <div className="lg:col-span-5 flex flex-col gap-3.5">
          <SwapProgressCard
            balance={user.balance}
            taskyPerUsdt={taskyPerUsdt}
            targetUsd={targetSwapUsd}
            onNavigate={navigate}
          />
          <StreakFlameBadge streakDays={user.streak_days} lastCheckin={user.last_checkin} />
        </div>
      </div>

      {/* 7-Day Continuous DOGS Check-In Stepper */}
      <DailyCheckin user={user} refreshUser={refreshUser} />

      {/* DOGS Arcade Games Entry Card */}
      <button
        type="button"
        onClick={() => navigate && navigate('games')}
        className="w-full text-left rounded-3xl p-4 sm:p-5 bg-surface hover:bg-surface-soft/70 border border-brand/30 hover:border-brand/60 shadow-soft transition-all flex items-center justify-between gap-4"
      >
        <div className="flex items-center gap-3.5 min-w-0">
          <div className="w-12 h-12 rounded-2xl bg-brand-soft border border-brand/25 flex items-center justify-center text-brand-ink shrink-0">
            <Gamepad2 size={22} />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="px-2 py-0.5 rounded-full bg-brand text-white font-mono text-[9px] font-bold uppercase tracking-wider">
                {t('games.newBadge')}
              </span>
              <span className="font-mono text-[10px] font-bold text-success">
                {t('games.homeEarnBadge')}
              </span>
            </div>
            <h3 className="font-display text-sm sm:text-base font-bold text-ink mt-1 truncate">
              {t('games.title')}
            </h3>
            <p className="text-[11px] text-ink-soft truncate">
              {t('games.homeDesc')}
            </p>
          </div>
        </div>
        <div className="shrink-0 flex items-center gap-1 px-3 py-2 rounded-2xl bg-brand text-white font-bold text-xs shadow-sm">
          <span>{t('games.playShort')}</span>
          <ChevronRight size={14} />
        </div>
      </button>

      {/* Active Programs Grid — Distinct Visual Treatments */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
        {/* 1. DOGS Referral Vault (Featured Amber Card) */}
        <button
          type="button"
          onClick={() => (onOpenDogsCampaign ? onOpenDogsCampaign() : navigate && navigate('referral'))}
          className="bg-surface hover:bg-surface-soft/60 border border-warning/30 hover:border-warning/60 rounded-3xl p-4 sm:p-5 text-left transition-all flex flex-col justify-between gap-3.5 shadow-soft relative overflow-hidden"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="w-10 h-10 rounded-2xl bg-warning-soft border border-warning/25 flex items-center justify-center text-lg shrink-0">
              🦴
            </div>
            <span className="font-mono text-[10px] font-bold px-2.5 py-1 rounded-full bg-warning-soft text-warning">
              +{referralData?.reward_per_referral || 100} {t('home.dogsPerRef')}
            </span>
          </div>
          <div>
            <h3 className="font-display text-sm font-bold text-ink">{t('home.dogsRefVaultTitle')}</h3>
            <p className="text-[11px] text-ink-soft mt-1 leading-relaxed">
              {t('home.dogsRefVaultDesc')}
            </p>
          </div>
          <div className="space-y-1.5">
            <div className="h-1.5 bg-surface-soft rounded-full overflow-hidden border border-border">
              <div className="h-full bg-warning rounded-full" style={{ width: `${dogsGoalPct}%` }} />
            </div>
            <div className="flex items-center justify-between text-[10px] font-mono text-ink-faint tabular-nums">
              <span>{dogsBal.toFixed(0)} / 300 DOGS</span>
              <span className="text-warning font-semibold inline-flex items-center gap-0.5">
                {t('home.open')} <ArrowUpRight size={11} />
              </span>
            </div>
          </div>
        </button>

        {/* 2. Daily 50 DOGS Drop Code */}
        <button
          type="button"
          onClick={() => (onOpenPromoModal ? onOpenPromoModal() : navigate && navigate('tasks'))}
          className="spotlight-card rounded-3xl p-4 sm:p-5 text-left transition-all flex flex-col justify-between gap-3.5 hover:opacity-95"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="w-10 h-10 rounded-2xl bg-brand text-white flex items-center justify-center shrink-0 shadow-sm">
              <Gift size={18} />
            </div>
            <span className="font-mono text-[10px] font-bold px-2.5 py-1 rounded-full bg-success-soft text-success border border-success/25">
              {t('home.dailyDogsBadge')}
            </span>
          </div>
          <div>
            <h3 className="font-display text-sm font-bold text-ink">{t('home.redeemBountyTitle')}</h3>
            <p className="text-[11px] text-ink-soft mt-1 leading-relaxed">
              {t('home.redeemBountyDesc')}
            </p>
          </div>
          <div className="flex items-center justify-between text-[11px] font-semibold text-brand-ink pt-1">
            <span>{t('home.enterDailyCode')}</span>
            <ChevronRight size={15} />
          </div>
        </button>

        {/* 3. Cyber Reactor or DOGS Plans */}
        {!reactorTimer.isExpired ? (
          <button
            type="button"
            onClick={() => setShowReactorModal(true)}
            className="bg-surface hover:bg-surface-soft/60 border border-sky/30 hover:border-sky/60 rounded-3xl p-4 sm:p-5 text-left transition-all flex flex-col justify-between gap-3.5 shadow-soft"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="w-10 h-10 rounded-2xl bg-sky/10 border border-sky/25 flex items-center justify-center text-sky shrink-0">
                <Zap size={18} />
              </div>
              <span className="font-mono text-[10px] font-bold px-2.5 py-1 rounded-full bg-sky/10 text-sky tabular-nums">
                {reactorTimer.formatted}
              </span>
            </div>
            <div>
              <h3 className="font-display text-sm font-bold text-ink">{t('home.cyberReactorTitle')}</h3>
              <p className="text-[11px] text-ink-soft mt-1 leading-relaxed">
                {t('home.cyberReactorDesc')}
              </p>
            </div>
            <div className="flex items-center justify-between text-[11px] font-semibold text-sky pt-1">
              <span>{t('home.inspectReactor')}</span>
              <ChevronRight size={15} />
            </div>
          </button>
        ) : (
          <button
            type="button"
            onClick={() => navigate && navigate('plans')}
            className="bg-surface hover:bg-surface-soft/60 border border-warning/30 hover:border-warning/60 rounded-3xl p-4 sm:p-5 text-left transition-all flex flex-col justify-between gap-3.5 shadow-soft"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="w-10 h-10 rounded-2xl bg-warning-soft border border-warning/25 flex items-center justify-center text-warning shrink-0">
                <Crown size={18} />
              </div>
              <span className="font-mono text-[10px] font-bold px-2.5 py-1 rounded-full bg-warning-soft text-warning">
                {t('home.upTo5000Day')}
              </span>
            </div>
            <div>
              <h3 className="font-display text-sm font-bold text-ink">{t('home.dogsPacksTitle')}</h3>
              <p className="text-[11px] text-ink-soft mt-1 leading-relaxed">
                {t('home.dogsPacksDesc')}
              </p>
            </div>
            <div className="flex items-center justify-between text-[11px] font-semibold text-warning pt-1">
              <span>{t('home.openDogsPlans')}</span>
              <ChevronRight size={15} />
            </div>
          </button>
        )}
      </div>

      {/* Unified Compact Telemetry Bar */}
      <div className="bg-surface border border-border rounded-3xl p-4 sm:p-5 shadow-soft">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 divide-y lg:divide-y-0 lg:divide-x divide-border">
          {ledgerStats.map((stat, idx) => {
            const Icon = stat.icon;
            return (
              <div
                key={stat.label}
                className={`flex items-center gap-3 ${idx > 0 ? 'pt-3 lg:pt-0 lg:pl-4' : ''}`}
              >
                <Icon size={17} className={`${stat.color} shrink-0`} />
                <div className="min-w-0">
                  <p className="font-mono text-base sm:text-lg font-bold text-ink tabular-nums leading-tight truncate">
                    {stat.value}
                  </p>
                  <p className="text-[11px] font-medium text-ink-faint truncate">{stat.label}</p>
                </div>
              </div>
            );
          })}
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
