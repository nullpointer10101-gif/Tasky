import React, { useState, useEffect } from 'react';
import {
  Copy,
  Share,
  Users,
  CheckCircle2,
  Clock,
  ArrowUpRight,
  Zap,
} from 'lucide-react';
import Card from '../components/Card';
import Button from '../components/Button';
import { getReferral, claimReferralCommission, getDogsStatus } from '../api';
import { useToast } from '../App';
import { useTranslation } from '../i18n/I18nContext';

export default function Referral({ user, onOpenDogsCampaign, onOpenTournament }) {
  const [refData, setRefData] = useState(null);
  const [dogsData, setDogsData] = useState(null);
  const [claimingComm, setClaimingComm] = useState(false);
  const { showToast } = useToast();
  const { t } = useTranslation();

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
        const [refRes, dogsRes] = await Promise.all([
          getReferral(user?.telegram_id || '123456'),
          getDogsStatus(user?.telegram_id || '123456'),
        ]);
        if (!isMounted) return;
        if (refRes.data) setRefData(refRes.data);
        if (dogsRes?.data) setDogsData(dogsRes.data);
      } catch (err) {
        if (!isMounted) return;
        console.error('Referral fetchData error:', err);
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
      showToast(t('common.copied'));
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
  const tasksReq = Number(dogsData?.tasks_required ?? 3);
  const pct = Math.min(100, Math.round((dogsBalance / minW) * 100));
  const totalInvites = refData?.total_referrals ?? user?.total_referrals ?? 0;
  const validInvites = refData?.valid_referrals ?? user?.valid_referrals ?? 0;
  const pendingInvites = refData?.pending_referrals ?? Math.max(0, totalInvites - validInvites);

  return (
    <div className="p-4 md:p-6 space-y-4 pb-24 md:pb-10">
      {/* Clean Header */}
      <div>
        <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.18em] text-brand-ink">
          {t('referral.eyebrow')}
        </span>
        <h1 className="font-display text-2xl font-bold text-ink tracking-tight mt-0.5">
          {t('referral.title')}
        </h1>
        <p className="text-xs text-ink-soft mt-0.5">
          {t('referral.subtitle')}
        </p>
      </div>

      {/* 10-Day 100,000 DOGS Valid Referral Championship Banner */}
      <button
        type="button"
        onClick={() => onOpenTournament?.()}
        className="w-full text-left rounded-3xl p-4 bg-gradient-to-r from-amber-500/20 via-purple-500/15 to-emerald-500/15 border border-warning/45 hover:border-warning/80 shadow-soft transition-all flex items-center justify-between gap-3"
      >
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="px-2 py-0.5 rounded-full bg-warning text-black font-mono text-[9px] font-extrabold uppercase">
              🏆 10-DAY EVENT
            </span>
            <span className="font-mono text-[10px] font-bold text-success">
              100,000 DOGS POOL · TOP 20 WIN
            </span>
          </div>
          <h3 className="font-display text-sm sm:text-base font-bold text-ink mt-1">
            Valid Referral Championship
          </h3>
          <p className="text-[11px] text-ink-soft mt-0.5">
            🥇 50,000 · 🥈 20,000 · 🥉 10,000 DOGS + Ranks 4–20 paid!
          </p>
        </div>
        <span className="shrink-0 px-3 py-2 rounded-2xl bg-warning text-black font-bold text-xs shadow-sm">
          Leaderboard →
        </span>
      </button>

      {/* Invite Link Card */}
      <Card padding="p-5" className="space-y-3.5 rounded-3xl">
        <div>
          <p className="font-mono text-[10px] font-semibold uppercase tracking-wider text-brand-ink">
            {t('referral.personalLink')}
          </p>
          <p className="text-xs text-ink-soft mt-0.5">{t('referral.shareTrackDesc')}</p>
        </div>

        <div className="flex bg-surface-soft border border-border rounded-xl p-1.5 gap-2">
          <input
            type="text"
            readOnly
            value={referralLink}
            className="bg-transparent flex-1 px-2.5 font-mono text-xs text-ink focus:outline-none min-w-0"
          />
          <Button variant="secondary" size="sm" onClick={handleCopy}>
            <Copy size={14} /> {t('common.copy')}
          </Button>
        </div>

        <Button variant="primary" className="w-full py-3" onClick={handleShare}>
          <Share size={15} /> {t('referral.shareInviteLink')}
        </Button>
      </Card>

      {/* Clean 3-Stat Strip */}
      <div className="grid grid-cols-3 gap-2.5">
        <Card padding="p-3.5" className="text-center space-y-1">
          <Users size={15} className="mx-auto text-brand-ink" />
          <p className="font-mono text-lg font-bold text-ink tabular-nums">{totalInvites}</p>
          <p className="text-[10px] text-ink-soft truncate">{t('referral.totalInvites')}</p>
        </Card>
        <Card padding="p-3.5" className="text-center space-y-1">
          <CheckCircle2 size={15} className="mx-auto text-success" />
          <p className="font-mono text-lg font-bold text-ink tabular-nums">{validInvites}</p>
          <p className="text-[10px] text-ink-soft truncate">{t('referral.validInvites')}</p>
        </Card>
        <Card padding="p-3.5" className="text-center space-y-1">
          <Clock size={15} className="mx-auto text-warning" />
          <p className="font-mono text-lg font-bold text-ink tabular-nums">{pendingInvites}</p>
          <p className="text-[10px] text-ink-soft truncate">{t('referral.pending')}</p>
        </Card>
      </div>

      {/* DOGS Referral Campaign Card */}
      <Card padding="p-5" className="border-warning/35 space-y-3.5 rounded-3xl">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-warning-soft border border-warning/25 flex items-center justify-center text-lg shrink-0">
              🦴
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-bold text-ink truncate">{t('referral.dogsCampaign')}</h3>
              <p className="text-[11px] text-ink-soft truncate">
                {t('referral.dogsCampaignSub', { perRef, tasks: tasksReq, minW })}
              </p>
            </div>
          </div>
          <span className="font-mono text-sm font-bold text-warning shrink-0 tabular-nums">
            {dogsBalance.toFixed(0)}/{minW}
          </span>
        </div>

        <div className="w-full h-2 bg-surface-soft border border-border rounded-full overflow-hidden">
          <div className="h-full bg-warning rounded-full transition-all duration-500" style={{ width: `${pct}%` }} />
        </div>

        <Button
          variant="secondary"
          className="w-full py-2.5"
          onClick={() => onOpenDogsCampaign && onOpenDogsCampaign()}
        >
          {t('referral.openDogsCampaign')} <ArrowUpRight size={14} />
        </Button>
      </Card>

      {/* Legacy Commission Vault (hidden unless balance > 0) */}
      {parseFloat(refData?.unclaimed_commission || 0) > 0 && (
        <Card padding="p-4" className="flex items-center justify-between gap-3 rounded-2xl">
          <div className="flex items-center gap-3 min-w-0">
            <Zap size={18} className="text-warning shrink-0" />
            <div className="min-w-0">
              <p className="text-xs font-bold text-ink truncate">
                {parseFloat(refData.unclaimed_commission).toFixed(3)} GRAM
              </p>
              <p className="text-[10px] text-ink-soft">Min claim 1.0 GRAM</p>
            </div>
          </div>
          <Button
            variant={parseFloat(refData.unclaimed_commission) >= 1.0 ? 'emerald' : 'secondary'}
            size="sm"
            onClick={handleClaimCommission}
            disabled={parseFloat(refData.unclaimed_commission) < 1.0 || claimingComm}
          >
            {claimingComm ? '...' : 'Claim'}
          </Button>
        </Card>
      )}

      {/* Simple Guidelines */}
      <Card padding="p-4" className="space-y-2 rounded-2xl">
        <h3 className="text-xs font-bold text-ink uppercase tracking-wider">{t('referral.guidelinesTitle')}</h3>
        <ul className="space-y-1.5 text-xs text-ink-soft leading-relaxed">
          <li>• {t('referral.guide1')}</li>
          <li>• {t('referral.guide2', { tasks: tasksReq, perRef })}</li>
          <li>• {t('referral.guide3', { tasky: refData?.reward_per_referral || 300, spins: refData?.spin_reward_per_referral || 1 })}</li>
        </ul>
      </Card>
    </div>
  );
}
