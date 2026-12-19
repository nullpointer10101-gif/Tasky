import React, { useState, useEffect, useCallback, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  X, Zap, Sparkles, Copy, Check, Share2, ExternalLink,
  Lock, Unlock, Users, ShieldCheck, ArrowUpRight, Flame, RefreshCw
} from 'lucide-react';
import triggerConfetti from '../confetti';
import { getDogsStatus, requestDogsWithdrawal } from '../api';
import { useToast } from '../App';

/**
 * Sticky Floating Side Bubble for 1-Tap Access to the DOGS Referral Campaign
 */
export function DogsCampaignFloatingBubble({ user, onOpen }) {
  const dogsBal = parseFloat(user?.dogs_balance || 0);
  const readyToClaim = dogsBal >= 300;

  return (
    <div
      className="fixed z-40 flex flex-col items-end gap-1.5 pointer-events-auto select-none"
      style={{ bottom: '88px', right: '12px' }}
    >
      {/* Floating Dopamine Reward Pill */}
      <button
        type="button"
        onClick={onOpen}
        className="flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-black text-black whitespace-nowrap shadow-lg border border-amber-200/80 active:scale-95 transition-transform"
        style={{
          background: readyToClaim
            ? 'linear-gradient(135deg, #34d399 0%, #fbbf24 100%)'
            : 'linear-gradient(135deg, #fbbf24 0%, #f59e0b 100%)',
          boxShadow: readyToClaim
            ? '0 4px 16px rgba(52, 211, 153, 0.45)'
            : '0 4px 14px rgba(245, 158, 11, 0.4)'
        }}
      >
        <span className={`w-2 h-2 rounded-full ${readyToClaim ? 'bg-black animate-pulse' : 'bg-emerald-700 animate-pulse'}`} />
        <span className="tracking-wide uppercase">
          {readyToClaim
            ? `⚡ Claim ${dogsBal.toFixed(0)} DOGS`
            : dogsBal > 0
            ? `🦴 ${dogsBal.toFixed(0)} / 300`
            : '🔥 +100 DOGS'}
        </span>
      </button>

      {/* Crisp Glowing Orb Button (lightweight for mobile WebViews) */}
      <button
        type="button"
        onClick={onOpen}
        aria-label="Open DOGS Referral Campaign"
        className="relative flex items-center justify-center p-[2px] rounded-2xl cursor-pointer shadow-2xl active:scale-90 transition-transform"
        style={{
          width: '54px',
          height: '54px',
          background: 'linear-gradient(135deg, #fbbf24, #f59e0b, #22d3ee, #a855f7)',
          boxShadow: '0 6px 20px rgba(251, 191, 36, 0.4), 0 8px 16px rgba(0, 0, 0, 0.65)'
        }}
      >
        <div
          className="relative w-full h-full rounded-[14px] flex flex-col items-center justify-center overflow-hidden"
          style={{
            background: 'linear-gradient(180deg, #1b1434 0%, #090c1a 100%)',
            border: '1px solid rgba(255, 255, 255, 0.16)'
          }}
        >
          <div
            className="absolute top-0 inset-x-0 h-1/2 opacity-25 pointer-events-none rounded-t-[14px]"
            style={{ background: 'linear-gradient(180deg, rgba(255,255,255,0.45) 0%, rgba(255,255,255,0) 100%)' }}
          />
          <span className="text-[22px] leading-none select-none">🦴</span>
          <span className="text-[8px] font-black tracking-widest text-amber-300 uppercase mt-0.5 font-mono leading-none">
            DOGS
          </span>
        </div>
      </button>
    </div>
  );
}

/**
 * High-Dopamine Floating Campaign Modal
 * All DOGS Referral tracking and Instant Automatic DOGS Withdrawals happen strictly inside this campaign.
 */
export default function DogsCampaignModal({ isOpen, onClose, user, tgUser, refreshUser }) {
  const { showToast } = useToast();
  const [dogsData, setDogsData] = useState(null);
  const [loading, setLoading] = useState(false);
  const [walletInput, setWalletInput] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [activityTab, setActivityTab] = useState('claims');
  const didPrefillWalletRef = useRef(false);

  const tid = String(user?.telegram_id || tgUser?.id || window.Telegram?.WebApp?.initDataUnsafe?.user?.id || '');

  const showToastRef = useRef(showToast);
  showToastRef.current = showToast;
  const refreshUserRef = useRef(refreshUser);
  refreshUserRef.current = refreshUser;
  const savedWalletFallbackRef = useRef(user?.gram_wallet_address || user?.wallet_address || '');
  savedWalletFallbackRef.current = user?.gram_wallet_address || user?.wallet_address || '';
  const dogsDataRef = useRef(null);

  const loadCampaign = useCallback(async (silent = false) => {
    if (!tid) return;
    if (!silent) setLoading(true);
    try {
      const { data } = await getDogsStatus(tid);
      if (data) {
        const prevLatest = dogsDataRef.current?.withdrawals?.[0];
        const nextLatest = data?.withdrawals?.[0];
        const becamePaid = Boolean(
          prevLatest &&
          nextLatest &&
          prevLatest.id === nextLatest.id &&
          (prevLatest.status === 'pending' || prevLatest.status === 'processing') &&
          nextLatest.status === 'approved'
        );

        dogsDataRef.current = data;
        setDogsData(data);

        if (becamePaid) {
          triggerConfetti();
          showToastRef.current?.(`⚡ ${parseFloat(nextLatest.dogs_amount).toFixed(0)} DOGS sent automatically to your TON wallet!`, 'success');
          refreshUserRef.current?.();
        }

        if (!didPrefillWalletRef.current) {
          const savedWallet = data.wallet_address || savedWalletFallbackRef.current || '';
          if (savedWallet) {
            setWalletInput(savedWallet);
            didPrefillWalletRef.current = true;
          }
        }
      }
    } catch (_) {
    } finally {
      if (!silent) setLoading(false);
    }
  }, [tid]);

  useEffect(() => {
    if (isOpen) {
      didPrefillWalletRef.current = Boolean(walletInput);
      loadCampaign(false);
    }
  }, [isOpen, loadCampaign]);

  const withdrawals = dogsData?.withdrawals || [];
  const hasInFlight = withdrawals.some(w => w.status === 'pending' || w.status === 'processing');

  // Auto-poll every 4s while an automatic payout is in flight so user sees live confirmation & confetti
  useEffect(() => {
    if (!isOpen || !hasInFlight) return;
    const iv = setInterval(() => {
      loadCampaign(true);
    }, 4000);
    return () => clearInterval(iv);
  }, [isOpen, hasInFlight, loadCampaign]);

  const dogsBalance = parseFloat(dogsData?.dogs_balance ?? user?.dogs_balance ?? 0);
  const perRef = Number(dogsData?.reward_per_referral || 100);
  const minW = Number(dogsData?.min_withdrawal || 300);
  const autoPayout = dogsData?.auto_payout !== false;
  const campaignActive = dogsData?.active !== false;
  const pct = Math.min(100, Math.round((dogsBalance / minW) * 100));
  const refsNeeded = Math.max(0, Math.ceil((minW - dogsBalance) / perRef));
  const canWithdraw = campaignActive && dogsBalance >= minW && !hasInFlight;

  const refCode = dogsData?.referral_code || user?.referral_code || tid;
  const refLink = dogsData?.referral_link || `https://t.me/TaskyAppbot?start=${refCode}`;
  const recentRewards = dogsData?.recent_rewards || [];

  const handleCopyInvite = () => {
    try {
      navigator.clipboard.writeText(refLink);
      setCopiedLink(true);
      showToast('Referral link copied! Invite friends for +100 DOGS each 🦴', 'success');
      setTimeout(() => setCopiedLink(false), 2000);
    } catch (_) {
      showToast('Could not copy link', 'error');
    }
  };

  const handleTelegramShare = () => {
    const shareText = `🦴 Join Tasky & earn real DOGS + TON rewards! Complete 1 quick task using my link:`;
    const url = `https://t.me/share/url?url=${encodeURIComponent(refLink)}&text=${encodeURIComponent(shareText)}`;
    if (window.Telegram?.WebApp?.openTelegramLink) {
      window.Telegram.WebApp.openTelegramLink(url);
    } else {
      window.open(url, '_blank');
    }
  };

  const handleClaimInsideCampaign = async () => {
    if (!tid) return showToast('Telegram user ID missing', 'error');
    if (!campaignActive) return showToast('DOGS campaign withdrawals are temporarily paused.', 'error');
    if (hasInFlight) return showToast('Your DOGS claim is already being processed!', 'info');
    if (dogsBalance < minW) {
      return showToast(`Need ${minW} DOGS to claim (${refsNeeded} more friend${refsNeeded > 1 ? 's' : ''})!`, 'info');
    }

    const cleanWallet = (walletInput || '').trim();
    if (!cleanWallet || cleanWallet.length < 10) {
      return showToast('Enter a valid TON wallet address (UQ... / EQ...) first.', 'error');
    }

    setSubmitting(true);
    try {
      const { data, error } = await requestDogsWithdrawal(tid, dogsBalance, cleanWallet);
      if (error) {
        showToast(error, 'error');
      } else if (data?.success) {
        triggerConfetti();
        showToast(data.message || `⚡ Auto-sending ${dogsBalance.toFixed(0)} DOGS to your TON wallet!`, 'success');
        await loadCampaign(true);
        if (refreshUser) refreshUser();
      }
    } catch (_) {
      showToast('Failed to place DOGS claim', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          key="dogs-campaign-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={onClose}
          className="fixed inset-0 z-[95] flex items-end sm:items-center justify-center bg-black/85 backdrop-blur-sm p-0 sm:p-4"
        >
          <motion.div
            key="dogs-campaign-sheet"
            initial={{ y: 50, opacity: 0, scale: 0.97 }}
            animate={{ y: 0, opacity: 1, scale: 1 }}
            exit={{ y: 50, opacity: 0, scale: 0.97 }}
            transition={{ type: 'spring', damping: 26, stiffness: 300 }}
            onClick={(e) => e.stopPropagation()}
            className="relative w-full max-w-md max-h-[90vh] overflow-y-auto overflow-x-hidden hide-scrollbar rounded-t-[2rem] sm:rounded-[2rem] border-2 border-amber-400/50 shadow-[0_0_45px_rgba(251,191,36,0.25)] text-white"
            style={{
              background: 'radial-gradient(circle at 50% 0%, #2a194a 0%, #120c26 48%, #070913 100%)',
              WebkitOverflowScrolling: 'touch'
            }}
          >
            {/* Clipped Neon Top Shimmer Sweep (never overflows horizontally) */}
            <div className="absolute inset-0 overflow-hidden rounded-t-[2rem] sm:rounded-[2rem] pointer-events-none">
              <motion.div
                animate={{ x: ['-120%', '220%'] }}
                transition={{ repeat: Infinity, duration: 3.4, ease: 'linear', repeatDelay: 1.5 }}
                className="absolute top-0 left-0 h-28 w-1/2 bg-gradient-to-r from-transparent via-amber-300/15 to-transparent skew-x-12"
              />
            </div>

            {/* Sticky Top Bar */}
            <div className="sticky top-0 z-20 flex items-center justify-between px-5 pt-4 pb-3 bg-[#140d28]/95 backdrop-blur-md border-b border-white/10 rounded-t-[1.9rem]">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-10 h-10 rounded-2xl bg-gradient-to-br from-amber-400 via-yellow-400 to-orange-500 p-[2px] shadow-lg shadow-amber-500/30 shrink-0">
                  <div className="w-full h-full rounded-[14px] bg-[#120b24] flex items-center justify-center text-xl">
                    🦴
                  </div>
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <h2 className="text-sm font-black uppercase tracking-wider text-white truncate">DOGS Campaign</h2>
                    {autoPayout && (
                      <span className="px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-400/40 text-[9px] font-black uppercase flex items-center gap-0.5 shrink-0">
                        <Zap size={9} /> AUTO-PAY
                      </span>
                    )}
                  </div>
                  <p className="text-[10.5px] font-bold text-amber-300/90 truncate">
                    +{perRef} DOGS / Friend (1 Task) • Min {minW} DOGS
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => loadCampaign(false)}
                  className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-white/75 transition-all"
                  title="Refresh"
                >
                  <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="w-8 h-8 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-white/80 transition-all"
                  aria-label="Close"
                >
                  <X size={16} />
                </button>
              </div>
            </div>

            <div className="p-5 space-y-4 pb-8 relative z-10">
              {/* 1. HIGH-DOPAMINE DOGS VAULT METER */}
              <div className="relative rounded-3xl p-4 border border-amber-400/35 bg-black/40 overflow-hidden shadow-inner">
                <div className="flex items-center justify-between mb-2">
                  <div>
                    <p className="text-[10px] font-black uppercase tracking-widest text-amber-300/80 flex items-center gap-1">
                      <Flame size={11} className="text-amber-400" /> Campaign Vault Balance
                    </p>
                    <div className="flex items-baseline gap-1.5 mt-0.5">
                      <span className="text-3xl font-black tracking-tight text-white font-mono">
                        {dogsBalance.toFixed(0)}
                      </span>
                      <span className="text-xs font-black text-amber-300">DOGS</span>
                    </div>
                  </div>

                  <div className={`px-3 py-1.5 rounded-2xl border text-[10px] font-black uppercase tracking-wider flex items-center gap-1 ${
                    dogsBalance >= minW
                      ? 'bg-emerald-500/20 text-emerald-300 border-emerald-400/40 shadow-[0_0_15px_rgba(52,211,153,0.3)]'
                      : 'bg-amber-500/15 text-amber-300 border-amber-400/30'
                  }`}>
                    {dogsBalance >= minW ? <Unlock size={12} /> : <Lock size={12} />}
                    {pct}% TO CLAIM
                  </div>
                </div>

                {/* Animated Neon Progress Track */}
                <div className="relative w-full h-3.5 bg-white/10 rounded-full overflow-hidden border border-white/10 p-0.5 my-2.5">
                  <motion.div
                    initial={{ width: 0 }}
                    animate={{ width: `${pct}%` }}
                    transition={{ duration: 0.7, ease: 'easeOut' }}
                    className="h-full rounded-full bg-gradient-to-r from-amber-400 via-yellow-300 to-emerald-400"
                  />
                </div>

                {/* Milestone Ticks */}
                <div className="flex items-center justify-between text-[10px] font-black text-white/55 px-0.5">
                  <span className={dogsBalance >= 100 ? 'text-amber-300' : ''}>100 🦴</span>
                  <span className={dogsBalance >= 200 ? 'text-amber-300' : ''}>200 🦴</span>
                  <span className={dogsBalance >= minW ? 'text-emerald-300' : ''}>{minW} ⚡ CLAIM!</span>
                </div>

                <p className="text-[11px] font-semibold text-white/75 mt-2.5 leading-snug">
                  {dogsBalance >= minW
                    ? '🎉 Target unlocked! Place your TON claim right below — automatic on-chain payout.'
                    : `🚀 Invite ${refsNeeded} more friend${refsNeeded > 1 ? 's' : ''} (each gets you +${perRef} DOGS as soon as they complete 1 task!) to unlock ${minW} DOGS instant claim!`}
                </p>
              </div>

              {/* 2. INVITE FRIENDS BOOSTER */}
              <div className="rounded-3xl p-4 bg-gradient-to-br from-indigo-950/70 via-[#191233] to-black/60 border border-indigo-400/30 space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Users size={15} className="text-cyan-300" />
                    <span className="text-xs font-black uppercase tracking-wider text-white">Invite & Stack +{perRef} DOGS</span>
                  </div>
                  <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-cyan-500/15 text-cyan-300 border border-cyan-400/30">
                    {dogsData?.dogs_referrals_count ?? 0} Paid Refs
                  </span>
                </div>

                <div className="grid grid-cols-5 gap-2">
                  <button
                    type="button"
                    onClick={handleTelegramShare}
                    className="col-span-3 py-2.5 px-3 rounded-2xl bg-gradient-to-r from-cyan-400 to-indigo-500 text-black font-black text-xs uppercase tracking-wider flex items-center justify-center gap-1.5 shadow-lg shadow-cyan-500/25 active:scale-95 transition-all"
                  >
                    <Share2 size={14} /> Share Invite
                  </button>
                  <button
                    type="button"
                    onClick={handleCopyInvite}
                    className="col-span-2 py-2.5 px-3 rounded-2xl bg-white/10 hover:bg-white/15 border border-white/15 text-white font-black text-xs uppercase tracking-wider flex items-center justify-center gap-1.5 active:scale-95 transition-all"
                  >
                    {copiedLink ? <Check size={14} className="text-emerald-400" /> : <Copy size={14} />}
                    {copiedLink ? 'Copied' : 'Copy'}
                  </button>
                </div>
              </div>

              {/* 3. IN-CAMPAIGN AUTOMATIC DOGS WITHDRAWAL TERMINAL */}
              <div className="rounded-3xl p-4 bg-black/50 border border-emerald-400/35 space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <ShieldCheck size={15} className="text-emerald-400" />
                    <h3 className="text-xs font-black uppercase tracking-wider text-emerald-300">
                      In-Campaign Auto Claim
                    </h3>
                  </div>
                  <span className="text-[10px] font-bold text-white/55">TON Jetton (DOGS)</span>
                </div>

                <div className="space-y-1.5">
                  <label className="block text-[10px] font-black uppercase tracking-wider text-white/65">
                    Your TON Wallet Address
                  </label>
                  <input
                    type="text"
                    value={walletInput}
                    onChange={(e) => setWalletInput(e.target.value)}
                    placeholder="Enter TON address (UQ... or EQ...)"
                    className="w-full bg-white/5 border border-white/15 rounded-2xl px-3.5 py-2.5 text-xs text-white font-mono focus:outline-none focus:border-amber-400 transition-colors"
                  />
                </div>

                <button
                  type="button"
                  onClick={handleClaimInsideCampaign}
                  disabled={submitting || (!canWithdraw && !hasInFlight)}
                  className={`w-full py-3.5 px-4 rounded-2xl font-black text-xs uppercase tracking-wider flex items-center justify-center gap-2 transition-all ${
                    hasInFlight
                      ? 'bg-amber-500/20 text-amber-300 border border-amber-400/40 animate-pulse'
                      : canWithdraw
                      ? 'bg-gradient-to-r from-amber-400 via-yellow-400 to-emerald-400 text-black shadow-[0_0_24px_rgba(251,191,36,0.45)] active:scale-95'
                      : 'bg-white/10 text-white/45 border border-white/10'
                  }`}
                >
                  {submitting ? (
                    '⚡ Submitting Auto-Claim...'
                  ) : hasInFlight ? (
                    '⚡ Sending DOGS Automatically On-Chain...'
                  ) : canWithdraw ? (
                    <>
                      <Sparkles size={15} />
                      Claim {dogsBalance.toFixed(0)} DOGS Instantly
                      <ArrowUpRight size={15} />
                    </>
                  ) : !campaignActive ? (
                    'Campaign Paused'
                  ) : (
                    `🔒 Need ${Math.max(0, minW - dogsBalance).toFixed(0)} More DOGS to Claim`
                  )}
                </button>

                <p className="text-[10px] text-white/45 text-center font-medium">
                  DOGS claims can only be placed inside this campaign modal and pay out automatically to your TON wallet.
                </p>
              </div>

              {/* 4. ACTIVITY TABS (CLAIMS / REWARDED FRIENDS) */}
              <div className="space-y-2.5">
                <div className="flex bg-white/5 p-1 rounded-2xl border border-white/10">
                  <button
                    type="button"
                    onClick={() => setActivityTab('claims')}
                    className={`flex-1 py-1.5 rounded-xl text-[11px] font-black uppercase tracking-wider transition-all ${
                      activityTab === 'claims' ? 'bg-amber-400 text-black' : 'text-white/60'
                    }`}
                  >
                    Claims ({withdrawals.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setActivityTab('friends')}
                    className={`flex-1 py-1.5 rounded-xl text-[11px] font-black uppercase tracking-wider transition-all ${
                      activityTab === 'friends' ? 'bg-amber-400 text-black' : 'text-white/60'
                    }`}
                  >
                    Rewarded Friends ({recentRewards.length})
                  </button>
                </div>

                {activityTab === 'claims' ? (
                  withdrawals.length === 0 ? (
                    <div className="text-center py-4 text-xs text-white/45 bg-white/5 rounded-2xl border border-white/5">
                      No DOGS claims placed yet.
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {withdrawals.slice(0, 6).map((w) => (
                        <div key={w.id} className="flex items-center justify-between bg-white/5 rounded-2xl px-3.5 py-2.5 border border-white/10 text-xs">
                          <div>
                            <p className="font-black text-white">{parseFloat(w.dogs_amount).toFixed(0)} DOGS</p>
                            <p className="text-[10px] text-white/45">{new Date(w.requested_at).toLocaleString()}</p>
                          </div>
                          <div className="flex items-center gap-2">
                            <span className={`px-2 py-0.5 rounded-full text-[9px] font-black uppercase ${
                              w.status === 'approved' ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/30' :
                              w.status === 'rejected' ? 'bg-rose-500/20 text-rose-300 border border-rose-400/30' :
                              w.status === 'processing' ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-400/30 animate-pulse' :
                              'bg-amber-500/20 text-amber-300 border border-amber-400/30'
                            }`}>
                              {w.status === 'approved' ? 'PAID' : w.status}
                            </span>
                            {w.tx_hash && (
                              <a
                                href={w.tx_hash.startsWith('http') ? w.tx_hash : `https://tonviewer.com/transaction/${w.tx_hash}`}
                                target="_blank"
                                rel="noreferrer"
                                className="text-cyan-300 hover:text-cyan-200"
                              >
                                <ExternalLink size={13} />
                              </a>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )
                ) : recentRewards.length === 0 ? (
                  <div className="text-center py-4 text-xs text-white/45 bg-white/5 rounded-2xl border border-white/5">
                    No referrals credited yet. Share your link above!
                  </div>
                ) : (
                  <div className="space-y-2">
                    {recentRewards.slice(0, 8).map((r) => (
                      <div key={r.id} className="flex items-center justify-between bg-white/5 rounded-2xl px-3.5 py-2.5 border border-white/10 text-xs">
                        <div>
                          <p className="font-bold text-white">
                            {r.username ? `@${r.username}` : (r.first_name || `User ${r.referred_telegram_id}`)}
                          </p>
                          <p className="text-[10px] text-white/45">{new Date(r.credited_at).toLocaleDateString()}</p>
                        </div>
                        <span className="px-2.5 py-1 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-400/30 font-black text-[11px]">
                          +{parseFloat(r.dogs_amount).toFixed(0)} DOGS 🦴
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
