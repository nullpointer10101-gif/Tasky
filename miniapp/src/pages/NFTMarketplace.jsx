import React, { useState, useEffect, useCallback } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Zap,
  Rocket,
  Sparkles,
  Copy,
  Check,
  Clock,
  ArrowDownLeft,
  Trophy,
  RefreshCw,
  ExternalLink,
  Flame,
  Users,
  Gem,
  ChevronRight,
  Crown,
  Lock,
} from 'lucide-react';
import { getNftMarketplace, buyNft, getMyNftCards, claimNftYield, autoVerifyDeposit } from '../api';
import { useToast } from '../App';
import triggerConfetti from '../confetti';
import Card from '../components/Card';
import Button from '../components/Button';

const TABS = [
  { key: 'marketplace', label: 'Marketplace', icon: Sparkles },
  { key: 'inventory', label: 'My Miners', icon: Gem },
  { key: 'deposit', label: 'Deposit', icon: ArrowDownLeft },
];

export default function NFTMarketplace({ user, refreshUser, tgUser }) {
  const telegramId =
    user?.telegram_id || tgUser?.id || tgUser?.telegram_id || window.Telegram?.WebApp?.initDataUnsafe?.user?.id;
  const { showToast } = useToast();

  const [activeTab, setActiveTab] = useState('marketplace');
  const [cards, setCards] = useState([]);
  const [myCards, setMyCards] = useState([]);
  const [depositWallet, setDepositWallet] = useState('UQDAqNQO65I06uJT4oxnfQPAQoE3qnMYYSeXtat_fF-JioNR');
  const [loading, setLoading] = useState(true);
  const [buyingId, setBuyingId] = useState(null);
  const [claimingId, setClaimingId] = useState(null);
  const [copiedWallet, setCopiedWallet] = useState(false);
  const [copiedMemo, setCopiedMemo] = useState(false);
  const [txHashInput, setTxHashInput] = useState('');
  const [verifyingDeposit, setVerifyingDeposit] = useState(false);
  const [showCommModal, setShowCommModal] = useState(false);

  const S1_GLOBAL_TARGET_TS = new Date('2026-09-15T18:30:00.000Z').getTime();
  const [s1DeadlineTs, setS1DeadlineTs] = useState(S1_GLOBAL_TARGET_TS);
  const [s1TimeLeft, setS1TimeLeft] = useState({ days: 0, hours: 0, minutes: 0, seconds: 0, totalMs: 0 });

  useEffect(() => {
    const updateTimer = () => {
      const diff = Math.max(0, s1DeadlineTs - Date.now());
      const days = Math.floor(diff / (1000 * 60 * 60 * 24));
      const hours = Math.floor((diff / (1000 * 60 * 60)) % 24);
      const minutes = Math.floor((diff / (1000 * 60)) % 60);
      const seconds = Math.floor((diff / 1000) % 60);
      setS1TimeLeft({ days, hours, minutes, seconds, totalMs: diff });
    };
    updateTimer();
    const interval = setInterval(updateTimer, 1000);
    return () => clearInterval(interval);
  }, [s1DeadlineTs]);

  const memoText = `TASKY_${telegramId}`;
  const gramBalance = parseFloat(user?.gram_balance || user?.balance || 0);

  const fetchData = useCallback(async () => {
    setLoading(true);
    try {
      const [marketRes, myRes] = await Promise.all([
        getNftMarketplace(),
        telegramId ? getMyNftCards(telegramId) : Promise.resolve({ data: { cards: [] } }),
      ]);

      if (marketRes.data?.cards) {
        setCards([...marketRes.data.cards].sort((a, b) => parseFloat(b.price_gram) - parseFloat(a.price_gram)));
      }
      if (marketRes.data?.s1_deadline) {
        const parsed = new Date(marketRes.data.s1_deadline).getTime();
        if (!isNaN(parsed) && parsed > 0) setS1DeadlineTs(parsed);
      }
      if (marketRes.data?.deposit_wallet) setDepositWallet(marketRes.data.deposit_wallet);
      if (myRes.data?.cards) setMyCards(myRes.data.cards);
    } catch (err) {
      console.error('Error fetching NFT data:', err);
    } finally {
      setLoading(false);
    }
  }, [telegramId]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const handleBuy = async (nft) => {
    if (!telegramId) return showToast('Telegram user ID required', 'error');
    const price = parseFloat(nft.price_gram);
    if (gramBalance < price) {
      return showToast(`Insufficient GRAM! You need ${price} GRAM. Top up via Deposit tab.`, 'error');
    }
    setBuyingId(nft.id);
    try {
      const { data, error } = await buyNft(telegramId, nft.id);
      if (error) showToast(error, 'error');
      else if (data && data.success) {
        showToast(data.message || 'NFT Miner activated!', 'success');
        triggerConfetti({ particleCount: 100, spread: 70, origin: { y: 0.6 } });
        await refreshUser();
        await fetchData();
        setActiveTab('inventory');
      }
    } catch {
      showToast('Connection error during purchase', 'error');
    } finally {
      setBuyingId(null);
    }
  };

  const handlePayViaWallet = (amountGram, walletType = 'tonkeeper') => {
    const nanoAmount = Math.round(parseFloat(amountGram) * 1e9);
    const comment = encodeURIComponent(memoText);
    const url =
      walletType === 'tonkeeper'
        ? `https://app.tonkeeper.com/transfer/${depositWallet}?amount=${nanoAmount}&text=${comment}`
        : `ton://transfer/${depositWallet}?amount=${nanoAmount}&text=${comment}`;
    if (window.Telegram?.WebApp?.openLink) window.Telegram.WebApp.openLink(url);
    else window.open(url, '_blank');
    showToast('Opening TON wallet with pre-filled deposit...', 'success');
  };

  const handleClaim = async (instanceId) => {
    if (!telegramId) return;
    setClaimingId(instanceId);
    try {
      const { data, error } = await claimNftYield(telegramId, instanceId);
      if (error) showToast(error, 'error');
      else if (data && data.success) {
        showToast(data.message || 'Daily GRAM yield claimed!', 'success');
        triggerConfetti({ particleCount: 80, spread: 60, origin: { y: 0.6 } });
        await refreshUser();
        await fetchData();
      }
    } catch {
      showToast('Connection error during yield claim', 'error');
    } finally {
      setClaimingId(null);
    }
  };

  const handleAutoVerifyDeposit = async () => {
    if (!telegramId) return;
    setVerifyingDeposit(true);
    try {
      const { data, error } = await autoVerifyDeposit(telegramId, txHashInput);
      if (error) showToast(error, 'error');
      else if (data && data.success) {
        showToast('Deposit verified & credited to Vault!', 'success');
        triggerConfetti({ particleCount: 120, spread: 80, origin: { y: 0.6 } });
        setTxHashInput('');
        await refreshUser();
        await fetchData();
        setActiveTab('marketplace');
      }
    } catch {
      showToast('Connection error verifying deposit', 'error');
    } finally {
      setVerifyingDeposit(false);
    }
  };

  const copyToClipboard = (text, type) => {
    navigator.clipboard.writeText(text);
    if (type === 'wallet') {
      setCopiedWallet(true);
      setTimeout(() => setCopiedWallet(false), 2000);
      showToast('Wallet address copied!', 'success');
    } else {
      setCopiedMemo(true);
      setTimeout(() => setCopiedMemo(false), 2000);
      showToast('Deposit Memo copied!', 'success');
    }
  };

  const renderCountdown = (seconds) => {
    if (seconds <= 0) return 'Ready';
    const h = Math.floor(seconds / 3600);
    const m = Math.floor((seconds % 3600) / 60);
    const s = Math.floor(seconds % 60);
    return `${h}h ${m}m ${s}s`;
  };

  return (
    <div className="p-4 md:p-6 space-y-5 pb-24 md:pb-10">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.18em] text-brand-ink">
            Yield Assets
          </span>
          <h1 className="font-display text-2xl font-bold text-ink tracking-tight mt-0.5">
            NFT Digital Miners
          </h1>
          <p className="text-xs text-ink-soft mt-0.5">
            Deploy 10-day yield cards generating daily GRAM distributions.
          </p>
        </div>

        <div className="flex items-center gap-2.5 flex-wrap">
          <div className="bg-surface border border-border rounded-xl px-3.5 py-2 flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-success" />
            <span className="text-xs text-ink-soft">Vault:</span>
            <span className="font-mono text-xs font-bold text-ink tabular-nums">
              {gramBalance.toFixed(3)} GRAM
            </span>
          </div>
          <button
            type="button"
            onClick={() => setShowCommModal(true)}
            className="bg-warning-soft border border-warning/25 rounded-xl px-3 py-2 text-xs font-semibold text-warning flex items-center gap-1.5"
          >
            <Users size={13} /> 3-Tier Team Rewards <ChevronRight size={13} />
          </button>
        </div>
      </div>

      {/* Season 1 Banner */}
      {s1TimeLeft.totalMs > 0 ? (
        <div className="spotlight-card rounded-3xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-danger-soft text-danger flex items-center justify-center shrink-0">
              <Flame size={18} />
            </div>
            <div>
              <p className="text-xs font-bold text-ink">Season 1 Closing Soon</p>
              <p className="text-[11px] text-ink-soft">
                Active miners continue paying full daily yield for their 10-day lifecycle.
              </p>
            </div>
          </div>
          <div className="flex gap-1.5 font-mono text-xs font-bold text-ink tabular-nums shrink-0">
            {[
              { v: s1TimeLeft.days, l: 'D' },
              { v: s1TimeLeft.hours, l: 'H' },
              { v: s1TimeLeft.minutes, l: 'M' },
              { v: s1TimeLeft.seconds, l: 'S' },
            ].map((b) => (
              <span key={b.l} className="bg-surface-soft border border-border rounded-lg px-2 py-1">
                {String(b.v).padStart(2, '0')}
                {b.l}
              </span>
            ))}
          </div>
        </div>
      ) : (
        <Card padding="p-4" className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-surface-soft border border-border text-ink-soft flex items-center justify-center shrink-0">
            <Lock size={17} />
          </div>
          <div>
            <p className="text-xs font-bold text-ink">Season 1 Closed</p>
            <p className="text-[11px] text-ink-soft">New purchases closed. Existing miners continue earning.</p>
          </div>
        </Card>
      )}

      {/* Segmented Tabs */}
      <div className="inline-flex p-1 rounded-xl bg-surface-soft border border-border w-full sm:w-auto">
        {TABS.map((tab) => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.key;
          const count = tab.key === 'inventory' ? myCards.length : null;
          return (
            <button
              key={tab.key}
              type="button"
              onClick={() => setActiveTab(tab.key)}
              className={`flex-1 sm:flex-none px-4 py-2 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-all ${
                isActive
                  ? 'bg-surface text-ink shadow-sm border border-border'
                  : 'text-ink-soft hover:text-ink border border-transparent'
              }`}
            >
              <Icon size={13} />
              <span>{tab.label}</span>
              {count !== null && (
                <span className="font-mono text-[10px] px-1.5 py-0.5 rounded-full bg-surface-soft text-ink-soft">
                  {count}
                </span>
              )}
            </button>
          );
        })}
      </div>

      <AnimatePresence mode="wait">
        {loading ? (
          <div className="py-20 flex flex-col items-center justify-center gap-2 text-ink-soft">
            <RefreshCw size={24} className="animate-spin text-brand" />
            <p className="text-xs font-mono uppercase tracking-wider">Loading Assets...</p>
          </div>
        ) : activeTab === 'marketplace' ? (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {cards.map((nft) => {
              const isTitan = nft.id === 4 || parseFloat(nft.price_gram) >= 50;
              const isMega = (nft.id === 3 || parseFloat(nft.price_gram) >= 5) && !isTitan;
              const price = parseFloat(nft.price_gram);
              const directCommission = (price * 0.3).toFixed(2);
              const maxAllowed = isTitan || isMega ? 10 : 2;
              const ownedCount = myCards
                .filter((c) => Number(c.nft_id) === Number(nft.id))
                .reduce((sum, c) => sum + Math.max(1, Math.round((c.total_days || c.duration_days || 10) / 10)), 0);
              const isMaxOwned = ownedCount >= maxAllowed;
              const isS1Closed = s1TimeLeft.totalMs === 0;

              return (
                <Card key={nft.id} padding="p-5" className="relative flex flex-col justify-between gap-4">
                  {isS1Closed && (
                    <div className="absolute inset-0 z-20 flex flex-col items-center justify-center bg-bg/75 backdrop-blur-sm rounded-2xl gap-1.5">
                      <Lock size={22} className="text-ink-soft" />
                      <p className="text-xs font-bold text-ink uppercase tracking-wider">Season 1 Closed</p>
                    </div>
                  )}

                  <div>
                    <div className="flex items-center justify-between gap-2 mb-3">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="font-mono text-[10px] font-bold px-2 py-0.5 rounded-full bg-warning-soft text-warning">
                          {isTitan ? 'Titan Tier' : nft.rarity || (isMega ? 'Mythic' : 'Miner')}
                        </span>
                        <span className="font-mono text-[10px] font-medium px-2 py-0.5 rounded-full bg-surface-soft text-ink-soft border border-border">
                          {ownedCount > 0 ? `Owned ${ownedCount}/${maxAllowed}` : `Max ${maxAllowed}`}
                        </span>
                      </div>
                      <span className="font-mono text-base font-bold text-ink tabular-nums">
                        {nft.price_gram} <span className="text-xs text-ink-soft">GRAM</span>
                      </span>
                    </div>

                    <h3 className="font-display text-lg font-bold text-ink">{nft.name}</h3>
                    <p className="text-xs text-ink-soft mt-0.5 leading-relaxed">{nft.description}</p>
                  </div>

                  <div className="grid grid-cols-2 gap-2.5">
                    <div className="bg-surface-soft border border-border rounded-xl p-3">
                      <p className="text-[10px] font-mono uppercase text-ink-soft">Daily Yield</p>
                      <p className="font-mono text-sm font-bold text-success mt-0.5">+{nft.daily_yield_gram} GRAM</p>
                    </div>
                    <div className="bg-surface-soft border border-border rounded-xl p-3">
                      <p className="text-[10px] font-mono uppercase text-ink-soft">
                        Total ({nft.duration_days || 10}d)
                      </p>
                      <p className="font-mono text-sm font-bold text-ink mt-0.5">{nft.total_yield_gram} GRAM</p>
                    </div>
                  </div>

                  <div className="flex items-center justify-between text-xs bg-surface-soft border border-border rounded-xl px-3 py-2">
                    <span className="text-ink-soft">Direct Sponsor Bonus (30%)</span>
                    <span className="font-mono font-bold text-warning">+{directCommission} GRAM</span>
                  </div>

                  <div className="space-y-2">
                    <Button
                      variant="primary"
                      className="w-full"
                      onClick={() => !isS1Closed && handleBuy(nft)}
                      disabled={isMaxOwned || buyingId === nft.id || isS1Closed}
                    >
                      {buyingId === nft.id
                        ? 'Activating...'
                        : isS1Closed
                        ? 'Season 1 Closed'
                        : isMaxOwned
                        ? `Max Owned (${ownedCount}/${maxAllowed})`
                        : `Buy with Vault (${nft.price_gram} GRAM)`}
                    </Button>
                    {!isS1Closed && (
                      <Button
                        variant="secondary"
                        size="sm"
                        className="w-full"
                        onClick={() => handlePayViaWallet(nft.price_gram, 'tonkeeper')}
                      >
                        <ExternalLink size={12} /> Pay {nft.price_gram} GRAM via Tonkeeper
                      </Button>
                    )}
                  </div>
                </Card>
              );
            })}
          </div>
        ) : activeTab === 'inventory' ? (
          myCards.length === 0 ? (
            <Card padding="p-8" className="text-center space-y-3">
              <Gem size={28} className="text-ink-soft mx-auto" />
              <h3 className="text-base font-bold text-ink">No Active NFT Miners</h3>
              <p className="text-xs text-ink-soft max-w-xs mx-auto">
                Browse the Marketplace to deploy your first automated yield card.
              </p>
              <Button variant="primary" size="sm" onClick={() => setActiveTab('marketplace')}>
                Browse Marketplace
              </Button>
            </Card>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {myCards.map((card) => {
                const claimsDone = card.claims_done || 0;
                const durationDays = card.duration_days || 10;
                const pct = Math.min((claimsDone / durationDays) * 100, 100);
                const isMaxedOut = claimsDone >= durationDays;
                return (
                  <Card key={card.instance_id} padding="p-5" className="space-y-4">
                    <div className="flex items-center justify-between">
                      <div>
                        <h4 className="text-sm font-bold text-ink">{card.name}</h4>
                        <p className="font-mono text-xs text-success">+{card.daily_yield_gram} GRAM/day</p>
                      </div>
                      <span
                        className={`font-mono text-[10px] font-bold px-2.5 py-1 rounded-full ${
                          isMaxedOut
                            ? 'bg-surface-soft text-ink-soft'
                            : card.can_claim
                            ? 'bg-success-soft text-success'
                            : 'bg-brand-soft text-brand-ink'
                        }`}
                      >
                        {isMaxedOut ? 'Completed' : card.can_claim ? 'Ready' : 'Active'}
                      </span>
                    </div>

                    <div className="space-y-1.5">
                      <div className="flex justify-between text-xs">
                        <span className="text-ink-soft">Lifecycle</span>
                        <span className="font-mono font-bold text-ink">
                          {claimsDone}/{durationDays} Days
                        </span>
                      </div>
                      <div className="w-full h-2 bg-surface-soft rounded-full overflow-hidden border border-border">
                        <div className="h-full bg-brand rounded-full" style={{ width: `${pct}%` }} />
                      </div>
                    </div>

                    <div className="flex items-center justify-between pt-2 border-t border-border">
                      <div>
                        <p className="text-[10px] uppercase text-ink-soft">Earned</p>
                        <p className="font-mono text-xs font-bold text-success">
                          +{Number(card?.total_earned_gram || 0).toFixed(3)} GRAM
                        </p>
                      </div>
                      {isMaxedOut ? (
                        <span className="text-xs font-semibold text-ink-soft">Completed ✓</span>
                      ) : card.can_claim ? (
                        <Button
                          variant="emerald"
                          size="sm"
                          onClick={() => handleClaim(card.instance_id)}
                          disabled={claimingId === card.instance_id}
                        >
                          {claimingId === card.instance_id ? 'Claiming...' : `Claim +${card.daily_yield_gram}`}
                        </Button>
                      ) : (
                        <span className="font-mono text-xs text-warning bg-warning-soft px-2.5 py-1 rounded-lg">
                          <Clock size={11} className="inline mr-1" />
                          {renderCountdown(card.next_claim_seconds)}
                        </span>
                      )}
                    </div>
                  </Card>
                );
              })}
            </div>
          )
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <Card padding="p-5" className="space-y-3">
              <div className="flex items-center gap-2 text-xs font-bold text-brand-ink uppercase tracking-wider">
                <Zap size={14} /> 1-Tap Tonkeeper Top-Up
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                {[1.0, 5.0, 10.0, 50.0].map((amt) => (
                  <button
                    key={amt}
                    type="button"
                    onClick={() => handlePayViaWallet(amt, 'tonkeeper')}
                    className="p-3 rounded-xl bg-surface-soft hover:bg-surface-hover border border-border flex items-center justify-between text-xs font-bold text-ink transition-colors"
                  >
                    <span className="font-mono">{amt.toFixed(1)} GRAM</span>
                    <span className="text-brand-ink">Tonkeeper</span>
                  </button>
                ))}
              </div>
              <p className="text-xs text-ink-soft">
                Pre-fills the recipient address, exact amount, and your verification memo automatically.
              </p>
            </Card>

            <Card padding="p-5" className="space-y-3.5">
              <p className="text-xs font-bold text-ink uppercase tracking-wider">Manual Deposit Details</p>
              <div className="space-y-1">
                <p className="text-[10px] font-mono uppercase text-ink-soft">Deposit Address (TON)</p>
                <div className="flex items-center gap-2 bg-surface-soft border border-border rounded-xl p-2.5">
                  <p className="text-xs font-mono text-ink truncate flex-1">{depositWallet}</p>
                  <button onClick={() => copyToClipboard(depositWallet, 'wallet')} className="text-brand-ink p-1">
                    {copiedWallet ? <Check size={14} /> : <Copy size={14} />}
                  </button>
                </div>
              </div>
              <div className="space-y-1">
                <p className="text-[10px] font-mono uppercase text-warning">Required Memo</p>
                <div className="flex items-center gap-2 bg-warning-soft border border-warning/25 rounded-xl p-2.5">
                  <p className="text-xs font-mono font-bold text-warning truncate flex-1">{memoText}</p>
                  <button onClick={() => copyToClipboard(memoText, 'memo')} className="text-warning p-1">
                    {copiedMemo ? <Check size={14} /> : <Copy size={14} />}
                  </button>
                </div>
              </div>
              <Button variant="emerald" className="w-full" onClick={handleAutoVerifyDeposit} disabled={verifyingDeposit}>
                {verifyingDeposit ? 'Verifying on TON...' : 'Verify Deposit Automatically'}
              </Button>
            </Card>
          </div>
        )}
      </AnimatePresence>

      {/* Commission Modal */}
      {showCommModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm">
          <div className="bg-surface p-5 rounded-3xl border border-border-strong w-full max-w-sm shadow-float space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-bold text-ink uppercase tracking-wider flex items-center gap-1.5">
                <Trophy size={14} className="text-warning" /> 3-Level Team Rewards
              </h3>
              <button onClick={() => setShowCommModal(false)} className="text-ink-soft px-2 py-1 rounded-lg bg-surface-soft text-xs">
                ✕
              </button>
            </div>
            <div className="overflow-x-auto rounded-xl border border-border">
              <table className="w-full text-left border-collapse text-xs font-mono">
                <thead>
                  <tr className="border-b border-border bg-surface-soft text-[10px] text-ink-soft uppercase">
                    <th className="p-2.5">Miner</th>
                    <th className="p-2.5">L1 (30%)</th>
                    <th className="p-2.5">L2 (10%)</th>
                    <th className="p-2.5">L3 (4%)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  <tr>
                    <td className="p-2.5 font-sans font-semibold text-ink flex items-center gap-1">
                      <Crown size={12} className="text-warning" /> Titan
                    </td>
                    <td className="p-2.5 text-success font-bold">+15.00</td>
                    <td className="p-2.5">+5.00</td>
                    <td className="p-2.5">+2.00</td>
                  </tr>
                  <tr>
                    <td className="p-2.5 font-sans font-semibold text-ink">Mega</td>
                    <td className="p-2.5 text-success font-bold">+1.50</td>
                    <td className="p-2.5">+0.50</td>
                    <td className="p-2.5">+0.20</td>
                  </tr>
                </tbody>
              </table>
            </div>
            <Button variant="primary" className="w-full" onClick={() => setShowCommModal(false)}>
              Close
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
