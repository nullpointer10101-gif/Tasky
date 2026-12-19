import React from 'react';
import { Sparkles } from 'lucide-react';

export default function DopamineBalanceTicker({
  balance = 0,
  gramBalance = 0,
  dogsBalance = 0,
  speedPerHour = 5.0,
  usdtRate = (10000 / 1.5)
}) {
  const baseBalance = Number(balance) || 0;
  const usdtValue = (baseBalance / (Number(usdtRate) || (10000 / 1.5))).toFixed(2);

  const formattedGram = Number(gramBalance || 0).toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 4
  });

  const formattedDogs = Number(dogsBalance || 0).toLocaleString(undefined, {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2
  });

  return (
    <div className="relative z-10 flex flex-col items-center w-full">
      {/* Title */}
      <p className="text-[11px] font-black text-white/75 uppercase tracking-[0.2em] mb-4 flex items-center gap-1.5">
        <Sparkles size={11} className="text-amber-300 animate-pulse" />
        LIVE PORTFOLIO BALANCES
      </p>

      {/* 3-Currency Grid: TASKY (USDT), GRAM, DOGS */}
      <div className="grid grid-cols-3 gap-2.5 w-full">
        {/* TASKY / USDT */}
        <div className="bg-white/10 backdrop-blur-md border border-white/10 rounded-[1.25rem] p-3 flex flex-col items-center justify-center text-center shadow-inner">
          <div className="w-10 h-10 rounded-full bg-white/5 border border-white/10 flex items-center justify-center mb-2 p-1">
            <img
              src="https://cryptologos.cc/logos/tether-usdt-logo.png"
              alt="USDT"
              className="w-8 h-8 object-contain"
              onError={(e) => {
                e.target.src = 'https://assets.coingecko.com/coins/images/325/large/Tether.png';
              }}
            />
          </div>
          <span className="text-[9px] font-black text-white/65 uppercase tracking-wider mb-0.5">TASKY (USD)</span>
          <span className="text-sm sm:text-base font-mono font-black text-white tracking-tight">${usdtValue}</span>
          <span className="text-[9px] font-bold text-white/55 truncate max-w-full">{Math.floor(baseBalance).toLocaleString()} TSK</span>
        </div>

        {/* GRAM */}
        <div className="bg-white/10 backdrop-blur-md border border-white/10 rounded-[1.25rem] p-3 flex flex-col items-center justify-center text-center shadow-inner">
          <div className="w-10 h-10 rounded-full bg-white/5 border border-white/10 flex items-center justify-center mb-2 p-1">
            <img
              src="https://cryptologos.cc/logos/toncoin-ton-logo.png"
              alt="GRAM"
              className="w-8 h-8 object-contain"
              onError={(e) => {
                e.target.src = 'https://assets.coingecko.com/coins/images/17980/large/ton_token.png';
              }}
            />
          </div>
          <span className="text-[9px] font-black text-cyan-200/80 uppercase tracking-wider mb-0.5">GRAM</span>
          <span className="text-sm sm:text-base font-mono font-black text-white tracking-tight">{formattedGram}</span>
          <span className="text-[9px] font-bold text-cyan-200/65">TON Token</span>
        </div>

        {/* DOGS Currency */}
        <div className="bg-amber-400/15 backdrop-blur-md border border-amber-300/40 rounded-[1.25rem] p-3 flex flex-col items-center justify-center text-center shadow-inner">
          <div className="w-10 h-10 rounded-full bg-amber-400/20 border border-amber-300/40 flex items-center justify-center mb-2 text-xl">
            🦴
          </div>
          <span className="text-[9px] font-black text-amber-200 uppercase tracking-wider mb-0.5">DOGS</span>
          <span className="text-sm sm:text-base font-mono font-black text-white tracking-tight">{formattedDogs}</span>
          <span className="text-[9px] font-bold text-amber-200/75">Min 50 Withdraw</span>
        </div>
      </div>
    </div>
  );
}
