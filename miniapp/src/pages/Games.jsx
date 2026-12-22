import React, { useState, useEffect, useCallback, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Gamepad2,
  Play,
  Lock,
  Sparkles,
  Trophy,
  Clock,
  RefreshCw,
  ArrowLeft,
  Loader2,
  CheckCircle2,
  Zap,
  Gift,
} from 'lucide-react';
import Card from '../components/Card';
import Button from '../components/Button';
import { useToast } from '../App';
import { useTranslation } from '../i18n/I18nContext';
import { getGamesOverview, startGameSession, claimGameReward } from '../api';
import { showRewardedAd } from '../adUtils';
import triggerConfetti from '../confetti';

const MEMORY_ICONS = ['🦴', '🐶', '💎', '🚀', '🪙', '👑'];

function shuffleArray(arr) {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function formatResetCountdown(resetsAtIso) {
  if (!resetsAtIso) return '';
  const diffSec = Math.max(0, Math.floor((new Date(resetsAtIso).getTime() - Date.now()) / 1000));
  const h = Math.floor(diffSec / 3600);
  const m = Math.floor((diffSec % 3600) / 60);
  const s = diffSec % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

/* ── GAME 1: CATCH THE BONE (18s Reflex) ── */
function BoneCatchGame({ targetScore = 8, onWin, onExit, t }) {
  const DURATION = 18;
  const [timeLeft, setTimeLeft] = useState(DURATION);
  const [score, setScore] = useState(0);
  const [items, setItems] = useState([]);
  const [finished, setFinished] = useState(false);
  const idRef = useRef(0);
  const scoreRef = useRef(0);

  useEffect(() => {
    if (finished) return;
    const timer = setInterval(() => {
      setTimeLeft((prev) => {
        if (prev <= 1) {
          clearInterval(timer);
          setFinished(true);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [finished]);

  useEffect(() => {
    if (finished) return;
    const spawner = setInterval(() => {
      idRef.current += 1;
      const roll = Math.random();
      const type = roll < 0.22 ? 'bomb' : roll < 0.42 ? 'gold' : 'bone';
      const newItem = {
        id: idRef.current,
        type,
        emoji: type === 'bomb' ? '💣' : type === 'gold' ? '🪙' : '🦴',
        points: type === 'bomb' ? -2 : type === 'gold' ? 2 : 1,
        x: 8 + Math.random() * 82,
        duration: 2.1 + Math.random() * 1.1,
      };
      setItems((prev) => [...prev.slice(-10), newItem]);
    }, 520);
    return () => clearInterval(spawner);
  }, [finished]);

  const handleTap = (item) => {
    if (finished) return;
    try {
      if (item.type === 'bomb') {
        window.Telegram?.WebApp?.HapticFeedback?.notificationOccurred?.('error');
      } else {
        window.Telegram?.WebApp?.HapticFeedback?.impactOccurred?.('light');
      }
    } catch (_) {}
    setItems((prev) => prev.filter((i) => i.id !== item.id));
    setScore((prev) => {
      const next = Math.max(0, prev + item.points);
      scoreRef.current = next;
      return next;
    });
  };

  const won = score >= targetScore;

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={onExit}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-ink-soft hover:text-ink px-3 py-1.5 rounded-xl bg-surface border border-border"
        >
          <ArrowLeft size={14} /> {t('games.back')}
        </button>
        <div className="flex items-center gap-2 font-mono text-xs font-bold">
          <span className="px-3 py-1.5 rounded-xl bg-warning-soft text-warning border border-warning/30">
            🦴 {score} / {targetScore}
          </span>
          <span className={`px-3 py-1.5 rounded-xl border ${timeLeft <= 5 ? 'bg-danger-soft text-danger border-danger/30' : 'bg-surface text-ink border-border'}`}>
            <Clock size={12} className="inline mr-1" />
            {timeLeft}s
          </span>
        </div>
      </div>

      <div className="relative w-full h-[360px] rounded-3xl bg-gradient-to-b from-amber-500/15 via-surface-soft to-surface border-2 border-warning/30 overflow-hidden select-none shadow-soft">
        {!finished ? (
          <>
            <p className="absolute top-3 left-0 right-0 text-center text-[11px] font-mono text-ink-soft pointer-events-none">
              {t('games.boneHint')}
            </p>
            {items.map((item) => (
              <motion.button
                key={item.id}
                type="button"
                initial={{ y: -50, opacity: 0.9, scale: 0.9 }}
                animate={{ y: 390, opacity: 1, scale: 1 }}
                transition={{ duration: item.duration, ease: 'linear' }}
                onAnimationComplete={() => {
                  setItems((prev) => prev.filter((i) => i.id !== item.id));
                }}
                onPointerDown={() => handleTap(item)}
                style={{ left: `${item.x}%` }}
                className={`absolute -translate-x-1/2 w-12 h-12 rounded-2xl flex items-center justify-center text-2xl shadow-md border active:scale-75 transition-transform ${
                  item.type === 'bomb'
                    ? 'bg-danger-soft border-danger/40'
                    : item.type === 'gold'
                    ? 'bg-warning-soft border-warning/50'
                    : 'bg-surface border-border-strong'
                }`}
              >
                {item.emoji}
              </motion.button>
            ))}
          </>
        ) : (
          <div className="h-full flex flex-col items-center justify-center p-6 text-center space-y-4">
            <div className={`w-16 h-16 rounded-2xl flex items-center justify-center text-3xl border ${won ? 'bg-success-soft border-success/30' : 'bg-surface-soft border-border'}`}>
              {won ? '🎉' : '😅'}
            </div>
            <div>
              <h3 className="font-display text-xl font-bold text-ink">
                {won ? t('games.youWon') : t('games.tryAgainTitle')}
              </h3>
              <p className="text-xs text-ink-soft mt-1 font-mono">
                {t('games.scoreSummary', { score, target: targetScore })}
              </p>
            </div>
            {won ? (
              <Button variant="emerald" className="w-full max-w-xs py-3.5" onClick={() => onWin(scoreRef.current)}>
                <Sparkles size={15} /> {t('games.claim10DogsAd')}
              </Button>
            ) : (
              <Button variant="primary" className="w-full max-w-xs py-3" onClick={onExit}>
                {t('games.playAgain')}
              </Button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

/* ── GAME 2: MEMORY MATCH (4x3 Flip Pairs) ── */
function MemoryMatchGame({ onWin, onExit, t }) {
  const DURATION = 45;
  const [cards, setCards] = useState(() =>
    shuffleArray([...MEMORY_ICONS, ...MEMORY_ICONS]).map((emoji, idx) => ({
      id: idx,
      emoji,
      matched: false,
    }))
  );
  const [flipped, setFlipped] = useState([]);
  const [timeLeft, setTimeLeft] = useState(DURATION);
  const [locked, setLocked] = useState(false);

  const matchedPairs = cards.filter((c) => c.matched).length / 2;
  const won = matchedPairs === MEMORY_ICONS.length;
  const lost = !won && timeLeft <= 0;

  useEffect(() => {
    if (won || lost) return;
    const iv = setInterval(() => {
      setTimeLeft((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => clearInterval(iv);
  }, [won, lost]);

  const handleFlip = (idx) => {
    if (locked || won || lost || cards[idx].matched || flipped.includes(idx)) return;
    try {
      window.Telegram?.WebApp?.HapticFeedback?.selectionChanged?.();
    } catch (_) {}

    const next = [...flipped, idx];
    setFlipped(next);

    if (next.length === 2) {
      setLocked(true);
      const [a, b] = next;
      if (cards[a].emoji === cards[b].emoji) {
        setTimeout(() => {
          setCards((prev) =>
            prev.map((c, i) => (i === a || i === b ? { ...c, matched: true } : c))
          );
          setFlipped([]);
          setLocked(false);
        }, 320);
      } else {
        setTimeout(() => {
          setFlipped([]);
          setLocked(false);
        }, 620);
      }
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={onExit}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-ink-soft hover:text-ink px-3 py-1.5 rounded-xl bg-surface border border-border"
        >
          <ArrowLeft size={14} /> {t('games.back')}
        </button>
        <div className="flex items-center gap-2 font-mono text-xs font-bold">
          <span className="px-3 py-1.5 rounded-xl bg-brand-soft text-brand-ink border border-brand/30">
            {matchedPairs} / {MEMORY_ICONS.length}
          </span>
          <span className={`px-3 py-1.5 rounded-xl border ${timeLeft <= 10 ? 'bg-danger-soft text-danger border-danger/30' : 'bg-surface text-ink border-border'}`}>
            <Clock size={12} className="inline mr-1" />
            {timeLeft}s
          </span>
        </div>
      </div>

      {won || lost ? (
        <Card padding="p-6" className="text-center space-y-4 rounded-3xl">
          <div className={`w-16 h-16 rounded-2xl mx-auto flex items-center justify-center text-3xl border ${won ? 'bg-success-soft border-success/30' : 'bg-surface-soft border-border'}`}>
            {won ? '🏆' : '⏰'}
          </div>
          <div>
            <h3 className="font-display text-xl font-bold text-ink">
              {won ? t('games.youWon') : t('games.timeUp')}
            </h3>
            <p className="text-xs text-ink-soft mt-1 font-mono">
              {t('games.pairsMatched', { count: matchedPairs, total: MEMORY_ICONS.length })}
            </p>
          </div>
          {won ? (
            <Button variant="emerald" className="w-full max-w-xs mx-auto py-3.5" onClick={() => onWin(MEMORY_ICONS.length)}>
              <Sparkles size={15} /> {t('games.claim10DogsAd')}
            </Button>
          ) : (
            <Button variant="primary" className="w-full max-w-xs mx-auto py-3" onClick={onExit}>
              {t('games.playAgain')}
            </Button>
          )}
        </Card>
      ) : (
        <div className="grid grid-cols-3 gap-2.5 sm:gap-3">
          {cards.map((card, idx) => {
            const isOpen = card.matched || flipped.includes(idx);
            return (
              <motion.button
                key={card.id}
                type="button"
                whileTap={{ scale: 0.94 }}
                onClick={() => handleFlip(idx)}
                className={`aspect-square rounded-2xl border-2 flex items-center justify-center text-3xl sm:text-4xl font-bold transition-all shadow-sm ${
                  card.matched
                    ? 'bg-success-soft border-success/40 scale-95'
                    : isOpen
                    ? 'bg-brand-soft border-brand/50'
                    : 'bg-surface hover:bg-surface-soft border-border-strong'
                }`}
              >
                {isOpen ? card.emoji : '❓'}
              </motion.button>
            );
          })}
        </div>
      )}
    </div>
  );
}

/* ── MAIN GAMES HUB PAGE ── */
export default function Games({ user, refreshUser }) {
  const { showToast } = useToast();
  const { t } = useTranslation();
  const telegramId = user?.telegram_id || window.Telegram?.WebApp?.initDataUnsafe?.user?.id;

  const [overview, setOverview] = useState(null);
  const [loading, setLoading] = useState(true);
  const [activeGame, setActiveGame] = useState(null); // { key, token, targetScore }
  const [startingKey, setStartingKey] = useState(null);
  const [claiming, setClaiming] = useState(false);
  const [, setTick] = useState(0);

  const loadOverview = useCallback(
    async (silent = false) => {
      if (!telegramId) return;
      if (!silent) setLoading(true);
      try {
        const { data } = await getGamesOverview(telegramId);
        if (data?.success) setOverview(data);
      } catch (err) {
        console.error('[Games] loadOverview error:', err);
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [telegramId]
  );

  useEffect(() => {
    loadOverview(false);
  }, [loadOverview]);

  useEffect(() => {
    const iv = setInterval(() => setTick((n) => n + 1), 1000);
    return () => clearInterval(iv);
  }, []);

  const handleStart = async (gameKey) => {
    if (!telegramId || startingKey) return;
    setStartingKey(gameKey);
    try {
      const { data, error } = await startGameSession(telegramId, gameKey);
      if (error || !data?.success) {
        showToast(error || data?.error || 'Could not start game.', 'error');
        return;
      }
      setActiveGame({
        key: gameKey,
        token: data.session_token,
        targetScore: data.target_score || (gameKey === 'bone_catch' ? 8 : 6),
      });
    } catch {
      showToast('Connection error starting game.', 'error');
    } finally {
      setStartingKey(null);
    }
  };

  const handleWinAndClaim = async (score) => {
    if (!activeGame || claiming) return;
    setClaiming(true);
    try {
      const adResult = await showRewardedAd('main');
      if (!adResult?.success) {
        showToast(adResult?.error || t('games.adRequired'), 'error');
        setClaiming(false);
        return;
      }

      const { data, error } = await claimGameReward(telegramId, activeGame.token, score);
      if (error || !data?.success) {
        showToast(error || data?.error || 'Could not claim reward.', 'error');
        return;
      }

      triggerConfetti({ particleCount: 110, spread: 80, origin: { y: 0.6 } });
      showToast(data.message || '+10 DOGS!', 'success');
      setActiveGame(null);
      await loadOverview(true);
      refreshUser?.();
    } catch {
      showToast('Network error claiming reward.', 'error');
    } finally {
      setClaiming(false);
    }
  };

  const totalEarned = Number(overview?.total_earned_today ?? 0);
  const totalCap = Number(overview?.total_daily_cap ?? 60);
  const totalPct = Math.min(100, Math.round((totalEarned / totalCap) * 100));

  const findGame = (key) =>
    overview?.games?.find((g) => g.game_key === key) || {
      game_key: key,
      reward_per_win: 10,
      daily_cap: 30,
      earned_today: 0,
      remaining_today: 30,
      can_play: true,
      resets_at: null,
    };

  const boneGame = findGame('bone_catch');
  const memoryGame = findGame('memory_match');

  if (loading && !overview) {
    return (
      <div className="p-4 md:p-6 space-y-4">
        <div className="h-24 bg-surface border border-border rounded-3xl skeleton-pulse" />
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="h-48 bg-surface border border-border rounded-3xl skeleton-pulse" />
          <div className="h-48 bg-surface border border-border rounded-3xl skeleton-pulse" />
        </div>
      </div>
    );
  }

  return (
    <div className="p-4 md:p-6 space-y-5 pb-24 md:pb-10">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.18em] text-brand-ink">
            {t('games.eyebrow')}
          </span>
          <h1 className="font-display text-2xl font-bold text-ink tracking-tight mt-0.5 flex items-center gap-2">
            <Gamepad2 size={24} className="text-brand-ink" />
            {t('games.title')}
          </h1>
          <p className="text-xs text-ink-soft mt-0.5">{t('games.subtitle')}</p>
        </div>
        <button
          type="button"
          onClick={() => loadOverview(false)}
          className="self-start sm:self-auto p-2.5 rounded-xl bg-surface border border-border text-ink-soft hover:text-ink transition-colors"
          title="Refresh"
        >
          <RefreshCw size={15} />
        </button>
      </div>

      {/* Daily Arcade Progress */}
      <Card padding="p-4 sm:p-5" className="bg-gradient-to-r from-brand/10 via-surface to-warning/10 border-brand/25 space-y-2.5">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Trophy size={18} className="text-warning" />
            <span className="text-xs font-bold text-ink uppercase tracking-wider">
              {t('games.dailyProgress')}
            </span>
          </div>
          <span className="font-mono text-sm font-bold text-ink tabular-nums">
            {totalEarned} / {totalCap} <span className="text-warning">DOGS</span>
          </span>
        </div>
        <div className="h-2 rounded-full bg-surface-soft border border-border overflow-hidden">
          <div
            className="h-full bg-gradient-to-r from-brand to-warning transition-all duration-500"
            style={{ width: `${totalPct}%` }}
          />
        </div>
      </Card>

      {/* Active Game Screen OR Games Grid */}
      <AnimatePresence mode="wait">
        {claiming ? (
          <motion.div
            key="claiming"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            className="py-14 flex flex-col items-center justify-center gap-3 text-center"
          >
            <Loader2 size={28} className="animate-spin text-brand-ink" />
            <p className="text-sm font-semibold text-ink">{t('games.verifyingReward')}</p>
          </motion.div>
        ) : activeGame?.key === 'bone_catch' ? (
          <motion.div key="bone" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}>
            <BoneCatchGame
              targetScore={activeGame.targetScore}
              onWin={handleWinAndClaim}
              onExit={() => setActiveGame(null)}
              t={t}
            />
          </motion.div>
        ) : activeGame?.key === 'memory_match' ? (
          <motion.div key="memory" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}>
            <MemoryMatchGame
              onWin={handleWinAndClaim}
              onExit={() => setActiveGame(null)}
              t={t}
            />
          </motion.div>
        ) : (
          <motion.div
            key="grid"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            className="grid grid-cols-1 sm:grid-cols-2 gap-4"
          >
            {/* Game 1: Catch the Bone */}
            <Card padding="p-5" className="border-warning/35 space-y-4 flex flex-col justify-between">
              <div className="space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="w-12 h-12 rounded-2xl bg-warning-soft border border-warning/30 flex items-center justify-center text-2xl shrink-0">
                    🦴
                  </div>
                  <span className="font-mono text-[10px] font-bold px-2.5 py-1 rounded-full bg-warning-soft text-warning border border-warning/30">
                    +10 DOGS / win
                  </span>
                </div>
                <div>
                  <h3 className="font-display text-lg font-bold text-ink">{t('games.boneTitle')}</h3>
                  <p className="text-xs text-ink-soft mt-1">{t('games.boneDesc')}</p>
                </div>
                <div className="space-y-1.5">
                  <div className="flex justify-between text-[11px] font-mono text-ink-soft">
                    <span>{t('games.todayCap')}</span>
                    <span className="font-bold text-ink">
                      {boneGame.earned_today} / {boneGame.daily_cap} DOGS
                    </span>
                  </div>
                  <div className="h-1.5 rounded-full bg-surface-soft border border-border overflow-hidden">
                    <div
                      className="h-full bg-warning rounded-full"
                      style={{ width: `${Math.min(100, (boneGame.earned_today / boneGame.daily_cap) * 100)}%` }}
                    />
                  </div>
                </div>
              </div>
              {boneGame.can_play ? (
                <Button
                  variant="primary"
                  className="w-full py-3"
                  onClick={() => handleStart('bone_catch')}
                  disabled={startingKey === 'bone_catch'}
                >
                  {startingKey === 'bone_catch' ? (
                    <Loader2 size={15} className="animate-spin" />
                  ) : (
                    <>
                      <Play size={15} /> {t('games.playNow')}
                    </>
                  )}
                </Button>
              ) : (
                <div className="w-full py-2.5 px-3 rounded-xl bg-surface-soft border border-border text-center font-mono text-xs text-ink-soft">
                  <CheckCircle2 size={13} className="inline mr-1 text-success" />
                  {boneGame.resets_at ? t('games.resetsIn', { time: formatResetCountdown(boneGame.resets_at) }) : t('games.dailyDone')}
                </div>
              )}
            </Card>

            {/* Game 2: Memory Match */}
            <Card padding="p-5" className="border-brand/35 space-y-4 flex flex-col justify-between">
              <div className="space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="w-12 h-12 rounded-2xl bg-brand-soft border border-brand/30 flex items-center justify-center text-2xl shrink-0">
                    🃏
                  </div>
                  <span className="font-mono text-[10px] font-bold px-2.5 py-1 rounded-full bg-brand-soft text-brand-ink border border-brand/30">
                    +10 DOGS / win
                  </span>
                </div>
                <div>
                  <h3 className="font-display text-lg font-bold text-ink">{t('games.memoryTitle')}</h3>
                  <p className="text-xs text-ink-soft mt-1">{t('games.memoryDesc')}</p>
                </div>
                <div className="space-y-1.5">
                  <div className="flex justify-between text-[11px] font-mono text-ink-soft">
                    <span>{t('games.todayCap')}</span>
                    <span className="font-bold text-ink">
                      {memoryGame.earned_today} / {memoryGame.daily_cap} DOGS
                    </span>
                  </div>
                  <div className="h-1.5 rounded-full bg-surface-soft border border-border overflow-hidden">
                    <div
                      className="h-full bg-brand rounded-full"
                      style={{ width: `${Math.min(100, (memoryGame.earned_today / memoryGame.daily_cap) * 100)}%` }}
                    />
                  </div>
                </div>
              </div>
              {memoryGame.can_play ? (
                <Button
                  variant="emerald"
                  className="w-full py-3"
                  onClick={() => handleStart('memory_match')}
                  disabled={startingKey === 'memory_match'}
                >
                  {startingKey === 'memory_match' ? (
                    <Loader2 size={15} className="animate-spin" />
                  ) : (
                    <>
                      <Play size={15} /> {t('games.playNow')}
                    </>
                  )}
                </Button>
              ) : (
                <div className="w-full py-2.5 px-3 rounded-xl bg-surface-soft border border-border text-center font-mono text-xs text-ink-soft">
                  <CheckCircle2 size={13} className="inline mr-1 text-success" />
                  {memoryGame.resets_at ? t('games.resetsIn', { time: formatResetCountdown(memoryGame.resets_at) }) : t('games.dailyDone')}
                </div>
              )}
            </Card>

            {/* Coming Soon 1: Speed Quiz */}
            <Card padding="p-5" className="opacity-75 space-y-3 flex flex-col justify-between border-dashed">
              <div className="flex items-start justify-between gap-3">
                <div className="w-12 h-12 rounded-2xl bg-surface-soft border border-border flex items-center justify-center text-ink-soft shrink-0">
                  <Zap size={22} />
                </div>
                <span className="font-mono text-[10px] font-bold px-2.5 py-1 rounded-full bg-surface-soft text-ink-soft border border-border">
                  <Lock size={10} className="inline mr-1" /> {t('plans.comingSoon')}
                </span>
              </div>
              <div>
                <h3 className="font-display text-base font-bold text-ink">{t('games.quizTitle')}</h3>
                <p className="text-xs text-ink-soft mt-1">{t('games.quizDesc')}</p>
              </div>
              <Button variant="secondary" className="w-full py-2.5" disabled>
                <Lock size={13} /> {t('plans.comingSoon')}
              </Button>
            </Card>

            {/* Coming Soon 2: Mystery Vault */}
            <Card padding="p-5" className="opacity-75 space-y-3 flex flex-col justify-between border-dashed">
              <div className="flex items-start justify-between gap-3">
                <div className="w-12 h-12 rounded-2xl bg-surface-soft border border-border flex items-center justify-center text-ink-soft shrink-0">
                  <Gift size={22} />
                </div>
                <span className="font-mono text-[10px] font-bold px-2.5 py-1 rounded-full bg-surface-soft text-ink-soft border border-border">
                  <Lock size={10} className="inline mr-1" /> {t('plans.comingSoon')}
                </span>
              </div>
              <div>
                <h3 className="font-display text-base font-bold text-ink">{t('games.vaultTitle')}</h3>
                <p className="text-xs text-ink-soft mt-1">{t('games.vaultDesc')}</p>
              </div>
              <Button variant="secondary" className="w-full py-2.5" disabled>
                <Lock size={13} /> {t('plans.comingSoon')}
              </Button>
            </Card>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
