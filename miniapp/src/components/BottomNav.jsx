import React, { useState, useEffect } from 'react';
import { motion } from 'framer-motion';
import { LayoutGrid, CheckSquare, Users, Wallet, Crown, Sparkles } from 'lucide-react';
import { useTranslation } from '../i18n/I18nContext';
import { getGramStatus } from '../api';

const NAV_ITEMS = [
  { id: 'home', key: 'nav.home', Icon: LayoutGrid },
  { id: 'tasks', key: 'nav.tasks', Icon: CheckSquare },
  { id: 'plans', key: 'nav.plans', Icon: Crown },
  { id: 'games', key: 'sidebar.games', isCenterGame: true },
  { id: 'gram', key: 'nav.gram', Icon: Sparkles },
  { id: 'referral', key: 'nav.referral', Icon: Users },
  { id: 'wallet', key: 'nav.wallet', Icon: Wallet },
];

export default function BottomNav({ active, onChange, user }) {
  const { t } = useTranslation();
  const [gramStatus, setGramStatus] = useState(null);

  useEffect(() => {
    if (user?.telegram_id) {
      getGramStatus(user.telegram_id)
        .then((res) => {
          if (res.data) setGramStatus(res.data);
        })
        .catch(() => {});
    }
  }, [user?.telegram_id]);

  return (
    <nav className="md:hidden fixed bottom-0 left-0 right-0 z-30 px-2 pb-2.5 pt-1 pointer-events-none">
      <div className="pointer-events-auto bg-surface/95 backdrop-blur-2xl border border-border-strong rounded-[24px] shadow-float flex items-stretch h-[62px] px-1">
        {NAV_ITEMS.map(({ id, key, Icon, isCenterGame }) => {
          const isActive = active === id;
          const showDot = id === 'gram' && gramStatus && !gramStatus.claimed_in_last_24h;
          const label = t(key);

          if (isCenterGame) {
            return (
              <button
                key={id}
                type="button"
                onClick={() => {
                  try {
                    window.Telegram?.WebApp?.HapticFeedback?.impactOccurred?.('light');
                  } catch (_) {}
                  onChange(id);
                }}
                className="flex-1 flex flex-col items-center justify-center focus:outline-none relative -mt-4"
                aria-label={label}
              >
                <motion.div
                  whileTap={{ scale: 0.9 }}
                  className={`w-12 h-12 rounded-full p-0.5 shadow-lg transition-all flex items-center justify-center ${
                    isActive
                      ? 'bg-gradient-to-br from-amber-400 via-brand to-emerald-400 ring-2 ring-brand/40'
                      : 'bg-gradient-to-br from-brand to-cyan-400 border-2 border-surface'
                  }`}
                >
                  <img
                    src="/plans/pup-starter.jpg"
                    alt={label}
                    className="w-full h-full rounded-full object-cover bg-white"
                  />
                </motion.div>
                <span
                  className={`text-[9px] font-bold tracking-tight mt-0.5 truncate max-w-full ${
                    isActive ? 'text-brand-ink' : 'text-ink-soft'
                  }`}
                >
                  {label}
                </span>
              </button>
            );
          }

          return (
            <button
              key={id}
              type="button"
              onClick={() => {
                try {
                  window.Telegram?.WebApp?.HapticFeedback?.selectionChanged();
                } catch (_) {}
                onChange(id);
              }}
              className="flex-1 flex flex-col items-center justify-center gap-0.5 focus:outline-none relative rounded-2xl my-1 transition-colors min-w-0"
            >
              {isActive && (
                <motion.span
                  layoutId="dock-pill"
                  className="absolute inset-0.5 rounded-xl bg-brand-soft border border-brand/25"
                  transition={{ type: 'spring', stiffness: 460, damping: 34 }}
                />
              )}
              {isActive && (
                <span className="absolute top-0.5 w-5 h-0.5 rounded-full bg-brand z-10" />
              )}
              <div className="relative z-10 mt-0.5">
                <Icon
                  size={17}
                  strokeWidth={isActive ? 2.25 : 1.8}
                  className={isActive ? 'text-brand-ink' : 'text-ink-soft'}
                />
                {showDot && (
                  <span className="absolute -top-0.5 -right-1 w-2 h-2 bg-danger rounded-full border border-surface" />
                )}
              </div>
              <span
                className={`relative z-10 text-[9px] font-semibold tracking-tight truncate max-w-full ${
                  isActive ? 'text-brand-ink' : 'text-ink-soft'
                }`}
              >
                {label}
              </span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}
