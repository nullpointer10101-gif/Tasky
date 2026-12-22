const express = require('express');
const crypto = require('crypto');
const router = express.Router();
const { pool } = require('../db');

const GAMES_CONFIG = {
  bone_catch: {
    game_key: 'bone_catch',
    name: 'Catch the Bone',
    reward_per_win: 10,
    daily_cap: 30,
    min_play_seconds: 6,
    target_score: 8,
  },
  memory_match: {
    game_key: 'memory_match',
    name: 'Memory Match',
    reward_per_win: 10,
    daily_cap: 30,
    min_play_seconds: 5,
    target_score: 6,
  },
};

const WINDOW_HOURS = 24;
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
  `);
  _schemaReady = true;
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
    const [uRes, boneStats, memoryStats] = await Promise.all([
      pool.query('SELECT dogs_balance FROM users WHERE telegram_id::text = $1 LIMIT 1', [tidStr]),
      getGameStats(pool, tidStr, 'bone_catch'),
      getGameStats(pool, tidStr, 'memory_match'),
    ]);

    const games = [boneStats, memoryStats];
    const totalEarned = games.reduce((sum, g) => sum + g.earned_today, 0);
    const totalCap = games.reduce((sum, g) => sum + g.daily_cap, 0);

    res.json({
      success: true,
      server_now: new Date().toISOString(),
      dogs_balance: parseFloat(uRes.rows[0]?.dogs_balance || 0),
      total_earned_today: totalEarned,
      total_daily_cap: totalCap,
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

    const stats = await getGameStats(pool, tidStr, game_key);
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
router.post('/claim', async (req, res) => {
  const { telegram_id, session_token, score } = req.body || {};
  if (!telegram_id || !session_token) {
    return res.status(400).json({ error: 'telegram_id and session_token are required' });
  }

  const { requireTelegramWebApp } = require('../utils/telegramAuth');
  const tgAuth = requireTelegramWebApp(req, res, telegram_id);
  if (!tgAuth.ok) return;

  const tidStr = String(telegram_id);
  const client = await pool.connect();

  try {
    await ensureSchema();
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
      return res.status(400).json({ error: 'Round completed too quickly. Please play normally.' });
    }

    const numericScore = Math.max(0, parseInt(score || 0, 10) || 0);
    if (numericScore < cfg.target_score) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: `Reach score ${cfg.target_score} to claim +${cfg.reward_per_win} DOGS!` });
    }

    const stats = await getGameStats(client, tidStr, sess.game_key);
    if (!stats.can_play) {
      await client.query('ROLLBACK');
      return res.status(400).json({
        error: `Daily limit reached for ${cfg.name} (${cfg.daily_cap}/${cfg.daily_cap} DOGS).`,
        resets_at: stats.resets_at,
      });
    }

    const award = Math.min(cfg.reward_per_win, stats.remaining_today);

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
  }
});

module.exports = router;
