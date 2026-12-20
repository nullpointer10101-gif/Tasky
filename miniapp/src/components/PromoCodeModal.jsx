import React, { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Gift, X, Sparkles, Loader2, ArrowUpRight, ExternalLink } from 'lucide-react';
import { useToast } from '../App';
import triggerConfetti from '../confetti';
import { showRewardedAd } from '../adUtils';
import { BACKEND_URL } from '../api';

export default function PromoCodeModal({ isOpen, onClose, onRedeemSuccess, user }) {
  const [code, setCode] = useState('');
  const [isRedeeming, setIsRedeeming] = useState(false);
  const { showToast } = useToast();

  const handleRedeem = async () => {
    const cleanCode = code.trim().toUpperCase();
    if (!cleanCode) {
      showToast('Please enter a bounty code', 'error');
      return;
    }

    setIsRedeeming(true);
    try {
      const adResult = await showRewardedAd('main');
      if (!adResult.success) {
        showToast(adResult.error || 'You must watch the ad to claim the bounty!', 'error');
        setIsRedeeming(false);
        return;
      }

      const res = await fetch(`${BACKEND_URL}/api/promo/redeem`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ telegram_id: user?.telegram_id || '123456', code: cleanCode }),
      });

      const data = await res.json();

      if (data.success) {
        const fallbackMsg =
          Number(data.reward_dogs || 0) > 0
            ? `Redeemed +${data.reward_dogs} DOGS 🦴!`
            : `Redeemed ${data.reward_amount} TASKY!`;
        showToast(data.message || fallbackMsg, 'success');
        try {
          window.Telegram?.WebApp?.HapticFeedback?.notificationOccurred('success');
        } catch {}
        triggerConfetti({ particleCount: 150, spread: 90, origin: { y: 0.6 } });
        setCode('');
        if (onRedeemSuccess) {
          onRedeemSuccess(data.reward_dogs || data.reward_amount);
        }
        setTimeout(() => onClose(), 1500);
      } else {
        showToast(data.error || 'Failed to redeem code', 'error');
        try {
          window.Telegram?.WebApp?.HapticFeedback?.notificationOccurred('error');
        } catch {}
      }
    } catch (err) {
      console.error('Promo redeem error:', err);
      showToast('Connection error', 'error');
    } finally {
      setIsRedeeming(false);
    }
  };

  return (
    <AnimatePresence>
      {isOpen && (
        <div
          className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 backdrop-blur-sm p-4"
          onClick={onClose}
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: 16 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 16 }}
            transition={{ duration: 0.2 }}
            className="w-full max-w-sm rounded-3xl bg-surface border border-border overflow-hidden relative shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={onClose}
              className="absolute top-4 right-4 text-ink-faint hover:text-ink hover:bg-surface-soft transition-colors z-50 p-2 rounded-xl"
              aria-label="Close"
            >
              <X size={18} />
            </button>

            <div className="p-6">
              <div className="flex items-center gap-3 mb-5">
                <div className="w-11 h-11 rounded-2xl bg-brand-soft border border-brand/25 flex items-center justify-center text-brand shrink-0">
                  <Gift size={20} />
                </div>
                <div>
                  <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-brand block">
                    Daily Drop Code
                  </span>
                  <h2 className="font-display text-lg font-bold text-ink">Redeem Bounty</h2>
                </div>
              </div>

              <div className="p-3.5 rounded-2xl bg-surface-soft border border-border mb-4 flex items-center justify-between">
                <span className="text-xs text-ink-soft">Daily Bounty Payout</span>
                <span className="font-mono text-sm font-bold text-warning">+50 DOGS 🦴</span>
              </div>

              <p className="text-xs text-ink-soft mb-3.5 leading-relaxed">
                Enter today&apos;s daily code from the official channel to claim instant{' '}
                <strong className="text-ink">+50 DOGS 🦴</strong> rewards.
              </p>

              {/* Get Today's Code Button */}
              <button
                type="button"
                onClick={() => {
                  const url = 'https://t.me/Tasky_Official';
                  try {
                    if (window.Telegram?.WebApp?.openTelegramLink) {
                      window.Telegram.WebApp.openTelegramLink(url);
                      return;
                    }
                  } catch {}
                  window.open(url, '_blank', 'noopener,noreferrer');
                }}
                className="w-full mb-3.5 py-2.5 px-3.5 rounded-2xl bg-brand-soft hover:bg-brand/20 border border-brand/30 text-brand-ink font-semibold text-xs flex items-center justify-between gap-2 transition-colors active:scale-[0.99]"
              >
                <span className="flex items-center gap-2">
                  <Sparkles size={14} />
                  Get Today&apos;s Promo Code
                </span>
                <span className="inline-flex items-center gap-1 font-mono text-[10.5px] opacity-90">
                  @Tasky_Official <ExternalLink size={12} />
                </span>
              </button>

              <div className="mb-4">
                <input
                  type="text"
                  value={code}
                  onChange={(e) => setCode(e.target.value.toUpperCase())}
                  placeholder="TASKY..."
                  className="w-full bg-surface-soft border border-border rounded-2xl py-3.5 px-4 text-center font-mono text-lg font-bold text-ink placeholder:text-ink-faint focus:outline-none focus:border-brand transition-colors uppercase tracking-widest"
                  maxLength={20}
                  disabled={isRedeeming}
                />
              </div>

              <button
                type="button"
                onClick={handleRedeem}
                disabled={!code.trim() || isRedeeming}
                className="w-full py-3.5 rounded-2xl bg-brand hover:opacity-95 text-white font-semibold text-sm flex items-center justify-center gap-2 active:scale-[0.99] transition-all disabled:opacity-50"
              >
                {isRedeeming ? (
                  <>
                    <Loader2 size={16} className="animate-spin" />
                    Verifying Code...
                  </>
                ) : (
                  <>
                    <Sparkles size={16} />
                    Claim +50 DOGS Bounty
                    <ArrowUpRight size={15} />
                  </>
                )}
              </button>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
