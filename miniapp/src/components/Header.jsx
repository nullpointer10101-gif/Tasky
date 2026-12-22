import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import { TonConnectButton } from '@tonconnect/ui-react';
import { ChevronLeft, Headphones, Sun, Moon, Languages, Check, X } from 'lucide-react';
import { useTheme } from '../ThemeContext';
import { useTranslation } from '../i18n/I18nContext';

const SUPPORT_URL = 'https://t.me/Bonkcs99';

const LANGUAGES = [
  { code: 'en', label: 'English', flag: '🇺🇸' },
  { code: 'ru', label: 'Русский', flag: '🇷🇺' },
  { code: 'hi', label: 'हिन्दी', flag: '🇮🇳' },
  { code: 'ar', label: 'العربية', flag: '🇸🇦' },
  { code: 'tr', label: 'Türkçe', flag: '🇹🇷' },
  { code: 'es', label: 'Español', flag: '🇪🇸' },
  { code: 'pt', label: 'Português', flag: '🇵🇹' },
  { code: 'id', label: 'Bahasa Indonesia', flag: '🇮🇩' },
];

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

const PAGE_LABEL_KEYS = {
  home: 'header.workspace',
  tasks: 'header.missions',
  plans: 'header.dogsPlans',
  rig: 'header.dogsPlans',
  games: 'header.games',
  gram: 'header.adQuest',
  referral: 'header.partnerSquad',
  wallet: 'header.treasury',
  profile: 'header.account',
};

export default function Header({ right, user, navigate, activePage }) {
  const { theme, toggleTheme } = useTheme();
  const { lang, changeLanguage, t } = useTranslation();
  const [showLangModal, setShowLangModal] = useState(false);

  const isProfile = activePage === 'profile';
  const pageTitle = t(PAGE_LABEL_KEYS[activePage] || 'header.workspace');
  const dogsBal = Math.floor(Number(user?.dogs_balance || 0));
  const currentLang = LANGUAGES.find((l) => l.code === lang) || LANGUAGES[0];

  return (
    <>
      <header className="sticky top-0 z-30 bg-bg/85 backdrop-blur-2xl border-b border-border h-14 flex items-center justify-between px-3 md:px-6 flex-shrink-0 gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          {user && navigate ? (
            <button
              type="button"
              onClick={() => navigate(isProfile ? 'home' : 'profile')}
              className="flex items-center gap-2 active:scale-95 transition-all bg-surface hover:bg-surface-soft px-2 py-1.5 rounded-xl pr-2.5 border border-border shadow-sm"
            >
              {isProfile ? (
                <div className="w-7 h-7 rounded-lg bg-surface-soft flex items-center justify-center shrink-0 border border-border">
                  <ChevronLeft size={15} className="text-ink" />
                </div>
              ) : (
                <div className="w-7 h-7 rounded-lg bg-gradient-to-br from-blue-500 to-cyan-500 text-white flex items-center justify-center shrink-0 shadow-sm">
                  <span className="font-display font-bold text-xs uppercase">
                    {user.first_name ? user.first_name.charAt(0) : 'T'}
                  </span>
                </div>
              )}
              <div className="flex flex-col text-left leading-none">
                <span className="font-semibold text-[12.5px] text-ink truncate max-w-[80px] sm:max-w-[140px]">
                  {isProfile ? t('header.back') : user.first_name || t('header.member')}
                </span>
                {!isProfile && (
                  <span className="text-[10px] font-mono font-medium text-ink-soft md:hidden mt-0.5">
                    {pageTitle}
                  </span>
                )}
              </div>
            </button>
          ) : (
            <span className="font-display font-bold text-lg tracking-tight text-ink">TASKY</span>
          )}

          <div className="hidden md:flex items-center gap-2 pl-2.5 border-l border-border">
            <span className="relative flex h-2 w-2">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-success opacity-60" />
              <span className="relative inline-flex rounded-full h-2 w-2 bg-success" />
            </span>
            <span className="text-xs font-semibold text-ink-soft">{pageTitle}</span>
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          {user && (
            <button
              type="button"
              onClick={() => navigate && navigate('wallet')}
              className="hidden sm:inline-flex items-center gap-1.5 h-8 px-2.5 rounded-xl bg-warning-soft border border-warning/25 text-warning font-mono text-[11px] font-bold tabular-nums hover:opacity-90 transition-opacity"
              title="DOGS Balance"
            >
              <span>🦴</span>
              <span>{dogsBal.toLocaleString()}</span>
            </button>
          )}
          {right}
          <button
            type="button"
            onClick={() => {
              try {
                window.Telegram?.WebApp?.HapticFeedback?.selectionChanged?.();
              } catch (_) {}
              setShowLangModal(true);
            }}
            title={t('profile.language')}
            aria-label={t('profile.language')}
            className="h-8 px-2 rounded-xl bg-surface hover:bg-surface-soft border border-border flex items-center justify-center gap-1 text-ink-soft hover:text-ink active:scale-95 transition-all shrink-0 text-xs font-bold"
          >
            <span className="text-sm leading-none">{currentLang.flag}</span>
            <span className="hidden sm:inline uppercase text-[10px] font-mono">{currentLang.code}</span>
          </button>
          <button
            type="button"
            onClick={toggleTheme}
            title={theme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
            aria-label="Toggle Theme"
            className="w-8 h-8 rounded-xl bg-surface hover:bg-surface-soft border border-border flex items-center justify-center text-ink-soft hover:text-ink active:scale-95 transition-all shrink-0"
          >
            {theme === 'dark' ? <Sun size={15} /> : <Moon size={15} />}
          </button>
          <button
            type="button"
            onClick={openSupportChat}
            title="Live Support (@Bonkcs99)"
            aria-label="Live Support"
            className="w-8 h-8 rounded-xl bg-surface hover:bg-surface-soft border border-border flex items-center justify-center text-brand-ink active:scale-95 transition-all shrink-0"
          >
            <Headphones size={15} />
          </button>
          <TonConnectButton className="ton-connect-button-compact" />
        </div>
      </header>

      {showLangModal &&
        createPortal(
          <div
            className="fixed inset-0 z-[90] flex items-end sm:items-center justify-center bg-black/60 backdrop-blur-sm p-0 sm:p-4"
            onClick={() => setShowLangModal(false)}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full sm:max-w-sm bg-surface border border-border rounded-t-3xl sm:rounded-3xl p-5 shadow-2xl space-y-3"
            >
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Languages size={17} className="text-brand-ink" />
                  <h3 className="font-display text-base font-bold text-ink">{t('profile.language')}</h3>
                </div>
                <button
                  type="button"
                  onClick={() => setShowLangModal(false)}
                  className="p-1.5 rounded-xl text-ink-faint hover:text-ink hover:bg-surface-soft"
                  aria-label="Close"
                >
                  <X size={16} />
                </button>
              </div>
              <div className="grid grid-cols-1 gap-1.5 max-h-[60vh] overflow-y-auto">
                {LANGUAGES.map((l) => {
                  const selected = lang === l.code;
                  return (
                    <button
                      key={l.code}
                      type="button"
                      onClick={() => {
                        changeLanguage(l.code);
                        setShowLangModal(false);
                      }}
                      className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl border text-sm font-semibold transition-all ${
                        selected
                          ? 'bg-brand-soft border-brand/35 text-brand-ink'
                          : 'bg-surface-soft border-border text-ink hover:bg-surface-hover'
                      }`}
                    >
                      <span className="flex items-center gap-2.5">
                        <span className="text-lg">{l.flag}</span>
                        <span>{l.label}</span>
                      </span>
                      {selected && <Check size={16} className="text-brand-ink" />}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>,
          document.body
        )}
    </>
  );
}
