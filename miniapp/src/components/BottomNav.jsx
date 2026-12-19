import React, { useState, useEffect } from 'react';
import { motion } from 'framer-motion';
import { LayoutGrid, CheckSquare, Users, Wallet, Cpu, Sparkles } from 'lucide-react';
import { useTranslation } from '../i18n/I18nContext';
import { getGramStatus } from '../api';

const NAV_ITEMS = [
  { id: 'home', key: 'nav.home', Icon: LayoutGrid },
  { id: 'tasks', key: 'nav.tasks', Icon: CheckSquare },
  { id: 'rig', key: 'nav.rig', Icon: Cpu },
  { id: 'gram', key: 'Gram', Icon: Sparkles },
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
    <nav className="md:hidden fixed bottom-0 left-0 right-0 z-30 px-2.5 pb-2.5 pt-1 pointer-events-none">
      <div className="pointer-events-auto bg-surface/92 backdrop-blur-xl border border-border-strong rounded-2xl shadow-float flex items-stretch h-[58px] px-1">
        {NAV_ITEMS.map(({ id, key, Icon }) => {
          const isActive = active === id;
          const showDot = id === 'gram' && gramStatus && !gramStatus.claimed_in_last_24h;
          const label = key.startsWith('nav.') ? t(key) : key;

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
              className="flex-1 flex flex-col items-center justify-center gap-0.5 focus:outline-none relative rounded-xl my-1 transition-colors"
            >
              {isActive && (
                <motion.span
                  layoutId="dock-pill"
                  className="absolute inset-0.5 rounded-xl bg-brand-soft border border-brand/20"
                  transition={{ type: 'spring', stiffness: 450, damping: 34 }}
                />
              )}
              <div className="relative z-10">
                <Icon
                  size={18}
                  strokeWidth={isActive ? 2.2 : 1.8}
                  className={isActive ? 'text-brand-ink' : 'text-ink-soft'}
                />
                {showDot && (
                  <span className="absolute -top-0.5 -right-1 w-2 h-2 bg-danger rounded-full border border-surface" />
                )}
              </div>
              <span
                className={`relative z-10 text-[9.5px] font-semibold tracking-tight truncate max-w-full ${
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
