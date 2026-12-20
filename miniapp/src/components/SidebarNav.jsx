import React from 'react';
import {
  LayoutGrid,
  CheckSquare,
  Crown,
  Sparkles,
  Gem,
  Users,
  Wallet,
  UserCircle2,
  Headphones,
  Sun,
  Moon,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';
import { useTheme } from '../ThemeContext';
import { openSupportChat } from './Header';

const SIDEBAR_GROUPS = [
  {
    title: 'Core',
    items: [
      { id: 'home', label: 'Overview', icon: LayoutGrid },
      { id: 'tasks', label: 'Missions', icon: CheckSquare, badge: '+10 DOGS' },
      { id: 'wallet', label: 'Treasury', icon: Wallet },
    ],
  },
  {
    title: 'Yield',
    items: [
      { id: 'plans', label: 'DOGS Plans', icon: Crown, badge: 'NEW' },
      { id: 'gram', label: '50-Ad Quest', icon: Sparkles },
      { id: 'nft', label: 'NFT Miners', icon: Gem },
    ],
  },
  {
    title: 'Network',
    items: [
      { id: 'referral', label: 'Partner Squad', icon: Users },
      { id: 'profile', label: 'Account', icon: UserCircle2 },
    ],
  },
];

export default function SidebarNav({ active, onChange, collapsed = false, onToggleCollapse }) {
  const { theme, toggleTheme } = useTheme();

  return (
    <aside
      className={`hidden md:flex flex-col bg-surface border-r border-border shrink-0 transition-all duration-200 ${
        collapsed ? 'w-[74px]' : 'w-[248px]'
      }`}
    >
      {/* Workspace Brand Header */}
      <div className="h-14 px-3.5 border-b border-border flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-blue-500 to-cyan-500 text-white flex items-center justify-center shrink-0 shadow-sm">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <path
                d="M4 7.5L12 3L20 7.5V16.5L12 21L4 16.5V7.5Z"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinejoin="round"
              />
              <path
                d="M9 12L11 14L15.5 9.5"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </div>
          {!collapsed && (
            <div className="min-w-0">
              <p className="font-display font-bold text-sm tracking-tight text-ink leading-none">
                TASKY
              </p>
              <p className="text-[10px] font-mono text-ink-soft mt-0.5 truncate">TON Rewards OS</p>
            </div>
          )}
        </div>
        {onToggleCollapse && (
          <button
            type="button"
            onClick={onToggleCollapse}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            className="w-7 h-7 rounded-lg hover:bg-surface-soft text-ink-soft hover:text-ink flex items-center justify-center transition-colors shrink-0"
          >
            {collapsed ? <ChevronRight size={15} /> : <ChevronLeft size={15} />}
          </button>
        )}
      </div>

      {/* Navigation Groups */}
      <nav className="flex-1 p-2.5 space-y-4 overflow-y-auto hide-scrollbar">
        {SIDEBAR_GROUPS.map((group) => (
          <div key={group.title} className="space-y-1">
            {!collapsed && (
              <div className="px-3 text-[10px] font-mono font-semibold uppercase tracking-wider text-ink-faint">
                {group.title}
              </div>
            )}
            {group.items.map(({ id, label, icon: Icon, badge }) => {
              const isActive = active === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => onChange(id)}
                  title={collapsed ? label : undefined}
                  className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-[13px] font-semibold transition-all ${
                    isActive
                      ? 'bg-brand-soft text-brand-ink border border-brand/25 shadow-sm'
                      : 'text-ink-soft hover:bg-surface-soft hover:text-ink border border-transparent'
                  } ${collapsed ? 'justify-center px-0' : ''}`}
                >
                  <Icon size={17} strokeWidth={isActive ? 2.2 : 1.85} className="shrink-0" />
                  {!collapsed && (
                    <>
                      <span className="flex-1 text-left truncate">{label}</span>
                      {badge && (
                        <span className="text-[9.5px] font-mono font-bold px-1.5 py-0.5 rounded-md bg-success-soft text-success">
                          {badge}
                        </span>
                      )}
                    </>
                  )}
                </button>
              );
            })}
          </div>
        ))}
      </nav>

      {/* Bottom Controls */}
      <div className="p-2.5 border-t border-border space-y-1.5">
        <button
          type="button"
          onClick={toggleTheme}
          title={theme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
          className={`w-full flex items-center gap-3 px-3 py-2 rounded-xl text-xs font-medium text-ink-soft hover:text-ink hover:bg-surface-soft transition-colors ${
            collapsed ? 'justify-center px-0' : ''
          }`}
        >
          {theme === 'dark' ? <Sun size={16} /> : <Moon size={16} />}
          {!collapsed && <span>{theme === 'dark' ? 'Light Theme' : 'Dark Theme'}</span>}
        </button>

        <button
          type="button"
          onClick={openSupportChat}
          title="Live Support (@Bonkcs99)"
          className={`w-full flex items-center gap-3 px-3 py-2 rounded-xl text-xs font-medium text-brand-ink bg-brand-soft/60 hover:bg-brand-soft transition-colors ${
            collapsed ? 'justify-center px-0' : ''
          }`}
        >
          <Headphones size={16} />
          {!collapsed && <span>Support @Bonkcs99</span>}
        </button>
      </div>
    </aside>
  );
}
