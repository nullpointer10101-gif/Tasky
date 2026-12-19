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
  const progressPercent = Math.min(100, Math.max(4, (currentUsd / targetUsd) * 100));
  const isEligible = currentUsd >= targetUsd;

  return (
    <div className="bg-surface border border-border rounded-2xl p-4 sm:p-5 shadow-soft flex flex-col justify-between h-full">
      <div>
        <div className="flex items-center justify-between gap-2 mb-3.5">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-success-soft border border-success/20 flex items-center justify-center text-success shrink-0">
              <ArrowRightLeft size={16} />
            </div>
            <div>
              <h3 className="text-sm font-bold text-ink leading-tight">USDT Swap Goal</h3>
              <p className="text-[11px] font-medium text-ink-soft">Withdrawal readiness</p>
            </div>
          </div>

          <span className="font-mono text-xs font-bold text-success px-2.5 py-1 bg-success-soft rounded-full border border-success/20 tabular-nums">
            ${currentUsd.toFixed(2)} / ${targetUsd.toFixed(2)}
          </span>
        </div>

        <div className="space-y-1.5 mb-4">
          <div className="w-full h-2.5 bg-surface-soft rounded-full overflow-hidden border border-border">
            <motion.div
              initial={{ width: 0 }}
              animate={{ width: `${progressPercent}%` }}
              transition={{ duration: 0.7, ease: 'easeOut' }}
              className="h-full bg-success rounded-full"
            />
          </div>
          <div className="flex justify-between text-[10.5px] font-medium text-ink-soft tabular-nums">
            <span>$0.00</span>
            <span className="text-success font-semibold">
              {progressPercent >= 100 ? 'Goal Reached' : `${Math.floor(progressPercent)}% completed`}
            </span>
            <span>${targetUsd.toFixed(2)}</span>
          </div>
        </div>
      </div>

      <div className="bg-surface-soft border border-border rounded-xl p-3 flex items-center justify-between gap-3">
        <p className="text-xs font-medium text-ink-soft leading-snug">
          {isEligible ? (
            <>
              <strong className="text-ink">${currentUsd.toFixed(2)} USDT</strong> is unlocked and ready to swap.
            </>
          ) : (
            <>
              <strong className="text-ink tabular-nums">${(targetUsd - currentUsd).toFixed(2)}</strong> remaining to unlock instant swap.
            </>
          )}
        </p>
        <button
          type="button"
          onClick={() => onNavigate && onNavigate('wallet')}
          className="shrink-0 px-3 py-1.5 rounded-lg bg-brand text-white font-semibold text-xs hover:opacity-90 active:scale-95 transition-all flex items-center gap-1"
        >
          <span>{isEligible ? 'Swap' : 'Open'}</span>
          <ChevronRight size={13} />
        </button>
      </div>
    </div>
  );
}
