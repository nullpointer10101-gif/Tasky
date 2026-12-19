import { useState, useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Users, X, Zap, Clock, Timer, Gift, ArrowUpRight } from 'lucide-react';
import { getSpecialOfferStatus, claimSpecialOffer } from '../api';
import { useToast } from '../App';

const OFFER_ID = 'invite_20_get_20k_v2';
const REQUIRED_REFERRALS = 10;
const REWARD_TOKENS = 20000;
const OFFER_DURATION_MS = 24 * 60 * 60 * 1000;

function isOfferDone() {
  try {
    return !!localStorage.getItem(`tasky_offer_${OFFER_ID}_done`);
  } catch {
    return false;
  }
}

function dismissOfferPermanently() {
  try {
    localStorage.setItem(`tasky_offer_${OFFER_ID}_done`, '1');
  } catch {}
}

function calcTimeLeft(createdAtMs) {
  const deadline = createdAtMs + OFFER_DURATION_MS;
  const diff = Math.max(0, deadline - Date.now());
  const h = Math.floor(diff / 3600000);
  const m = Math.floor((diff % 3600000) / 60000);
  const s = Math.floor((diff % 60000) / 1000);
  return {
    total: diff,
    str: `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`,
  };
}

export default function SpecialOfferPopup({ user }) {
  const [showBubble, setShowBubble] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [offerStatus, setOfferStatus] = useState({ valid_referrals: 0, claim: null });
  const [claiming, setClaiming] = useState(false);
  const [claimDone, setClaimDone] = useState(false);
  const [createdTimeMs, setCreatedTimeMs] = useState(null);
  const [timeLeft, setTimeLeft] = useState({ total: OFFER_DURATION_MS, str: '24:00:00' });
  const timerRef = useRef(null);
  const { showToast } = useToast();

  useEffect(() => {
    if (!user?.telegram_id) return;
    if (isOfferDone()) return;

    const userRegMs = user?.created_at ? new Date(user.created_at).getTime() : null;

    if (userRegMs) {
      if (Date.now() - userRegMs >= OFFER_DURATION_MS) {
        setShowBubble(false);
        return;
      }
      setCreatedTimeMs(userRegMs);
      setTimeLeft(calcTimeLeft(userRegMs));
      setShowBubble(true);
    }

    const load = async () => {
      try {
        const { data, error } = await getSpecialOfferStatus(user.telegram_id);
        if (error || !data) return;
        if (data.claim?.status === 'approved') {
          dismissOfferPermanently();
          setShowBubble(false);
          return;
        }
        if (data.claim?.status === 'pending') {
          setClaimDone(true);
        }
        setOfferStatus(data);

        const regAt = data.created_at || user?.created_at;
        if (regAt) {
          const regMs = new Date(regAt).getTime();
          if (Date.now() - regMs >= OFFER_DURATION_MS) {
            dismissOfferPermanently();
            setShowBubble(false);
            return;
          }
          setCreatedTimeMs(regMs);
          setTimeLeft(calcTimeLeft(regMs));
          setShowBubble(true);
        }
      } catch {}
    };
    load();
  }, [user?.telegram_id, user?.created_at]);

  useEffect(() => {
    if (!showBubble || !createdTimeMs) return;
    timerRef.current = setInterval(() => {
      const tl = calcTimeLeft(createdTimeMs);
      if (tl.total <= 0) {
        clearInterval(timerRef.current);
        dismissOfferPermanently();
        setShowBubble(false);
      } else {
        setTimeLeft(tl);
      }
    }, 1000);
    return () => clearInterval(timerRef.current);
  }, [showBubble, createdTimeMs]);

  const handleCloseModal = () => setModalOpen(false);

  const handleDismissBubble = (e) => {
    e.stopPropagation();
    setShowBubble(false);
  };

  const handleClaim = async () => {
    if (claiming) return;
    setClaiming(true);
    try {
      const { data, error } = await claimSpecialOffer(user.telegram_id);
      if (error) {
        showToast('Failed to submit. Try again.', 'error');
        return;
      }
      if (data?.error === 'already_claimed') {
        setClaimDone(true);
        dismissOfferPermanently();
        showToast('Already submitted!', 'error');
        return;
      }
      if (data?.error === 'not_enough_referrals') {
        showToast(`You need ${REQUIRED_REFERRALS} valid referrals!`, 'error');
        return;
      }
      if (data?.success) {
        setClaimDone(true);
        dismissOfferPermanently();
        showToast("Claim sent! You'll be notified on Telegram.", 'success');
      }
    } catch {
      showToast('Network error. Try again.', 'error');
    } finally {
      setClaiming(false);
    }
  };

  const handleInvite = () => {
    const refLink = `https://t.me/TaskyAppbot?start=${user.referral_code}`;
    const text = `Join Tasky and earn real rewards! ${refLink}`;
    const url = `https://t.me/share/url?url=${encodeURIComponent(refLink)}&text=${encodeURIComponent(text)}`;
    if (window.Telegram?.WebApp?.openTelegramLink) {
      window.Telegram.WebApp.openTelegramLink(url);
    } else {
      window.open(url, '_blank');
    }
  };

  const validRefs = offerStatus?.valid_referrals || 0;
  const progressPct = Math.min((validRefs / REQUIRED_REFERRALS) * 100, 100);
  const canClaim = validRefs >= REQUIRED_REFERRALS;
  const isPending = offerStatus?.claim?.status === 'pending';

  return (
    <>
      {/* Floating Offer Pill (positioned left of DOGS pill to prevent overlap) */}
      <AnimatePresence>
        {showBubble && (
          <motion.div
            initial={{ opacity: 0, scale: 0.9, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.9, y: 12 }}
            className="fixed z-40 bottom-[88px] left-3 md:bottom-6 md:left-auto md:right-48 flex items-center gap-1"
          >
            <button
              type="button"
              onClick={() => setModalOpen(true)}
              className="flex items-center gap-2 px-3 py-2 rounded-full bg-surface border border-border-strong shadow-lg hover:bg-surface-hover transition-colors"
            >
              <div className="w-6 h-6 rounded-full bg-success/15 text-success flex items-center justify-center shrink-0">
                <Gift size={13} />
              </div>
              <div className="text-left leading-tight">
                <span className="text-[11px] font-display font-bold text-ink block">1 USDT Bonus</span>
                <span className="text-[9px] font-mono text-danger flex items-center gap-1 tabular-nums">
                  <Timer size={9} /> {timeLeft.str}
                </span>
              </div>
            </button>
            <button
              type="button"
              onClick={handleDismissBubble}
              className="w-6 h-6 rounded-full bg-surface border border-border text-ink-faint hover:text-ink flex items-center justify-center shadow"
              aria-label="Hide offer"
            >
              <X size={11} />
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Modal */}
      <AnimatePresence>
        {modalOpen && (
          <div className="fixed inset-0 z-[60] flex items-end justify-center sm:items-center p-0 sm:p-4">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="absolute inset-0 bg-black/60 backdrop-blur-sm"
              onClick={handleCloseModal}
            />
            <motion.div
              initial={{ opacity: 0, y: 24, scale: 0.97 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 24, scale: 0.97 }}
              transition={{ duration: 0.2 }}
              className="relative z-10 w-full sm:max-w-sm bg-surface border border-border rounded-t-3xl sm:rounded-3xl shadow-2xl overflow-hidden"
            >
              <div className="p-6">
                <div className="flex items-center justify-between mb-4">
                  <div className="flex items-center gap-2.5">
                    <div className="w-9 h-9 rounded-xl bg-success/10 border border-success/25 text-success flex items-center justify-center">
                      <Gift size={18} />
                    </div>
                    <div>
                      <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-warning block">
                        Limited 24h Sprint
                      </span>
                      <h3 className="font-display text-sm font-bold text-ink">
                        Milestone Referral Bounty
                      </h3>
                    </div>
                  </div>
                  {!claimDone && !isPending && (
                    <button
                      type="button"
                      onClick={handleCloseModal}
                      className="p-1.5 rounded-xl text-ink-faint hover:text-ink hover:bg-surface-soft"
                      aria-label="Close"
                    >
                      <X size={16} />
                    </button>
                  )}
                </div>

                {!claimDone && !isPending && (
                  <div className="flex items-center justify-between rounded-2xl px-3.5 py-2.5 mb-4 bg-danger/10 border border-danger/20">
                    <span className="text-xs font-medium text-danger">Expires in</span>
                    <span className="font-mono font-bold text-sm text-danger tabular-nums">
                      {timeLeft.str}
                    </span>
                  </div>
                )}

                {claimDone || isPending ? (
                  <div className="flex flex-col items-center text-center py-4">
                    <div className="w-16 h-16 rounded-2xl bg-brand-soft border border-brand/25 flex items-center justify-center mb-4 text-brand">
                      <Clock size={28} />
                    </div>
                    <h2 className="font-display text-lg font-bold text-ink mb-2">Claim Submitted</h2>
                    <p className="text-xs text-ink-soft leading-relaxed mb-5">
                      Your request for <span className="text-success font-semibold">1 USDT</span> and{' '}
                      <span className="text-warning font-semibold">
                        {REWARD_TOKENS.toLocaleString()} TASKY
                      </span>{' '}
                      is under review. You will be notified via Telegram.
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        setModalOpen(false);
                        setShowBubble(false);
                      }}
                      className="w-full py-3 rounded-2xl text-sm font-semibold bg-brand text-brand-ink"
                    >
                      Done
                    </button>
                  </div>
                ) : (
                  <>
                    <div className="p-4 rounded-2xl bg-surface-soft border border-border text-center mb-4">
                      <div className="font-mono text-4xl font-bold text-success tabular-nums">
                        1 USDT
                      </div>
                      <div className="font-mono text-sm font-semibold text-warning mt-1 tabular-nums">
                        +{REWARD_TOKENS.toLocaleString()} TASKY
                      </div>
                      <p className="text-xs text-ink-faint mt-1.5">
                        Invite {REQUIRED_REFERRALS} qualified friends within 24h
                      </p>
                    </div>

                    <div className="rounded-2xl p-3.5 mb-4 bg-surface-soft border border-border space-y-2.5 text-xs text-ink-soft">
                      <div className="flex items-center gap-2.5">
                        <span className="w-5 h-5 rounded-full bg-brand-soft text-brand font-mono text-[10px] font-bold flex items-center justify-center shrink-0">
                          1
                        </span>
                        <span>Share your referral link with friends</span>
                      </div>
                      <div className="flex items-center gap-2.5">
                        <span className="w-5 h-5 rounded-full bg-brand-soft text-brand font-mono text-[10px] font-bold flex items-center justify-center shrink-0">
                          2
                        </span>
                        <span>Each friend completes their first Gram Claim or Withdrawal</span>
                      </div>
                      <div className="flex items-center gap-2.5">
                        <span className="w-5 h-5 rounded-full bg-warning/15 text-warning font-mono text-[10px] font-bold flex items-center justify-center shrink-0">
                          3
                        </span>
                        <span>Hit {REQUIRED_REFERRALS} friends to unlock instant payout</span>
                      </div>
                    </div>

                    <div className="mb-5">
                      <div className="flex items-center justify-between mb-1.5 text-xs">
                        <span className="text-ink-soft flex items-center gap-1.5">
                          <Users size={13} /> Qualified Friends
                        </span>
                        <span className="font-mono font-bold text-ink tabular-nums">
                          {validRefs} / {REQUIRED_REFERRALS}
                        </span>
                      </div>
                      <div className="h-2 rounded-full bg-surface-soft border border-border overflow-hidden">
                        <div
                          className={`h-full rounded-full transition-all duration-300 ${
                            canClaim ? 'bg-success' : 'bg-brand'
                          }`}
                          style={{ width: `${Math.max(progressPct, 3)}%` }}
                        />
                      </div>
                    </div>

                    <div className="flex flex-col gap-2">
                      {canClaim ? (
                        <button
                          type="button"
                          onClick={handleClaim}
                          disabled={claiming}
                          className="w-full py-3.5 rounded-2xl font-semibold text-sm bg-success text-white flex items-center justify-center gap-2 disabled:opacity-60"
                        >
                          <Zap size={16} />
                          {claiming ? 'Submitting...' : 'Claim 1 USDT + 20K TASKY'}
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={handleInvite}
                          className="w-full py-3.5 rounded-2xl font-semibold text-sm bg-brand text-brand-ink flex items-center justify-center gap-2"
                        >
                          <Users size={16} />
                          Invite Friends Now
                          <ArrowUpRight size={15} />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={handleCloseModal}
                        className="text-xs font-medium text-ink-faint hover:text-ink py-1.5"
                      >
                        Remind me later
                      </button>
                    </div>
                  </>
                )}
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </>
  );
}
