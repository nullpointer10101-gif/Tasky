const express = require('express');
const crypto = require('crypto');
const router = express.Router();
const { pool } = require('../db');

/**
 * Mini Ads S2S Reward URL handler:
 * GET /mads-reward?user=[userId]&block=mb-667a558f1f&ts=...&sig=<hex>
 *
 * Verifies sig = HMAC_SHA256(MADS_SECRET, block + ":" + user + ":" + ts) (hex),
 * rejects ts older than 10 minutes, and processes at most once per (user, ts).
 */
router.get('/', async (req, res) => {
  const secret = process.env.MADS_SECRET;
  if (!secret) {
    console.warn('[MiniAds] MADS_SECRET is not configured on server');
    return res.status(503).send('MADS_SECRET not configured');
  }

  const user = typeof req.query.user === 'string' ? req.query.user.trim() : '';
  const block = typeof req.query.block === 'string' ? req.query.block.trim() : '';
  const ts = typeof req.query.ts === 'string' ? req.query.ts.trim() : '';
  const sig = typeof req.query.sig === 'string' ? req.query.sig.trim().toLowerCase() : '';

  if (!user || !block || !ts || !sig) {
    return res.status(403).end();
  }

  const tsNum = Number(ts);
  if (!Number.isFinite(tsNum) || !Number.isInteger(tsNum)) {
    return res.status(403).end();
  }

  const fresh = Math.abs(Date.now() / 1000 - tsNum) < 600;
  if (!fresh) {
    return res.status(403).end();
  }

  const want = crypto
    .createHmac('sha256', secret)
    .update(`${block}:${user}:${ts}`)
    .digest('hex');

  const sigBuf = Buffer.from(sig, 'utf8');
  const wantBuf = Buffer.from(want, 'utf8');
  const same = sigBuf.length === wantBuf.length && crypto.timingSafeEqual(sigBuf, wantBuf);

  if (!same) {
    return res.status(403).end();
  }

  try {
    const insertRes = await pool.query(
      `INSERT INTO mads_reward_events (telegram_id, block_id, ts)
       VALUES ($1, $2, $3)
       ON CONFLICT (telegram_id, ts) DO NOTHING
       RETURNING telegram_id`,
      [user, block, tsNum]
    );

    if (insertRes.rowCount > 0) {
      console.log(`[MiniAds] ✅ Verified S2S reward callback for user=${user}, block=${block}, ts=${tsNum}`);
    }

    return res.status(200).send('ok');
  } catch (err) {
    console.error('[MiniAds] Error processing /mads-reward:', err);
    return res.status(500).end();
  }
});

module.exports = router;
