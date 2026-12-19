import React, { useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Clock, Sparkles, X, ArrowUpRight } from 'lucide-react';

const LAST_SEEN_KEY = 'tasky_last_seen';
const MIN_OFFLINE_MS = 15 * 60 * 1000;
const MAX_OFFLINE_HOURS = 12;

export default function WelcomeBackModal({ user, speedPerHour = 10, onClaim }) {
  const [isOpen, setIsOpen] = useState(false);
  const [offlineHours, setOfflineHours] = useState(0);
  const [earnedAmount, setEarnedAmount] = useState(0);

  useEffect(() => {
    if (!user?.telegram_id) return;

    try {
      const raw = localStorage.getItem(LAST_SEEN_KEY);
      const now = Date.now();
      if (raw) {
        const lastSeen = parseInt(raw, 10);
        if (!Number.isNaN(lastSeen)) {
          const diffMs = now - lastSeen;
          if (diffMs >= MIN_OFFLINE_MS) {
            const cappedHours = Math.min(MAX_OFFLINE_HOURS, diffMs / 3600000);
            const rate = Math.max(1, Number(speedPerHour || 10));
            const accrued = Math.floor(cappedHours * rate * 0.25);
            if (accrued >= 1) {
              setOfflineHours(cappedHours);
              setEarnedAmount(accrued);
              setIsOpen(true);
            }
          }
        }
      }
      localStorage.setItem(LAST_SEEN_KEY, String(now));
    } catch {
      // ignore storage errors
    }

    const updateSeen = () => {
      try {
        localStorage.setItem(LAST_SEEN_KEY, String(Date.now()));
      } catch {}
    };
    window.addEventListener('beforeunload', updateSeen);
    return () => {
      updateSeen();
      window.removeEventListener('beforeunload', updateSeen);
    };
  }, [user?.telegram_id, speedPerHour]);

  const handleClaim = () => {
    setIsOpen(false);
    try {
      localStorage.setItem(LAST_SEEN_KEY, String(Date.now()));
    } catch {}
    if (onClaim && earnedAmount > 0) {
      onClaim(earnedAmount);
    }
  };

  return (
    <AnimatePresence>
      {isOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm"
          onClick={handleClaim}
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: 14 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 14 }}
            transition={{ duration: 0.2 }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm bg-surface border border-border rounded-3xl p-6 shadow-2xl relative"
          >
            <button
              type="button"
              onClick={handleClaim}
              className="absolute top-4 right-4 p-1.5 rounded-xl text-ink-faint hover:text-ink hover:bg-surface-soft transition-colors"
              aria-label="Close"
            >
              <X size={16} />
            </button>

            <div className="w-11 h-11 rounded-2xl bg-brand-soft border border-brand/25 flex items-center justify-center text-brand mb-4">
              <Clock size={20} />
            </div>

            <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-brand">
              Offline Node Accrual
            </span>
            <h3 className="font-display text-lg font-bold text-ink mt-1">Welcome Back</h3>
            <p className="text-xs text-ink-soft mt-1 leading-relaxed">
              Your workspace node stayed online for{' '}
              <span className="font-mono font-semibold text-ink">
                {offlineHours.toFixed(1)}h
              </span>{' '}
              while you were away.
            </p>

            <div className="my-5 p-4 rounded-2xl bg-surface-soft border border-border flex items-center justify-between">
              <span className="text-xs font-medium text-ink-soft">Accrued Yield</span>
              <div className="flex items-baseline gap-1.5">
                <span className="font-mono text-2xl font-bold text-ink tabular-nums">
                  +{earnedAmount.toLocaleString()}
                </span>
                <span className="text-xs font-mono font-semibold text-brand">TASKY</span>
              </div>
            </div>

            <button
              type="button"
              onClick={handleClaim}
              className="w-full py-3 rounded-2xl bg-brand hover:opacity-95 text-brand-ink font-semibold text-sm flex items-center justify-center gap-2 transition-all active:scale-[0.99]"
            >
              <Sparkles size={15} />
              Collect Offline Yield
              <ArrowUpRight size={15} />
            </button>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
