import React, { useState, useEffect, useCallback } from 'react';
import { RefreshCw, CheckCircle, XCircle, Send, Wallet, Users, Save, ExternalLink, AlertTriangle, Copy, Check, Eye, Search, ShieldAlert, Clock } from 'lucide-react';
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

  // Referral & User Audit Modal State
  const [auditTarget, setAuditTarget] = useState(null); // withdrawal row
  const [auditData, setAuditData] = useState(null);
  const [auditLoading, setAuditLoading] = useState(false);
  const [auditFilter, setAuditFilter] = useState('all'); // 'all' | 'rewarded' | 'zero_tasks' | 'no_username' | 'banned'
  const [auditSearch, setAuditSearch] = useState('');

  const [rewardInput, setRewardInput] = useState(100);
  const [minWithdrawInput, setMinWithdrawInput] = useState(300);
  const [walletMinWithdrawInput, setWalletMinWithdrawInput] = useState(100);
  const [activeInput, setActiveInput] = useState(true);
  const [autoPayoutInput, setAutoPayoutInput] = useState(true);
  const [copiedWallet, setCopiedWallet] = useState(false);
  const [warningAllDogs, setWarningAllDogs] = useState(false);
  const [warningId, setWarningId] = useState(null);

  const fetchOverview = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.get('/dogs/overview');
      setData(res.data);
      if (res.data?.settings) {
        setRewardInput(res.data.settings.reward_per_referral ?? 100);
        setMinWithdrawInput(res.data.settings.min_withdrawal ?? 300);
        setWalletMinWithdrawInput(res.data.settings.wallet_min_withdrawal ?? 100);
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

  const handleSaveSettings = async () => {
    setSavingSettings(true);
    try {
      await api.post('/dogs/settings', {
        active: activeInput,
        auto_payout: autoPayoutInput,
        reward_per_referral: Number(rewardInput),
        min_withdrawal: Number(minWithdrawInput),
        wallet_min_withdrawal: Number(walletMinWithdrawInput)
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

  const handleWarnAllDogs = async () => {
    if (!window.confirm('Send the DOGS Payout Proof Warning to ALL non-banned users who have an approved DOGS withdrawal?')) {
      return;
    }
    setWarningAllDogs(true);
    try {
      const res = await api.post('/broadcast/warn-dogs-history');
      toast.success(res.data?.message || 'DOGS proof warning broadcast started!');
    } catch (err) {
      toast.error(err.response?.data?.error || 'Failed to start DOGS proof warning broadcast');
    } finally {
      setWarningAllDogs(false);
    }
  };

  const withdrawals = data?.withdrawals || [];
  const filtered = withdrawals.filter(w => filter === 'all' ? true : w.status === filter);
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
            +100 DOGS per referral (1 approved task) • Min Withdrawal: 300 DOGS • Jetton: EQCvxJ...DOGS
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
        <div className="grid grid-cols-1 sm:grid-cols-4 gap-4 items-end">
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
            <label className="block text-[11px] font-bold text-ink-soft mb-1">Campaign Min Withdraw (DOGS)</label>
            <input
              type="number"
              value={minWithdrawInput}
              onChange={e => setMinWithdrawInput(e.target.value)}
              className="w-full bg-surface border border-border rounded-xl px-3 py-2 text-sm text-ink font-bold"
            />
          </div>
          <div>
            <label className="block text-[11px] font-bold text-ink-soft mb-1">Wallet Min Withdraw (DOGS)</label>
            <input
              type="number"
              value={walletMinWithdrawInput}
              onChange={e => setWalletMinWithdrawInput(e.target.value)}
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

      {/* Withdrawals */}
      <div className="space-y-3">
        <div className="flex items-center gap-2">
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
              {tab}
            </button>
          ))}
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
                    {item.is_flagged && (
                      <span className="px-2 py-0.5 rounded-full bg-rose-500/20 text-rose-300 border border-rose-500/30 text-[10px] font-black flex items-center gap-1">
                        <AlertTriangle size={10} /> {item.flag_reason}
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-ink-soft font-mono break-all">Wallet: {item.wallet_address}</p>
                  <p className="text-[11px] text-ink-soft">
                    Valid Refs: <b className="text-ink">{item.valid_referrals || 0}</b> • Total Refs: <b className="text-ink">{item.total_referrals || 0}</b> • Requested: {new Date(item.requested_at).toLocaleString()}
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
              <button
                type="button"
                onClick={() => setAuditTarget(null)}
                className="text-white/50 hover:text-white px-2.5 py-1 rounded-lg bg-white/5 text-sm font-bold"
              >
                ✕
              </button>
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
