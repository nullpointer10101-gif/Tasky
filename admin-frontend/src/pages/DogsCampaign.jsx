import React, { useState, useEffect, useCallback } from 'react';
import { RefreshCw, CheckCircle, XCircle, Send, Wallet, Users, Save, ExternalLink, AlertTriangle, Copy, Check } from 'lucide-react';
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

  const [rewardInput, setRewardInput] = useState(100);
  const [minWithdrawInput, setMinWithdrawInput] = useState(300);
  const [walletMinWithdrawInput, setWalletMinWithdrawInput] = useState(100);
  const [activeInput, setActiveInput] = useState(true);
  const [autoPayoutInput, setAutoPayoutInput] = useState(true);
  const [copiedWallet, setCopiedWallet] = useState(false);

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
        <button
          onClick={fetchOverview}
          className="px-3.5 py-2 rounded-xl bg-surface-soft border border-border text-ink-soft hover:text-ink flex items-center gap-2 text-xs font-bold"
        >
          <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
          Refresh
        </button>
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
    </div>
  );
}
