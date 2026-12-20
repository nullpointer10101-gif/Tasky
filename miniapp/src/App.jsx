import { useState, useEffect, useRef, createContext, useContext } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import Header from './components/Header'
import BottomNav from './components/BottomNav'
import SidebarNav from './components/SidebarNav'
import { ThemeProvider } from './ThemeContext'
import Home from './pages/Home'
import Tasks from './pages/Tasks'
import Referral from './pages/Referral'
import Wallet from './pages/Wallet'
import Profile from './pages/Profile'
import DogsPlans from './pages/DogsPlans'
import Gram from './pages/Gram'
import Toast from './components/Toast'
import WalletManager from './components/WalletManager'
import WithdrawalPopup from './components/WithdrawalPopup'
import SpecialOfferPopup from './components/SpecialOfferPopup'
import CyberReactorModal, { CyberReactorFloatingBubble } from './components/CyberReactorModal'
import DogsCampaignModal, { DogsCampaignFloatingBubble } from './components/DogsCampaignModal'
import PromoCodeModal from './components/PromoCodeModal'
import { registerUser } from './api'
import { initAdexium, initMiniAds } from './adUtils'
import { AdminProvider } from './AdminContext'
import ChannelVerification from './components/ChannelVerification'

export const ToastContext = createContext(null);
export const useToast = () => useContext(ToastContext);



// Resolve Telegram user or fallback for localhost dev
const getTelegramUser = () => {
  try {
    const tg = window.Telegram?.WebApp
    if (tg?.initDataUnsafe?.user?.id) {
      tg.ready()
      tg.expand()
      if (tg.disableVerticalSwipes) {
        tg.disableVerticalSwipes()
      }
      return tg.initDataUnsafe.user
    }
  } catch (_) {}
  return { id: 123456, first_name: 'Test', username: 'testuser' }
}

const PAGES = { home: Home, tasks: Tasks, referral: Referral, plans: DogsPlans, rig: DogsPlans, wallet: Wallet, profile: Profile, gram: Gram }

export default function App() {
  const [activePage, setActivePage] = useState('home')
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false)
  const [user, setUser] = useState(null)
  const [tgUser] = useState(getTelegramUser)
  const [toast, setToast] = useState(null)
  const [maintenance, setMaintenance] = useState(false)
  const [networkError, setNetworkError] = useState(false)
  const [isReactorModalOpen, setIsReactorModalOpen] = useState(false)
  const [isDogsCampaignOpen, setIsDogsCampaignOpen] = useState(false)
  const [isPromoModalOpen, setIsPromoModalOpen] = useState(() => {
    try {
      const sp = window.Telegram?.WebApp?.initDataUnsafe?.start_param || new URLSearchParams(window.location.search).get('startapp') || '';
      return String(sp).trim().toLowerCase() === 'redeem';
    } catch {
      return false;
    }
  })
  const [dismissedVerification, setDismissedVerification] = useState(() => {
    try {
      return localStorage.getItem('tasky_verification_v3_dismissed') === 'true';
    } catch {
      return false;
    }
  })
  const mainScrollRef = useRef(null)

  useEffect(() => {
    if (mainScrollRef.current) {
      mainScrollRef.current.scrollTo({ top: 0, behavior: 'instant' })
    }
  }, [activePage])

  const boot = async () => {
    try {
      // Robust ref extraction supporting Telegram Mobile SDK, query params, and URL hash
      let ref = window.Telegram?.WebApp?.initDataUnsafe?.start_param || null;
      
      if (!ref) {
        const urlParams = new URLSearchParams(window.location.search);
        ref = urlParams.get('tgWebAppStartParam') || urlParams.get('startapp') || urlParams.get('start') || urlParams.get('ref') || null;
      }

      if (!ref && window.location.hash) {
        const hashClean = window.location.hash.startsWith('#') ? window.location.hash.substring(1) : window.location.hash;
        const hashParams = new URLSearchParams(hashClean);
        ref = hashParams.get('tgWebAppStartParam') || hashParams.get('startapp') || hashParams.get('start') || hashParams.get('ref') || null;
      }

      if (ref) {
        ref = String(ref).trim();
      }
      
      setNetworkError(false);
      const { data, error } = await registerUser({
        telegram_id: tgUser.id,
        username: tgUser.username,
        first_name: tgUser.first_name,
        ref,
      })
      if (error) {
        console.error("Boot error:", error);
        if (error === 'MAINTENANCE_MODE' || String(error).includes('503')) {
          setMaintenance(true)
        } else if (String(error).includes('Network Error') || String(error).includes('timeout') || String(error).includes('502') || String(error).includes('504')) {
          setNetworkError(true)
        } else {
          // If it's another error, set user fallback state so it doesn't hang
          setUser({ 
            ...tgUser, 
            telegram_id: tgUser.id,
            balance: 0,
            total_earned: 0,
            task_earnings: 0,
            referral_earnings: 0,
            streak_days: 0,
            created_at: new Date().toISOString(),
            tasks_done: 0,
            spins_available: 0,
            spins_used_today: 0,
            is_banned: false
          }) 
          setToast({ message: String(error), type: 'error' })
        }
      } else if (data) {
        setUser(data)
        setNetworkError(false)
      }
    } catch (err) {
      console.error("[App] Uncaught exception during boot:", err);
      setNetworkError(true);
    }
  }

  useEffect(() => {
    boot();
    initMiniAds();
    initAdexium();
  }, [tgUser]);


  const refreshUser = async () => {
    try {
      const { getUser } = await import('./api')
      const { data, error } = await getUser(tgUser.id)
      if (error === 'MAINTENANCE_MODE' || String(error).includes('503')) {
        setMaintenance(true)
      } else if (data) {
        setUser(data)
        setNetworkError(false)
        return data
      }
    } catch (e) {
      console.warn('[App] Background refreshUser error ignored:', e);
    }
    return null
  }

  const lastRefreshRef = useRef(0);
  const lastChannelCheckRef = useRef(0);

  const checkLiveChannelsOnResume = async (telegramId) => {
    if (!telegramId) return;
    try {
      const { getChannelStatus } = await import('./api');
      const { data } = await getChannelStatus(telegramId);
      if (data && Array.isArray(data.definitive_missing) && data.definitive_missing.length > 0) {
        setUser((prev) =>
          prev
            ? {
                ...prev,
                channels_v3_verified: false,
                missing_channels: data.definitive_missing,
              }
            : prev
        );
      }
    } catch (_) {}
  };

  useEffect(() => {
    console.log('[App] Mounted. Adding visibility change listener.');
    if (window.Telegram?.WebApp) {
      window.Telegram.WebApp.ready();
      window.Telegram.WebApp.expand();
      if (window.Telegram.WebApp.disableVerticalSwipes) {
        window.Telegram.WebApp.disableVerticalSwipes();
      }
    }
    
    const handleVisibilityChange = () => {
      console.log(`[App] Visibility changed to: ${document.visibilityState}`);
      if (document.visibilityState === 'visible') {
        const now = Date.now();
        if (now - lastChannelCheckRef.current > 8_000) {
          lastChannelCheckRef.current = now;
          checkLiveChannelsOnResume(tgUser?.id);
        }
        // 60-second cooldown — prevents hammering /api/user on every app resume
        if (now - lastRefreshRef.current > 60_000) {
          lastRefreshRef.current = now;
          console.log('[App] App resumed from background. Triggering refreshUser()...');
          refreshUser();
        } else {
          console.log('[App] App resumed but skipping refreshUser() — last refresh was <60s ago.');
        }
      } else if (document.visibilityState === 'hidden') {
        console.log('[App] App backgrounded.');
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    
    // Telegram viewportChanged: only used for expand(), NOT for data refresh
    // (visibilitychange already handles the resume case above)
    const handleViewportChanged = (e) => {
      if (!e.isStateStable) return;
      if (window.Telegram?.WebApp) {
        window.Telegram.WebApp.expand();
      }
      console.log('[App] Telegram viewportChanged event fired.');
    };

    // Removed forced dark hex colors so ThemeProvider dynamically controls Telegram WebApp header & background colors

    if (window.Telegram?.WebApp?.onEvent) {
      window.Telegram.WebApp.onEvent('viewportChanged', handleViewportChanged);
    }

    return () => {
      console.log('[App] Unmounting. Removing visibility listeners.');
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      if (window.Telegram?.WebApp?.offEvent) {
        window.Telegram.WebApp.offEvent('viewportChanged', handleViewportChanged);
      }
    };
  }, []); // tgUser is stable from initial state

  const showToast = (message, type = 'success') => {
    setToast({ message, type })
  }

  const ActivePage = PAGES[activePage]

  if (maintenance) {
    return (
      <ThemeProvider>
        <div className="h-screen w-full flex flex-col items-center justify-center bg-bg px-6 text-center architectural-grid">
          <div className="max-w-sm w-full bg-surface border border-border rounded-3xl p-8 shadow-soft">
            <div className="w-14 h-14 bg-warning-soft border border-warning/25 rounded-2xl flex items-center justify-center mx-auto mb-5">
              <svg className="w-7 h-7 text-warning" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
              </svg>
            </div>
            <h1 className="font-display text-xl font-bold text-ink mb-2">Scheduled Maintenance</h1>
            <p className="text-xs text-ink-soft leading-relaxed mb-6">Tasky workspace is undergoing a brief system upgrade. Please check back in a few minutes.</p>
            <button onClick={() => window.location.reload()} className="w-full py-2.5 rounded-xl bg-brand text-white font-semibold text-sm hover:opacity-90 transition-opacity">
              Reload Workspace
            </button>
          </div>
        </div>
      </ThemeProvider>
    );
  }

  if (networkError) {
    return (
      <ThemeProvider>
        <div className="h-screen w-full flex flex-col items-center justify-center bg-bg px-6 text-center architectural-grid">
          <div className="max-w-sm w-full bg-surface border border-border rounded-3xl p-8 shadow-soft">
            <div className="w-14 h-14 bg-danger-soft border border-danger/25 rounded-2xl flex items-center justify-center mx-auto mb-5">
              <svg className="w-7 h-7 text-danger" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M8.111 16.404a5.5 5.5 0 017.778 0M12 20h.01m-7.08-7.071c3.904-3.905 10.236-3.905 14.141 0M1.394 9.393c5.857-5.857 15.355-5.857 21.213 0" />
              </svg>
            </div>
            <h1 className="font-display text-xl font-bold text-ink mb-2">Connection Interrupted</h1>
            <p className="text-xs text-ink-soft leading-relaxed mb-6">Unable to reach Tasky servers. Verify your internet connection or disable any VPN/Proxy and retry.</p>
            <button onClick={() => { setNetworkError(false); boot(); }} className="w-full py-2.5 rounded-xl bg-brand text-white font-semibold text-sm hover:opacity-90 transition-opacity">
              Retry Connection
            </button>
          </div>
        </div>
      </ThemeProvider>
    );
  }

  if (!user) {
    return (
      <ThemeProvider>
        <div className="h-screen w-full flex flex-col items-center justify-center bg-bg relative overflow-hidden px-6 text-center architectural-grid">
          <motion.div
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.35 }}
            className="max-w-xs w-full bg-surface border border-border rounded-3xl p-8 shadow-soft flex flex-col items-center"
          >
            <div className="w-16 h-16 rounded-2xl bg-brand text-white flex items-center justify-center shadow-lg mb-5">
              <svg width="30" height="30" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                <path d="M4 7.5L12 3L20 7.5V16.5L12 21L4 16.5V7.5Z" stroke="currentColor" strokeWidth="2.1" strokeLinejoin="round" />
                <path d="M9 12L11 14L15.5 9.5" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </div>

            <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.2em] text-brand-ink bg-brand-soft px-2.5 py-1 rounded-full mb-3">
              Tasky Financial OS
            </span>

            <h1 className="font-display text-2xl font-bold text-ink tracking-tight mb-1.5">
              TASKY
            </h1>
            <p className="text-xs text-ink-soft leading-relaxed mb-6">
              Multi-asset missions, instant TON payouts &amp; compute mining.
            </p>

            <div className="w-full space-y-2">
              <div className="w-full h-1.5 bg-surface-soft rounded-full overflow-hidden">
                <motion.div
                  initial={{ x: '-100%' }}
                  animate={{ x: '100%' }}
                  transition={{ repeat: Infinity, duration: 1.2, ease: 'easeInOut' }}
                  className="w-1/2 h-full bg-brand rounded-full"
                />
              </div>
              <p className="font-mono text-[10px] text-ink-faint uppercase tracking-widest">
                Authenticating Session
              </p>
            </div>
          </motion.div>
        </div>
      </ThemeProvider>
    );
  }

  if (user.is_banned) {
    const openBanSupport = () => {
      const url = 'https://t.me/Bonkcs99';
      try {
        window.Telegram?.WebApp?.HapticFeedback?.selectionChanged?.();
        if (window.Telegram?.WebApp?.openTelegramLink) {
          window.Telegram.WebApp.openTelegramLink(url);
          return;
        }
        if (window.Telegram?.WebApp?.openLink) {
          window.Telegram.WebApp.openLink(url);
          return;
        }
      } catch (_) {}
      window.open(url, '_blank', 'noopener,noreferrer');
    };

    return (
      <ThemeProvider>
        <div className="h-screen w-full flex flex-col items-center justify-center bg-bg px-6 text-center architectural-grid">
          <div className="max-w-sm w-full bg-surface border border-border rounded-3xl p-8 shadow-soft">
            <div className="w-14 h-14 bg-danger-soft border border-danger/25 rounded-2xl flex items-center justify-center mx-auto mb-5">
              <svg className="w-7 h-7 text-danger" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M18.364 18.364A9 9 0 005.636 5.636m12.728 12.728A9 9 0 015.636 5.636m12.728 12.728L5.636 5.636" />
              </svg>
            </div>
            <h1 className="font-display text-xl font-bold text-ink mb-2">Banned by Administrator</h1>
            <p className="text-xs text-ink-soft leading-relaxed mb-4">
              Your account has been suspended by an administrator and can no longer access this workspace.
            </p>
            {user?.telegram_id && (
              <div className="mb-4 px-3 py-1.5 rounded-xl bg-surface-soft border border-border inline-block font-mono text-[11px] text-ink-soft">
                User ID: <span className="text-ink font-semibold">{user.telegram_id}</span>
              </div>
            )}
            <div className="pt-2 border-t border-border/70">
              <p className="text-[11px] text-ink-soft mb-3">
                Think this was a mistake? Contact official support to appeal:
              </p>
              <button
                type="button"
                onClick={openBanSupport}
                className="w-full py-2.5 px-4 rounded-xl bg-brand text-white text-xs font-bold hover:opacity-95 active:scale-[0.99] transition-all flex items-center justify-center gap-2"
              >
                <span>💬 Contact Support (@Bonkcs99)</span>
              </button>
              <a
                href="https://t.me/Bonkcs99"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-block mt-2.5 text-[11px] font-mono text-brand-ink hover:underline"
              >
                https://t.me/Bonkcs99
              </a>
            </div>
          </div>
        </div>
      </ThemeProvider>
    );
  }

  if (!user.channels_v3_verified) {
    return (
      <ThemeProvider>
        <ToastContext.Provider value={{ showToast }}>
          <div className="flex flex-col h-full overflow-hidden bg-bg">
            <AnimatePresence>
              {toast && <Toast message={toast.message} type={toast.type} onClose={() => setToast(null)} />}
            </AnimatePresence>
            <ChannelVerification 
              user={user} 
              setUser={setUser} 
              refreshUser={refreshUser} 
              tgUser={tgUser}
              onDismiss={() => {
                try {
                  localStorage.setItem('tasky_verification_v3_dismissed', 'true');
                } catch (_) {}
                setDismissedVerification(true);
              }}
            />
          </div>
        </ToastContext.Provider>
      </ThemeProvider>
    );
  }

  return (
    <ThemeProvider>
      <AdminProvider user={user} tgUser={tgUser}>
        <ToastContext.Provider value={{ showToast }}>
          <div className="flex h-full w-full overflow-hidden bg-bg relative">
            <AnimatePresence>
              {toast && <Toast message={toast.message} type={toast.type} onClose={() => setToast(null)} />}
            </AnimatePresence>
            <WithdrawalPopup user={user} refreshUser={refreshUser} />
            <SpecialOfferPopup user={user} />
            <CyberReactorFloatingBubble user={user} onOpen={() => setIsReactorModalOpen(true)} />
            <CyberReactorModal isOpen={isReactorModalOpen} onClose={() => { setIsReactorModalOpen(false); refreshUser(); }} user={user} />
            {!isDogsCampaignOpen && (
              <DogsCampaignFloatingBubble user={user} onOpen={() => setIsDogsCampaignOpen(true)} />
            )}
            <DogsCampaignModal isOpen={isDogsCampaignOpen} onClose={() => { setIsDogsCampaignOpen(false); refreshUser(); }} user={user} tgUser={tgUser} refreshUser={refreshUser} />
            <PromoCodeModal isOpen={isPromoModalOpen} onClose={() => setIsPromoModalOpen(false)} user={user} onRedeemSuccess={() => refreshUser()} />
            <WalletManager user={user} refreshUser={refreshUser} />

            {/* Desktop/Tablet Workspace Sidebar */}
            <SidebarNav
              active={activePage}
              onChange={setActivePage}
              collapsed={sidebarCollapsed}
              onToggleCollapse={() => setSidebarCollapsed(c => !c)}
            />

            <div className="flex-1 flex flex-col min-w-0 h-full overflow-hidden">
              <Header user={user} navigate={setActivePage} activePage={activePage} />

              <main 
                ref={mainScrollRef}
                className="flex-1 w-full overflow-y-auto overflow-x-hidden hide-scrollbar pb-24 md:pb-10 relative" 
                style={{ 
                  WebkitOverflowScrolling: 'touch',
                  touchAction: 'pan-y'
                }}
              >
                <motion.div
                  key={activePage}
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.16, ease: 'easeOut' }}
                  className="w-full max-w-6xl mx-auto"
                >
                  <ActivePage
                    user={user}
                    tgUser={tgUser}
                    refreshUser={refreshUser}
                    navigate={setActivePage}
                    onOpenDogsCampaign={() => setIsDogsCampaignOpen(true)}
                    onOpenPromoModal={() => setIsPromoModalOpen(true)}
                  />
                </motion.div>
              </main>
            </div>

            <BottomNav active={activePage} onChange={setActivePage} user={user} />
          </div>
        </ToastContext.Provider>
      </AdminProvider>
    </ThemeProvider>
  )
}
