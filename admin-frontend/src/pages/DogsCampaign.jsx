import React, { useState, useEffect, useCallback } from 'react';
import { RefreshCw, CheckCircle, XCircle, Send, Wallet, Users, Save, ExternalLink, AlertTriangle, Copy, Check, Eye, Search, ShieldAlert, ShieldCheck, Clock, SlidersHorizontal, History } from 'lucide-react';
import toast from 'react-hot-toast';
import api from '../api';
import RejectWithdrawalModal from '../components/RejectWithdrawalModal';

export default function DogsCampaign() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState('pending');
  const [processingId, setProcessingId] = useState(null);
  const [rejectModalItem, setRejectModalItem] = useState(null);
  const [savingSettings, setSavingSettings] = useState(false);
  const [togglingAutoPayout, setTogglingAutoPayout] = useState(false);

  // Referral & User Audit Modal State
  const [auditTarget, setAuditTarget] = useState(null); // withdrawal row
  const [auditData, setAuditData] = useState(null);
  const [auditLoading, setAuditLoading] = useState(false);
  const [auditFilter, setAuditFilter] = useState('all'); // 'all' | 'rewarded' | 'zero_tasks' | 'no_username' | 'banned'
  const [auditSearch, setAuditSearch] = useState('');

  const [rewardInput, setRewardInput] = useState(100);
  const [minWithdrawInput, setMinWithdrawInput] = useState(250);
  const [firstMinWithdrawInput, setFirstMinWithdrawInput] = useState(100);
  const [subsequentMinWithdrawInput, setSubsequentMinWithdrawInput] = useState(250);
  const [walletMinWithdrawInput, setWalletMinWithdrawInput] = useState(100);
  const [withdrawalFeeInput, setWithdrawalFeeInput] = useState(10);
  const [dailyLimitInput, setDailyLimitInput] = useState(1);
  const [activeInput, setActiveInput] = useState(true);
  const [autoPayoutInput, setAutoPayoutInput] = useState(true);
  const [copiedWallet, setCopiedWallet] = useState(false);
  const [warningAllDogs, setWarningAllDogs] = useState(false);
  const [warnScope, setWarnScope] = useState('approved'); // 'approved' | 'all_withdrawers' | 'admin'
  const [warnStatus, setWarnStatus] = useState(null);
  const [warningId, setWarningId] = useState(null);
  const [wdSearch, setWdSearch] = useState('');
  const [onlyFlagged, setOnlyFlagged] = useState(false);
  const [pendingSubFilter, setPendingSubFilter] = useState('all'); // 'all' | 'real' | 'spam'
  const [bulkRejecting, setBulkRejecting] = useState(false);

  // Quick User Lookup, Adjust DOGS & Trust State
  const [lookupQuery, setLookupQuery] = useState('');
  const [lookupResults, setLookupResults] = useState([]);
  const [lookupLoading, setLookupLoading] = useState(false);
  const [trustBusyId, setTrustBusyId] = useState(null);
  const [adjustBusyId, setAdjustBusyId] = useState(null);

  const fetchOverview = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.get('/dogs/overview');
      setData(res.data);
      if (res.data?.settings) {
        setRewardInput(res.data.settings.reward_per_referral ?? 100);
        setMinWithdrawInput(res.data.settings.min_withdrawal ?? 250);
        setFirstMinWithdrawInput(res.data.settings.first_min_withdrawal ?? 100);
        setSubsequentMinWithdrawInput(res.data.settings.subsequent_min_withdrawal ?? 250);
        setWalletMinWithdrawInput(res.data.settings.wallet_min_withdrawal ?? 100);
        setWithdrawalFeeInput(res.data.settings.withdrawal_fee_percent ?? 10);
        setDailyLimitInput(res.data.settings.daily_withdrawal_limit ?? 1);
        setActiveInput(res.data.settings.active !== false);
        setAutoPayoutInput(res.data.settings.auto_payout !== false);
      }
    } catch (err) {
      toast.error('Failed to load DOGS campaign data');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchOverview();
  }, [fetchOverview]);

  const handleToggleAutoPayout = async () => {
    const nextVal = !autoPayoutInput;
    setTogglingAutoPayout(true);
    try {
      await api.post('/dogs/settings', { auto_payout: nextVal });
      setAutoPayoutInput(nextVal);
      toast.success(nextVal ? '⚡ Auto-Withdrawals ON (legitimate users auto-paid)' : '🛑 Auto-Withdrawals OFF (all withdrawals require manual approval)');
      fetchOverview();
    } catch (err) {
      toast.error(err.response?.data?.error || 'Failed to toggle auto-withdrawals');
    } finally {
      setTogglingAutoPayout(false);
    }
  };

  const handleSaveSettings = async () => {
    setSavingSettings(true);
    try {
      await api.post('/dogs/settings', {
        active: activeInput,
        auto_payout: autoPayoutInput,
        reward_per_referral: Number(rewardInput),
        min_withdrawal: Number(subsequentMinWithdrawInput),
        first_min_withdrawal: Number(firstMinWithdrawInput),
        subsequent_min_withdrawal: Number(subsequentMinWithdrawInput),
        wallet_min_withdrawal: Number(firstMinWithdrawInput),
        withdrawal_fee_percent: Math.max(0, Math.min(50, Number(withdrawalFeeInput))),
        daily_withdrawal_limit: Math.max(1, Number(dailyLimitInput || 1))
      });
      toast.success('DOGS campaign settings updated');
      fetchOverview();
    } catch (err) {
      toast.error(err.response?.data?.error || 'Failed to save settings');
    } finally {
      setSavingSettings(false);
    }
  };

  const handleAutoSendApprove = async (item) => {
    if (!window.confirm(`Send ${item.dogs_amount} DOGS on-chain from Treasury to ${item.wallet_address}?`)) return;
    setProcessingId(item.id);
    try {
      await api.post(`/dogs/withdrawals/${item.id}/approve`, { auto_send: true });
      toast.success(`Sent ${item.dogs_amount} DOGS & approved!`);
      fetchOverview();
    } catch (err) {
      toast.error(err.response?.data?.error || 'On-chain send failed');
    } finally {
      setProcessingId(null);
    }
  };

  const handleManualApprove = async (item) => {
    const txHash = window.prompt(`Enter TON TX hash / Tonviewer link for ${item.dogs_amount} DOGS sent to ${item.wallet_address}:`);
    if (!txHash || !txHash.trim()) return;
    setProcessingId(item.id);
    try {
      await api.post(`/dogs/withdrawals/${item.id}/approve`, { tx_hash: txHash.trim() });
      toast.success('DOGS withdrawal marked paid');
      fetchOverview();
    } catch (err) {
      toast.error(err.response?.data?.error || 'Failed to approve');
    } finally {
      setProcessingId(null);
    }
  };

  const openReferralAudit = async (item) => {
    setAuditTarget(item);
    setAuditData(null);
    setAuditFilter('all');
    setAuditSearch('');
    setAuditLoading(true);
    try {
      const res = await api.get(`/dogs/users/${item.telegram_id}/referrals-audit`);
      setAuditData(res.data);
    } catch (err) {
      toast.error(err.response?.data?.error || 'Failed to load user referrals audit');
    } finally {
      setAuditLoading(false);
    }
  };

  const handleRejectConfirm = async ({ reason, refund }) => {
    if (!rejectModalItem) return;
    setProcessingId(rejectModalItem.id);
    try {
      await api.post(`/dogs/withdrawals/${rejectModalItem.id}/reject`, {
        rejection_reason: reason || 'Suspicious referral activity.',
        refund,
      });
      toast.success(refund ? 'Withdrawal rejected & DOGS refunded' : 'Withdrawal rejected (no refund issued)');
      setRejectModalItem(null);
      fetchOverview();
    } catch (err) {
      toast.error(err.response?.data?.error || 'Failed to reject');
    } finally {
      setProcessingId(null);
    }
  };

  const handleWarnDogsUser = async (item) => {
    const communityLink = 'https://t.me/TaskyOfficialCommunity';
    const name = item.username ? `@${item.username}` : (item.first_name || 'there');
    const amountStr = parseFloat(item.dogs_amount || 0).toFixed(0);
    const message =
      `⚠️ <b>ACTION REQUIRED: Share Your DOGS Payout Proof!</b>\n\n` +
      `Hi ${name},\n\n` +
      `We noticed you received <b>${amountStr} DOGS</b> from <b>Tasky</b>, but have <b>not shared your payout proof</b> in our official community yet.\n\n` +
      `📌 <b>Strict Requirement:</b> Sharing payout proof keeps rewards transparent and is <b>required to unlock &amp; approve your next DOGS withdrawal</b>.\n\n` +
      `👇 <b>How to complete this in 10 seconds:</b>\n` +
      `1️⃣ Take a screenshot of your received <b>DOGS</b> in your TON wallet\n` +
      `2️⃣ Post it in 👉 <a href="${communityLink}">@TaskyOfficialCommunity</a>\n` +
      `3️⃣ Add hashtags: <b>#DogsProof</b> <b>#TaskyProof</b>\n\n` +
      `⛔ <i>Accounts that do not post payout proof risk having future DOGS claims paused or rejected.</i>\n\n` +
      `— <i>Tasky Admin Team</i>`;

    setWarningId(item.id);
    try {
      await api.post(`/users/${item.telegram_id}/broadcast`, {
        message,
        reply_markup: {
          inline_keyboard: [[{ text: '💬 Share Proof in Community', url: communityLink }]],
        },
      });
      toast.success(`⚠️ DOGS Proof Warning sent to ${name}`);
    } catch (err) {
      toast.error(err.response?.data?.error || 'Failed to send warning');
    } finally {
      setWarningId(null);
    }
  };

  const fetchWarnStatus = useCallback(async () => {
    try {
      const res = await api.get('/broadcast/warn-dogs-status');
      setWarnStatus(res.data);
      setWarningAllDogs(res.data?.status === 'running');
    } catch (_) {}
  }, []);

  useEffect(() => {
    fetchWarnStatus();
    if (!warningAllDogs) return;
    const t = setInterval(fetchWarnStatus, 1500);
    return () => clearInterval(t);
  }, [warningAllDogs, fetchWarnStatus]);

  const handleWarnAllDogs = async (scopeOverride) => {
    const scope = typeof scopeOverride === 'string' ? scopeOverride : warnScope;
    const label = scope === 'admin'
      ? 'ADMIN ONLY (preview)'
      : scope === 'all_withdrawers'
        ? 'ALL non-banned DOGS withdrawal users (paid + pending)'
        : 'ALL non-banned PAID DOGS withdrawal users';
    if (!window.confirm(`Send DOGS Payout Proof Warning in Telegram to ${label}?`)) {
      return;
    }
    setWarningAllDogs(true);
    try {
      const res = await api.post('/broadcast/warn-dogs-history', { scope });
      toast.success(res.data?.message || 'DOGS proof warning broadcast started!');
      fetchWarnStatus();
    } catch (err) {
      toast.error(err.response?.data?.error || 'Failed to start DOGS proof warning broadcast');
      setWarningAllDogs(false);
    }
  };

  const handleToggleTrust = async (telegramId, currentlyTrusted, label = '') => {
    const nextTrusted = !currentlyTrusted;
    setTrustBusyId(String(telegramId));
    try {
      const res = await api.post(`/dogs/users/${telegramId}/trust`, { trusted: nextTrusted });
      toast.success(res.data?.message || (nextTrusted ? `Marked ${label || telegramId} as Unsuspicious!` : 'Trusted status removed'));
      setLookupResults(prev => prev.map(u => String(u.telegram_id) === String(telegramId) ? { ...u, is_trusted_dogs: nextTrusted, is_banned: nextTrusted ? false : u.is_banned } : u));
      if (auditData?.user && String(auditData.user.telegram_id) === String(telegramId)) {
        setAuditData(prev => ({ ...prev, user: { ...prev.user, is_trusted_dogs: nextTrusted, is_banned: nextTrusted ? false : prev.user.is_banned } }));
      }
      if (auditTarget && String(auditTarget.telegram_id) === String(telegramId)) {
        setAuditTarget(prev => ({ ...prev, is_trusted_dogs: nextTrusted, is_flagged: nextTrusted ? false : prev.is_flagged, flag_reason: nextTrusted ? null : prev.flag_reason }));
      }
      fetchOverview();
    } catch (err) {
      toast.error(err.response?.data?.error || 'Failed to update trust status');
    } finally {
      setTrustBusyId(null);
    }
  };

  const handleAdjustDogs = async (telegramId, currentBal = 0, label = '', action = 'add') => {
    const actionLabel = action === 'add' ? 'ADD to' : action === 'deduct' ? 'DEDUCT from' : 'SET exact DOGS balance for';
    const raw = window.prompt(
      `Enter DOGS amount to ${actionLabel} ${label || telegramId} (Current: ${Number(currentBal || 0).toFixed(0)} DOGS):`,
      action === 'set' ? String(Math.floor(Number(currentBal || 0))) : ''
    );
    if (raw === null || raw.trim() === '') return;
    const amt = Number(raw);
    if (!Number.isFinite(amt) || amt < 0) {
      return toast.error('Enter a valid non-negative number');
    }
    setAdjustBusyId(String(telegramId));
    try {
      const res = await api.post(`/dogs/users/${telegramId}/adjust-balance`, { action, amount: amt });
      const newBal = res.data?.dogs_balance;
      toast.success(res.data?.message || `DOGS updated to ${newBal}`);
      setLookupResults(prev => prev.map(u => String(u.telegram_id) === String(telegramId) ? { ...u, dogs_balance: newBal } : u));
      if (auditData?.user && String(auditData.user.telegram_id) === String(telegramId)) {
        setAuditData(prev => ({ ...prev, user: { ...prev.user, dogs_balance: newBal } }));
      }
      fetchOverview();
    } catch (err) {
      toast.error(err.response?.data?.error || 'Failed to adjust DOGS');
    } finally {
      setAdjustBusyId(null);
    }
  };

  const handleLookupUsers = async (e) => {
    e?.preventDefault?.();
    const q = lookupQuery.trim();
    if (!q) return setLookupResults([]);
    setLookupLoading(true);
    try {
      const res = await api.get(`/dogs/users/lookup?q=${encodeURIComponent(q)}`);
      setLookupResults(res.data?.users || []);
    } catch (err) {
      toast.error(err.response?.data?.error || 'Lookup failed');
    } finally {
      setLookupLoading(false);
    }
  };

  const handleBlockAndReject = async (item) => {
    const label = item.username ? `@${item.username}` : (item.first_name || item.telegram_id);
    if (!window.confirm(`PERMANENTLY BLOCK ${label} (ID: ${item.telegram_id}) and reject ${parseFloat(item.dogs_amount)} DOGS without refund? Their account and wallet will be blocked from future withdrawals.`)) return;
    setProcessingId(item.id);
    try {
      await api.post(`/dogs/withdrawals/${item.id}/reject`, {
        ban_user: true,
        refund: false,
        rejection_reason: 'Permanently blocked for spam/bot activity.',
      });
      toast.success(`⛔ Permanently blocked ${label} & rejected withdrawal`);
      fetchOverview();
    } catch (err) {
      toast.error(err.response?.data?.error || 'Failed to block & reject');
    } finally {
      setProcessingId(null);
    }
  };

  const handleBulkRejectFlagged = async () => {
    const flaggedPending = withdrawals.filter(w => w.status === 'pending' && w.is_flagged);
    if (flaggedPending.length === 0) return toast.error('No flagged pending withdrawals');
    if (!window.confirm(`PERMANENTLY BLOCK & REJECT ALL ${flaggedPending.length} flagged spam accounts without refund?`)) return;
    setBulkRejecting(true);
    try {
      const res = await api.post('/dogs/withdrawals/bulk-reject-flagged', {
        rejection_reason: 'Flagged spam/bot activity — permanently blocked.',
        refund: false,
        ban_users: true,
      });
      toast.success(res.data?.message || 'Flagged spam accounts permanently blocked & rejected');
      fetchOverview();
    } catch (err) {
      toast.error(err.response?.data?.error || 'Bulk block failed');
    } finally {
      setBulkRejecting(false);
    }
  };

  const withdrawals = data?.withdrawals || [];
  const filtered = withdrawals.filter(w => {
    if (filter !== 'all' && w.status !== filter) return false;
    if (filter === 'pending') {
      if (pendingSubFilter === 'real' && w.is_flagged) return false;
      if (pendingSubFilter === 'spam' && !w.is_flagged) return false;
    }
    if (onlyFlagged && !w.is_flagged) return false;
    if (wdSearch.trim()) {
      const q = wdSearch.trim().toLowerCase();
      const hay = `${w.username || ''} ${w.first_name || ''} ${w.telegram_id || ''} ${w.wallet_address || ''} ${w.flag_reason || ''}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
  const flaggedPendingCount = withdrawals.filter(w => w.status === 'pending' && w.is_flagged).length;
  const realPendingCount = withdrawals.filter(w => w.status === 'pending' && !w.is_flagged).length;
  const approvedCount = withdrawals.filter(w => w.status === 'approved').length;
  const treasuryBal = Number(data?.treasuryDogs?.balance || 0);
  const treasuryWalletAddr = data?.treasuryWalletAddress || data?.treasuryDogs?.walletAddress || '';
  const treasuryTonGas = data?.treasuryDogs?.tonBalance;

  const handleCopyTreasuryWallet = () => {
    if (!treasuryWalletAddr) return;
    navigator.clipboard.writeText(treasuryWalletAddr);
    setCopiedWallet(true);
    toast.success('Treasury DOGS deposit address copied!');
    setTimeout(() => setCopiedWallet(false), 2000);
  };

  return (
    <div className="p-4 md:p-8 max-w-6xl mx-auto space-y-6 pb-20">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-black text-ink flex items-center gap-2">
            <span>🦴</span> DOGS Referral Campaign
          </h1>
          <p className="text-xs text-ink-soft mt-1">
            +{rewardInput} DOGS per referral • 1st Min: {firstMinWithdrawInput} DOGS • 2nd+ Min: {subsequentMinWithdrawInput} DOGS • Fee: {withdrawalFeeInput}% • Jetton: EQCvxJ...DOGS
          </p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <button
            onClick={handleWarnAllDogs}
            disabled={warningAllDogs}
            className="px-3.5 py-2 rounded-xl bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-400 hover:to-amber-500 text-black font-black text-xs uppercase tracking-wider flex items-center gap-1.5 shadow-lg shadow-amber-500/20 disabled:opacity-50"
            title="Broadcast payout proof warning to all paid non-banned DOGS users"
          >
            <AlertTriangle size={14} />
            {warningAllDogs ? 'Sending...' : 'Warn All DOGS Proof'}
          </button>
          <button
            onClick={handleToggleAutoPayout}
            disabled={togglingAutoPayout}
            className={`px-3.5 py-2 rounded-xl border flex items-center gap-2.5 text-xs font-black transition-all ${
              autoPayoutInput
                ? 'bg-emerald-500/15 border-emerald-400/50 text-emerald-300 hover:bg-emerald-500/25'
                : 'bg-rose-500/15 border-rose-400/50 text-rose-300 hover:bg-rose-500/25'
            }`}
            title="Toggle instant automatic DOGS withdrawals ON or OFF"
          >
            <span className="uppercase tracking-wider">
              Auto-Withdraw: {autoPayoutInput ? 'ON' : 'OFF'}
            </span>
            <span
              className={`w-9 h-5 rounded-full p-0.5 transition-colors flex items-center ${
                autoPayoutInput ? 'bg-emerald-500 justify-end' : 'bg-slate-600 justify-start'
              }`}
            >
              <span className="w-4 h-4 rounded-full bg-white shadow" />
            </span>
          </button>
          <button
            onClick={fetchOverview}
            className="px-3.5 py-2 rounded-xl bg-surface-soft border border-border text-ink-soft hover:text-ink flex items-center gap-2 text-xs font-bold"
          >
            <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
            Refresh
          </button>
        </div>
      </div>

      {/* Treasury Deposit Address Card (exact TREASURY_MNEMONIC payout wallet) */}
      {treasuryWalletAddr && (
        <div className="bg-amber-500/10 border border-amber-400/40 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-1 min-w-0">
            <p className="text-[11px] font-black uppercase tracking-wider text-amber-300">
              Load DOGS & Gas TON into THIS Treasury Wallet (Payout Signer)
            </p>
            <p className="font-mono text-xs text-ink break-all font-bold select-all">
              {treasuryWalletAddr}
            </p>
            <p className="text-[11px] text-ink-soft">
              Live Gas: <b className={Number(treasuryTonGas || 0) >= 0.065 ? 'text-emerald-400' : 'text-rose-400'}>
                {treasuryTonGas !== null && treasuryTonGas !== undefined ? `${Number(treasuryTonGas).toFixed(4)} TON` : 'Checking...'}
              </b> (keep &ge; 0.065 TON per Jetton send)
            </p>
          </div>
          <button
            onClick={handleCopyTreasuryWallet}
            className="px-3.5 py-2 rounded-xl bg-amber-400 hover:bg-amber-300 text-black font-black text-xs uppercase tracking-wider flex items-center gap-1.5 shrink-0"
          >
            {copiedWallet ? <Check size={14} /> : <Copy size={14} />}
            {copiedWallet ? 'Copied!' : 'Copy Wallet'}
          </button>
        </div>
      )}

      {/* Metrics */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <div className="bg-surface-soft border border-amber-500/30 rounded-2xl p-4">
          <div className="flex items-center gap-2 text-amber-400 text-xs font-black uppercase mb-1">
            <Wallet size={14} /> Treasury DOGS
          </div>
          <p className="text-2xl font-black text-ink">{treasuryBal.toLocaleString(undefined, { maximumFractionDigits: 2 })}</p>
          <p className="text-[11px] text-ink-soft mt-0.5">
            {data?.treasuryDogs?.jettonWalletAddress ? 'Jetton Wallet Active' : 'Load DOGS into Treasury Wallet above'}
          </p>
        </div>

        <div className="bg-surface-soft border border-border rounded-2xl p-4">
          <div className="flex items-center gap-2 text-emerald-400 text-xs font-black uppercase mb-1">
            <Users size={14} /> Rewarded Refs
          </div>
          <p className="text-2xl font-black text-ink">{data?.stats?.totalRewardedReferrals || 0}</p>
          <p className="text-[11px] text-ink-soft mt-0.5">{(data?.stats?.totalCreditedDogs || 0).toLocaleString()} DOGS credited</p>
        </div>

        <div className="bg-surface-soft border border-border rounded-2xl p-4">
          <div className="text-cyan-400 text-xs font-black uppercase mb-1">Circulating Balance</div>
          <p className="text-2xl font-black text-ink">{(data?.stats?.circulatingDogs || 0).toLocaleString()}</p>
          <p className="text-[11px] text-ink-soft mt-0.5">DOGS held by users</p>
        </div>

        <div className="bg-surface-soft border border-border rounded-2xl p-4">
          <div className="text-rose-400 text-xs font-black uppercase mb-1">Pending Payouts</div>
          <p className="text-2xl font-black text-ink">{data?.stats?.pendingCount || 0}</p>
          <p className="text-[11px] text-ink-soft mt-0.5">{(data?.stats?.totalPaidDogs || 0).toLocaleString()} DOGS paid total</p>
        </div>
      </div>

      {/* Settings */}
      <div className="bg-surface-soft border border-border rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-sm font-black uppercase tracking-wider text-ink">Campaign Rules</h2>
          <div className="flex items-center gap-4">
            <label className="flex items-center gap-2 text-xs font-bold text-emerald-400 cursor-pointer">
              <input type="checkbox" checked={autoPayoutInput} onChange={e => setAutoPayoutInput(e.target.checked)} className="w-4 h-4 accent-emerald-400" />
              ⚡ Automatic Payouts
            </label>
            <label className="flex items-center gap-2 text-xs font-bold text-ink cursor-pointer">
              <input type="checkbox" checked={activeInput} onChange={e => setActiveInput(e.target.checked)} className="w-4 h-4 accent-amber-400" />
              Campaign Active
            </label>
          </div>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-6 gap-4 items-end">
          <div>
            <label className="block text-[11px] font-bold text-ink-soft mb-1">DOGS per Valid Referral</label>
            <input
              type="number"
              value={rewardInput}
              onChange={e => setRewardInput(e.target.value)}
              className="w-full bg-surface border border-border rounded-xl px-3 py-2 text-sm text-ink font-bold"
            />
          </div>
          <div>
            <label className="block text-[11px] font-bold text-ink-soft mb-1">1st Min Withdraw (DOGS)</label>
            <input
              type="number"
              min={1}
              value={firstMinWithdrawInput}
              onChange={e => setFirstMinWithdrawInput(e.target.value)}
              className="w-full bg-surface border border-border rounded-xl px-3 py-2 text-sm text-ink font-bold"
            />
          </div>
          <div>
            <label className="block text-[11px] font-bold text-ink-soft mb-1">2nd+ Min Withdraw (DOGS)</label>
            <input
              type="number"
              min={1}
              value={subsequentMinWithdrawInput}
              onChange={e => setSubsequentMinWithdrawInput(e.target.value)}
              className="w-full bg-surface border border-border rounded-xl px-3 py-2 text-sm text-ink font-bold"
            />
          </div>
          <div>
            <label className="block text-[11px] font-bold text-ink-soft mb-1">Withdrawal Fee (%)</label>
            <input
              type="number"
              min={0}
              max={50}
              step="0.5"
              value={withdrawalFeeInput}
              onChange={e => setWithdrawalFeeInput(e.target.value)}
              className="w-full bg-surface border border-border rounded-xl px-3 py-2 text-sm text-ink font-bold"
            />
          </div>
          <div>
            <label className="block text-[11px] font-bold text-ink-soft mb-1">Daily Limit / 24h</label>
            <input
              type="number"
              min={1}
              value={dailyLimitInput}
              onChange={e => setDailyLimitInput(e.target.value)}
              className="w-full bg-surface border border-border rounded-xl px-3 py-2 text-sm text-ink font-bold"
            />
          </div>
          <button
            onClick={handleSaveSettings}
            disabled={savingSettings}
            className="py-2.5 px-4 rounded-xl bg-amber-400 hover:bg-amber-300 text-black font-black text-xs uppercase tracking-wider flex items-center justify-center gap-2 disabled:opacity-50"
          >
            <Save size={14} /> {savingSettings ? 'Saving...' : 'Save Settings'}
          </button>
        </div>
      </div>

      {/* Quick User Lookup, Adjust DOGS & Unsuspicious Tool */}
      <div className="bg-surface-soft border border-border rounded-2xl p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-black uppercase tracking-wider text-ink flex items-center gap-2">
              <SlidersHorizontal size={15} className="text-amber-400" />
              User DOGS Balance &amp; Trust Manager
            </h2>
            <p className="text-[11px] text-ink-soft mt-0.5">
              Search any user by Telegram ID, @username, or TON wallet to add/deduct/set DOGS or mark them Unsuspicious (Trusted).
            </p>
          </div>
        </div>
        <form onSubmit={handleLookupUsers} className="flex gap-2">
          <div className="relative flex-1">
            <Search size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-ink-soft" />
            <input
              type="text"
              value={lookupQuery}
              onChange={e => setLookupQuery(e.target.value)}
              placeholder="Search user ID, @username, or TON wallet..."
              className="w-full bg-surface border border-border rounded-xl pl-10 pr-3 py-2 text-xs text-ink font-medium"
            />
          </div>
          <button
            type="submit"
            disabled={lookupLoading}
            className="px-4 py-2 rounded-xl bg-indigo-500 hover:bg-indigo-400 text-white font-black text-xs uppercase tracking-wider disabled:opacity-50"
          >
            {lookupLoading ? 'Searching...' : 'Find User'}
          </button>
        </form>

        {lookupResults.length > 0 && (
          <div className="space-y-2 pt-1">
            {lookupResults.map(u => {
              const label = u.username ? `@${u.username}` : (u.first_name || u.telegram_id);
              return (
                <div key={u.telegram_id} className="bg-surface border border-border rounded-xl p-3 flex flex-col md:flex-row md:items-center justify-between gap-3">
                  <div className="space-y-0.5">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-black text-xs text-ink">{label}</span>
                      <span className="text-[11px] font-mono text-ink-soft">ID: {u.telegram_id}</span>
                      {u.is_trusted_dogs && (
                        <span className="px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 text-[10px] font-black flex items-center gap-1">
                          <ShieldCheck size={10} /> Trusted / Unsuspicious
                        </span>
                      )}
                      {u.is_banned && (
                        <span className="px-2 py-0.5 rounded-full bg-rose-500/20 text-rose-300 text-[10px] font-black">BANNED</span>
                      )}
                    </div>
                    <p className="text-[11px] text-ink-soft">
                      DOGS: <b className="text-amber-400">{u.dogs_balance.toLocaleString()} 🦴</b> · Ads: <b className="text-ink">{u.total_ads_watched}</b> · Valid Refs: <b className="text-ink">{u.valid_referrals}</b>
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5 flex-wrap shrink-0">
                    <button
                      type="button"
                      onClick={() => handleAdjustDogs(u.telegram_id, u.dogs_balance, label, 'add')}
                      disabled={adjustBusyId === String(u.telegram_id)}
                      className="px-2.5 py-1.5 rounded-lg bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 text-[11px] font-black hover:bg-emerald-500/25"
                    >
                      + Add DOGS
                    </button>
                    <button
                      type="button"
                      onClick={() => handleAdjustDogs(u.telegram_id, u.dogs_balance, label, 'deduct')}
                      disabled={adjustBusyId === String(u.telegram_id)}
                      className="px-2.5 py-1.5 rounded-lg bg-rose-500/15 text-rose-300 border border-rose-500/30 text-[11px] font-black hover:bg-rose-500/25"
                    >
                      - Deduct
                    </button>
                    <button
                      type="button"
                      onClick={() => handleAdjustDogs(u.telegram_id, u.dogs_balance, label, 'set')}
                      disabled={adjustBusyId === String(u.telegram_id)}
                      className="px-2.5 py-1.5 rounded-lg bg-amber-500/15 text-amber-300 border border-amber-500/30 text-[11px] font-black hover:bg-amber-500/25"
                    >
                      Set DOGS
                    </button>
                    <button
                      type="button"
                      onClick={() => handleToggleTrust(u.telegram_id, u.is_trusted_dogs, label)}
                      disabled={trustBusyId === String(u.telegram_id)}
                      className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-black flex items-center gap-1 ${
                        u.is_trusted_dogs
                          ? 'bg-emerald-500/25 text-emerald-200 border-emerald-400/50'
                          : 'bg-cyan-500/15 text-cyan-300 border-cyan-500/30 hover:bg-cyan-500/25'
                      }`}
                    >
                      <ShieldCheck size={12} />
                      {u.is_trusted_dogs ? 'Trusted ✓' : 'Make Unsuspicious'}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Withdrawals */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 flex-wrap">
            {['pending', 'approved', 'rejected', 'all'].map(tab => (
              <button
                key={tab}
                onClick={() => setFilter(tab)}
                className={`px-3.5 py-1.5 rounded-xl text-xs font-black uppercase tracking-wider border transition-all ${
                  filter === tab
                    ? 'bg-amber-400 text-black border-amber-400'
                    : 'bg-surface-soft text-ink-soft border-border hover:text-ink'
                }`}
              >
                {tab}{tab === 'approved' ? ` (${approvedCount})` : tab === 'pending' ? ` (${realPendingCount + flaggedPendingCount})` : ''}
              </button>
            ))}
            {filter === 'pending' && (
              <div className="flex items-center gap-1.5 pl-1 border-l border-border">
                <button
                  type="button"
                  onClick={() => setPendingSubFilter(v => v === 'real' ? 'all' : 'real')}
                  className={`px-3 py-1.5 rounded-xl text-xs font-black uppercase tracking-wider border transition-all flex items-center gap-1 ${
                    pendingSubFilter === 'real'
                      ? 'bg-emerald-500 text-black border-emerald-500'
                      : 'bg-surface-soft text-emerald-300 border-emerald-500/30 hover:bg-emerald-500/10'
                  }`}
                >
                  <ShieldCheck size={12} /> Real ({realPendingCount})
                </button>
                <button
                  type="button"
                  onClick={() => setPendingSubFilter(v => v === 'spam' ? 'all' : 'spam')}
                  className={`px-3 py-1.5 rounded-xl text-xs font-black uppercase tracking-wider border transition-all flex items-center gap-1 ${
                    pendingSubFilter === 'spam'
                      ? 'bg-rose-500 text-white border-rose-500'
                      : 'bg-surface-soft text-rose-300 border-rose-500/30 hover:bg-rose-500/10'
                  }`}
                >
                  <ShieldAlert size={12} /> Spam ({flaggedPendingCount})
                </button>
              </div>
            )}
            <button
              type="button"
              onClick={() => setOnlyFlagged(v => !v)}
              className={`px-3 py-1.5 rounded-xl text-xs font-black uppercase tracking-wider border transition-all flex items-center gap-1 ${
                onlyFlagged
                  ? 'bg-rose-500 text-white border-rose-500'
                  : 'bg-surface-soft text-rose-300 border-rose-500/30 hover:bg-rose-500/10'
              }`}
            >
              <AlertTriangle size={12} /> Flagged Only
            </button>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <div className="relative">
              <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-soft" />
              <input
                type="text"
                value={wdSearch}
                onChange={e => setWdSearch(e.target.value)}
                placeholder="Filter @user, ID, wallet..."
                className="bg-surface-soft border border-border rounded-xl pl-8 pr-3 py-1.5 text-xs text-ink placeholder:text-ink-soft"
              />
            </div>
            {filter === 'pending' && flaggedPendingCount > 0 && (
              <button
                type="button"
                onClick={handleBulkRejectFlagged}
                disabled={bulkRejecting}
                className="px-3 py-1.5 rounded-xl bg-rose-500/20 text-rose-300 border border-rose-500/40 font-black text-xs uppercase hover:bg-rose-500/30 disabled:opacity-50"
              >
                {bulkRejecting ? 'Blocking...' : `Block All Spam (${flaggedPendingCount})`}
              </button>
            )}
          </div>
        </div>

        {/* Mass Warn History Bar (always accessible on Pending, Approved, Rejected & All) */}
        <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-3 bg-surface-soft p-4 px-5 rounded-2xl border border-amber-500/30 shadow-md">
          <div className="space-y-1">
            <h3 className="font-bold text-ink text-sm flex items-center gap-2">
              <AlertTriangle size={16} className="text-amber-400" />
              Warn All DOGS Withdrawal Users ({approvedCount} Paid)
            </h3>
            <p className="text-xs text-ink-soft">
              Remind DOGS withdrawers in Telegram to post #DogsProof screenshot in @TaskyOfficialCommunity.
            </p>
            {warnStatus && warnStatus.total > 0 && (
              <p className="text-[11px] font-mono text-amber-300">
                Status: <b>{warnStatus.status.toUpperCase()}</b> · Target: <b>{warnStatus.total}</b> · Sent: <b className="text-emerald-400">{warnStatus.success}</b> · Failed: <b className="text-rose-400">{warnStatus.failed}</b>
              </p>
            )}
          </div>
          <div className="flex items-center gap-2 flex-wrap shrink-0">
            <select
              value={warnScope}
              onChange={(e) => setWarnScope(e.target.value)}
              className="bg-surface border border-border rounded-xl px-3 py-2 text-xs font-bold text-ink"
            >
              <option value="approved">Paid DOGS Users Only</option>
              <option value="all_withdrawers">All DOGS Withdrawers (Paid + Pending)</option>
              <option value="admin">Test Preview (Admin Only)</option>
            </select>
            <button
              type="button"
              onClick={() => handleWarnAllDogs()}
              disabled={warningAllDogs}
              className="px-4 py-2.5 rounded-xl bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-400 hover:to-amber-500 text-black font-black text-xs uppercase tracking-wider flex items-center gap-2 shadow-lg shadow-amber-500/20 disabled:opacity-50 transition-all cursor-pointer"
            >
              <AlertTriangle size={15} />
              <span>{warningAllDogs ? 'Sending...' : '⚠️ Warn All DOGS Users'}</span>
            </button>
          </div>
        </div>

        {filtered.length === 0 ? (
          <div className="bg-surface-soft border border-border rounded-2xl p-8 text-center text-sm text-ink-soft">
            No {filter} DOGS withdrawals.
          </div>
        ) : (
          <div className="space-y-3">
            {filtered.map(item => (
              <div key={item.id} className="bg-surface-soft border border-border rounded-2xl p-4 flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div className="space-y-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-black text-ink text-sm">
                      {item.username ? `@${item.username}` : (item.first_name || `ID: ${item.telegram_id}`)}
                    </span>
                    <span className="text-[11px] font-mono text-ink-soft">ID: {item.telegram_id}</span>
                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-black uppercase ${
                      item.status === 'approved' ? 'bg-emerald-500/20 text-emerald-400' :
                      item.status === 'rejected' ? 'bg-rose-500/20 text-rose-400' :
                      item.status === 'processing' ? 'bg-cyan-500/20 text-cyan-400' :
                      'bg-amber-500/20 text-amber-400'
                    }`}>{item.status}</span>
                    {item.is_trusted_dogs && (
                      <span className="px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 text-[10px] font-black flex items-center gap-1">
                        <ShieldCheck size={10} /> Trusted
                      </span>
                    )}
                    {item.is_flagged && (
                      <span className="px-2 py-0.5 rounded-full bg-rose-500/20 text-rose-300 border border-rose-500/30 text-[10px] font-black flex items-center gap-1">
                        <AlertTriangle size={10} /> {item.flag_reason}
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-ink-soft font-mono break-all">Wallet: {item.wallet_address}</p>
                  <p className="text-[11px] text-ink-soft">
                    Ads: <b className="text-ink">{item.total_ads_watched || 0}</b> • Valid Refs: <b className="text-ink">{item.valid_referrals || 0}</b> • Bal: <b className="text-amber-300">{parseFloat(item.dogs_balance || 0).toFixed(0)} DOGS</b> • Requested: {new Date(item.requested_at).toLocaleString()}
                  </p>
                  {item.tx_hash && (
                    <a
                      href={item.tx_hash.startsWith('http') ? item.tx_hash : `https://tonviewer.com/transaction/${item.tx_hash}`}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 text-xs text-cyan-400 hover:underline font-bold"
                    >
                      View TX <ExternalLink size={12} />
                    </a>
                  )}
                </div>

                <div className="flex items-center gap-2 shrink-0 flex-wrap">
                  <div className="text-right mr-2">
                    <p className="text-lg font-black text-amber-400">{parseFloat(item.dogs_amount).toFixed(0)} DOGS</p>
                  </div>
                  <button
                    onClick={() => openReferralAudit(item)}
                    className="px-3 py-2 rounded-xl bg-indigo-500/20 text-indigo-300 border border-indigo-500/30 font-black text-xs uppercase flex items-center gap-1.5 hover:bg-indigo-500/30 transition-colors"
                    title="Inspect referred users, join dates, balances & tasks"
                  >
                    <Eye size={13} /> Inspect Refs
                  </button>
                  <button
                    onClick={() => handleToggleTrust(item.telegram_id, item.is_trusted_dogs, item.username ? `@${item.username}` : item.telegram_id)}
                    disabled={trustBusyId === String(item.telegram_id)}
                    className={`px-3 py-2 rounded-xl border font-black text-xs uppercase flex items-center gap-1.5 transition-colors disabled:opacity-50 ${
                      item.is_trusted_dogs
                        ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                        : 'bg-cyan-500/15 text-cyan-300 border-cyan-500/30 hover:bg-cyan-500/25'
                    }`}
                    title="Mark user as Unsuspicious (Trusted) so fraud filters won't block their withdrawals"
                  >
                    <ShieldCheck size={13} /> {item.is_trusted_dogs ? 'Trusted ✓' : 'Make Unsuspicious'}
                  </button>
                  <button
                    onClick={() => handleAdjustDogs(item.telegram_id, item.dogs_balance, item.username ? `@${item.username}` : item.telegram_id, 'add')}
                    disabled={adjustBusyId === String(item.telegram_id)}
                    className="px-2.5 py-2 rounded-xl bg-amber-500/15 text-amber-300 border border-amber-500/30 font-black text-xs uppercase hover:bg-amber-500/25 disabled:opacity-50"
                    title="Add DOGS balance to this user"
                  >
                    + DOGS
                  </button>
                  {item.status === 'approved' && (
                    <button
                      onClick={() => handleWarnDogsUser(item)}
                      disabled={warningId === item.id}
                      className="px-3 py-2 rounded-xl border border-amber-500/30 text-amber-400 hover:bg-amber-500/15 font-black text-xs uppercase flex items-center gap-1.5 disabled:opacity-50 transition-colors"
                      title="Send DOGS payout proof warning in Telegram"
                    >
                      <AlertTriangle size={13} /> {warningId === item.id ? 'Sending...' : 'Warn'}
                    </button>
                  )}
                  {item.status === 'pending' && (
                    <>
                      {data?.hasTreasuryMnemonic && (
                        <button
                          onClick={() => handleAutoSendApprove(item)}
                          disabled={processingId === item.id}
                          className="px-3 py-2 rounded-xl bg-gradient-to-r from-amber-400 to-emerald-400 text-black font-black text-xs uppercase flex items-center gap-1.5 disabled:opacity-50"
                        >
                          <Send size={13} /> Send On-Chain
                        </button>
                      )}
                      <button
                        onClick={() => handleManualApprove(item)}
                        disabled={processingId === item.id}
                        className="px-3 py-2 rounded-xl bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 font-black text-xs uppercase flex items-center gap-1.5 disabled:opacity-50"
                      >
                        <CheckCircle size={13} /> Mark Paid
                      </button>
                      <button
                        onClick={() => handleBlockAndReject(item)}
                        disabled={processingId === item.id}
                        className="px-3 py-2 rounded-xl bg-rose-600/30 text-rose-200 border border-rose-500/50 font-black text-xs uppercase flex items-center gap-1.5 hover:bg-rose-600/45 disabled:opacity-50"
                        title="Permanently ban this account & wallet and reject without refund"
                      >
                        <ShieldAlert size={13} /> Block & Reject
                      </button>
                      <button
                        onClick={() => setRejectModalItem(item)}
                        disabled={processingId === item.id}
                        className="px-3 py-2 rounded-xl bg-rose-500/20 text-rose-300 border border-rose-500/30 font-black text-xs uppercase flex items-center gap-1.5 disabled:opacity-50"
                      >
                        <XCircle size={13} /> Reject
                      </button>
                    </>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <RejectWithdrawalModal
        isOpen={!!rejectModalItem}
        onClose={() => setRejectModalItem(null)}
        onConfirm={handleRejectConfirm}
        userName={rejectModalItem?.username ? `@${rejectModalItem.username}` : (rejectModalItem?.first_name || rejectModalItem?.telegram_id)}
        amount={parseFloat(rejectModalItem?.dogs_amount || 0).toFixed(0)}
        token="DOGS"
        defaultReason="Suspicious referral activity."
        isProcessing={!!processingId}
      />

      {/* Referral & User Deep Audit Modal */}
      {auditTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5 bg-black/80 backdrop-blur-sm"
          onClick={() => setAuditTarget(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="bg-[#0f0a1e] border border-indigo-500/30 rounded-3xl w-full max-w-4xl max-h-[90vh] flex flex-col overflow-hidden shadow-2xl"
          >
            {/* Header */}
            <div className="px-6 py-4 border-b border-white/10 flex items-start justify-between gap-3 shrink-0">
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <Users size={18} className="text-indigo-400" />
                  <h2 className="text-base sm:text-lg font-black text-white">
                    Referral Audit · {auditTarget.username ? `@${auditTarget.username}` : (auditTarget.first_name || `ID ${auditTarget.telegram_id}`)}
                  </h2>
                  <span className="text-[11px] font-mono text-white/40">ID: {auditTarget.telegram_id}</span>
                  {auditTarget.is_flagged && (
                    <span className="px-2 py-0.5 rounded-full bg-rose-500/20 text-rose-300 border border-rose-500/30 text-[10px] font-black flex items-center gap-1">
                      <AlertTriangle size={10} /> {auditTarget.flag_reason}
                    </span>
                  )}
                </div>
                <p className="text-xs text-white/50 mt-1">
                  Inspect joined friends, usernames, join dates, balances & tasks before approving or rejecting{' '}
                  <span className="text-amber-400 font-black">{parseFloat(auditTarget.dogs_amount || 0).toFixed(0)} DOGS</span>.
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => handleToggleTrust(auditTarget.telegram_id, auditData?.user?.is_trusted_dogs ?? auditTarget.is_trusted_dogs, auditTarget.username ? `@${auditTarget.username}` : auditTarget.telegram_id)}
                  disabled={trustBusyId === String(auditTarget.telegram_id)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-black uppercase border flex items-center gap-1.5 ${
                    (auditData?.user?.is_trusted_dogs ?? auditTarget.is_trusted_dogs)
                      ? 'bg-emerald-500/25 text-emerald-200 border-emerald-400/50'
                      : 'bg-cyan-500/20 text-cyan-200 border-cyan-400/40 hover:bg-cyan-500/30'
                  }`}
                >
                  <ShieldCheck size={13} />
                  {(auditData?.user?.is_trusted_dogs ?? auditTarget.is_trusted_dogs) ? 'Trusted ✓' : 'Make Unsuspicious'}
                </button>
                <button
                  type="button"
                  onClick={() => handleAdjustDogs(auditTarget.telegram_id, auditData?.user?.dogs_balance ?? auditTarget.dogs_balance ?? 0, auditTarget.username ? `@${auditTarget.username}` : auditTarget.telegram_id, 'set')}
                  className="px-3 py-1.5 rounded-xl text-xs font-black uppercase bg-amber-500/20 text-amber-300 border border-amber-500/40 hover:bg-amber-500/30"
                >
                  Adjust DOGS
                </button>
                <button
                  type="button"
                  onClick={() => setAuditTarget(null)}
                  className="text-white/50 hover:text-white px-2.5 py-1 rounded-lg bg-white/5 text-sm font-bold"
                >
                  ✕
                </button>
              </div>
            </div>

            {/* Body */}
            <div className="p-5 overflow-y-auto space-y-4 flex-1">
              {auditLoading ? (
                <div className="py-16 flex flex-col items-center justify-center gap-2 text-white/50">
                  <RefreshCw size={24} className="animate-spin text-indigo-400" />
                  <span className="text-xs font-bold uppercase tracking-wider">Loading referral audit...</span>
                </div>
              ) : auditData ? (
                <>
                  {/* Main Account Summary */}
                  <div className="bg-white/5 border border-white/10 rounded-2xl p-4 grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                    <div>
                      <span className="text-[10px] uppercase text-white/40 font-bold block">User Joined</span>
                      <span className="text-white font-bold mt-0.5 block">
                        {auditData.user?.created_at ? new Date(auditData.user.created_at).toLocaleString() : '—'}
                      </span>
                    </div>
                    <div>
                      <span className="text-[10px] uppercase text-white/40 font-bold block">DOGS / TASKY / GRAM</span>
                      <span className="text-amber-300 font-mono font-bold mt-0.5 block">
                        {auditData.user?.dogs_balance?.toFixed(0)} 🦴 · {Math.floor(auditData.user?.balance || 0).toLocaleString()} T · {auditData.user?.gram_balance?.toFixed(3)} G
                      </span>
                    </div>
                    <div>
                      <span className="text-[10px] uppercase text-white/40 font-bold block">Tasks & Ads</span>
                      <span className="text-white font-bold mt-0.5 block">
                        {auditData.user?.tasks_approved || 0} Approved Tasks · {auditData.user?.total_ads_watched || 0} Ads
                      </span>
                    </div>
                    <div>
                      <span className="text-[10px] uppercase text-white/40 font-bold block">Shared Wallet Accounts</span>
                      <span className={`font-bold mt-0.5 block ${(auditData.shared_wallet_users?.length || 0) > 0 ? 'text-rose-400' : 'text-emerald-400'}`}>
                        {auditData.shared_wallet_users?.length || 0} other accounts
                      </span>
                    </div>
                  </div>

                  {auditData.shared_wallet_users?.length > 0 && (
                    <div className="bg-rose-500/10 border border-rose-500/30 rounded-2xl p-3 text-xs text-rose-200 flex items-start gap-2">
                      <ShieldAlert size={16} className="text-rose-400 shrink-0 mt-0.5" />
                      <div>
                        <p className="font-black text-rose-300">Shared TON Wallet Detected Across Accounts:</p>
                        <p className="text-[11px] font-mono mt-0.5">
                          {auditData.shared_wallet_users.map(u => `${u.username ? '@' + u.username : u.first_name || 'User'} (${u.telegram_id})${u.is_banned ? ' [BANNED]' : ''}`).join(', ')}
                        </p>
                      </div>
                    </div>
                  )}

                  {/* Referral Metrics */}
                  <div className="grid grid-cols-2 sm:grid-cols-6 gap-2.5">
                    {[
                      { label: 'Total Joined', val: auditData.summary?.total_joined ?? 0, tone: 'text-white' },
                      { label: 'DOGS Rewarded', val: auditData.summary?.dogs_rewarded_count ?? 0, tone: 'text-amber-400' },
                      { label: 'Valid (3+ Tasks)', val: auditData.summary?.valid_refs_count ?? 0, tone: 'text-emerald-400' },
                      { label: '0-Task Refs', val: auditData.summary?.zero_task_count ?? 0, tone: 'text-rose-400' },
                      { label: 'No Username', val: auditData.summary?.no_username_count ?? 0, tone: 'text-amber-300' },
                      { label: 'Banned Refs', val: auditData.summary?.banned_refs_count ?? 0, tone: 'text-rose-400' },
                    ].map(card => (
                      <div key={card.label} className="bg-white/5 border border-white/10 rounded-xl p-2.5">
                        <span className="text-[10px] uppercase text-white/40 font-bold block">{card.label}</span>
                        <span className={`text-lg font-black font-mono mt-0.5 block ${card.tone}`}>{card.val}</span>
                      </div>
                    ))}
                  </div>

                  {/* Filters & Search */}
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                    <div className="flex flex-wrap gap-1.5">
                      {[
                        { id: 'all', label: `All (${auditData.referrals?.length || 0})` },
                        { id: 'rewarded', label: 'DOGS Credited' },
                        { id: 'zero_tasks', label: '0 Tasks' },
                        { id: 'no_username', label: 'No @Username' },
                        { id: 'banned', label: 'Banned / Shared Wallet' },
                      ].map(f => (
                        <button
                          key={f.id}
                          type="button"
                          onClick={() => setAuditFilter(f.id)}
                          className={`px-3 py-1.5 rounded-lg text-[11px] font-bold transition-colors ${
                            auditFilter === f.id
                              ? 'bg-indigo-500 text-white'
                              : 'bg-white/5 text-white/60 hover:bg-white/10'
                          }`}
                        >
                          {f.label}
                        </button>
                      ))}
                    </div>
                    <div className="relative">
                      <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-white/40" />
                      <input
                        type="text"
                        value={auditSearch}
                        onChange={(e) => setAuditSearch(e.target.value)}
                        placeholder="Search name, @user, ID..."
                        className="pl-8 pr-3 py-1.5 rounded-xl bg-white/5 border border-white/10 text-xs text-white placeholder-white/30 focus:outline-none focus:border-indigo-400"
                      />
                    </div>
                  </div>

                  {/* Referred Users List */}
                  {(() => {
                    const q = auditSearch.trim().toLowerCase();
                    const list = (auditData.referrals || []).filter(r => {
                      if (auditFilter === 'rewarded' && !(r.dogs_credited_amount > 0)) return false;
                      if (auditFilter === 'zero_tasks' && (r.tasks_approved || 0) > 0) return false;
                      if (auditFilter === 'no_username' && r.username) return false;
                      if (auditFilter === 'banned' && !r.is_banned && !r.shared_wallet) return false;
                      if (q) {
                        const hay = `${r.first_name || ''} ${r.username || ''} ${r.telegram_id || ''}`.toLowerCase();
                        if (!hay.includes(q)) return false;
                      }
                      return true;
                    });

                    if (list.length === 0) {
                      return (
                        <div className="py-10 text-center text-xs text-white/40 bg-white/5 rounded-2xl border border-white/10">
                          No referred users match this filter.
                        </div>
                      );
                    }

                    return (
                      <div className="overflow-x-auto rounded-2xl border border-white/10">
                        <table className="w-full text-left border-collapse text-xs">
                          <thead>
                            <tr className="bg-white/5 border-b border-white/10 text-[10px] font-mono uppercase text-white/50">
                              <th className="p-3">Profile / Username</th>
                              <th className="p-3">Joined At</th>
                              <th className="p-3">Balances (DOGS / TASKY / GRAM)</th>
                              <th className="p-3">Activity</th>
                              <th className="p-3">Status</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-white/10">
                            {list.map((r) => (
                              <tr key={r.telegram_id} className="hover:bg-white/[0.03]">
                                <td className="p-3">
                                  <p className="font-bold text-white">{r.first_name || 'No Name'}</p>
                                  <div className="flex items-center gap-1.5 mt-0.5 flex-wrap">
                                    {r.username ? (
                                      <span className="text-[11px] font-mono text-indigo-300">@{r.username}</span>
                                    ) : (
                                      <span className="text-[10px] font-mono text-amber-300/80">No @username</span>
                                    )}
                                    <span className="text-[10px] font-mono text-white/40">· {r.telegram_id}</span>
                                  </div>
                                </td>
                                <td className="p-3 font-mono text-[11px] text-white/70 whitespace-nowrap">
                                  <span className="inline-flex items-center gap-1">
                                    <Clock size={11} className="text-white/40" />
                                    {r.joined_at ? new Date(r.joined_at).toLocaleString() : '—'}
                                  </span>
                                </td>
                                <td className="p-3 font-mono text-[11px] whitespace-nowrap">
                                  <span className="text-amber-300 font-bold">{r.dogs_balance.toFixed(0)} DOGS</span>
                                  <span className="text-white/40"> · </span>
                                  <span className="text-white/80">{Math.floor(r.balance).toLocaleString()} T</span>
                                  <span className="text-white/40"> · </span>
                                  <span className="text-emerald-300">{r.gram_balance.toFixed(3)} G</span>
                                </td>
                                <td className="p-3 text-[11px] text-white/80 whitespace-nowrap">
                                  <span className={`font-bold ${(r.tasks_approved || 0) >= 3 ? 'text-emerald-400' : (r.tasks_approved || 0) === 0 ? 'text-rose-400' : 'text-amber-300'}`}>
                                    {r.tasks_approved || 0} tasks
                                  </span>
                                  <span className="text-white/40"> · {r.total_ads_watched || 0} ads</span>
                                  {r.dogs_withdrawals_count > 0 && (
                                    <span className="block text-[10px] text-cyan-300">{r.dogs_withdrawals_count} DOGS w/d</span>
                                  )}
                                </td>
                                <td className="p-3">
                                  <div className="flex flex-wrap gap-1">
                                    {r.dogs_credited_amount > 0 && (
                                      <span className="px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300 text-[10px] font-bold">
                                        +{r.dogs_credited_amount} DOGS Credited
                                      </span>
                                    )}
                                    {r.is_banned && (
                                      <span className="px-2 py-0.5 rounded-full bg-rose-500/20 text-rose-300 text-[10px] font-bold">
                                        Banned
                                      </span>
                                    )}
                                    {r.shared_wallet && (
                                      <span className="px-2 py-0.5 rounded-full bg-rose-500/20 text-rose-300 text-[10px] font-bold">
                                        Shared Wallet
                                      </span>
                                    )}
                                    {!r.is_banned && !r.shared_wallet && !(r.dogs_credited_amount > 0) && (
                                      <span className="px-2 py-0.5 rounded-full bg-white/10 text-white/60 text-[10px] font-bold">
                                        {(r.tasks_approved || 0) > 0 ? 'In Progress' : 'Inactive (0 Tasks)'}
                                      </span>
                                    )}
                                  </div>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    );
                  })()}
                </>
              ) : (
                <div className="py-12 text-center text-xs text-rose-400">Failed to load audit data.</div>
              )}
            </div>

            {/* Footer Actions */}
            <div className="px-6 py-4 border-t border-white/10 bg-white/[0.02] flex flex-wrap items-center justify-between gap-3 shrink-0">
              <span className="text-[11px] font-mono text-white/50">
                Showing up to 200 most recent joined referrals
              </span>
              <div className="flex items-center gap-2 flex-wrap">
                {auditTarget.status === 'pending' && (
                  <>
                    {data?.hasTreasuryMnemonic && (
                      <button
                        type="button"
                        onClick={() => { const t = auditTarget; setAuditTarget(null); handleAutoSendApprove(t); }}
                        disabled={processingId === auditTarget.id}
                        className="px-3.5 py-2 rounded-xl bg-gradient-to-r from-amber-400 to-emerald-400 text-black font-black text-xs uppercase flex items-center gap-1.5 disabled:opacity-50"
                      >
                        <Send size={13} /> Send On-Chain
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => { const t = auditTarget; setAuditTarget(null); handleManualApprove(t); }}
                      disabled={processingId === auditTarget.id}
                      className="px-3.5 py-2 rounded-xl bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 font-black text-xs uppercase flex items-center gap-1.5 disabled:opacity-50"
                    >
                      <CheckCircle size={13} /> Mark Paid
                    </button>
                    <button
                      type="button"
                      onClick={() => { const t = auditTarget; setAuditTarget(null); setRejectModalItem(t); }}
                      disabled={processingId === auditTarget.id}
                      className="px-3.5 py-2 rounded-xl bg-rose-500/20 text-rose-300 border border-rose-500/30 font-black text-xs uppercase flex items-center gap-1.5 disabled:opacity-50"
                    >
                      <XCircle size={13} /> Reject
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={() => setAuditTarget(null)}
                  className="px-4 py-2 rounded-xl bg-white/10 text-white text-xs font-bold hover:bg-white/15"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
