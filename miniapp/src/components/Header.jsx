import React from 'react';
import { TonConnectButton } from '@tonconnect/ui-react';
import { ChevronLeft, Headphones, Sun, Moon } from 'lucide-react';
import { useTheme } from '../ThemeContext';

const SUPPORT_URL = 'https://t.me/Bonkcs99';

export function openSupportChat() {
  try {
    window.Telegram?.WebApp?.HapticFeedback?.selectionChanged?.();
    if (window.Telegram?.WebApp?.openTelegramLink) {
      window.Telegram.WebApp.openTelegramLink(SUPPORT_URL);
      return;
    }
    if (window.Telegram?.WebApp?.openLink) {
      window.Telegram.WebApp.openLink(SUPPORT_URL);
      return;
    }
  } catch (_) {}
  window.open(SUPPORT_URL, '_blank');
}

const PAGE_LABELS = {
  home: 'Overview',
  tasks: 'Missions',
  rig: 'Compute Rig',
  gram: '50-Ad Quest',
  nft: 'NFT Miners',
  referral: 'Partner Squad',
  wallet: 'Treasury',
  profile: 'Account',
};

export default function Header({ right, user, navigate, activePage }) {
  const { theme, toggleTheme } = useTheme();
  const isProfile = activePage === 'profile';
  const pageTitle = PAGE_LABELS[activePage] || 'Overview';

  return (
    <header className="sticky top-0 z-30 bg-surface/85 backdrop-blur-xl border-b border-border h-14 flex items-center justify-between px-3 md:px-6 flex-shrink-0 gap-2">
      <div className="flex items-center gap-2.5 min-w-0">
        {user && navigate ? (
          <button
            onClick={() => navigate(isProfile ? 'home' : 'profile')}
            className="flex items-center gap-2 active:scale-95 transition-all bg-surface-soft hover:bg-surface-hover px-2 py-1.5 rounded-xl pr-2.5 border border-border"
          >
            {isProfile ? (
              <div className="w-7 h-7 rounded-lg bg-surface flex items-center justify-center shrink-0 border border-border">
                <ChevronLeft size={16} className="text-ink" />
              </div>
            ) : (
              <div className="w-7 h-7 rounded-lg bg-brand-soft border border-brand/25 flex items-center justify-center shrink-0">
                <span className="font-display font-bold text-xs text-brand uppercase">
                  {user.first_name ? user.first_name.charAt(0) : 'U'}
                </span>
              </div>
            )}
            <div className="flex flex-col text-left leading-none">
              <span className="font-semibold text-[12.5px] text-ink truncate max-w-[90px] sm:max-w-[140px]">
                {isProfile ? 'Back' : (user.first_name || 'Workspace')}
              </span>
              {!isProfile && (
                <span className="text-[10px] font-medium text-ink-soft md:hidden">
                  {pageTitle}
                </span>
              )}
            </div>
          </button>
        ) : (
          <span className="font-display font-bold text-lg tracking-tight text-ink">TASKY</span>
        )}

        <div className="hidden md:flex items-center gap-2 pl-2 border-l border-border">
          <span className="w-1.5 h-1.5 rounded-full bg-success" />
          <span className="text-xs font-semibold text-ink-soft">{pageTitle}</span>
        </div>
      </div>

      <div className="flex items-center gap-1.5">
        {right}
        <button
          type="button"
          onClick={toggleTheme}
          title={theme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
          aria-label="Toggle Theme"
          className="w-8 h-8 rounded-xl bg-surface-soft hover:bg-surface-hover border border-border flex items-center justify-center text-ink-soft hover:text-ink active:scale-95 transition-all shrink-0"
        >
          {theme === 'dark' ? <Sun size={15} /> : <Moon size={15} />}
        </button>
        <button
          type="button"
          onClick={openSupportChat}
          title="Live Support (@Bonkcs99)"
          aria-label="Live Support"
          className="w-8 h-8 rounded-xl bg-surface-soft hover:bg-surface-hover border border-border flex items-center justify-center text-brand active:scale-95 transition-all shrink-0"
        >
          <Headphones size={15} />
        </button>
        <TonConnectButton className="ton-connect-button-compact" />
      </div>
    </header>
  );
}
