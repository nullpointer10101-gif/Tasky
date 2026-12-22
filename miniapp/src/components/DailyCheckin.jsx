import React, { useState, useEffect } from 'react';
import { showRewardedAd } from '../adUtils';
import { motion, AnimatePresence } from 'framer-motion';
import { Check, Calendar, Sparkles } from 'lucide-react';
import Card from './Card';
import Button from './Button';
import { checkin } from '../api';
import { useToast } from '../App';
import { useTranslation } from '../i18n/I18nContext';
import triggerConfetti from '../confetti';

const DOGS_CHECKIN_REWARDS = [5, 7, 10, 12, 16, 20, 30];
const TWENTY_FOUR_HOURS = 24 * 60 * 60 * 1000;

export default function DailyCheckin({ user, refreshUser }) {
  const [claiming, setClaiming] = useState(false);
  const [reward, setReward] = useState(null);
  const [timeRemaining, setTimeRemaining] = useState('');
  const { showToast } = useToast();
  const { t } = useTranslation();

  let checkedInToday = false;
  let msRemaining = 0;

  if (user?.last_checkin) {
    const lastCheckinDate = new Date(user.last_checkin);
    msRemaining = TWENTY_FOUR_HOURS - (Date.now() - lastCheckinDate.getTime());
    if (msRemaining > 0) {
      checkedInToday = true;
    }
  }

  useEffect(() => {
    if (!user?.last_checkin || !checkedInToday || msRemaining <= 0) {
      setTimeRemaining('');
      return;
    }

    const updateCountdown = () => {
      const lastCheckinDate = new Date(user.last_checkin);
      const diff = TWENTY_FOUR_HOURS - (Date.now() - lastCheckinDate.getTime());
      if (diff <= 0) {
        setTimeRemaining('');
        refreshUser?.();
        return;
      }
      const h = Math.floor(diff / (1000 * 60 * 60));
      const m = Math.floor((diff / 1000 / 60) % 60);
      const s = Math.floor((diff / 1000) % 60);
      setTimeRemaining(
        `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
      );
    };

    updateCountdown();
    const interval = setInterval(updateCountdown, 1000);
    return () => clearInterval(interval);
  }, [checkedInToday, user?.last_checkin, msRemaining]);

  if (!user) return null;

  const streakDays = Number(user.streak_days || 0);
  let currentLoopDay = streakDays % 7;
  if (currentLoopDay === 0 && streakDays > 0) currentLoopDay = 7;

  let nextDayToClaim = currentLoopDay + 1;
  if (checkedInToday) {
    if (nextDayToClaim > 7) nextDayToClaim = 1;
  } else {
    let brokeStreak = true;
    if (user.last_checkin) {
      const elapsed = Date.now() - new Date(user.last_checkin).getTime();
      if (elapsed < 2 * TWENTY_FOUR_HOURS) {
        brokeStreak = false;
      }
    }
    nextDayToClaim = brokeStreak ? 1 : (streakDays % 7) + 1;
  }

  const nextRewardDogs = DOGS_CHECKIN_REWARDS[(nextDayToClaim - 1) % 7];

  const handleClaim = async () => {
    setClaiming(true);
    try {
      const adResult = await showRewardedAd('main');
      if (!adResult.success) {
        showToast(adResult.error || 'Watch the short ad to unlock your daily DOGS reward.', 'error');
        setClaiming(false);
        return;
      }
    } catch (_) {
      showToast('Watch the short ad to unlock your daily DOGS reward.', 'error');
      setClaiming(false);
      return;
    }

    try {
      const res = await checkin(user.telegram_id);
      if (res.data) {
        setReward(res.data);
        try {
          window.Telegram?.WebApp?.HapticFeedback?.notificationOccurred?.('success');
          triggerConfetti({ particleCount: 80, spread: 60, origin: { y: 0.6 } });
        } catch (_) {}
        await refreshUser?.();
      } else {
        showToast(res.error || 'Failed to claim daily check-in', 'error');
      }
    } catch (_) {
      showToast('Error claiming daily check-in', 'error');
    } finally {
      setClaiming(false);
    }
  };

  return (
    <Card padding="p-4 sm:p-5" className="relative overflow-hidden rounded-3xl">
      <div className="flex items-center justify-between gap-3 mb-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-2xl bg-warning-soft border border-warning/25 flex items-center justify-center text-warning shrink-0">
            <Calendar size={18} />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="font-display text-sm sm:text-base font-bold text-ink leading-tight">
                {t('checkin.title')}
              </h2>
              <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded-full bg-warning-soft text-warning">
                100 DOGS / wk
              </span>
            </div>
            <p className="text-[11px] text-ink-soft mt-0.5">
              {t('checkin.subtitle')}
            </p>
          </div>
        </div>
        <span className="font-mono text-[11px] font-bold px-2.5 py-1 rounded-full bg-surface-soft border border-border text-ink tabular-nums shrink-0">
          {checkedInToday ? currentLoopDay : nextDayToClaim}/7
        </span>
      </div>

      <AnimatePresence mode="wait">
        {!reward ? (
          <motion.div
            key="calendar"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0, scale: 0.97 }}
            className="space-y-4"
          >
            {/* Interactive 7-Step Stepper */}
            <div className="grid grid-cols-7 gap-1.5 sm:gap-2">
              {DOGS_CHECKIN_REWARDS.map((dogsAmt, idx) => {
                const day = idx + 1;
                let state = 'upcoming';
                if (checkedInToday) {
                  if (day <= currentLoopDay) state = 'claimed';
                } else {
                  if (day < nextDayToClaim) state = 'claimed';
                  if (day === nextDayToClaim) state = 'current';
                }

                return (
                  <div
                    key={day}
                    className={`py-2.5 px-1 rounded-2xl flex flex-col items-center justify-center border transition-all tabular-nums relative ${
                      state === 'claimed'
                        ? 'bg-success-soft border-success/35 text-success'
                        : state === 'current'
                        ? 'bg-brand-soft border-brand text-brand-ink shadow-[0_0_16px_rgba(59,130,246,0.22)]'
                        : 'bg-surface-soft/80 border-border text-ink-faint'
                    }`}
                  >
                    {state === 'current' && (
                      <span className="absolute -top-1 -right-1 w-2.5 h-2.5 rounded-full bg-brand border-2 border-surface animate-pulse" />
                    )}
                    <span className="text-[9.5px] font-mono font-semibold uppercase">D{day}</span>
                    {state === 'claimed' ? (
                      <Check size={14} strokeWidth={2.75} className="my-1" />
                    ) : (
                      <span className="font-mono text-xs font-bold mt-0.5">+{dogsAmt}</span>
                    )}
                    <span className="text-[9px] opacity-80">🦴</span>
                  </div>
                );
              })}
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
              <div className="text-[11px] text-ink-soft flex items-center justify-between sm:justify-start gap-2 bg-surface-soft border border-border rounded-2xl px-3.5 py-2.5 flex-1">
                <span>
                  {checkedInToday
                    ? t('checkin.claimedSubtitle')
                    : t('checkin.dayReady', { day: nextDayToClaim })}
                </span>
                <span className="font-mono font-bold text-warning shrink-0">
                  +{nextRewardDogs} DOGS
                </span>
              </div>

              <Button
                variant={checkedInToday ? 'secondary' : 'primary'}
                onClick={handleClaim}
                disabled={claiming || checkedInToday}
                className="sm:w-auto w-full shrink-0 font-mono text-xs uppercase tracking-wide py-3 px-5 rounded-2xl"
              >
                {claiming ? (
                  t('checkin.claiming')
                ) : checkedInToday ? (
                  timeRemaining ? t('checkin.nextIn', { time: timeRemaining }) : t('checkin.claimedToday')
                ) : (
                  <span className="inline-flex items-center gap-1.5">
                    <Sparkles size={14} />
                    {t('checkin.claimBtn', { amount: nextRewardDogs })}
                  </span>
                )}
              </Button>
            </div>
          </motion.div>
        ) : (
          <motion.div
            key="reward"
            initial={{ scale: 0.94, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            className="flex flex-col items-center justify-center py-4 text-center"
          >
            <div className="w-16 h-16 rounded-2xl bg-success-soft border border-success/30 flex flex-col items-center justify-center mb-3 text-success">
              <span className="font-mono text-xl font-bold leading-none">+{reward.bonus_earned}</span>
              <span className="text-[9px] font-bold uppercase mt-0.5">DOGS</span>
            </div>
            <h3 className="text-base font-bold text-ink mb-1">
              {t('checkin.recordedTitle', { day: reward.day_in_cycle || 1 })}
            </h3>
            <p className="text-xs text-ink-soft mb-4">
              {t('checkin.activeStreak', { count: reward.new_streak })}
            </p>
            <Button variant="primary" size="sm" onClick={() => setReward(null)}>
              {t('common.continue')}
            </Button>
          </motion.div>
        )}
      </AnimatePresence>
    </Card>
  );
}
