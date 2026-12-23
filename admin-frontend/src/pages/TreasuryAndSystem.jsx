import React, { useState, useEffect } from 'react';
import {
  Wallet, Activity, RefreshCw, ExternalLink, Check, Copy, AlertTriangle,
  Server, Database, Cpu, Radio, ShieldCheck, ArrowDownLeft, ArrowUpRight,
  Clock, CheckCircle, XCircle, Search, Filter, Layers, Zap, Gem, Coins,
  Bot, Tv, BarChart3, ChevronRight
} from 'lucide-react';
import api from '../api';
import toast from 'react-hot-toast';

export default function TreasuryAndSystem() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [copiedField, setCopiedField] = useState(null);
  const [filterType, setFilterType] = useState('all'); // 'all', 'payouts', 'deposits'
  const [searchTerm, setSearchTerm] = useState('');
  const [lastRefreshed, setLastRefreshed] = useState(new Date());

  const fetchStatus = async () => {
    setLoading(true);
    try {
      const res = await api.get('/treasury-status');
      if (res.data && res.data.success) {
        setData(res.data);
        setLastRefreshed(new Date());
      }
    } catch (err) {
      console.error('Error fetching treasury status:', err);
      toast.error('Failed to load treasury & system status');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchStatus();
    const interval = setInterval(fetchStatus, 20000);
    return () => clearInterval(interval);
  }, []);

  const copyToClipboard = (text, fieldName) => {
    if (!text) return;
    navigator.clipboard.writeText(text);
    setCopiedField(fieldName);
    toast.success(`Copied ${fieldName}!`);
    setTimeout(() => setCopiedField(null), 2000);
  };

  const treasury = data?.treasuryWallet || {};
  const system = data?.systemInfo || {};
  const totals = data?.totals || {};
  const spend = data?.spend || {};
  const dogsSpend = spend.dogs || {};
  const gramSpend = spend.gram || {};
  const db = data?.databaseStatus || {};
  const tonRpc = data?.tonRpcStatus || {};
  const transactions = data?.transactions || [];
  const dogsWalletBal = Number(
    treasury.balanceDogs ??
    treasury.jettons?.find((j) => String(j.symbol || '').toUpperCase() === 'DOGS')?.balance ??
    0
  );
  const gramWalletBal = Number(
    treasury.balanceGram ??
    treasury.jettons?.find((j) => String(j.symbol || '').toUpperCase() === 'GRAM')?.balance ??
    0
  );

  // Filter transactions
  const filteredTransactions = transactions.filter((tx) => {
    if (filterType === 'payouts' && !tx.category?.includes('payout')) return false;
    if (filterType === 'deposits' && tx.category !== 'deposit' && tx.category !== 'ton_topup') return false;

    if (!searchTerm) return true;
    const term = searchTerm.toLowerCase();
    const matchUser = (tx.username || '').toLowerCase().includes(term);
    const matchName = (tx.first_name || '').toLowerCase().includes(term);
    const matchId = String(tx.telegram_id || '').includes(term);
    const matchHash = (tx.tx_hash || '').toLowerCase().includes(term);
    const matchWallet = (tx.wallet_address || '').toLowerCase().includes(term);
    return matchUser || matchName || matchId || matchHash || matchWallet;
  });

  const heapPercentage = system.memory?.heapTotalMB && system.memory?.heapUsedMB
    ? Math.min(100, Math.round((parseFloat(system.memory.heapUsedMB) / parseFloat(system.memory.heapTotalMB)) * 100))
    : 0;

  if (loading && !data) {
    return (
      <div className="p-4 md:p-10 h-full flex items-center justify-center min-h-[60vh]">
        <div className="flex flex-col items-center gap-4 animate-pulse text-cyan-400">
          <div className="w-12 h-12 rounded-full border-4 border-cyan-500/20 border-t-cyan-500 animate-spin"></div>
          <p className="font-bold text-ink tracking-widest uppercase text-sm">Loading Treasury & System Health...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="p-4 md:p-8 space-y-8 max-w-7xl mx-auto pb-24">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-border/40 pb-6">
        <div>
          <div className="flex items-center gap-3">
            <div className="w-12 h-12 rounded-2xl bg-gradient-to-tr from-cyan-600 to-blue-500 text-white flex items-center justify-center shadow-lg shadow-cyan-500/20">
              <Wallet size={24} />
            </div>
            <div>
              <h1 className="text-2xl md:text-3xl font-black text-white tracking-tight flex items-center gap-2">
                Treasury & System Health
              </h1>
              <p className="text-xs md:text-sm text-slate-400">
                Live on-chain treasury balances, recent blockchain/app transactions, server metrics & service status
              </p>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <span className="text-xs text-slate-400 hidden md:inline">
            Updated: {lastRefreshed.toLocaleTimeString()}
          </span>
          <button
            onClick={fetchStatus}
            disabled={loading}
            className="flex items-center gap-2 px-4 py-2.5 bg-slate-800 hover:bg-slate-700 text-white rounded-xl text-xs font-bold border border-slate-700 transition-all shadow-md active:scale-95 disabled:opacity-50"
          >
            <RefreshCw size={14} className={loading ? 'animate-spin text-cyan-400' : 'text-cyan-400'} />
            {loading ? 'Refreshing...' : 'Refresh Status'}
          </button>
        </div>
      </div>

      {/* Top 4 Live Balance Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* Treasury TON Balance */}
        <div className="bg-slate-900/90 backdrop-blur-md border border-cyan-500/30 rounded-2xl p-5 relative overflow-hidden shadow-xl shadow-cyan-500/5">
          <div className="flex items-center justify-between mb-3">
            <span className="text-xs font-bold text-slate-400 uppercase tracking-wider">TON (Gas) Balance</span>
            <span className={`px-2 py-0.5 rounded-full text-[10px] font-black uppercase ${Number(treasury.balanceTon || 0) < 0.2 ? 'bg-amber-500/20 text-amber-400 border border-amber-500/30' : 'bg-cyan-500/20 text-cyan-400 border border-cyan-500/30'}`}>
              {Number(treasury.balanceTon || 0) < 0.2 ? '⚠️ Top-up Gas' : '🟢 Ready'}
            </span>
          </div>
          <div className="flex items-baseline gap-2">
            <span className="text-3xl font-black text-white tracking-tight">
              {treasury.balanceTon !== undefined ? Number(treasury.balanceTon).toFixed(4) : '0.0000'}
            </span>
            <span className="text-sm font-extrabold text-cyan-400">TON</span>
          </div>
          <p className="text-[11px] text-slate-400 mt-2 flex items-center gap-1.5">
            <Zap size={12} className="text-amber-400" />
            Batch of 4 DOGS tx needs ≥ 0.162 TON
          </p>
        </div>

        {/* Treasury DOGS Balance */}
        <div className="bg-slate-900/90 backdrop-blur-md border border-amber-500/30 rounded-2xl p-5 relative overflow-hidden shadow-xl shadow-amber-500/5">
          <div className="flex items-center justify-between mb-3">
            <span className="text-xs font-bold text-slate-400 uppercase tracking-wider">DOGS Balance</span>
            <span className={`px-2 py-0.5 rounded-full text-[10px] font-black uppercase ${dogsWalletBal < Number(totals.pending_dogs_amount || 0) ? 'bg-red-500/20 text-red-400 border border-red-500/30' : 'bg-amber-500/20 text-amber-400 border border-amber-500/30'}`}>
              {totals.pending_dogs_payouts || 0} Pending
            </span>
          </div>
          <div className="flex items-baseline gap-2">
            <span className="text-3xl font-black text-amber-400 tracking-tight">
              {dogsWalletBal.toLocaleString(undefined, { maximumFractionDigits: 2 })}
            </span>
            <span className="text-sm font-extrabold text-amber-300">DOGS</span>
          </div>
          <p className="text-[11px] text-slate-400 mt-2 flex items-center gap-1.5">
            <Coins size={12} className="text-amber-400" />
            Queue: {Number(totals.pending_dogs_amount || 0).toLocaleString(undefined, { maximumFractionDigits: 0 })} DOGS
            {dogsWalletBal < Number(totals.pending_dogs_amount || 0) && (
              <span className="text-red-400 font-bold">
                (Need +{(Number(totals.pending_dogs_amount || 0) - dogsWalletBal).toFixed(0)})
              </span>
            )}
          </p>
        </div>

        {/* Treasury GRAM Balance */}
        <div className="bg-slate-900/90 backdrop-blur-md border border-emerald-500/30 rounded-2xl p-5 relative overflow-hidden shadow-xl shadow-emerald-500/5">
          <div className="flex items-center justify-between mb-3">
            <span className="text-xs font-bold text-slate-400 uppercase tracking-wider">GRAM Balance</span>
            <span className="px-2 py-0.5 rounded-full text-[10px] font-black uppercase bg-emerald-500/20 text-emerald-400 border border-emerald-500/30">
              {totals.pending_gram_payouts || 0} Pending
            </span>
          </div>
          <div className="flex items-baseline gap-2">
            <span className="text-3xl font-black text-emerald-400 tracking-tight">
              {gramWalletBal.toFixed(4)}
            </span>
            <span className="text-sm font-extrabold text-emerald-300">GRAM</span>
          </div>
          <p className="text-[11px] text-slate-400 mt-2 flex items-center gap-1.5">
            <Gem size={12} className="text-emerald-400" />
            Queue: {Number(totals.pending_gram_amount || 0).toFixed(3)} GRAM · {totals.count_deposits || 0} deposits
          </p>
        </div>

        {/* Server Health Status */}
        <div className="bg-slate-900/90 backdrop-blur-md border border-indigo-500/30 rounded-2xl p-5 relative overflow-hidden shadow-xl shadow-indigo-500/5">
          <div className="flex items-center justify-between mb-3">
            <span className="text-xs font-bold text-slate-400 uppercase tracking-wider">Server Uptime</span>
            <span className="px-2 py-0.5 rounded-full text-[10px] font-black uppercase bg-emerald-500/20 text-emerald-400 border border-emerald-500/30">
              Render Online
            </span>
          </div>
          <div className="text-xl font-black text-white tracking-tight truncate">
            {system.uptimeFormatted || 'Running'}
          </div>
          <p className="text-[11px] text-slate-400 mt-2 flex items-center gap-1.5">
            <Cpu size={12} className="text-indigo-400" />
            RAM: {system.memory?.rssMB || '0'} MB (Heap: {system.memory?.heapUsedMB || '0'} MB)
          </p>
        </div>
      </div>

      {/* Daily Payout Spend — Today vs Yesterday */}
      <div className="space-y-3">
        <h2 className="text-lg font-black text-white flex items-center gap-2">
          <BarChart3 className="text-amber-400" size={20} /> Payout Spend (Today vs Yesterday · UTC)
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {/* DOGS Spend Card */}
          <div className="bg-slate-900/90 border border-amber-500/25 rounded-2xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-black uppercase tracking-wider text-amber-400 flex items-center gap-2">
                <Coins size={15} /> DOGS Payouts
              </span>
              <span className="text-[11px] text-slate-400 font-semibold">
                All-time: <strong className="text-white">{Number(totals.total_dogs_paid || 0).toLocaleString(undefined, { maximumFractionDigits: 0 })} DOGS</strong> ({totals.count_dogs_paid || 0})
              </span>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-3.5">
                <p className="text-[10px] font-bold uppercase text-emerald-400 tracking-wider">Today Spent</p>
                <p className="text-2xl font-black text-white mt-1 tabular-nums">
                  {Number(dogsSpend.today || 0).toLocaleString(undefined, { maximumFractionDigits: 0 })}
                </p>
                <p className="text-[11px] text-slate-400 mt-0.5">
                  {dogsSpend.today_count || 0} payouts · {dogsSpend.tx_today || 0} on-chain TX
                </p>
              </div>
              <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-3.5">
                <p className="text-[10px] font-bold uppercase text-slate-400 tracking-wider">Yesterday Spent</p>
                <p className="text-2xl font-black text-slate-200 mt-1 tabular-nums">
                  {Number(dogsSpend.yesterday || 0).toLocaleString(undefined, { maximumFractionDigits: 0 })}
                </p>
                <p className="text-[11px] text-slate-400 mt-0.5">
                  {dogsSpend.yesterday_count || 0} payouts · {dogsSpend.tx_yesterday || 0} on-chain TX
                </p>
              </div>
            </div>
          </div>

          {/* GRAM Spend Card */}
          <div className="bg-slate-900/90 border border-purple-500/25 rounded-2xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <span className="text-xs font-black uppercase tracking-wider text-purple-400 flex items-center gap-2">
                <Gem size={15} /> GRAM Payouts
              </span>
              <span className="text-[11px] text-slate-400 font-semibold">
                All-time: <strong className="text-white">{Number(totals.total_gram_paid || 0).toFixed(3)} GRAM</strong> ({totals.count_gram_paid || 0})
              </span>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-3.5">
                <p className="text-[10px] font-bold uppercase text-emerald-400 tracking-wider">Today Spent</p>
                <p className="text-2xl font-black text-white mt-1 tabular-nums">
                  {Number(gramSpend.today || 0).toFixed(3)}
                </p>
                <p className="text-[11px] text-slate-400 mt-0.5">
                  {gramSpend.today_count || 0} payouts · Deposited: +{Number(totals.total_gram_deposited || 0).toFixed(2)}
                </p>
              </div>
              <div className="bg-slate-950/70 border border-slate-800 rounded-xl p-3.5">
                <p className="text-[10px] font-bold uppercase text-slate-400 tracking-wider">Yesterday Spent</p>
                <p className="text-2xl font-black text-slate-200 mt-1 tabular-nums">
                  {Number(gramSpend.yesterday || 0).toFixed(3)}
                </p>
                <p className="text-[11px] text-slate-400 mt-0.5">
                  {gramSpend.yesterday_count || 0} payouts
                </p>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Treasury Wallet Address Card */}
      <div className="bg-gradient-to-r from-slate-900 via-indigo-950/40 to-slate-900 border border-indigo-500/30 rounded-2xl p-6 shadow-xl">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          <div className="space-y-2">
            <div className="flex items-center gap-2">
              <span className="px-2.5 py-1 rounded-lg bg-indigo-500/20 text-indigo-400 text-[11px] font-black uppercase tracking-wider border border-indigo-500/30 flex items-center gap-1.5">
                <ShieldCheck size={14} /> Treasury Wallet Address
              </span>
              {treasury.configured && (
                <span className="px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-400 text-[10px] font-bold border border-emerald-500/30">
                  TON V4 Contract
                </span>
              )}
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              <span className="font-mono text-sm sm:text-base md:text-lg font-black text-white select-all break-all">
                {treasury.addressFriendly || 'UQ... (Set in TREASURY_MNEMONIC)'}
              </span>
              {treasury.addressFriendly && (
                <button
                  onClick={() => copyToClipboard(treasury.addressFriendly, 'Treasury Address')}
                  className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white transition-colors"
                  title="Copy Friendly Address"
                >
                  {copiedField === 'Treasury Address' ? <Check size={16} className="text-emerald-400" /> : <Copy size={16} />}
                </button>
              )}
            </div>

            {treasury.addressRaw && (
              <p className="font-mono text-xs text-slate-400 select-all truncate max-w-2xl">
                Raw: {treasury.addressRaw}
              </p>
            )}
          </div>

          <div className="flex items-center gap-3 shrink-0 flex-wrap">
            {treasury.addressFriendly && (
              <>
                <a
                  href={treasury.explorerTonviewer || `https://tonviewer.com/${treasury.addressFriendly}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center gap-2 px-4 py-2 bg-indigo-600/30 hover:bg-indigo-600/50 text-indigo-300 hover:text-white rounded-xl text-xs font-bold border border-indigo-500/40 transition-all shadow-md"
                >
                  <ExternalLink size={14} /> View on Tonviewer
                </a>
                <a
                  href={treasury.explorerTonscan || `https://tonscan.org/address/${treasury.addressFriendly}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center gap-2 px-4 py-2 bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white rounded-xl text-xs font-bold border border-slate-700 transition-all shadow-md"
                >
                  <ExternalLink size={14} /> Tonscan
                </a>
              </>
            )}
          </div>
        </div>
      </div>

      {/* System Status & Health Metrics Grid */}
      <div className="space-y-4">
        <h2 className="text-lg font-black text-white flex items-center gap-2">
          <Server className="text-indigo-400" size={20} /> System Components Health
        </h2>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
          {/* Database */}
          <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-4 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-slate-400 flex items-center gap-1.5">
                <Database size={14} className="text-blue-400" /> PostgreSQL DB
              </span>
              <span className={`w-2.5 h-2.5 rounded-full ${db.connected ? 'bg-emerald-400 shadow-lg shadow-emerald-500/50' : 'bg-red-400'}`}></span>
            </div>
            <p className="text-lg font-black text-white">
              {db.connected ? 'Connected' : 'Disconnected'}
            </p>
            <p className="text-xs text-slate-400">
              Ping Latency: <span className="text-emerald-400 font-bold">{db.pingMs >= 0 ? `${db.pingMs} ms` : 'Error'}</span>
            </p>
          </div>

          {/* TON RPC Node */}
          <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-4 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-slate-400 flex items-center gap-1.5">
                <Radio size={14} className="text-cyan-400" /> TON RPC Network
              </span>
              <span className={`w-2.5 h-2.5 rounded-full ${tonRpc.connected ? 'bg-emerald-400 shadow-lg shadow-emerald-500/50' : 'bg-amber-400'}`}></span>
            </div>
            <p className="text-lg font-black text-white">
              {tonRpc.connected ? 'Mainnet Operational' : 'Checking RPC'}
            </p>
            <p className="text-xs text-slate-400 truncate">
              Latency: <span className="text-cyan-400 font-bold">{tonRpc.latencyMs || 0} ms</span> (Seqno: {tonRpc.latestSeqno || 'Live'})
            </p>
          </div>

          {/* Telegram Bot */}
          <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-4 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-slate-400 flex items-center gap-1.5">
                <Bot size={14} className="text-indigo-400" /> Telegram Bot
              </span>
              <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 shadow-lg shadow-emerald-500/50"></span>
            </div>
            <p className="text-lg font-black text-white">
              @TaskyAppbot
            </p>
            <p className="text-xs text-slate-400">
              Proof Channel: <span className="text-indigo-400 font-bold">Connected</span>
            </p>
          </div>

          {/* Ad Providers */}
          <div className="bg-slate-900/80 border border-slate-800 rounded-2xl p-4 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-slate-400 flex items-center gap-1.5">
                <Tv size={14} className="text-pink-400" /> Ad Providers
              </span>
              <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 shadow-lg shadow-emerald-500/50"></span>
            </div>
            <p className="text-lg font-black text-white">
              GigaPub + Adexium
            </p>
            <p className="text-xs text-slate-400">
              Failover: <span className="text-emerald-400 font-bold">100% Active</span>
            </p>
          </div>
        </div>
      </div>

      {/* Previous Transactions Section */}
      <div className="bg-slate-900/90 backdrop-blur-md border border-slate-800 rounded-2xl p-6 shadow-xl space-y-6">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <h2 className="text-lg font-black text-white flex items-center gap-2">
              <Activity className="text-cyan-400" size={20} /> Previous Transactions & Activity
            </h2>
            <p className="text-xs text-slate-400">
              Real-time feed of recent on-chain deposits, outgoing payouts, and task transactions
            </p>
          </div>

          {/* Filter Tabs & Search */}
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
            {/* Filter buttons */}
            <div className="flex items-center bg-slate-950 p-1 rounded-xl border border-slate-800">
              <button
                onClick={() => setFilterType('all')}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${filterType === 'all' ? 'bg-cyan-500 text-white shadow-md' : 'text-slate-400 hover:text-white'}`}
              >
                All ({transactions.length})
              </button>
              <button
                onClick={() => setFilterType('payouts')}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${filterType === 'payouts' ? 'bg-purple-500 text-white shadow-md' : 'text-slate-400 hover:text-white'}`}
              >
                Payouts
              </button>
              <button
                onClick={() => setFilterType('deposits')}
                className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${filterType === 'deposits' ? 'bg-emerald-500 text-white shadow-md' : 'text-slate-400 hover:text-white'}`}
              >
                Deposits
              </button>
            </div>

            {/* Search input */}
            <div className="relative">
              <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Search user, ID, or tx hash..."
                className="pl-8 pr-4 py-1.5 bg-slate-950 border border-slate-800 rounded-xl text-xs text-white placeholder-slate-500 focus:outline-none focus:border-cyan-500 w-full sm:w-64"
              />
            </div>
          </div>
        </div>

        {/* Transactions Table */}
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-800 text-[11px] font-bold text-slate-400 uppercase tracking-wider">
                <th className="pb-3 px-3">Type</th>
                <th className="pb-3 px-3">User</th>
                <th className="pb-3 px-3">Amount</th>
                <th className="pb-3 px-3">Status</th>
                <th className="pb-3 px-3">Transaction / Wallet</th>
                <th className="pb-3 px-3 text-right">Date & Time</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/60 text-xs">
              {filteredTransactions.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-slate-400">
                    No transactions found matching your filter.
                  </td>
                </tr>
              ) : (
                filteredTransactions.slice(0, 50).map((tx, idx) => {
                  const isDeposit = tx.category === 'deposit';
                  const isGramPayout = tx.category === 'gram_payout';
                  const isDone = tx.status === 'approved' || tx.status === 'done' || tx.status === 'completed';
                  const isPending = tx.status === 'pending';

                  return (
                    <tr key={tx.id ? `${tx.category}-${tx.id}` : idx} className="hover:bg-slate-800/30 transition-colors">
                      {/* Type Badge */}
                      <td className="py-3 px-3">
                        {tx.category === 'deposit' ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[10px] font-black uppercase bg-emerald-500/15 text-emerald-400 border border-emerald-500/20">
                            <ArrowDownLeft size={12} /> Deposit
                          </span>
                        ) : tx.category === 'ton_payout' ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[10px] font-black uppercase bg-orange-500/15 text-orange-300 border border-orange-500/20">
                            <ArrowUpRight size={12} /> TON Out
                          </span>
                        ) : tx.category === 'ton_topup' ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[10px] font-black uppercase bg-cyan-500/15 text-cyan-300 border border-cyan-500/20">
                            <ArrowDownLeft size={12} /> TON In
                          </span>
                        ) : tx.category === 'gram_payout' ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[10px] font-black uppercase bg-purple-500/15 text-purple-300 border border-purple-500/20">
                            <ArrowUpRight size={12} /> GRAM Payout
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[10px] font-black uppercase bg-blue-500/15 text-blue-300 border border-blue-500/20">
                            <Coins size={12} /> TASKY Payout
                          </span>
                        )}
                      </td>

                      {/* User Info */}
                      <td className="py-3 px-3">
                        <div>
                          <p className="font-bold text-white truncate max-w-[150px]">
                            {tx.first_name || (tx.blockchain ? (tx.direction === 'outgoing' ? '🔴 TON Payout' : '🟢 TON Top-Up') : 'User')}
                          </p>
                          <p className="text-[11px] text-slate-400">
                            {tx.blockchain
                              ? (tx.wallet_address ? `→ ${tx.wallet_address.slice(0, 8)}...` : 'On-chain')
                              : tx.username ? `@${tx.username}` : `ID: ${tx.telegram_id}`
                            }
                          </p>
                        </div>
                      </td>

                      {/* Amount */}
                      <td className="py-3 px-3">
                        <span className={`font-black text-sm ${
                          tx.category === 'deposit' || tx.category === 'ton_topup'
                            ? 'text-emerald-400'
                            : tx.category === 'ton_payout'
                            ? 'text-orange-300'
                            : 'text-purple-300'
                        }`}>
                          {tx.category === 'deposit' || tx.category === 'ton_topup' ? '+' : '-'}{typeof tx.amount === 'string' && tx.amount.includes(' ') ? tx.amount : `${Number(tx.amount || 0).toFixed(3)} ${tx.currency || 'GRAM'}`}
                        </span>
                        {tx.is_auto_payout && tx.category !== 'ton_payout' && tx.category !== 'ton_topup' && (
                          <span className="ml-1.5 px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 text-[9px] font-bold border border-amber-500/30">
                            ⚡ Auto
                          </span>
                        )}
                        {(tx.category === 'ton_payout' || tx.category === 'ton_topup') && (
                          <span className="ml-1.5 px-1.5 py-0.5 rounded bg-cyan-500/20 text-cyan-300 text-[9px] font-bold border border-cyan-500/30">
                            ⛓ Chain
                          </span>
                        )}
                      </td>

                      {/* Status */}
                      <td className="py-3 px-3">
                        <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                          isDone
                            ? 'bg-emerald-500/20 text-emerald-400 border border-emerald-500/30'
                            : isPending
                            ? 'bg-amber-500/20 text-amber-400 border border-amber-500/30'
                            : 'bg-red-500/20 text-red-400 border border-red-500/30'
                        }`}>
                          {isDone ? <CheckCircle size={10} /> : isPending ? <Clock size={10} /> : <XCircle size={10} />}
                          {tx.status || 'Processed'}
                        </span>
                      </td>

                      {/* Tx Hash / Explorer */}
                      <td className="py-3 px-3 font-mono text-[11px] text-slate-300">
                        {tx.tx_hash ? (
                          <div className="flex items-center gap-1.5">
                            <span className="truncate max-w-[120px]">{tx.tx_hash}</span>
                            <button
                              onClick={() => copyToClipboard(tx.tx_hash, 'TX Hash')}
                              className="text-slate-400 hover:text-white"
                              title="Copy Hash"
                            >
                              <Copy size={12} />
                            </button>
                            <a
                              href={`https://tonviewer.com/transaction/${tx.tx_hash}`}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-cyan-400 hover:text-cyan-300"
                              title="View on Tonviewer"
                            >
                              <ExternalLink size={12} />
                            </a>
                          </div>
                        ) : tx.wallet_address ? (
                          <span className="truncate max-w-[130px] block" title={tx.wallet_address}>
                            {tx.wallet_address.slice(0, 6)}...{tx.wallet_address.slice(-4)}
                          </span>
                        ) : (
                          <span className="text-slate-500">Internal Claim</span>
                        )}
                      </td>

                      {/* Date */}
                      <td className="py-3 px-3 text-right text-slate-400 text-[11px] whitespace-nowrap">
                        {tx.created_at ? new Date(tx.created_at).toLocaleString() : 'Recent'}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
