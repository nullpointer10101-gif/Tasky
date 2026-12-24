const express = require('express');
const crypto = require('crypto');
const router = express.Router();
const { pool } = require('../db');
const { requireTelegramWebApp } = require('../utils/telegramAuth');

const GROWTH_RATE = 0.065; // multiplier(t) = exp(0.065 * t_seconds)
const MAX_ROUND_AGE_MS = 5 * 60 * 1000;

const DEFAULT_CRASH_CONFIG = {
  enabled: true,
  min_dogs_bet: 1000,
  min_gram_bet: 0.1,
  max_dogs_bet: 50000,
  max_gram_bet: 5.0,
  max_dogs_profit: 25000,
  max_gram_profit: 2.5,
  house_edge_pct: 15, // 15% house edge (85% RTP) — aggressive BC.Game/Stake style low-reward curve
  instant_crash_pct: 12, // 12% instant 1.00x bust rate
  hard_cap_multiplier: 15.0, // Never exceed 15x
};

let _schemaReady = false;
async function ensureSchema() {
  if (_schemaReady) return;
  await pool.query(`
    CREATE TABLE IF NOT EXISTS crash_rounds (
      id SERIAL PRIMARY KEY,
      round_token VARCHAR(64) UNIQUE NOT NULL,
      telegram_id BIGINT NOT NULL,
      currency VARCHAR(10) NOT NULL,
      bet_amount NUMERIC(18, 4) NOT NULL,
      crash_point NUMERIC(10, 2) NOT NULL,
      cashout_multiplier NUMERIC(10, 2),
      payout_amount NUMERIC(18, 4) DEFAULT 0,
      auto_cashout NUMERIC(10, 2),
      status VARCHAR(20) NOT NULL DEFAULT 'running',
      started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      ended_at TIMESTAMPTZ
    );
    CREATE INDEX IF NOT EXISTS idx_crash_rounds_tid ON crash_rounds (telegram_id, started_at DESC);
    CREATE INDEX IF NOT EXISTS idx_crash_rounds_status ON crash_rounds (status, started_at DESC);
  `);
  _schemaReady = true;
}

async function getCrashConfig(db = pool) {
  try {
    const res = await db.query("SELECT value FROM system_settings WHERE key = 'crash_game_config'");
    if (res.rows[0]?.value) {
      return { ...DEFAULT_CRASH_CONFIG, ...res.rows[0].value };
    }
  } catch (_) {}
  return DEFAULT_CRASH_CONFIG;
}

/**
 * BC.Game / Stake style Crash Point Generator with low-reward house-edge bias:
 * 1. Instant 1.00x bust probability (default 12%)
 * 2. Inverse-uniform distribution scaled by (1 - houseEdge):
 *    M = (1 - houseEdge) / (1 - U)
 *    Most rounds crash between 1.02x and 1.85x; larger bets & hot win streaks
 *    apply an extra ceiling compression so big stakes rarely see high multipliers.
 */
function generateCrashPoint({ betAmount, currency, recentWins = 0, cfg = DEFAULT_CRASH_CONFIG }) {
  const randFloat = () => crypto.randomBytes(4).readUInt32BE(0) / 0x100000000;

  // Dynamic instant-bust rate: base + extra risk for high stakes / hot streaks
  const stakeRatio = currency === 'GRAM'
    ? Math.min(1, betAmount / Math.max(1, Number(cfg.max_gram_bet || 5)))
    : Math.min(1, betAmount / Math.max(1000, Number(cfg.max_dogs_bet || 50000)));

  const instantBustProb = Math.min(
    0.30,
    (Number(cfg.instant_crash_pct ?? 12) / 100) + stakeRatio * 0.06 + Math.min(3, recentWins) * 0.02
  );

  if (randFloat() < instantBustProb) {
    return 1.0;
  }

  // House edge increases slightly on larger bets & hot streaks
  const baseEdge = Number(cfg.house_edge_pct ?? 15) / 100;
  const effectiveEdge = Math.min(0.32, baseEdge + stakeRatio * 0.06 + Math.min(3, recentWins) * 0.02);
  const rtp = Math.max(0.55, 1 - effectiveEdge);

  const u = Math.min(0.999999, randFloat());
  let rawMult = rtp / (1 - u);

  // Additional Stake-style compression above 1.8x so big multipliers stay rare
  if (rawMult > 1.8) {
    rawMult = 1.8 + (rawMult - 1.8) * 0.55;
  }

  const hardCap = Math.max(2, Number(cfg.hard_cap_multiplier ?? 15));
  const clamped = Math.max(1.01, Math.min(hardCap, rawMult));
  return Math.floor(clamped * 100) / 100;
}

function multiplierAtElapsedMs(elapsedMs) {
  const sec = Math.max(0, elapsedMs / 1000);
  const raw = Math.exp(GROWTH_RATE * sec);
  return Math.floor(raw * 100) / 100;
}

function elapsedMsForMultiplier(mult) {
  if (mult <= 1) return 0;
  return Math.ceil((Math.log(mult) / GROWTH_RATE) * 1000);
}

// GET /api/crash/overview/:telegram_id
router.get('/overview/:telegram_id(\\d+)', async (req, res) => {
  const tidStr = String(req.params.telegram_id);
  try {
    await ensureSchema();
    const cfg = await getCrashConfig();

    // Auto-close any stale running rounds for this user
    await pool.query(
      `UPDATE crash_rounds
       SET status = 'crashed', ended_at = NOW()
       WHERE telegram_id::text = $1 AND status = 'running' AND started_at < NOW() - INTERVAL '5 minutes'`,
      [tidStr]
    );

    const [userRes, recentRes, activeRes] = await Promise.all([
      pool.query(
        'SELECT telegram_id, dogs_balance, gram_balance FROM users WHERE telegram_id::text = $1',
        [tidStr]
      ),
      pool.query(
        `SELECT id, currency, bet_amount, crash_point, cashout_multiplier, payout_amount, status, started_at
         FROM crash_rounds
         WHERE telegram_id::text = $1 AND status != 'running'
         ORDER BY started_at DESC
         LIMIT 15`,
        [tidStr]
      ),
      pool.query(
        `SELECT round_token, currency, bet_amount, crash_point, auto_cashout, started_at
         FROM crash_rounds
         WHERE telegram_id::text = $1 AND status = 'running'
         ORDER BY started_at DESC
         LIMIT 1`,
        [tidStr]
      ),
    ]);

    if (userRes.rows.length === 0) {
      return res.status(404).json({ error: 'User not found' });
    }

    const user = userRes.rows[0];
    let activeRound = null;
    if (activeRes.rows[0]) {
      const ar = activeRes.rows[0];
      const elapsedMs = Date.now() - new Date(ar.started_at).getTime();
      const currentMult = multiplierAtElapsedMs(elapsedMs);
      const crashPoint = parseFloat(ar.crash_point);
      if (currentMult >= crashPoint) {
        await pool.query(
          `UPDATE crash_rounds SET status = 'crashed', ended_at = NOW() WHERE round_token = $1 AND status = 'running'`,
          [ar.round_token]
        );
      } else {
        activeRound = {
          round_token: ar.round_token,
          currency: ar.currency,
          bet_amount: parseFloat(ar.bet_amount),
          auto_cashout: ar.auto_cashout ? parseFloat(ar.auto_cashout) : null,
          started_at: ar.started_at,
          current_multiplier: currentMult,
        };
      }
    }

    res.json({
      success: true,
      enabled: cfg.enabled !== false,
      dogs_balance: parseFloat(user.dogs_balance || 0),
      gram_balance: parseFloat(user.gram_balance || 0),
      limits: {
        min_dogs_bet: Number(cfg.min_dogs_bet ?? 1000),
        max_dogs_bet: Number(cfg.max_dogs_bet ?? 50000),
        min_gram_bet: Number(cfg.min_gram_bet ?? 0.1),
        max_gram_bet: Number(cfg.max_gram_bet ?? 5.0),
        max_dogs_profit: Number(cfg.max_dogs_profit ?? 25000),
        max_gram_profit: Number(cfg.max_gram_profit ?? 2.5),
      },
      growth_rate: GROWTH_RATE,
      active_round: activeRound,
      recent_rounds: recentRes.rows.map((r) => ({
        id: r.id,
        currency: r.currency,
        bet_amount: parseFloat(r.bet_amount),
        crash_point: parseFloat(r.crash_point),
        cashout_multiplier: r.cashout_multiplier ? parseFloat(r.cashout_multiplier) : null,
        payout_amount: parseFloat(r.payout_amount || 0),
        status: r.status,
        started_at: r.started_at,
      })),
    });
  } catch (err) {
    console.error('[Crash] /overview error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// POST /api/crash/start
router.post('/start', async (req, res) => {
  const { telegram_id, currency, bet_amount, auto_cashout } = req.body || {};
  if (!telegram_id) return res.status(400).json({ error: 'telegram_id is required' });

  const tgAuth = requireTelegramWebApp(req, res, telegram_id);
  if (!tgAuth.ok) return;

  const curr = String(currency || '').toUpperCase();
  if (curr !== 'DOGS' && curr !== 'GRAM') {
    return res.status(400).json({ error: 'Currency must be DOGS or GRAM' });
  }

  const stake = parseFloat(bet_amount);
  const autoTarget = auto_cashout !== undefined && auto_cashout !== null && auto_cashout !== ''
    ? parseFloat(auto_cashout)
    : null;

  if (autoTarget !== null && (!Number.isFinite(autoTarget) || autoTarget < 1.05 || autoTarget > 15)) {
    return res.status(400).json({ error: 'Auto cashout must be between 1.05x and 15.00x' });
  }

  const tidStr = String(telegram_id);
  await ensureSchema();
  const client = await pool.connect();

  try {
    await client.query('BEGIN');
    const cfg = await getCrashConfig(client);
    if (cfg.enabled === false) {
      await client.query('ROLLBACK');
      return res.status(403).json({ error: 'To The Moon game is temporarily paused.' });
    }

    const minBet = curr === 'DOGS' ? Number(cfg.min_dogs_bet ?? 1000) : Number(cfg.min_gram_bet ?? 0.1);
    const maxBet = curr === 'DOGS' ? Number(cfg.max_dogs_bet ?? 50000) : Number(cfg.max_gram_bet ?? 5.0);

    if (!Number.isFinite(stake) || stake < minBet) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: `Minimum bet is ${minBet} ${curr}.` });
    }
    if (stake > maxBet) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: `Maximum bet is ${maxBet} ${curr}.` });
    }

    const userRes = await client.query(
      'SELECT telegram_id, is_banned, dogs_balance, gram_balance FROM users WHERE telegram_id::text = $1 FOR UPDATE',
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

    // Expire any stale running round and block if one is genuinely active
    await client.query(
      `UPDATE crash_rounds
       SET status = 'crashed', ended_at = NOW()
       WHERE telegram_id::text = $1 AND status = 'running' AND started_at < NOW() - INTERVAL '5 minutes'`,
      [tidStr]
    );

    const runningRes = await client.query(
      `SELECT round_token, crash_point, started_at FROM crash_rounds WHERE telegram_id::text = $1 AND status = 'running' LIMIT 1`,
      [tidStr]
    );
    if (runningRes.rows.length > 0) {
      const r = runningRes.rows[0];
      const elapsedMs = Date.now() - new Date(r.started_at).getTime();
      if (multiplierAtElapsedMs(elapsedMs) >= parseFloat(r.crash_point)) {
        await client.query(
          `UPDATE crash_rounds SET status = 'crashed', ended_at = NOW() WHERE round_token = $1`,
          [r.round_token]
        );
      } else {
        await client.query('ROLLBACK');
        return res.status(400).json({ error: 'You already have an active round in progress.' });
      }
    }

    const currentBal = curr === 'DOGS'
      ? parseFloat(user.dogs_balance || 0)
      : parseFloat(user.gram_balance || 0);

    if (stake > currentBal) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: `Insufficient ${curr} balance (${currentBal.toFixed(curr === 'GRAM' ? 4 : 0)} available).` });
    }

    // Count recent wins in last 5 rounds for dynamic Stake-style risk tightening
    const streakRes = await client.query(
      `SELECT status FROM crash_rounds WHERE telegram_id::text = $1 AND status != 'running' ORDER BY started_at DESC LIMIT 5`,
      [tidStr]
    );
    let recentWins = 0;
    for (const row of streakRes.rows) {
      if (row.status === 'cashed_out') recentWins++;
      else break;
    }

    // Deduct stake atomically
    const col = curr === 'DOGS' ? 'dogs_balance' : 'gram_balance';
    const updRes = await client.query(
      `UPDATE users SET ${col} = ${col} - $1 WHERE telegram_id::text = $2 RETURNING dogs_balance, gram_balance`,
      [stake, tidStr]
    );

    const crashPoint = generateCrashPoint({ betAmount: stake, currency: curr, recentWins, cfg });
    const roundToken = crypto.randomBytes(16).toString('hex');

    await client.query(
      `INSERT INTO crash_rounds (round_token, telegram_id, currency, bet_amount, crash_point, auto_cashout, status)
       VALUES ($1, $2, $3, $4, $5, $6, 'running')`,
      [roundToken, tidStr, curr, stake, crashPoint, autoTarget]
    );

    await client.query('COMMIT');

    const crashInMs = crashPoint <= 1.0 ? 250 : elapsedMsForMultiplier(crashPoint);

    res.json({
      success: true,
      round_token: roundToken,
      currency: curr,
      bet_amount: stake,
      auto_cashout: autoTarget,
      growth_rate: GROWTH_RATE,
      // Note: client only animates the rocket curve & calls /cashout or /tick;
      // server validates all cashouts against started_at and crash_point.
      server_now: new Date().toISOString(),
      expected_max_ms: crashInMs,
      dogs_balance: parseFloat(updRes.rows[0].dogs_balance || 0),
      gram_balance: parseFloat(updRes.rows[0].gram_balance || 0),
    });
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    console.error('[Crash] /start error:', err);
    res.status(500).json({ error: 'Internal server error' });
  } finally {
    client.release();
  }
});

// POST /api/crash/cashout
// Validates elapsed time vs server crash_point; if still below crash_point, credits payout!
router.post('/cashout', async (req, res) => {
  const { telegram_id, round_token } = req.body || {};
  if (!telegram_id || !round_token) {
    return res.status(400).json({ error: 'telegram_id and round_token are required' });
  }

  const tgAuth = requireTelegramWebApp(req, res, telegram_id);
  if (!tgAuth.ok) return;

  const tidStr = String(telegram_id);
  await ensureSchema();
  const client = await pool.connect();

  try {
    await client.query('BEGIN');
    const cfg = await getCrashConfig(client);

    const roundRes = await client.query(
      `SELECT * FROM crash_rounds WHERE round_token = $1 AND telegram_id::text = $2 FOR UPDATE`,
      [String(round_token), tidStr]
    );
    if (roundRes.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Round not found' });
    }

    const round = roundRes.rows[0];
    const curr = round.currency;
    const stake = parseFloat(round.bet_amount);
    const crashPoint = parseFloat(round.crash_point);

    if (round.status !== 'running') {
      const uRes = await client.query('SELECT dogs_balance, gram_balance FROM users WHERE telegram_id::text = $1', [tidStr]);
      await client.query('COMMIT');
      return res.json({
        success: true,
        crashed: round.status === 'crashed',
        status: round.status,
        crash_point: crashPoint,
        cashout_multiplier: round.cashout_multiplier ? parseFloat(round.cashout_multiplier) : null,
        payout_amount: parseFloat(round.payout_amount || 0),
        dogs_balance: parseFloat(uRes.rows[0]?.dogs_balance || 0),
        gram_balance: parseFloat(uRes.rows[0]?.gram_balance || 0),
      });
    }

    const elapsedMs = Math.max(0, Date.now() - new Date(round.started_at).getTime());
    const liveMult = multiplierAtElapsedMs(elapsedMs);
    const autoTarget = round.auto_cashout ? parseFloat(round.auto_cashout) : null;

    // If crash_point <= 1.00 or live multiplier reached/passed crash_point => BUSTED!
    if (crashPoint <= 1.0 || liveMult >= crashPoint) {
      await client.query(
        `UPDATE crash_rounds SET status = 'crashed', ended_at = NOW() WHERE id = $1`,
        [round.id]
      );
      const uRes = await client.query('SELECT dogs_balance, gram_balance FROM users WHERE telegram_id::text = $1', [tidStr]);
      await client.query('COMMIT');
      return res.json({
        success: true,
        crashed: true,
        status: 'crashed',
        crash_point: crashPoint,
        cashout_multiplier: null,
        payout_amount: 0,
        dogs_balance: parseFloat(uRes.rows[0]?.dogs_balance || 0),
        gram_balance: parseFloat(uRes.rows[0]?.gram_balance || 0),
        message: `💥 Crashed at ${crashPoint.toFixed(2)}x!`,
      });
    }

    // Valid cashout! Clamp to autoTarget if set and reached, and enforce max profit cap
    let cashoutMult = Math.max(1.01, liveMult);
    if (autoTarget && cashoutMult > autoTarget) {
      cashoutMult = autoTarget;
    }

    const maxProfit = curr === 'DOGS'
      ? Number(cfg.max_dogs_profit ?? 25000)
      : Number(cfg.max_gram_profit ?? 2.5);

    const rawPayout = stake * cashoutMult;
    const cappedPayout = Math.min(rawPayout, stake + maxProfit);
    const finalPayout = curr === 'GRAM'
      ? Math.floor(cappedPayout * 10000) / 10000
      : Math.floor(cappedPayout * 100) / 100;

    const col = curr === 'DOGS' ? 'dogs_balance' : 'gram_balance';
    const uRes = await client.query(
      `UPDATE users SET ${col} = ${col} + $1 WHERE telegram_id::text = $2 RETURNING dogs_balance, gram_balance`,
      [finalPayout, tidStr]
    );

    await client.query(
      `UPDATE crash_rounds
       SET status = 'cashed_out', cashout_multiplier = $1, payout_amount = $2, ended_at = NOW()
       WHERE id = $3`,
      [cashoutMult, finalPayout, round.id]
    );

    await client.query('COMMIT');

    res.json({
      success: true,
      crashed: false,
      status: 'cashed_out',
      crash_point: crashPoint,
      cashout_multiplier: cashoutMult,
      payout_amount: finalPayout,
      profit: parseFloat((finalPayout - stake).toFixed(curr === 'GRAM' ? 4 : 2)),
      dogs_balance: parseFloat(uRes.rows[0]?.dogs_balance || 0),
      gram_balance: parseFloat(uRes.rows[0]?.gram_balance || 0),
      message: `🚀 Cashed out at ${cashoutMult.toFixed(2)}x (+${(finalPayout - stake).toFixed(curr === 'GRAM' ? 4 : 0)} ${curr})!`,
    });
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    console.error('[Crash] /cashout error:', err);
    res.status(500).json({ error: 'Internal server error' });
  } finally {
    client.release();
  }
});

// POST /api/crash/check
// Called by client when rocket reaches crash threshold or needs live server status
router.post('/check', async (req, res) => {
  const { telegram_id, round_token } = req.body || {};
  if (!telegram_id || !round_token) {
    return res.status(400).json({ error: 'telegram_id and round_token are required' });
  }

  const tidStr = String(telegram_id);
  await ensureSchema();

  try {
    const roundRes = await pool.query(
      `SELECT id, currency, bet_amount, crash_point, cashout_multiplier, payout_amount, status, started_at
       FROM crash_rounds
       WHERE round_token = $1 AND telegram_id::text = $2`,
      [String(round_token), tidStr]
    );
    if (roundRes.rows.length === 0) return res.status(404).json({ error: 'Round not found' });

    const r = roundRes.rows[0];
    const crashPoint = parseFloat(r.crash_point);
    const elapsedMs = Math.max(0, Date.now() - new Date(r.started_at).getTime());
    const liveMult = multiplierAtElapsedMs(elapsedMs);

    if (r.status === 'running' && (crashPoint <= 1.0 || liveMult >= crashPoint)) {
      await pool.query(
        `UPDATE crash_rounds SET status = 'crashed', ended_at = NOW() WHERE id = $1 AND status = 'running'`,
        [r.id]
      );
      return res.json({
        success: true,
        crashed: true,
        status: 'crashed',
        crash_point: crashPoint,
        current_multiplier: crashPoint,
      });
    }

    res.json({
      success: true,
      crashed: r.status === 'crashed',
      status: r.status,
      crash_point: r.status === 'running' ? null : crashPoint,
      current_multiplier: r.status === 'running' ? liveMult : crashPoint,
      payout_amount: parseFloat(r.payout_amount || 0),
    });
  } catch (err) {
    console.error('[Crash] /check error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

module.exports = router;
module.exports.generateCrashPoint = generateCrashPoint;
module.exports.multiplierAtElapsedMs = multiplierAtElapsedMs;
module.exports.DEFAULT_CRASH_CONFIG = DEFAULT_CRASH_CONFIG;
