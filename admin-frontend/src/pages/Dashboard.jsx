import React, { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import {
  Users,
  CheckSquare,
  Coins,
  Activity,
  Tv,
  Calendar,
  RotateCcw,
  ListChecks,
  Pickaxe,
  Wallet,
  Eye,
  Gift,
  Upload,
  Zap,
  Star,
  UserCheck,
  UserPlus,
  Clock,
  Gem,
  History,
  ArrowUpRight,
  ArrowDownToLine,
  RefreshCw,
} from 'lucide-react';
import api from '../api';

function getActionMeta(action) {
  if (!action) {
    return {
      icon: Activity,
      color: 'text-ink-soft',
      bg: 'bg-surface-muted',
      border: 'border-border',
      label: 'Active',
    };
  }

  const a = action.toLowerCase();

  if (a.includes('registered'))
    return { icon: UserCheck, color: 'text-emerald-500', bg: 'bg-emerald-500/10', border: 'border-emerald-500/20', label: 'Registered' };
  if (a.includes('check-in') || a.includes('checkin') || a.includes('daily'))
    return { icon: Calendar, color: 'text-amber-500', bg: 'bg-amber-500/10', border: 'border-amber-500/20', label: 'Daily Check-in' };
  if (a.includes('spin'))
    return { icon: RotateCcw, color: 'text-fuchsia-500', bg: 'bg-fuchsia-500/10', border: 'border-fuchsia-500/20', label: 'Spin' };
  if (a.includes('completed a task'))
    return { icon: CheckSquare, color: 'text-emerald-500', bg: 'bg-emerald-500/10', border: 'border-emerald-500/20', label: 'Completed Task' };
  if (a.includes('viewed tasks') || a.includes('/tasks'))
    return { icon: ListChecks, color: 'text-indigo-500', bg: 'bg-indigo-500/10', border: 'border-indigo-500/20', label: 'Viewed Tasks' };
  if (a.includes('mining start') || a.includes('started mining'))
    return { icon: Pickaxe, color: 'text-orange-500', bg: 'bg-orange-500/10', border: 'border-orange-500/20', label: 'Started Mining' };
  if (a.includes('mining claim') || a.includes('claimed mining'))
    return { icon: Coins, color: 'text-amber-500', bg: 'bg-amber-500/10', border: 'border-amber-500/20', label: 'Mining Reward' };
  if (a.includes('wallet') || a.includes('bound wallet'))
    return { icon: Wallet, color: 'text-cyan-500', bg: 'bg-cyan-500/10', border: 'border-cyan-500/20', label: 'Wallet Bound' };
  if (a.includes('gram ad') || a.includes('watch-ad') || a.includes('watched gram'))
    return { icon: Tv, color: 'text-violet-500', bg: 'bg-violet-500/10', border: 'border-violet-500/20', label: 'Watched Gram Ad' };
  if (a.includes('gram claim') || a.includes('0.02 gram'))
    return { icon: Gift, color: 'text-pink-500', bg: 'bg-pink-500/10', border: 'border-pink-500/20', label: 'Claimed GRAM' };
  if (a.includes('gram wallet') || a.includes('gram address'))
    return { icon: Wallet, color: 'text-teal-500', bg: 'bg-teal-500/10', border: 'border-teal-500/20', label: 'Updated GRAM Wallet' };
  if (a.includes('upload') || a.includes('proof'))
    return { icon: Upload, color: 'text-blue-500', bg: 'bg-blue-500/10', border: 'border-blue-500/20', label: 'Uploaded Proof' };
  if (a.includes('special offer') || a.includes('/offers'))
    return { icon: Star, color: 'text-amber-500', bg: 'bg-amber-500/10', border: 'border-amber-500/20', label: 'Viewed Offers' };
  if (a.includes('/profile') || a.includes('/users/'))
    return { icon: Users, color: 'text-sky-500', bg: 'bg-sky-500/10', border: 'border-sky-500/20', label: 'Viewed Profile' };
  if (a.includes('/leaderboard'))
    return { icon: Zap, color: 'text-amber-500', bg: 'bg-amber-500/10', border: 'border-amber-500/20', label: 'Leaderboard' };
  if (a.includes('visited') || a.startsWith('/'))
    return { icon: Eye, color: 'text-ink-soft', bg: 'bg-surface-muted', border: 'border-border', label: 'Browsed App' };

  return { icon: Activity, color: 'text-ink-soft', bg: 'bg-surface-muted', border: 'border-border', label: action };
}

export default function Dashboard() {
  const [stats, setStats] = useState(null);
  const [refreshing, setRefreshing] = useState(false);
  const [activeFeedTab, setActiveFeedTab] = useState('activity');

  useEffect(() => {
    fetchStats();
    const interval = setInterval(() => fetchStats(true), 30000);
    return () => clearInterval(interval);
  }, []);

  const fetchStats = async (silent = false) => {
    if (!silent) setRefreshing(true);
    try {
      const { data } = await api.get('/stats');
      setStats(data);
    } catch (e) {
      console.error(e);
    } finally {
      setRefreshing(false);
    }
  };

  if (!stats) {
    return (
      <div className="p-6 md:p-8 max-w-7xl mx-auto space-y-6">
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
          {[...Array(5)].map((_, i) => (
            <div key={i} className="h-32 rounded-2xl bg-surface-soft border border-border animate-pulse" />
          ))}
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          {[...Array(3)].map((_, i) => (
            <div key={i} className="h-40 rounded-2xl bg-surface-soft border border-border animate-pulse" />
          ))}
        </div>
      </div>
    );
  }

  const statCards = [
    {
      title: 'Total Users',
      value: Number(stats.totalUsers || 0).toLocaleString(),
      icon: Users,
      accent: 'text-blue-500 bg-blue-500/10',
    },
    {
      title: 'Online (5m)',
      value: Number(stats.onlineUsers || 0).toLocaleString(),
      icon: Activity,
      accent: 'text-brand bg-brand-soft',
    },
    {
      title: 'User GRAM Bal',
      value: `${Number(stats.totalCirculatingGram || 0).toFixed(3)}`,
      suffix: 'GRAM',
      icon: Gem,
      accent: 'text-cyan-500 bg-cyan-500/10',
    },
    {
      title: 'Circulating TASKY',
      value: Number(stats.totalCirculatingTasky || 0).toLocaleString(),
      icon: Coins,
      accent: 'text-emerald-500 bg-emerald-500/10',
    },
    {
      title: 'New Today (24h)',
      value: Number(stats.newUsersToday ?? 0).toLocaleString(),
      icon: UserPlus,
      accent: 'text-pink-500 bg-pink-500/10',
    },
  ];

  const watchingGramAdsCount = (stats.activeUsersList || []).filter(
    (u) =>
      u.lastAction &&
      (u.lastAction.toLowerCase().includes('gram ad') ||
        u.lastAction.toLowerCase().includes('watch-ad') ||
        u.lastAction.toLowerCase().includes('watched gram'))
  ).length;

  const gigaAds = Number(stats.todayGigapubAds || 0);
  const adexiumAds = Number(stats.todayAdexiumAds || stats.todayMonetagAds || 0);
  const adTotal = Math.max(1, gigaAds + adexiumAds);
  const gigaPct = Math.round((gigaAds / adTotal) * 100);

  const actionQueues = [
    {
      label: 'Task Reviews',
      count: stats.pendingTasks || 0,
      to: '/reviews',
      icon: CheckSquare,
    },
    {
      label: 'DOGS Payouts',
      count: stats.pendingDogsWithdrawals || 0,
      to: '/dogs-campaign',
      icon: Gift,
    },
    {
      label: 'Gram Daily Claims',
      count: stats.pendingGramClaims || 0,
      to: '/gram-claims',
      icon: Gem,
    },
    {
      label: 'GRAM Withdrawals',
      count: stats.pendingGramWithdrawals || 0,
      to: '/gram-withdrawals',
      icon: Coins,
    },
    {
      label: 'TASKY Withdrawals',
      count: stats.pendingWithdrawals || 0,
      to: '/withdrawals',
      icon: ArrowDownToLine,
    },
  ];

  return (
    <div className="p-4 md:p-8 pb-16 max-w-7xl mx-auto space-y-6">
      {/* Header Strip */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <span className="text-[11px] font-mono uppercase tracking-wider text-brand font-semibold">
            Real-Time Infrastructure
          </span>
          <h1 className="font-display text-2xl md:text-3xl font-bold text-ink tracking-tight mt-0.5">
            Operations Overview
          </h1>
        </div>
        <div className="flex items-center gap-2.5 self-start sm:self-auto">
          <button
            type="button"
            onClick={() => fetchStats(false)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-surface-soft border border-border text-xs font-semibold text-ink-soft hover:text-ink hover:bg-surface-hover transition-colors"
          >
            <RefreshCw size={14} className={refreshing ? 'animate-spin' : ''} />
            Sync
          </button>
          <Link
            to="/treasury-status"
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-brand text-brand-ink text-xs font-semibold hover:opacity-95 transition-opacity"
          >
            <Wallet size={14} />
            Treasury &amp; Wallets
            <ArrowUpRight size={14} />
          </Link>
        </div>
      </div>

      {/* Primary KPI Grid */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 md:gap-4">
        {statCards.map((stat, i) => (
          <div
            key={i}
            className="bg-surface-soft border border-border rounded-2xl p-4 md:p-5 flex flex-col justify-between gap-4"
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-ink-soft">{stat.title}</span>
              <div className={`w-8 h-8 rounded-xl flex items-center justify-center ${stat.accent}`}>
                <stat.icon size={15} />
              </div>
            </div>
            <div className="flex items-baseline gap-1.5">
              <span className="font-mono text-2xl md:text-3xl font-bold text-ink tabular-nums tracking-tight">
                {stat.value}
              </span>
              {stat.suffix && (
                <span className="font-mono text-[11px] font-semibold text-ink-faint">
                  {stat.suffix}
                </span>
              )}
            </div>
          </div>
        ))}
      </div>

      {/* Pending Review Queues */}
      <div className="bg-surface-soft border border-border rounded-2xl p-4 md:p-5">
        <div className="flex items-center justify-between mb-3">
          <h2 className="font-display text-sm font-bold text-ink">Pending Approval Queues</h2>
          <span className="text-[11px] font-mono text-ink-faint">Click queue to inspect</span>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5">
          {actionQueues.map((q) => {
            const Icon = q.icon;
            const hasPending = q.count > 0;
            return (
              <Link
                key={q.to}
                to={q.to}
                className={`p-3 rounded-xl border flex items-center justify-between gap-2 transition-colors ${
                  hasPending
                    ? 'bg-rose-500/5 border-rose-500/25 hover:bg-rose-500/10'
                    : 'bg-bg border-border hover:bg-surface-hover'
                }`}
              >
                <div className="flex items-center gap-2 min-w-0">
                  <Icon
                    size={15}
                    className={hasPending ? 'text-rose-500 shrink-0' : 'text-ink-faint shrink-0'}
                  />
                  <span className="text-xs font-medium text-ink truncate">{q.label}</span>
                </div>
                <span
                  className={`font-mono text-xs font-bold tabular-nums px-2 py-0.5 rounded-full ${
                    hasPending
                      ? 'bg-rose-500 text-white'
                      : 'bg-surface-soft text-ink-faint border border-border'
                  }`}
                >
                  {q.count}
                </span>
              </Link>
            );
          })}
        </div>
      </div>

      {/* Gram Ads + Daily Claims Bento Row */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* Ad Telemetry */}
        <div className="bg-surface-soft border border-border rounded-2xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Tv size={16} className="text-violet-500" />
              <h2 className="font-display text-sm font-bold text-ink">Ad Network Volume</h2>
            </div>
            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-mono font-semibold bg-emerald-500/10 text-emerald-500">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
              {watchingGramAdsCount} Watching
            </span>
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div className="p-3.5 rounded-xl bg-bg border border-border">
              <span className="text-[10px] font-mono uppercase text-ink-faint block">Today</span>
              <span className="font-mono text-2xl font-bold text-ink tabular-nums mt-1 block">
                {Number(stats.todayGramAds ?? 0).toLocaleString()}
              </span>
            </div>
            <div className="p-3.5 rounded-xl bg-bg border border-border">
              <span className="text-[10px] font-mono uppercase text-ink-faint block">Yesterday</span>
              <span className="font-mono text-2xl font-bold text-ink-soft tabular-nums mt-1 block">
                {Number(stats.yesterdayGramAds ?? 0).toLocaleString()}
              </span>
            </div>
            <div className="p-3.5 rounded-xl bg-bg border border-border">
              <span className="text-[10px] font-mono uppercase text-ink-faint block">Live Now</span>
              <span className="font-mono text-2xl font-bold text-emerald-500 tabular-nums mt-1 block">
                {watchingGramAdsCount}
              </span>
            </div>
          </div>

          {/* Provider Split Bar */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-[11px] font-mono">
              <span className="text-indigo-400">
                GigaPub: {gigaAds.toLocaleString()} ({gigaPct}%)
              </span>
              <span className="text-cyan-400">
                Adexium/Other: {adexiumAds.toLocaleString()} ({100 - gigaPct}%)
              </span>
            </div>
            <div className="w-full h-2 rounded-full bg-bg border border-border overflow-hidden flex">
              <div className="h-full bg-indigo-500" style={{ width: `${gigaPct}%` }} />
              <div className="h-full bg-cyan-500" style={{ width: `${100 - gigaPct}%` }} />
            </div>
          </div>
        </div>

        {/* Gram Daily Claims */}
        <div className="bg-surface-soft border border-border rounded-2xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Gem size={16} className="text-amber-500" />
              <h2 className="font-display text-sm font-bold text-ink">Gram Daily Claims</h2>
            </div>
            <Link
              to="/gram-claims"
              className="text-[11px] font-mono font-semibold text-brand hover:underline"
            >
              Pending: {stats.pendingGramClaims ?? 0} →
            </Link>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="p-3.5 rounded-xl bg-bg border border-border">
              <span className="text-[10px] font-mono uppercase text-ink-faint block">Today</span>
              <span className="font-mono text-2xl font-bold text-amber-500 tabular-nums mt-1 block">
                {Number(stats.todayGramClaims ?? 0).toLocaleString()}
              </span>
              <span className="text-[10px] font-mono text-ink-faint mt-1 block tabular-nums">
                Paid {stats.todayPaidGramClaims || 0} ({Number(stats.todayPaidGramAmount || 0).toFixed(2)} G)
              </span>
            </div>

            <div className="p-3.5 rounded-xl bg-bg border border-border">
              <span className="text-[10px] font-mono uppercase text-ink-faint block">Yesterday</span>
              <span className="font-mono text-2xl font-bold text-ink-soft tabular-nums mt-1 block">
                {Number(stats.yesterdayGramClaims ?? 0).toLocaleString()}
              </span>
              <span className="text-[10px] font-mono text-ink-faint mt-1 block tabular-nums">
                Paid {stats.yesterdayPaidGramClaims || 0} ({Number(stats.yesterdayPaidGramAmount || 0).toFixed(2)} G)
              </span>
            </div>

            <div className="p-3.5 rounded-xl bg-bg border border-border">
              <span className="text-[10px] font-mono uppercase text-ink-faint block">Review</span>
              <span
                className={`font-mono text-2xl font-bold tabular-nums mt-1 block ${
                  (stats.pendingGramClaims ?? 0) > 0 ? 'text-rose-500' : 'text-emerald-500'
                }`}
              >
                {stats.pendingGramClaims ?? 0}
              </span>
              <span className="text-[10px] font-mono text-ink-faint mt-1 block">
                {(stats.pendingGramClaims ?? 0) > 0 ? 'Awaiting approval' : 'Queue cleared'}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Live Telemetry & Registrations */}
      <div className="bg-surface-soft border border-border rounded-2xl p-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
          <div className="inline-flex bg-bg p-1 rounded-xl border border-border w-fit">
            <button
              type="button"
              onClick={() => setActiveFeedTab('activity')}
              className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                activeFeedTab === 'activity'
                  ? 'bg-brand text-brand-ink'
                  : 'text-ink-soft hover:text-ink'
              }`}
            >
              <Activity size={13} />
              Live Activity ({stats.activeUsersList?.length || 0})
            </button>
            <button
              type="button"
              onClick={() => setActiveFeedTab('new_users')}
              className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                activeFeedTab === 'new_users'
                  ? 'bg-brand text-brand-ink'
                  : 'text-ink-soft hover:text-ink'
              }`}
            >
              <UserPlus size={13} />
              24h Registrations ({stats.newUsersToday ?? 0})
            </button>
          </div>
          <span className="text-[11px] font-mono text-ink-faint">Auto-refreshes every 30s</span>
        </div>

        {activeFeedTab === 'activity' ? (
          !stats.activeUsersList || stats.activeUsersList.length === 0 ? (
            <div className="text-center py-10 text-ink-faint text-xs font-mono bg-bg rounded-xl border border-border">
              No active users in the last 5 minutes.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 max-h-[440px] overflow-y-auto pr-1">
              {stats.activeUsersList.map((user, idx) => {
                const meta = getActionMeta(user.lastAction);
                const IconComp = meta.icon;
                return (
                  <div
                    key={idx}
                    className="bg-bg border border-border rounded-xl p-3 flex items-center gap-3"
                  >
                    <div className="w-8 h-8 rounded-lg bg-brand-soft text-brand flex items-center justify-center shrink-0 text-xs font-mono font-bold">
                      {(user.first_name || '?')[0].toUpperCase()}
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="font-semibold text-ink text-xs truncate">
                        {user.first_name || 'No Name'}
                      </p>
                      <p className="text-[11px] text-ink-faint font-mono truncate">
                        @{user.username || user.telegram_id}
                      </p>
                    </div>
                    <div className="flex flex-col items-end gap-1 shrink-0">
                      <span
                        className={`inline-flex items-center gap-1 text-[10px] font-mono font-semibold px-2 py-0.5 rounded-md border ${meta.bg} ${meta.color} ${meta.border}`}
                      >
                        <IconComp size={10} />
                        {meta.label}
                      </span>
                      <span className="text-[10px] font-mono text-ink-faint tabular-nums">
                        {Math.max(0, Math.round((Date.now() - user.timestamp) / 1000))}s ago
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )
        ) : !stats.newUsersList || stats.newUsersList.length === 0 ? (
          <div className="text-center py-10 text-ink-faint text-xs font-mono bg-bg rounded-xl border border-border">
            No new users in the last 24 hours.
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 max-h-[440px] overflow-y-auto pr-1">
            {stats.newUsersList.map((u, idx) => (
              <div
                key={idx}
                className="bg-bg border border-border rounded-xl p-3 flex items-center gap-3"
              >
                <div className="w-8 h-8 rounded-lg bg-pink-500/10 text-pink-500 flex items-center justify-center shrink-0 text-xs font-mono font-bold">
                  {(u.first_name || '?')[0].toUpperCase()}
                </div>
                <div className="flex-1 min-w-0">
                  <p className="font-semibold text-ink text-xs truncate">
                    {u.first_name || 'No Name'}
                  </p>
                  <p className="text-[11px] text-ink-faint font-mono truncate">
                    @{u.username || u.telegram_id}
                  </p>
                </div>
                <div className="text-right shrink-0">
                  <div className="flex items-center justify-end gap-1 text-[10px] font-mono text-ink-soft tabular-nums">
                    <Clock size={9} />
                    {new Date(u.created_at).toLocaleTimeString([], {
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </div>
                  <p className="text-[10px] font-mono text-ink-faint">
                    {new Date(u.created_at).toLocaleDateString([], {
                      month: 'short',
                      day: 'numeric',
                    })}
                  </p>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
