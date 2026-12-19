import React, { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { CheckCircle2, Share2 } from 'lucide-react';
import { useToast } from '../App';
import { BACKEND_URL } from '../api';

export default function WithdrawalPopup({ user, refreshUser }) {
  const [isDismissing, setIsDismissing] = useState(false);
  const { showToast } = useToast();

  if (!user?.has_unseen_approved_withdrawal || isDismissing) return null;

  const handleSkip = () => {
    setIsDismissing(true);
  };

  const handleShare = async () => {
    setIsDismissing(true);
    try {
      const res = await fetch(`${BACKEND_URL}/api/users/dismiss-withdrawal-popup`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ telegram_id: user.telegram_id }),
      });
      const data = await res.json();
      if (data.success) {
        showToast('Thanks for sharing proof with the community!', 'success');
        refreshUser();
        window.open('https://t.me/TaskyOfficialCommunity', '_blank');
      } else {
        showToast(data.error || 'Failed to update status', 'error');
        setIsDismissing(false);
      }
    } catch (err) {
      console.error(err);
      showToast('Network error', 'error');
      setIsDismissing(false);
    }
  };

  return (
    <AnimatePresence>
      <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
        <motion.div
          initial={{ opacity: 0, scale: 0.96, y: 14 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.96, y: 14 }}
          transition={{ duration: 0.2 }}
          className="bg-surface border border-border rounded-3xl p-6 w-full max-w-sm shadow-2xl"
        >
          <div className="w-12 h-12 rounded-2xl bg-success/10 border border-success/25 flex items-center justify-center mx-auto mb-4 text-success">
            <CheckCircle2 className="w-6 h-6" />
          </div>

          <h2 className="font-display text-lg font-bold text-center text-ink mb-2">
            Withdrawal Approved
          </h2>
          <p className="text-center text-ink-soft text-xs leading-relaxed mb-6">
            Your payout has been processed. Share your withdrawal confirmation in the official Tasky community group!
          </p>

          <div className="flex flex-col gap-2.5">
            <button
              type="button"
              onClick={handleShare}
              className="w-full flex items-center justify-center gap-2 bg-brand hover:opacity-95 text-brand-ink font-semibold text-sm py-3 px-4 rounded-2xl transition-all active:scale-[0.99]"
            >
              <Share2 className="w-4 h-4" />
              Share Proof in Community
            </button>
            <button
              type="button"
              onClick={handleSkip}
              className="w-full flex items-center justify-center text-ink-faint hover:text-ink font-medium py-2 transition-colors text-xs"
            >
              Maybe Later ({5 - (user.withdrawal_popup_views || 0)} skips left)
            </button>
          </div>
        </motion.div>
      </div>
    </AnimatePresence>
  );
}
