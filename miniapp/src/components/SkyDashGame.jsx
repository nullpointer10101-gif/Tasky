import React, { useEffect, useRef, useState, useCallback } from 'react';
import { motion } from 'framer-motion';
import { ArrowLeft, Sparkles, Trophy, Flame, RotateCcw } from 'lucide-react';
import Button from './Button';
import triggerConfetti from '../confetti';

const CANVAS_W = 360;
const CANVAS_H = 440;
const GROUND_H = 38;
const PLAY_H = CANVAS_H - GROUND_H;
const PLAYER_X = 92;
const PLAYER_R = 16;
const GRAVITY = 1120;
const JUMP_V = -375;
const PIPE_W = 54;
const BEST_KEY = 'tasky_sky_dash_best_v1';

function createTonePlayer() {
  let ctx = null;
  const getCtx = () => {
    if (!ctx && typeof window !== 'undefined') {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC) ctx = new AC();
    }
    if (ctx && ctx.state === 'suspended') ctx.resume().catch(() => {});
    return ctx;
  };
  const play = (freq, dur = 0.08, type = 'sine', vol = 0.08, slideTo = null) => {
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
    flap: () => play(340, 0.075, 'triangle', 0.07, 560),
    gate: () => play(660, 0.08, 'sine', 0.09, 880),
    coin: () => {
      play(880, 0.06, 'sine', 0.09);
      setTimeout(() => play(1240, 0.11, 'sine', 0.09), 50);
    },
    crash: () => play(150, 0.28, 'sawtooth', 0.11, 42),
    win: () => {
      [523, 659, 784, 1046].forEach((f, i) => setTimeout(() => play(f, 0.16, 'triangle', 0.1), i * 80));
    },
  };
}

const dashSfx = createTonePlayer();

export default function SkyDashGame({ targetScore = 10, onWin, onExit, muted = false, rewardPerWin = 20 }) {
  const canvasRef = useRef(null);
  const rafRef = useRef(null);

  const [phase, setPhase] = useState('ready'); // ready | playing | ended
  const [score, setScore] = useState(0);
  const [best, setBest] = useState(() => {
    try {
      return parseInt(localStorage.getItem(BEST_KEY) || '0', 10) || 0;
    } catch {
      return 0;
    }
  });
  const [targetHit, setTargetHit] = useState(false);

  const stateRef = useRef(null);

  const sfx = useCallback((name) => {
    if (!muted) dashSfx[name]?.();
  }, [muted]);

  const initWorld = useCallback(() => {
    const stars = Array.from({ length: 42 }, () => ({
      x: Math.random() * CANVAS_W,
      y: Math.random() * PLAY_H,
      r: 0.8 + Math.random() * 1.8,
      spd: 14 + Math.random() * 38,
      alpha: 0.35 + Math.random() * 0.65,
    }));
    stateRef.current = {
      phase: 'ready',
      py: PLAY_H * 0.44,
      vy: 0,
      score: 0,
      gatesPassed: 0,
      pipes: [],
      particles: [],
      popups: [],
      stars,
      spawnTimer: 0.4,
      gridOffset: 0,
      shakeTime: 0,
      lastTime: 0,
      time: 0,
      hitTargetAnnounced: false,
    };
    setScore(0);
    setTargetHit(false);
    setPhase('ready');
  }, []);

  useEffect(() => {
    initWorld();
  }, [initWorld]);

  const spawnParticles = (x, y, color, count = 14, speed = 150) => {
    const s = stateRef.current;
    if (!s) return;
    for (let i = 0; i < count; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = (0.3 + Math.random() * 0.8) * speed;
      s.particles.push({
        x,
        y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd,
        life: 0.4 + Math.random() * 0.35,
        maxLife: 0.75,
        color,
        r: 2 + Math.random() * 3.5,
      });
    }
  };

  const spawnPopup = (x, y, text, color = '#fbbf24') => {
    const s = stateRef.current;
    if (!s) return;
    s.popups.push({ x, y, text, color, life: 0.75, maxLife: 0.75 });
  };

  const finishRound = useCallback((finalScore) => {
    const s = stateRef.current;
    if (!s || s.phase === 'ended') return;
    s.phase = 'ended';
    s.shakeTime = 0.35;
    spawnParticles(PLAYER_X, s.py, '#f43f5e', 24, 210);
    spawnParticles(PLAYER_X, s.py, '#fbbf24', 12, 160);
    sfx('crash');
    try {
      window.Telegram?.WebApp?.HapticFeedback?.notificationOccurred?.(finalScore >= targetScore ? 'success' : 'error');
    } catch (_) {}
    if (finalScore > best) {
      setBest(finalScore);
      try {
        localStorage.setItem(BEST_KEY, String(finalScore));
      } catch (_) {}
    }
    if (finalScore >= targetScore) {
      setTimeout(() => {
        sfx('win');
        triggerConfetti({ particleCount: 100, spread: 80, origin: { y: 0.6 } });
      }, 220);
    }
    setScore(finalScore);
    setPhase('ended');
  }, [best, sfx, targetScore]);

  const handleBoost = useCallback((e) => {
    if (e) {
      e.preventDefault();
      e.stopPropagation();
    }
    const s = stateRef.current;
    if (!s || s.phase === 'ended') return;

    if (s.phase === 'ready') {
      s.phase = 'playing';
      s.lastTime = performance.now();
      setPhase('playing');
    }

    s.vy = JUMP_V;
    sfx('flap');
    spawnParticles(PLAYER_X - 10, s.py + 8, '#38bdf8', 7, 90);
    try {
      window.Telegram?.WebApp?.HapticFeedback?.impactOccurred?.('light');
    } catch (_) {}
  }, [sfx]);

  // Keyboard support (Space / Up Arrow)
  useEffect(() => {
    const onKey = (e) => {
      if (e.code === 'Space' || e.code === 'ArrowUp') {
        e.preventDefault();
        handleBoost();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [handleBoost]);

  // 60fps Canvas Loop
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');

    const draw = (now) => {
      const s = stateRef.current;
      if (!s) return;
      if (!s.lastTime) s.lastTime = now;
      const dt = Math.min(0.04, (now - s.lastTime) / 1000);
      s.lastTime = now;
      s.time += dt;

      const speed = Math.min(238, 158 + s.score * 6.5);

      // Update world
      if (s.phase === 'playing') {
        s.gridOffset = (s.gridOffset + speed * dt) % 36;
        s.vy += GRAVITY * dt;
        s.py += s.vy * dt;

        // Ceiling bounce clamp
        if (s.py - PLAYER_R < 0) {
          s.py = PLAYER_R;
          s.vy = 0;
        }
        // Floor crash
        if (s.py + PLAYER_R >= PLAY_H) {
          s.py = PLAY_H - PLAYER_R;
          finishRound(s.score);
        }

        // Spawn neon laser gates
        s.spawnTimer -= dt;
        if (s.spawnTimer <= 0) {
          const gap = Math.max(118, 152 - s.gatesPassed * 3.5);
          const margin = 52;
          const baseCenter = margin + gap / 2 + Math.random() * (PLAY_H - margin * 2 - gap);
          const isMoving = s.gatesPassed >= 2;
          const moveAmp = isMoving ? Math.min(34, 14 + s.gatesPassed * 2) : 0;
          const moveSpd = isMoving ? 1.5 + Math.random() * 0.9 : 0;
          const hasCoin = Math.random() < 0.65;
          const hasOrb = s.gatesPassed >= 4 && Math.random() < 0.35;

          s.pipes.push({
            x: CANVAS_W + 24,
            baseCenter,
            center: baseCenter,
            gap,
            phaseOff: Math.random() * Math.PI * 2,
            moveAmp,
            moveSpd,
            passed: false,
            coin: hasCoin ? { offsetY: (Math.random() - 0.5) * (gap * 0.42), taken: false } : null,
            orb: hasOrb ? { offsetY: (Math.random() < 0.5 ? -1 : 1) * (gap * 0.24), xOff: 82 } : null,
          });
          s.spawnTimer = Math.max(1.22, 1.58 - s.gatesPassed * 0.03);
        }

        // Update pipes & collisions
        const nextPipes = [];
        for (const p of s.pipes) {
          p.x -= speed * dt;
          if (p.moveAmp > 0) {
            p.center = p.baseCenter + Math.sin(s.time * p.moveSpd + p.phaseOff) * p.moveAmp;
            p.center = Math.max(46 + p.gap / 2, Math.min(PLAY_H - 46 - p.gap / 2, p.center));
          }

          const topBottom = p.center - p.gap / 2;
          const botTop = p.center + p.gap / 2;

          // Score when passing center of gate
          if (!p.passed && p.x + PIPE_W < PLAYER_X - PLAYER_R * 0.5) {
            p.passed = true;
            s.gatesPassed += 1;
            s.score += 1;
            setScore(s.score);
            sfx('gate');
            spawnPopup(PLAYER_X + 18, s.py - 20, '+1', '#34d399');
            if (!s.hitTargetAnnounced && s.score >= targetScore) {
              s.hitTargetAnnounced = true;
              setTargetHit(true);
              spawnPopup(CANVAS_W / 2, 95, `TARGET HIT! +${rewardPerWin} DOGS`, '#fbbf24');
              triggerConfetti({ particleCount: 55, spread: 60, origin: { y: 0.45 } });
            }
          }

          // Coin pickup
          if (p.coin && !p.coin.taken) {
            const cx = p.x + PIPE_W / 2;
            const cy = p.center + p.coin.offsetY;
            const dx = PLAYER_X - cx;
            const dy = s.py - cy;
            if (dx * dx + dy * dy < (PLAYER_R + 14) * (PLAYER_R + 14)) {
              p.coin.taken = true;
              s.score += 2;
              setScore(s.score);
              sfx('coin');
              spawnParticles(cx, cy, '#fbbf24', 10, 120);
              spawnPopup(cx, cy - 10, '+2 🪙', '#fbbf24');
              if (!s.hitTargetAnnounced && s.score >= targetScore) {
                s.hitTargetAnnounced = true;
                setTargetHit(true);
                spawnPopup(CANVAS_W / 2, 95, `TARGET HIT! +${rewardPerWin} DOGS`, '#fbbf24');
                triggerConfetti({ particleCount: 55, spread: 60, origin: { y: 0.45 } });
              }
            }
          }

          // Hazard orb collision
          if (p.orb) {
            const ox = p.x + PIPE_W + p.orb.xOff;
            const oy = p.center + p.orb.offsetY + Math.cos(s.time * 4 + p.phaseOff) * 16;
            const dx = PLAYER_X - ox;
            const dy = s.py - oy;
            if (dx * dx + dy * dy < (PLAYER_R + 8) * (PLAYER_R + 8)) {
              finishRound(s.score);
            }
          }

          // Pipe AABB collision (slightly forgiving hitbox by 3px)
          const hitX = PLAYER_X + PLAYER_R - 3 > p.x && PLAYER_X - PLAYER_R + 3 < p.x + PIPE_W;
          if (hitX && (s.py - PLAYER_R + 3 < topBottom || s.py + PLAYER_R - 3 > botTop)) {
            finishRound(s.score);
          }

          if (p.x + PIPE_W + 120 > -20) nextPipes.push(p);
        }
        s.pipes = nextPipes;
      } else if (s.phase === 'ready') {
        s.py = PLAY_H * 0.44 + Math.sin(s.time * 3.4) * 10;
        s.gridOffset = (s.gridOffset + 60 * dt) % 36;
      }

      // Stars drift
      for (const st of s.stars) {
        st.x -= st.spd * dt * (s.phase === 'playing' ? 1.4 : 0.7);
        if (st.x < 0) {
          st.x = CANVAS_W + 4;
          st.y = Math.random() * PLAY_H;
        }
      }

      // Particles
      s.particles = s.particles.filter((pt) => {
        pt.life -= dt;
        pt.x += pt.vx * dt;
        pt.y += pt.vy * dt;
        pt.vy += 260 * dt;
        return pt.life > 0;
      });

      // Popups
      s.popups = s.popups.filter((pp) => {
        pp.life -= dt;
        pp.y -= 44 * dt;
        return pp.life > 0;
      });

      if (s.shakeTime > 0) s.shakeTime = Math.max(0, s.shakeTime - dt);

      // ── RENDER ──
      ctx.save();
      if (s.shakeTime > 0) {
        const mag = s.shakeTime * 18;
        ctx.translate((Math.random() - 0.5) * mag, (Math.random() - 0.5) * mag);
      }

      // Background cyber-sky gradient
      const bgGrad = ctx.createLinearGradient(0, 0, 0, PLAY_H);
      bgGrad.addColorStop(0, '#090b1a');
      bgGrad.addColorStop(0.6, '#101531');
      bgGrad.addColorStop(1, '#1a1140');
      ctx.fillStyle = bgGrad;
      ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);

      // Stars
      for (const st of s.stars) {
        ctx.fillStyle = `rgba(186, 230, 253, ${st.alpha})`;
        ctx.beginPath();
        ctx.arc(st.x, st.y, st.r, 0, Math.PI * 2);
        ctx.fill();
      }

      // Neon Laser Gates
      for (const p of s.pipes) {
        const topBottom = p.center - p.gap / 2;
        const botTop = p.center + p.gap / 2;
        const gateColor = p.moveAmp > 0 ? '#a855f7' : '#06b6d4';
        const capColor = p.moveAmp > 0 ? '#e879f9' : '#67e8f9';

        // Top pillar
        const tGrad = ctx.createLinearGradient(p.x, 0, p.x + PIPE_W, 0);
        tGrad.addColorStop(0, '#0f172a');
        tGrad.addColorStop(0.5, gateColor);
        tGrad.addColorStop(1, '#0f172a');
        ctx.fillStyle = tGrad;
        ctx.fillRect(p.x, 0, PIPE_W, topBottom);
        ctx.fillStyle = capColor;
        ctx.fillRect(p.x - 4, topBottom - 10, PIPE_W + 8, 10);

        // Bottom pillar
        ctx.fillStyle = tGrad;
        ctx.fillRect(p.x, botTop, PIPE_W, PLAY_H - botTop);
        ctx.fillStyle = capColor;
        ctx.fillRect(p.x - 4, botTop, PIPE_W + 8, 10);

        // Coin inside gap
        if (p.coin && !p.coin.taken) {
          const cx = p.x + PIPE_W / 2;
          const cy = p.center + p.coin.offsetY;
          ctx.save();
          ctx.shadowColor = '#fbbf24';
          ctx.shadowBlur = 12;
          ctx.fillStyle = '#fbbf24';
          ctx.beginPath();
          ctx.arc(cx, cy, 11, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
          ctx.font = '14px serif';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.fillText('🪙', cx, cy + 1);
        }

        // Plasma orb hazard
        if (p.orb) {
          const ox = p.x + PIPE_W + p.orb.xOff;
          const oy = p.center + p.orb.offsetY + Math.cos(s.time * 4 + p.phaseOff) * 16;
          ctx.save();
          ctx.shadowColor = '#f43f5e';
          ctx.shadowBlur = 14;
          ctx.fillStyle = '#f43f5e';
          ctx.beginPath();
          ctx.arc(ox, oy, 11, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
          ctx.fillStyle = '#fff1f2';
          ctx.beginPath();
          ctx.arc(ox, oy, 4, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // Ground neon strip
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(0, PLAY_H, CANVAS_W, GROUND_H);
      ctx.fillStyle = '#22d3ee';
      ctx.fillRect(0, PLAY_H, CANVAS_W, 3);
      ctx.strokeStyle = 'rgba(34, 211, 238, 0.25)';
      ctx.lineWidth = 1.5;
      for (let gx = -s.gridOffset; gx < CANVAS_W + 36; gx += 36) {
        ctx.beginPath();
        ctx.moveTo(gx, PLAY_H + 3);
        ctx.lineTo(gx - 18, CANVAS_H);
        ctx.stroke();
      }

      // Player (Cyber-Pup)
      if (s.phase !== 'ended') {
        const tilt = Math.max(-0.55, Math.min(0.75, s.vy / 520));
        ctx.save();
        ctx.translate(PLAYER_X, s.py);
        ctx.rotate(tilt);

        // Jet flame
        if (s.phase === 'playing') {
          const flameLen = s.vy < 0 ? 18 + Math.random() * 8 : 9 + Math.random() * 4;
          ctx.fillStyle = s.vy < 0 ? '#38bdf8' : '#f59e0b';
          ctx.beginPath();
          ctx.moveTo(-12, -5);
          ctx.lineTo(-12 - flameLen, 0);
          ctx.lineTo(-12, 5);
          ctx.closePath();
          ctx.fill();
        }

        // Glow ring
        ctx.shadowColor = targetHit ? '#fbbf24' : '#38bdf8';
        ctx.shadowBlur = 16;
        ctx.fillStyle = targetHit ? '#fef3c7' : '#e0f2fe';
        ctx.beginPath();
        ctx.arc(0, 0, PLAYER_R, 0, Math.PI * 2);
        ctx.fill();
        ctx.lineWidth = 2.5;
        ctx.strokeStyle = targetHit ? '#f59e0b' : '#06b6d4';
        ctx.stroke();
        ctx.shadowBlur = 0;

        ctx.font = '21px serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('🐶', 0, 1);
        ctx.restore();
      }

      // Particles
      for (const pt of s.particles) {
        ctx.globalAlpha = Math.max(0, pt.life / pt.maxLife);
        ctx.fillStyle = pt.color;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, pt.r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;

      // Popups
      for (const pp of s.popups) {
        ctx.globalAlpha = Math.max(0, pp.life / pp.maxLife);
        ctx.fillStyle = pp.color;
        ctx.font = 'bold 14px "Space Grotesk", sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText(pp.text, pp.x, pp.y);
      }
      ctx.globalAlpha = 1;

      // Live canvas score banner
      if (s.phase === 'playing') {
        ctx.fillStyle = 'rgba(255,255,255,0.95)';
        ctx.font = 'bold 34px "Space Grotesk", sans-serif';
        ctx.textAlign = 'center';
        ctx.shadowColor = 'rgba(0,0,0,0.6)';
        ctx.shadowBlur = 8;
        ctx.fillText(String(s.score), CANVAS_W / 2, 46);
        ctx.shadowBlur = 0;
      }

      ctx.restore();
      rafRef.current = requestAnimationFrame(draw);
    };

    rafRef.current = requestAnimationFrame(draw);
    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
    };
  }, [finishRound, rewardPerWin, sfx, targetHit, targetScore]);

  const won = score >= targetScore;

  return (
    <div className="space-y-3.5">
      {/* Top HUD */}
      <div className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={onExit}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-ink-soft hover:text-ink px-3 py-2 rounded-xl bg-surface border border-border shadow-sm"
        >
          <ArrowLeft size={14} /> Exit
        </button>

        <div className="flex items-center gap-2 font-mono text-xs font-bold">
          <span className={`px-3 py-1.5 rounded-xl border shadow-sm ${won ? 'bg-success-soft text-success border-success/40' : 'bg-cyan-500/15 text-cyan-400 border-cyan-500/35'}`}>
            🚀 {score}/{targetScore}
          </span>
          <span className="px-2.5 py-1.5 rounded-xl bg-surface border border-border text-ink-soft">
            <Trophy size={12} className="inline mr-1 text-warning" />
            {best}
          </span>
        </div>
      </div>

      {/* Progress Strip */}
      <div className="space-y-1">
        <div className="h-2 rounded-full bg-surface-soft border border-border overflow-hidden">
          <motion.div
            className={`h-full rounded-full ${won ? 'bg-gradient-to-r from-emerald-500 to-teal-400' : 'bg-gradient-to-r from-cyan-500 to-purple-500'}`}
            animate={{ width: `${Math.min(100, (score / targetScore) * 100)}%` }}
            transition={{ duration: 0.16 }}
          />
        </div>
        <div className="flex items-center justify-between text-[10.5px] font-mono text-ink-soft">
          <span>
            {won ? (
              <span className="text-success font-bold flex items-center gap-1">
                <Flame size={12} /> TARGET HIT! Keep flying or crash to claim +{rewardPerWin} DOGS
              </span>
            ) : (
              'Tap / Space to boost · Dodge moving lasers & red orbs · 🪙 = +2'
            )}
          </span>
        </div>
      </div>

      {/* Canvas Arena */}
      <div
        onPointerDown={handleBoost}
        className="relative w-full max-w-[380px] mx-auto rounded-[28px] overflow-hidden border-2 border-cyan-500/40 shadow-xl select-none touch-none bg-[#090b1a]"
      >
        <canvas
          ref={canvasRef}
          width={CANVAS_W}
          height={CANVAS_H}
          className="w-full h-auto block cursor-pointer"
        />

        {phase === 'ready' && (
          <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none px-6 text-center">
            <div className="mt-28 px-4 py-2 rounded-2xl bg-black/55 backdrop-blur-md border border-cyan-400/40 text-white space-y-1">
              <p className="font-display text-base font-extrabold tracking-tight">
                TAP TO FLY 🚀
              </p>
              <p className="text-[11px] text-cyan-200 font-mono">
                Hard Mode · Hit {targetScore} pts for +{rewardPerWin} DOGS
              </p>
            </div>
          </div>
        )}

        {phase === 'ended' && (
          <div
            onPointerDown={(e) => e.stopPropagation()}
            className="absolute inset-0 bg-black/78 backdrop-blur-md flex flex-col items-center justify-center p-6 text-center space-y-4 z-20"
          >
            <div className="w-16 h-16 rounded-2xl bg-surface/10 border border-white/20 flex items-center justify-center text-3xl">
              {won ? '🏆' : '💥'}
            </div>
            <div>
              <h3 className="font-display text-2xl font-extrabold text-white">
                {won ? 'Legendary Flight!' : 'Crashed!'}
              </h3>
              <p className="text-xs text-cyan-200 mt-1 font-mono">
                Score: {score} / {targetScore} needed · Best: {best}
              </p>
            </div>
            {won ? (
              <Button
                variant="emerald"
                className="w-full max-w-xs py-3.5 text-sm shadow-lg"
                onClick={() => onWin(score)}
              >
                <Sparkles size={16} /> Watch Ad &amp; Claim +{rewardPerWin} DOGS
              </Button>
            ) : (
              <div className="flex flex-col gap-2 w-full max-w-xs">
                <Button variant="primary" className="w-full py-3" onClick={initWorld}>
                  <RotateCcw size={15} /> Try Again
                </Button>
                <Button variant="secondary" size="sm" onClick={onExit}>
                  Back to Arcade
                </Button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
