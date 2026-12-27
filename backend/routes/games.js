const express = require('express');
const crypto = require('crypto');
const router = express.Router();
const { pool } = require('../db');

const TOTAL_DAILY_CAP = 60;
const MIN_CLAIM_COOLDOWN_SEC = 15;
const MAX_SESSION_AGE_SEC = 600; // 10 minutes

const GAMES_CONFIG = {
  bone_catch: {
    game_key: 'bone_catch',
    name: 'Catch the Bone',
    reward_per_win: 10,
    daily_cap: 30,
    min_play_seconds: 8,
    target_score: 8,
  },
  whack_dog: {
    game_key: 'whack_dog',
    name: 'Whack-a-Dog',
    reward_per_win: 10,
    daily_cap: 30,
    min_play_seconds: 8,
    target_score: 10,
  },
};

const WINDOW_HOURS = 24;
const inFlightClaims = new Set();
let _schemaReady = false;

async function ensureSchema() {
  if (_schemaReady) return;
  await pool.query(`
    CREATE TABLE IF NOT EXISTS game_sessions (
      id SERIAL PRIMARY KEY,
      session_token VARCHAR(64) UNIQUE NOT NULL,
      telegram_id BIGINT NOT NULL,
      game_key VARCHAR(32) NOT NULL,
      started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      claimed_at TIMESTAMPTZ,
      reward_dogs NUMERIC(12,4) DEFAULT 0,
      score INT DEFAULT 0,
      status VARCHAR(16) NOT NULL DEFAULT 'started'
    );
    CREATE INDEX IF NOT EXISTS idx_game_sessions_tid_game ON game_sessions (telegram_id, game_key, claimed_at DESC);
    CREATE INDEX IF NOT EXISTS idx_game_sessions_tid_claimed ON game_sessions (telegram_id, claimed_at DESC) WHERE status = 'claimed';
  `);
  _schemaReady = true;
}

async function getGlobalEarnedToday(db, tidStr) {
  const res = await db.query(
    `SELECT COALESCE(SUM(reward_dogs), 0)::numeric AS earned,
            MAX(claimed_at) AS last_claim
     FROM game_sessions
     WHERE telegram_id::text = $1
       AND status = 'claimed'
       AND claimed_at >= NOW() - INTERVAL '${WINDOW_HOURS} hours'`,
    [tidStr]
  );
  return {
    earned: parseFloat(res.rows[0]?.earned || 0),
    lastClaimAt: res.rows[0]?.last_claim || null,
  };
}

async function getGameStats(db, tidStr, gameKey) {
  const cfg = GAMES_CONFIG[gameKey];
  const res = await db.query(
    `SELECT COALESCE(SUM(reward_dogs), 0)::numeric AS earned,
            COUNT(*)::int AS wins,
            MIN(claimed_at) AS oldest_in_window
     FROM game_sessions
     WHERE telegram_id::text = $1
       AND game_key = $2
       AND status = 'claimed'
       AND claimed_at >= NOW() - INTERVAL '${WINDOW_HOURS} hours'`,
    [tidStr, gameKey]
  );

  const earned = parseFloat(res.rows[0]?.earned || 0);
  const wins = parseInt(res.rows[0]?.wins || 0, 10) || 0;
  const remaining = Math.max(0, cfg.daily_cap - earned);
  const oldestMs = res.rows[0]?.oldest_in_window
    ? new Date(res.rows[0].oldest_in_window).getTime()
    : null;
  const resetsAt =
    remaining <= 0 && oldestMs
      ? new Date(oldestMs + WINDOW_HOURS * 3600 * 1000).toISOString()
      : null;

  return {
    game_key: gameKey,
    name: cfg.name,
    reward_per_win: cfg.reward_per_win,
    daily_cap: cfg.daily_cap,
    target_score: cfg.target_score,
    earned_today: earned,
    remaining_today: remaining,
    wins_today: wins,
    can_play: remaining >= cfg.reward_per_win,
    resets_at: resetsAt,
  };
}

// GET /api/games/overview/:telegram_id
router.get('/overview/:telegram_id(\\d+)', async (req, res) => {
  const tidStr = String(req.params.telegram_id);
  try {
    await ensureSchema();
    const [uRes, boneStats, whackStats, globalStats] = await Promise.all([
      pool.query('SELECT dogs_balance FROM users WHERE telegram_id::text = $1 LIMIT 1', [tidStr]),
      getGameStats(pool, tidStr, 'bone_catch'),
      getGameStats(pool, tidStr, 'whack_dog'),
      getGlobalEarnedToday(pool, tidStr),
    ]);

    const globalRemaining = Math.max(0, TOTAL_DAILY_CAP - globalStats.earned);
    const games = [boneStats, whackStats].map((g) => ({
      ...g,
      can_play: g.can_play && globalRemaining >= g.reward_per_win,
    }));

    res.json({
      success: true,
      server_now: new Date().toISOString(),
      dogs_balance: parseFloat(uRes.rows[0]?.dogs_balance || 0),
      total_earned_today: globalStats.earned,
      total_daily_cap: TOTAL_DAILY_CAP,
      games,
    });
  } catch (err) {
    console.error('[Games] /overview error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// POST /api/games/start
router.post('/start', async (req, res) => {
  const { telegram_id, game_key } = req.body || {};
  if (!telegram_id || !game_key) {
    return res.status(400).json({ error: 'telegram_id and game_key are required' });
  }
  const cfg = GAMES_CONFIG[game_key];
  if (!cfg) {
    return res.status(400).json({ error: 'Invalid game selected.' });
  }

  const { requireTelegramWebApp } = require('../utils/telegramAuth');
  const tgAuth = requireTelegramWebApp(req, res, telegram_id);
  if (!tgAuth.ok) return;

  const tidStr = String(telegram_id);
  try {
    await ensureSchema();
    const userRes = await pool.query(
      'SELECT telegram_id, is_banned FROM users WHERE telegram_id::text = $1 LIMIT 1',
      [tidStr]
    );
    if (userRes.rows.length === 0) return res.status(404).json({ error: 'User not found' });
    if (userRes.rows[0].is_banned) return res.status(403).json({ error: 'Account suspended' });

    const [stats, globalStats] = await Promise.all([
      getGameStats(pool, tidStr, game_key),
      getGlobalEarnedToday(pool, tidStr),
    ]);

    if (globalStats.earned >= TOTAL_DAILY_CAP) {
      return res.status(400).json({
        error: `Daily Arcade limit reached (${TOTAL_DAILY_CAP}/${TOTAL_DAILY_CAP} DOGS). Come back tomorrow!`,
      });
    }

    if (!stats.can_play) {
      return res.status(400).json({
        error: `Daily limit reached for ${cfg.name} (${cfg.daily_cap}/${cfg.daily_cap} DOGS). Come back later!`,
        resets_at: stats.resets_at,
      });
    }

    const token = crypto.randomBytes(24).toString('hex');
    await pool.query(
      `INSERT INTO game_sessions (session_token, telegram_id, game_key, started_at, status)
       VALUES ($1, $2::bigint, $3, NOW(), 'started')`,
      [token, tidStr, game_key]
    );

    res.json({
      success: true,
      session_token: token,
      game_key,
      reward_per_win: cfg.reward_per_win,
      target_score: cfg.target_score,
      started_at: new Date().toISOString(),
    });
  } catch (err) {
    console.error('[Games] /start error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// POST /api/games/claim
// Strict anti-spam: in-flight mutex + FOR UPDATE lock + ad_completed check +
// min play time + session expiry + 15s claim cooldown + per-game 30 cap + global 60 cap
router.post('/claim', async (req, res) => {
  const { telegram_id, session_token, score, ad_completed } = req.body || {};
  if (!telegram_id || !session_token) {
    return res.status(400).json({ error: 'telegram_id and session_token are required' });
  }

  if (ad_completed !== true) {
    return res.status(400).json({ error: 'Please complete the rewarded ad first to claim your DOGS reward.' });
  }

  const { requireTelegramWebApp } = require('../utils/telegramAuth');
  const tgAuth = requireTelegramWebApp(req, res, telegram_id);
  if (!tgAuth.ok) return;

  const tidStr = String(telegram_id);
  if (inFlightClaims.has(tidStr)) {
    return res.status(429).json({ error: 'Claim already processing. Please wait.' });
  }
  inFlightClaims.add(tidStr);

  const client = await pool.connect();

  try {
    await ensureSchema();
    await client.query('BEGIN');

    // Lock user row to strictly serialize concurrent claims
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

    const sessRes = await client.query(
      `SELECT * FROM game_sessions
       WHERE session_token = $1 AND telegram_id::text = $2
       FOR UPDATE`,
      [String(session_token), tidStr]
    );
    if (sessRes.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Game session not found or expired.' });
    }

    const sess = sessRes.rows[0];
    if (sess.status === 'claimed') {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'Reward for this round was already claimed.' });
    }

    const cfg = GAMES_CONFIG[sess.game_key];
    if (!cfg) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'Invalid game key.' });
    }

    const elapsedSec = (Date.now() - new Date(sess.started_at).getTime()) / 1000;
    if (elapsedSec < cfg.min_play_seconds) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'Round completed too quickly. Please finish the round normally.' });
    }
    if (elapsedSec > MAX_SESSION_AGE_SEC) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'Game session expired. Please start a new round.' });
    }

    const numericScore = Math.max(0, parseInt(score || 0, 10) || 0);
    if (numericScore < cfg.target_score) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: `Reach score ${cfg.target_score} to claim +${cfg.reward_per_win} DOGS!` });
    }

    // Anti-bot: block robotic identical score farming (>= 3 identical scores in same game within 24h)
    const identicalScoreRes = await client.query(
      `SELECT COUNT(*)::int AS cnt
       FROM game_sessions
       WHERE telegram_id::text = $1
         AND game_key = $2
         AND score = $3
         AND status = 'claimed'
         AND claimed_at >= NOW() - INTERVAL '24 hours'`,
      [tidStr, sess.game_key, numericScore]
    );
    if ((identicalScoreRes.rows[0]?.cnt || 0) >= 3) {
      await client.query('ROLLBACK');
      return res.status(429).json({ error: 'Unusual identical score pattern detected. Please play normally.' });
    }

    // Check BOTH global 60 DOGS/24h cap and 15s cooldown between claims
    const globalStats = await getGlobalEarnedToday(client, tidStr);
    if (globalStats.lastClaimAt) {
      const secsSinceClaim = (Date.now() - new Date(globalStats.lastClaimAt).getTime()) / 1000;
      if (secsSinceClaim < MIN_CLAIM_COOLDOWN_SEC) {
        const waitLeft = Math.ceil(MIN_CLAIM_COOLDOWN_SEC - secsSinceClaim);
        await client.query('ROLLBACK');
        return res.status(429).json({ error: `Please wait ${waitLeft}s before claiming another game reward.` });
      }
    }

    const globalRemaining = Math.max(0, TOTAL_DAILY_CAP - globalStats.earned);
    if (globalRemaining <= 0) {
      await client.query('ROLLBACK');
      return res.status(400).json({
        error: `Daily Arcade limit reached (${TOTAL_DAILY_CAP}/${TOTAL_DAILY_CAP} DOGS).`,
      });
    }

    // Check per-game 30 DOGS/24h cap
    const stats = await getGameStats(client, tidStr, sess.game_key);
    if (!stats.can_play || stats.remaining_today <= 0) {
      await client.query('ROLLBACK');
      return res.status(400).json({
        error: `Daily limit reached for ${cfg.name} (${cfg.daily_cap}/${cfg.daily_cap} DOGS).`,
        resets_at: stats.resets_at,
      });
    }

    const award = Math.min(cfg.reward_per_win, stats.remaining_today, globalRemaining);

    const updUser = await client.query(
      `UPDATE users
       SET dogs_balance = COALESCE(dogs_balance, 0) + $1
       WHERE telegram_id::text = $2
       RETURNING dogs_balance`,
      [award, tidStr]
    );

    await client.query(
      `UPDATE game_sessions
       SET status = 'claimed', claimed_at = NOW(), reward_dogs = $1, score = $2
       WHERE id = $3`,
      [award, numericScore, sess.id]
    );

    const newStats = await getGameStats(client, tidStr, sess.game_key);
    await client.query('COMMIT');

    res.json({
      success: true,
      awarded_dogs: award,
      new_dogs_balance: parseFloat(updUser.rows[0]?.dogs_balance || 0),
      game: newStats,
      message: `+${award} DOGS added to your balance! (${newStats.earned_today}/${newStats.daily_cap} today)`,
    });
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    console.error('[Games] /claim error:', err);
    res.status(500).json({ error: 'Internal server error' });
  } finally {
    client.release();
    inFlightClaims.delete(tidStr);
  }
});

module.exports = router;
