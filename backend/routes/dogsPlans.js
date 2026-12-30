const express = require('express');
const router = express.Router();
const https = require('https');
const { beginCell } = require('@ton/core');
const { pool } = require('../db');
const bot = require('../bot');
const { notifyAdmins } = require('../utils/adminNotify');
const { broadcastPlanPurchaseProof } = require('../utils/payoutChannel');
const {
  ADMIN_WALLET,
  ADMIN_WALLET_RAW,
  normalizeTonAddress,
  expandHashVariants,
  getActionHashes,
  getAllUsedTxHashes,
  isSenderOwnedByOtherUser,
} = require('../utils/tonDepositMatcher');

const GRAM_JETTON_MASTER_RAW = normalizeTonAddress('EQC47093oX5Xhb0xuk2lCr2RhS8rj-vul61u4W2UH5ORmG_O');
const COOLDOWN_MS = 24 * 60 * 60 * 1000;
const inFlightOps = new Set();

function buildCommentPayload(memo) {
  if (!memo) return null;
  try {
    return beginCell().storeUint(0, 32).storeStringTail(String(memo)).endCell().toBoc().toString('base64');
  } catch {
    return null;
  }
}

function acquireUserOpLock(op, tidStr) {
  const key = `${op}:${tidStr}`;
  if (inFlightOps.has(key)) return false;
  inFlightOps.add(key);
  return true;
}

function releaseUserOpLock(op, tidStr) {
  inFlightOps.delete(`${op}:${tidStr}`);
}

function extractCleanTxHash(rawInput) {
  if (!rawInput || typeof rawInput !== 'string') return null;
  let val = rawInput.trim().replace(/^['"]+|['"]+$/g, '');
  if (!val) return null;
  // Support pasting Tonviewer / Tonscan transaction URLs
  const urlMatch = val.match(/(?:transaction|tx)\/([A-Za-z0-9+/_=-]+)/i);
  if (urlMatch && urlMatch[1]) {
    val = urlMatch[1];
  }
  val = val.split('?')[0].split('#')[0].trim();
  return val || null;
}

const DOGS_PLANS_CATALOG = {
  free_500: {
    plan_key: 'free_500',
    name: 'Pup Starter Pack',
    subtitle: 'Free referral pack · Invite 10 valid friends to unlock +500 DOGS/day',
    description:
      'Invite 10 new active friends who complete at least 3 tasks. Once unlocked, claim +500 DOGS every 24h straight to your DOGS balance for 3 days (1,500 DOGS total).',
    badge: 'FREE · 10 VALID REFS',
    tier_tag: 'FREE PACK',
    image: '/plans/pup-starter.jpg',
    payment_type: 'free',
    price_gram: 0,
    required_valid_referrals: 10,
    daily_dogs: 500,
    validity_days: 3,
    max_claims: 3,
    total_dogs: 1500,
    is_visible: true,
    is_purchasable: true,
  },
  hound_1500: {
    plan_key: 'hound_1500',
    name: 'Legacy 0.5 GRAM Pack',
    subtitle: 'Discontinued pack · Existing holders can finish claiming remaining days',
    description:
      'This 0.5 GRAM pack is no longer available for purchase. Existing holders can continue claiming until their remaining days expire.',
    badge: 'LEGACY · HOLDER ONLY',
    tier_tag: 'LEGACY',
    image: '/plans/hound-boost.jpg',
    payment_type: 'wallet_gram',
    price_gram: 0.5,
    required_valid_referrals: 0,
    daily_dogs: 2000,
    validity_days: 5,
    max_claims: 5,
    total_dogs: 10000,
    is_visible: false,
    is_purchasable: false,
    is_legacy: true,
  },
  alpha_2500: {
    plan_key: 'alpha_2500',
    name: 'Alpha Pack',
    subtitle: 'Starter paid pack · 4,400 DOGS daily for 5 days via TON wallet',
    description:
      'Entry-level paid DOGS pack! Deposit 1.0 GRAM from your external TON wallet and claim +4,400 DOGS every 24h for 5 days (22,000 DOGS total).',
    badge: '1.0 GRAM · STARTER',
    tier_tag: 'STARTER',
    image: '/plans/alpha-pack.jpg',
    payment_type: 'wallet_gram',
    price_gram: 1.0,
    required_valid_referrals: 0,
    daily_dogs: 4400,
    validity_days: 5,
    max_claims: 5,
    total_dogs: 22000,
    one_time_only: true,
    is_visible: true,
    is_purchasable: true,
  },
  top_dog_5000: {
    plan_key: 'top_dog_5000',
    name: 'Top Dog Pack',
    subtitle: 'Most popular pack · 6,000 DOGS daily for 10 days via TON wallet',
    description:
      'Our most popular DOGS pack! Deposit 2.5 GRAM from your external TON wallet to unlock +6,000 DOGS every 24h for 10 days (60,000 DOGS total).',
    badge: '2.5 GRAM · MOST POPULAR',
    tier_tag: 'MOST POPULAR',
    image: '/plans/top-dog.jpg',
    payment_type: 'wallet_gram',
    price_gram: 2.5,
    required_valid_referrals: 0,
    daily_dogs: 6000,
    validity_days: 10,
    max_claims: 10,
    total_dogs: 60000,
    one_time_only: true,
    is_visible: true,
    is_purchasable: true,
  },
  titan_5g: {
    plan_key: 'titan_5g',
    name: 'Titan Pack',
    subtitle: 'High-yield pack · 13,000 DOGS daily for 10 days via TON wallet',
    description:
      'Step up your daily DOGS yield! Deposit 5.0 GRAM from your external TON wallet and claim +13,000 DOGS every 24h for 10 days (130,000 DOGS total).',
    badge: '5.0 GRAM · PRO TIER',
    tier_tag: 'PRO TIER',
    image: '/plans/hound-boost.jpg',
    payment_type: 'wallet_gram',
    price_gram: 5.0,
    required_valid_referrals: 0,
    daily_dogs: 13000,
    validity_days: 10,
    max_claims: 10,
    total_dogs: 130000,
    is_visible: true,
    is_purchasable: true,
  },
  legend_8g: {
    plan_key: 'legend_8g',
    name: 'Legend Pack',
    subtitle: 'VIP yield pack · 20,000 DOGS daily for 10 days via TON wallet',
    description:
      'Built for serious earners! Deposit 8.0 GRAM from your external TON wallet and claim +20,000 DOGS every 24h for 10 days (200,000 DOGS total).',
    badge: '8.0 GRAM · VIP TIER',
    tier_tag: 'VIP TIER',
    image: '/plans/alpha-pack.jpg',
    payment_type: 'wallet_gram',
    price_gram: 8.0,
    required_valid_referrals: 0,
    daily_dogs: 20000,
    validity_days: 10,
    max_claims: 10,
    total_dogs: 200000,
    is_visible: true,
    is_purchasable: true,
  },
  whale_10g: {
    plan_key: 'whale_10g',
    name: 'Whale King Pack',
    subtitle: 'High-yield pack · 30,000 DOGS daily for 10 days via TON wallet',
    description:
      'High-yield DOGS pack! Deposit 10.0 GRAM from your external TON wallet to unlock +30,000 DOGS every 24h for 10 days (300,000 DOGS total).',
    badge: '10.0 GRAM · BEST VALUE',
    tier_tag: 'BEST VALUE',
    image: '/plans/top-dog.jpg',
    payment_type: 'wallet_gram',
    price_gram: 10.0,
    required_valid_referrals: 0,
    daily_dogs: 30000,
    validity_days: 10,
    max_claims: 10,
    total_dogs: 300000,
    is_visible: true,
    is_purchasable: true,
  },
  exclusive_50g: {
    plan_key: 'exclusive_50g',
    name: 'Royal Sovereign 50G',
    subtitle: 'Ultra-Exclusive 2-Slot Miner · 150,000 DOGS daily for 10 days',
    description:
      'Strictly limited to 2 holders worldwide! Deposit 50.0 GRAM from your external TON wallet to unlock +150,000 DOGS every 24h for 10 days (1,500,000 DOGS total).',
    badge: '50 GRAM · 2 SLOTS ONLY',
    tier_tag: 'EXCLUSIVE · 2 SLOTS',
    image: '/plans/top-dog.jpg',
    payment_type: 'wallet_gram',
    price_gram: 50.0,
    required_valid_referrals: 0,
    daily_dogs: 150000,
    validity_days: 10,
    max_claims: 10,
    total_dogs: 1500000,
    max_global_slots: 2,
    is_exclusive: true,
    is_visible: true,
    is_purchasable: true,
  },
  apex_coming_soon: {
    plan_key: 'apex_coming_soon',
    name: 'Apex Pack',
    subtitle: 'High-tier VIP DOGS pack launching soon · Stay tuned!',
    description:
      'A next-level DOGS earning pack is arriving soon with boosted daily payouts and exclusive perks.',
    badge: 'COMING SOON',
    tier_tag: 'COMING SOON',
    image: '/plans/apex-coming-soon.jpg',
    payment_type: 'coming_soon',
    price_gram: null,
    required_valid_referrals: 0,
    daily_dogs: null,
    validity_days: null,
    max_claims: null,
    total_dogs: null,
    is_visible: true,
    is_purchasable: false,
    coming_soon: true,
  },
  // Legacy 0.2 GRAM pack: hidden from catalog & blocked from new purchases,
  // kept only for existing buyers who still have remaining days to claim.
  pro_1500: {
    plan_key: 'pro_1500',
    name: 'Legacy 0.2 GRAM Pack',
    subtitle: 'Discontinued pack · Existing holders can finish claiming remaining days',
    description:
      'This legacy 0.2 GRAM pack is no longer available for purchase. Existing holders can continue claiming until their remaining days expire.',
    badge: 'LEGACY · HOLDER ONLY',
    tier_tag: 'LEGACY',
    image: '/plans/hound-boost.jpg',
    payment_type: 'wallet_gram',
    price_gram: 0.2,
    required_valid_referrals: 0,
    daily_dogs: 800,
    validity_days: 5,
    max_claims: 5,
    total_dogs: 4000,
    is_visible: false,
    is_purchasable: false,
    is_legacy: true,
  },
};

const VISIBLE_CATALOG_KEYS = [
  'exclusive_50g',
  'whale_10g',
  'legend_8g',
  'titan_5g',
  'top_dog_5000',
  'alpha_2500',
  'free_500',
  'apex_coming_soon',
];

function httpGetJson(url, headers = {}) {
  return new Promise((resolve) => {
    const req = https.get(url, { headers: { 'User-Agent': 'Tasky-Backend/1.0', ...headers } }, (res) => {
      let body = '';
      res.on('data', (c) => (body += c));
      res.on('end', () => {
        try {
          resolve({ status: res.statusCode, json: JSON.parse(body) });
        } catch {
          resolve({ status: res.statusCode, json: null });
        }
      });
    });
    req.setTimeout(9000, () => {
      req.destroy();
      resolve({ status: 408, json: null });
    });
    req.on('error', () => resolve({ status: 0, json: null }));
  });
}

async function fetchTonEvents(limit = 50) {
  const headers = process.env.TONAPI_KEY ? { Authorization: `Bearer ${process.env.TONAPI_KEY}` } : {};
  const url = `https://tonapi.io/v2/accounts/${encodeURIComponent(ADMIN_WALLET)}/events?limit=${limit}`;
  const { status, json } = await httpGetJson(url, headers);
  if (json && Array.isArray(json.events)) {
    return json.events;
  }
  if (status && status !== 200) {
    console.warn(`[DOGS Plans] TonAPI /events returned HTTP ${status}, trying Toncenter fallback...`);
  }
  return await fetchToncenterEvents(limit);
}

async function fetchTonEventById(txHash) {
  if (!txHash) return null;
  const headers = process.env.TONAPI_KEY ? { Authorization: `Bearer ${process.env.TONAPI_KEY}` } : {};
  const variants = expandHashVariants(txHash).filter((v) => /^[0-9a-f]{64}$/i.test(v));
  for (const h of variants) {
    const url = `https://tonapi.io/v2/events/${encodeURIComponent(h)}`;
    const { json } = await httpGetJson(url, headers);
    if (json && json.event_id && Array.isArray(json.actions)) {
      return json;
    }
  }
  return null;
}

async function fetchToncenterEvents(limit = 30) {
  const url = `https://toncenter.com/api/v2/getTransactions?address=${encodeURIComponent(ADMIN_WALLET)}&limit=${Math.min(40, limit)}`;
  const { json } = await httpGetJson(url);
  if (!json?.ok || !Array.isArray(json.result)) return [];

  const events = [];
  for (const tx of json.result) {
    const msg = tx?.in_msg;
    if (!msg || !msg.destination) continue;
    const txHash = tx?.transaction_id?.hash || '';
    const amountStr = String(msg.value || '0');
    const comment = typeof msg.message === 'string' ? msg.message : '';
    events.push({
      event_id: txHash,
      timestamp: Number(tx.utime || 0),
      in_progress: false,
      is_scam: false,
      actions: [
        {
          type: 'TonTransfer',
          status: 'ok',
          base_transactions: txHash ? [txHash] : [],
          TonTransfer: {
            sender: { address: msg.source || '' },
            recipient: { address: msg.destination || '' },
            amount: amountStr,
            comment,
          },
        },
      ],
    });
  }
  return events;
}

function sendAdminNotice(msg, extraOpts = {}) {
  notifyAdmins(msg, extraOpts).catch(() => {});
}

/**
 * Inspects a TonAPI action for an incoming external wallet payment of >= minAmount (TON or GRAM Jetton)
 * directed strictly to ADMIN_WALLET_RAW. Supports self-transfers (sender === ADMIN_WALLET_RAW === recipient)
 * when explicitly tagged with a valid DPLAN_ memo or explicit unused tx_hash.
 */
function parseIncomingWalletPlanPayment(action, minAmount = 0.195) {
  if (!action || (action.status && action.status !== 'ok')) return null;

  // 1. Native TON transfer (0.2 TON/GRAM sent via Tonkeeper / TonConnect to ADMIN_WALLET)
  if (action.type === 'TonTransfer' && action.TonTransfer) {
    const t = action.TonTransfer;
    const recipientRaw = normalizeTonAddress(t.recipient?.address || t.recipient?.user_friendly);
    const senderRaw = normalizeTonAddress(t.sender?.address || t.sender?.user_friendly);
    if (!ADMIN_WALLET_RAW || recipientRaw !== ADMIN_WALLET_RAW) return null;

    let amount = 0;
    try {
      amount = Number(BigInt(t.amount || 0)) / 1e9;
    } catch {
      return null;
    }
    if (!Number.isFinite(amount) || amount < minAmount) return null;

    return {
      amount,
      comment: (t.comment || '').trim(),
      senderRaw,
      isSelfTransfer: Boolean(senderRaw && senderRaw === ADMIN_WALLET_RAW),
      token: 'TON/GRAM',
    };
  }

  // 2. GRAM Jetton transfer (0.2 GRAM Jetton sent to ADMIN_WALLET)
  if (action.type === 'JettonTransfer' && action.JettonTransfer) {
    const jt = action.JettonTransfer;
    const recipientRaw = normalizeTonAddress(jt.recipient?.address || jt.recipient?.user_friendly);
    const senderRaw = normalizeTonAddress(jt.sender?.address || jt.sender?.user_friendly);
    if (!ADMIN_WALLET_RAW || recipientRaw !== ADMIN_WALLET_RAW) return null;

    if (jt.jetton?.is_scam || jt.jetton?.verification === 'blacklist') return null;
    const symbol = String(jt.jetton?.symbol || '').toUpperCase();
    const jettonRaw = normalizeTonAddress(jt.jetton?.address);
    const isGramJetton = symbol === 'GRAM' || (GRAM_JETTON_MASTER_RAW && jettonRaw === GRAM_JETTON_MASTER_RAW);
    if (!isGramJetton) return null;

    const decimals = Number.isFinite(Number(jt.jetton?.decimals)) ? Number(jt.jetton.decimals) : 9;
    let amount = 0;
    try {
      amount = Number(BigInt(jt.amount || 0)) / Math.pow(10, decimals);
    } catch {
      return null;
    }
    if (!Number.isFinite(amount) || amount < minAmount) return null;

    return {
      amount,
      comment: (jt.comment || '').trim(),
      senderRaw,
      isSelfTransfer: Boolean(senderRaw && senderRaw === ADMIN_WALLET_RAW),
      token: 'GRAM',
    };
  }

  return null;
}

function enrichPlanRow(plan, nowMs = Date.now()) {
  const claimsMade = parseInt(plan.claims_made || 0, 10);
  const maxClaims = parseInt(plan.max_claims || plan.validity_days || 3, 10);
  const expiresMs = new Date(plan.expires_at).getTime();
  const isCompleted = claimsMade >= maxClaims || plan.status === 'completed';
  const isExpired = !isCompleted && (nowMs >= expiresMs || plan.status === 'expired');
  const isActive = !isCompleted && !isExpired && plan.status === 'active';

  let canClaim = false;
  let nextClaimAt = null;
  let secondsUntilNextClaim = 0;

  if (isActive) {
    if (!plan.last_claimed_at) {
      canClaim = true;
    } else {
      const nextMs = new Date(plan.last_claimed_at).getTime() + COOLDOWN_MS;
      if (nowMs >= nextMs) {
        canClaim = true;
      } else {
        // Also ensure nextClaimAt doesn't imply availability past expiry
        if (nextMs < expiresMs) {
          nextClaimAt = new Date(nextMs).toISOString();
          secondsUntilNextClaim = Math.max(0, Math.ceil((nextMs - nowMs) / 1000));
        }
      }
    }
  }

  const catalogSpec = DOGS_PLANS_CATALOG[plan.plan_key] || {};
  return {
    ...plan,
    image: catalogSpec.image || '/plans/hound-boost.jpg',
    is_legacy: Boolean(catalogSpec.is_legacy),
    daily_dogs: parseFloat(plan.daily_dogs || 0),
    total_claimed_dogs: parseFloat(plan.total_claimed_dogs || 0),
    paid_gram: parseFloat(plan.paid_gram || 0),
    claims_made: claimsMade,
    max_claims: maxClaims,
    claims_remaining: Math.max(0, maxClaims - claimsMade),
    is_completed: isCompleted,
    is_expired: isExpired,
    is_active: isActive,
    can_claim: canClaim,
    next_claim_at: nextClaimAt,
    seconds_until_next_claim: secondsUntilNextClaim,
    seconds_until_expiry: isActive ? Math.max(0, Math.ceil((expiresMs - nowMs) / 1000)) : 0,
  };
}

async function getFreePlanRefSince(db) {
  const existing = await db.query(
    `SELECT value->>'free_plan_ref_since' AS since FROM system_settings WHERE key = 'dogs_plans_config' LIMIT 1`
  );
  if (existing.rows[0]?.since) {
    return existing.rows[0].since;
  }

  await db.query(
    `INSERT INTO system_settings (key, value)
     VALUES ('dogs_plans_config', jsonb_build_object('free_plan_ref_since', NOW()))
     ON CONFLICT (key) DO NOTHING`
  );
  const created = await db.query(
    `SELECT value->>'free_plan_ref_since' AS since FROM system_settings WHERE key = 'dogs_plans_config' LIMIT 1`
  );
  return created.rows[0]?.since || new Date().toISOString();
}

/**
 * Counts referrals who became newly valid/activated on or after the Free Plan launch cutoff:
 * - Either earned a DOGS referral activation (dogs_referral_rewards.credited_at >= refSince), OR
 * - Joined on/after refSince and completed >= 3 approved tasks / reward_paid.
 * Any referral already valid/rewarded before launch is strictly excluded.
 */
async function countNewValidReferralsSince(db, tidStr, refSince) {
  const res = await db.query(
    `SELECT COUNT(DISTINCT u.telegram_id)::int AS cnt
     FROM users u
     LEFT JOIN referrals r ON r.referred_telegram_id = u.telegram_id
     WHERE COALESCE(r.referrer_telegram_id::text, u.referred_by::text) = $1
       AND u.telegram_id::text <> $1
       AND COALESCE(u.is_banned, FALSE) = FALSE
       AND (
         EXISTS (
           SELECT 1 FROM dogs_referral_rewards dr
           WHERE dr.referred_telegram_id = u.telegram_id
             AND dr.credited_at >= $2::timestamptz
         )
         OR (
           LEAST(COALESCE(r.created_at::timestamptz, u.created_at::timestamptz), COALESCE(u.created_at::timestamptz, r.created_at::timestamptz)) >= $2::timestamptz
           AND (
             COALESCE(r.reward_paid, FALSE) = TRUE
             OR (
               SELECT COUNT(*) FROM user_tasks ut
               WHERE ut.telegram_id = u.telegram_id AND ut.status = 'approved'
             ) >= 3
           )
         )
       )`,
    [tidStr, refSince]
  );
  return parseInt(res.rows[0]?.cnt || 0, 10);
}

async function expireStalePlans(db, tidStr) {
  await db.query(
    `UPDATE user_dogs_plans
     SET status = CASE WHEN claims_made >= max_claims THEN 'completed' ELSE 'expired' END
     WHERE telegram_id::text = $1
       AND status = 'active'
       AND (expires_at <= NOW() OR claims_made >= max_claims)`,
    [tidStr]
  );
}

// GET /api/dogs/plans/overview/:telegram_id
router.get('/overview/:telegram_id(\\d+)', async (req, res) => {
  const tidStr = String(req.params.telegram_id);
  try {
    await expireStalePlans(pool, tidStr);
    const refSince = await getFreePlanRefSince(pool);

    const [userRes, activeValidReferrals, plansRes, invoiceRes] = await Promise.all([
      pool.query(
        'SELECT telegram_id, dogs_balance, referral_code, wallet_address, gram_wallet_address FROM users WHERE telegram_id::text = $1',
        [tidStr]
      ),
      countNewValidReferralsSince(pool, tidStr, refSince),
      pool.query(
        `SELECT * FROM user_dogs_plans WHERE telegram_id::text = $1 ORDER BY activated_at DESC`,
        [tidStr]
      ),
      pool.query(
        `SELECT * FROM dogs_plan_invoices WHERE telegram_id::text = $1 AND status = 'pending_payment' AND plan_key NOT IN ('pro_1500', 'hound_1500') ORDER BY created_at DESC LIMIT 1`,
        [tidStr]
      ),
    ]);

    if (userRes.rows.length === 0) {
      return res.status(404).json({ error: 'User not found' });
    }

    const user = userRes.rows[0];
    const nowMs = Date.now();
    const enrichedPlans = plansRes.rows.map((p) => enrichPlanRow(p, nowMs));
    const freePlanUsed = enrichedPlans.some((p) => p.plan_key === 'free_500');
    const hasBought1G = enrichedPlans.some((p) => p.plan_key === 'alpha_2500');
    const hasBought25G = enrichedPlans.some((p) => p.plan_key === 'top_dog_5000');
    const hide1G = hasBought1G || hasBought25G;
    const hide25G = hasBought25G;
    const hasActivePaidPlan = enrichedPlans.some((p) => p.plan_key !== 'free_500' && p.is_active);

    const slotCountsRes = await pool.query(
      `SELECT plan_key, COUNT(*)::int AS cnt FROM user_dogs_plans WHERE plan_key = 'exclusive_50g' GROUP BY plan_key`
    );
    const slotMap = {};
    for (const r of slotCountsRes.rows) slotMap[r.plan_key] = r.cnt;

    res.json({
      success: true,
      server_now: new Date(nowMs).toISOString(),
      catalog: VISIBLE_CATALOG_KEYS
        .filter((k) => {
          if (k === 'free_500' && freePlanUsed) return false;
          if (k === 'alpha_2500' && hide1G) return false;
          if (k === 'top_dog_5000' && hide25G) return false;
          return true;
        })
        .map((k) => {
          const item = { ...DOGS_PLANS_CATALOG[k] };
          if (item.max_global_slots) {
            const used = slotMap[item.plan_key] || 0;
            const remaining = Math.max(0, item.max_global_slots - used);
            item.slots_used = used;
            item.slots_remaining = remaining;
            item.is_purchasable = remaining > 0;
          }
          return item;
        }),
      active_valid_referrals: activeValidReferrals,
      free_plan_ref_since: refSince,
      dogs_balance: parseFloat(user.dogs_balance || 0),
      referral_code: user.referral_code || tidStr,
      admin_wallet: ADMIN_WALLET,
      free_plan_used: freePlanUsed,
      has_active_paid_plan: hasActivePaidPlan,
      plans: enrichedPlans,
      pending_invoice: invoiceRes.rows[0]
        ? {
            ...invoiceRes.rows[0],
            price_gram: parseFloat(invoiceRes.rows[0].price_gram),
            admin_wallet: ADMIN_WALLET,
            tonconnect_payload: buildCommentPayload(invoiceRes.rows[0].memo),
          }
        : null,
    });
  } catch (err) {
    console.error('[DOGS Plans] /overview error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// POST /api/dogs/plans/activate-free
router.post('/activate-free', async (req, res) => {
  const { telegram_id } = req.body || {};
  if (!telegram_id) return res.status(400).json({ error: 'telegram_id is required' });

  const { requireTelegramWebApp } = require('../utils/telegramAuth');
  const tgAuth = requireTelegramWebApp(req, res, telegram_id);
  if (!tgAuth.ok) return;

  const tidStr = String(telegram_id);
  if (!acquireUserOpLock('activate_free', tidStr)) {
    return res.status(429).json({ error: 'Activation already in progress. Please wait.' });
  }

  const spec = DOGS_PLANS_CATALOG.free_500;
  const client = await pool.connect();

  try {
    await client.query('BEGIN');

    const userRes = await client.query(
      'SELECT telegram_id, username, first_name, is_banned FROM users WHERE telegram_id::text = $1 FOR UPDATE',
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

    const existingFree = await client.query(
      `SELECT id FROM user_dogs_plans WHERE telegram_id::text = $1 AND plan_key = 'free_500'`,
      [tidStr]
    );
    if (existingFree.rows.length > 0) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'Free Starter 500 Plan has already been activated on your account.' });
    }

    const refSince = await getFreePlanRefSince(client);
    const activeValidReferrals = await countNewValidReferralsSince(client, tidStr, refSince);

    if (activeValidReferrals < spec.required_valid_referrals) {
      await client.query('ROLLBACK');
      return res.status(400).json({
        error: `Requires ${spec.required_valid_referrals} new active valid referrals since plan launch (you have ${activeValidReferrals}/${spec.required_valid_referrals}).`,
        active_valid_referrals: activeValidReferrals,
        required_valid_referrals: spec.required_valid_referrals,
      });
    }

    const ins = await client.query(
      `INSERT INTO user_dogs_plans
         (telegram_id, plan_key, plan_name, daily_dogs, validity_days, max_claims, claims_made, total_claimed_dogs, payment_method, paid_gram, activated_at, expires_at, status)
       VALUES
         ($1, $2, $3, $4, $5, $6, 0, 0, 'free_referrals', 0, NOW(), NOW() + make_interval(days => $5::int), 'active')
       RETURNING *`,
      [tidStr, spec.plan_key, spec.name, spec.daily_dogs, spec.validity_days, spec.max_claims]
    );

    await client.query('COMMIT');

    const freeUserLabel = user.username ? `@${user.username}` : (user.first_name || tidStr);
    sendAdminNotice(
      `🆓 <b>FREE STARTER 500 DOGS PLAN ACTIVATED!</b>\n\n` +
        `👤 <b>User:</b> ${freeUserLabel} (<code>${tidStr}</code>)\n` +
        `👥 <b>Active Valid Refs:</b> ${activeValidReferrals}/${spec.required_valid_referrals}\n` +
        `📈 <b>Yield:</b> ${spec.daily_dogs} DOGS/day × ${spec.validity_days} days (${spec.total_dogs} DOGS total)`
    );

    broadcastPlanPurchaseProof(bot, {
      plan_key: spec.plan_key,
      plan_name: spec.name,
      daily_dogs: spec.daily_dogs,
      validity_days: spec.validity_days,
      total_dogs: spec.total_dogs,
      paid_gram: 0,
      payment_method: 'free_referrals',
      tx_hash: null,
      username: user.username,
      first_name: user.first_name,
      telegram_id: tidStr,
    }).catch(() => {});

    res.json({
      success: true,
      message: `${spec.name} activated! Claim +${spec.daily_dogs} DOGS daily for ${spec.validity_days} days.`,
      plan: enrichPlanRow(ins.rows[0]),
    });
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    if (err?.code === '23505') {
      return res.status(400).json({ error: 'Free Starter 500 Plan has already been activated on your account.' });
    }
    console.error('[DOGS Plans] /activate-free error:', err);
    res.status(500).json({ error: 'Internal server error' });
  } finally {
    client.release();
    releaseUserOpLock('activate_free', tidStr);
  }
});

// POST /api/dogs/plans/create-invoice
// External TON wallet only — NEVER uses in-game gram_balance!
router.post('/create-invoice', async (req, res) => {
  const { telegram_id, plan_key } = req.body || {};
  if (!telegram_id) return res.status(400).json({ error: 'telegram_id is required' });

  const tidStr = String(telegram_id);
  const requestedKey = String(plan_key || 'alpha_2500').trim();
  const spec = DOGS_PLANS_CATALOG[requestedKey];

  if (!spec || !spec.is_purchasable || spec.payment_type !== 'wallet_gram') {
    return res.status(400).json({
      error:
        requestedKey === 'pro_1500' || requestedKey === 'hound_1500'
          ? 'This legacy pack has been discontinued. Paid plans now start from 1.0 GRAM.'
          : 'Selected DOGS pack is not available for purchase.',
    });
  }

  try {
    await expireStalePlans(pool, tidStr);

    if (spec.max_global_slots) {
      const slotRes = await pool.query(
        `SELECT COUNT(*)::int AS cnt FROM user_dogs_plans WHERE plan_key = $1`,
        [spec.plan_key]
      );
      if ((slotRes.rows[0]?.cnt || 0) >= spec.max_global_slots) {
        return res.status(400).json({
          error: `Sold out! All ${spec.max_global_slots} exclusive slots for ${spec.name} have been claimed.`,
        });
      }
    }

    if (spec.one_time_only) {
      const checkKeys = spec.plan_key === 'alpha_2500' ? ['alpha_2500', 'top_dog_5000'] : [spec.plan_key];
      const priorPurchase = await pool.query(
        `SELECT id FROM user_dogs_plans WHERE telegram_id::text = $1 AND plan_key = ANY($2) LIMIT 1`,
        [tidStr, checkKeys]
      );
      if (priorPurchase.rows.length > 0) {
        return res.status(400).json({
          error: `${spec.name} (${spec.price_gram} GRAM) is no longer available for your account. Upgrade to 5G, 8G, 10G, or 50G for unlimited renewals!`,
          one_time_limit_reached: true,
        });
      }
    }

    const activePaid = await pool.query(
      `SELECT id FROM user_dogs_plans
       WHERE telegram_id::text = $1 AND plan_key = $2 AND status = 'active' AND expires_at > NOW() AND claims_made < max_claims`,
      [tidStr, spec.plan_key]
    );
    if (activePaid.rows.length > 0) {
      return res.status(400).json({
        error: `You already have an active ${spec.name}. Complete or let it expire before renewing.`,
      });
    }

    const existingInv = await pool.query(
      `SELECT * FROM dogs_plan_invoices WHERE telegram_id::text = $1 AND plan_key = $2 AND status = 'pending_payment' ORDER BY created_at DESC LIMIT 1`,
      [tidStr, spec.plan_key]
    );
    if (existingInv.rows.length > 0) {
      return res.json({
        success: true,
        invoice: {
          ...existingInv.rows[0],
          price_gram: parseFloat(existingInv.rows[0].price_gram),
          admin_wallet: ADMIN_WALLET,
          tonconnect_payload: buildCommentPayload(existingInv.rows[0].memo),
        },
      });
    }

    const memo = `DPLAN_${tidStr}_${Math.random().toString(36).substring(2, 7).toUpperCase()}`;
    const invRes = await pool.query(
      `INSERT INTO dogs_plan_invoices (telegram_id, plan_key, price_gram, memo, status)
       VALUES ($1, $2, $3, $4, 'pending_payment')
       RETURNING *`,
      [tidStr, spec.plan_key, spec.price_gram, memo]
    );

    res.json({
      success: true,
      invoice: {
        ...invRes.rows[0],
        price_gram: parseFloat(invRes.rows[0].price_gram),
        admin_wallet: ADMIN_WALLET,
        tonconnect_payload: buildCommentPayload(invRes.rows[0].memo),
      },
    });
  } catch (err) {
    console.error('[DOGS Plans] /create-invoice error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// Helper: atomically mark invoice paid + activate Paid DOGS Plan + notify user & admin
async function activatePaidPlanFromTx({ invoice, user, matchedTx }) {
  const spec = DOGS_PLANS_CATALOG[invoice.plan_key];
  if (!spec || spec.payment_type !== 'wallet_gram' || spec.is_legacy) {
    return { discontinued: true };
  }
  const tidStr = String(invoice.telegram_id);
  const client = await pool.connect();

  try {
    await client.query('BEGIN');

    const lockedInv = await client.query(
      'SELECT * FROM dogs_plan_invoices WHERE id = $1 FOR UPDATE',
      [invoice.id]
    );
    if (!lockedInv.rows[0] || lockedInv.rows[0].status === 'paid') {
      await client.query('ROLLBACK');
      const existingPlan = await pool.query(
        'SELECT * FROM user_dogs_plans WHERE telegram_id::text = $1 AND tx_hash = $2 LIMIT 1',
        [tidStr, lockedInv.rows[0]?.tx_hash || matchedTx.eventId]
      );
      return { alreadyPaid: true, plan: existingPlan.rows[0] || null };
    }

    if (spec.max_global_slots) {
      await client.query(`SELECT pg_advisory_xact_lock(505050)`);
      const slotRes = await client.query(
        `SELECT COUNT(*)::int AS cnt FROM user_dogs_plans WHERE plan_key = $1`,
        [spec.plan_key]
      );
      if ((slotRes.rows[0]?.cnt || 0) >= spec.max_global_slots) {
        await client.query('ROLLBACK');
        return { soldOut: true };
      }
    }

    const activePaid = await client.query(
      `SELECT id FROM user_dogs_plans
       WHERE telegram_id::text = $1 AND plan_key = $2 AND status = 'active' AND expires_at > NOW() AND claims_made < max_claims FOR UPDATE`,
      [tidStr, spec.plan_key]
    );
    if (activePaid.rows.length > 0) {
      await client.query('ROLLBACK');
      return { alreadyActive: true };
    }

    const hashDup = await client.query(
      `SELECT 1 FROM user_dogs_plans WHERE LOWER(tx_hash) = LOWER($1)
       UNION ALL
       SELECT 1 FROM gram_deposits WHERE LOWER(tx_hash) = LOWER($1)
       LIMIT 1`,
      [matchedTx.eventId]
    );
    if (hashDup.rows.length > 0) {
      await client.query('ROLLBACK');
      return { duplicateTx: true };
    }

    await client.query(
      `UPDATE dogs_plan_invoices SET status = 'paid', tx_hash = $1, paid_at = NOW() WHERE id = $2`,
      [matchedTx.eventId, invoice.id]
    );

    const planRes = await client.query(
      `INSERT INTO user_dogs_plans
         (telegram_id, plan_key, plan_name, daily_dogs, validity_days, max_claims, claims_made, total_claimed_dogs, payment_method, paid_gram, tx_hash, activated_at, expires_at, status)
       VALUES
         ($1, $2, $3, $4, $5, $6, 0, 0, 'wallet_gram', $7, $8, NOW(), NOW() + make_interval(days => $5::int), 'active')
       RETURNING *`,
      [
        tidStr,
        spec.plan_key,
        spec.name,
        spec.daily_dogs,
        spec.validity_days,
        spec.max_claims,
        spec.price_gram,
        matchedTx.eventId,
      ]
    );

    await client.query('COMMIT');

    const displayName = user?.username ? `@${user.username}` : user?.first_name || tidStr;
    const txUrl = `https://tonviewer.com/transaction/${matchedTx.eventId}`;
    sendAdminNotice(
      `👑 <b>${spec.name.toUpperCase()} PURCHASED (ON-CHAIN)!</b>\n\n` +
        `👤 <b>User:</b> ${displayName} (<code>${tidStr}</code>)\n` +
        `💎 <b>Paid:</b> ${matchedTx.amount.toFixed(3)} ${matchedTx.token} (External Wallet)\n` +
        `📈 <b>Yield:</b> ${spec.daily_dogs} DOGS/day × ${spec.validity_days} days (${spec.total_dogs} DOGS total)\n` +
        `🔗 <b>TX:</b> <code>${matchedTx.eventId}</code>`,
      {
        reply_markup: {
          inline_keyboard: [[{ text: '🔍 View TX on Tonviewer', url: txUrl }]],
        },
      }
    );

    broadcastPlanPurchaseProof(bot, {
      plan_key: spec.plan_key,
      plan_name: spec.name,
      daily_dogs: spec.daily_dogs,
      validity_days: spec.validity_days,
      total_dogs: spec.total_dogs,
      paid_gram: matchedTx.amount || spec.price_gram,
      payment_method: 'wallet_gram',
      tx_hash: matchedTx.eventId,
      username: user?.username,
      first_name: user?.first_name,
      telegram_id: tidStr,
    }).catch(() => {});

    if (bot && !bot.isDummy && typeof bot.sendMessage === 'function') {
      bot
        .sendMessage(
          tidStr,
          `👑 <b>${spec.name} Activated!</b>\n\n` +
            `Your external wallet payment of <b>${matchedTx.amount.toFixed(3)} ${matchedTx.token}</b> has been verified on-chain.\n` +
            `🎁 Open <b>DOGS Plans</b> in Tasky to claim <b>+${spec.daily_dogs} DOGS/day</b> for <b>${spec.validity_days} days</b>!`,
          { parse_mode: 'HTML' }
        )
        .catch(() => {});
    }

    return { alreadyPaid: false, plan: planRes.rows[0] };
  } catch (dbErr) {
    await client.query('ROLLBACK').catch(() => {});
    throw dbErr;
  } finally {
    client.release();
  }
}

// Background auto-activator called by depositWatcher for confirmed DPLAN_ payments even if user closed Mini App
async function processPendingPlanPayments(events = []) {
  if (!Array.isArray(events) || events.length === 0) return 0;

  try {
    const [pendingRes, usedHashes] = await Promise.all([
      pool.query(
        `SELECT i.*, u.username, u.first_name
         FROM dogs_plan_invoices i
         LEFT JOIN users u ON u.telegram_id::text = i.telegram_id::text
         WHERE i.status = 'pending_payment'`
      ),
      getAllUsedTxHashes(pool),
    ]);

    if (pendingRes.rows.length === 0) return 0;

    let activated = 0;
    for (const invoice of pendingRes.rows) {
      const invSpec = DOGS_PLANS_CATALOG[invoice.plan_key];
      if (!invSpec || !invSpec.is_purchasable || invSpec.is_legacy) continue;
      const targetMemo = String(invoice.memo || '').trim().toUpperCase();
      if (!targetMemo) continue;
      const minAccepted = Math.max(0.01, parseFloat(invoice.price_gram || invSpec.price_gram) - 0.005);

      let matchedTx = null;
      for (const ev of events) {
        if (ev.in_progress || ev.is_scam) continue;
        const eventId = String(ev.event_id || '').trim();
        if (!eventId || expandHashVariants(eventId).some((v) => usedHashes.has(v))) continue;

        for (const action of ev.actions || []) {
          const hashes = getActionHashes(ev, action);
          if (hashes.some((h) => usedHashes.has(h))) continue;

          const parsed = parseIncomingWalletPlanPayment(action, minAccepted);
          if (!parsed) continue;
          if (parsed.comment.toUpperCase().includes(targetMemo)) {
            matchedTx = { eventId, amount: parsed.amount, token: parsed.token };
            break;
          }
        }
        if (matchedTx) break;
      }

      if (matchedTx) {
        try {
          const res = await activatePaidPlanFromTx({
            invoice,
            user: { username: invoice.username, first_name: invoice.first_name },
            matchedTx,
          });
          if (res?.plan && !res.alreadyPaid) {
            usedHashes.add(matchedTx.eventId.toLowerCase());
            activated++;
          }
        } catch (err) {
          console.warn('[DOGS Plans] Auto-activate error:', err.message);
        }
      }
    }
    return activated;
  } catch (err) {
    console.warn('[DOGS Plans] processPendingPlanPayments error:', err.message);
    return 0;
  }
}

// POST /api/dogs/plans/verify-payment
// Verifies external TON Wallet 0.2 GRAM transfer via TonAPI and activates Pro 1500 Plan
router.post('/verify-payment', async (req, res) => {
  const { telegram_id, invoice_id, tx_hash, connected_wallet } = req.body || {};
  if (!telegram_id) return res.status(400).json({ error: 'telegram_id is required' });

  const tidStr = String(telegram_id);
  if (!acquireUserOpLock('verify_payment', tidStr)) {
    return res.status(429).json({ error: 'Payment check already running. Please wait a second.' });
  }

  const cleanTxHash = extractCleanTxHash(tx_hash);

  try {
    await expireStalePlans(pool, tidStr);

    if (spec.max_global_slots) {
      const slotRes = await pool.query(
        `SELECT COUNT(*)::int AS cnt FROM user_dogs_plans WHERE plan_key = $1`,
        [spec.plan_key]
      );
      if ((slotRes.rows[0]?.cnt || 0) >= spec.max_global_slots) {
        return res.status(400).json({
          error: `Sold out! All ${spec.max_global_slots} exclusive slots for ${spec.name} have been claimed.`,
        });
      }
    }

    const invQuery = invoice_id
      ? pool.query('SELECT * FROM dogs_plan_invoices WHERE id = $1 AND telegram_id::text = $2', [invoice_id, tidStr])
      : pool.query(
          `SELECT * FROM dogs_plan_invoices WHERE telegram_id::text = $1 AND status = 'pending_payment' AND plan_key != 'pro_1500' ORDER BY created_at DESC LIMIT 1`,
          [tidStr]
        );
    const [invRes, userRes, usedHashes] = await Promise.all([
      invQuery,
      pool.query('SELECT telegram_id, username, first_name, wallet_address, gram_wallet_address, is_banned FROM users WHERE telegram_id::text = $1', [tidStr]),
      getAllUsedTxHashes(pool),
    ]);

    if (userRes.rows.length === 0) return res.status(404).json({ error: 'User not found' });
    const user = userRes.rows[0];
    if (user.is_banned) return res.status(403).json({ error: 'Account suspended' });
    if (invRes.rows.length === 0) return res.status(404).json({ error: 'Payment invoice not found' });

    const invoice = invRes.rows[0];
    const spec = DOGS_PLANS_CATALOG[invoice.plan_key];
    if (!spec || !spec.is_purchasable || spec.is_legacy) {
      return res.status(400).json({ error: 'This plan has been discontinued. Please choose an active DOGS pack.' });
    }

    if (invoice.status === 'paid') {
      const existingPlan = await pool.query(
        'SELECT * FROM user_dogs_plans WHERE telegram_id::text = $1 AND tx_hash = $2 LIMIT 1',
        [tidStr, invoice.tx_hash]
      );
      return res.json({
        success: true,
        status: 'active',
        message: `${spec.name} is already activated!`,
        plan: existingPlan.rows[0] ? enrichPlanRow(existingPlan.rows[0]) : null,
      });
    }

    if (spec.one_time_only) {
      const checkKeys = spec.plan_key === 'alpha_2500' ? ['alpha_2500', 'top_dog_5000'] : [spec.plan_key];
      const priorPurchase = await pool.query(
        `SELECT id FROM user_dogs_plans WHERE telegram_id::text = $1 AND plan_key = ANY($2) LIMIT 1`,
        [tidStr, checkKeys]
      );
      if (priorPurchase.rows.length > 0) {
        return res.status(400).json({
          error: `${spec.name} (${spec.price_gram} GRAM) is no longer available for your account.`,
          one_time_limit_reached: true,
        });
      }
    }

    const activePaid = await pool.query(
      `SELECT id FROM user_dogs_plans
       WHERE telegram_id::text = $1 AND plan_key = $2 AND status = 'active' AND expires_at > NOW() AND claims_made < max_claims`,
      [tidStr, spec.plan_key]
    );
    if (activePaid.rows.length > 0) {
      return res.status(400).json({ error: `You already have an active ${spec.name}.` });
    }

    const cleanTxVariants = cleanTxHash ? expandHashVariants(cleanTxHash) : [];

    if (cleanTxVariants.some((v) => usedHashes.has(v))) {
      return res.status(400).json({ error: 'This transaction hash has already been used.' });
    }

    const connRaw = normalizeTonAddress(connected_wallet);
    const userWalletRaws = [user.wallet_address, user.gram_wallet_address, connRaw]
      .map(normalizeTonAddress)
      .filter((a, i, arr) => a && a !== ADMIN_WALLET_RAW && arr.indexOf(a) === i);

    const targetMemo = String(invoice.memo || '').trim().toUpperCase();
    const minAccepted = Math.max(0.01, parseFloat(invoice.price_gram || spec.price_gram) - 0.005);
    const maxUnmemoedAccepted = Math.max(0.5, parseFloat(invoice.price_gram || spec.price_gram) * 2.5);
    const invoiceCreatedMs = invoice.created_at ? new Date(invoice.created_at).getTime() : 0;

    let events = await fetchTonEvents(50);
    if (cleanTxHash) {
      const hasInList = events.some((ev) =>
        (ev.actions || []).some((act) =>
          getActionHashes(ev, act).some((h) => cleanTxVariants.includes(h))
        ) || expandHashVariants(ev.event_id).some((h) => cleanTxVariants.includes(h))
      );
      if (!hasInList) {
        const directEv = await fetchTonEventById(cleanTxHash);
        if (directEv) events = [directEv, ...events];
      }
    }

    let matchedTx = null;

    for (const ev of events) {
      if (ev.in_progress || ev.is_scam) continue;
      const eventId = String(ev.event_id || '').trim();
      const eventVariants = expandHashVariants(eventId);
      if (!eventId || eventVariants.some((v) => usedHashes.has(v))) continue;

      const evTimeMs = ev.timestamp ? Number(ev.timestamp) * 1000 : Date.now();

      for (const action of ev.actions || []) {
        const actionHashes = getActionHashes(ev, action);
        if (actionHashes.some((h) => usedHashes.has(h))) continue;

        const parsed = parseIncomingWalletPlanPayment(action, minAccepted);
        if (!parsed) continue;

        const commentUpper = parsed.comment.toUpperCase();
        const isMemoMatch = Boolean(targetMemo) && commentUpper.includes(targetMemo);
        const belongsToOtherPurpose =
          !isMemoMatch &&
          Boolean(commentUpper) &&
          /^(DPLAN_|PROMO_|TASKY_|VERIFY_|\d{6,15}$)/.test(commentUpper);

        if (belongsToOtherPurpose) continue;

        const isAfterInvoice = !invoiceCreatedMs || evTimeMs >= invoiceCreatedMs - 120000;
        const isHashMatch =
          !belongsToOtherPurpose &&
          !parsed.isSelfTransfer &&
          parsed.amount <= maxUnmemoedAccepted &&
          isAfterInvoice &&
          cleanTxVariants.length > 0 &&
          cleanTxVariants.some((v) => actionHashes.includes(v));

        if (isMemoMatch || isHashMatch) {
          if (!isMemoMatch && parsed.senderRaw) {
            if (userWalletRaws.length > 0 && !userWalletRaws.includes(parsed.senderRaw)) {
              continue;
            }
            if (await isSenderOwnedByOtherUser(pool, tidStr, parsed.senderRaw)) {
              continue;
            }
          }
          matchedTx = { eventId, amount: parsed.amount, token: parsed.token };
          break;
        }
      }
      if (matchedTx) break;
    }

    if (!matchedTx) {
      return res.json({
        success: false,
        status: 'pending_payment',
        message: `On-chain ${spec.price_gram} GRAM wallet payment not detected yet. Wait 15–30s after sending and verify again.`,
      });
    }

    const result = await activatePaidPlanFromTx({ invoice, user, matchedTx });
    if (result.duplicateTx) {
      return res.status(400).json({ error: 'This transaction hash has already been used.' });
    }
    if (result.alreadyActive) {
      return res.status(400).json({ error: `You already have an active ${spec.name}.` });
    }

    res.json({
      success: true,
      status: 'active',
      message: result.alreadyPaid
        ? `${spec.name} is already activated!`
        : `${spec.name} activated! Claim +${spec.daily_dogs} DOGS daily for ${spec.validity_days} days.`,
      plan: result.plan ? enrichPlanRow(result.plan) : null,
    });
  } catch (err) {
    if (err?.code === '23505') {
      return res.status(400).json({ error: 'Plan or transaction already processed.' });
    }
    console.error('[DOGS Plans] /verify-payment error:', err);
    res.status(500).json({ error: 'Failed to verify on-chain payment' });
  } finally {
    releaseUserOpLock('verify_payment', tidStr);
  }
});

// POST /api/dogs/plans/:plan_id/claim
// Claims daily DOGS strictly into users.dogs_balance (never direct payout!), enforcing 24h cooldown & plan expiry.
router.post('/:plan_id(\\d+)/claim', async (req, res) => {
  const { telegram_id } = req.body || {};
  const planId = parseInt(req.params.plan_id, 10);
  if (!telegram_id || !planId) {
    return res.status(400).json({ error: 'telegram_id and plan_id are required' });
  }

  const { requireTelegramWebApp } = require('../utils/telegramAuth');
  const tgAuth = requireTelegramWebApp(req, res, telegram_id);
  if (!tgAuth.ok) return;

  const tidStr = String(telegram_id);
  if (!acquireUserOpLock(`claim_${planId}`, tidStr)) {
    return res.status(429).json({ error: 'Claim already in progress. Please wait.' });
  }

  const client = await pool.connect();

  try {
    await client.query('BEGIN');

    const userLock = await client.query(
      'SELECT telegram_id, is_banned FROM users WHERE telegram_id::text = $1 FOR UPDATE',
      [tidStr]
    );
    if (userLock.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'User not found' });
    }
    if (userLock.rows[0].is_banned) {
      await client.query('ROLLBACK');
      return res.status(403).json({ error: 'Account suspended' });
    }

    const planRes = await client.query(
      `SELECT * FROM user_dogs_plans WHERE id = $1 AND telegram_id::text = $2 FOR UPDATE`,
      [planId, tidStr]
    );
    if (planRes.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'DOGS plan not found' });
    }

    const plan = planRes.rows[0];
    const nowMs = Date.now();
    const expiresMs = new Date(plan.expires_at).getTime();
    const claimsMade = parseInt(plan.claims_made || 0, 10);
    const maxClaims = parseInt(plan.max_claims || plan.validity_days || 3, 10);

    if (claimsMade >= maxClaims || plan.status === 'completed') {
      await client.query(`UPDATE user_dogs_plans SET status = 'completed' WHERE id = $1`, [planId]);
      await client.query('COMMIT');
      return res.status(400).json({ error: `Plan completed! All ${maxClaims} daily claims have been collected.` });
    }

    if (nowMs >= expiresMs || plan.status === 'expired' || plan.status !== 'active') {
      await client.query(`UPDATE user_dogs_plans SET status = 'expired' WHERE id = $1`, [planId]);
      await client.query('COMMIT');
      return res.status(400).json({ error: 'This plan validity period has expired.' });
    }

    if (plan.last_claimed_at) {
      const lastMs = new Date(plan.last_claimed_at).getTime();
      const nextMs = lastMs + COOLDOWN_MS;
      if (nowMs < nextMs) {
        await client.query('ROLLBACK');
        return res.status(400).json({
          error: 'Daily DOGS reward already claimed today. Wait for the 24h countdown.',
          next_claim_at: new Date(nextMs).toISOString(),
          server_now: new Date(nowMs).toISOString(),
        });
      }
    }

    const dailyDogs = parseFloat(plan.daily_dogs || 0);
    const newClaimsMade = claimsMade + 1;
    const newStatus = newClaimsMade >= maxClaims ? 'completed' : 'active';

    const userUpd = await client.query(
      `UPDATE users SET dogs_balance = COALESCE(dogs_balance, 0) + $1 WHERE telegram_id::text = $2 RETURNING dogs_balance`,
      [dailyDogs, tidStr]
    );
    if (userUpd.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'User not found' });
    }

    const planUpd = await client.query(
      `UPDATE user_dogs_plans
       SET claims_made = $1,
           total_claimed_dogs = COALESCE(total_claimed_dogs, 0) + $2,
           last_claimed_at = NOW(),
           status = $3
       WHERE id = $4
       RETURNING *`,
      [newClaimsMade, dailyDogs, newStatus, planId]
    );

    await client.query('COMMIT');

    res.json({
      success: true,
      server_now: new Date().toISOString(),
      claimed_dogs: dailyDogs,
      new_dogs_balance: parseFloat(userUpd.rows[0].dogs_balance || 0),
      message: `+${dailyDogs} DOGS added to your DOGS balance! (${newClaimsMade}/${maxClaims})`,
      plan: enrichPlanRow(planUpd.rows[0]),
    });
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    console.error('[DOGS Plans] /claim error:', err);
    res.status(500).json({ error: 'Internal server error' });
  } finally {
    client.release();
    releaseUserOpLock(`claim_${planId}`, tidStr);
  }
});

module.exports = router;
module.exports.DOGS_PLANS_CATALOG = DOGS_PLANS_CATALOG;
module.exports.parseIncomingWalletPlanPayment = parseIncomingWalletPlanPayment;
module.exports.enrichPlanRow = enrichPlanRow;
module.exports.processPendingPlanPayments = processPendingPlanPayments;
