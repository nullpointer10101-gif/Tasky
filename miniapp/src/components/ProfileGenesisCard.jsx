import React from 'react';
import { ShieldCheck, Award, Cpu, Layers, Sparkles } from 'lucide-react';

export default function ProfileGenesisCard({ user, totalEarned = 0, balance = 0 }) {
  const displayName =
    user?.first_name ||
    user?.username ||
    (user?.telegram_id ? `User ${String(user.telegram_id).slice(-4)}` : 'Operator');
  const handle = user?.username ? `@${user.username}` : `ID ${user?.telegram_id || '—'}`;
  const initials = displayName
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((s) => s[0].toUpperCase())
    .join('') || 'TK';

  const level = Number(user?.mining_level || 1);
  const tierLabel =
    level >= 8 ? 'Principal Node' : level >= 4 ? 'Senior Operator' : level >= 2 ? 'Verified Miner' : 'Starter Pass';

  const suffixActive = Boolean(
    user?.gram_suffix_active ||
      (user?.first_name && String(user.first_name).includes('Tasky')) ||
      (user?.last_name && String(user.last_name).includes('Tasky'))
  );

  const badges = [
    {
      label: 'Identity',
      value: user?.channels_verified ? 'Verified' : 'Standard',
      icon: ShieldCheck,
      active: Boolean(user?.channels_verified),
    },
    {
      label: 'Rig Tier',
      value: `LVL ${level}`,
      icon: Cpu,
      active: level > 1,
    },
    {
      label: 'Name Tag',
      value: suffixActive ? 'Tasky Active' : 'Optional',
      icon: Sparkles,
      active: suffixActive,
    },
    {
      label: 'Streak',
      value: `${user?.checkin_streak || 0} Days`,
      icon: Award,
      active: (user?.checkin_streak || 0) > 0,
    },
  ];

  return (
    <div className="bg-surface border border-border rounded-3xl p-5 shadow-sm overflow-hidden relative">
      {/* Subtle architectural top bar */}
      <div className="flex items-start justify-between gap-4 mb-5">
        <div className="flex items-center gap-3.5 min-w-0">
          <div className="w-12 h-12 rounded-2xl bg-brand-soft border border-brand/25 flex items-center justify-center font-display font-bold text-base text-brand shrink-0">
            {initials}
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="font-display text-base font-bold text-ink truncate">{displayName}</h2>
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-mono font-semibold bg-brand-soft text-brand border border-brand/20">
                <Layers size={10} />
                {tierLabel}
              </span>
            </div>
            <p className="text-xs font-mono text-ink-faint truncate mt-0.5">{handle}</p>
          </div>
        </div>

        <div className="text-right shrink-0">
          <span className="text-[10px] font-mono uppercase tracking-wider text-ink-faint block">
            Pass ID
          </span>
          <span className="text-xs font-mono font-semibold text-ink tabular-nums">
            #{String(user?.telegram_id || '000000').slice(-6)}
          </span>
        </div>
      </div>

      {/* Balance Metrics Strip */}
      <div className="grid grid-cols-2 gap-3 mb-4">
        <div className="p-3.5 rounded-2xl bg-surface-soft border border-border">
          <span className="text-[11px] font-medium text-ink-faint block">Available TASKY</span>
          <span className="font-mono text-lg font-bold text-ink tabular-nums mt-0.5 block">
            {Math.floor(Number(balance || 0)).toLocaleString()}
          </span>
        </div>
        <div className="p-3.5 rounded-2xl bg-surface-soft border border-border">
          <span className="text-[11px] font-medium text-ink-faint block">Lifetime Mined</span>
          <span className="font-mono text-lg font-bold text-ink tabular-nums mt-0.5 block">
            {Math.floor(Number(totalEarned || 0)).toLocaleString()}
          </span>
        </div>
      </div>

      {/* Status Matrix */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        {badges.map((b) => {
          const Icon = b.icon;
          return (
            <div
              key={b.label}
              className="px-3 py-2.5 rounded-xl bg-surface-soft border border-border flex items-center gap-2"
            >
              <Icon
                size={14}
                className={b.active ? 'text-brand shrink-0' : 'text-ink-faint shrink-0'}
              />
              <div className="min-w-0">
                <span className="text-[10px] text-ink-faint block leading-none">{b.label}</span>
                <span className="text-[11px] font-semibold text-ink truncate block mt-1">
                  {b.value}
                </span>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
