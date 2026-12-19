import React, { useState, useEffect } from 'react';
import { showRewardedAd } from '../adUtils';
import { motion, AnimatePresence } from 'framer-motion';
import { Check, Calendar, Sparkles } from 'lucide-react';
import Card from './Card';
import Button from './Button';
import { checkin } from '../api';
import { useToast } from '../App';
import triggerConfetti from '../confetti';

const DOGS_CHECKIN_REWARDS = [5, 7, 10, 12, 16, 20, 30];
const TWENTY_FOUR_HOURS = 24 * 60 * 60 * 1000;

export default function DailyCheckin({ user, refreshUser }) {
  const [claiming, setClaiming] = useState(false);
  const [reward, setReward] = useState(null);
  const [timeRemaining, setTimeRemaining] = useState('');
  const { showToast } = useToast();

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
      setTimeRemaining(`${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`);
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
    <Card className="mb-4 bg-surface relative overflow-hidden border-amber-400/35 border p-0 rounded-3xl">
      <div className="absolute inset-0 bg-gradient-to-br from-[#19122e] via-[#130d24] to-surface opacity-95 z-0" />

      <div className="relative z-10 p-5">
        <div className="flex items-center justify-between mb-4">
          <div className="flex flex-col">
            <h2 className="text-lg font-black text-transparent bg-clip-text bg-gradient-to-r from-amber-300 via-yellow-300 to-emerald-400 uppercase tracking-wide flex items-center gap-2">
              <Calendar size={18} className="text-amber-300" />
              7-Day DOGS Check-In
            </h2>
            <p className="text-xs text-ink-soft">Check in 7 days continuously to stack up to 100 DOGS 🦴</p>
          </div>
          <span className="px-2.5 py-1 rounded-full bg-amber-400/15 border border-amber-400/35 text-amber-300 text-[10px] font-black uppercase">
            Day {checkedInToday ? currentLoopDay : nextDayToClaim}/7
          </span>
        </div>

        <div className="relative min-h-[150px]">
          <AnimatePresence mode="wait">
            {!reward ? (
              <motion.div
                key="calendar"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0, scale: 0.94 }}
                className="flex flex-col"
              >
                <div className="grid grid-cols-7 gap-1.5 mb-4">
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
                      <div key={day} className="flex flex-col items-center">
                        <div
                          className={`w-full py-2 rounded-2xl flex flex-col items-center justify-center border transition-all duration-300 relative ${
                            state === 'claimed'
                              ? 'bg-emerald-500/20 border-emerald-400 text-emerald-300'
                              : state === 'current'
                              ? 'bg-gradient-to-b from-amber-300 to-amber-500 border-amber-200 text-black scale-105 shadow-md shadow-amber-500/30 z-10'
                              : 'bg-white/5 border-white/10 text-white/60'
                          }`}
                        >
                          <span className="text-[9px] font-black uppercase opacity-80">D{day}</span>
                          {state === 'claimed' ? (
                            <Check size={14} strokeWidth={3.5} className="my-0.5" />
                          ) : (
                            <span className="text-xs font-black leading-tight mt-0.5">+{dogsAmt}</span>
                          )}
                          <span className="text-[8px] font-black opacity-85">🦴</span>
                          {state === 'current' && (
                            <Sparkles size={10} className="absolute -top-1 -right-1 text-white" />
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>

                <div className="bg-amber-400/10 border border-amber-400/25 rounded-2xl px-3.5 py-2 mb-3 flex items-center justify-between">
                  <span className="text-[11px] font-bold text-white/80">
                    {checkedInToday
                      ? '🔥 Streak active! Return tomorrow without breaking 48h.'
                      : '⚡ Min Wallet Withdraw: 50 DOGS (Day 5 unlocks 50 total!)'}
                  </span>
                  <span className="text-xs font-black text-amber-300 shrink-0 ml-2">
                    +{nextRewardDogs} DOGS
                  </span>
                </div>

                <Button
                  className={`w-full font-black text-sm uppercase tracking-wider py-3.5 rounded-2xl transition-all ${
                    checkedInToday
                      ? 'bg-surface-soft border-border text-ink-faint shadow-none'
                      : 'bg-gradient-to-r from-amber-400 via-yellow-400 to-emerald-400 text-black border-none active:scale-95 shadow-lg shadow-amber-500/25'
                  }`}
                  onClick={handleClaim}
                  disabled={claiming || checkedInToday}
                >
                  {claiming
                    ? 'CLAIMING...'
                    : checkedInToday
                    ? (timeRemaining ? `NEXT CHECK-IN IN ${timeRemaining}` : 'CLAIMED TODAY ✓')
                    : `🦴 CLAIM +${nextRewardDogs} DOGS (DAY ${nextDayToClaim})`}
                </Button>
              </motion.div>
            ) : (
              <motion.div
                key="reward"
                initial={{ scale: 0.85, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                transition={{ type: 'spring', bounce: 0.5 }}
                className="flex flex-col items-center justify-center w-full py-2"
              >
                <div className="w-24 h-24 rounded-[28px] bg-gradient-to-br from-amber-300 to-emerald-400 border-4 border-white/30 flex flex-col items-center justify-center mb-3 shadow-xl">
                  <span className="text-2xl font-black text-black">+{reward.bonus_earned}</span>
                  <span className="text-[10px] font-black text-black uppercase">DOGS 🦴</span>
                </div>
                <h3 className="text-lg font-black text-amber-300 mb-1 tracking-wider">
                  DAY {reward.day_in_cycle || 1} CHECK-IN COMPLETE!
                </h3>
                <p className="text-xs text-ink-soft mb-4 font-medium">
                  Continuous Streak: {reward.new_streak} day(s). Come back tomorrow!
                </p>
                <Button
                  onClick={() => setReward(null)}
                  className="bg-gradient-to-r from-amber-400 to-emerald-400 text-black font-black border-none px-10 rounded-full py-2.5 active:scale-95"
                >
                  AWESOME
                </Button>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>
    </Card>
  );
}
