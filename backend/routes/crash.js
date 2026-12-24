const express = require('express');
const crypto = require('crypto');
const router = express.Router();
const { pool } = require('../db');
const { requireTelegramWebApp } = require('../utils/telegramAuth');

const GROWTH_RATE = 0.065; // multiplier(t) = exp(0.065 * t_seconds)
const BETTING_DURATION_MS = 9000; // 9s betting window between rounds
const CRASHED_PAUSE_MS = 3500; // 3.5s crash display before next round

const DEFAULT_CRASH_CONFIG = {
  enabled: true,
  min_gram_bet: 0.1,
  max_gram_bet: 5.0,
  min_deposit_gram: 0.1,
  max_gram_profit: 2.5,
  house_edge_pct: 15, // 15% house edge (low-reward BC.Game/Stake curve)
  instant_crash_pct: 12, // 12% instant 1.00x bust rate
  hard_cap_multiplier: 15.0,
};

let _schemaReady = false;
async function ensureSchema() {
  if (_schemaReady) return;
  await pool.query(`
    CREATE TABLE IF NOT EXISTS crash_global_rounds (
      id SERIAL PRIMARY KEY,
      round_number INT NOT NULL,
      crash_point NUMERIC(10, 2) NOT NULL,
      status VARCHAR(20) NOT NULL DEFAULT 'betting',
      betting_ends_at TIMESTAMPTZ NOT NULL,
      launched_at TIMESTAMPTZ,
      crashed_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_crash_global_status ON crash_global_rounds (id DESC);

    CREATE TABLE IF NOT EXISTS crash_rounds (
      id SERIAL PRIMARY KEY,
      round_token VARCHAR(64) UNIQUE NOT NULL,
      global_round_id INT,
      telegram_id BIGINT NOT NULL,
      currency VARCHAR(10) NOT NULL,
      bet_amount NUMERIC(18, 4) NOT NULL,
      crash_point NUMERIC(10, 2) NOT NULL,
      cashout_multiplier NUMERIC(10, 2),
      payout_amount NUMERIC(18, 4) DEFAULT 0,
      auto_cashout NUMERIC(10, 2),
      status VARCHAR(20) NOT NULL DEFAULT 'queued',
      started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      ended_at TIMESTAMPTZ
    );
    ALTER TABLE crash_rounds ADD COLUMN IF NOT EXISTS global_round_id INT;
    CREATE INDEX IF NOT EXISTS idx_crash_rounds_tid ON crash_rounds (telegram_id, started_at DESC);
    CREATE INDEX IF NOT EXISTS idx_crash_rounds_global ON crash_rounds (global_round_id, status);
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
 * - ~12%+ instant 1.00x busts
 * - Inverse-uniform distribution scaled by (1 - houseEdge)
 * - Compressed above 1.8x so big multipliers stay rare
 */
function generateCrashPoint({ betAmount = 1000, currency = 'DOGS', recentWins = 0, cfg = DEFAULT_CRASH_CONFIG } = {}) {
  const randFloat = () => crypto.randomBytes(4).readUInt32BE(0) / 0x100000000;

  const stakeRatio = currency === 'GRAM'
    ? Math.min(1, betAmount / Math.max(1, Number(cfg.max_gram_bet || 5)))
    : Math.min(1, betAmount / Math.max(1000, Number(cfg.max_dogs_bet || 50000)));

  const instantBustProb = Math.min(
    0.30,
    (Number(cfg.instant_crash_pct ?? 12) / 100) + stakeRatio * 0.05 + Math.min(3, recentWins) * 0.02
  );

  if (randFloat() < instantBustProb) {
    return 1.0;
  }

  const baseEdge = Number(cfg.house_edge_pct ?? 15) / 100;
  const effectiveEdge = Math.min(0.32, baseEdge + stakeRatio * 0.05 + Math.min(3, recentWins) * 0.02);
  const rtp = Math.max(0.55, 1 - effectiveEdge);

  const u = Math.min(0.999999, randFloat());
  let rawMult = rtp / (1 - u);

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

// ─── GLOBAL AUTO-LOOPING ROUND ENGINE ─────────────────────────────────────────
const AMBIENT_NAMES = [
  'CryptoWolf', 'TonWhale', 'MoonBoy99', 'DogsKing', 'LuckyAce',
  'AlphaFox', 'DiamondHand', 'RocketMan', 'SatoshiJr', 'JettonPro',
  'ViktorTON', 'NadiaCrypto', 'AliTrader', 'ZaraGem', 'LeoPump',
  'MayaTon', 'KiranWeb3', 'SamirX', 'ElenaMoon', 'OmarStake',
  'RohanMint', 'TaraCoin', 'MaxV4', 'NinaDrop', 'ArjunBot',
  'DariaDefi', 'FaisalTON', 'LinaStar', 'KobeNode', 'SanaVault',
  'TarikSwap', 'YusufJet', 'IrisPlay', 'DevonHash', 'ChloeTon',
  'NoorApex', 'RafiMoon', 'VeraGem', 'ZaydPro', 'MiloSpin'
];

let globalRoundState = null; // { id, round_number, crash_point, status, betting_ends_at_ms, launched_at_ms, crashed_at_ms, ambient_bets }
let recentTrendsCache = [];
let _engineTickBusy = false;
let _engineTimer = null;

let previousRoundPlayers = [];

function buildAmbientBets(roundNum, crashPoint) {
  const count = 4 + Math.floor(Math.random() * 17); // Random 4..20 players per round

  // Keep ~45%-60% of previous round's players so it feels like a real persistent room,
  // then fill the rest with unique new players from AMBIENT_NAMES.
  const carryCount = previousRoundPlayers.length > 0
    ? Math.min(count - 1, Math.max(2, Math.floor(count * (0.4 + Math.random() * 0.2))))
    : 0;

  const shuffledPrev = [...previousRoundPlayers];
  for (let i = shuffledPrev.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [shuffledPrev[i], shuffledPrev[j]] = [shuffledPrev[j], shuffledPrev[i]];
  }
  const keptNames = shuffledPrev.slice(0, carryCount);
  const keptSet = new Set(keptNames);

  const remainingPool = AMBIENT_NAMES.filter((n) => !keptSet.has(n));
  for (let i = remainingPool.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [remainingPool[i], remainingPool[j]] = [remainingPool[j], remainingPool[i]];
  }

  const selectedNames = [...keptNames, ...remainingPool.slice(0, Math.max(0, count - keptNames.length))];
  // Shuffle final join order so returning & new players trickle in naturally
  for (let i = selectedNames.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [selectedNames[i], selectedNames[j]] = [selectedNames[j], selectedNames[i]];
  }
  previousRoundPlayers = selectedNames;

  const bets = [];
  for (let i = 0; i < selectedNames.length; i++) {
    const amt = [0.1, 0.15, 0.2, 0.25, 0.5, 0.75, 1.0][(roundNum + i * 3) % 7];
    const target = [1.14, 1.25, 1.38, 1.52, 1.78, 2.15, 2.85][(roundNum + i * 2) % 7];
    const won = crashPoint > target;
    // Stagger join times across the 9s betting window so players appear 1 by 1
    const joinDelayMs = Math.round(((i + 0.5) / selectedNames.length) * (BETTING_DURATION_MS - 800));
    bets.push({
      id: `amb_${roundNum}_${i}`,
      player: selectedNames[i],
      currency: 'GRAM',
      bet_amount: amt,
      auto_target: target,
      won,
      join_delay_ms: joinDelayMs,
    });
  }
  return bets;
}

async function createNextGlobalRound() {
  await ensureSchema();
  const lastRes = await pool.query('SELECT COALESCE(MAX(round_number), 100) AS max_num FROM crash_global_rounds');
  const nextNum = parseInt(lastRes.rows[0]?.max_num || 100, 10) + 1;
  const cfg = await getCrashConfig();
  const crashPoint = generateCrashPoint({ betAmount: 0.1, currency: 'GRAM', recentWins: 0, cfg });
  const bettingEndsAt = new Date(Date.now() + BETTING_DURATION_MS);

  const ins = await pool.query(
    `INSERT INTO crash_global_rounds (round_number, crash_point, status, betting_ends_at)
     VALUES ($1, $2, 'betting', $3)
     RETURNING *`,
    [nextNum, crashPoint, bettingEndsAt]
  );
  const row = ins.rows[0];
  const roundStartedMs = bettingEndsAt.getTime() - BETTING_DURATION_MS;
  globalRoundState = {
    id: row.id,
    round_number: row.round_number,
    crash_point: parseFloat(row.crash_point),
    status: 'betting',
    round_started_at_ms: roundStartedMs,
    betting_ends_at_ms: bettingEndsAt.getTime(),
    launched_at_ms: null,
    crashed_at_ms: null,
    ambient_bets: buildAmbientBets(row.round_number, parseFloat(row.crash_point)),
  };

  // Attach any pre-queued next-round bets into this new betting round
  await pool.query(
    `UPDATE crash_rounds
     SET global_round_id = $1, crash_point = $2
     WHERE status = 'queued' AND global_round_id IS NULL`,
    [row.id, crashPoint]
  );
}

async function settleAutoCashoutsForRound(roundState, liveMult) {
  if (!roundState || roundState.status !== 'flying') return;
  const cfg = await getCrashConfig();

  const candidates = await pool.query(
    `SELECT * FROM crash_rounds
     WHERE global_round_id = $1
       AND status = 'running'
       AND auto_cashout IS NOT NULL
       AND auto_cashout <= $2
       AND auto_cashout < $3`,
    [roundState.id, liveMult, roundState.crash_point]
  );

  for (const bet of candidates.rows) {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const lockRes = await client.query(
        `SELECT * FROM crash_rounds WHERE id = $1 AND status = 'running' FOR UPDATE`,
        [bet.id]
      );
      if (lockRes.rows.length === 0) {
        await client.query('ROLLBACK');
        continue;
      }
      const b = lockRes.rows[0];
      const curr = b.currency;
      const stake = parseFloat(b.bet_amount);
      const cashoutMult = parseFloat(b.auto_cashout);
      const maxProfit = curr === 'DOGS' ? Number(cfg.max_dogs_profit ?? 25000) : Number(cfg.max_gram_profit ?? 2.5);
      const rawPayout = stake * cashoutMult;
      const capped = Math.min(rawPayout, stake + maxProfit);
      const finalPayout = curr === 'GRAM' ? Math.floor(capped * 10000) / 10000 : Math.floor(capped * 100) / 100;
      const col = curr === 'DOGS' ? 'dogs_balance' : 'gram_balance';

      await client.query(`UPDATE users SET ${col} = ${col} + $1 WHERE telegram_id = $2`, [finalPayout, b.telegram_id]);
      await client.query(
        `UPDATE crash_rounds SET status = 'cashed_out', cashout_multiplier = $1, payout_amount = $2, ended_at = NOW() WHERE id = $3`,
        [cashoutMult, finalPayout, b.id]
      );
      await client.query('COMMIT');
    } catch (_) {
      await client.query('ROLLBACK').catch(() => {});
    } finally {
      client.release();
    }
  }
}

async function tickGlobalCrashEngine() {
  if (_engineTickBusy) return;
  _engineTickBusy = true;
  try {
    await ensureSchema();

    if (!globalRoundState) {
      // Load recent trends
      const trRes = await pool.query(
        `SELECT round_number, crash_point FROM crash_global_rounds WHERE status = 'crashed' ORDER BY id DESC LIMIT 20`
      );
      recentTrendsCache = trRes.rows.map((r) => ({
        round_number: r.round_number,
        crash_point: parseFloat(r.crash_point),
      }));

      // Close any stale non-crashed rounds from before restart
      await pool.query(
        `UPDATE crash_global_rounds SET status = 'crashed', crashed_at = NOW() WHERE status != 'crashed'`
      );
      await pool.query(
        `UPDATE crash_rounds SET status = 'crashed', ended_at = NOW() WHERE status = 'running'`
      );
      await createNextGlobalRound();
      return;
    }

    const now = Date.now();

    if (globalRoundState.status === 'betting') {
      if (now >= globalRoundState.betting_ends_at_ms) {
        const launchedAt = new Date(now);
        await pool.query(
          `UPDATE crash_global_rounds SET status = 'flying', launched_at = $1 WHERE id = $2`,
          [launchedAt, globalRoundState.id]
        );
        await pool.query(
          `UPDATE crash_rounds SET status = 'running', started_at = $1 WHERE global_round_id = $2 AND status = 'queued'`,
          [launchedAt, globalRoundState.id]
        );
        globalRoundState.status = 'flying';
        globalRoundState.launched_at_ms = now;
      }
    }

    if (globalRoundState.status === 'flying') {
      const elapsedMs = Math.max(0, now - globalRoundState.launched_at_ms);
      const liveMult = multiplierAtElapsedMs(elapsedMs);

      if (globalRoundState.crash_point <= 1.0 || liveMult >= globalRoundState.crash_point) {
        const crashedAt = new Date(now);
        await pool.query(
          `UPDATE crash_global_rounds SET status = 'crashed', crashed_at = $1 WHERE id = $2`,
          [crashedAt, globalRoundState.id]
        );
        await pool.query(
          `UPDATE crash_rounds SET status = 'crashed', ended_at = $1 WHERE global_round_id = $2 AND status = 'running'`,
          [crashedAt, globalRoundState.id]
        );
        globalRoundState.status = 'crashed';
        globalRoundState.crashed_at_ms = now;
        recentTrendsCache = [
          { round_number: globalRoundState.round_number, crash_point: globalRoundState.crash_point },
          ...recentTrendsCache,
        ].slice(0, 20);
      } else {
        await settleAutoCashoutsForRound(globalRoundState, liveMult);
      }
    } else if (globalRoundState.status === 'crashed') {
      if (now >= globalRoundState.crashed_at_ms + CRASHED_PAUSE_MS) {
        await createNextGlobalRound();
      }
    }
  } catch (err) {
    console.error('[CrashEngine] tick error:', err.message);
  } finally {
    _engineTickBusy = false;
  }
}

function startGlobalCrashEngine() {
  if (_engineTimer) return;
  tickGlobalCrashEngine().catch(() => {});
  _engineTimer = setInterval(() => {
    tickGlobalCrashEngine().catch(() => {});
  }, 400);
}

// Start engine automatically when route is loaded
if (process.env.NODE_ENV !== 'test') {
  startGlobalCrashEngine();
}

// GET /api/crash/overview/:telegram_id (also used as live polling endpoint)
router.get('/overview/:telegram_id(\\d+)', async (req, res) => {
  const tidStr = String(req.params.telegram_id);
  try {
    await tickGlobalCrashEngine();
    const cfg = await getCrashConfig();

    const [userRes, myBetsRes, roundBetsRes] = await Promise.all([
      pool.query(
        'SELECT telegram_id, username, first_name, dogs_balance, gram_balance FROM users WHERE telegram_id::text = $1',
        [tidStr]
      ),
      pool.query(
        `SELECT id, round_token, global_round_id, currency, bet_amount, crash_point, cashout_multiplier, payout_amount, auto_cashout, status, started_at
         FROM crash_rounds
         WHERE telegram_id::text = $1
         ORDER BY id DESC
         LIMIT 15`,
        [tidStr]
      ),
      globalRoundState
        ? pool.query(
            `SELECT cr.id, cr.telegram_id, cr.currency, cr.bet_amount, cr.cashout_multiplier, cr.payout_amount, cr.status, u.username, u.first_name
             FROM crash_rounds cr
             LEFT JOIN users u ON u.telegram_id = cr.telegram_id
             WHERE cr.global_round_id = $1
             ORDER BY cr.id DESC
             LIMIT 20`,
            [globalRoundState.id]
          )
        : Promise.resolve({ rows: [] }),
    ]);

    if (userRes.rows.length === 0) {
      return res.status(404).json({ error: 'User not found' });
    }

    const user = userRes.rows[0];
    const now = Date.now();
    const st = globalRoundState;

    let liveMult = 1.0;
    let countdownMs = 0;
    if (st) {
      if (st.status === 'betting') {
        countdownMs = Math.max(0, st.betting_ends_at_ms - now);
      } else if (st.status === 'flying') {
        liveMult = multiplierAtElapsedMs(Math.max(0, now - st.launched_at_ms));
      } else if (st.status === 'crashed') {
        liveMult = st.crash_point;
      }
    }

    const myActiveBet = myBetsRes.rows.find(
      (b) =>
        (st && Number(b.global_round_id) === Number(st.id) && (b.status === 'queued' || b.status === 'running')) ||
        (b.status === 'queued' && b.global_round_id === null)
    ) || null;

    // Combine real bets + ambient live bets for BC.Game-style Live Feed
    const realLiveBets = roundBetsRes.rows.map((b) => ({
      id: `real_${b.id}`,
      player: b.username ? `@${b.username}` : (b.first_name || `User`),
      currency: b.currency,
      bet_amount: parseFloat(b.bet_amount),
      cashout_multiplier: b.cashout_multiplier ? parseFloat(b.cashout_multiplier) : null,
      payout_amount: parseFloat(b.payout_amount || 0),
      status: b.status,
      is_me: String(b.telegram_id) === tidStr,
    }));

    const bettingElapsedMs = st ? Math.max(0, now - (st.round_started_at_ms || (st.betting_ends_at_ms - BETTING_DURATION_MS))) : BETTING_DURATION_MS;
    const ambientFeed = (st?.ambient_bets || [])
      .filter((ab) => st?.status !== 'betting' || bettingElapsedMs >= (ab.join_delay_ms || 0))
      .map((ab) => {
        const cashed = st?.status !== 'betting' && ab.won && liveMult >= ab.auto_target;
        const busted = st?.status === 'crashed' && !cashed;
        return {
          id: ab.id,
          player: ab.player,
          currency: ab.currency,
          bet_amount: ab.bet_amount,
          cashout_multiplier: cashed ? ab.auto_target : null,
          payout_amount: cashed ? Number((ab.bet_amount * ab.auto_target).toFixed(3)) : 0,
          status: cashed ? 'cashed_out' : busted ? 'crashed' : (st?.status === 'betting' ? 'queued' : 'running'),
          is_me: false,
        };
      });

    res.json({
      success: true,
      enabled: cfg.enabled !== false,
      server_now: new Date(now).toISOString(),
      dogs_balance: parseFloat(user.dogs_balance || 0),
      gram_balance: parseFloat(user.gram_balance || 0),
      limits: {
        min_gram_bet: Number(cfg.min_gram_bet ?? 0.1),
        max_gram_bet: Number(cfg.max_gram_bet ?? 5.0),
        min_deposit_gram: Number(cfg.min_deposit_gram ?? 0.1),
        max_gram_profit: Number(cfg.max_gram_profit ?? 2.5),
      },
      growth_rate: GROWTH_RATE,
      global_round: st
        ? {
            id: st.id,
            round_number: st.round_number,
            status: st.status,
            countdown_ms: countdownMs,
            betting_duration_ms: BETTING_DURATION_MS,
            launched_at_ms: st.launched_at_ms,
            current_multiplier: liveMult,
            crash_point: st.status === 'crashed' ? st.crash_point : null,
          }
        : null,
      my_active_bet: myActiveBet
        ? {
            round_token: myActiveBet.round_token,
            global_round_id: myActiveBet.global_round_id,
            currency: myActiveBet.currency,
            bet_amount: parseFloat(myActiveBet.bet_amount),
            auto_cashout: myActiveBet.auto_cashout ? parseFloat(myActiveBet.auto_cashout) : null,
            status: myActiveBet.status,
            is_next_round: myActiveBet.global_round_id === null,
          }
        : null,
      trends: recentTrendsCache,
      live_bets: [...realLiveBets, ...ambientFeed],
      recent_rounds: myBetsRes.rows
        .filter((r) => r.status === 'cashed_out' || r.status === 'crashed')
        .map((r) => ({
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

// POST /api/crash/start (Place GRAM Bet — joins current betting round OR queues for next round!)
router.post('/start', async (req, res) => {
  const { telegram_id, currency, bet_amount, auto_cashout } = req.body || {};
  if (!telegram_id) return res.status(400).json({ error: 'telegram_id is required' });

  const tgAuth = requireTelegramWebApp(req, res, telegram_id);
  if (!tgAuth.ok) return;

  const curr = String(currency || 'GRAM').toUpperCase();
  if (curr !== 'GRAM') {
    return res.status(400).json({ error: 'Only GRAM is supported in Rocket Crash (Min 0.1 GRAM).' });
  }

  const stake = parseFloat(bet_amount);
  const autoTarget = auto_cashout !== undefined && auto_cashout !== null && auto_cashout !== ''
    ? parseFloat(auto_cashout)
    : null;

  if (autoTarget !== null && (!Number.isFinite(autoTarget) || autoTarget < 1.05 || autoTarget > 15)) {
    return res.status(400).json({ error: 'Auto cashout must be between 1.05x and 15.00x' });
  }

  await tickGlobalCrashEngine();
  const tidStr = String(telegram_id);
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

    // Prevent duplicate active/queued bet
    const existingBet = await client.query(
      `SELECT id FROM crash_rounds WHERE telegram_id::text = $1 AND status IN ('queued', 'running') LIMIT 1`,
      [tidStr]
    );
    if (existingBet.rows.length > 0) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'You already have a bet placed.' });
    }

    const currentBal = curr === 'DOGS'
      ? parseFloat(user.dogs_balance || 0)
      : parseFloat(user.gram_balance || 0);

    if (stake > currentBal) {
      await client.query('ROLLBACK');
      return res.status(400).json({
        error: curr === 'GRAM'
          ? `Insufficient GRAM balance (${currentBal.toFixed(4)} GRAM). Deposit GRAM to play!`
          : `Insufficient DOGS balance (${currentBal.toFixed(0)} DOGS available).`
      });
    }

    // Deduct stake atomically
    const col = curr === 'DOGS' ? 'dogs_balance' : 'gram_balance';
    const updRes = await client.query(
      `UPDATE users SET ${col} = ${col} - $1 WHERE telegram_id::text = $2 RETURNING dogs_balance, gram_balance`,
      [stake, tidStr]
    );

    const isBettingNow = globalRoundState && globalRoundState.status === 'betting';
    const globalRoundId = isBettingNow ? globalRoundState.id : null;
    const crashPoint = isBettingNow ? globalRoundState.crash_point : 1.0;
    const roundToken = crypto.randomBytes(16).toString('hex');

    await client.query(
      `INSERT INTO crash_rounds (round_token, global_round_id, telegram_id, currency, bet_amount, crash_point, auto_cashout, status)
       VALUES ($1, $2, $3, $4, $5, $6, $7, 'queued')`,
      [roundToken, globalRoundId, tidStr, curr, stake, crashPoint, autoTarget]
    );

    await client.query('COMMIT');

    res.json({
      success: true,
      round_token: roundToken,
      currency: curr,
      bet_amount: stake,
      auto_cashout: autoTarget,
      queued_for_next: !isBettingNow,
      message: isBettingNow ? 'Bet placed for current round!' : 'Bet queued for next round!',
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
router.post('/cashout', async (req, res) => {
  const { telegram_id, round_token } = req.body || {};
  if (!telegram_id || !round_token) {
    return res.status(400).json({ error: 'telegram_id and round_token are required' });
  }

  const tgAuth = requireTelegramWebApp(req, res, telegram_id);
  if (!tgAuth.ok) return;

  await tickGlobalCrashEngine();
  const tidStr = String(telegram_id);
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
      return res.status(404).json({ error: 'Bet not found' });
    }

    const round = roundRes.rows[0];
    const curr = round.currency;
    const stake = parseFloat(round.bet_amount);

    if (round.status === 'queued') {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'Round has not launched yet!' });
    }

    if (round.status !== 'running') {
      const uRes = await client.query('SELECT dogs_balance, gram_balance FROM users WHERE telegram_id::text = $1', [tidStr]);
      await client.query('COMMIT');
      return res.json({
        success: true,
        crashed: round.status === 'crashed',
        status: round.status,
        crash_point: parseFloat(round.crash_point),
        cashout_multiplier: round.cashout_multiplier ? parseFloat(round.cashout_multiplier) : null,
        payout_amount: parseFloat(round.payout_amount || 0),
        dogs_balance: parseFloat(uRes.rows[0]?.dogs_balance || 0),
        gram_balance: parseFloat(uRes.rows[0]?.gram_balance || 0),
      });
    }

    const gRes = await client.query('SELECT * FROM crash_global_rounds WHERE id = $1', [round.global_round_id]);
    const gRound = gRes.rows[0];
    const crashPoint = parseFloat(gRound?.crash_point || round.crash_point);
    const launchedMs = gRound?.launched_at ? new Date(gRound.launched_at).getTime() : new Date(round.started_at).getTime();
    const liveMult = multiplierAtElapsedMs(Math.max(0, Date.now() - launchedMs));

    if (!gRound || gRound.status === 'crashed' || crashPoint <= 1.0 || liveMult >= crashPoint) {
      await client.query(`UPDATE crash_rounds SET status = 'crashed', ended_at = NOW() WHERE id = $1`, [round.id]);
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

    const autoTarget = round.auto_cashout ? parseFloat(round.auto_cashout) : null;
    let cashoutMult = Math.max(1.01, liveMult);
    if (autoTarget && cashoutMult > autoTarget) cashoutMult = autoTarget;

    const maxProfit = curr === 'DOGS' ? Number(cfg.max_dogs_profit ?? 25000) : Number(cfg.max_gram_profit ?? 2.5);
    const rawPayout = stake * cashoutMult;
    const cappedPayout = Math.min(rawPayout, stake + maxProfit);
    const finalPayout = curr === 'GRAM' ? Math.floor(cappedPayout * 10000) / 10000 : Math.floor(cappedPayout * 100) / 100;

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

module.exports = router;
module.exports.generateCrashPoint = generateCrashPoint;
module.exports.multiplierAtElapsedMs = multiplierAtElapsedMs;
module.exports.DEFAULT_CRASH_CONFIG = DEFAULT_CRASH_CONFIG;
module.exports.startGlobalCrashEngine = startGlobalCrashEngine;
