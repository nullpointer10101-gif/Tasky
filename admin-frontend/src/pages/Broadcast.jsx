import React, { useState, useEffect } from 'react';
import api from '../api';
import toast from 'react-hot-toast';
import { Send, AlertTriangle, Code, RefreshCw, Gift, Gem, Clock } from 'lucide-react';

const StatusWidget = ({ status, themeColor = 'purple', onCancel, type }) => {
  if (!status) return null;

  const total = status.total || 0;
  const currentIdx = status.currentIdx || 0;
  const success = status.success || 0;
  const failed = status.failed || 0;
  const isRunning = status.status === 'running';
  const isCancelled = status.status === 'cancelled';
  const progressPct = total > 0 ? Math.min(100, Math.round((currentIdx / total) * 100)) : (isRunning ? 0 : 100);

  const themeMap = {
    purple: {
      border: 'border-purple-500/30',
      text: 'text-purple-300',
      bar: 'bg-gradient-to-r from-purple-500 to-indigo-500',
      percent: 'text-purple-400'
    },
    emerald: {
      border: 'border-emerald-500/30',
      text: 'text-emerald-300',
      bar: 'bg-gradient-to-r from-emerald-500 to-teal-400',
      percent: 'text-emerald-400'
    },
    indigo: {
      border: 'border-indigo-500/30',
      text: 'text-indigo-300',
      bar: 'bg-gradient-to-r from-indigo-500 to-cyan-400',
      percent: 'text-indigo-400'
    },
    amber: {
      border: 'border-amber-500/30',
      text: 'text-amber-300',
      bar: 'bg-gradient-to-r from-amber-500 to-orange-500',
      percent: 'text-amber-400'
    }
  };

  const t = themeMap[themeColor] || themeMap.purple;

  return (
    <div className={`bg-black/40 border ${t.border} rounded-2xl p-3.5 space-y-2.5 shadow-inner transition-all`}>
      <div className="flex items-center justify-between text-[11px] font-bold">
        <span className={`${t.text} uppercase tracking-wider truncate max-w-[190px]`} title={status.lastError || ''}>
          {isRunning 
            ? '🚀 Broadcasting in progress...' 
            : isCancelled
              ? '⏹️ Broadcast Stopped'
              : failed > 0 && success === 0 
                ? `❌ ${status.lastError || 'Send Failed'}` 
                : '✅ Broadcast Completed'}
        </span>
        <div className="flex items-center gap-2">
          {isRunning && onCancel && (
            <button
              type="button"
              onClick={() => onCancel(type)}
              className="text-[10px] text-rose-400 hover:text-rose-300 font-bold underline cursor-pointer"
            >
              Stop
            </button>
          )}
          <span className={`font-mono ${t.percent}`}>{progressPct}%</span>
        </div>
      </div>

      <div className="w-full h-2 bg-black/60 rounded-full overflow-hidden border border-white/10">
        <div
          className={`h-full rounded-full transition-all duration-300 ${
            failed > 0 && success === 0 ? 'bg-rose-500' : t.bar
          }`}
          style={{ width: `${progressPct}%` }}
        />
      </div>

      <div className="grid grid-cols-3 gap-1.5 text-center font-bold pt-0.5">
        <div className="bg-white/5 p-2 rounded-xl border border-white/5">
          <p className="text-ink-soft text-[10px] uppercase tracking-wider">Target Users</p>
          <p className="text-white text-xs font-mono font-black mt-0.5">{total}</p>
        </div>
        <div className="bg-emerald-500/10 p-2 rounded-xl border border-emerald-500/20">
          <p className="text-emerald-400 text-[10px] uppercase tracking-wider">Sent (Success)</p>
          <p className="text-emerald-300 text-xs font-mono font-black mt-0.5">{success}</p>
        </div>
        <div className="bg-rose-500/10 p-2 rounded-xl border border-rose-500/20">
          <p className="text-rose-400 text-[10px] uppercase tracking-wider">Failed</p>
          <p className="text-rose-300 text-xs font-mono font-black mt-0.5">{failed}</p>
        </div>
      </div>

      {status.lastError && failed > 0 && success === 0 && (
        <div className="text-[10px] text-rose-300/90 font-mono bg-rose-500/10 border border-rose-500/20 p-2 rounded-lg truncate">
          Error: {status.lastError}
        </div>
      )}
    </div>
  );
};

export default function Broadcast() {
  // Custom Global Broadcast State
  const [message, setMessage] = useState('');
  const [customTarget, setCustomTarget] = useState('admin'); // 'admin' or 'all'
  const [customStatus, setCustomStatus] = useState(null);
  const [isBroadcastingCustom, setIsBroadcastingCustom] = useState(false);

  // Promo Code Broadcast State
  const [promoCode, setPromoCode] = useState('');
  const [target, setTarget] = useState('admin'); // 'admin' or 'all'
  const [promoStatus, setPromoStatus] = useState(null);
  const [isBroadcastingPromo, setIsBroadcastingPromo] = useState(false);

  // Campaign / GRAM Broadcaster State
  const [gramTarget, setGramTarget] = useState('admin'); // 'admin' | 'all' | 'non_claimants'
  const [gramStatus, setGramStatus] = useState(null);
  const [isBroadcastingGram, setIsBroadcastingGram] = useState(false);

  // DOGS Proof Warning Broadcast State
  const [dogsWarnScope, setDogsWarnScope] = useState('approved'); // 'admin' | 'approved' | 'all_withdrawers'
  const [dogsWarnStatus, setDogsWarnStatus] = useState(null);
  const [isBroadcastingDogsWarn, setIsBroadcastingDogsWarn] = useState(false);
  const [dogsWarnMessage, setDogsWarnMessage] = useState(
    `⚠️ <b>ACTION REQUIRED: Share Your DOGS Payout Proof!</b>\n\n` +
    `We noticed you received a <b>DOGS withdrawal</b> from <b>Tasky</b>, but have <b>not shared your payout proof</b> in our official community yet.\n\n` +
    `📌 <b>Strict Requirement:</b> Sharing payout proof keeps rewards transparent and is <b>required to unlock &amp; approve your next DOGS withdrawal</b>.\n\n` +
    `👇 <b>How to complete this in 10 seconds:</b>\n` +
    `1️⃣ Take a screenshot of your received <b>DOGS</b> in your TON wallet\n` +
    `2️⃣ Post it in 👉 <a href="https://t.me/TaskyOfficialCommunity">@TaskyOfficialCommunity</a>\n` +
    `3️⃣ Add hashtags: <b>#DogsProof</b> <b>#TaskyProof</b>\n\n` +
    `⛔ <i>Accounts that do not post payout proof risk having future DOGS claims paused or rejected.</i>\n\n` +
    `— <i>Tasky Admin Team</i>`
  );
  const [gramTemplateIndex, setGramTemplateIndex] = useState(0);
  const [autoGramSettings, setAutoGramSettings] = useState(null);
  const [autoIntervalHours, setAutoIntervalHours] = useState(1.5);
  const [autoAudience, setAutoAudience] = useState('all');
  const [isTogglingAutoGram, setIsTogglingAutoGram] = useState(false);

  const defaultGramTemplates = [
    {
      label: '1. 🔥 Min Withdraw: 500 → 250 DOGS',
      text:
        `🔥 <b>MIN WITHDRAW REDUCED!</b>\n\n` +
        `<blockquote>• <b>1st Withdraw:</b>  <code>100 DOGS</code>\n` +
        `• <b>2nd+ Withdraw:</b>  <s>500</s> ➔ <b><code>250 DOGS</code></b></blockquote>\n\n` +
        `⚡ Fast on-chain payouts straight to TON.\n\n` +
        `👇 Open Wallet on @TaskyAppbot:`
    },
    {
      label: '2. 🎮 NEW: Sky Dog Dash (100 DOGS/Day)',
      text:
        `🎮 <b>NEW GAME · 100 DOGS / DAY!</b>\n\n` +
        `<blockquote>• 🦴 <b>Catch the Bone:</b>  <code>30 DOGS/day</code>\n` +
        `• 🐶 <b>Whack-a-Dog:</b>  <code>30 DOGS/day</code>\n` +
        `• 🚀 <b>Sky Dog Dash (Hard):</b>  <code>40 DOGS/day</code></blockquote>\n\n` +
        `🏆 Total daily arcade pool: <b><code>100 DOGS</code></b>\n\n` +
        `👇 Play now on @TaskyAppbot:`
    },
    {
      label: '3. 🦴 Earn Daily (+10 Task · +100 Ref)',
      text:
        `🦴 <b>STACK DOGS EVERY DAY</b>\n\n` +
        `<blockquote>• ✅ <b>Every Task:</b>  <code>+10 DOGS</code>\n` +
        `• 👥 <b>Valid Referral:</b>  <code>+100 DOGS</code>\n` +
        `• 🎮 <b>3 Arcade Games:</b>  <code>100 DOGS/day</code></blockquote>\n\n` +
        `⚡ Withdraw from <code>100 DOGS</code> (1st) · <code>250 DOGS</code> (2nd+).\n\n` +
        `👇 Start earning on @TaskyAppbot:`
    },
    {
      label: '4. 🗓️ 7-Day Check-In (100 DOGS/wk)',
      text:
        `🗓️ <b>7-DAY DOGS CHECK-IN</b>\n\n` +
        `<blockquote>• <b>Day 1:</b>  <code>+5 DOGS</code>\n` +
        `• <b>Day 4:</b>  <code>+12 DOGS</code>\n` +
        `• <b>Day 7:</b>  <code>+30 DOGS</code></blockquote>\n\n` +
        `🔥 Total cycle: <b><code>100 DOGS / week</code></b>\n\n` +
        `👇 Claim today on @TaskyAppbot:`
    },
    {
      label: '5. 💎 50-Ad Quest = 0.02 GRAM',
      text:
        `💎 <b>DAILY GRAM QUEST</b>\n\n` +
        `<blockquote>• 📺 <b>Goal:</b>  <code>50 Ads</code>\n` +
        `• 💰 <b>Reward:</b>  <code>0.02 GRAM</code></blockquote>\n\n` +
        `⚡ Sent straight to your TON wallet.\n\n` +
        `👇 Complete today's quest on @TaskyAppbot:`
    },
    {
      label: '6. 🎁 Daily 50 DOGS Bounty Code',
      text:
        `🎁 <b>DAILY BOUNTY CODE</b>\n\n` +
        `<blockquote>• 🦴 <b>Reward:</b>  <code>+50 DOGS</code>\n` +
        `• 📢 <b>Channel:</b>  @Tasky_Official\n` +
        `• 💬 <b>Group:</b>  @TaskyOfficialCommunity</blockquote>\n\n` +
        `⚡ Open Home ➔ Redeem Code before it fills.\n\n` +
        `👇 Launch @TaskyAppbot:`
    },
    {
      label: '7. ⚡ Live TON Payouts (@TaskyPayouts)',
      text:
        `⚡ <b>LIVE ON-CHAIN PAYOUTS</b>\n\n` +
        `<blockquote>• 🦴 <b>DOGS:</b>  <code>100</code> (1st) · <code>250</code> (2nd+)\n` +
        `• 💎 <b>GRAM:</b>  <code>0.02</code> Daily Quest\n` +
        `• 🔗 <b>Proofs:</b>  @TaskyPayouts</blockquote>\n\n` +
        `✅ Every payout verified on Tonviewer.\n\n` +
        `👇 Open @TaskyAppbot now:`
    }
  ];
  const [gramTemplates, setGramTemplates] = useState(defaultGramTemplates);

  const fetchAllStatuses = async () => {
    try {
      const [promoRes, gramRes, customRes, autoGramRes, dogsWarnRes] = await Promise.allSettled([
        api.get('/broadcast/promo-status'),
        api.get('/broadcast/gram-reminder-status'),
        api.get('/broadcast/custom-status'),
        api.get('/broadcast/auto-gram-status'),
        api.get('/broadcast/warn-dogs-status')
      ]);

      if (promoRes.status === 'fulfilled') {
        setPromoStatus(promoRes.value.data);
        setIsBroadcastingPromo(promoRes.value.data?.status === 'running');
      }
      if (gramRes.status === 'fulfilled') {
        setGramStatus(gramRes.value.data);
        setIsBroadcastingGram(gramRes.value.data?.status === 'running');
      }
      if (customRes.status === 'fulfilled') {
        setCustomStatus(customRes.value.data);
        setIsBroadcastingCustom(customRes.value.data?.status === 'running');
      }
      if (dogsWarnRes.status === 'fulfilled') {
        setDogsWarnStatus(dogsWarnRes.value.data);
        setIsBroadcastingDogsWarn(dogsWarnRes.value.data?.status === 'running');
      }
      if (autoGramRes.status === 'fulfilled' && autoGramRes.value.data) {
        const s = autoGramRes.value.data;
        setAutoGramSettings(s);
        if (s.intervalHours) setAutoIntervalHours(Number(s.intervalHours));
        if (s.targetAudience) setAutoAudience(s.targetAudience);
        if (Array.isArray(s.templates) && s.templates.length > 0) {
          setGramTemplates(s.templates);
        }
      }
    } catch (_) {}
  };

  // Heartbeat background sync
  useEffect(() => {
    fetchAllStatuses();
    const anyRunning = isBroadcastingPromo || isBroadcastingGram || isBroadcastingCustom || isBroadcastingDogsWarn;
    const interval = setInterval(fetchAllStatuses, anyRunning ? 1500 : 30000);
    return () => clearInterval(interval);
  }, [isBroadcastingPromo, isBroadcastingGram, isBroadcastingCustom, isBroadcastingDogsWarn]);

  const handleSendDogsWarn = async () => {
    const label = dogsWarnScope === 'admin'
      ? 'ADMIN ONLY (preview)'
      : dogsWarnScope === 'all_withdrawers'
        ? 'ALL non-banned DOGS withdrawal users (paid + pending)'
        : 'ALL non-banned PAID DOGS withdrawal users';
    if (!window.confirm(`Send DOGS Payout Proof Warning to ${label}?`)) return;
    try {
      setIsBroadcastingDogsWarn(true);
      const res = await api.post('/broadcast/warn-dogs-history', {
        scope: dogsWarnScope,
        message: dogsWarnMessage,
      });
      toast.success(res.data?.message || 'DOGS proof warning broadcast started!');
      fetchAllStatuses();
    } catch (err) {
      toast.error(err.response?.data?.error || 'Failed to start DOGS proof warning broadcast');
      setIsBroadcastingDogsWarn(false);
    }
  };

  const handleCancel = async (type) => {
    if (!window.confirm(`Stop and cancel the ${type.toUpperCase()} broadcast?`)) return;
    try {
      await api.post(`/broadcast/cancel/${type}`);
      toast.success('Broadcast stop requested');
      fetchAllStatuses();
    } catch (err) {
      toast.error('Failed to cancel broadcast');
    }
  };

  const handleSendCustom = async () => {
    if (!message.trim()) {
      toast.error('Message cannot be empty');
      return;
    }
    const confirmMsg = customTarget === 'admin'
      ? 'Send custom broadcast to ADMIN ONLY (8823265955)?'
      : 'Broadcast custom message to ALL active users?';

    if (!window.confirm(confirmMsg)) return;

    try {
      setCustomStatus({
        target: customTarget,
        total: 0,
        success: 0,
        failed: 0,
        status: 'running',
        currentIdx: 0
      });
      setIsBroadcastingCustom(true);
      await api.post('/broadcast', { message, target: customTarget });
      toast.success('Custom broadcast started!');
      setMessage('');
    } catch (error) {
      toast.error(error.response?.data?.error || 'Failed to send broadcast');
      setIsBroadcastingCustom(false);
      setCustomStatus(null);
    }
  };

  const handleSendPromo = async () => {
    if (!promoCode.trim()) {
      toast.error('Promo Code cannot be empty');
      return;
    }
    const confirmMsg = target === 'admin' 
      ? 'Send promo code to ADMIN ONLY (8823265955)?' 
      : 'Broadcast promo code to ALL active users?';

    if (!window.confirm(confirmMsg)) return;

    try {
      setPromoStatus({
        code: promoCode.toUpperCase(),
        target,
        total: 0,
        success: 0,
        failed: 0,
        status: 'running',
        currentIdx: 0
      });
      setIsBroadcastingPromo(true);
      await api.post('/broadcast/promo', { code: promoCode, target });
      toast.success('Promo code broadcast started!');
      setPromoCode('');
    } catch (error) {
      toast.error(error.response?.data?.error || 'Failed to start broadcast');
      setIsBroadcastingPromo(false);
      setPromoStatus(null);
    }
  };

  const handleSendGram = async () => {
    const confirmMsg = gramTarget === 'admin'
      ? 'Send GRAM Currency broadcast test to ADMIN ONLY (8823265955)?'
      : 'Broadcast GRAM Currency announcement to ALL eligible users?';

    if (!window.confirm(confirmMsg)) return;

    try {
      setGramStatus({
        target: gramTarget,
        total: 0,
        success: 0,
        failed: 0,
        status: 'running',
        currentIdx: 0
      });
      setIsBroadcastingGram(true);
      await api.post('/broadcast/gram-reminder', { 
        target: gramTarget,
        templateIndex: gramTemplateIndex
      });
      toast.success('GRAM Currency broadcast started!');
    } catch (error) {
      toast.error(error.response?.data?.error || 'Failed to start GRAM broadcast');
      setIsBroadcastingGram(false);
      setGramStatus(null);
    }
  };

  const handleToggleAutoGram = async (forceState, customHours, customAudience) => {
    const nextEnabled = forceState !== undefined ? forceState : !autoGramSettings?.enabled;
    const hoursToUse = customHours !== undefined ? customHours : autoIntervalHours;
    const audienceToUse = customAudience !== undefined ? customAudience : autoAudience;
    const actionText = nextEnabled
      ? `Enable automated ${hoursToUse}-HOUR rotating broadcast across the new DOGS & GRAM templates (${audienceToUse === 'all' ? 'All Unbanned Users' : 'No 24h Gram Claim'})?`
      : 'Disable automated scheduled broadcast?';

    if (!window.confirm(actionText)) return;

    try {
      setIsTogglingAutoGram(true);
      const { data } = await api.post('/broadcast/toggle-auto-gram', {
        enabled: nextEnabled,
        templateIndex: gramTemplateIndex,
        intervalHours: Number(hoursToUse),
        targetAudience: audienceToUse
      });
      if (data.success) {
        setAutoGramSettings(data.settings);
        toast.success(nextEnabled ? `${hoursToUse}h Auto-Broadcast ENABLED! 🚀` : 'Auto-Broadcast DISABLED ⏹️');
      }
    } catch (err) {
      toast.error(err.response?.data?.error || 'Failed to toggle Auto-Broadcast');
    } finally {
      setIsTogglingAutoGram(false);
    }
  };

  const handleSaveScheduleConfig = async (newHours, newAudience) => {
    setAutoIntervalHours(newHours);
    setAutoAudience(newAudience);
    if (!autoGramSettings) return;
    try {
      setIsTogglingAutoGram(true);
      const { data } = await api.post('/broadcast/toggle-auto-gram', {
        enabled: autoGramSettings.enabled,
        templateIndex: gramTemplateIndex,
        intervalHours: Number(newHours),
        targetAudience: newAudience
      });
      if (data.success) {
        setAutoGramSettings(data.settings);
        toast.success(`Schedule updated: every ${newHours}h (${newAudience === 'all' ? 'All Users' : 'No 24h Claim'})`);
      }
    } catch (err) {
      toast.error(err.response?.data?.error || 'Failed to update schedule');
    } finally {
      setIsTogglingAutoGram(false);
    }
  };

  return (
    <div className="p-4 md:p-10 pb-20 max-w-7xl mx-auto">
      <div className="mb-8">
        <h1 className="text-3xl md:text-4xl font-black text-ink mb-2 tracking-tight">Global Broadcasts</h1>
        <p className="text-ink-soft text-sm md:text-base">Push notifications and announcements directly to every user's Telegram account.</p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        
        {/* CARD 1: GRAM & DOGS CAMPAIGN BROADCASTER */}
        <div className="flex flex-col gap-4">
          <div className="bg-emerald-500/10 border border-emerald-500/20 rounded-3xl p-4 flex gap-3 items-start shadow-sm shadow-emerald-500/5">
            <div className="w-9 h-9 rounded-full bg-emerald-500/20 flex items-center justify-center text-emerald-400 shrink-0 font-bold">
              <Gem size={18} />
            </div>
            <div>
              <h3 className="text-emerald-400 font-bold mb-0.5 text-sm leading-tight">🦴 & 💎 Campaign Broadcaster</h3>
              <p className="text-emerald-400/80 text-[11px]">
                All-new +10 DOGS/Task, 7-Day Check-In, +100 DOGS Referral, Daily Bounty & 50-Ad GRAM templates with 2h auto-rotation.
              </p>
            </div>
          </div>

          <div className="bg-surface-soft border border-emerald-500/30 rounded-3xl p-5 shadow-xl shadow-black/20 relative overflow-hidden flex-1 flex flex-col justify-between space-y-4">
            <div className="space-y-4">
              
              {/* Target Selector */}
              <div>
                <label className="text-[11px] font-bold text-ink-soft uppercase tracking-wider block mb-1.5">
                  1. Target Audience
                </label>
                <div className="grid grid-cols-3 gap-1.5">
                  <button
                    type="button"
                    onClick={() => setGramTarget('admin')}
                    className={`py-2 px-2 rounded-xl text-[10.5px] font-black border transition-all ${
                      gramTarget === 'admin'
                        ? 'bg-emerald-600 text-white border-emerald-400 shadow-md'
                        : 'bg-black/30 text-ink-soft border-white/10 hover:text-white'
                    }`}
                  >
                    🧪 Admin
                  </button>
                  <button
                    type="button"
                    onClick={() => setGramTarget('all')}
                    className={`py-2 px-2 rounded-xl text-[10.5px] font-black border transition-all ${
                      gramTarget === 'all'
                        ? 'bg-emerald-600 text-white border-emerald-400 shadow-md'
                        : 'bg-black/30 text-ink-soft border-white/10 hover:text-white'
                    }`}
                  >
                    📢 All Users
                  </button>
                  <button
                    type="button"
                    onClick={() => setGramTarget('non_claimants')}
                    className={`py-2 px-2 rounded-xl text-[10.5px] font-black border transition-all ${
                      gramTarget === 'non_claimants'
                        ? 'bg-emerald-600 text-white border-emerald-400 shadow-md'
                        : 'bg-black/30 text-ink-soft border-white/10 hover:text-white'
                    }`}
                  >
                    ⏳ Unclaimed
                  </button>
                </div>
              </div>

              {/* Variant Selector */}
              <div>
                <label className="text-[11px] font-bold text-ink-soft uppercase tracking-wider block mb-1.5">
                  2. Select Message Variant
                </label>
                <div className="space-y-1">
                  {gramTemplates.map((t, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => setGramTemplateIndex(idx)}
                      className={`w-full text-left py-1.5 px-2.5 rounded-xl text-[11px] font-bold border transition-all ${
                        gramTemplateIndex === idx
                          ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                          : 'bg-black/20 text-ink-soft border-white/5 hover:text-white'
                      }`}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Preview Box */}
              <div>
                <label className="text-[11px] font-bold text-ink-soft uppercase tracking-wider block mb-1.5">
                  3. Template Preview
                </label>
                <div className="bg-[#0a0f1c] border border-emerald-500/20 rounded-xl p-3 text-[11px] font-mono text-emerald-200/90 whitespace-pre-wrap max-h-36 overflow-y-auto">
                  {gramTemplates[gramTemplateIndex]?.text}
                </div>
              </div>

              {/* Live Status Widget */}
              <StatusWidget status={gramStatus} themeColor="emerald" onCancel={handleCancel} type="gram" />

              {/* Scheduled Auto-Broadcast Control Section (2-Hour Default Delay) */}
              <div className="bg-emerald-950/40 border border-emerald-500/30 rounded-2xl p-3.5 space-y-2.5">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <div className={`w-2.5 h-2.5 rounded-full ${autoGramSettings?.enabled ? 'bg-emerald-400 animate-pulse shadow-md shadow-emerald-400/50' : 'bg-slate-500'}`}></div>
                    <span className="text-[11px] font-black text-ink uppercase tracking-wider flex items-center gap-1">
                      <Clock size={12} className="text-emerald-400" />
                      Auto Broadcast ({autoIntervalHours}h Delay)
                    </span>
                  </div>
                  <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${
                    autoGramSettings?.enabled
                      ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
                      : 'bg-white/5 text-ink-soft border-white/10'
                  }`}>
                    {autoGramSettings?.enabled ? '🟢 ACTIVE' : '🔴 OFF'}
                  </span>
                </div>

                {/* Delay & Audience Selectors */}
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="text-[9.5px] font-bold text-emerald-200/70 uppercase block mb-1">Delay Interval</label>
                    <select
                      value={autoIntervalHours}
                      onChange={(e) => handleSaveScheduleConfig(Number(e.target.value), autoAudience)}
                      disabled={isTogglingAutoGram}
                      className="w-full bg-black/50 border border-emerald-500/30 rounded-lg px-2 py-1.5 text-[11px] font-bold text-white focus:outline-none"
                    >
                      <option value={1.5}>Every 1h 30m</option>
                      <option value={2}>Every 2 Hours</option>
                      <option value={3}>Every 3 Hours</option>
                      <option value={4}>Every 4 Hours</option>
                      <option value={6}>Every 6 Hours</option>
                      <option value={12}>Every 12 Hours</option>
                    </select>
                  </div>
                  <div>
                    <label className="text-[9.5px] font-bold text-emerald-200/70 uppercase block mb-1">Auto Audience</label>
                    <select
                      value={autoAudience}
                      onChange={(e) => handleSaveScheduleConfig(autoIntervalHours, e.target.value)}
                      disabled={isTogglingAutoGram}
                      className="w-full bg-black/50 border border-emerald-500/30 rounded-lg px-2 py-1.5 text-[11px] font-bold text-white focus:outline-none"
                    >
                      <option value="all">All Active Users</option>
                      <option value="non_claimants">No 24h Gram Claim</option>
                    </select>
                  </div>
                </div>

                <p className="text-[11px] text-emerald-200/70 leading-relaxed font-sans">
                  {autoGramSettings?.enabled 
                    ? `Auto-rotates Variant #${(autoGramSettings.templateIndex ?? gramTemplateIndex) + 1} every ${autoIntervalHours} hours to ${autoAudience === 'all' ? 'all unbanned users' : 'users without 24h claim'}.`
                    : `Automatically rotates all 8 new DOGS + GRAM templates every ${autoIntervalHours} hours.`
                  }
                </p>

                {autoGramSettings?.enabled && (
                  <div className="flex items-center justify-between text-[10px] font-mono font-bold bg-black/40 px-2.5 py-1.5 rounded-lg border border-emerald-500/20 text-emerald-300">
                    <span>Runs: {autoGramSettings.runCount || 0}</span>
                    <span>Next: {autoGramSettings.nextRunAt ? new Date(autoGramSettings.nextRunAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : 'Pending'}</span>
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => handleToggleAutoGram()}
                  disabled={isTogglingAutoGram}
                  className={`w-full py-2.5 px-3 rounded-xl text-xs font-black uppercase tracking-wider border flex items-center justify-center gap-2 transition-all cursor-pointer ${
                    autoGramSettings?.enabled
                      ? 'bg-rose-500/20 hover:bg-rose-500/30 text-rose-300 border-rose-500/40 shadow-md shadow-rose-500/10'
                      : 'bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-300 border-emerald-500/50 shadow-md shadow-emerald-500/10'
                  }`}
                >
                  {isTogglingAutoGram ? (
                    <RefreshCw size={13} className="animate-spin" />
                  ) : autoGramSettings?.enabled ? (
                    <>
                      <span>⏹️ Disable {autoIntervalHours}h Auto-Broadcast</span>
                    </>
                  ) : (
                    <>
                      <Clock size={13} className="text-emerald-400" />
                      <span>⏰ Enable {autoIntervalHours}h Auto-Broadcast</span>
                    </>
                  )}
                </button>
              </div>
            </div>

            {/* Action Button */}
            <button
              onClick={handleSendGram}
              disabled={isBroadcastingGram}
              className="w-full py-3 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:opacity-95 disabled:opacity-50 text-white font-black text-xs uppercase tracking-wider shadow-lg shadow-emerald-500/25 flex items-center justify-center gap-1.5 cursor-pointer"
            >
              {isBroadcastingGram ? <RefreshCw size={14} className="animate-spin" /> : <Gem size={14} />}
              <span>{gramTarget === 'admin' ? 'Test Template (Admin Only)' : gramTarget === 'non_claimants' ? 'Broadcast to Unclaimed Users' : 'Broadcast to ALL Users'}</span>
            </button>
          </div>
        </div>

        {/* CARD 3: PROMO CODE BROADCASTER */}
        <div className="flex flex-col gap-4">
          <div className="bg-indigo-500/10 border border-indigo-500/20 rounded-3xl p-4 flex gap-3 items-start shadow-sm shadow-indigo-500/5">
            <div className="w-9 h-9 rounded-full bg-indigo-500/20 flex items-center justify-center text-indigo-400 shrink-0 font-bold">
              <Code size={18} />
            </div>
            <div>
              <h3 className="text-indigo-400 font-bold mb-0.5 text-sm leading-tight">🎁 Promo Code Broadcaster</h3>
              <p className="text-indigo-400/80 text-[11px]">
                Broadcast promo reward codes directly to user Telegram accounts.
              </p>
            </div>
          </div>

          <div className="bg-surface-soft border border-indigo-500/30 rounded-3xl p-5 shadow-xl shadow-black/20 flex-1 flex flex-col justify-between space-y-4">
            <div className="space-y-4">
              <div>
                <label className="text-[11px] font-bold text-ink-soft uppercase tracking-wider block mb-1.5">
                  1. Promo Code
                </label>
                <input
                  type="text"
                  value={promoCode}
                  onChange={(e) => setPromoCode(e.target.value.toUpperCase())}
                  placeholder="e.g. TASKY100"
                  className="w-full bg-[#0a0f1c] border border-border/50 rounded-xl p-3 text-ink text-xs font-mono focus:outline-none focus:border-indigo-500"
                />
              </div>

              <div>
                <label className="text-[11px] font-bold text-ink-soft uppercase tracking-wider block mb-1.5">
                  2. Target Audience
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setTarget('admin')}
                    className={`py-2 px-2.5 rounded-xl text-[11px] font-black border transition-all ${
                      target === 'admin'
                        ? 'bg-indigo-600 text-white border-indigo-400 shadow-md'
                        : 'bg-black/30 text-ink-soft border-white/10 hover:text-white'
                    }`}
                  >
                    🧪 Admin Only
                  </button>
                  <button
                    type="button"
                    onClick={() => setTarget('all')}
                    className={`py-2 px-2.5 rounded-xl text-[11px] font-black border transition-all ${
                      target === 'all'
                        ? 'bg-indigo-600 text-white border-indigo-400 shadow-md'
                        : 'bg-black/30 text-ink-soft border-white/10 hover:text-white'
                    }`}
                  >
                    📢 All Users
                  </button>
                </div>
              </div>

              {/* Live Status Widget */}
              <StatusWidget status={promoStatus} themeColor="indigo" onCancel={handleCancel} type="promo" />
            </div>

            <button
              onClick={handleSendPromo}
              disabled={isBroadcastingPromo || !promoCode.trim()}
              className="w-full py-3 rounded-xl bg-gradient-to-r from-indigo-600 to-teal-600 hover:opacity-95 disabled:opacity-50 text-white font-black text-xs uppercase tracking-wider shadow-lg flex items-center justify-center gap-1.5 cursor-pointer"
            >
              {isBroadcastingPromo ? <RefreshCw size={14} className="animate-spin" /> : <Gift size={14} />}
              <span>{target === 'admin' ? 'Test Promo Broadcast (Admin)' : 'Broadcast Promo Code to ALL'}</span>
            </button>
          </div>
        </div>

        {/* CARD 4: RAW CUSTOM BROADCASTER */}
        <div className="flex flex-col gap-4">
          <div className="bg-amber-500/10 border border-amber-500/20 rounded-3xl p-4 flex gap-3 items-start shadow-sm shadow-amber-500/5">
            <div className="w-9 h-9 rounded-full bg-amber-500/20 flex items-center justify-center text-amber-500 shrink-0 font-bold">
              <AlertTriangle size={18} />
            </div>
            <div>
              <h3 className="text-amber-500 font-bold mb-0.5 text-sm leading-tight">Custom Global Broadcast</h3>
              <p className="text-amber-500/80 text-[11px]">
                Send custom raw HTML messages to active users in database.
              </p>
            </div>
          </div>

          <div className="bg-surface-soft border border-amber-500/30 rounded-3xl p-5 shadow-xl shadow-black/20 flex-1 flex flex-col justify-between space-y-4">
            <div className="space-y-4">
              <div>
                <label className="text-[11px] font-bold text-ink-soft uppercase tracking-wider block mb-1.5">
                  1. Target Audience
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setCustomTarget('admin')}
                    className={`py-2 px-2.5 rounded-xl text-[11px] font-black border transition-all ${
                      customTarget === 'admin'
                        ? 'bg-amber-600 text-white border-amber-400 shadow-md'
                        : 'bg-black/30 text-ink-soft border-white/10 hover:text-white'
                    }`}
                  >
                    🧪 Admin Only
                  </button>
                  <button
                    type="button"
                    onClick={() => setCustomTarget('all')}
                    className={`py-2 px-2.5 rounded-xl text-[11px] font-black border transition-all ${
                      customTarget === 'all'
                        ? 'bg-amber-600 text-white border-amber-400 shadow-md'
                        : 'bg-black/30 text-ink-soft border-white/10 hover:text-white'
                    }`}
                  >
                    📢 All Users
                  </button>
                </div>
              </div>

              <div>
                <label className="text-[11px] font-bold text-ink-soft uppercase tracking-wider block mb-1.5">
                  2. Custom Message (HTML)
                </label>
                <textarea
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  placeholder="Write custom message here..."
                  rows={5}
                  className="w-full bg-[#0a0f1c] border border-border/50 rounded-xl p-3 text-ink text-xs font-mono focus:outline-none focus:border-amber-500 resize-none"
                />
              </div>

              {/* Live Status Widget */}
              <StatusWidget status={customStatus} themeColor="amber" onCancel={handleCancel} type="custom" />
            </div>

            <button
              onClick={handleSendCustom}
              disabled={isBroadcastingCustom || !message.trim()}
              className="w-full py-3 rounded-xl bg-gradient-to-r from-amber-500 to-orange-600 hover:opacity-95 disabled:opacity-50 text-black font-black text-xs uppercase tracking-wider shadow-lg flex items-center justify-center gap-1.5 cursor-pointer"
            >
              {isBroadcastingCustom ? <RefreshCw size={14} className="animate-spin" /> : <Send size={14} />}
              <span>{customTarget === 'admin' ? 'Test Custom Broadcast (Admin)' : 'Broadcast Custom to ALL'}</span>
            </button>
          </div>
        </div>

        {/* CARD 5: WARN ALL DOGS WITHDRAWAL USERS */}
        <div className="flex flex-col gap-4 lg:col-span-3">
          <div className="bg-rose-500/10 border border-rose-500/25 rounded-3xl p-4 flex gap-3 items-start shadow-sm">
            <div className="w-9 h-9 rounded-full bg-rose-500/20 flex items-center justify-center text-rose-400 shrink-0 font-bold">
              <AlertTriangle size={18} />
            </div>
            <div>
              <h3 className="text-rose-300 font-bold mb-0.5 text-sm leading-tight">🦴 Warn All DOGS Withdrawal Users</h3>
              <p className="text-rose-200/75 text-[11px]">
                Mass-warn DOGS withdrawers in Telegram to share payout proof (#DogsProof) in @TaskyOfficialCommunity.
              </p>
            </div>
          </div>

          <div className="bg-surface-soft border border-rose-500/30 rounded-3xl p-5 shadow-xl shadow-black/20 space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
              {[
                { id: 'admin', label: '🧪 Test (Admin Only)' },
                { id: 'approved', label: '✅ Paid DOGS Users' },
                { id: 'all_withdrawers', label: '🦴 All DOGS Withdrawers' },
              ].map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setDogsWarnScope(opt.id)}
                  className={`py-2.5 px-3 rounded-xl text-xs font-black border transition-all ${
                    dogsWarnScope === opt.id
                      ? 'bg-rose-600 text-white border-rose-400 shadow-md'
                      : 'bg-black/30 text-ink-soft border-white/10 hover:text-white'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <textarea
              value={dogsWarnMessage}
              onChange={(e) => setDogsWarnMessage(e.target.value)}
              rows={6}
              className="w-full bg-[#0a0f1c] border border-border/50 rounded-xl p-3 text-ink text-xs font-mono focus:outline-none focus:border-rose-500 resize-y"
            />

            <StatusWidget status={dogsWarnStatus} themeColor="amber" onCancel={handleCancel} type="dogs-warn" />

            <button
              type="button"
              onClick={handleSendDogsWarn}
              disabled={isBroadcastingDogsWarn || !dogsWarnMessage.trim()}
              className="w-full py-3 rounded-xl bg-gradient-to-r from-rose-500 to-amber-500 hover:opacity-95 disabled:opacity-50 text-white font-black text-xs uppercase tracking-wider shadow-lg flex items-center justify-center gap-2 cursor-pointer"
            >
              {isBroadcastingDogsWarn ? <RefreshCw size={14} className="animate-spin" /> : <AlertTriangle size={14} />}
              <span>
                {dogsWarnScope === 'admin'
                  ? 'Send DOGS Warning Test to Admin'
                  : dogsWarnScope === 'all_withdrawers'
                    ? 'Warn All DOGS Withdrawers (Paid + Pending)'
                    : 'Warn All Paid DOGS Users'}
              </span>
            </button>
          </div>
        </div>

      </div>
    </div>
  );
}
