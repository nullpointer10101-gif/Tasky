import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  X,
  Sparkles,
  Loader2,
  Coins,
  Wallet,
  CheckCircle2,
  Clock,
  AlertCircle,
} from 'lucide-react';
import { useToast } from '../App';
import triggerConfetti from '../confetti';
import { getGramStatus, claimGramReward } from '../api';

export default function GramClaimModal({ isOpen, onClose, user, onClaimSuccess }) {
  const [gramAddress, setGramAddress] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [status, setStatus] = useState(null);
  const [loading, setLoading] = useState(true);
  const { showToast } = useToast();

  const fetchStatus = async () => {
    try {
      setLoading(true);
      const { data, error } = await getGramStatus(user?.telegram_id || '123456');
      if (error) {
        showToast(error, 'error');
      } else if (data) {
        setStatus(data);
        if (data.gram_wallet_address) {
          setGramAddress(data.gram_wallet_address);
        }
      }
    } catch (err) {
      console.error('Failed to fetch Gram claim status:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (isOpen && user?.telegram_id) {
      fetchStatus();
    }
  }, [isOpen, user]);

  const handleClaim = async () => {
    const cleanAddress = gramAddress.trim();
    if (!cleanAddress) {
      showToast('Please enter a Gram wallet address', 'error');
      return;
    }
    if (cleanAddress.length < 10) {
      showToast('Please enter a valid Gram wallet address', 'error');
      return;
    }

    setIsSubmitting(true);
    try {
      const { data, error } = await claimGramReward(user?.telegram_id || '123456', cleanAddress);
      if (error) {
        showToast(error, 'error');
        try {
          window.Telegram?.WebApp?.HapticFeedback?.notificationOccurred('error');
        } catch {}
      } else if (data && data.success) {
        showToast(data.message || 'Claim submitted successfully!', 'success');
        try {
          window.Telegram?.WebApp?.HapticFeedback?.notificationOccurred('success');
        } catch {}
        triggerConfetti({ particleCount: 150, spread: 90, origin: { y: 0.6 } });
        if (onClaimSuccess) onClaimSuccess();
        fetchStatus();
      }
    } catch (err) {
      console.error('Gram claim error:', err);
      showToast('Connection error', 'error');
    } finally {
      setIsSubmitting(false);
    }
  };

  const watchedToday = status?.ads_watched_today || 0;
  const requiredAds = status?.total_required_ads || 50;
  const pct = Math.min(100, (watchedToday / Math.max(1, requiredAds)) * 100);
  const unlocked = watchedToday >= requiredAds;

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
                <div className="w-11 h-11 rounded-2xl bg-warning/10 border border-warning/25 flex items-center justify-center text-warning shrink-0">
                  <Coins size={20} />
                </div>
                <div>
                  <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-warning block">
                    Daily Settlement
                  </span>
                  <h2 className="font-display text-lg font-bold text-ink">Claim 0.02 GRAM</h2>
                </div>
              </div>

              {loading ? (
                <div className="flex flex-col items-center justify-center py-10 space-y-2">
                  <Loader2 size={22} className="animate-spin text-brand" />
                  <span className="text-xs font-mono text-ink-faint">Fetching claim status...</span>
                </div>
              ) : (
                <div className="space-y-4">
                  {/* Progress Card */}
                  <div className="bg-surface-soft rounded-2xl p-4 border border-border">
                    <div className="flex justify-between items-center mb-2">
                      <span className="text-xs font-medium text-ink-soft">Daily Ad Progress</span>
                      <span className="text-xs font-mono font-bold text-ink tabular-nums">
                        {watchedToday} / {requiredAds}
                      </span>
                    </div>
                    <div className="w-full bg-surface h-2 rounded-full overflow-hidden border border-border">
                      <div
                        className={`h-full rounded-full transition-all duration-500 ${
                          unlocked ? 'bg-success' : 'bg-warning'
                        }`}
                        style={{ width: `${pct}%` }}
                      />
                    </div>

                    {!unlocked ? (
                      <p className="text-xs text-ink-faint mt-2.5 leading-relaxed">
                        Complete all {requiredAds} daily ads to unlock the 0.02 GRAM claim form.
                      </p>
                    ) : (
                      <p className="text-xs text-success mt-2.5 font-medium flex items-center gap-1.5">
                        <CheckCircle2 size={13} /> Daily ad quest completed
                      </p>
                    )}
                  </div>

                  {/* Status Banner */}
                  {status?.recent_claim && (
                    <div
                      className={`p-3.5 rounded-2xl text-xs font-medium border ${
                        status.recent_claim.status === 'pending'
                          ? 'bg-warning/10 border-warning/25 text-warning'
                          : status.recent_claim.status === 'approved'
                          ? 'bg-success/10 border-success/25 text-success'
                          : 'bg-danger/10 border-danger/25 text-danger'
                      }`}
                    >
                      <div className="flex items-center gap-2">
                        {status.recent_claim.status === 'pending' ? (
                          <>
                            <Clock size={14} className="shrink-0" />
                            <span>Claim request pending admin review</span>
                          </>
                        ) : status.recent_claim.status === 'approved' ? (
                          <>
                            <CheckCircle2 size={14} className="shrink-0" />
                            <span>Approved! 0.02 GRAM sent to your wallet.</span>
                          </>
                        ) : (
                          <>
                            <AlertCircle size={14} className="shrink-0" />
                            <span>
                              Rejected: {status.recent_claim.rejection_reason || 'Reason not specified.'}
                            </span>
                          </>
                        )}
                      </div>
                    </div>
                  )}

                  {/* Input Form */}
                  {unlocked && (
                    <div className="space-y-2 text-left">
                      <label className="text-xs font-semibold text-ink-soft flex items-center gap-1.5">
                        <Wallet size={13} className="text-warning" /> Gram Wallet Address
                      </label>
                      <input
                        type="text"
                        value={gramAddress}
                        onChange={(e) => setGramAddress(e.target.value)}
                        placeholder="Enter your TON/GRAM wallet address"
                        className="w-full bg-surface-soft border border-border rounded-xl py-3 px-3.5 text-xs font-mono text-ink placeholder:text-ink-faint focus:outline-none focus:border-brand transition-colors"
                        disabled={isSubmitting || status?.claimed_in_last_24h}
                      />
                    </div>
                  )}

                  {/* Action Button */}
                  {unlocked ? (
                    <button
                      type="button"
                      onClick={handleClaim}
                      disabled={status?.claimed_in_last_24h || isSubmitting}
                      className="w-full py-3.5 rounded-2xl bg-brand hover:opacity-95 text-brand-ink font-semibold text-sm flex items-center justify-center gap-2 active:scale-[0.99] transition-all disabled:opacity-50"
                    >
                      {isSubmitting ? (
                        <>
                          <Loader2 size={16} className="animate-spin" />
                          Submitting Claim...
                        </>
                      ) : status?.claimed_in_last_24h ? (
                        <>Already Claimed Today</>
                      ) : (
                        <>
                          <Sparkles size={16} />
                          Claim 0.02 GRAM
                        </>
                      )}
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled
                      className="w-full py-3.5 rounded-2xl bg-surface-soft border border-border text-ink-faint font-semibold text-xs flex items-center justify-center gap-2 cursor-not-allowed"
                    >
                      Locked (Watch {Math.max(0, requiredAds - watchedToday)} more ads)
                    </button>
                  )}
                </div>
              )}
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
