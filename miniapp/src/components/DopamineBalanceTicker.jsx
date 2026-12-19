import React from 'react';
import { ArrowUpRight } from 'lucide-react';

export default function DopamineBalanceTicker({
  balance = 0,
  gramBalance = 0,
  dogsBalance = 0,
  speedPerHour = 5.0,
  usdtRate = 10000 / 1.5,
  onNavigate,
}) {
  const baseBalance = Number(balance) || 0;
  const usdtValue = (baseBalance / (Number(usdtRate) || 10000 / 1.5)).toFixed(2);

  const formattedGram = Number(gramBalance || 0).toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 4,
  });

  const formattedDogs = Number(dogsBalance || 0).toLocaleString(undefined, {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  });

  const assets = [
    {
      id: 'tasky',
      label: 'TASKY (USD)',
      primary: `$${usdtValue}`,
      secondary: `${Math.floor(baseBalance).toLocaleString()} TSK`,
      accentClass: 'bg-brand-soft text-brand-ink border-brand/20',
      dotColor: 'bg-brand',
      img: 'https://cryptologos.cc/logos/tether-usdt-logo.png',
      fallback: 'https://assets.coingecko.com/coins/images/325/large/Tether.png',
    },
    {
      id: 'gram',
      label: 'GRAM',
      primary: formattedGram,
      secondary: 'TON Token',
      accentClass: 'bg-sky/10 text-sky border-sky/20',
      dotColor: 'bg-sky',
      img: 'https://cryptologos.cc/logos/toncoin-ton-logo.png',
      fallback: 'https://assets.coingecko.com/coins/images/17980/large/ton_token.png',
    },
    {
      id: 'dogs',
      label: 'DOGS',
      primary: formattedDogs,
      secondary: 'Min 50 Withdraw',
      accentClass: 'bg-warning-soft text-warning border-warning/25',
      dotColor: 'bg-warning',
      emoji: '🦴',
    },
  ];

  return (
    <div className="w-full space-y-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-ink-soft">
            Portfolio Allocation
          </p>
          <div className="flex items-baseline gap-2.5 mt-1">
            <span className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-ink tabular-nums">
              ${usdtValue}
            </span>
            <span className="text-xs font-mono font-semibold text-success bg-success-soft px-2 py-0.5 rounded-full tabular-nums">
              +{Number(speedPerHour || 5).toFixed(1)}/hr
            </span>
          </div>
        </div>

        {onNavigate && (
          <button
            type="button"
            onClick={() => onNavigate('wallet')}
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-surface-soft hover:bg-surface-hover border border-border text-xs font-semibold text-ink transition-colors shrink-0"
          >
            Treasury <ArrowUpRight size={13} />
          </button>
        )}
      </div>

      {/* 3-Currency Hairline Strip */}
      <div className="grid grid-cols-3 gap-2.5">
        {assets.map((asset) => (
          <div
            key={asset.id}
            className="bg-surface-soft/80 border border-border rounded-xl p-3 flex flex-col justify-between gap-2 transition-colors hover:border-border-strong"
          >
            <div className="flex items-center justify-between gap-1.5">
              <div className="flex items-center gap-1.5 min-w-0">
                {asset.img ? (
                  <img
                    src={asset.img}
                    alt={asset.label}
                    className="w-5 h-5 object-contain shrink-0"
                    onError={(e) => {
                      e.target.src = asset.fallback;
                    }}
                  />
                ) : (
                  <span className="text-sm leading-none shrink-0">{asset.emoji}</span>
                )}
                <span className="text-[10px] font-semibold uppercase tracking-wider text-ink-soft truncate">
                  {asset.label}
                </span>
              </div>
              <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${asset.dotColor}`} />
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
