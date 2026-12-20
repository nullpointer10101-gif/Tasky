import React, { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { useTranslation } from '../i18n/I18nContext';
import { useTheme } from '../ThemeContext';
import {
  Flame,
  CheckCircle2,
  Calendar,
  Star,
  Users,
  Zap,
  MessageCircle,
  Globe,
  ChevronRight,
  HelpCircle,
  FileText,
  Lock,
  Bell,
  Languages,
  X,
  Sun,
  Moon,
} from 'lucide-react';
import Card from '../components/Card';
import Button from '../components/Button';
import { useToast } from '../App';
import ProfileGenesisCard from '../components/ProfileGenesisCard';

const LANGUAGES = [
  { code: 'en', label: 'English', flag: '🇺🇸' },
  { code: 'ar', label: 'العربية', flag: '🇸🇦' },
  { code: 'hi', label: 'हिन्दी', flag: '🇮🇳' },
  { code: 'ru', label: 'Русский', flag: '🇷🇺' },
  { code: 'tr', label: 'Türkçe', flag: '🇹🇷' },
  { code: 'es', label: 'Español', flag: '🇪🇸' },
  { code: 'pt', label: 'Português', flag: '🇧🇷' },
  { code: 'id', label: 'Bahasa', flag: '🇮🇩' },
];

function Profile({ user }) {
  const { lang, changeLanguage, t } = useTranslation();
  const { theme, toggleTheme } = useTheme();
  const { showToast } = useToast();
  const [showLangPicker, setShowLangPicker] = useState(false);
  const [notificationsOn, setNotificationsOn] = useState(() => localStorage.getItem('tasky_notifs') !== 'off');
  const [showPrivacy, setShowPrivacy] = useState(false);
  const [showWhitepaper, setShowWhitepaper] = useState(false);
  const [showFaq, setShowFaq] = useState(false);

  const currentLangObj = LANGUAGES.find((l) => l.code === lang) || LANGUAGES[0];

  const handleSelectLang = (code, label) => {
    changeLanguage(code);
    setShowLangPicker(false);
    showToast(`${t('profile.languageSet')} ${label}`);
  };

  const handleToggleNotifs = () => {
    const next = !notificationsOn;
    setNotificationsOn(next);
    localStorage.setItem('tasky_notifs', next ? 'on' : 'off');
  };

  if (!user) {
    return (
      <div className="p-4 space-y-4">
        <div className="h-44 bg-surface-soft rounded-2xl w-full skeleton-pulse" />
        <div className="h-28 bg-surface-soft rounded-2xl w-full skeleton-pulse" />
      </div>
    );
  }

  const openLink = (url) => {
    if (window.Telegram?.WebApp) window.Telegram.WebApp.openLink(url);
    else window.open(url, '_blank');
  };

  return (
    <motion.div
      className="p-4 md:p-6 space-y-5 pb-24 md:pb-10"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
    >
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Left Column: Genesis Rank Card & Achievements */}
        <div className="lg:col-span-5 space-y-4">
          <ProfileGenesisCard user={user} totalEarned={user?.total_earned || 0} balance={user?.balance || 0} />

          <Card>
            <h3 className="text-sm font-bold text-ink mb-3">{t('profile.achievements')}</h3>
            <div className="flex gap-2 flex-wrap">
              {user.genesis_member && (
                <span className="inline-flex items-center gap-1.5 bg-warning-soft border border-warning/25 px-3 py-1.5 rounded-full text-[11px] font-semibold text-warning">
                  <Star size={12} /> {t('profile.genesis')}
                </span>
              )}
              {(user.total_referrals || 0) >= 1 && (
                <span className="inline-flex items-center gap-1.5 bg-brand-soft border border-brand/25 px-3 py-1.5 rounded-full text-[11px] font-semibold text-brand-ink">
                  <Users size={12} /> {t('profile.referrer')}
                </span>
              )}
              {(user.streak_days || 0) >= 7 && (
                <span className="inline-flex items-center gap-1.5 bg-warning-soft border border-warning/25 px-3 py-1.5 rounded-full text-[11px] font-semibold text-warning">
                  <Flame size={12} /> {t('profile.streak')}
                </span>
              )}
              {(user.tasks_done || 0) >= 1 && (
                <span className="inline-flex items-center gap-1.5 bg-success-soft border border-success/25 px-3 py-1.5 rounded-full text-[11px] font-semibold text-success">
                  <CheckCircle2 size={12} /> {t('profile.taskCompleter')}
                </span>
              )}
              {!user.genesis_member &&
                (user.total_referrals || 0) < 1 &&
                (user.streak_days || 0) < 7 &&
                (user.tasks_done || 0) < 1 && (
                  <p className="text-xs text-ink-soft">{t('profile.unlockBadges')}</p>
                )}
            </div>
          </Card>

          {/* Feedback Card */}
          <Card className="space-y-3">
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-xl bg-brand-soft border border-brand/20 flex items-center justify-center text-brand-ink shrink-0">
                <MessageCircle size={17} />
              </div>
              <div>
                <h4 className="text-sm font-bold text-ink">{t('profile.haveSuggestion')}</h4>
                <p className="text-xs text-ink-soft mt-0.5">{t('profile.feedbackDesc')}</p>
              </div>
            </div>
            <div className="flex gap-2">
              <input
                type="text"
                id="feedback-input"
                placeholder={t('profile.feedbackPlaceholder')}
                className="flex-1 bg-surface-soft border border-border rounded-xl px-3.5 py-2 text-xs text-ink placeholder:text-ink-faint focus:outline-none focus:border-brand"
              />
              <Button
                variant="primary"
                size="sm"
                onClick={() => {
                  const input = document.getElementById('feedback-input');
                  if (input?.value.trim()) {
                    showToast('Thank you for your feedback!');
                    input.value = '';
                  }
                }}
              >
                {t('profile.send')}
              </Button>
            </div>
          </Card>
        </div>

        {/* Right Column: Preferences, Account & Documentation */}
        <div className="lg:col-span-7 space-y-4">
          <div>
            <p className="font-mono text-[10px] font-semibold text-ink-soft uppercase tracking-widest px-1 mb-2">
              {t('profile.settings')}
            </p>
            <Card padding="p-0" className="divide-y divide-border">
              {/* Theme Switcher */}
              <div className="flex items-center gap-3 p-4">
                <div className="w-9 h-9 rounded-xl bg-surface-soft border border-border flex items-center justify-center text-ink-soft shrink-0">
                  {theme === 'dark' ? <Moon size={16} /> : <Sun size={16} />}
                </div>
                <div className="flex-1">
                  <p className="text-sm font-semibold text-ink">Appearance Theme</p>
                  <p className="text-[11px] text-ink-soft">
                    {theme === 'dark' ? 'Obsidian Slate (Dark)' : 'Alabaster Paper (Light)'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={toggleTheme}
                  className="px-3 py-1.5 rounded-xl bg-surface-soft hover:bg-surface-hover border border-border text-xs font-semibold text-ink transition-colors"
                >
                  Switch to {theme === 'dark' ? 'Light' : 'Dark'}
                </button>
              </div>

              {/* Language */}
              <button
                type="button"
                onClick={() => setShowLangPicker(true)}
                className="flex items-center gap-3 p-4 w-full hover:bg-surface-soft transition-colors"
              >
                <div className="w-9 h-9 rounded-xl bg-brand-soft border border-brand/20 flex items-center justify-center text-brand-ink shrink-0">
                  <Languages size={16} />
                </div>
                <span className="text-sm text-ink font-semibold flex-1 text-left">{t('profile.language')}</span>
                <div className="flex items-center gap-2">
                  <span className="text-sm">{currentLangObj.flag}</span>
                  <span className="text-xs text-ink-soft font-medium">{currentLangObj.label}</span>
                  <ChevronRight size={14} className="text-ink-faint" />
                </div>
              </button>

              {/* Notifications */}
              <div className="flex items-center gap-3 p-4">
                <div className="w-9 h-9 rounded-xl bg-surface-soft border border-border flex items-center justify-center text-ink-soft shrink-0">
                  <Bell size={16} />
                </div>
                <span className="text-sm text-ink font-semibold flex-1">{t('profile.notifications')}</span>
                <button
                  type="button"
                  onClick={handleToggleNotifs}
                  className={`relative w-11 h-6 rounded-full transition-colors ${
                    notificationsOn ? 'bg-brand' : 'bg-surface-soft border border-border-strong'
                  }`}
                >
                  <div
                    className={`absolute top-0.5 w-5 h-5 rounded-full bg-white shadow transition-all ${
                      notificationsOn ? 'left-5' : 'left-0.5'
                    }`}
                  />
                </button>
              </div>

              {/* Joined */}
              <div className="flex items-center gap-3 p-4">
                <div className="w-9 h-9 rounded-xl bg-surface-soft border border-border flex items-center justify-center text-ink-soft shrink-0">
                  <Calendar size={16} />
                </div>
                <span className="text-sm text-ink font-semibold flex-1">Member Since</span>
                <span className="font-mono text-xs font-semibold text-ink-soft">
                  {new Date(user.created_at).toLocaleDateString('en-US', {
                    day: 'numeric',
                    month: 'short',
                    year: 'numeric',
                  })}
                </span>
              </div>

              {/* Spins */}
              <div className="flex items-center gap-3 p-4">
                <div className="w-9 h-9 rounded-xl bg-warning-soft border border-warning/25 flex items-center justify-center text-warning shrink-0">
                  <Zap size={16} />
                </div>
                <span className="text-sm text-ink font-semibold flex-1">Spins Available</span>
                <span className="font-mono text-xs font-bold text-warning tabular-nums">
                  {user.spins_available || 0} spins
                </span>
              </div>
            </Card>
          </div>

          {/* Support & Legal */}
          <div>
            <p className="font-mono text-[10px] font-semibold text-ink-soft uppercase tracking-widest px-1 mb-2">
              {t('profile.supportLegal')}
            </p>
            <Card padding="p-0" className="divide-y divide-border">
              {[
                {
                  icon: MessageCircle,
                  label: t('profile.liveSupport'),
                  sub: t('profile.liveSupportSub'),
                  action: () => openLink('https://t.me/Bonkcs99'),
                },
                { icon: HelpCircle, label: t('profile.faq'), sub: t('profile.faqSub'), action: () => setShowFaq(true) },
                {
                  icon: Globe,
                  label: t('profile.community'),
                  sub: t('profile.communitySub'),
                  action: () => openLink('https://t.me/TaskyOfficialCommunity'),
                },
                {
                  icon: Globe,
                  label: t('profile.officialChannel'),
                  sub: t('profile.officialChannelSub'),
                  action: () => openLink('https://t.me/Tasky_Official'),
                },
                {
                  icon: FileText,
                  label: t('profile.whitePaper'),
                  sub: t('profile.whitePaperSub'),
                  action: () => setShowWhitepaper(true),
                },
                {
                  icon: Lock,
                  label: t('profile.privacyPolicy'),
                  sub: t('profile.privacyPolicySub'),
                  action: () => setShowPrivacy(true),
                },
              ].map((item, i) => {
                const Icon = item.icon;
                return (
                  <button
                    key={i}
                    type="button"
                    onClick={item.action}
                    className="flex items-center gap-3 p-4 w-full hover:bg-surface-soft transition-colors"
                  >
                    <div className="w-9 h-9 rounded-xl bg-surface-soft border border-border flex items-center justify-center text-ink-soft shrink-0">
                      <Icon size={16} />
                    </div>
                    <div className="flex-1 text-left">
                      <p className="text-sm text-ink font-semibold">{item.label}</p>
                      {item.sub && <p className="text-[11px] text-ink-soft">{item.sub}</p>}
                    </div>
                    <ChevronRight size={14} className="text-ink-faint" />
                  </button>
                );
              })}
            </Card>
          </div>

          <p className="text-center font-mono text-[10px] text-ink-faint pt-1">
            Tasky Workspace v2.0 · @TaskyAppbot
          </p>
        </div>
      </div>

      {/* Language Modal */}
      <AnimatePresence>
        {showLangPicker && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-end md:items-center justify-center bg-black/65 backdrop-blur-sm p-0 md:p-4"
            onClick={() => setShowLangPicker(false)}
          >
            <motion.div
              initial={{ y: 40, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              exit={{ y: 40, opacity: 0 }}
              onClick={(e) => e.stopPropagation()}
              className="w-full md:max-w-md bg-surface rounded-t-3xl md:rounded-3xl border border-border-strong flex flex-col max-h-[85vh] shadow-float"
            >
              <div className="flex items-center justify-between px-5 pt-5 pb-3 border-b border-border">
                <div className="flex items-center gap-2">
                  <Languages size={16} className="text-brand-ink" />
                  <h3 className="text-base font-bold text-ink">{t('profile.language') || 'Language'}</h3>
                </div>
                <button onClick={() => setShowLangPicker(false)} className="p-1.5 rounded-xl hover:bg-surface-soft">
                  <X size={18} className="text-ink-soft" />
                </button>
              </div>
              <div className="overflow-y-auto flex-1 px-5 py-4 space-y-2 hide-scrollbar">
                {LANGUAGES.map((l) => (
                  <button
                    key={l.code}
                    onClick={() => handleSelectLang(l.code, l.label)}
                    className={`w-full flex items-center justify-between p-3.5 rounded-xl border transition-colors ${
                      lang === l.code
                        ? 'bg-brand-soft border-brand/30 text-brand-ink'
                        : 'bg-surface-soft border-border text-ink hover:bg-surface-hover'
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <span className="text-xl">{l.flag}</span>
                      <span className="text-sm font-semibold">{l.label}</span>
                    </div>
                    {lang === l.code && <CheckCircle2 size={16} />}
                  </button>
                ))}
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* FAQ Modal */}
      <AnimatePresence>
        {showFaq && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-end md:items-center justify-center bg-black/65 backdrop-blur-sm p-0 md:p-4"
            onClick={() => setShowFaq(false)}
          >
            <motion.div
              initial={{ y: 40, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              exit={{ y: 40, opacity: 0 }}
              onClick={(e) => e.stopPropagation()}
              className="w-full md:max-w-lg bg-surface rounded-t-3xl md:rounded-3xl border border-border-strong flex flex-col max-h-[85vh] shadow-float"
            >
              <div className="flex items-center justify-between px-5 pt-5 pb-3 border-b border-border">
                <div className="flex items-center gap-2">
                  <HelpCircle size={16} className="text-brand-ink" />
                  <h3 className="text-base font-bold text-ink">Frequently Asked Questions</h3>
                </div>
                <button onClick={() => setShowFaq(false)} className="p-1.5 rounded-xl hover:bg-surface-soft">
                  <X size={18} className="text-ink-soft" />
                </button>
              </div>
              <div className="overflow-y-auto flex-1 px-5 py-4 space-y-5 hide-scrollbar">
                {[
                  {
                    q: 'How do DOGS task & referral rewards work?',
                    a: 'Each completed mission pays +10 DOGS. Inviting a friend who completes 3 tasks unlocks +100 DOGS in the DOGS Campaign Vault. Wallet withdrawals start at 50 DOGS.',
                  },
                  {
                    q: 'How do I earn daily 50 DOGS codes?',
                    a: 'Every day at 17:00 IST, a new 50 DOGS bounty code is posted in @Tasky_Official and @TaskyOfficialCommunity. Enter it inside Redeem Bounty Code.',
                  },
                  {
                    q: 'Why is my submitted task pending?',
                    a: 'Manual URL/screenshot tasks await review and non-YouTube submissions auto-approve after 1 hour.',
                  },
                  {
                    q: 'How do GRAM withdrawals work?',
                    a: 'Complete 50 daily ads in the Gram tab, add | Tasky 🐾 to your Telegram name, connect your TON wallet, and request withdrawal.',
                  },
                ].map((faq, i) => (
                  <div key={i}>
                    <h4 className="text-sm font-bold text-ink mb-1">{faq.q}</h4>
                    <p className="text-xs text-ink-soft leading-relaxed">{faq.a}</p>
                  </div>
                ))}
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Privacy Policy Modal */}
      <AnimatePresence>
        {showPrivacy && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-end md:items-center justify-center bg-black/65 backdrop-blur-sm p-0 md:p-4"
            onClick={() => setShowPrivacy(false)}
          >
            <motion.div
              initial={{ y: 40, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              exit={{ y: 40, opacity: 0 }}
              onClick={(e) => e.stopPropagation()}
              className="w-full md:max-w-lg bg-surface rounded-t-3xl md:rounded-3xl border border-border-strong flex flex-col max-h-[85vh] shadow-float"
            >
              <div className="flex items-center justify-between px-5 pt-5 pb-3 border-b border-border">
                <div className="flex items-center gap-2">
                  <Lock size={16} className="text-brand-ink" />
                  <h3 className="text-base font-bold text-ink">Privacy Policy</h3>
                </div>
                <button onClick={() => setShowPrivacy(false)} className="p-1.5 rounded-xl hover:bg-surface-soft">
                  <X size={18} className="text-ink-soft" />
                </button>
              </div>
              <div className="overflow-y-auto flex-1 px-5 py-4 space-y-4 hide-scrollbar">
                {[
                  {
                    title: '1. Information We Collect',
                    body: 'Tasky collects your Telegram User ID, first name, username, task activity, referral counts, and wallet addresses you voluntarily submit for payouts. We never collect passwords or payment cards.',
                  },
                  {
                    title: '2. Usage & Security',
                    body: 'Data is used strictly to credit balances, run anti-fraud verification, and execute TON/USDT withdrawals. Contact @Bonkcs99 for account inquiries.',
                  },
                ].map((section, i) => (
                  <div key={i}>
                    <h4 className="text-sm font-bold text-ink mb-1">{section.title}</h4>
                    <p className="text-xs text-ink-soft leading-relaxed">{section.body}</p>
                  </div>
                ))}
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* White Paper Modal */}
      <AnimatePresence>
        {showWhitepaper && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-end md:items-center justify-center bg-black/65 backdrop-blur-sm p-0 md:p-4"
            onClick={() => setShowWhitepaper(false)}
          >
            <motion.div
              initial={{ y: 40, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              exit={{ y: 40, opacity: 0 }}
              onClick={(e) => e.stopPropagation()}
              className="w-full md:max-w-lg bg-surface rounded-t-3xl md:rounded-3xl border border-border-strong flex flex-col max-h-[85vh] shadow-float"
            >
              <div className="flex items-center justify-between px-5 pt-5 pb-3 border-b border-border">
                <div className="flex items-center gap-2">
                  <FileText size={16} className="text-brand-ink" />
                  <div>
                    <h3 className="text-base font-bold text-ink leading-tight">White Paper</h3>
                    <p className="text-[10px] font-mono text-ink-soft">Tasky Ecosystem · v2.0</p>
                  </div>
                </div>
                <button onClick={() => setShowWhitepaper(false)} className="p-1.5 rounded-xl hover:bg-surface-soft">
                  <X size={18} className="text-ink-soft" />
                </button>
              </div>
              <div className="overflow-y-auto flex-1 px-5 py-4 space-y-4 hide-scrollbar">
                <div className="bg-surface-soft border border-border rounded-2xl p-4">
                  <p className="font-mono text-[10px] font-bold text-brand-ink uppercase tracking-widest mb-1.5">
                    Abstract
                  </p>
                  <p className="text-xs text-ink-soft leading-relaxed">
                    Tasky bridges everyday Telegram users to TON micro-earnings through verified missions (+10 DOGS), daily check-ins, 50-ad GRAM quests, NFT compute miners, and automated Jetton payouts.
                  </p>
                </div>
                {[
                  {
                    title: 'Multi-Asset Utility',
                    body: '• DOGS: Earned from missions (+10 DOGS), 7-day check-ins, daily bounty codes (+50 DOGS), and referrals (+100 DOGS).\n• GRAM: Earned via 50-Ad daily quests and NFT Digital Miners.\n• TASKY: Platform loyalty credits redeemable in the Treasury.',
                  },
                  {
                    title: 'Anti-Fraud & Automated Settlement',
                    body: 'Database-level transaction locking, Telegram suffix checks, and automated on-chain TON Jetton transfers guarantee fair reward distribution.',
                  },
                ].map((section, i) => (
                  <div key={i}>
                    <h4 className="text-sm font-bold text-ink mb-1">{section.title}</h4>
                    <p className="text-xs text-ink-soft leading-relaxed whitespace-pre-line">{section.body}</p>
                  </div>
                ))}
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
  );
}

export default function ProfileWithErrorBoundary(props) {
  return (
    <ErrorBoundary>
      <Profile {...props} />
    </ErrorBoundary>
  );
}

class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, error: null };
  }
  static getDerivedStateFromError(error) {
    return { hasError: true, error };
  }
  render() {
    if (this.state.hasError) {
      return (
        <div className="p-8 h-full flex items-center justify-center text-center bg-bg">
          <div className="text-danger p-4 border border-danger/30 bg-danger-soft rounded-xl overflow-auto w-full max-w-md">
            <h2 className="font-bold mb-2">Profile Render Error</h2>
            <pre className="text-xs text-left">{this.state.error?.toString()}</pre>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
