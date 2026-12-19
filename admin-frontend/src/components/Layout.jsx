import React, { useState, useEffect } from 'react';
import { NavLink, Outlet, useNavigate, useLocation } from 'react-router-dom';
import {
  LayoutDashboard,
  CheckSquare,
  ArrowDownToLine,
  Settings,
  PlusSquare,
  LogOut,
  Users,
  Send,
  Server,
  Menu,
  X,
  PlaySquare,
  Gift,
  Coins,
  Tv,
  Activity,
  Sparkles,
  ArrowDownLeft,
  Wallet,
  Zap,
  Trophy,
  Sun,
  Moon,
  Command,
} from 'lucide-react';
import api from '../api';
import { useTheme } from '../ThemeContext';

function Badge({ count }) {
  if (!count || count <= 0) return null;
  return (
    <span className="ml-auto min-w-[20px] h-5 px-1.5 rounded-full bg-rose-500 text-white text-[10px] font-mono font-bold flex items-center justify-center tabular-nums">
      {count > 99 ? '99+' : count}
    </span>
  );
}

export default function Layout({ setAuth }) {
  const navigate = useNavigate();
  const location = useLocation();
  const { theme, toggleTheme } = useTheme();
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const [badges, setBadges] = useState({
    pendingTasks: 0,
    pendingWithdrawals: 0,
    pendingGramClaims: 0,
    pendingGramWithdrawals: 0,
    pendingDogsWithdrawals: 0,
  });

  useEffect(() => {
    const fetchBadges = async () => {
      try {
        const { data } = await api.get('/stats');
        setBadges({
          pendingTasks: data.pendingTasks || 0,
          pendingWithdrawals: data.pendingWithdrawals || 0,
          pendingGramClaims: data.pendingGramClaims || 0,
          pendingGramWithdrawals: data.pendingGramWithdrawals || 0,
          pendingDogsWithdrawals: data.pendingDogsWithdrawals || 0,
        });
      } catch (_) {}
    };
    fetchBadges();
    const interval = setInterval(fetchBadges, 60000);
    return () => clearInterval(interval);
  }, []);

  const handleLogout = () => {
    localStorage.removeItem('tasky_admin_password');
    setAuth(false);
    navigate('/login');
  };

  const navGroups = [
    {
      title: 'Workspace',
      items: [
        { path: '/', label: 'Overview', icon: LayoutDashboard },
        { path: '/treasury-status', label: 'Treasury & System', icon: Wallet },
        { path: '/live-activity', label: 'Live Telemetry', icon: Activity },
        { path: '/users', label: 'Directory', icon: Users },
      ],
    },
    {
      title: 'Queues & Payouts',
      items: [
        { path: '/reviews', label: 'Task Reviews', icon: CheckSquare, badge: badges.pendingTasks },
        { path: '/dogs-campaign', label: 'DOGS Campaign', icon: Gift, badge: badges.pendingDogsWithdrawals },
        { path: '/withdrawals', label: 'TASKY Withdrawals', icon: ArrowDownToLine, badge: badges.pendingWithdrawals },
        { path: '/gram-claims', label: 'Gram Daily Claims', icon: Coins, badge: badges.pendingGramClaims },
        { path: '/gram-withdrawals', label: 'GRAM Withdrawals', icon: Coins, badge: badges.pendingGramWithdrawals },
        { path: '/gram-deposits', label: 'GRAM Deposits', icon: ArrowDownLeft },
        { path: '/reactor-claims', label: 'Reactor Claims', icon: Zap },
      ],
    },
    {
      title: 'Growth & Operations',
      items: [
        { path: '/tasks', label: 'Manage Tasks', icon: PlusSquare },
        { path: '/promocodes', label: 'Daily Bounty Codes', icon: Gift },
        { path: '/broadcast', label: 'Broadcast Engine', icon: Send },
        { path: '/ads', label: 'Campaigns & Ads', icon: PlaySquare },
        { path: '/gram-watchers', label: 'Gram Watchers', icon: Tv },
        { path: '/leaderboard-rewards', label: 'Leaderboard Rewards', icon: Trophy },
        { path: '/championship-payouts', label: 'Championship Payouts', icon: Trophy },
        { path: '/special-offers', label: 'Special Offers', icon: Gift },
        { path: '/nft-holders', label: 'NFT Holders', icon: Sparkles },
      ],
    },
    {
      title: 'Infrastructure',
      items: [
        { path: '/machines', label: 'Mining Machines', icon: Server },
        { path: '/settings', label: 'Dynamic Config', icon: Settings },
        { path: '/system-settings', label: 'System Controls', icon: Server },
      ],
    },
  ];

  const allItems = navGroups.flatMap((g) => g.items);
  const currentItem = allItems.find((i) =>
    i.path === '/' ? location.pathname === '/' : location.pathname.startsWith(i.path)
  );

  const totalPending =
    badges.pendingTasks +
    badges.pendingWithdrawals +
    badges.pendingGramClaims +
    badges.pendingGramWithdrawals +
    badges.pendingDogsWithdrawals;

  return (
    <div className="flex h-screen bg-bg text-ink overflow-hidden">
      {/* Mobile Overlay */}
      {isSidebarOpen && (
        <div
          className="md:hidden fixed inset-0 bg-black/50 backdrop-blur-sm z-40"
          onClick={() => setIsSidebarOpen(false)}
        />
      )}

      {/* Desktop + Mobile Sidebar */}
      <aside
        className={`w-68 shrink-0 bg-surface-soft border-r border-border flex flex-col fixed inset-y-0 left-0 z-50 transform ${
          isSidebarOpen ? 'translate-x-0' : '-translate-x-full'
        } md:relative md:translate-x-0 transition-transform duration-200 ease-out`}
      >
        {/* Brand Header */}
        <div className="h-16 px-5 flex items-center justify-between border-b border-border shrink-0">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-xl bg-brand text-brand-ink flex items-center justify-center shrink-0">
              <Command size={16} />
            </div>
            <div>
              <h1 className="font-display text-sm font-bold text-ink leading-tight">
                Tasky Control
              </h1>
              <p className="text-[10px] font-mono text-ink-faint uppercase tracking-wider">
                Workspace v2
              </p>
            </div>
          </div>
          <button
            type="button"
            className="md:hidden text-ink-soft hover:text-ink p-1.5 rounded-lg hover:bg-surface-hover"
            onClick={() => setIsSidebarOpen(false)}
            aria-label="Close sidebar"
          >
            <X size={18} />
          </button>
        </div>

        {/* Navigation Groups */}
        <nav className="flex-1 px-3 py-4 space-y-5 overflow-y-auto hide-scrollbar">
          {navGroups.map((group) => (
            <div key={group.title}>
              <div className="px-3 mb-1.5 text-[10px] font-mono font-semibold uppercase tracking-wider text-ink-faint">
                {group.title}
              </div>
              <div className="space-y-0.5">
                {group.items.map((item) => (
                  <NavLink
                    key={item.path}
                    to={item.path}
                    end={item.path === '/'}
                    onClick={() => setIsSidebarOpen(false)}
                    className={({ isActive }) =>
                      `flex items-center gap-2.5 px-3 py-2 rounded-xl text-[13px] font-medium transition-colors ${
                        isActive
                          ? 'bg-brand-soft text-brand font-semibold'
                          : 'text-ink-soft hover:text-ink hover:bg-surface-hover'
                      }`
                    }
                  >
                    <item.icon size={15} className="shrink-0" />
                    <span className="flex-1 truncate">{item.label}</span>
                    <Badge count={item.badge} />
                  </NavLink>
                ))}
              </div>
            </div>
          ))}
        </nav>

        {/* Bottom Utility Controls */}
        <div className="p-3 border-t border-border space-y-2 shrink-0">
          <button
            type="button"
            onClick={toggleTheme}
            className="flex items-center justify-between px-3 py-2 w-full rounded-xl text-xs font-medium text-ink-soft hover:text-ink bg-surface border border-border hover:bg-surface-hover transition-colors"
          >
            <span className="flex items-center gap-2">
              {theme === 'dark' ? <Moon size={14} /> : <Sun size={14} />}
              {theme === 'dark' ? 'Obsidian Dark' : 'Alabaster Light'}
            </span>
            <span className="font-mono text-[10px] text-ink-faint uppercase">Switch</span>
          </button>

          <button
            type="button"
            onClick={handleLogout}
            className="flex items-center justify-center gap-2 px-3 py-2 w-full rounded-xl text-xs font-semibold text-rose-500 bg-rose-500/10 hover:bg-rose-500/15 border border-rose-500/20 transition-colors"
          >
            <LogOut size={14} />
            Lock Vault
          </button>
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden bg-bg">
        {/* Top Utility Header */}
        <header className="h-16 px-4 md:px-8 border-b border-border bg-surface-soft/80 backdrop-blur-md flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setIsSidebarOpen(true)}
              className="md:hidden relative p-2 rounded-xl bg-surface border border-border text-ink-soft hover:text-ink"
              aria-label="Open navigation"
            >
              <Menu size={18} />
              {totalPending > 0 && (
                <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full bg-rose-500 text-white text-[9px] font-mono font-bold flex items-center justify-center">
                  {totalPending > 99 ? '99+' : totalPending}
                </span>
              )}
            </button>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="text-[11px] font-mono text-ink-faint hidden sm:inline">
                  tasky / admin
                </span>
                <span className="text-ink-faint hidden sm:inline">/</span>
                <h2 className="font-display text-sm sm:text-base font-bold text-ink truncate">
                  {currentItem?.label || 'Operations'}
                </h2>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            {totalPending > 0 && (
              <button
                type="button"
                onClick={() => navigate('/reviews')}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-500 text-xs font-mono font-semibold hover:bg-rose-500/15 transition-colors tabular-nums"
              >
                <span className="w-1.5 h-1.5 rounded-full bg-rose-500 animate-pulse" />
                {totalPending} Pending
              </button>
            )}
            <button
              type="button"
              onClick={toggleTheme}
              className="p-2 rounded-xl bg-surface border border-border text-ink-soft hover:text-ink hover:bg-surface-hover transition-colors"
              aria-label="Toggle theme"
              title="Toggle Dark / Light Theme"
            >
              {theme === 'dark' ? <Sun size={16} /> : <Moon size={16} />}
            </button>
          </div>
        </header>

        {/* Scrollable Page Viewport */}
        <main className="flex-1 overflow-y-auto bg-bg">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
