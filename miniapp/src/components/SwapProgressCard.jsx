import React from 'react';
import { motion } from 'framer-motion';
import { ArrowRightLeft, ChevronRight } from 'lucide-react';

export default function SwapProgressCard({
  balance = 0,
  taskyPerUsdt = 10000 / 1.5,
  targetUsd = 1.5,
  onNavigate,
}) {
  const currentBalance = Number(balance) || 0;
  const currentUsd = currentBalance / (Number(taskyPerUsdt) || 10000 / 1.5);
  const pctRaw = Math.min(100, Math.max(0, (currentUsd / targetUsd) * 100));
  const progressPercent = Math.max(4, pctRaw);
  const isEligible = currentUsd >= targetUsd;

  const radius = 20;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference - (pctRaw / 100) * circumference;

  return (
    <div className="bg-surface border border-border rounded-3xl p-4 sm:p-5 shadow-soft flex flex-col justify-between h-full gap-4">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          {/* SVG Circular Gauge */}
          <div className="relative w-12 h-12 shrink-0 flex items-center justify-center">
            <svg className="w-12 h-12 -rotate-90" viewBox="0 0 48 48" aria-hidden="true">
              <circle
                cx="24"
                cy="24"
                r={radius}
                fill="none"
                stroke="var(--surface-muted)"
                strokeWidth="4"
              />
              <motion.circle
                cx="24"
                cy="24"
                r={radius}
                fill="none"
                stroke="var(--mint)"
                strokeWidth="4"
                strokeLinecap="round"
                strokeDasharray={circumference}
                initial={{ strokeDashoffset: circumference }}
                animate={{ strokeDashoffset: dashOffset }}
                transition={{ duration: 0.8, ease: 'easeOut' }}
              />
            </svg>
            <span className="absolute font-mono text-[10px] font-bold text-ink tabular-nums">
              {Math.floor(pctRaw)}%
            </span>
          </div>

          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <ArrowRightLeft size={13} className="text-success shrink-0" />
              <h3 className="text-sm font-bold text-ink leading-tight truncate">USDT Swap Goal</h3>
            </div>
            <p className="font-mono text-xs font-semibold text-success tabular-nums mt-0.5">
              ${currentUsd.toFixed(2)} <span className="text-ink-faint">/ ${targetUsd.toFixed(2)}</span>
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => onNavigate && onNavigate('wallet')}
          className="shrink-0 px-3.5 py-2 rounded-xl bg-brand text-white font-semibold text-xs hover:opacity-95 active:scale-95 transition-all flex items-center gap-1 shadow-sm"
        >
          <span>{isEligible ? 'Swap' : 'Open'}</span>
          <ChevronRight size={13} />
        </button>
      </div>

      <div className="space-y-1.5">
        <div className="w-full h-1.5 bg-surface-soft rounded-full overflow-hidden border border-border">
          <motion.div
            initial={{ width: 0 }}
            animate={{ width: `${progressPercent}%` }}
            transition={{ duration: 0.7, ease: 'easeOut' }}
            className="h-full bg-gradient-emerald rounded-full"
          />
        </div>
        <div className="flex justify-between items-center text-[11px] font-medium text-ink-soft tabular-nums">
          <span>
            {isEligible ? (
              <strong className="text-success">Unlocked for swap</strong>
            ) : (
              <>
                <strong className="text-ink">${Math.max(0, targetUsd - currentUsd).toFixed(2)}</strong> left to unlock
              </>
            )}
          </span>
          <span className="font-mono text-[10px] text-ink-faint">TASKY → USDT</span>
        </div>
      </div>
    </div>
  );
}
