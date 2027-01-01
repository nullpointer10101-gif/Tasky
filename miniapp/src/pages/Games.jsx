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
  Heart,
  Volume2,
  VolumeX,
  Flame,
  Star,
  Snowflake,
} from 'lucide-react';
import Card from '../components/Card';
import Button from '../components/Button';
import { useToast } from '../App';
import { useTranslation } from '../i18n/I18nContext';
import { getGamesOverview, startGameSession, claimGameReward } from '../api';
import CrashGame from '../components/CrashGame';
import SkyDashGame from '../components/SkyDashGame';
import { showRewardedAd } from '../adUtils';
import triggerConfetti from '../confetti';

/* ── LIGHTWEIGHT WEB AUDIO SFX SYNTH (NO EXTERNAL FILES) ── */
function createSfxPlayer() {
  let ctx = null;
  const getCtx = () => {
    if (!ctx && typeof window !== 'undefined') {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC) ctx = new AC();
    }
    if (ctx && ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
    return ctx;
  };

  const tone = (freq, dur = 0.09, type = 'sine', vol = 0.09, slideTo = null) => {
    const c = getCtx();
    if (!c) return;
    const now = c.currentTime;
    const osc = c.createOscillator();
    const gain = c.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, now + dur);
    gain.gain.setValueAtTime(vol, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + dur);
    osc.connect(gain);
    gain.connect(c.destination);
    osc.start(now);
    osc.stop(now + dur);
  };

  return {
    catch: () => tone(520, 0.09, 'triangle', 0.1, 780),
    coin: () => {
      tone(740, 0.07, 'sine', 0.1);
      setTimeout(() => tone(1040, 0.12, 'sine', 0.1), 55);
    },
    combo: () => {
      tone(660, 0.07, 'triangle', 0.1);
      setTimeout(() => tone(880, 0.08, 'triangle', 0.1), 50);
      setTimeout(() => tone(1180, 0.14, 'triangle', 0.1), 100);
    },
    freeze: () => tone(1200, 0.25, 'sine', 0.09, 420),
    bomb: () => tone(140, 0.24, 'sawtooth', 0.12, 48),
    flip: () => tone(420, 0.05, 'sine', 0.06, 520),
    match: () => {
      tone(587, 0.08, 'triangle', 0.1);
      setTimeout(() => tone(880, 0.16, 'triangle', 0.1), 70);
    },
    miss: () => tone(210, 0.12, 'sine', 0.07, 160),
    win: () => {
      [523, 659, 784, 1046].forEach((f, i) => {
        setTimeout(() => tone(f, 0.16, 'triangle', 0.11), i * 85);
      });
    },
    tick: () => tone(600, 0.05, 'square', 0.04),
  };
}

const sfxEngine = createSfxPlayer();

const MEMORY_CARDS = [
  { id: 'bone', emoji: '🦴', bg: 'from-amber-400/25 to-orange-400/15 border-amber-500/40' },
  { id: 'dog', emoji: '🐶', bg: 'from-yellow-400/25 to-amber-400/15 border-yellow-500/40' },
  { id: 'gem', emoji: '💎', bg: 'from-cyan-400/25 to-blue-400/15 border-cyan-500/40' },
  { id: 'rocket', emoji: '🚀', bg: 'from-purple-400/25 to-fuchsia-400/15 border-purple-500/40' },
  { id: 'coin', emoji: '🪙', bg: 'from-emerald-400/25 to-teal-400/15 border-emerald-500/40' },
  { id: 'crown', emoji: '👑', bg: 'from-rose-400/25 to-pink-400/15 border-rose-500/40' },
];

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

/* ── GAME 1: CATCH THE BONE (ARCADE 60FPS + COMBOS + HEARTS + FREEZE) ── */
function BoneCatchGame({ targetScore = 8, onWin, onExit, muted, t }) {
  const DURATION = 22;
  const ARENA_H = 390;

  const [phase, setPhase] = useState('countdown'); // countdown | playing | ended
  const [countdown, setCountdown] = useState(3);
  const [timeLeft, setTimeLeft] = useState(DURATION);
  const [score, setScore] = useState(0);
  const [lives, setLives] = useState(3);
  const [combo, setCombo] = useState(0);
  const [bestCombo, setBestCombo] = useState(0);
  const [frozenUntil, setFrozenUntil] = useState(0);
  const [shake, setShake] = useState(false);
  const [flashRed, setFlashRed] = useState(false);
  const [items, setItems] = useState([]);
  const [popups, setPopups] = useState([]);

  const itemsRef = useRef([]);
  const idRef = useRef(0);
  const scoreRef = useRef(0);
  const comboRef = useRef(0);
  const livesRef = useRef(3);
  const frozenRef = useRef(0);
  const lastFrameRef = useRef(0);
  const spawnAccRef = useRef(0);

  const play = (fn) => {
    if (!muted) sfxEngine[fn]?.();
  };

  // 3-2-1-GO countdown
  useEffect(() => {
    if (phase !== 'countdown') return;
    if (countdown > 0) play('tick');
    const id = setTimeout(() => {
      if (countdown <= 1) {
        setPhase('playing');
      } else {
        setCountdown((c) => c - 1);
      }
    }, 650);
    return () => clearTimeout(id);
  }, [phase, countdown]);

  // Round timer
  useEffect(() => {
    if (phase !== 'playing') return;
    const iv = setInterval(() => {
      setTimeLeft((prev) => {
        if (prev <= 1) {
          setPhase('ended');
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(iv);
  }, [phase]);

  // 60fps physics loop
  useEffect(() => {
    if (phase !== 'playing') return;
    lastFrameRef.current = performance.now();
    let rafId;

    const tick = (now) => {
      const dt = Math.min(0.05, (now - lastFrameRef.current) / 1000);
      lastFrameRef.current = now;

      const isFrozen = now < frozenRef.current;
      const speedMult = isFrozen ? 0.38 : 1 + Math.min(0.65, scoreRef.current * 0.03);

      // Spawn items
      spawnAccRef.current += dt * (isFrozen ? 0.65 : 1);
      if (spawnAccRef.current >= 0.46) {
        spawnAccRef.current = 0;
        idRef.current += 1;
        const r = Math.random();
        let type = 'bone';
        if (r < 0.20) type = 'bomb';
        else if (r < 0.27) type = 'freeze';
        else if (r < 0.46) type = 'gold';

        itemsRef.current.push({
          id: idRef.current,
          type,
          emoji:
            type === 'bomb' ? '💣' : type === 'freeze' ? '❄️' : type === 'gold' ? '🪙' : '🦴',
          x: 10 + Math.random() * 80,
          y: -48,
          vy: (125 + Math.random() * 55) * (type === 'gold' ? 1.12 : 1),
          rot: (Math.random() - 0.5) * 24,
          vrot: (Math.random() - 0.5) * 90,
          tapped: false,
        });
      }

      // Advance positions
      const nextItems = [];
      for (const it of itemsRef.current) {
        if (it.tapped) continue;
        it.y += it.vy * speedMult * dt;
        it.rot += it.vrot * speedMult * dt;
        if (it.y < ARENA_H + 56) nextItems.push(it);
      }
      itemsRef.current = nextItems;
      setItems([...nextItems]);

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [phase]);

  // Victory sound once ended
  useEffect(() => {
    if (phase === 'ended' && scoreRef.current >= targetScore) {
      play('win');
      triggerConfetti({ particleCount: 95, spread: 75, origin: { y: 0.6 } });
    }
  }, [phase, targetScore]);

  const spawnPopup = (x, y, text, color) => {
    const pid = ++idRef.current;
    setPopups((prev) => [...prev.slice(-8), { id: pid, x, y, text, color }]);
    setTimeout(() => {
      setPopups((prev) => prev.filter((p) => p.id !== pid));
    }, 680);
  };

  const handleTap = (e, item) => {
    e.preventDefault();
    e.stopPropagation();
    if (phase !== 'playing' || item.tapped) return;
    item.tapped = true;
    itemsRef.current = itemsRef.current.filter((i) => i.id !== item.id);
    setItems([...itemsRef.current]);

    if (item.type === 'bomb') {
      play('bomb');
      try {
        window.Telegram?.WebApp?.HapticFeedback?.notificationOccurred?.('error');
      } catch (_) {}
      comboRef.current = 0;
      setCombo(0);
      livesRef.current = Math.max(0, livesRef.current - 1);
      setLives(livesRef.current);
      setShake(true);
      setFlashRed(true);
      setTimeout(() => setShake(false), 320);
      setTimeout(() => setFlashRed(false), 260);
      spawnPopup(item.x, Math.max(30, item.y), 'BOOM! -❤️', 'text-rose-500');
      if (livesRef.current <= 0) {
        setPhase('ended');
      }
      return;
    }

    if (item.type === 'freeze') {
      play('freeze');
      try {
        window.Telegram?.WebApp?.HapticFeedback?.impactOccurred?.('medium');
      } catch (_) {}
      const until = performance.now() + 3500;
      frozenRef.current = until;
      setFrozenUntil(until);
      spawnPopup(item.x, Math.max(30, item.y), 'FREEZE! ❄️', 'text-cyan-500');
      return;
    }

    const nextCombo = comboRef.current + 1;
    comboRef.current = nextCombo;
    setCombo(nextCombo);
    setBestCombo((b) => Math.max(b, nextCombo));

    const mult = nextCombo >= 3 ? 2 : 1;
    const basePts = item.type === 'gold' ? 2 : 1;
    const gained = basePts * mult;
    scoreRef.current += gained;
    setScore(scoreRef.current);

    if (nextCombo >= 3) {
      play('combo');
      spawnPopup(item.x, Math.max(30, item.y), `+${gained} 🔥 x2`, 'text-amber-500');
    } else if (item.type === 'gold') {
      play('coin');
      spawnPopup(item.x, Math.max(30, item.y), `+${gained} 🪙`, 'text-amber-500');
    } else {
      play('catch');
      spawnPopup(item.x, Math.max(30, item.y), `+${gained}`, 'text-emerald-500');
    }
    try {
      window.Telegram?.WebApp?.HapticFeedback?.impactOccurred?.('light');
    } catch (_) {}
  };

  const isFrozenNow = phase === 'playing' && performance.now() < frozenUntil;
  const isFever = phase === 'playing' && combo >= 3;
  const won = score >= targetScore;
  const stars = score >= targetScore * 2.5 ? 3 : score >= targetScore * 1.5 ? 2 : 1;

  return (
    <div className="space-y-3.5">
      {/* Top HUD */}
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={onExit}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-ink-soft hover:text-ink px-3 py-2 rounded-xl bg-surface border border-border shadow-sm"
        >
          <ArrowLeft size={14} /> {t('games.back')}
        </button>

        <div className="flex items-center gap-1.5">
          {[0, 1, 2].map((idx) => (
            <Heart
              key={idx}
              size={17}
              className={`transition-all ${
                idx < lives ? 'text-rose-500 fill-rose-500 scale-100' : 'text-ink-faint/30 scale-75'
              }`}
            />
          ))}
        </div>

        <div className="flex items-center gap-2 font-mono text-xs font-bold">
          <span className={`px-3 py-1.5 rounded-xl border shadow-sm ${won ? 'bg-success-soft text-success border-success/40' : 'bg-warning-soft text-warning border-warning/35'}`}>
            🦴 {score}/{targetScore}
          </span>
          <span className={`px-2.5 py-1.5 rounded-xl border shadow-sm ${timeLeft <= 5 && phase === 'playing' ? 'bg-danger-soft text-danger border-danger/40 animate-pulse' : 'bg-surface text-ink border-border'}`}>
            {timeLeft}s
          </span>
        </div>
      </div>

      {/* Live Progress + Combo Strip */}
      <div className="space-y-1.5">
        <div className="h-2 rounded-full bg-surface-soft border border-border overflow-hidden">
          <motion.div
            className={`h-full rounded-full ${won ? 'bg-gradient-to-r from-emerald-500 to-teal-400' : 'bg-gradient-to-r from-amber-500 to-orange-400'}`}
            animate={{ width: `${Math.min(100, (score / targetScore) * 100)}%` }}
            transition={{ duration: 0.18 }}
          />
        </div>
        <div className="flex items-center justify-between text-[10.5px] font-mono">
          <span className="text-ink-soft">
            {isFrozenNow ? (
              <span className="text-cyan-600 dark:text-cyan-300 font-bold flex items-center gap-1">
                <Snowflake size={12} /> FREEZE ACTIVE
              </span>
            ) : isFever ? (
              <span className="text-amber-600 dark:text-amber-400 font-bold flex items-center gap-1 animate-pulse">
                <Flame size={12} /> {combo}x COMBO · DOUBLE POINTS!
              </span>
            ) : (
              <span>{t('games.boneHint')}</span>
            )}
          </span>
          {won && <span className="text-success font-bold">TARGET HIT ✓</span>}
        </div>
      </div>

      {/* Arena */}
      <motion.div
        animate={shake ? { x: [-8, 8, -6, 6, -2, 2, 0] } : { x: 0 }}
        transition={{ duration: 0.3 }}
        style={{ height: ARENA_H }}
        className={`relative w-full rounded-[28px] overflow-hidden select-none touch-none border-2 shadow-lg transition-colors duration-300 ${
          flashRed
            ? 'border-rose-500 bg-rose-500/15'
            : isFrozenNow
            ? 'border-cyan-400 bg-gradient-to-b from-cyan-200/70 via-sky-100/80 to-white dark:from-cyan-950/90 dark:via-slate-900 dark:to-slate-950'
            : isFever
            ? 'border-amber-400 bg-gradient-to-b from-amber-200/70 via-orange-100/60 to-amber-50/70 dark:from-amber-950/60 dark:via-slate-900 dark:to-slate-950 shadow-[0_0_28px_rgba(245,158,11,0.35)]'
            : 'border-sky-300/60 bg-gradient-to-b from-sky-200/65 via-blue-50/75 to-emerald-50/70 dark:from-slate-800 dark:via-slate-900 dark:to-slate-950'
        }`}
      >
        {/* Decorative background clouds & ground */}
        <div className="absolute top-6 left-8 w-20 h-6 rounded-full bg-white/60 dark:bg-white/5 blur-[2px] pointer-events-none" />
        <div className="absolute top-14 right-10 w-24 h-7 rounded-full bg-white/55 dark:bg-white/5 blur-[2px] pointer-events-none" />
        <div className="absolute bottom-0 left-0 right-0 h-14 bg-gradient-to-t from-emerald-400/25 via-emerald-300/10 to-transparent dark:from-emerald-900/25 pointer-events-none" />

        {phase === 'countdown' && (
          <div className="absolute inset-0 flex flex-col items-center justify-center bg-black/15 backdrop-blur-[2px] z-20">
            <motion.div
              key={countdown}
              initial={{ scale: 0.4, opacity: 0 }}
              animate={{ scale: 1.15, opacity: 1 }}
              exit={{ scale: 1.5, opacity: 0 }}
              className="w-24 h-24 rounded-full bg-surface border-4 border-warning shadow-2xl flex items-center justify-center font-display text-5xl font-extrabold text-warning"
            >
              {countdown}
            </motion.div>
            <p className="mt-4 font-display text-sm font-bold text-ink bg-surface/90 px-4 py-1 rounded-full shadow">
              Get Ready!
            </p>
          </div>
        )}

        {phase === 'playing' && (
          <>
            {items.map((item) => (
              <button
                key={item.id}
                type="button"
                onPointerDown={(e) => handleTap(e, item)}
                style={{
                  left: `${item.x}%`,
                  top: `${item.y}px`,
                  transform: `translate(-50%, 0) rotate(${item.rot}deg)`,
                }}
                className={`absolute w-14 h-14 rounded-2xl flex items-center justify-center text-3xl shadow-lg border-2 active:scale-75 transition-transform cursor-pointer ${
                  item.type === 'bomb'
                    ? 'bg-gradient-to-br from-rose-500/25 to-red-600/20 border-rose-500/60'
                    : item.type === 'freeze'
                    ? 'bg-gradient-to-br from-cyan-400/30 to-sky-400/20 border-cyan-400/80 shadow-cyan-400/30'
                    : item.type === 'gold'
                    ? 'bg-gradient-to-br from-amber-300/45 to-yellow-400/30 border-amber-400 shadow-amber-400/40'
                    : 'bg-white/95 dark:bg-slate-800/95 border-white shadow-md'
                }`}
              >
                {item.emoji}
              </button>
            ))}

            {/* Floating Score Popups */}
            {popups.map((p) => (
              <motion.div
                key={p.id}
                initial={{ opacity: 1, y: 0, scale: 0.9 }}
                animate={{ opacity: 0, y: -42, scale: 1.25 }}
                transition={{ duration: 0.65, ease: 'easeOut' }}
                style={{ left: `${p.x}%`, top: `${p.y}px` }}
                className={`absolute -translate-x-1/2 font-display text-base font-extrabold pointer-events-none drop-shadow ${p.color}`}
              >
                {p.text}
              </motion.div>
            ))}
          </>
        )}

        {phase === 'ended' && (
          <div className="absolute inset-0 bg-surface/92 backdrop-blur-md flex flex-col items-center justify-center p-6 text-center space-y-4 z-20">
            <div className="flex items-center gap-1.5">
              {won ? (
                [1, 2, 3].map((s) => (
                  <Star
                    key={s}
                    size={28}
                    className={s <= stars ? 'text-amber-400 fill-amber-400 drop-shadow' : 'text-ink-faint/30'}
                  />
                ))
              ) : (
                <div className="w-16 h-16 rounded-2xl bg-surface-soft border border-border flex items-center justify-center text-3xl">
                  😅
                </div>
              )}
            </div>
            <div>
              <h3 className="font-display text-2xl font-extrabold text-ink">
                {won ? t('games.youWon') : lives <= 0 ? 'Out of Lives!' : t('games.tryAgainTitle')}
              </h3>
              <p className="text-xs text-ink-soft mt-1 font-mono">
                {t('games.scoreSummary', { score, target: targetScore })} · Best Combo: {bestCombo}x
              </p>
            </div>
            {won ? (
              <Button
                variant="emerald"
                className="w-full max-w-xs py-3.5 text-sm shadow-lg"
                onClick={() => onWin(scoreRef.current)}
              >
                <Sparkles size={16} /> {t('games.claim10DogsAd')}
              </Button>
            ) : (
              <Button variant="primary" className="w-full max-w-xs py-3" onClick={onExit}>
                {t('games.playAgain')}
              </Button>
            )}
          </div>
        )}
      </motion.div>
    </div>
  );
}

/* ── GAME 2: WHACK-A-DOG (3x3 ARCADE BONK BLITZ + COMBOS + HEARTS + FREEZE) ── */
function WhackDogGame({ targetScore = 10, onWin, onExit, muted, t }) {
  const DURATION = 20;
  const HOLE_COUNT = 9;

  const [phase, setPhase] = useState('countdown'); // countdown | playing | ended
  const [countdown, setCountdown] = useState(3);
  const [timeLeft, setTimeLeft] = useState(DURATION);
  const [score, setScore] = useState(0);
  const [lives, setLives] = useState(3);
  const [combo, setCombo] = useState(0);
  const [bestCombo, setBestCombo] = useState(0);
  const [frozenUntil, setFrozenUntil] = useState(0);
  const [shake, setShake] = useState(false);
  const [flashRed, setFlashRed] = useState(false);
  const [holes, setHoles] = useState(() => Array(HOLE_COUNT).fill(null));
  const [whackFx, setWhackFx] = useState({});

  const scoreRef = useRef(0);
  const comboRef = useRef(0);
  const livesRef = useRef(3);
  const frozenRef = useRef(0);
  const idRef = useRef(0);

  const play = (fn) => {
    if (!muted) sfxEngine[fn]?.();
  };

  // 3-2-1-GO countdown
  useEffect(() => {
    if (phase !== 'countdown') return;
    if (countdown > 0) play('tick');
    const id = setTimeout(() => {
      if (countdown <= 1) setPhase('playing');
      else setCountdown((c) => c - 1);
    }, 620);
    return () => clearTimeout(id);
  }, [phase, countdown]);

  // Timer
  useEffect(() => {
    if (phase !== 'playing') return;
    const iv = setInterval(() => {
      setTimeLeft((prev) => {
        if (prev <= 1) {
          setPhase('ended');
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(iv);
  }, [phase]);

  // Pop-up spawner
  useEffect(() => {
    if (phase !== 'playing') return;
    let alive = true;

    const spawn = () => {
      if (!alive) return;
      const isFrozen = performance.now() < frozenRef.current;
      const holeIdx = Math.floor(Math.random() * HOLE_COUNT);
      const r = Math.random();
      let type = 'pup';
      if (r < 0.22) type = 'bomb';
      else if (r < 0.30) type = 'freeze';
      else if (r < 0.50) type = 'king';

      const uid = ++idRef.current;
      const stayMs = isFrozen ? 1500 : type === 'king' ? 880 : 1050;
      const emoji =
        type === 'bomb' ? '💣' : type === 'freeze' ? '❄️' : type === 'king' ? '👑' : '🐶';

      setHoles((prev) => {
        if (prev[holeIdx]) return prev;
        const copy = [...prev];
        copy[holeIdx] = { uid, type, emoji };
        return copy;
      });

      setTimeout(() => {
        if (!alive) return;
        setHoles((prev) => {
          if (prev[holeIdx]?.uid !== uid) return prev;
          const copy = [...prev];
          copy[holeIdx] = null;
          return copy;
        });
      }, stayMs);

      const nextDelay = isFrozen ? 720 : Math.max(360, 620 - scoreRef.current * 10);
      timerId = setTimeout(spawn, nextDelay);
    };

    let timerId = setTimeout(spawn, 220);
    return () => {
      alive = false;
      clearTimeout(timerId);
    };
  }, [phase]);

  // Victory sound once ended
  useEffect(() => {
    if (phase === 'ended' && scoreRef.current >= targetScore) {
      play('win');
      triggerConfetti({ particleCount: 95, spread: 75, origin: { y: 0.6 } });
    }
  }, [phase, targetScore]);

  const showHoleFx = (idx, text, color) => {
    const fxId = ++idRef.current;
    setWhackFx((prev) => ({ ...prev, [idx]: { id: fxId, text, color } }));
    setTimeout(() => {
      setWhackFx((prev) => {
        if (prev[idx]?.id !== fxId) return prev;
        const copy = { ...prev };
        delete copy[idx];
        return copy;
      });
    }, 520);
  };

  const handleBonk = (e, idx) => {
    e.preventDefault();
    if (phase !== 'playing') return;
    const target = holes[idx];
    if (!target) return;

    // Immediately clear hole so same target cannot be double-tapped
    setHoles((prev) => {
      const copy = [...prev];
      copy[idx] = null;
      return copy;
    });

    if (target.type === 'bomb') {
      play('bomb');
      try {
        window.Telegram?.WebApp?.HapticFeedback?.notificationOccurred?.('error');
      } catch (_) {}
      comboRef.current = 0;
      setCombo(0);
      livesRef.current = Math.max(0, livesRef.current - 1);
      setLives(livesRef.current);
      setShake(true);
      setFlashRed(true);
      setTimeout(() => setShake(false), 320);
      setTimeout(() => setFlashRed(false), 260);
      showHoleFx(idx, 'BOOM!', 'text-rose-500');
      if (livesRef.current <= 0) setPhase('ended');
      return;
    }

    if (target.type === 'freeze') {
      play('freeze');
      try {
        window.Telegram?.WebApp?.HapticFeedback?.impactOccurred?.('medium');
      } catch (_) {}
      const until = performance.now() + 3200;
      frozenRef.current = until;
      setFrozenUntil(until);
      showHoleFx(idx, 'SLOW ❄️', 'text-cyan-500');
      return;
    }

    const nextCombo = comboRef.current + 1;
    comboRef.current = nextCombo;
    setCombo(nextCombo);
    setBestCombo((b) => Math.max(b, nextCombo));

    const mult = nextCombo >= 3 ? 2 : 1;
    const basePts = target.type === 'king' ? 2 : 1;
    const gained = basePts * mult;
    scoreRef.current += gained;
    setScore(scoreRef.current);

    if (nextCombo >= 3) {
      play('combo');
      showHoleFx(idx, `+${gained} 🔥`, 'text-amber-500');
    } else if (target.type === 'king') {
      play('coin');
      showHoleFx(idx, `+${gained} 👑`, 'text-amber-500');
    } else {
      play('catch');
      showHoleFx(idx, `+${gained}`, 'text-emerald-500');
    }
    try {
      window.Telegram?.WebApp?.HapticFeedback?.impactOccurred?.('light');
    } catch (_) {}
  };

  const isFrozenNow = phase === 'playing' && performance.now() < frozenUntil;
  const isFever = phase === 'playing' && combo >= 3;
  const won = score >= targetScore;
  const stars = score >= targetScore * 2.2 ? 3 : score >= targetScore * 1.4 ? 2 : 1;

  return (
    <div className="space-y-3.5">
      {/* Top HUD */}
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={onExit}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-ink-soft hover:text-ink px-3 py-2 rounded-xl bg-surface border border-border shadow-sm"
        >
          <ArrowLeft size={14} /> {t('games.back')}
        </button>

        <div className="flex items-center gap-1.5">
          {[0, 1, 2].map((idx) => (
            <Heart
              key={idx}
              size={17}
              className={`transition-all ${
                idx < lives ? 'text-rose-500 fill-rose-500 scale-100' : 'text-ink-faint/30 scale-75'
              }`}
            />
          ))}
        </div>

        <div className="flex items-center gap-2 font-mono text-xs font-bold">
          <span className={`px-3 py-1.5 rounded-xl border shadow-sm ${won ? 'bg-success-soft text-success border-success/40' : 'bg-warning-soft text-warning border-warning/35'}`}>
            🐶 {score}/{targetScore}
          </span>
          <span className={`px-2.5 py-1.5 rounded-xl border shadow-sm ${timeLeft <= 5 && phase === 'playing' ? 'bg-danger-soft text-danger border-danger/40 animate-pulse' : 'bg-surface text-ink border-border'}`}>
            {timeLeft}s
          </span>
        </div>
      </div>

      {/* Progress + Combo */}
      <div className="space-y-1.5">
        <div className="h-2 rounded-full bg-surface-soft border border-border overflow-hidden">
          <motion.div
            className={`h-full rounded-full ${won ? 'bg-gradient-to-r from-emerald-500 to-teal-400' : 'bg-gradient-to-r from-emerald-400 to-amber-400'}`}
            animate={{ width: `${Math.min(100, (score / targetScore) * 100)}%` }}
            transition={{ duration: 0.18 }}
          />
        </div>
        <div className="flex items-center justify-between text-[10.5px] font-mono">
          <span className="text-ink-soft">
            {isFrozenNow ? (
              <span className="text-cyan-600 dark:text-cyan-300 font-bold flex items-center gap-1">
                <Snowflake size={12} /> SLOW MOTION ACTIVE
              </span>
            ) : isFever ? (
              <span className="text-amber-600 dark:text-amber-400 font-bold flex items-center gap-1 animate-pulse">
                <Flame size={12} /> {combo}x COMBO · DOUBLE POINTS!
              </span>
            ) : (
              <span>{t('games.whackHint')}</span>
            )}
          </span>
          {won && <span className="text-success font-bold">TARGET HIT ✓</span>}
        </div>
      </div>

      {/* 3x3 Meadow Arena */}
      <motion.div
        animate={shake ? { x: [-8, 8, -6, 6, -2, 2, 0] } : { x: 0 }}
        transition={{ duration: 0.3 }}
        className={`relative rounded-[28px] p-4 border-2 shadow-lg overflow-hidden select-none touch-none transition-colors ${
          flashRed
            ? 'border-rose-500 bg-rose-500/15'
            : isFrozenNow
            ? 'border-cyan-400 bg-gradient-to-b from-cyan-100/80 to-sky-200/70 dark:from-cyan-950 dark:to-slate-900'
            : isFever
            ? 'border-amber-400 bg-gradient-to-b from-amber-100/80 to-emerald-100/80 dark:from-amber-950/60 dark:to-slate-900 shadow-[0_0_28px_rgba(245,158,11,0.35)]'
            : 'border-emerald-400/60 bg-gradient-to-b from-emerald-100/85 via-lime-50/80 to-emerald-200/70 dark:from-emerald-950/70 dark:via-slate-900 dark:to-slate-950'
        }`}
      >
        <div className="grid grid-cols-3 gap-3 relative z-10">
          {holes.map((hole, idx) => (
            <button
              key={idx}
              type="button"
              onPointerDown={(e) => handleBonk(e, idx)}
              className="relative aspect-square rounded-2xl bg-gradient-to-b from-amber-900/20 to-amber-950/45 dark:from-slate-800 dark:to-black/70 border-2 border-emerald-700/20 dark:border-slate-700 shadow-inner flex items-end justify-center pb-2 overflow-hidden active:scale-95 transition-transform"
            >
              {/* Burrow rim */}
              <div className="absolute bottom-1.5 w-4/5 h-4 rounded-full bg-black/35 blur-[1px]" />

              <AnimatePresence>
                {hole && (
                  <motion.div
                    key={hole.uid}
                    initial={{ y: 55, scale: 0.5, opacity: 0 }}
                    animate={{ y: -8, scale: 1, opacity: 1 }}
                    exit={{ y: 55, scale: 0.5, opacity: 0 }}
                    transition={{ type: 'spring', stiffness: 460, damping: 22 }}
                    className={`relative z-10 w-16 h-16 rounded-2xl flex items-center justify-center text-4xl shadow-xl border-2 ${
                      hole.type === 'bomb'
                        ? 'bg-gradient-to-br from-rose-500/35 to-red-600/25 border-rose-500/70'
                        : hole.type === 'freeze'
                        ? 'bg-gradient-to-br from-cyan-400/40 to-sky-400/25 border-cyan-400'
                        : hole.type === 'king'
                        ? 'bg-gradient-to-br from-amber-300/60 to-yellow-400/35 border-amber-400'
                        : 'bg-white/95 dark:bg-slate-800 border-white'
                    }`}
                  >
                    {hole.emoji}
                  </motion.div>
                )}
              </AnimatePresence>

              {whackFx[idx] && (
                <motion.span
                  key={whackFx[idx].id}
                  initial={{ opacity: 1, y: 0, scale: 0.85 }}
                  animate={{ opacity: 0, y: -42, scale: 1.25 }}
                  transition={{ duration: 0.5 }}
                  className={`absolute top-2 font-display text-sm font-extrabold pointer-events-none drop-shadow z-20 ${whackFx[idx].color}`}
                >
                  {whackFx[idx].text}
                </motion.span>
              )}
            </button>
          ))}
        </div>

        {phase === 'countdown' && (
          <div className="absolute inset-0 flex flex-col items-center justify-center bg-black/20 backdrop-blur-[2px] z-20">
            <motion.div
              key={countdown}
              initial={{ scale: 0.4, opacity: 0 }}
              animate={{ scale: 1.15, opacity: 1 }}
              className="w-24 h-24 rounded-full bg-surface border-4 border-success shadow-2xl flex items-center justify-center font-display text-5xl font-extrabold text-success"
            >
              {countdown}
            </motion.div>
            <p className="mt-4 font-display text-sm font-bold text-ink bg-surface/90 px-4 py-1 rounded-full shadow">
              Get Ready!
            </p>
          </div>
        )}

        {phase === 'ended' && (
          <div className="absolute inset-0 bg-surface/92 backdrop-blur-md flex flex-col items-center justify-center p-6 text-center space-y-4 z-20">
            <div className="flex items-center gap-1.5">
              {won ? (
                [1, 2, 3].map((s) => (
                  <Star
                    key={s}
                    size={28}
                    className={s <= stars ? 'text-amber-400 fill-amber-400 drop-shadow' : 'text-ink-faint/30'}
                  />
                ))
              ) : (
                <div className="w-16 h-16 rounded-2xl bg-surface-soft border border-border flex items-center justify-center text-3xl">
                  😅
                </div>
              )}
            </div>
            <div>
              <h3 className="font-display text-2xl font-extrabold text-ink">
                {won ? t('games.youWon') : lives <= 0 ? 'Out of Lives!' : t('games.tryAgainTitle')}
              </h3>
              <p className="text-xs text-ink-soft mt-1 font-mono">
                {t('games.scoreSummary', { score, target: targetScore })} · Best Combo: {bestCombo}x
              </p>
            </div>
            {won ? (
              <Button
                variant="emerald"
                className="w-full max-w-xs py-3.5 text-sm shadow-lg"
                onClick={() => onWin(scoreRef.current)}
              >
                <Sparkles size={16} /> {t('games.claim10DogsAd')}
              </Button>
            ) : (
              <Button variant="primary" className="w-full max-w-xs py-3" onClick={onExit}>
                {t('games.playAgain')}
              </Button>
            )}
          </div>
        )}
      </motion.div>
    </div>
  );
}

/* ── MAIN GAMES HUB PAGE ── */
export default function Games({ user, refreshUser, autoOpenCrash = false, onConsumedAutoOpenCrash }) {
  const { showToast } = useToast();
  const { t } = useTranslation();
  const telegramId = user?.telegram_id || window.Telegram?.WebApp?.initDataUnsafe?.user?.id;

  const [overview, setOverview] = useState(null);
  const [loading, setLoading] = useState(true);
  const [activeGame, setActiveGame] = useState(autoOpenCrash ? { key: 'crash_moon' } : null);
  const [startingKey, setStartingKey] = useState(null);
  const [claiming, setClaiming] = useState(false);
  const [pendingClaim, setPendingClaim] = useState(null); // { token, score, gameKey } preserves won round if ad fails!
  const [muted, setMuted] = useState(false);
  const [, setTick] = useState(0);
  const claimLockRef = useRef(false);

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
    if (autoOpenCrash) {
      setActiveGame({ key: 'crash_moon' });
      onConsumedAutoOpenCrash?.();
    }
  }, [autoOpenCrash, onConsumedAutoOpenCrash]);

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
        targetScore: data.target_score || (gameKey === 'bone_catch' ? 8 : 10),
        rewardPerWin: data.reward_per_win || (gameKey === 'sky_dash' ? 20 : 10),
      });
    } catch {
      showToast('Connection error starting game.', 'error');
    } finally {
      setStartingKey(null);
    }
  };

  const executeAdAndClaim = async (token, score, gameKey) => {
    if (claimLockRef.current || claiming) return;
    claimLockRef.current = true;
    setPendingClaim({ token, score, gameKey });
    setClaiming(true);
    try {
      const adResult = await showRewardedAd('main');
      if (!adResult || adResult.success !== true) {
        showToast(adResult?.error || t('games.adRequired'), 'error');
        return; // Keep pendingClaim so user can retry the ad without replaying the won round!
      }

      const { data, error } = await claimGameReward(telegramId, token, score, true);
      if (error || !data?.success) {
        showToast(error || data?.error || 'Could not claim reward.', 'error');
        // Clear pendingClaim only if backend says already claimed / expired / limit reached
        if (error && /already claimed|expired|limit reached/i.test(error)) {
          setPendingClaim(null);
          setActiveGame(null);
          await loadOverview(true);
        }
        return;
      }

      triggerConfetti({ particleCount: 120, spread: 85, origin: { y: 0.6 } });
      showToast(data.message || '+10 DOGS!', 'success');
      setPendingClaim(null);
      setActiveGame(null);
      await loadOverview(true);
      refreshUser?.();
    } catch {
      showToast('Network error claiming reward.', 'error');
    } finally {
      setClaiming(false);
      claimLockRef.current = false;
    }
  };

  const handleWinAndClaim = async (score) => {
    if (!activeGame) return;
    await executeAdAndClaim(activeGame.token, score, activeGame.key);
  };

  const totalEarned = Number(overview?.total_earned_today ?? 0);
  const totalCap = Number(overview?.total_daily_cap ?? 100);
  const totalPct = Math.min(100, Math.round((totalEarned / totalCap) * 100));

  const findGame = (key, fallbackReward = 10, fallbackCap = 30) =>
    overview?.games?.find((g) => g.game_key === key) || {
      game_key: key,
      reward_per_win: fallbackReward,
      daily_cap: fallbackCap,
      earned_today: 0,
      remaining_today: fallbackCap,
      wins_today: 0,
      can_play: true,
      resets_at: null,
    };

  const boneGame = findGame('bone_catch', 10, 30);
  const whackGame = findGame('whack_dog', 10, 30);
  const skyGame = findGame('sky_dash', 20, 40);

  const renderPips = (wins, maxWins = 3) => (
    <div className="flex items-center gap-1">
      {Array.from({ length: maxWins }).map((_, i) => (
        <span
          key={i}
          className={`w-2.5 h-2.5 rounded-full transition-colors ${
            i < wins ? 'bg-success' : 'bg-surface-soft border border-border-strong'
          }`}
        />
      ))}
    </div>
  );

  if (loading && !overview) {
    return (
      <div className="p-4 md:p-6 space-y-4">
        <div className="h-28 bg-surface border border-border rounded-3xl skeleton-pulse" />
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="h-64 bg-surface border border-border rounded-3xl skeleton-pulse" />
          <div className="h-64 bg-surface border border-border rounded-3xl skeleton-pulse" />
        </div>
      </div>
    );
  }

  return (
    <div className="p-4 md:p-6 space-y-5 pb-24 md:pb-10">
      {/* Header */}
      <div className="flex items-start justify-between gap-3">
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
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setMuted((m) => !m)}
            className="p-2.5 rounded-xl bg-surface border border-border text-ink-soft hover:text-ink transition-colors shadow-sm"
            title={muted ? 'Unmute Sound' : 'Mute Sound'}
          >
            {muted ? <VolumeX size={16} /> : <Volume2 size={16} />}
          </button>
          <button
            type="button"
            onClick={() => loadOverview(false)}
            className="p-2.5 rounded-xl bg-surface border border-border text-ink-soft hover:text-ink transition-colors shadow-sm"
            title="Refresh"
          >
            <RefreshCw size={15} />
          </button>
        </div>
      </div>

      {/* Daily Arcade Progress Banner */}
      <Card padding="p-4 sm:p-5" className="bg-gradient-to-r from-amber-500/15 via-surface to-brand/15 border-warning/30 space-y-2.5 rounded-3xl shadow-soft">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-warning-soft border border-warning/30 flex items-center justify-center text-warning">
              <Trophy size={18} />
            </div>
            <div>
              <span className="text-xs font-bold text-ink block">{t('games.dailyProgress')}</span>
              <span className="text-[10.5px] font-mono text-ink-soft">3 Arcade Games · Up to 100 DOGS / day</span>
            </div>
          </div>
          <span className="font-mono text-base font-extrabold text-ink tabular-nums">
            {totalEarned}/{totalCap} <span className="text-xs text-warning">DOGS</span>
          </span>
        </div>
        <div className="h-2.5 rounded-full bg-surface-soft border border-border overflow-hidden">
          <div
            className="h-full bg-gradient-to-r from-warning via-brand to-success transition-all duration-500 rounded-full"
            style={{ width: `${totalPct}%` }}
          />
        </div>
      </Card>

      {/* Active Game Screen OR Rich Arcade Hub Grid */}
      <AnimatePresence mode="wait">
        {claiming ? (
          <motion.div
            key="claiming"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            className="py-14 flex flex-col items-center justify-center gap-3 text-center"
          >
            <Loader2 size={30} className="animate-spin text-brand-ink" />
            <p className="text-sm font-semibold text-ink">{t('games.verifyingReward')}</p>
          </motion.div>
        ) : pendingClaim ? (
          <motion.div key="retry-claim" initial={{ opacity: 0, scale: 0.96 }} animate={{ opacity: 1, scale: 1 }}>
            <Card padding="p-6" className="text-center space-y-4 rounded-3xl border-success/40">
              <div className="w-16 h-16 rounded-2xl bg-success-soft border border-success/30 flex items-center justify-center text-3xl mx-auto">
                🎉
              </div>
              <div>
                <h3 className="font-display text-xl font-bold text-ink">{t('games.youWon')}</h3>
                <p className="text-xs text-ink-soft mt-1">{t('games.adRequired')}</p>
              </div>
              <div className="flex flex-col gap-2 max-w-xs mx-auto">
                <Button
                  variant="emerald"
                  className="w-full py-3.5"
                  onClick={() => executeAdAndClaim(pendingClaim.token, pendingClaim.score, pendingClaim.gameKey)}
                >
                  <Sparkles size={15} /> {t('games.claim10DogsAd')}
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    setPendingClaim(null);
                    setActiveGame(null);
                  }}
                >
                  {t('games.back')}
                </Button>
              </div>
            </Card>
          </motion.div>
        ) : activeGame?.key === 'crash_moon' ? (
          <motion.div key="crash" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}>
            <CrashGame
              telegramId={telegramId}
              onExit={() => {
                setActiveGame(null);
                loadOverview(true);
              }}
              refreshUser={refreshUser}
              muted={muted}
            />
          </motion.div>
        ) : activeGame?.key === 'bone_catch' ? (
          <motion.div key="bone" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}>
            <BoneCatchGame
              targetScore={activeGame.targetScore}
              onWin={handleWinAndClaim}
              onExit={() => setActiveGame(null)}
              muted={muted}
              t={t}
            />
          </motion.div>
        ) : activeGame?.key === 'whack_dog' ? (
          <motion.div key="whack" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}>
            <WhackDogGame
              targetScore={activeGame.targetScore}
              onWin={handleWinAndClaim}
              onExit={() => setActiveGame(null)}
              muted={muted}
              t={t}
            />
          </motion.div>
        ) : activeGame?.key === 'sky_dash' ? (
          <motion.div key="sky" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}>
            <SkyDashGame
              targetScore={activeGame.targetScore || 10}
              rewardPerWin={activeGame.rewardPerWin || 20}
              onWin={handleWinAndClaim}
              onExit={() => setActiveGame(null)}
              muted={muted}
            />
          </motion.div>
        ) : (
          <motion.div
            key="grid"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            className="grid grid-cols-1 sm:grid-cols-2 gap-4"
          >
            {/* Featured Crash Game: To The Moon */}
            <div className="sm:col-span-2 rounded-3xl bg-gradient-to-br from-amber-500/20 via-surface to-purple-500/15 border border-warning/50 p-5 shadow-soft flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="space-y-1.5">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="px-2.5 py-0.5 rounded-full bg-warning text-black font-mono text-[10px] font-extrabold uppercase">
                    🔥 NEW · LIVE
                  </span>
                  <span className="font-mono text-[11px] font-bold text-success">
                    Min 0.1 GRAM · Live Rocket
                  </span>
                </div>
                <h3 className="font-display text-xl font-black text-ink flex items-center gap-2">
                  🚀 To The Moon (Crash)
                </h3>
                <p className="text-xs text-ink-soft leading-relaxed max-w-xl">
                  Deposit &amp; bet GRAM (min 0.1 GRAM), watch the rocket climb from 1.00x, and cash out before it crashes!
                </p>
              </div>
              <Button
                variant="primary"
                onClick={() => setActiveGame({ key: 'crash_moon' })}
                className="shrink-0 py-3 px-6 font-black shadow-lg"
              >
                <Play size={15} className="fill-current" /> Play Crash
              </Button>
            </div>

            {/* Game 1 Card: Catch the Bone */}
            <div className="rounded-3xl bg-surface border border-warning/40 overflow-hidden shadow-soft flex flex-col justify-between">
              <div className="relative h-40 w-full bg-gradient-to-br from-sky-200 to-amber-100 overflow-hidden">
                <img
                  src="/games/bone-catch.jpg"
                  alt="Catch the Bone"
                  className="w-full h-full object-cover"
                />
                <div className="absolute top-3 left-3 px-2.5 py-1 rounded-full bg-black/65 backdrop-blur-md text-white font-mono text-[10px] font-bold">
                  +10 DOGS / win
                </div>
                <div className="absolute top-3 right-3 px-2.5 py-1 rounded-full bg-warning text-black font-mono text-[10px] font-extrabold">
                  30/DAY
                </div>
              </div>
              <div className="p-4 sm:p-5 space-y-3.5 flex-1 flex flex-col justify-between">
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="font-display text-lg font-bold text-ink">{t('games.boneTitle')}</h3>
                    {renderPips(boneGame.wins_today)}
                  </div>
                  <p className="text-xs text-ink-soft mt-1 leading-relaxed">{t('games.boneDesc')}</p>
                </div>
                <div className="space-y-2">
                  <div className="flex justify-between text-[11px] font-mono text-ink-soft">
                    <span>{t('games.todayCap')}</span>
                    <span className="font-bold text-ink">
                      {boneGame.earned_today}/{boneGame.daily_cap} DOGS
                    </span>
                  </div>
                  {boneGame.can_play ? (
                    <Button
                      variant="primary"
                      className="w-full py-3 font-bold shadow-md"
                      onClick={() => handleStart('bone_catch')}
                      disabled={startingKey === 'bone_catch'}
                    >
                      {startingKey === 'bone_catch' ? (
                        <Loader2 size={15} className="animate-spin" />
                      ) : (
                        <>
                          <Play size={15} className="fill-current" /> {t('games.playNow')}
                        </>
                      )}
                    </Button>
                  ) : (
                    <div className="w-full py-2.5 px-3 rounded-xl bg-surface-soft border border-border text-center font-mono text-xs text-ink-soft">
                      <CheckCircle2 size={13} className="inline mr-1 text-success" />
                      {boneGame.resets_at ? t('games.resetsIn', { time: formatResetCountdown(boneGame.resets_at) }) : t('games.dailyDone')}
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Game 2 Card: Whack-a-Dog */}
            <div className="rounded-3xl bg-surface border border-success/40 overflow-hidden shadow-soft flex flex-col justify-between">
              <div className="relative h-40 w-full bg-gradient-to-br from-emerald-200 to-lime-100 overflow-hidden">
                <img
                  src="/games/memory-match.jpg"
                  alt="Whack-a-Dog"
                  className="w-full h-full object-cover"
                />
                <div className="absolute top-3 left-3 px-2.5 py-1 rounded-full bg-black/65 backdrop-blur-md text-white font-mono text-[10px] font-bold">
                  +10 DOGS / win
                </div>
                <div className="absolute top-3 right-3 px-2.5 py-1 rounded-full bg-success text-white font-mono text-[10px] font-extrabold">
                  30/DAY
                </div>
              </div>
              <div className="p-4 sm:p-5 space-y-3.5 flex-1 flex flex-col justify-between">
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="font-display text-lg font-bold text-ink">{t('games.whackTitle')}</h3>
                    {renderPips(whackGame.wins_today)}
                  </div>
                  <p className="text-xs text-ink-soft mt-1 leading-relaxed">{t('games.whackDesc')}</p>
                </div>
                <div className="space-y-2">
                  <div className="flex justify-between text-[11px] font-mono text-ink-soft">
                    <span>{t('games.todayCap')}</span>
                    <span className="font-bold text-ink">
                      {whackGame.earned_today}/{whackGame.daily_cap} DOGS
                    </span>
                  </div>
                  {whackGame.can_play ? (
                    <Button
                      variant="emerald"
                      className="w-full py-3 font-bold shadow-md"
                      onClick={() => handleStart('whack_dog')}
                      disabled={startingKey === 'whack_dog'}
                    >
                      {startingKey === 'whack_dog' ? (
                        <Loader2 size={15} className="animate-spin" />
                      ) : (
                        <>
                          <Play size={15} className="fill-current" /> {t('games.playNow')}
                        </>
                      )}
                    </Button>
                  ) : (
                    <div className="w-full py-2.5 px-3 rounded-xl bg-surface-soft border border-border text-center font-mono text-xs text-ink-soft">
                      <CheckCircle2 size={13} className="inline mr-1 text-success" />
                      {whackGame.resets_at ? t('games.resetsIn', { time: formatResetCountdown(whackGame.resets_at) }) : t('games.dailyDone')}
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Game 3 Card (NEW · HARD): Sky Dog Dash */}
            <div className="sm:col-span-2 rounded-3xl bg-gradient-to-br from-[#090b1a] via-[#101531] to-[#1a1140] border-2 border-cyan-500/50 overflow-hidden shadow-lg p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 text-white">
              <div className="space-y-2">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="px-2.5 py-0.5 rounded-full bg-cyan-400 text-black font-mono text-[10px] font-extrabold uppercase">
                    ⚡ NEW · HARD MODE
                  </span>
                  <span className="px-2.5 py-0.5 rounded-full bg-warning text-black font-mono text-[10px] font-extrabold">
                    +20 DOGS / win · 40/DAY
                  </span>
                  {renderPips(skyGame.wins_today, 2)}
                </div>
                <h3 className="font-display text-xl font-black text-white flex items-center gap-2">
                  🚀 Sky Dog Dash
                </h3>
                <p className="text-xs text-cyan-100/80 leading-relaxed max-w-xl">
                  One-tap cyber flyer! Thread moving neon laser gates, dodge red plasma orbs, and grab golden coins (+2). Sudden death — reach 10 pts to win +20 DOGS!
                </p>
                <div className="text-[11px] font-mono text-cyan-300">
                  Earned today: <strong className="text-white">{skyGame.earned_today}/{skyGame.daily_cap} DOGS</strong>
                </div>
              </div>
              <div className="shrink-0 sm:min-w-[180px]">
                {skyGame.can_play ? (
                  <Button
                    variant="primary"
                    className="w-full py-3 px-6 font-black shadow-lg bg-cyan-400 hover:bg-cyan-300 text-black"
                    onClick={() => handleStart('sky_dash')}
                    disabled={startingKey === 'sky_dash'}
                  >
                    {startingKey === 'sky_dash' ? (
                      <Loader2 size={15} className="animate-spin" />
                    ) : (
                      <>
                        <Play size={15} className="fill-current" /> Play Hard Mode
                      </>
                    )}
                  </Button>
                ) : (
                  <div className="w-full py-2.5 px-3 rounded-xl bg-white/10 border border-white/20 text-center font-mono text-xs text-cyan-200">
                    <CheckCircle2 size={13} className="inline mr-1 text-emerald-400" />
                    {skyGame.resets_at ? t('games.resetsIn', { time: formatResetCountdown(skyGame.resets_at) }) : t('games.dailyDone')}
                  </div>
                )}
              </div>
            </div>

            {/* Coming Soon Cards */}
            <Card padding="p-5" className="opacity-75 space-y-3 flex flex-col justify-between border-dashed rounded-3xl">
              <div className="flex items-start justify-between gap-3">
                <div className="w-11 h-11 rounded-2xl bg-surface-soft border border-border flex items-center justify-center text-ink-soft">
                  <Zap size={20} />
                </div>
                <span className="font-mono text-[10px] font-bold px-2.5 py-1 rounded-full bg-surface-soft text-ink-soft border border-border">
                  <Lock size={10} className="inline mr-1" /> {t('plans.comingSoon')}
                </span>
              </div>
              <div>
                <h3 className="font-display text-base font-bold text-ink">{t('games.quizTitle')}</h3>
                <p className="text-xs text-ink-soft mt-1">{t('games.quizDesc')}</p>
              </div>
            </Card>

            <Card padding="p-5" className="opacity-75 space-y-3 flex flex-col justify-between border-dashed rounded-3xl">
              <div className="flex items-start justify-between gap-3">
                <div className="w-11 h-11 rounded-2xl bg-surface-soft border border-border flex items-center justify-center text-ink-soft">
                  <Gift size={20} />
                </div>
                <span className="font-mono text-[10px] font-bold px-2.5 py-1 rounded-full bg-surface-soft text-ink-soft border border-border">
                  <Lock size={10} className="inline mr-1" /> {t('plans.comingSoon')}
                </span>
              </div>
              <div>
                <h3 className="font-display text-base font-bold text-ink">{t('games.vaultTitle')}</h3>
                <p className="text-xs text-ink-soft mt-1">{t('games.vaultDesc')}</p>
              </div>
            </Card>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
