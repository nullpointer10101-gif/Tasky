import React, { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { createPortal } from 'react-dom';
import {
  Rocket,
  Send,
  Bot,
  Globe,
  Copy,
  Check,
  ShieldCheck,
  AlertCircle,
  RefreshCw,
  Zap,
  CreditCard,
  ChevronRight,
  X,
  ExternalLink,
  Wallet,
} from 'lucide-react';
import { useTonConnectUI } from '@tonconnect/ui-react';
import { useToast } from '../App';
import { BACKEND_URL } from '../api';

const ADMIN_WALLET = 'UQDAqNQO65I06uJT4oxnfQPAQoE3qnMYYSeXtat_fF-JioNR';

export default function PromoteProjectModal({
  isOpen,
  onClose,
  userGramBalance = 0,
  telegramId,
  user,
  onSuccess,
}) {
  const { addToast, showToast } = useToast();
  const notify = addToast || showToast;
  const [tonConnectUI] = useTonConnectUI();

  const resolvedTelegramId = telegramId || user?.telegram_id;
  const resolvedGramBalance = Number(userGramBalance || user?.gram_balance || 0);

  const [step, setStep] = useState('configure'); // 'configure' | 'payment'
  const [promotionType, setPromotionType] = useState('channel'); // 'channel' | 'bot' | 'link'
  const [title, setTitle] = useState('');
  const [targetUrl, setTargetUrl] = useState('');
  const [targetUsers, setTargetUsers] = useState(1000);

  const [loading, setLoading] = useState(false);
  const [campaign, setCampaign] = useState(null);

  const [copiedWallet, setCopiedWallet] = useState(false);
  const [copiedMemo, setCopiedMemo] = useState(false);

  if (!isOpen) return null;

  // Rate: 500 users = 0.5 GRAM => 0.001 GRAM per user
  const requiredGram = (targetUsers / 500) * 0.5;
  const canPayInternal = resolvedGramBalance >= requiredGram;

  const handleCreateInvoice = async () => {
    if (!title.trim()) {
      notify('Please enter your project title', 'error');
      return;
    }
    if (
      !targetUrl.trim() ||
      (!targetUrl.startsWith('http://') &&
        !targetUrl.startsWith('https://') &&
        !targetUrl.startsWith('t.me/'))
    ) {
      notify('Please enter a valid link (e.g. https://t.me/yourchannel)', 'error');
      return;
    }
    if (targetUsers < 1000) {
      notify('Minimum target is 1,000 users', 'error');
      return;
    }

    setLoading(true);
    try {
      const res = await fetch(`${BACKEND_URL}/api/partner/create`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          telegram_id: resolvedTelegramId,
          promotion_type: promotionType,
          title: title.trim(),
          target_url: targetUrl.trim().startsWith('t.me/')
            ? `https://${targetUrl.trim()}`
            : targetUrl.trim(),
          target_users: targetUsers,
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Failed to create campaign invoice');
      }

      setCampaign(data.campaign);
      setStep('payment');
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setLoading(false);
    }
  };

  const handlePayInternal = async () => {
    if (!campaign) return;
    setLoading(true);
    try {
      const res = await fetch(`${BACKEND_URL}/api/partner/pay-internal`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          telegram_id: resolvedTelegramId,
          campaign_id: campaign.id,
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'Payment failed');
      }

      notify(data.message || 'Campaign launched successfully!', 'success');
      if (onSuccess) onSuccess();
      onClose();
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setLoading(false);
    }
  };

  const handleAutoOpenWallet = async () => {
    if (!campaign) return;
    const price = parseFloat(campaign.price_gram);
    const nanoAmount = Math.round(price * 1e9);
    const memo = campaign.memo;

    try {
      await navigator.clipboard.writeText(memo);
      notify('Memo copied! Opening wallet...', 'info');
    } catch {}

    const tonkeeperUrl = `https://app.tonkeeper.com/transfer/${ADMIN_WALLET}?amount=${nanoAmount}&text=${encodeURIComponent(
      memo
    )}`;

    if (tonConnectUI && tonConnectUI.connected) {
      try {
        setLoading(true);
        await tonConnectUI.sendTransaction({
          validUntil: Math.floor(Date.now() / 1000) + 600,
          messages: [
            {
              address: ADMIN_WALLET,
              amount: nanoAmount.toString(),
            },
          ],
        });
        notify('Transaction sent via wallet! Click Verify once confirmed.', 'success');
      } catch (err) {
        console.warn('[TonConnect] fallback to deep link:', err?.message);
        if (window.Telegram?.WebApp?.openLink) {
          window.Telegram.WebApp.openLink(tonkeeperUrl);
        } else {
          window.open(tonkeeperUrl, '_blank');
        }
      } finally {
        setLoading(false);
      }
    } else {
      if (window.Telegram?.WebApp?.openLink) {
        window.Telegram.WebApp.openLink(tonkeeperUrl);
      } else {
        window.open(tonkeeperUrl, '_blank');
      }
    }
  };

  const handleVerifyOnchain = async () => {
    if (!campaign) return;
    setLoading(true);
    try {
      const res = await fetch(`${BACKEND_URL}/api/partner/verify-onchain`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          telegram_id: resolvedTelegramId,
          campaign_id: campaign.id,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Verification failed');
      }

      if (data.success && data.status === 'active') {
        notify(data.message, 'success');
        if (onSuccess) onSuccess();
        onClose();
      } else {
        notify(
          data.message || 'Payment not detected yet. Please check your wallet transfer.',
          'error'
        );
      }
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setLoading(false);
    }
  };

  const copyToClipboard = (text, type) => {
    navigator.clipboard.writeText(text);
    if (type === 'wallet') {
      setCopiedWallet(true);
      setTimeout(() => setCopiedWallet(false), 2000);
    } else {
      setCopiedMemo(true);
      setTimeout(() => setCopiedMemo(false), 2000);
    }
    notify(`Copied ${type} to clipboard!`, 'info');
  };

  return createPortal(
    <AnimatePresence>
      <div
        className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-black/60 backdrop-blur-sm"
        onClick={onClose}
      >
        <motion.div
          initial={{ opacity: 0, scale: 0.96, y: 16 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.96, y: 16 }}
          transition={{ duration: 0.2 }}
          onClick={(e) => e.stopPropagation()}
          className="w-full sm:max-w-md bg-surface border border-border rounded-t-3xl sm:rounded-3xl p-6 text-ink shadow-2xl relative overflow-hidden max-h-[90vh] flex flex-col"
        >
          <button
            type="button"
            onClick={onClose}
            className="absolute top-5 right-5 p-2 rounded-xl text-ink-faint hover:text-ink hover:bg-surface-soft transition-colors"
            aria-label="Close"
          >
            <X size={18} />
          </button>

          {/* Header */}
          <div className="flex items-center gap-3 mb-5 shrink-0 pr-8">
            <div className="w-11 h-11 rounded-2xl bg-brand-soft border border-brand/25 flex items-center justify-center text-brand shrink-0">
              <Rocket size={20} />
            </div>
            <div>
              <h2 className="font-display text-lg font-bold text-ink">Promote Your Project</h2>
              <p className="text-xs text-ink-faint">
                {step === 'configure'
                  ? 'Configure partner campaign & reach'
                  : 'Complete instant settlement'}
              </p>
            </div>
          </div>

          {/* Scrollable Body */}
          <div className="overflow-y-auto pr-1 space-y-4 flex-1">
            {step === 'configure' ? (
              <>
                <div>
                  <label className="text-[11px] font-mono font-semibold text-ink-soft uppercase tracking-wider block mb-2">
                    1. Promotion Type
                  </label>
                  <div className="grid grid-cols-3 gap-2">
                    {[
                      { id: 'channel', label: 'Channel', icon: Send },
                      { id: 'bot', label: 'Bot', icon: Bot },
                      { id: 'link', label: 'Website', icon: Globe },
                    ].map((type) => {
                      const Icon = type.icon;
                      const active = promotionType === type.id;
                      return (
                        <button
                          key={type.id}
                          type="button"
                          onClick={() => setPromotionType(type.id)}
                          className={`flex flex-col items-center justify-center p-3 rounded-2xl border transition-all ${
                            active
                              ? 'bg-brand-soft border-brand text-brand'
                              : 'bg-surface-soft border-border text-ink-soft hover:bg-surface-hover'
                          }`}
                        >
                          <Icon size={18} className="mb-1" />
                          <span className="text-xs font-semibold">{type.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <label className="text-[11px] font-mono font-semibold text-ink-soft uppercase tracking-wider block mb-1.5">
                    2. Project Name / Title
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. AlphaDrop Daily"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    className="w-full bg-surface-soft border border-border rounded-xl px-3.5 py-2.5 text-sm text-ink placeholder:text-ink-faint focus:outline-none focus:border-brand transition-colors"
                  />
                </div>

                <div>
                  <label className="text-[11px] font-mono font-semibold text-ink-soft uppercase tracking-wider block mb-1.5">
                    3. Target Link / URL
                  </label>
                  <input
                    type="text"
                    placeholder="https://t.me/yourchannel"
                    value={targetUrl}
                    onChange={(e) => setTargetUrl(e.target.value)}
                    className="w-full bg-surface-soft border border-border rounded-xl px-3.5 py-2.5 text-sm text-ink placeholder:text-ink-faint focus:outline-none focus:border-brand transition-colors"
                  />
                </div>

                <div>
                  <div className="flex justify-between items-center mb-1.5">
                    <label className="text-[11px] font-mono font-semibold text-ink-soft uppercase tracking-wider">
                      4. Target Members
                    </label>
                    <span className="text-[11px] font-mono font-semibold text-brand bg-brand-soft px-2 py-0.5 rounded-full border border-brand/20">
                      500 users = 0.5 GRAM
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-2 mb-3">
                    {[1000, 2000, 5000, 10000].map((num) => (
                      <button
                        key={num}
                        type="button"
                        onClick={() => setTargetUsers(num)}
                        className={`p-2.5 rounded-xl border text-left transition-all ${
                          targetUsers === num
                            ? 'bg-brand-soft border-brand text-ink'
                            : 'bg-surface-soft border-border text-ink-soft hover:bg-surface-hover'
                        }`}
                      >
                        <div className="text-sm font-semibold text-ink tabular-nums">
                          {num.toLocaleString()} Users
                        </div>
                        <div className="text-xs font-mono font-semibold text-brand tabular-nums">
                          {((num / 500) * 0.5).toFixed(1)} GRAM
                        </div>
                      </button>
                    ))}
                  </div>

                  <input
                    type="range"
                    min="1000"
                    max="20000"
                    step="500"
                    value={targetUsers}
                    onChange={(e) => setTargetUsers(parseInt(e.target.value, 10))}
                    className="w-full accent-indigo-500 cursor-pointer"
                  />
                  <div className="flex justify-between text-[11px] text-ink-faint mt-1 font-mono tabular-nums">
                    <span>1,000 (1.0 GRAM)</span>
                    <span>20,000 (20.0 GRAM)</span>
                  </div>
                </div>

                <div className="p-4 rounded-2xl bg-surface-soft border border-border flex items-center justify-between">
                  <div>
                    <span className="text-xs text-ink-faint block">Total Cost</span>
                    <span className="font-mono text-2xl font-bold text-ink tabular-nums">
                      {requiredGram.toFixed(1)} GRAM
                    </span>
                  </div>
                  <div className="text-right">
                    <span className="text-xs font-semibold text-brand block tabular-nums">
                      {targetUsers.toLocaleString()} Users
                    </span>
                    <span className="text-[11px] font-mono text-ink-faint">0.001 GRAM / user</span>
                  </div>
                </div>
              </>
            ) : (
              <>
                <div className="p-4 rounded-2xl bg-brand-soft border border-brand/25 flex justify-between items-center">
                  <div className="min-w-0 pr-2">
                    <h4 className="font-semibold text-ink text-sm truncate">{campaign?.title}</h4>
                    <p className="text-xs text-ink-soft font-mono tabular-nums">
                      {campaign?.target_users.toLocaleString()} Target Users
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    <span className="font-mono text-lg font-bold text-warning tabular-nums">
                      {campaign?.price_gram} GRAM
                    </span>
                  </div>
                </div>

                {/* Option 1 */}
                <div className="p-4 rounded-2xl bg-surface-soft border border-border space-y-2.5">
                  <div className="flex justify-between items-center gap-2">
                    <span className="text-xs font-semibold text-ink flex items-center gap-1.5">
                      <Zap size={14} className="text-warning" /> Option A: Vault Balance
                    </span>
                    <span className="text-xs font-mono text-ink-faint tabular-nums">
                      Bal: <strong className="text-ink">{resolvedGramBalance.toFixed(4)}</strong>
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={handlePayInternal}
                    disabled={!canPayInternal || loading}
                    className={`w-full py-3 rounded-xl font-semibold text-xs transition-all flex items-center justify-center gap-2 ${
                      canPayInternal
                        ? 'bg-warning text-black hover:opacity-95'
                        : 'bg-surface border border-border text-ink-faint cursor-not-allowed'
                    }`}
                  >
                    {loading ? (
                      <RefreshCw size={15} className="animate-spin" />
                    ) : canPayInternal ? (
                      <>Pay {campaign?.price_gram} GRAM Instantly</>
                    ) : (
                      <>Insufficient Vault Balance</>
                    )}
                  </button>
                </div>

                {/* Option 2 */}
                <div className="p-4 rounded-2xl bg-surface-soft border border-border space-y-3">
                  <span className="text-xs font-semibold text-ink flex items-center gap-1.5">
                    <CreditCard size={14} className="text-brand" /> Option B: On-Chain TON
                  </span>

                  <button
                    type="button"
                    onClick={handleAutoOpenWallet}
                    disabled={loading}
                    className="w-full py-3 rounded-xl bg-brand hover:opacity-95 text-brand-ink font-semibold text-xs flex items-center justify-center gap-2 transition-all"
                  >
                    <Wallet size={15} />
                    <span>Pay {campaign?.price_gram} TON via Wallet</span>
                    <ExternalLink size={13} />
                  </button>

                  <div className="pt-2 border-t border-border space-y-2">
                    <div>
                      <label className="text-[11px] text-ink-faint font-medium block mb-1">
                        Treasury Wallet Address
                      </label>
                      <div className="flex items-center justify-between p-2.5 rounded-xl bg-surface border border-border text-xs font-mono text-ink-soft">
                        <span className="truncate pr-2">{ADMIN_WALLET}</span>
                        <button
                          type="button"
                          onClick={() => copyToClipboard(ADMIN_WALLET, 'wallet')}
                          className="p-1.5 rounded-lg bg-brand-soft text-brand shrink-0"
                        >
                          {copiedWallet ? <Check size={13} /> : <Copy size={13} />}
                        </button>
                      </div>
                    </div>

                    <div>
                      <label className="text-[11px] text-warning font-semibold block mb-1">
                        Required Memo / Comment
                      </label>
                      <div className="flex items-center justify-between p-2.5 rounded-xl bg-warning/10 border border-warning/25 text-xs font-mono text-warning">
                        <span className="font-bold tracking-wider">{campaign?.memo}</span>
                        <button
                          type="button"
                          onClick={() => copyToClipboard(campaign?.memo, 'memo')}
                          className="p-1.5 rounded-lg bg-warning/15 text-warning shrink-0"
                        >
                          {copiedMemo ? <Check size={13} /> : <Copy size={13} />}
                        </button>
                      </div>
                    </div>
                  </div>

                  <div className="p-2.5 rounded-xl bg-warning/10 border border-warning/20 text-[11px] text-ink-soft flex items-start gap-2">
                    <AlertCircle size={14} className="text-warning shrink-0 mt-0.5" />
                    <span>
                      Send <strong className="text-ink">{campaign?.price_gram} TON/GRAM</strong> with
                      the exact Memo above.
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={handleVerifyOnchain}
                    disabled={loading}
                    className="w-full py-3 rounded-xl bg-surface border border-border-strong hover:bg-surface-hover text-ink font-semibold text-xs transition-all flex items-center justify-center gap-2"
                  >
                    {loading ? (
                      <RefreshCw size={15} className="animate-spin" />
                    ) : (
                      <>
                        <ShieldCheck size={15} className="text-success" /> Verify On-Chain Payment
                      </>
                    )}
                  </button>
                </div>
              </>
            )}
          </div>

          {/* Footer */}
          <div className="pt-4 mt-2 border-t border-border shrink-0">
            {step === 'configure' ? (
              <button
                type="button"
                onClick={handleCreateInvoice}
                disabled={loading}
                className="w-full py-3.5 rounded-2xl bg-brand hover:opacity-95 text-brand-ink font-semibold text-sm transition-all flex items-center justify-center gap-2"
              >
                {loading ? (
                  <RefreshCw size={16} className="animate-spin" />
                ) : (
                  <>
                    Continue to Payment <ChevronRight size={16} />
                  </>
                )}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setStep('configure')}
                className="w-full py-2.5 rounded-xl bg-surface-soft border border-border hover:bg-surface-hover text-ink-soft text-xs font-semibold transition-colors"
              >
                Back to Campaign Details
              </button>
            )}
          </div>
        </motion.div>
      </div>
    </AnimatePresence>,
    document.body
  );
}
