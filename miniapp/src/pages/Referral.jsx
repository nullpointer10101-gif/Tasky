import React, { useState, useEffect } from 'react';
import { motion } from 'framer-motion';
import {
  Copy,
  Share,
  Trophy,
  Users,
  CheckCircle2,
  Clock,
  Gift,
  Lock,
  Sparkles,
  Flame,
  ArrowUpRight,
  Zap,
} from 'lucide-react';
import Card from '../components/Card';
import Button from '../components/Button';
import { getReferral, getReferralLeaderboard, claimReferralCommission, getDogsStatus } from '../api';
import { useToast } from '../App';

export default function Referral({ user, onOpenDogsCampaign }) {
  const [activeTab, setActiveTab] = useState('stats');
  const [refData, setRefData] = useState(null);
  const [dogsData, setDogsData] = useState(null);
  const [claimingComm, setClaimingComm] = useState(false);
  const { showToast } = useToast();

  const handleClaimCommission = async () => {
    const telegramId = user?.telegram_id || window.Telegram?.WebApp?.initDataUnsafe?.user?.id;
    if (!telegramId) {
      showToast('Telegram user ID required', 'error');
      return;
    }
    const unclaimed = parseFloat(refData?.unclaimed_commission || 0);
    if (unclaimed < 1.0) {
      showToast(`Minimum commission claim is 1.0 GRAM. You currently have ${unclaimed.toFixed(3)} GRAM.`, 'error');
      return;
    }

    setClaimingComm(true);
    try {
      const { data, error } = await claimReferralCommission(telegramId);
      if (error) {
        showToast(error, 'error');
      } else if (data && data.success) {
        const claimed = data.claimed_amount || unclaimed;
        showToast(data.message || `+${claimed.toFixed(3)} GRAM credited directly to your Vault!`, 'success');
        const refRes = await getReferral(telegramId);
        if (refRes.data) setRefData(refRes.data);
      }
    } catch {
      showToast('Error submitting commission claim', 'error');
    } finally {
      setClaimingComm(false);
    }
  };

  useEffect(() => {
    let isMounted = true;
    const fetchData = async () => {
      try {
        const [refRes, , dogsRes] = await Promise.all([
          getReferral(user?.telegram_id || '123456'),
          getReferralLeaderboard(),
          getDogsStatus(user?.telegram_id || '123456'),
        ]);
        if (!isMounted) return;
        if (refRes.data) setRefData(refRes.data);
        if (dogsRes?.data) setDogsData(dogsRes.data);
      } catch (err) {
        if (!isMounted) return;
        console.error('Referral fetchData error:', err);
        showToast(err.message || 'Error loading referral data', 'error');
      }
    };
    fetchData();
    return () => {
      isMounted = false;
    };
  }, [user?.telegram_id]);

  const referralLink =
    refData?.referral_link ||
    (user?.referral_code
      ? `https://t.me/TaskyAppbot?start=${user.referral_code}`
      : user?.telegram_id
      ? `https://t.me/TaskyAppbot?start=${user.telegram_id}`
      : '');

  const handleCopy = () => {
    if (referralLink) {
      navigator.clipboard.writeText(referralLink);
      showToast('Referral link copied!');
    }
  };

  const handleShare = () => {
    if (referralLink && window.Telegram?.WebApp) {
      window.Telegram.WebApp.openTelegramLink(
        `https://t.me/share/url?url=${encodeURIComponent(referralLink)}&text=${encodeURIComponent(
          'Join Tasky & earn +100 DOGS + daily TON payouts!'
        )}`
      );
    } else {
      handleCopy();
    }
  };

  const dogsBalance = parseFloat(dogsData?.dogs_balance ?? user?.dogs_balance ?? 0);
  const minW = Number(dogsData?.min_withdrawal ?? 300);
  const perRef = Number(dogsData?.reward_per_referral ?? 100);
  const pct = Math.min(100, Math.round((dogsBalance / minW) * 100));

  return (
    <div className="p-4 md:p-6 space-y-5 pb-24 md:pb-10">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.18em] text-brand-ink">
            Partner Program
          </span>
          <h1 className="font-display text-2xl font-bold text-ink tracking-tight mt-0.5">
            Referrals &amp; Commissions
          </h1>
          <p className="text-xs text-ink-soft mt-0.5">
            Invite friends to unlock +100 DOGS per 3-task referral and 3-tier NFT commissions.
          </p>
        </div>

        <div className="inline-flex p-1 rounded-xl bg-surface-soft border border-border w-full sm:w-auto">
          {[
            { id: 'stats', label: 'Squad Overview' },
            { id: 'leaderboard', label: 'Season 2 Ranks' },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                setActiveTab(tab.id);
                if (tab.id === 'leaderboard' && showToast) {
                  showToast('Leaderboard is currently locked. Season 2 coming soon.', 'info');
                }
              }}
              className={`flex-1 sm:flex-none px-4 py-2 rounded-lg text-xs font-semibold transition-all flex items-center justify-center gap-1.5 ${
                activeTab === tab.id
                  ? 'bg-surface text-ink shadow-sm border border-border'
                  : 'text-ink-soft hover:text-ink border border-transparent'
              }`}
            >
              {tab.id === 'leaderboard' && <Lock size={12} />}
              <span>{tab.label}</span>
            </button>
          ))}
        </div>
      </div>

      {/* Top Grid: Invite Link + DOGS Campaign */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="hero-mesh-card rounded-3xl p-5 flex flex-col justify-between gap-4">
          <div>
            <p className="font-mono text-[10px] font-semibold uppercase tracking-wider text-brand-ink">
              Personal Referral Link
            </p>
            <h2 className="font-display text-lg font-bold text-ink mt-0.5">Share &amp; Track Invites</h2>
            <p className="text-xs text-ink-soft mt-1">
              Every verified friend adds rewards directly to your portfolio.
            </p>
          </div>

          <div className="space-y-2.5">
            <div className="flex bg-surface-soft border border-border rounded-xl p-1.5 gap-2">
              <input
                type="text"
                readOnly
                value={referralLink}
                className="bg-transparent flex-1 px-2.5 font-mono text-xs text-ink focus:outline-none min-w-0"
              />
              <Button variant="secondary" size="sm" onClick={handleCopy}>
                <Copy size={14} /> Copy
              </Button>
            </div>
            <Button variant="primary" className="w-full" onClick={handleShare}>
              <Share size={15} /> Share Invite Link
            </Button>
          </div>
        </div>

        <div className="spotlight-card rounded-3xl p-5 flex flex-col justify-between gap-4">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-warning-soft border border-warning/25 flex items-center justify-center text-lg shrink-0">
                🦴
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="text-sm font-bold text-ink">DOGS Referral Campaign</h3>
                  <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded-full bg-success-soft text-success">
                    Auto-Claim
                  </span>
                </div>
                <p className="text-xs text-ink-soft mt-0.5">
                  +{perRef} DOGS per friend ({Number(dogsData?.tasks_required ?? 3)} tasks) · Min {minW} DOGS
                </p>
              </div>
            </div>
            <div className="text-right shrink-0">
              <p className="text-[10px] uppercase text-ink-soft font-medium">Balance</p>
              <p className="font-mono text-lg font-bold text-ink tabular-nums">
                {dogsBalance.toFixed(0)} <span className="text-xs text-warning">DOGS</span>
              </p>
            </div>
          </div>

          <div className="space-y-3">
            <div className="w-full h-2 bg-surface-soft border border-border rounded-full overflow-hidden">
              <div className="h-full bg-warning rounded-full transition-all duration-500" style={{ width: `${pct}%` }} />
            </div>
            <Button
              variant="secondary"
              className="w-full"
              onClick={() => onOpenDogsCampaign && onOpenDogsCampaign()}
            >
              Open DOGS Campaign &amp; Claim <ArrowUpRight size={14} />
            </Button>
          </div>
        </div>
      </div>

      {activeTab === 'stats' ? (
        <div className="space-y-4">
          {/* 4-Metric Squad Strip */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            {[
              {
                label: 'Total Invites',
                value: refData?.total_referrals ?? user?.total_referrals ?? 0,
                icon: Users,
                tone: 'bg-brand-soft text-brand-ink border-brand/20',
              },
              {
                label: 'Valid Invites',
                value: refData?.valid_referrals ?? user?.valid_referrals ?? 0,
                icon: CheckCircle2,
                tone: 'bg-success-soft text-success border-success/20',
              },
              {
                label: 'Pending',
                value: refData?.pending_referrals || 0,
                icon: Clock,
                tone: 'bg-warning-soft text-warning border-warning/20',
              },
              {
                label: 'Reward / Invite',
                value: `+${refData?.reward_per_referral || 200} & ${refData?.spin_reward_per_referral || 1} Spin`,
                icon: Gift,
                tone: 'bg-sky/10 text-sky border-sky/20',
              },
            ].map((item) => {
              const Icon = item.icon;
              return (
                <Card key={item.label} className="flex items-center gap-3">
                  <div className={`w-9 h-9 rounded-xl border flex items-center justify-center shrink-0 ${item.tone}`}>
                    <Icon size={16} />
                  </div>
                  <div className="min-w-0">
                    <p className="font-mono text-base font-bold text-ink tabular-nums truncate">{item.value}</p>
                    <p className="text-[11px] text-ink-soft truncate">{item.label}</p>
                  </div>
                </Card>
              );
            })}
          </div>

          {/* Team NFT Commission Vault */}
          <Card padding="p-5" className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-center gap-3.5">
              <div className="w-10 h-10 rounded-xl bg-warning-soft border border-warning/25 flex items-center justify-center text-warning shrink-0">
                <Zap size={18} />
              </div>
              <div>
                <h3 className="text-sm font-bold text-ink">Team NFT Commission Vault</h3>
                <p className="text-xs text-ink-soft mt-0.5">
                  Min claim 1.0 GRAM · Instant transfer to your Vault balance
                </p>
              </div>
            </div>

            <div className="flex items-center justify-between sm:justify-end gap-4">
              <div className="text-left sm:text-right">
                <p className="text-[10px] uppercase text-ink-soft font-medium">Unclaimed</p>
                <p className="font-mono text-base font-bold text-ink tabular-nums">
                  {parseFloat(refData?.unclaimed_commission || 0).toFixed(3)} GRAM
                </p>
              </div>
              <Button
                variant={parseFloat(refData?.unclaimed_commission || 0) >= 1.0 ? 'emerald' : 'secondary'}
                onClick={handleClaimCommission}
                disabled={parseFloat(refData?.unclaimed_commission || 0) < 1.0 || claimingComm}
              >
                {claimingComm ? 'Claiming...' : 'Claim'}
              </Button>
            </div>
          </Card>

          {/* Commission Matrix Table */}
          <Card padding="p-5" className="space-y-3">
            <h3 className="text-sm font-bold text-ink">3-Level NFT Commission Schedule</h3>
            <div className="overflow-x-auto rounded-xl border border-border">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-border bg-surface-soft text-[10.5px] font-mono uppercase text-ink-soft">
                    <th className="p-3">NFT Card</th>
                    <th className="p-3">Price</th>
                    <th className="p-3 text-success">L1 Direct (30%)</th>
                    <th className="p-3 text-brand-ink">L2 Upline (10%)</th>
                    <th className="p-3 text-ink-soft">L3 Upline (4%)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border font-mono tabular-nums">
                  <tr>
                    <td className="p-3 font-sans font-semibold text-ink">Starter Miner #01</td>
                    <td className="p-3 text-ink-soft">0.50 GRAM</td>
                    <td className="p-3 text-success font-bold">+0.15 GRAM</td>
                    <td className="p-3 text-brand-ink">+0.05 GRAM</td>
                    <td className="p-3 text-ink-soft">+0.02 GRAM</td>
                  </tr>
                  <tr>
                    <td className="p-3 font-sans font-semibold text-ink">Turbo Miner #02</td>
                    <td className="p-3 text-ink-soft">1.00 GRAM</td>
                    <td className="p-3 text-success font-bold">+0.30 GRAM</td>
                    <td className="p-3 text-brand-ink">+0.10 GRAM</td>
                    <td className="p-3 text-ink-soft">+0.04 GRAM</td>
                  </tr>
                  <tr>
                    <td className="p-3 font-sans font-semibold text-ink flex items-center gap-1.5">
                      <Flame size={13} className="text-warning" /> Mega Miner #03
                    </td>
                    <td className="p-3 text-ink-soft">5.00 GRAM</td>
                    <td className="p-3 text-success font-bold">+1.50 GRAM</td>
                    <td className="p-3 text-brand-ink">+0.50 GRAM</td>
                    <td className="p-3 text-ink-soft">+0.20 GRAM</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </Card>

          <Card padding="p-5" className="space-y-3">
            <h3 className="text-sm font-bold text-ink">Program Guidelines</h3>
            <ul className="space-y-2 text-xs text-ink-soft leading-relaxed">
              <li>• Share your unique invite link above with friends.</li>
              <li>• Completing {Number(dogsData?.tasks_required ?? 3)} tasks qualifies a friend for the +{perRef} DOGS referral bonus.</li>
              <li>
                • Completing a Gram claim/withdrawal unlocks +{refData?.reward_per_referral || 300} TASKY +{' '}
                {refData?.spin_reward_per_referral || 1} Spin.
              </li>
            </ul>
            <div className="p-3 bg-warning-soft text-warning rounded-xl text-xs font-medium border border-warning/20">
              Fake accounts or bot abuse results in permanent account suspension.
            </div>
          </Card>
        </div>
      ) : (
        <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
          <Card padding="p-8" className="text-center flex flex-col items-center justify-center space-y-4">
            <div className="w-14 h-14 rounded-2xl bg-surface-soft border border-border flex items-center justify-center text-ink-soft">
              <Lock size={24} />
            </div>
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-brand-soft text-brand-ink text-[10.5px] font-mono font-semibold uppercase tracking-wider">
              <Sparkles size={12} /> Season 2 · Coming Soon
            </span>
            <h2 className="font-display text-xl font-bold text-ink">Leaderboard Rewards Locked</h2>
            <p className="text-xs text-ink-soft max-w-sm leading-relaxed">
              Season 1 payouts have concluded. Season 2 prize pools are currently being configured.
            </p>
            <div className="grid grid-cols-2 gap-3 w-full max-w-xs">
              <div className="p-3 bg-surface-soft rounded-xl border border-border">
                <p className="text-[10px] font-mono uppercase text-ink-soft">Next Event</p>
                <p className="text-xs font-bold text-ink mt-0.5">Season 2</p>
              </div>
              <div className="p-3 bg-surface-soft rounded-xl border border-border">
                <p className="text-[10px] font-mono uppercase text-ink-soft">Prize Pool</p>
                <p className="text-xs font-bold text-success mt-0.5">1,000+ USDT</p>
              </div>
            </div>
            <a
              href="https://t.me/TaskyOfficialCommunity"
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-2 text-xs font-semibold text-brand-ink bg-brand-soft px-4 py-2.5 rounded-xl border border-brand/20"
            >
              <Trophy size={14} /> Follow Community Announcements
            </a>
          </Card>
        </motion.div>
      )}
    </div>
  );
}
