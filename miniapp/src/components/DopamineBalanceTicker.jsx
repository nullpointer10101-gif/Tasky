import React from 'react';
import { ArrowUpRight, TrendingUp } from 'lucide-react';
import { useTranslation } from '../i18n/I18nContext';

export default function DopamineBalanceTicker({
  balance = 0,
  gramBalance = 0,
  dogsBalance = 0,
  speedPerHour = 5.0,
  usdtRate = 20000,
  onNavigate,
}) {
  const { t } = useTranslation();
  const safeUsdtRate = Number(usdtRate) > 0 ? Number(usdtRate) : 20000;
  const baseBalance = Number(balance) || 0;
  const gramNum = Number(gramBalance) || 0;
  const dogsNum = Number(dogsBalance) || 0;
  const usdtValue = (baseBalance / safeUsdtRate).toFixed(2);

  const formattedGram = gramNum.toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 4,
  });

  const formattedDogs = dogsNum.toLocaleString(undefined, {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  });

  // Normalized visual allocation shares (purely representational proportions)
  const taskyWeight = Math.max(12, Math.log10(baseBalance + 10) * 20);
  const gramWeight = Math.max(12, gramNum > 0 ? Math.log10(gramNum * 1000 + 10) * 18 : 12);
  const dogsWeight = Math.max(12, dogsNum > 0 ? Math.log10(dogsNum + 10) * 22 : 12);
  const totalW = taskyWeight + gramWeight + dogsWeight;
  const taskyPct = Math.round((taskyWeight / totalW) * 100);
  const gramPct = Math.round((gramWeight / totalW) * 100);
  const dogsPct = Math.max(0, 100 - taskyPct - gramPct);

  const assets = [
    {
      id: 'tasky',
      label: 'TASKY',
      primary: Math.floor(baseBalance).toLocaleString(),
      secondary: `≈ $${usdtValue} USDT`,
      barColor: 'bg-brand',
      ringClass: 'border-brand/25 hover:border-brand/50',
      badgeTone: 'text-brand-ink',
      img: 'https://cryptologos.cc/logos/tether-usdt-logo.png',
      fallback: 'https://assets.coingecko.com/coins/images/325/large/Tether.png',
    },
    {
      id: 'gram',
      label: 'GRAM',
      primary: formattedGram,
      secondary: t('ticker.gramMinPayout'),
      barColor: 'bg-sky',
      ringClass: 'border-sky/25 hover:border-sky/50',
      badgeTone: 'text-sky',
      img: 'https://cryptologos.cc/logos/toncoin-ton-logo.png',
      fallback: 'https://assets.coingecko.com/coins/images/17980/large/ton_token.png',
    },
    {
      id: 'dogs',
      label: 'DOGS',
      primary: formattedDogs,
      secondary: t('ticker.dogsMinPayout'),
      barColor: 'bg-warning',
      ringClass: 'border-warning/25 hover:border-warning/50',
      badgeTone: 'text-warning',
      emoji: '🦴',
    },
  ];

  return (
    <div className="w-full space-y-4">
      {/* Top Valuation Row */}
      <div className="flex items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <span className="text-[10.5px] font-mono font-semibold uppercase tracking-[0.16em] text-ink-soft">
              {t('ticker.taskyValuation')}
            </span>
            <span className="inline-flex items-center gap-1 text-[10px] font-mono font-bold text-success bg-success-soft border border-success/20 px-2 py-0.5 rounded-full tabular-nums">
              <TrendingUp size={10} />
              +{Number(speedPerHour || 5).toFixed(1)}/hr
            </span>
          </div>

          <div className="flex items-baseline gap-2 mt-1.5 flex-wrap">
            <span className="font-display text-4xl sm:text-[42px] font-bold tracking-tight text-ink tabular-nums leading-none">
              ${usdtValue}
            </span>
            <span className="text-xs font-mono font-semibold text-ink-faint">
              USDT eq. · {Math.round(safeUsdtRate).toLocaleString()} TSK = $1
            </span>
          </div>
        </div>

        {onNavigate && (
          <button
            type="button"
            onClick={() => onNavigate('wallet')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-surface-soft hover:bg-surface-hover border border-border-strong text-xs font-semibold text-ink transition-all active:scale-95 shrink-0 shadow-sm"
          >
            Treasury <ArrowUpRight size={14} className="text-brand-ink" />
          </button>
        )}
      </div>

      {/* Multi-Asset Visual Allocation Bar */}
      <div className="space-y-1.5">
        <div className="w-full h-1.5 rounded-full bg-surface-soft overflow-hidden flex gap-0.5 p-0.5 border border-border">
          <div
            className="h-full rounded-full bg-brand transition-all duration-500"
            style={{ width: `${taskyPct}%` }}
          />
          <div
            className="h-full rounded-full bg-sky transition-all duration-500"
            style={{ width: `${gramPct}%` }}
          />
          <div
            className="h-full rounded-full bg-warning transition-all duration-500"
            style={{ width: `${dogsPct}%` }}
          />
        </div>
      </div>

      {/* 3-Currency Asset Pills */}
      <div className="grid grid-cols-3 gap-2.5">
        {assets.map((asset) => (
          <div
            key={asset.id}
            className={`bg-surface-soft/75 backdrop-blur-sm border rounded-2xl p-3 flex flex-col justify-between gap-2.5 transition-colors ${asset.ringClass}`}
          >
            <div className="flex items-center justify-between gap-1.5">
              <div className="flex items-center gap-1.5 min-w-0">
                {asset.img ? (
                  <img
                    src={asset.img}
                    alt={asset.label}
                    className="w-5 h-5 object-contain shrink-0 rounded-full"
                    onError={(e) => {
                      e.target.src = asset.fallback;
                    }}
                  />
                ) : (
                  <span className="text-sm leading-none shrink-0">{asset.emoji}</span>
                )}
                <span className={`text-[10px] font-mono font-bold tracking-wider truncate ${asset.badgeTone}`}>
                  {asset.label}
                </span>
              </div>
              <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${asset.barColor}`} />
            </div>

            <div>
              <p className="font-mono text-sm sm:text-base font-bold text-ink tabular-nums tracking-tight truncate">
                {asset.primary}
              </p>
              <p className="text-[10px] font-medium text-ink-faint truncate mt-0.5 tabular-nums">
                {asset.secondary}
              </p>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
