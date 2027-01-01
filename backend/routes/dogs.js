const express = require('express');
const crypto = require('crypto');
const { Address } = require('@ton/core');
const { pool } = require('../db');
const bot = require('../bot');
const { checkFraud } = require('../utils/fraud');
const { broadcastPayoutProof } = require('../utils/payoutChannel');
const { DOGS_JETTON_MASTER, getTreasuryWalletAddress, getTreasuryDogsBalance, sendDogsJetton, tryAutoPayoutDogs, processPendingDogsWithdrawals } = require('../services/dogsPayoutService');

const DOGS_WITHDRAWAL_FEE_PERCENT = 10;

const DEFAULT_DOGS_SETTINGS = {
  active: true,
  auto_payout: true,
  reward_per_referral: 100,
  tasks_required: 3,
  first_min_withdrawal: 100,
  subsequent_min_withdrawal: 250,
  normal_max_withdrawal: 2000,
  min_withdrawal: 250,
  wallet_min_withdrawal: 100,
  withdrawal_fee_percent: DOGS_WITHDRAWAL_FEE_PERCENT,
  daily_withdrawal_limit: 1,
  jetton_master: DOGS_JETTON_MASTER
};

/**
 * Dynamically computes per-user DOGS withdrawal limits:
 * - Admin per-user override (users.dogs_min_withdrawal / users.dogs_max_withdrawal) takes precedence
 *   for ANY user (both paid plan buyers and non-paid users) when set (non-NULL).
 * - Otherwise default dynamic rules apply:
 *   - 1st withdrawal (0 previous non-rejected/failed withdrawals): min 100 DOGS
 *   - 2nd withdrawal onwards: min 250 DOGS
 *   - Normal users (no paid DOGS plan purchase): max 2,000 DOGS per withdrawal
 *   - Paid plan buyers (payment_method = 'wallet_gram' and paid_gram > 0): no max cap (null)
 */
async function computeUserDogsLimits(db, tidStr, settings = DEFAULT_DOGS_SETTINGS) {
  const [prevRes, paidPlanRes, overrideRes] = await Promise.all([
    db.query(
      `SELECT COUNT(*)::int AS cnt
       FROM dogs_withdrawals
       WHERE telegram_id::text = $1
         AND status NOT IN ('rejected', 'failed')`,
      [tidStr]
    ),
    db.query(
      `SELECT COUNT(*)::int AS cnt
       FROM user_dogs_plans
       WHERE telegram_id::text = $1
         AND payment_method = 'wallet_gram'
         AND COALESCE(paid_gram, 0) > 0`,
      [tidStr]
    ),
    Promise.resolve()
      .then(() =>
        db.query(
          `SELECT dogs_min_withdrawal, dogs_max_withdrawal
           FROM users
           WHERE telegram_id::text = $1`,
          [tidStr]
        )
      )
      .catch(() => ({ rows: [] })),
  ]);

  const previousWithdrawalsCount = parseInt(prevRes.rows[0]?.cnt || 0, 10);
  const hasPurchasedPlan = parseInt(paidPlanRes.rows[0]?.cnt || 0, 10) > 0;
  const isFirstWithdrawal = previousWithdrawalsCount === 0;

  const firstMinWithdrawal = Math.max(1, Number(settings?.first_min_withdrawal ?? 100));
  const subsequentMinWithdrawal = Math.max(1, Number(settings?.subsequent_min_withdrawal ?? 250));
  const normalMaxWithdrawal = Math.max(subsequentMinWithdrawal, Number(settings?.normal_max_withdrawal ?? 2000));

  const overrideRow = overrideRes?.rows?.[0] || null;
  const rawCustomMin = overrideRow?.dogs_min_withdrawal;
  const rawCustomMax = overrideRow?.dogs_max_withdrawal;
  const customMinWithdrawal =
    rawCustomMin !== null && rawCustomMin !== undefined && rawCustomMin !== '' && Number.isFinite(Number(rawCustomMin))
      ? Number(rawCustomMin)
      : null;
  const customMaxWithdrawal =
    rawCustomMax !== null && rawCustomMax !== undefined && rawCustomMax !== '' && Number.isFinite(Number(rawCustomMax))
      ? Number(rawCustomMax)
      : null;

  const defaultMinWithdrawal = isFirstWithdrawal ? firstMinWithdrawal : subsequentMinWithdrawal;
  const defaultMaxWithdrawal = hasPurchasedPlan ? null : normalMaxWithdrawal;

  const effectiveMinWithdrawal = customMinWithdrawal !== null ? customMinWithdrawal : defaultMinWithdrawal;
  const maxWithdrawal = customMaxWithdrawal !== null ? customMaxWithdrawal : defaultMaxWithdrawal;

  return {
    previousWithdrawalsCount,
    isFirstWithdrawal,
    hasPurchasedPlan,
    firstMinWithdrawal,
    subsequentMinWithdrawal,
    normalMaxWithdrawal,
    customMinWithdrawal,
    customMaxWithdrawal,
    hasCustomLimits: customMinWithdrawal !== null || customMaxWithdrawal !== null,
    effectiveMinWithdrawal,
    maxWithdrawal,
  };
}

async function getDogsCampaignSettings(db = pool) {
  try {
    const res = await db.query("SELECT value FROM system_settings WHERE key = 'dogs_campaign'");
    if (res.rows.length > 0 && res.rows[0].value) {
      return { ...DEFAULT_DOGS_SETTINGS, ...res.rows[0].value };
    }
  } catch (e) {
    console.warn('[DOGS] Failed to read settings:', e.message);
  }
  return DEFAULT_DOGS_SETTINGS;
}

/**
 * Returns all canonical TON representations ([UQ..., EQ..., 0:...]) for an address,
 * so changing UQ <-> EQ <-> raw cannot bypass wallet limits or fraud checks.
 */
function getCanonicalTonVariants(addr) {
  try {
    const parsed = Address.parse(String(addr || '').trim());
    return {
      nonBounceable: parsed.toString({ bounceable: false, urlSafe: true }),
      bounceable: parsed.toString({ bounceable: true, urlSafe: true }),
      raw: parsed.toRawString(),
      variants: Array.from(new Set([
        String(addr || '').trim(),
        parsed.toString({ bounceable: false, urlSafe: true }),
        parsed.toString({ bounceable: true, urlSafe: true }),
        parsed.toRawString(),
        parsed.toRawString().toLowerCase(),
      ])),
    };
  } catch {
    const clean = String(addr || '').trim();
    return {
      nonBounceable: clean,
      bounceable: clean,
      raw: clean,
      variants: clean ? [clean] : [],
    };
  }
}

/**
 * Evaluates rolling 24h window lock from ascending withdrawal timestamps.
 */
function evaluateQuotaTimestamps(rows, dailyLimit = 2) {
  const limit = Math.max(1, Number(dailyLimit || 2));
  if (!rows || rows.length === 0) {
    return {
      dailyUsed: 0,
      hasReachedDailyLimit: false,
      nextWithdrawalAt: null,
      secondsUntilNextWithdrawal: 0,
      serverNowIso: new Date().toISOString(),
    };
  }

  const parsedDbNow = rows[0].db_now ? new Date(rows[0].db_now).getTime() : NaN;
  const nowMs = Number.isFinite(parsedDbNow) ? parsedDbNow : Date.now();
  const serverNowIso = new Date(nowMs).toISOString();
  const DAY_MS = 24 * 60 * 60 * 1000;
  const newestMs = new Date(rows[0].requested_at).getTime();

  // If newest withdrawal is already >= 24h old, full quota is available immediately
  if (nowMs - newestMs >= DAY_MS) {
    return {
      dailyUsed: 0,
      hasReachedDailyLimit: false,
      nextWithdrawalAt: null,
      secondsUntilNextWithdrawal: 0,
      serverNowIso,
    };
  }

  const asc = rows
    .map((r) => new Date(r.requested_at).getTime())
    .filter((t) => Number.isFinite(t))
    .sort((a, b) => a - b);

  let windowStart = null;
  let windowCount = 0;
  let lockUntil = null;

  for (const ts of asc) {
    if (lockUntil !== null && ts >= lockUntil) {
      lockUntil = null;
      windowStart = null;
      windowCount = 0;
    }

    if (windowStart === null || ts - windowStart >= DAY_MS) {
      windowStart = ts;
      windowCount = 1;
    } else {
      windowCount += 1;
    }

    if (windowCount >= limit) {
      lockUntil = ts + DAY_MS;
    }
  }

  if (lockUntil !== null && nowMs < lockUntil) {
    return {
      dailyUsed: limit,
      hasReachedDailyLimit: true,
      nextWithdrawalAt: new Date(lockUntil).toISOString(),
      secondsUntilNextWithdrawal: Math.max(0, Math.ceil((lockUntil - nowMs) / 1000)),
      serverNowIso,
    };
  }

  if (windowStart !== null && nowMs - windowStart >= DAY_MS) {
    return {
      dailyUsed: 0,
      hasReachedDailyLimit: false,
      nextWithdrawalAt: null,
      secondsUntilNextWithdrawal: 0,
      serverNowIso,
    };
  }

  return {
    dailyUsed: windowCount,
    hasReachedDailyLimit: false,
    nextWithdrawalAt: null,
    secondsUntilNextWithdrawal: 0,
    serverNowIso,
  };
}

/**
 * Computes active daily DOGS withdrawal quota for a Telegram user:
 * - Up to `dailyLimit` (default 2) non-rejected withdrawals per 24h window.
 * - Once `dailyLimit` withdrawals occur within a 24h window, the cooldown resets
 *   24 hours AFTER the latest (limit-hitting) withdrawal timestamp.
 */
async function computeDailyDogsQuota(db, tidStr, dailyLimit = 2) {
  const { rows } = await db.query(
    `SELECT requested_at, NOW() AS db_now
     FROM dogs_withdrawals
     WHERE telegram_id::text = $1
       AND status NOT IN ('rejected', 'failed')
       AND requested_at >= NOW() - INTERVAL '7 days'
     ORDER BY requested_at DESC`,
    [tidStr]
  );
  return evaluateQuotaTimestamps(rows, dailyLimit);
}

/**
 * Computes active daily DOGS withdrawal quota for a TON wallet (across ALL accounts & UQ/EQ formats),
 * stopping users from bypassing the 2/24h cap using secondary Telegram accounts to the same wallet.
 */
async function computeWalletDailyDogsQuota(db, walletAddress, dailyLimit = 2) {
  const { variants } = getCanonicalTonVariants(walletAddress);
  if (variants.length === 0) {
    return evaluateQuotaTimestamps([], dailyLimit);
  }
  const { rows } = await db.query(
    `SELECT requested_at, NOW() AS db_now
     FROM dogs_withdrawals
     WHERE wallet_address = ANY($1)
       AND status NOT IN ('rejected', 'failed')
       AND requested_at >= NOW() - INTERVAL '7 days'
     ORDER BY requested_at DESC`,
    [variants]
  );
  return evaluateQuotaTimestamps(rows, dailyLimit);
}

function sendAdminTelegram(msg) {
  const adminId = process.env.ADMIN_TELEGRAM_ID || '8823265955';
  if (bot && !bot.isDummy && typeof bot.sendMessage === 'function' && adminId) {
    bot.sendMessage(adminId, msg, { parse_mode: 'HTML' }).catch(() => {});
  }
}

const MIN_ADS_FOR_DOGS_WITHDRAWAL = 5;
const DOGS_AD_COOLDOWN_SEC = 6;

async function getDogsWithdrawalAdsCount(db, tidStr) {
  const { rows } = await db.query(
    `SELECT COUNT(*)::int AS cnt
     FROM ad_views
     WHERE telegram_id::text = $1
       AND ad_type = 'dogs_withdrawal_ad'
       AND COALESCE(claimed, FALSE) = FALSE
       AND created_at >= NOW() - INTERVAL '24 hours'`,
    [tidStr]
  );
  return rows[0]?.cnt || 0;
}

async function getMilestoneReferralStatus(db, tidStr) {
  const [wdRes, refRes] = await Promise.all([
    db.query(
      `SELECT COUNT(*)::int AS cnt FROM dogs_withdrawals WHERE telegram_id::text = $1 AND status = 'approved'`,
      [tidStr]
    ),
    db.query(
      `SELECT GREATEST(
         COALESCE((SELECT valid_referrals FROM users WHERE telegram_id::text = $1 LIMIT 1), 0),
         (SELECT COUNT(DISTINCT dr.referred_telegram_id)::int FROM dogs_referral_rewards dr WHERE dr.referrer_telegram_id::text = $1),
         (SELECT COUNT(DISTINCT r.referred_telegram_id)::int FROM referrals r WHERE r.referrer_telegram_id::text = $1 AND COALESCE(r.reward_paid, FALSE) = TRUE)
       )::int AS valid_cnt`,
      [tidStr]
    ),
  ]);
  const approvedWithdrawalsCount = wdRes.rows[0]?.cnt || 0;
  const validReferralsCount = refRes.rows[0]?.valid_cnt || 0;
  return {
    approvedWithdrawalsCount,
    validReferralsCount,
    requiresValidRefMilestone: approvedWithdrawalsCount >= 10,
    hasMetValidRefMilestone: validReferralsCount >= 1,
  };
}

// ─── PUBLIC USER ROUTER (/api/dogs) ───────────────────────────────────────────
const publicRouter = express.Router();

// GET /api/dogs/status/:telegram_id
publicRouter.get('/status/:telegram_id(\\d+)', async (req, res) => {
  const tidStr = String(req.params.telegram_id);
  try {
    const [settings, userRes, rewardsRes, withdrawalsRes] = await Promise.all([
      getDogsCampaignSettings(),
      pool.query(
        'SELECT telegram_id, username, first_name, referral_code, dogs_balance, total_referrals, valid_referrals, total_ads_watched, gram_wallet_address, wallet_address FROM users WHERE telegram_id::text = $1',
        [tidStr]
      ),
      pool.query(
        `SELECT dr.id, dr.referred_telegram_id, dr.dogs_amount, dr.credited_at, u.username, u.first_name
         FROM dogs_referral_rewards dr
         LEFT JOIN users u ON dr.referred_telegram_id = u.telegram_id
         WHERE dr.referrer_telegram_id::text = $1
         ORDER BY dr.credited_at DESC
         LIMIT 25`,
        [tidStr]
      ),
      pool.query(
        `SELECT id, dogs_amount, gross_amount, fee_amount, wallet_address, status, tx_hash, rejection_reason, requested_at, processed_at
         FROM dogs_withdrawals
         WHERE telegram_id::text = $1
         ORDER BY requested_at DESC
         LIMIT 20`,
        [tidStr]
      )
    ]);

    if (userRes.rows.length === 0) {
      return res.status(404).json({ error: 'User not found' });
    }

    const user = userRes.rows[0];
    const dogsBalance = parseFloat(user.dogs_balance || 0);
    const totalEarnedDogs = rewardsRes.rows.reduce((sum, r) => sum + parseFloat(r.dogs_amount || 0), 0);
    const activeWallet = user.gram_wallet_address || user.wallet_address || '';
    const refLink = `https://t.me/${process.env.BOT_USERNAME || 'TaskyAppbot'}?start=${user.referral_code || user.telegram_id}`;
    const dailyLimit = Math.max(1, Number(settings.daily_withdrawal_limit ?? 1));
    const [userQuota, walletQuota, userLimits] = await Promise.all([
      computeDailyDogsQuota(pool, tidStr, dailyLimit),
      activeWallet
        ? computeWalletDailyDogsQuota(pool, activeWallet, dailyLimit)
        : Promise.resolve({ dailyUsed: 0, hasReachedDailyLimit: false, nextWithdrawalAt: null, secondsUntilNextWithdrawal: 0, serverNowIso: new Date().toISOString() }),
      computeUserDogsLimits(pool, tidStr, settings),
    ]);

    const useWalletLock = walletQuota.hasReachedDailyLimit &&
      (!userQuota.hasReachedDailyLimit || walletQuota.secondsUntilNextWithdrawal > userQuota.secondsUntilNextWithdrawal);
    const effectiveQuota = useWalletLock ? walletQuota : userQuota;
    const dailyUsed = Math.max(userQuota.dailyUsed, walletQuota.dailyUsed);
    const {
      hasReachedDailyLimit,
      nextWithdrawalAt,
      secondsUntilNextWithdrawal,
      serverNowIso,
    } = effectiveQuota;

    const [dogsAdsWatched, milestoneStatus] = await Promise.all([
      getDogsWithdrawalAdsCount(pool, tidStr),
      getMilestoneReferralStatus(pool, tidStr),
    ]);

    res.json({
      active: settings.active !== false,
      auto_payout: settings.auto_payout !== false,
      reward_per_referral: Number(settings.reward_per_referral ?? 100),
      tasks_required: Math.max(1, Number(settings.tasks_required ?? 3)),
      min_withdrawal: userLimits.effectiveMinWithdrawal,
      wallet_min_withdrawal: userLimits.effectiveMinWithdrawal,
      effective_min_withdrawal: userLimits.effectiveMinWithdrawal,
      withdrawal_fee_percent: Math.max(0, Math.min(50, Number(settings.withdrawal_fee_percent ?? DOGS_WITHDRAWAL_FEE_PERCENT))),
      first_min_withdrawal: userLimits.firstMinWithdrawal,
      subsequent_min_withdrawal: userLimits.subsequentMinWithdrawal,
      is_first_withdrawal: userLimits.isFirstWithdrawal,
      previous_withdrawals_count: userLimits.previousWithdrawalsCount,
      approved_withdrawals_count: milestoneStatus.approvedWithdrawalsCount,
      requires_valid_ref_milestone: milestoneStatus.requiresValidRefMilestone,
      has_met_valid_ref_milestone: milestoneStatus.hasMetValidRefMilestone,
      milestone_valid_referrals_count: milestoneStatus.validReferralsCount,
      has_purchased_plan: userLimits.hasPurchasedPlan,
      has_custom_limits: userLimits.hasCustomLimits,
      custom_min_withdrawal: userLimits.customMinWithdrawal,
      custom_max_withdrawal: userLimits.customMaxWithdrawal,
      normal_max_withdrawal: userLimits.normalMaxWithdrawal,
      max_withdrawal: userLimits.maxWithdrawal,
      daily_withdrawal_limit: dailyLimit,
      daily_withdrawals_used: dailyUsed,
      daily_withdrawals_remaining: Math.max(0, dailyLimit - dailyUsed),
      has_reached_daily_limit: hasReachedDailyLimit,
      next_withdrawal_at: nextWithdrawalAt,
      seconds_until_next_withdrawal: secondsUntilNextWithdrawal,
      server_now: serverNowIso,
      jetton_master: settings.jetton_master || DOGS_JETTON_MASTER,
      dogs_balance: dogsBalance,
      dogs_earned_total: totalEarnedDogs,
      dogs_referrals_count: rewardsRes.rows.length,
      total_referrals: parseInt(user.total_referrals || 0, 10),
      valid_referrals: parseInt(user.valid_referrals || 0, 10),
      total_ads_watched: parseInt(user.total_ads_watched || 0, 10),
      dogs_withdrawal_ads_watched: dogsAdsWatched,
      min_ads_required: MIN_ADS_FOR_DOGS_WITHDRAWAL,
      referral_code: user.referral_code,
      referral_link: refLink,
      wallet_address: activeWallet,
      has_pending_withdrawal: withdrawalsRes.rows.some(w => w.status === 'pending' || w.status === 'processing'),
      recent_rewards: rewardsRes.rows,
      withdrawals: withdrawalsRes.rows
    });
  } catch (err) {
    console.error('[DOGS] /status error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// POST /api/dogs/start-withdrawal-ad (issues one-time cryptographic ad session token)
publicRouter.post('/start-withdrawal-ad', async (req, res) => {
  const { telegram_id } = req.body || {};
  if (!telegram_id) return res.status(400).json({ error: 'telegram_id is required' });

  const { requireTelegramWebApp } = require('../utils/telegramAuth');
  const tgAuth = requireTelegramWebApp(req, res, telegram_id);
  if (!tgAuth.ok) return;

  const tidStr = String(telegram_id);
  const now = Date.now();
  global.dogsAdSessions = global.dogsAdSessions || new Map();

  const session_token = crypto.randomBytes(24).toString('hex');
  global.dogsAdSessions.set(session_token, {
    telegram_id: tidStr,
    created_at: now
  });

  if (global.dogsAdSessions.size > 2000) {
    for (const [tok, data] of global.dogsAdSessions.entries()) {
      if (now - data.created_at > 300000) {
        global.dogsAdSessions.delete(tok);
      }
    }
  }

  res.json({ success: true, session_token });
});

// POST /api/dogs/watch-withdrawal-ad — Anti-bot 5-ad gate per daily DOGS withdrawal
publicRouter.post('/watch-withdrawal-ad', async (req, res) => {
  const { telegram_id, session_token } = req.body || {};
  if (!telegram_id) return res.status(400).json({ error: 'telegram_id is required' });

  const { requireTelegramWebApp } = require('../utils/telegramAuth');
  const tgAuth = requireTelegramWebApp(req, res, telegram_id);
  if (!tgAuth.ok) return;

  const tidStr = String(telegram_id);

  // Strict Server-Side Ad Session Verification (prevents direct POST without watching an ad)
  global.dogsAdSessions = global.dogsAdSessions || new Map();
  const sessionData = session_token ? global.dogsAdSessions.get(session_token) : null;
  if (!session_token || !sessionData) {
    return res.status(400).json({ error: 'Invalid or expired ad session. Please watch the full ad.' });
  }
  if (sessionData.telegram_id !== tidStr) {
    return res.status(403).json({ error: 'Ad session user mismatch.' });
  }
  const sessionElapsedSec = (Date.now() - sessionData.created_at) / 1000;
  if (sessionElapsedSec < 3.5) {
    return res.status(400).json({ error: 'Ad not completed. Please watch the full ad before closing.' });
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [`dogs_wd_ad:${tidStr}`]);

    const userRes = await client.query('SELECT is_banned FROM users WHERE telegram_id::text = $1', [tidStr]);
    if (userRes.rows.length === 0) {
      await client.query('ROLLBACK');
      global.dogsAdSessions.delete(session_token);
      return res.status(404).json({ error: 'User not found' });
    }
    if (userRes.rows[0].is_banned) {
      await client.query('ROLLBACK');
      global.dogsAdSessions.delete(session_token);
      return res.status(403).json({ error: 'Account suspended' });
    }

    const lastRes = await client.query(
      `SELECT created_at
       FROM ad_views
       WHERE telegram_id::text = $1 AND ad_type = 'dogs_withdrawal_ad'
       ORDER BY created_at DESC
       LIMIT 1`,
      [tidStr]
    );
    if (lastRes.rows[0]?.created_at) {
      const elapsedSec = (Date.now() - new Date(lastRes.rows[0].created_at).getTime()) / 1000;
      if (elapsedSec < DOGS_AD_COOLDOWN_SEC) {
        await client.query('ROLLBACK');
        const waitSec = Math.ceil(DOGS_AD_COOLDOWN_SEC - elapsedSec);
        return res.status(429).json({ error: `Please wait ${waitSec}s before watching the next ad.` });
      }
    }

    // Consume one-time token ONLY when crediting the ad view
    global.dogsAdSessions.delete(session_token);

    await client.query(
      `INSERT INTO ad_views (telegram_id, ad_type, claimed, created_at) VALUES ($1, 'dogs_withdrawal_ad', FALSE, NOW())`,
      [tidStr]
    );
    await client.query(
      `UPDATE users SET total_ads_watched = COALESCE(total_ads_watched, 0) + 1 WHERE telegram_id::text = $1`,
      [tidStr]
    );

    const count = await getDogsWithdrawalAdsCount(client, tidStr);
    await client.query('COMMIT');

    res.json({
      success: true,
      dogs_withdrawal_ads_watched: count,
      min_ads_required: MIN_ADS_FOR_DOGS_WITHDRAWAL,
      ready_to_withdraw: count >= MIN_ADS_FOR_DOGS_WITHDRAWAL,
    });
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    console.error('[DOGS] /watch-withdrawal-ad error:', err);
    res.status(500).json({ error: 'Internal server error' });
  } finally {
    client.release();
  }
});

// POST /api/dogs/withdraw
publicRouter.post('/withdraw', async (req, res) => {
  const { telegram_id, dogs_amount, wallet_address, claim_source } = req.body;
  if (!telegram_id) return res.status(400).json({ error: 'telegram_id is required' });
  if (claim_source !== 'campaign' && claim_source !== 'wallet') {
    return res.status(403).json({ error: 'Invalid DOGS withdrawal source.' });
  }

  const { requireTelegramWebApp } = require('../utils/telegramAuth');
  const tgAuth = requireTelegramWebApp(req, res, telegram_id);
  if (!tgAuth.ok) return;

  const tidStr = String(telegram_id);
  const client = await pool.connect();

  try {
    await client.query('BEGIN');
    const settings = await getDogsCampaignSettings(client);
    if (settings.active === false) {
      await client.query('ROLLBACK');
      return res.status(403).json({ error: 'DOGS withdrawals are temporarily paused.' });
    }

    const userLimits = await computeUserDogsLimits(client, tidStr, settings);
    const minWithdraw = userLimits.effectiveMinWithdrawal;
    const maxWithdraw = userLimits.maxWithdrawal;
    const userRes = await client.query(
      `SELECT telegram_id, username, first_name, dogs_balance, gram_wallet_address, wallet_address,
              is_banned, total_ads_watched, created_at, channels_v3_verified, referred_by,
              COALESCE(is_trusted_dogs, FALSE) AS is_trusted_dogs
       FROM users WHERE telegram_id::text = $1 FOR UPDATE`,
      [tidStr]
    );
    if (userRes.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'User not found' });
    }
    const user = userRes.rows[0];
    if (user.is_banned) {
      await client.query('ROLLBACK');
      return res.status(403).json({ error: 'Account suspended' });
    }

    // Filter 2: Channel verification required before DOGS withdrawal
    if (!user.channels_v3_verified) {
      await client.query('ROLLBACK');
      return res.status(403).json({ error: 'Please verify joining all required official channels before withdrawing DOGS.' });
    }

    // Live Telegram channel membership check: require at least 2 of 4 official channels
    // (@TaskyPayouts, @TaskyOfficialCommunity, @AlphaDropDaily, @Tasky_Official)
    const usersRouter = require('./users');
    if (
      !user.is_trusted_dogs &&
      typeof usersRouter.checkAllFourChannels === 'function' &&
      !(typeof usersRouter.isChannelVerificationBypassed === 'function' && usersRouter.isChannelVerificationBypassed(user))
    ) {
      try {
        const liveCheck = await usersRouter.checkAllFourChannels(tidStr, 2500);
        const definitiveChecks = liveCheck.details.filter(d => !d.apiError).length;
        const joinedCount = liveCheck.details.filter(d => d.joined).length;
        if (definitiveChecks >= 2 && joinedCount < 2) {
          await client.query('ROLLBACK');
          await pool.query('UPDATE users SET channels_v3_verified = FALSE WHERE telegram_id::text = $1', [tidStr]).catch(() => {});
          return res.status(403).json({
            error: 'Please join at least 2 official channels (@TaskyPayouts, @TaskyOfficialCommunity, @AlphaDropDaily, @Tasky_Official) before withdrawing DOGS.',
            joined_channels: joinedCount,
            min_channels_required: 2,
          });
        }
      } catch (chErr) {
        console.warn('[DOGS] Live 2-of-4 channel check skipped:', chErr.message);
      }
    }

    // Filter 3: Require 5 fresh ads watched per daily DOGS withdrawal (anti-bot + revenue)
    const adsWatched = await getDogsWithdrawalAdsCount(client, tidStr);
    if (adsWatched < MIN_ADS_FOR_DOGS_WITHDRAWAL) {
      await client.query('ROLLBACK');
      return res.status(400).json({
        error: `Watch ${MIN_ADS_FOR_DOGS_WITHDRAWAL} ads before placing a DOGS withdrawal (${adsWatched}/${MIN_ADS_FOR_DOGS_WITHDRAWAL} watched).`,
        requires_withdrawal_ads: true,
        dogs_withdrawal_ads_watched: adsWatched,
        min_ads_required: MIN_ADS_FOR_DOGS_WITHDRAWAL,
      });
    }

    // Filter 4: Milestone #10+ DOGS withdrawals require at least 1 valid referral
    const milestone = await getMilestoneReferralStatus(client, tidStr);
    if (milestone.requiresValidRefMilestone && !milestone.hasMetValidRefMilestone) {
      await client.query('ROLLBACK');
      return res.status(400).json({
        error: `You've completed ${milestone.approvedWithdrawalsCount} DOGS payouts! Invite at least 1 valid friend to unlock #11+ withdrawals. Your friend must open Tasky via your link, verify all 4 channels, and complete at least 3 tasks (or 1 Gram claim).`,
        requires_valid_ref_milestone: true,
        approved_withdrawals_count: milestone.approvedWithdrawalsCount,
        valid_referrals_count: milestone.validReferralsCount,
      });
    }

    const currentBalance = parseFloat(user.dogs_balance || 0);
    const amount = dogs_amount !== undefined && dogs_amount !== '' ? parseFloat(dogs_amount) : currentBalance;

    if (!Number.isFinite(amount) || amount < minWithdraw) {
      await client.query('ROLLBACK');
      const minMsg = userLimits.customMinWithdrawal !== null
        ? `Minimum DOGS withdrawal for your account is ${minWithdraw} DOGS.`
        : userLimits.isFirstWithdrawal
          ? `Minimum 1st DOGS withdrawal is ${minWithdraw} DOGS.`
          : `Minimum DOGS withdrawal from your 2nd withdrawal onwards is ${minWithdraw} DOGS.`;
      return res.status(400).json({
        error: minMsg,
        min_withdrawal: minWithdraw,
        max_withdrawal: maxWithdraw,
        is_first_withdrawal: userLimits.isFirstWithdrawal,
        has_purchased_plan: userLimits.hasPurchasedPlan,
        has_custom_limits: userLimits.hasCustomLimits,
      });
    }
    if (maxWithdraw !== null && amount > maxWithdraw) {
      await client.query('ROLLBACK');
      const maxMsg = userLimits.customMaxWithdrawal !== null
        ? `Maximum DOGS withdrawal for your account is ${maxWithdraw.toLocaleString()} DOGS.`
        : `Normal users can withdraw up to ${maxWithdraw.toLocaleString()} DOGS per withdrawal. Purchase a DOGS Plan to unlock unlimited max withdrawal.`;
      return res.status(400).json({
        error: maxMsg,
        min_withdrawal: minWithdraw,
        max_withdrawal: maxWithdraw,
        is_first_withdrawal: userLimits.isFirstWithdrawal,
        has_purchased_plan: userLimits.hasPurchasedPlan,
        has_custom_limits: userLimits.hasCustomLimits,
      });
    }
    if (amount > currentBalance) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: `Insufficient DOGS balance (${currentBalance.toFixed(2)} DOGS available).` });
    }

    const pendingRes = await client.query(
      `SELECT id FROM dogs_withdrawals WHERE telegram_id::text = $1 AND status IN ('pending', 'processing')`,
      [tidStr]
    );
    if (pendingRes.rows.length > 0) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'You already have a DOGS withdrawal being processed.' });
    }

    const dailyLimit = Math.max(1, Number(settings.daily_withdrawal_limit ?? 1));
    const quota = await computeDailyDogsQuota(client, tidStr, dailyLimit);
    if (quota.hasReachedDailyLimit) {
      await client.query('ROLLBACK');
      return res.status(400).json({
        error: `Daily limit reached (${quota.dailyUsed}/${dailyLimit}). You can withdraw DOGS up to ${dailyLimit} times every 24 hours.`,
        next_withdrawal_at: quota.nextWithdrawalAt,
        seconds_until_next_withdrawal: quota.secondsUntilNextWithdrawal,
        server_now: quota.serverNowIso,
      });
    }

    const rawTargetWallet = (wallet_address || user.gram_wallet_address || user.wallet_address || '').trim();
    if (!rawTargetWallet) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'Please connect or enter your TON wallet address first.' });
    }
    let canonicalInfo;
    try {
      Address.parse(rawTargetWallet);
      canonicalInfo = getCanonicalTonVariants(rawTargetWallet);
    } catch {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'Invalid TON wallet address format.' });
    }
    const targetWallet = canonicalInfo.nonBounceable;

    // Direct block if this wallet belongs to any permanently banned spam/bot account
    const bannedWalletRes = await client.query(
      `SELECT 1 FROM dogs_withdrawals dw
       JOIN users u ON u.telegram_id::text = dw.telegram_id::text
       WHERE u.is_banned = TRUE AND dw.wallet_address = ANY($1)
       LIMIT 1`,
      [canonicalInfo.variants]
    );
    if (bannedWalletRes.rows.length > 0) {
      await client.query('ROLLBACK');
      return res.status(403).json({ error: 'This wallet is permanently blocked due to spam/bot activity.' });
    }

    // Serialize concurrent withdrawals targeting the exact same TON wallet (prevents multi-account race bypasses)
    await client.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [`dogs_wallet:${canonicalInfo.raw}`]);

    const walletQuota = await computeWalletDailyDogsQuota(client, targetWallet, dailyLimit);
    if (walletQuota.hasReachedDailyLimit) {
      await client.query('ROLLBACK');
      return res.status(400).json({
        error: `Daily limit reached (${walletQuota.dailyUsed}/${dailyLimit}) for this TON wallet. A wallet can receive up to ${dailyLimit} DOGS withdrawals every 24 hours.`,
        next_withdrawal_at: walletQuota.nextWithdrawalAt,
        seconds_until_next_withdrawal: walletQuota.secondsUntilNextWithdrawal,
        server_now: walletQuota.serverNowIso,
      });
    }

    const fraud = await checkFraud(tidStr, targetWallet, client);

    // Anti-Sybil guard: hold withdrawals from <90s task-burst accounts (or >10s impossible speed) for manual review
    // Note: Real new users under 48h are NOT blocked by age; botnets are caught by behavioral & wave checks in fraud.js
    if (!userLimits.hasPurchasedPlan && !user.is_trusted_dogs) {
      const taskSpanRes = await client.query(
        `SELECT COUNT(*)::int AS cnt,
                COALESCE(EXTRACT(EPOCH FROM (MAX(completed_at) - MIN(completed_at))), 0)::int AS span_sec
         FROM user_tasks WHERE telegram_id::text = $1 AND status = 'approved'`,
        [tidStr]
      );
      const tCnt = taskSpanRes.rows[0]?.cnt || 0;
      const tSpan = taskSpanRes.rows[0]?.span_sec || 0;
      if (tCnt >= 3 && tSpan < 90) {
        const reason = `rapid_task_burst_${tSpan}s`;
        fraud.flagged = true;
        fraud.reason = fraud.reason ? `${fraud.reason}; ${reason}` : reason;
      }
    }

    // 10% withdrawal fee: deduct full requested (gross) amount, send net (90%) on-chain
    const feePercent = Math.max(0, Math.min(50, Number(settings.withdrawal_fee_percent ?? DOGS_WITHDRAWAL_FEE_PERCENT)));
    const grossAmount = parseFloat(amount.toFixed(4));
    const feeAmount = parseFloat(((grossAmount * feePercent) / 100).toFixed(4));
    const netAmount = parseFloat((grossAmount - feeAmount).toFixed(4));

    await client.query(
      `UPDATE users SET dogs_balance = dogs_balance - $1, gram_wallet_address = COALESCE(gram_wallet_address, $2) WHERE telegram_id::text = $3`,
      [grossAmount, targetWallet, tidStr]
    );

    const wRes = await client.query(
      `INSERT INTO dogs_withdrawals (telegram_id, dogs_amount, gross_amount, fee_amount, wallet_address, status, is_flagged, flag_reason)
       VALUES ($1, $2, $3, $4, $5, 'pending', $6, $7)
       RETURNING *`,
      [tidStr, netAmount, grossAmount, feeAmount, targetWallet, fraud.flagged, fraud.reason]
    );

    // Consume the 5 withdrawal ads so the next daily DOGS withdrawal requires 5 fresh ads
    await client.query(
      `UPDATE ad_views
       SET claimed = TRUE
       WHERE telegram_id::text = $1
         AND ad_type = 'dogs_withdrawal_ad'
         AND COALESCE(claimed, FALSE) = FALSE`,
      [tidStr]
    );

    await client.query('COMMIT');

    // Global Auto-Payout Burst Circuit Breaker (>= 6 auto/approved payouts in 10 minutes pauses auto-payout)
    let burstPaused = false;
    let recentBurstCount = 0;
    try {
      const burstRes = await pool.query(
        `SELECT COUNT(*) AS recent_auto
         FROM dogs_withdrawals
         WHERE status IN ('approved', 'processing')
           AND processed_at >= NOW() - INTERVAL '10 minutes'`
      );
      recentBurstCount = parseInt(burstRes.rows[0]?.recent_auto || 0, 10);
      if (recentBurstCount >= 6) {
        burstPaused = true;
      }
    } catch (burstErr) {
      console.warn('[DOGS] Burst check error:', burstErr.message);
    }

    // Auto-payout is ON for legitimate verified users; flagged/robotic/new (<48h) accounts go to manual admin review
    const autoEligible = Boolean(
      !fraud.flagged &&
      !burstPaused &&
      adsWatched >= MIN_ADS_FOR_DOGS_WITHDRAWAL &&
      settings.auto_payout !== false &&
      process.env.TREASURY_MNEMONIC
    );

    if (!autoEligible) {
      const displayName = user.username ? `@${user.username}` : (user.first_name || tidStr);
      const flagText = fraud.flagged ? `\n🚩 <b>Flagged:</b> <code>${fraud.reason}</code>` : '';
      const burstText = burstPaused ? `\n🛑 <b>Burst Guard:</b> <code>${recentBurstCount} payouts in 10m — auto-payout paused for review</code>` : '';
      sendAdminTelegram(
        `🐶 <b>NEW DOGS WITHDRAWAL REQUEST!</b>\n\n` +
        `👤 <b>User:</b> ${displayName} (<code>${tidStr}</code>)\n` +
        `🦴 <b>Amount:</b> <b>${netAmount} DOGS</b> net (${grossAmount} gross · ${feeAmount} fee [${feePercent}%])\n` +
        `📺 <b>Ads Watched:</b> ${adsWatched}\n` +
        `🏦 <b>Wallet:</b> <code>${targetWallet}</code>${flagText}${burstText}\n` +
        `🆔 <b>ID:</b> #${wRes.rows[0].id}\n\n` +
        `📋 Review in Admin Panel → 🦴 DOGS Campaign`
      );
    }

    res.json({
      success: true,
      auto_payout_started: autoEligible,
      batch_queued: autoEligible,
      gross_amount: grossAmount,
      fee_amount: feeAmount,
      fee_percent: feePercent,
      net_amount: netAmount,
      message: autoEligible
        ? `🐶 Queued! ${netAmount} DOGS will be auto-paid to your TON wallet within 30 minutes.`
        : `🐶 Withdrawal request for ${netAmount} DOGS submitted! Pending manual admin approval.`,
      withdrawal: wRes.rows[0],
      new_dogs_balance: parseFloat((currentBalance - grossAmount).toFixed(4))
    });

    if (autoEligible) {
      // Trigger the smart batch queue: flushes immediately if >=4 are pending,
      // otherwise waits up to 30 min to batch 2-4 payouts into 1 low-gas TX.
      processPendingDogsWithdrawals()
        .catch(err => console.error('[DOGS] Batch queue check error:', err.message));
    }
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('[DOGS] /withdraw error:', err);
    res.status(500).json({ error: 'Internal server error' });
  } finally {
    client.release();
  }
});

// ─── ADMIN ROUTER (/api/admin/dogs) ───────────────────────────────────────────
const adminRouter = express.Router();

adminRouter.use((req, res, next) => {
  const password = req.headers['x-admin-password'];
  if (!process.env.ADMIN_PASSWORD || password !== process.env.ADMIN_PASSWORD) {
    return res.status(401).json({ error: 'Unauthorized' });
  }
  next();
});

// GET /api/admin/dogs/overview
adminRouter.get('/overview', async (req, res) => {
  try {
    const [settings, treasuryWalletAddress, treasuryDogs, withdrawalsRes, statsRes] = await Promise.all([
      getDogsCampaignSettings(),
      getTreasuryWalletAddress(),
      getTreasuryDogsBalance(),
      pool.query(`
        SELECT dw.*, u.username, u.first_name, u.valid_referrals, u.total_referrals, u.dogs_balance,
               COALESCE(u.total_ads_watched, 0) AS total_ads_watched,
               COALESCE(u.is_trusted_dogs, FALSE) AS is_trusted_dogs,
               COALESCE(u.is_banned, FALSE) AS is_banned
        FROM dogs_withdrawals dw
        LEFT JOIN users u ON dw.telegram_id = u.telegram_id
        ORDER BY CASE WHEN dw.status = 'pending' THEN 0 WHEN dw.status = 'processing' THEN 1 ELSE 2 END, dw.requested_at DESC
        LIMIT 100
      `),
      pool.query(`
        SELECT
          (SELECT COALESCE(SUM(dogs_amount), 0) FROM dogs_referral_rewards) as total_credited_dogs,
          (SELECT COUNT(*) FROM dogs_referral_rewards) as total_rewarded_referrals,
          (SELECT COALESCE(SUM(dogs_balance), 0) FROM users) as circulating_dogs,
          (SELECT COALESCE(SUM(dogs_amount), 0) FROM dogs_withdrawals WHERE status = 'approved') as total_paid_dogs,
          (SELECT COUNT(*) FROM dogs_withdrawals WHERE status IN ('pending', 'processing')) as pending_count
      `)
    ]);

    const st = statsRes.rows[0] || {};
    res.json({
      settings,
      treasuryWalletAddress,
      treasuryDogs,
      hasTreasuryMnemonic: Boolean(process.env.TREASURY_MNEMONIC),
      stats: {
        totalCreditedDogs: parseFloat(st.total_credited_dogs || 0),
        totalRewardedReferrals: parseInt(st.total_rewarded_referrals || 0, 10),
        circulatingDogs: parseFloat(st.circulating_dogs || 0),
        totalPaidDogs: parseFloat(st.total_paid_dogs || 0),
        pendingCount: parseInt(st.pending_count || 0, 10),
      },
      withdrawals: withdrawalsRes.rows
    });
  } catch (err) {
    console.error('[DOGS Admin] /overview error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// POST /api/admin/dogs/settings
adminRouter.post('/settings', async (req, res) => {
  try {
    const current = await getDogsCampaignSettings();
    const updated = {
      ...current,
      active: req.body.active !== undefined ? Boolean(req.body.active) : current.active,
      auto_payout: req.body.auto_payout !== undefined ? Boolean(req.body.auto_payout) : (current.auto_payout !== false),
      reward_per_referral: req.body.reward_per_referral !== undefined ? Math.max(1, Number(req.body.reward_per_referral)) : current.reward_per_referral,
      min_withdrawal: req.body.min_withdrawal !== undefined ? Math.max(1, Number(req.body.min_withdrawal)) : current.min_withdrawal,
      wallet_min_withdrawal: req.body.wallet_min_withdrawal !== undefined ? Math.max(1, Number(req.body.wallet_min_withdrawal)) : (current.wallet_min_withdrawal ?? 100),
      first_min_withdrawal: req.body.first_min_withdrawal !== undefined ? Math.max(1, Number(req.body.first_min_withdrawal)) : (current.first_min_withdrawal ?? 100),
      subsequent_min_withdrawal: req.body.subsequent_min_withdrawal !== undefined ? Math.max(1, Number(req.body.subsequent_min_withdrawal)) : (current.subsequent_min_withdrawal ?? 250),
      normal_max_withdrawal: req.body.normal_max_withdrawal !== undefined ? Math.max(1, Number(req.body.normal_max_withdrawal)) : (current.normal_max_withdrawal ?? 2000),
      withdrawal_fee_percent: req.body.withdrawal_fee_percent !== undefined ? Math.max(0, Math.min(50, Number(req.body.withdrawal_fee_percent))) : (current.withdrawal_fee_percent ?? DOGS_WITHDRAWAL_FEE_PERCENT),
      daily_withdrawal_limit: req.body.daily_withdrawal_limit !== undefined ? Math.max(1, Number(req.body.daily_withdrawal_limit)) : (current.daily_withdrawal_limit ?? 1),
    };

    await pool.query(
      `INSERT INTO system_settings (key, value)
       VALUES ('dogs_campaign', $1::jsonb)
       ON CONFLICT (key) DO UPDATE SET value = $1::jsonb`,
      [JSON.stringify(updated)]
    );

    res.json({ success: true, settings: updated });
  } catch (err) {
    console.error('[DOGS Admin] /settings error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// POST /api/admin/dogs/withdrawals/:id/approve
adminRouter.post('/withdrawals/:id/approve', async (req, res) => {
  const { id } = req.params;
  const { tx_hash, auto_send } = req.body || {};

  try {
    const wRes = await pool.query('SELECT * FROM dogs_withdrawals WHERE id = $1', [id]);
    if (wRes.rows.length === 0) return res.status(404).json({ error: 'Withdrawal not found' });
    const w = wRes.rows[0];
    if (w.status !== 'pending') {
      return res.status(400).json({ error: `Withdrawal is already ${w.status}` });
    }

    let finalTxHash = tx_hash ? String(tx_hash).trim() : null;

    if (auto_send) {
      const sendRes = await sendDogsJetton(w.wallet_address, parseFloat(w.dogs_amount));
      if (!sendRes.success) {
        return res.status(400).json({ error: sendRes.error || 'Failed to send DOGS on-chain' });
      }
      finalTxHash = sendRes.txHash;
    }

    if (!finalTxHash) {
      return res.status(400).json({ error: 'Transaction hash is required (or use Send On-Chain)' });
    }

    const upd = await pool.query(
      `UPDATE dogs_withdrawals
       SET status = 'approved', tx_hash = $1, processed_at = NOW()
       WHERE id = $2 AND status = 'pending'
       RETURNING *`,
      [finalTxHash, id]
    );
    if (upd.rows.length === 0) return res.status(400).json({ error: 'Could not update withdrawal' });

    const userRes = await pool.query('SELECT username, first_name FROM users WHERE telegram_id = $1', [w.telegram_id]);
    const u = userRes.rows[0] || {};

    if (bot && !bot.isDummy && typeof bot.sendMessage === 'function') {
      const txLink = finalTxHash.startsWith('http') ? finalTxHash : `https://tonviewer.com/transaction/${finalTxHash}`;
      bot.sendMessage(
        w.telegram_id,
        `🐶 <b>DOGS Withdrawal Approved & Paid!</b>\n\n` +
        `🦴 <b>Amount:</b> <b>${parseFloat(w.dogs_amount)} DOGS</b>\n` +
        `🏦 <b>Wallet:</b> <code>${w.wallet_address}</code>\n` +
        `🔗 <a href="${txLink}">View Transaction</a>`,
        { parse_mode: 'HTML' }
      ).catch(() => {});
    }

    broadcastPayoutProof(bot, {
      type: 'DOGS Referral Campaign',
      amount: String(parseFloat(w.dogs_amount)),
      token: 'DOGS',
      wallet: w.wallet_address,
      tx_hash: finalTxHash,
      telegram_id: w.telegram_id,
      username: u.username,
      first_name: u.first_name
    }).catch(() => {});

    res.json({ success: true, withdrawal: upd.rows[0] });
  } catch (err) {
    console.error('[DOGS Admin] approve error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// POST /api/admin/dogs/withdrawals/:id/reject
adminRouter.post('/withdrawals/:id/reject', async (req, res) => {
  const { id } = req.params;
  const banUser = Boolean(req.body?.ban_user);
  const reason = (req.body?.rejection_reason || (banUser ? 'Permanently blocked for spam/bot activity.' : 'Withdrawal rejected by admin.')).trim();
  const shouldRefund = banUser ? false : req.body?.refund !== false;
  const client = await pool.connect();

  try {
    await client.query('BEGIN');
    const wRes = await client.query('SELECT * FROM dogs_withdrawals WHERE id = $1 FOR UPDATE', [id]);
    if (wRes.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Withdrawal not found' });
    }
    const w = wRes.rows[0];
    if (w.status !== 'pending') {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: `Withdrawal is already ${w.status}` });
    }

    await client.query(
      `UPDATE dogs_withdrawals SET status = 'rejected', rejection_reason = $1, processed_at = NOW() WHERE id = $2`,
      [reason, id]
    );
    if (banUser) {
      await client.query(
        `UPDATE users SET is_banned = TRUE, dogs_balance = 0 WHERE telegram_id = $1`,
        [w.telegram_id]
      );
    } else if (shouldRefund) {
      const refundAmt = parseFloat(w.gross_amount || w.dogs_amount || 0);
      await client.query(
        `UPDATE users SET dogs_balance = COALESCE(dogs_balance, 0) + $1 WHERE telegram_id = $2`,
        [refundAmt, w.telegram_id]
      );
    }

    await client.query('COMMIT');

    if (bot && !bot.isDummy && typeof bot.sendMessage === 'function') {
      const displayRefundAmt = parseFloat(w.gross_amount || w.dogs_amount || 0);
      bot.sendMessage(
        w.telegram_id,
        banUser
          ? `⛔ <b>Account Permanently Blocked</b>\n\nYour DOGS withdrawal of <b>${parseFloat(w.dogs_amount)} DOGS</b> was rejected and your account has been permanently banned.\n<b>Reason:</b> ${reason}`
          : `❌ <b>DOGS Withdrawal Rejected</b>\n\nYour withdrawal of <b>${displayRefundAmt} DOGS</b> was rejected${shouldRefund ? ` and <b>${displayRefundAmt} DOGS</b> has been refunded to your DOGS balance` : ' (no refund issued)'}.\n<b>Reason:</b> ${reason}`,
        { parse_mode: 'HTML' }
      ).catch(() => {});
    }

    res.json({ success: true, refunded: shouldRefund, banned: banUser });
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('[DOGS Admin] reject error:', err);
    res.status(500).json({ error: 'Internal server error' });
  } finally {
    client.release();
  }
});

// GET /api/admin/dogs/users/:telegram_id/referrals-audit
adminRouter.get('/users/:telegram_id(\\d+)/referrals-audit', async (req, res) => {
  const tidStr = String(req.params.telegram_id);
  try {
    const userRes = await pool.query(
      `SELECT u.telegram_id, u.username, u.first_name, u.created_at,
              u.dogs_balance, u.balance, u.gram_balance,
              u.total_referrals, u.valid_referrals, u.total_ads_watched,
              u.wallet_address, u.gram_wallet_address, u.is_banned, u.referrals_paused,
              COALESCE(u.is_trusted_dogs, FALSE) AS is_trusted_dogs,
              (SELECT COUNT(*)::int FROM user_tasks ut WHERE ut.telegram_id = u.telegram_id AND ut.status = 'approved') AS tasks_approved
       FROM users u
       WHERE u.telegram_id::text = $1`,
      [tidStr]
    );
    if (userRes.rows.length === 0) {
      return res.status(404).json({ error: 'User not found' });
    }
    const mainUser = userRes.rows[0];

    const refRes = await pool.query(
      `SELECT u.telegram_id, u.username, u.first_name,
              COALESCE(u.created_at, r.created_at) AS joined_at,
              COALESCE(u.dogs_balance, 0) AS dogs_balance,
              COALESCE(u.balance, 0) AS balance,
              COALESCE(u.gram_balance, 0) AS gram_balance,
              COALESCE(u.total_ads_watched, 0) AS total_ads_watched,
              u.wallet_address, u.gram_wallet_address,
              COALESCE(u.is_banned, FALSE) AS is_banned,
              COALESCE(r.reward_paid, FALSE) AS reward_paid,
              dr.dogs_amount AS dogs_credited_amount,
              dr.credited_at AS dogs_credited_at,
              (SELECT COUNT(*)::int FROM user_tasks ut WHERE ut.telegram_id = u.telegram_id AND ut.status = 'approved') AS tasks_approved,
              (SELECT COUNT(*)::int FROM user_tasks ut WHERE ut.telegram_id = u.telegram_id AND ut.status = 'pending') AS tasks_pending,
              (SELECT COUNT(*)::int FROM dogs_withdrawals dw WHERE dw.telegram_id = u.telegram_id AND dw.status IN ('approved', 'pending', 'processing')) AS dogs_withdrawals_count
       FROM users u
       LEFT JOIN referrals r ON r.referred_telegram_id = u.telegram_id
       LEFT JOIN dogs_referral_rewards dr ON dr.referred_telegram_id = u.telegram_id
       WHERE COALESCE(r.referrer_telegram_id::text, u.referred_by::text) = $1
         AND u.telegram_id::text <> $1
       ORDER BY COALESCE(u.created_at, r.created_at) DESC NULLS LAST
       LIMIT 200`,
      [tidStr]
    );

    const summaryRes = await pool.query(
      `WITH refs AS (
         SELECT u.telegram_id, u.username, u.wallet_address, u.gram_wallet_address,
                COALESCE(u.is_banned, FALSE) AS is_banned,
                COALESCE(r.reward_paid, FALSE) AS reward_paid,
                dr.id AS dogs_reward_id,
                (SELECT COUNT(*)::int FROM user_tasks ut WHERE ut.telegram_id = u.telegram_id AND ut.status = 'approved') AS tasks_approved
         FROM users u
         LEFT JOIN referrals r ON r.referred_telegram_id = u.telegram_id
         LEFT JOIN dogs_referral_rewards dr ON dr.referred_telegram_id = u.telegram_id
         WHERE COALESCE(r.referrer_telegram_id::text, u.referred_by::text) = $1
           AND u.telegram_id::text <> $1
       )
       SELECT
         COUNT(*)::int AS total_joined,
         COUNT(*) FILTER (WHERE dogs_reward_id IS NOT NULL)::int AS dogs_rewarded_count,
         COUNT(*) FILTER (WHERE tasks_approved >= 3 OR reward_paid = TRUE OR dogs_reward_id IS NOT NULL)::int AS valid_refs_count,
         COUNT(*) FILTER (WHERE tasks_approved = 0)::int AS zero_task_count,
         COUNT(*) FILTER (WHERE username IS NULL OR username = '')::int AS no_username_count,
         COUNT(*) FILTER (WHERE is_banned = TRUE)::int AS banned_refs_count
       FROM refs`,
      [tidStr]
    );

    // Check if any other accounts share this user's wallets
    const walletsToCheck = [mainUser.wallet_address, mainUser.gram_wallet_address]
      .filter((w) => w && String(w).trim().length > 5)
      .map((w) => String(w).trim().toLowerCase());

    let sharedWalletUsers = [];
    if (walletsToCheck.length > 0) {
      const swRes = await pool.query(
        `SELECT telegram_id, username, first_name, is_banned
         FROM users
         WHERE telegram_id::text <> $1
           AND (LOWER(COALESCE(wallet_address, '')) = ANY($2::text[])
             OR LOWER(COALESCE(gram_wallet_address, '')) = ANY($2::text[]))
         LIMIT 25`,
        [tidStr, walletsToCheck]
      );
      sharedWalletUsers = swRes.rows || [];
    }

    const walletFreq = new Map();
    for (const r of refRes.rows) {
      const w = (r.gram_wallet_address || r.wallet_address || '').trim().toLowerCase();
      if (w) walletFreq.set(w, (walletFreq.get(w) || 0) + 1);
    }

    const referrals = refRes.rows.map((r) => {
      const rw = (r.gram_wallet_address || r.wallet_address || '').trim().toLowerCase();
      const sharesWithReferrer = Boolean(rw && walletsToCheck.includes(rw));
      const sharesWithPeers = Boolean(rw && (walletFreq.get(rw) || 0) > 1);
      return {
        ...r,
        dogs_balance: parseFloat(r.dogs_balance || 0),
        balance: parseFloat(r.balance || 0),
        gram_balance: parseFloat(r.gram_balance || 0),
        dogs_credited_amount: r.dogs_credited_amount !== null ? parseFloat(r.dogs_credited_amount) : 0,
        shared_wallet: sharesWithReferrer || sharesWithPeers,
      };
    });

    res.json({
      user: {
        ...mainUser,
        dogs_balance: parseFloat(mainUser.dogs_balance || 0),
        balance: parseFloat(mainUser.balance || 0),
        gram_balance: parseFloat(mainUser.gram_balance || 0),
      },
      summary: summaryRes.rows[0] || {
        total_joined: 0,
        dogs_rewarded_count: 0,
        valid_refs_count: 0,
        zero_task_count: 0,
        no_username_count: 0,
        banned_refs_count: 0,
      },
      shared_wallet_users: sharedWalletUsers,
      referrals,
    });
  } catch (err) {
    console.error('[DOGS Admin] /referrals-audit error:', err);
    res.status(500).json({ error: 'Failed to load referral audit' });
  }
});

// GET /api/admin/dogs/users/lookup?q=...
adminRouter.get('/users/lookup', async (req, res) => {
  const q = String(req.query.q || '').trim().replace(/^@/, '');
  if (!q) return res.json({ users: [] });
  try {
    const isNum = /^\d+$/.test(q);
    const { rows } = await pool.query(
      `SELECT telegram_id, username, first_name,
              COALESCE(dogs_balance, 0) AS dogs_balance,
              COALESCE(balance, 0) AS balance,
              COALESCE(gram_balance, 0) AS gram_balance,
              COALESCE(total_ads_watched, 0) AS total_ads_watched,
              COALESCE(valid_referrals, 0) AS valid_referrals,
              COALESCE(total_referrals, 0) AS total_referrals,
              COALESCE(is_banned, FALSE) AS is_banned,
              COALESCE(is_trusted_dogs, FALSE) AS is_trusted_dogs,
              COALESCE(channels_v3_verified, FALSE) AS channels_v3_verified,
              gram_wallet_address, wallet_address, created_at
       FROM users
       WHERE ($1::boolean AND telegram_id::text = $2)
          OR username ILIKE $3
          OR first_name ILIKE $3
          OR wallet_address ILIKE $3
          OR gram_wallet_address ILIKE $3
       ORDER BY COALESCE(dogs_balance, 0) DESC, created_at DESC
       LIMIT 15`,
      [isNum, q, `%${q}%`]
    );
    res.json({
      users: rows.map(r => ({
        ...r,
        dogs_balance: parseFloat(r.dogs_balance || 0),
        balance: parseFloat(r.balance || 0),
        gram_balance: parseFloat(r.gram_balance || 0),
      }))
    });
  } catch (err) {
    console.error('[DOGS Admin] /users/lookup error:', err);
    res.status(500).json({ error: 'Lookup failed' });
  }
});

// POST /api/admin/dogs/users/:telegram_id/trust
// Marks a user as Trusted / Unsuspicious (or revokes trust) and clears flags on pending withdrawals.
adminRouter.post('/users/:telegram_id(\\d+)/trust', async (req, res) => {
  const tidStr = String(req.params.telegram_id);
  const trusted = req.body?.trusted !== undefined ? Boolean(req.body.trusted) : true;
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const userRes = await client.query(
      trusted
        ? `UPDATE users
           SET is_trusted_dogs = TRUE,
               is_banned = FALSE,
               referrals_paused = FALSE,
               channels_v3_verified = TRUE
           WHERE telegram_id::text = $1
           RETURNING telegram_id, username, first_name, is_trusted_dogs, is_banned, dogs_balance`
        : `UPDATE users
           SET is_trusted_dogs = FALSE
           WHERE telegram_id::text = $1
           RETURNING telegram_id, username, first_name, is_trusted_dogs, is_banned, dogs_balance`,
      [tidStr]
    );
    if (userRes.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'User not found' });
    }
    let clearedCount = 0;
    if (trusted) {
      const clr = await client.query(
        `UPDATE dogs_withdrawals
         SET is_flagged = FALSE, flag_reason = NULL
         WHERE telegram_id::text = $1 AND status = 'pending' AND is_flagged = TRUE
         RETURNING id`,
        [tidStr]
      );
      clearedCount = clr.rows.length;
    }
    await client.query('COMMIT');
    res.json({
      success: true,
      user: userRes.rows[0],
      cleared_pending_flags: clearedCount,
      message: trusted
        ? `Marked @${userRes.rows[0].username || tidStr} as Unsuspicious / Trusted (${clearedCount} pending flag(s) cleared)`
        : `Removed Trusted status for @${userRes.rows[0].username || tidStr}`
    });
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('[DOGS Admin] /trust error:', err);
    res.status(500).json({ error: 'Failed to update trust status' });
  } finally {
    client.release();
  }
});

// POST /api/admin/dogs/users/:telegram_id/adjust-balance
adminRouter.post('/users/:telegram_id(\\d+)/adjust-balance', async (req, res) => {
  const tidStr = String(req.params.telegram_id);
  const { action = 'add', amount } = req.body || {};
  const numAmount = Number(amount);
  if (!Number.isFinite(numAmount) || numAmount < 0) {
    return res.status(400).json({ error: 'Please provide a valid non-negative amount' });
  }
  if (!['add', 'deduct', 'set'].includes(action)) {
    return res.status(400).json({ error: 'Invalid action (expected add, deduct, or set)' });
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const uRes = await client.query(
      'SELECT telegram_id, username, dogs_balance FROM users WHERE telegram_id::text = $1 FOR UPDATE',
      [tidStr]
    );
    if (uRes.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'User not found' });
    }
    const prevBal = parseFloat(uRes.rows[0].dogs_balance || 0);
    let nextBal = prevBal;
    if (action === 'add') nextBal = prevBal + numAmount;
    else if (action === 'deduct') {
      if (numAmount > prevBal) {
        await client.query('ROLLBACK');
        return res.status(400).json({ error: `Cannot deduct ${numAmount} DOGS (user only has ${prevBal} DOGS)` });
      }
      nextBal = prevBal - numAmount;
    } else if (action === 'set') {
      nextBal = numAmount;
    }
    nextBal = parseFloat(nextBal.toFixed(4));

    await client.query('UPDATE users SET dogs_balance = $1 WHERE telegram_id::text = $2', [nextBal, tidStr]);
    await client.query('COMMIT');
    res.json({
      success: true,
      telegram_id: tidStr,
      previous_balance: prevBal,
      dogs_balance: nextBal,
      message: `Updated @${uRes.rows[0].username || tidStr} DOGS: ${prevBal} → ${nextBal} DOGS`
    });
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('[DOGS Admin] /adjust-balance error:', err);
    res.status(500).json({ error: 'Failed to adjust DOGS balance' });
  } finally {
    client.release();
  }
});

// POST /api/admin/dogs/withdrawals/bulk-reject-flagged
adminRouter.post('/withdrawals/bulk-reject-flagged', async (req, res) => {
  const { rejection_reason, refund = false, ban_users = true } = req.body || {};
  const reason = (rejection_reason && String(rejection_reason).trim()) || 'Flagged spam/bot activity — permanently blocked';
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const flaggedRes = await client.query(
      `SELECT id, telegram_id, dogs_amount, gross_amount
       FROM dogs_withdrawals
       WHERE status = 'pending' AND is_flagged = TRUE
       FOR UPDATE`
    );
    if (flaggedRes.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'No flagged pending withdrawals found.' });
    }
    for (const w of flaggedRes.rows) {
      await client.query(
        `UPDATE dogs_withdrawals SET status = 'rejected', rejection_reason = $1, processed_at = NOW() WHERE id = $2`,
        [reason, w.id]
      );
      if (ban_users) {
        await client.query(
          `UPDATE users SET is_banned = TRUE, dogs_balance = 0 WHERE telegram_id = $1`,
          [w.telegram_id]
        );
      } else if (refund) {
        const refundAmt = parseFloat(w.gross_amount || w.dogs_amount || 0);
        await client.query(
          `UPDATE users SET dogs_balance = COALESCE(dogs_balance, 0) + $1 WHERE telegram_id = $2`,
          [refundAmt, w.telegram_id]
        );
      }
    }
    await client.query('COMMIT');
    res.json({
      success: true,
      rejected_count: flaggedRes.rows.length,
      refunded: Boolean(!ban_users && refund),
      banned: Boolean(ban_users),
      message: ban_users
        ? `Permanently blocked & rejected ${flaggedRes.rows.length} flagged spam account(s)`
        : `Rejected ${flaggedRes.rows.length} flagged DOGS withdrawal(s)${refund ? ' (refunded)' : ' (no refund)'}`
    });
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('[DOGS Admin] /bulk-reject-flagged error:', err);
    res.status(500).json({ error: 'Bulk reject failed' });
  } finally {
    client.release();
  }
});

module.exports = {
  publicRouter,
  adminRouter,
  computeDailyDogsQuota,
  computeWalletDailyDogsQuota,
  computeUserDogsLimits,
  getCanonicalTonVariants,
  evaluateQuotaTimestamps,
};
