import React from 'react';
import { Flame, Clock, AlertTriangle } from 'lucide-react';
import { useTranslation } from '../i18n/I18nContext';

export default function StreakFlameBadge({ streakDays = 0, lastCheckin }) {
  const { t } = useTranslation();
  const streak = Number(streakDays) || 0;
  const TWENTY_FOUR_HOURS = 24 * 60 * 60 * 1000;
  const FORTY_EIGHT_HOURS = 48 * 60 * 60 * 1000;

  let hoursUntilReset = 24;
  let isUnderRisk = false;
  let checkedInToday = false;

  if (lastCheckin) {
    const elapsed = Date.now() - new Date(lastCheckin).getTime();
    if (elapsed < TWENTY_FOUR_HOURS) {
      checkedInToday = true;
    } else if (elapsed < FORTY_EIGHT_HOURS) {
      hoursUntilReset = Math.max(1, Math.floor((FORTY_EIGHT_HOURS - elapsed) / (1000 * 60 * 60)));
      isUnderRisk = true;
    }
  }

  let tierLabel = t('streak.active');
  let toneClass = 'bg-warning-soft text-warning border-warning/25';
  if (streak >= 8) {
    tierLabel = t('streak.apex');
    toneClass = 'bg-brand-soft text-brand-ink border-brand/25';
  } else if (streak >= 4) {
    tierLabel = t('streak.rising');
  }

  return (
    <div className="bg-surface border border-border rounded-2xl px-4 py-3 flex items-center justify-between gap-3 shadow-soft">
      <div className="flex items-center gap-3 min-w-0">
        <div className={`w-9 h-9 rounded-xl border flex items-center justify-center shrink-0 ${toneClass}`}>
          <Flame size={17} />
        </div>
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="font-mono text-sm font-bold text-ink tabular-nums">
              {t('streak.daysCount', { count: streak })}
            </span>
            <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border ${toneClass}`}>
              {tierLabel}
            </span>
          </div>
          <p className="text-[11px] text-ink-soft truncate mt-0.5">
            {checkedInToday
              ? t('streak.verifiedToday')
              : isUnderRisk
              ? t('streak.riskWarning', { hours: hoursUntilReset })
              : t('streak.stackDaily')}
          </p>
        </div>
      </div>

      {isUnderRisk ? (
        <span className="inline-flex items-center gap-1 text-[10px] font-mono font-semibold text-danger bg-danger-soft px-2.5 py-1 rounded-lg border border-danger/20 shrink-0 tabular-nums">
          <AlertTriangle size={12} /> {hoursUntilReset}h
        </span>
      ) : (
        <span className="inline-flex items-center gap-1 text-[10px] font-mono font-semibold text-ink-soft bg-surface-soft px-2.5 py-1 rounded-lg border border-border shrink-0">
          <Clock size={12} /> {checkedInToday ? t('streak.synced') : t('streak.ready')}
        </span>
      )}
    </div>
  );
}
