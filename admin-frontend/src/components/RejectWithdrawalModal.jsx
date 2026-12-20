import React, { useState, useEffect } from 'react';
import { XCircle, RotateCcw, Ban, AlertTriangle } from 'lucide-react';

export default function RejectWithdrawalModal({
  isOpen,
  onClose,
  onConfirm,
  userName = 'User',
  amount = '0',
  token = 'DOGS',
  defaultReason = '',
  isProcessing = false,
}) {
  const [reason, setReason] = useState(defaultReason);
  const [shouldRefund, setShouldRefund] = useState(true);

  useEffect(() => {
    if (isOpen) {
      setReason(defaultReason || '');
      setShouldRefund(true);
    }
  }, [isOpen, defaultReason]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="bg-[#0f0a1e] border border-rose-500/30 rounded-2xl p-6 w-full max-w-md space-y-4 shadow-2xl"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-rose-500/15 border border-rose-500/30 flex items-center justify-center text-rose-400">
              <AlertTriangle size={18} />
            </div>
            <div>
              <h3 className="text-base font-black text-white">Reject Withdrawal</h3>
              <p className="text-xs text-white/50">
                {userName} · <span className="font-mono font-bold text-amber-400">{amount} {token}</span>
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-white/40 hover:text-white text-sm font-bold px-2 py-1"
          >
            ✕
          </button>
        </div>

        {/* Refund Decision Selector */}
        <div className="space-y-2">
          <label className="text-[11px] font-bold uppercase tracking-wider text-white/50 block">
            Refund Decision
          </label>
          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => setShouldRefund(true)}
              className={`p-3 rounded-xl border text-left transition-all ${
                shouldRefund
                  ? 'bg-emerald-500/15 border-emerald-400 text-emerald-300 shadow-sm'
                  : 'bg-white/5 border-white/10 text-white/50 hover:bg-white/10'
              }`}
            >
              <div className="flex items-center gap-1.5 text-xs font-black">
                <RotateCcw size={14} /> Refund User
              </div>
              <p className="text-[10px] opacity-80 mt-1 font-mono">
                +{amount} {token} returned
              </p>
            </button>

            <button
              type="button"
              onClick={() => setShouldRefund(false)}
              className={`p-3 rounded-xl border text-left transition-all ${
                !shouldRefund
                  ? 'bg-rose-500/20 border-rose-400 text-rose-300 shadow-sm'
                  : 'bg-white/5 border-white/10 text-white/50 hover:bg-white/10'
              }`}
            >
              <div className="flex items-center gap-1.5 text-xs font-black">
                <Ban size={14} /> No Refund
              </div>
              <p className="text-[10px] opacity-80 mt-1 font-mono">
                0 {token} returned (forfeit)
              </p>
            </button>
          </div>
        </div>

        <div className="space-y-1.5">
          <label className="text-[11px] font-bold uppercase tracking-wider text-white/50 block">
            Rejection Reason
          </label>
          <textarea
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Enter reason shown to user..."
            rows={3}
            className="w-full bg-white/5 border border-white/10 rounded-xl px-3 py-2 text-white text-xs font-medium placeholder-white/25 focus:outline-none focus:border-rose-500/40 resize-none"
          />
        </div>

        <div className="flex gap-2 pt-1">
          <button
            type="button"
            onClick={onClose}
            className="flex-1 py-2.5 rounded-xl bg-white/5 text-white/60 text-xs font-black hover:bg-white/10 transition-colors"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => onConfirm({ reason: reason.trim(), refund: shouldRefund })}
            disabled={isProcessing}
            className={`flex-[1.5] py-2.5 rounded-xl text-xs font-black flex items-center justify-center gap-1.5 transition-colors disabled:opacity-50 ${
              shouldRefund
                ? 'bg-amber-500/20 text-amber-300 border border-amber-500/35 hover:bg-amber-500/30'
                : 'bg-rose-500/25 text-rose-300 border border-rose-500/40 hover:bg-rose-500/35'
            }`}
          >
            <XCircle size={14} />
            {shouldRefund ? 'Reject & Refund' : 'Reject (No Refund)'}
          </button>
        </div>
      </div>
    </div>
  );
}
