const express = require('express');
const router = express.Router();
const https = require('https');
const { beginCell } = require('@ton/core');
const { pool } = require('../db');
const bot = require('../bot');
const {
  ADMIN_WALLET,
  ADMIN_WALLET_RAW,
  normalizeTonAddress,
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

function expandHashVariants(cleanHash) {
  if (!cleanHash) return [];
  const variants = new Set([cleanHash.toLowerCase()]);
  // Convert 44-char base64/base64url hash to 64-char hex (Toncenter/Tonkeeper often copy base64)
  if (/^[A-Za-z0-9+/_-]{43,44}={0,2}$/.test(cleanHash)) {
    try {
      const b64 = cleanHash.replace(/-/g, '+').replace(/_/g, '/');
      const hex = Buffer.from(b64, 'base64').toString('hex').toLowerCase();
      if (hex.length === 64) variants.add(hex);
    } catch {}
  }
  // Convert 64-char hex to base64
  if (/^[0-9a-f]{64}$/i.test(cleanHash)) {
    try {
      const b64 = Buffer.from(cleanHash, 'hex').toString('base64').toLowerCase();
      variants.add(b64);
    } catch {}
  }
  return Array.from(variants);
}

function getActionHashes(ev, action) {
  const hashes = new Set();
  const push = (val) => {
    if (!val) return;
    for (const v of expandHashVariants(String(val).trim())) {
      hashes.add(v);
    }
  };
  push(ev?.event_id);
  push(ev?.ext_msg_hash);
  if (Array.isArray(action?.base_transactions)) {
    for (const h of action.base_transactions) push(h);
  }
  return Array.from(hashes);
}

const DOGS_PLANS_CATALOG = {
  free_500: {
    plan_key: 'free_500',
    name: 'Starter 500 Plan',
    subtitle: 'Requires 10 new active valid referrals since launch · Claims add directly to DOGS Balance',
    badge: 'FREE · 10 NEW VALID REFS',
    payment_type: 'free',
    price_gram: 0,
    required_valid_referrals: 10,
    daily_dogs: 500,
    validity_days: 3,
    max_claims: 3,
    total_dogs: 1500,
  },
  pro_1500: {
    plan_key: 'pro_1500',
    name: 'Pro 1500 Plan',
    subtitle: 'External TON wallet payment only (0.2 GRAM) · Not purchasable with in-game GRAM',
    badge: '0.2 GRAM · WALLET ONLY',
    payment_type: 'wallet_gram',
    price_gram: 0.2,
    required_valid_referrals: 0,
    daily_dogs: 1500,
    validity_days: 5,
    max_claims: 5,
    total_dogs: 7500,
  },
};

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

function sendAdminNotice(msg) {
  try {
    const adminId = process.env.ADMIN_TELEGRAM_ID || '8823265955';
    if (bot && !bot.isDummy && typeof bot.sendMessage === 'function' && adminId) {
      bot.sendMessage(adminId, msg, { parse_mode: 'HTML' }).catch(() => {});
    }
  } catch {}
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

    const symbol = String(jt.jetton?.symbol || '').toUpperCase();
    const jettonRaw = normalizeTonAddress(jt.jetton?.address);
    const isGramJetton = symbol === 'GRAM' || (GRAM_JETTON_MASTER_RAW && jettonRaw === GRAM_JETTON_MASTER_RAW);
    if (symbol && !isGramJetton) return null;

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

  return {
    ...plan,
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
 * Counts ONLY new active valid referrals who joined on or after the Free Plan launch cutoff
 * and completed >= 3 approved tasks (or earned DOGS referral credit / reward_paid).
 * Historical referrals before plan deployment are strictly excluded.
 */
async function countNewValidReferralsSince(db, tidStr, refSince) {
  const res = await db.query(
    `SELECT COUNT(DISTINCT u.telegram_id)::int AS cnt
     FROM users u
     LEFT JOIN referrals r ON r.referred_telegram_id = u.telegram_id
     WHERE COALESCE(r.referrer_telegram_id::text, u.referred_by::text) = $1
       AND u.telegram_id::text <> $1
       AND COALESCE(u.is_banned, FALSE) = FALSE
       AND LEAST(COALESCE(r.created_at::timestamptz, u.created_at::timestamptz), COALESCE(u.created_at::timestamptz, r.created_at::timestamptz)) >= $2::timestamptz
       AND (
         EXISTS (
           SELECT 1 FROM dogs_referral_rewards dr
           WHERE dr.referred_telegram_id = u.telegram_id
             AND dr.credited_at >= $2::timestamptz
         )
         OR COALESCE(r.reward_paid, FALSE) = TRUE
         OR (
           SELECT COUNT(*) FROM user_tasks ut
           WHERE ut.telegram_id = u.telegram_id AND ut.status = 'approved'
         ) >= 3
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
        `SELECT * FROM dogs_plan_invoices WHERE telegram_id::text = $1 AND status = 'pending_payment' ORDER BY created_at DESC LIMIT 1`,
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
    const hasActivePaidPlan = enrichedPlans.some((p) => p.plan_key === 'pro_1500' && p.is_active);

    res.json({
      success: true,
      server_now: new Date(nowMs).toISOString(),
      catalog: [DOGS_PLANS_CATALOG.free_500, DOGS_PLANS_CATALOG.pro_1500],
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

  const tidStr = String(telegram_id);
  if (!acquireUserOpLock('activate_free', tidStr)) {
    return res.status(429).json({ error: 'Activation already in progress. Please wait.' });
  }

  const spec = DOGS_PLANS_CATALOG.free_500;
  const client = await pool.connect();

  try {
    await client.query('BEGIN');

    const userRes = await client.query(
      'SELECT telegram_id, is_banned FROM users WHERE telegram_id::text = $1 FOR UPDATE',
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
// External TON wallet only (0.2 GRAM) — NEVER uses in-game gram_balance!
router.post('/create-invoice', async (req, res) => {
  const { telegram_id } = req.body || {};
  if (!telegram_id) return res.status(400).json({ error: 'telegram_id is required' });

  const tidStr = String(telegram_id);
  const spec = DOGS_PLANS_CATALOG.pro_1500;

  try {
    await expireStalePlans(pool, tidStr);

    const activePaid = await pool.query(
      `SELECT id FROM user_dogs_plans
       WHERE telegram_id::text = $1 AND plan_key = 'pro_1500' AND status = 'active' AND expires_at > NOW() AND claims_made < max_claims`,
      [tidStr]
    );
    if (activePaid.rows.length > 0) {
      return res.status(400).json({
        error: 'You already have an active Pro 1500 Plan. Complete or let it expire before renewing.',
      });
    }

    const existingInv = await pool.query(
      `SELECT * FROM dogs_plan_invoices WHERE telegram_id::text = $1 AND status = 'pending_payment' ORDER BY created_at DESC LIMIT 1`,
      [tidStr]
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

// Helper: atomically mark invoice paid + activate Pro 1500 Plan + notify user & admin
async function activatePaidPlanFromTx({ invoice, user, matchedTx }) {
  const spec = DOGS_PLANS_CATALOG.pro_1500;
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

    const activePaid = await client.query(
      `SELECT id FROM user_dogs_plans
       WHERE telegram_id::text = $1 AND plan_key = 'pro_1500' AND status = 'active' AND expires_at > NOW() AND claims_made < max_claims FOR UPDATE`,
      [tidStr]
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
    sendAdminNotice(
      `🦴 <b>PRO 1500 DOGS PLAN ACTIVATED (ON-CHAIN)!</b>\n\n` +
        `👤 <b>User:</b> ${displayName} (<code>${tidStr}</code>)\n` +
        `💎 <b>Paid:</b> ${matchedTx.amount.toFixed(3)} ${matchedTx.token} (External Wallet)\n` +
        `📈 <b>Yield:</b> ${spec.daily_dogs} DOGS/day × ${spec.validity_days} days\n` +
        `🔗 <b>TX:</b> <code>${matchedTx.eventId}</code>`
    );

    if (bot && !bot.isDummy && typeof bot.sendMessage === 'function') {
      bot
        .sendMessage(
          tidStr,
          `👑 <b>Pro 1500 DOGS Plan Activated!</b>\n\n` +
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
    const [pendingRes, usedDepRes, usedPlanInvRes, usedPlansRes] = await Promise.all([
      pool.query(
        `SELECT i.*, u.username, u.first_name
         FROM dogs_plan_invoices i
         LEFT JOIN users u ON u.telegram_id::text = i.telegram_id::text
         WHERE i.status = 'pending_payment'`
      ),
      pool.query('SELECT tx_hash FROM gram_deposits WHERE tx_hash IS NOT NULL'),
      pool.query('SELECT tx_hash FROM dogs_plan_invoices WHERE tx_hash IS NOT NULL'),
      pool.query('SELECT tx_hash FROM user_dogs_plans WHERE tx_hash IS NOT NULL'),
    ]);

    if (pendingRes.rows.length === 0) return 0;

    const usedHashes = new Set();
    for (const r of [...usedDepRes.rows, ...usedPlanInvRes.rows, ...usedPlansRes.rows]) {
      for (const v of expandHashVariants(String(r.tx_hash || ''))) usedHashes.add(v);
    }

    let activated = 0;
    for (const invoice of pendingRes.rows) {
      const targetMemo = String(invoice.memo || '').trim().toUpperCase();
      if (!targetMemo) continue;
      const minAccepted = Math.max(0.195, parseFloat(invoice.price_gram || 0.2) - 0.005);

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

  const spec = DOGS_PLANS_CATALOG.pro_1500;
  const cleanTxHash = extractCleanTxHash(tx_hash);

  try {
    await expireStalePlans(pool, tidStr);

    const invQuery = invoice_id
      ? pool.query('SELECT * FROM dogs_plan_invoices WHERE id = $1 AND telegram_id::text = $2', [invoice_id, tidStr])
      : pool.query(
          `SELECT * FROM dogs_plan_invoices WHERE telegram_id::text = $1 AND status = 'pending_payment' ORDER BY created_at DESC LIMIT 1`,
          [tidStr]
        );
    const [invRes, userRes, usedDepRes, usedPlanInvRes, usedPlansRes] = await Promise.all([
      invQuery,
      pool.query('SELECT telegram_id, username, first_name, wallet_address, gram_wallet_address, is_banned FROM users WHERE telegram_id::text = $1', [tidStr]),
      pool.query('SELECT tx_hash FROM gram_deposits WHERE tx_hash IS NOT NULL'),
      pool.query('SELECT tx_hash FROM dogs_plan_invoices WHERE tx_hash IS NOT NULL'),
      pool.query('SELECT tx_hash FROM user_dogs_plans WHERE tx_hash IS NOT NULL'),
    ]);

    if (userRes.rows.length === 0) return res.status(404).json({ error: 'User not found' });
    const user = userRes.rows[0];
    if (user.is_banned) return res.status(403).json({ error: 'Account suspended' });
    if (invRes.rows.length === 0) return res.status(404).json({ error: 'Payment invoice not found' });

    const invoice = invRes.rows[0];
    if (invoice.status === 'paid') {
      const existingPlan = await pool.query(
        'SELECT * FROM user_dogs_plans WHERE telegram_id::text = $1 AND tx_hash = $2 LIMIT 1',
        [tidStr, invoice.tx_hash]
      );
      return res.json({
        success: true,
        status: 'active',
        message: 'Pro 1500 Plan is already activated!',
        plan: existingPlan.rows[0] ? enrichPlanRow(existingPlan.rows[0]) : null,
      });
    }

    const activePaid = await pool.query(
      `SELECT id FROM user_dogs_plans
       WHERE telegram_id::text = $1 AND plan_key = 'pro_1500' AND status = 'active' AND expires_at > NOW() AND claims_made < max_claims`,
      [tidStr]
    );
    if (activePaid.rows.length > 0) {
      return res.status(400).json({ error: 'You already have an active Pro 1500 Plan.' });
    }

    const cleanTxVariants = cleanTxHash ? expandHashVariants(cleanTxHash) : [];
    const usedHashes = new Set();
    for (const r of [...usedDepRes.rows, ...usedPlanInvRes.rows, ...usedPlansRes.rows]) {
      for (const v of expandHashVariants(String(r.tx_hash || ''))) {
        usedHashes.add(v);
      }
    }

    if (cleanTxVariants.some((v) => usedHashes.has(v))) {
      return res.status(400).json({ error: 'This transaction hash has already been used.' });
    }

    const connRaw = normalizeTonAddress(connected_wallet);
    const userWalletRaws = [user.wallet_address, user.gram_wallet_address, connRaw]
      .map(normalizeTonAddress)
      .filter((a, i, arr) => a && a !== ADMIN_WALLET_RAW && arr.indexOf(a) === i);

    const targetMemo = String(invoice.memo || '').trim().toUpperCase();
    const minAccepted = Math.max(0.195, parseFloat(invoice.price_gram || 0.2) - 0.005);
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
          isAfterInvoice &&
          cleanTxVariants.length > 0 &&
          cleanTxVariants.some((v) => actionHashes.includes(v));
        const isWalletFallback =
          !parsed.comment &&
          !parsed.isSelfTransfer &&
          isAfterInvoice &&
          Boolean(parsed.senderRaw) &&
          userWalletRaws.includes(parsed.senderRaw);

        if (isMemoMatch || isHashMatch || isWalletFallback) {
          // Extra anti-steal guard for no-memo transfers from external wallets: ensure sender isn't another user's registered wallet
          if (!isMemoMatch && !parsed.isSelfTransfer && parsed.senderRaw) {
            const ownerCheck = await pool.query(
              `SELECT telegram_id FROM users
               WHERE telegram_id::text <> $1
                 AND (LOWER(COALESCE(wallet_address, '')) = $2 OR LOWER(COALESCE(gram_wallet_address, '')) = $2)
               LIMIT 1`,
              [tidStr, parsed.senderRaw]
            );
            if (ownerCheck.rows.length > 0) {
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
        message: 'On-chain 0.2 GRAM wallet payment not detected yet. Wait 15–30s after sending and verify again.',
      });
    }

    const result = await activatePaidPlanFromTx({ invoice, user, matchedTx });
    if (result.duplicateTx) {
      return res.status(400).json({ error: 'This transaction hash has already been used.' });
    }
    if (result.alreadyActive) {
      return res.status(400).json({ error: 'You already have an active Pro 1500 Plan.' });
    }

    res.json({
      success: true,
      status: 'active',
      message: result.alreadyPaid
        ? 'Pro 1500 Plan is already activated!'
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
