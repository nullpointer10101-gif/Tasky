const express = require('express');
const router = express.Router();
const fs = require('fs');
const path = require('path');
const { pool } = require('../db');
const bot = require('../bot');
const TelegramBot = require('node-telegram-bot-api');
const { broadcastPayoutProof } = require('../utils/payoutChannel');
const { DEFAULT_INTERVAL_HOURS, getAutoGramSettings, saveAutoGramSettings, TEMPLATES: BROADCAST_TEMPLATES } = require('../services/autoGramBroadcastService');
const { getTaskAutoApproveSettings, runAutoApproveAI } = require('../autoApproveAI');
const {
  CHANNEL_TARGETS: PROMO_CHANNELS,
  getAutoPromoSettings,
  saveAutoPromoSettings,
  executeDailyPromoDrop
} = require('../services/autoPromoDropService');

function getActiveTelegramBot() {
  // Prefer the existing bot instance (already initialized with polling on Render)
  if (bot && !bot.isDummy && typeof bot.sendMessage === 'function') {
    return bot;
  }
  // Only create a fresh standalone instance if the main bot is a dummy
  const candidateTokens = [
    process.env.TELEGRAM_BOT_TOKEN,
    process.env.BOT_TOKEN,
    process.env.TG_BOT_TOKEN,
    process.env.TELEGRAM_TOKEN
  ].filter(t => t && t !== 'your_bot_token_here' && t.trim() !== '');

  if (candidateTokens.length > 0) {
    const fallbackBot = new TelegramBot(candidateTokens[0], { polling: false });
    fallbackBot.isDummy = false;
    return fallbackBot;
  }
  return null;
}

function isUserBlockError(errMsg) {
  if (!errMsg) return false;
  return /blocked|deactivated|chat not found/i.test(String(errMsg));
}

async function sendWithRetry(sendFn, retries = 2) {
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      return await sendFn();
    } catch (err) {
      if (err.message && (err.message.includes('429') || /retry after/i.test(err.message))) {
        const match = err.message.match(/retry after (\d+)/i);
        const retrySec = match ? parseInt(match[1], 10) : 2;
        console.opacity = 1;
        console.warn(`[BROADCAST 429] Rate limited. Sleeping ${retrySec + 1}s before retry...`);
        await new Promise(r => setTimeout(r, (retrySec + 1) * 1000));
      } else {
        throw err;
      }
    }
  }
}

// --- Simple Admin Auth Middleware ---
// Expects an 'x-admin-password' header to match the .env ADMIN_PASSWORD
const adminAuth = (req, res, next) => {
  const password = req.headers['x-admin-password'];
  if (!process.env.ADMIN_PASSWORD) {
    console.warn('ADMIN_PASSWORD not set in .env. Admin routes are disabled.');
    return res.status(403).json({ error: 'Admin panel is not configured.' });
  }
  if (password !== process.env.ADMIN_PASSWORD) {
    return res.status(401).json({ error: 'Unauthorized' });
  }
  next();
};

router.use(adminAuth);

// ==========================================
// 1. DASHBOARD STATS (High-Speed Optimized & Cached)
// ==========================================
let cachedDashboardStats = null;
let lastDashboardStatsTime = 0;

router.get('/stats', async (req, res) => {
  try {
    const now = Date.now();
    if (cachedDashboardStats && (now - lastDashboardStatsTime < 15000)) {
      return res.json(cachedDashboardStats);
    }

    const onlineIds = global.onlineUsers ? Array.from(global.onlineUsers.keys()) : [];

    const [userStatsRes, pendingRes, gramAdsRes, gramClaimsRes, newUsersRes, usersDetailsRes] = await Promise.all([
      pool.query(`
        SELECT 
          COUNT(*) as total_users, 
          COALESCE(SUM(balance), 0) as total_tasky, 
          COALESCE(SUM(gram_balance), 0) as total_gram,
          COUNT(*) FILTER (WHERE created_at >= CURRENT_DATE) as new_users_today
        FROM users
      `),
      pool.query(`
        SELECT 
          (SELECT COUNT(*) FROM user_tasks WHERE status = 'pending') as pending_tasks,
          (SELECT COUNT(*) FROM withdrawals WHERE status = 'pending') as pending_withdrawals,
          (SELECT COUNT(*) FROM gram_claims WHERE status IN ('pending', 'processing')) as pending_gram_claims,
          (SELECT COUNT(*) FROM gram_withdrawals WHERE status = 'pending') as pending_gram_withdrawals,
          (SELECT COUNT(*) FROM dogs_withdrawals WHERE status = 'pending') as pending_dogs_withdrawals
        `),
      pool.query(`
        SELECT 
          COUNT(*) FILTER (WHERE created_at >= CURRENT_DATE) as today,
          COUNT(*) FILTER (WHERE created_at >= CURRENT_DATE - INTERVAL '1 day' AND created_at < CURRENT_DATE) as yesterday,
          COUNT(*) FILTER (WHERE ad_type IN ('gram_ad', 'gram_gigapub') AND created_at >= CURRENT_DATE) as today_gigapub,
          COUNT(*) FILTER (WHERE ad_type IN ('gram_adexium', 'gram_monetag') AND created_at >= CURRENT_DATE) as today_monetag,
          COUNT(*) FILTER (WHERE ad_type IN ('gram_adexium', 'gram_monetag') AND created_at >= CURRENT_DATE) as today_adexium
        FROM ad_views
        WHERE created_at >= CURRENT_DATE - INTERVAL '1 day' AND ad_type IN ('gram_ad', 'gram_gigapub', 'gram_adexium', 'gram_monetag')
      `),
      pool.query(`
        SELECT 
          COUNT(*) FILTER (WHERE requested_at >= CURRENT_DATE) as today_claims,
          COUNT(*) FILTER (WHERE status = 'approved' AND (processed_at >= CURRENT_DATE OR (processed_at IS NULL AND requested_at >= CURRENT_DATE))) as today_paid_claims,
          COALESCE(SUM(amount) FILTER (WHERE requested_at >= CURRENT_DATE), 0) as today_claims_gram,
          COALESCE(SUM(amount) FILTER (WHERE status = 'approved' AND (processed_at >= CURRENT_DATE OR (processed_at IS NULL AND requested_at >= CURRENT_DATE))), 0) as today_paid_gram,
          COUNT(*) FILTER (WHERE requested_at >= CURRENT_DATE - INTERVAL '1 day' AND requested_at < CURRENT_DATE) as yesterday_claims,
          COUNT(*) FILTER (WHERE status = 'approved' AND ((processed_at >= CURRENT_DATE - INTERVAL '1 day' AND processed_at < CURRENT_DATE) OR (processed_at IS NULL AND requested_at >= CURRENT_DATE - INTERVAL '1 day' AND requested_at < CURRENT_DATE))) as yesterday_paid_claims,
          COALESCE(SUM(amount) FILTER (WHERE requested_at >= CURRENT_DATE - INTERVAL '1 day' AND requested_at < CURRENT_DATE), 0) as yesterday_claims_gram,
          COALESCE(SUM(amount) FILTER (WHERE status = 'approved' AND ((processed_at >= CURRENT_DATE - INTERVAL '1 day' AND processed_at < CURRENT_DATE) OR (processed_at IS NULL AND requested_at >= CURRENT_DATE - INTERVAL '1 day' AND requested_at < CURRENT_DATE))), 0) as yesterday_paid_gram
        FROM gram_claims
        WHERE requested_at >= CURRENT_DATE - INTERVAL '1 day'
      `),
      pool.query(`
        SELECT telegram_id, username, first_name, created_at
        FROM users
        WHERE created_at >= CURRENT_DATE
        ORDER BY created_at DESC
        LIMIT 50
      `),
      onlineIds.length > 0 ? pool.query(
        'SELECT telegram_id, username, first_name, balance FROM users WHERE telegram_id = ANY($1)',
        [onlineIds.map(id => parseInt(id, 10))]
      ) : Promise.resolve({ rows: [] })
    ]);

    const uRow = userStatsRes.rows[0] || {};
    const pRow = pendingRes.rows[0] || {};
    const gRow = gramAdsRes.rows[0] || {};
    const gcRow = gramClaimsRes.rows[0] || {};

    let activeUsersList = [];
    if (onlineIds.length > 0) {
      activeUsersList = usersDetailsRes.rows.map(u => {
        const tracker = global.onlineUsers.get(u.telegram_id.toString());
        return {
          ...u,
          lastAction: tracker?.lastAction || 'Active',
          timestamp: tracker?.timestamp || Date.now()
        };
      }).sort((a, b) => b.timestamp - a.timestamp);
    }

    const recentLogsList = (global.recentLogs || []).slice(0, 30).map(log => {
      const matchedUser = activeUsersList.find(u => u.telegram_id.toString() === log.telegram_id);
      return {
        ...log,
        username: matchedUser?.username || log.telegram_id,
        first_name: matchedUser?.first_name || 'User'
      };
    });

    const result = {
      totalUsers: parseInt(uRow.total_users || 0, 10),
      onlineUsers: global.onlineUsers ? global.onlineUsers.size : 0,
      pendingTasks: parseInt(pRow.pending_tasks || 0, 10),
      pendingWithdrawals: parseInt(pRow.pending_withdrawals || 0, 10),
      pendingGramClaims: parseInt(pRow.pending_gram_claims || 0, 10),
      pendingGramWithdrawals: parseInt(pRow.pending_gram_withdrawals || 0, 10),
      pendingDogsWithdrawals: parseInt(pRow.pending_dogs_withdrawals || 0, 10),
      totalCirculatingTasky: parseFloat(uRow.total_tasky || 0),
      totalCirculatingGram: parseFloat(uRow.total_gram || 0),
      todayGramAds: parseInt(gRow.today || 0, 10),
      yesterdayGramAds: parseInt(gRow.yesterday || 0, 10),
      todayGigapubAds: parseInt(gRow.today_gigapub || 0, 10),
      todayMonetagAds: parseInt(gRow.today_monetag || 0, 10),
      todayGramClaims: parseInt(gcRow.today_claims || 0, 10),
      todayPaidGramClaims: parseInt(gcRow.today_paid_claims || 0, 10),
      todayGramClaimsAmount: parseFloat(gcRow.today_claims_gram || 0),
      todayPaidGramAmount: parseFloat(gcRow.today_paid_gram || 0),
      yesterdayGramClaims: parseInt(gcRow.yesterday_claims || 0, 10),
      yesterdayPaidGramClaims: parseInt(gcRow.yesterday_paid_claims || 0, 10),
      yesterdayGramClaimsAmount: parseFloat(gcRow.yesterday_claims_gram || 0),
      yesterdayPaidGramAmount: parseFloat(gcRow.yesterday_paid_gram || 0),
      activeUsersList,
      recentLogsList,
      newUsersToday: parseInt(uRow.new_users_today || 0, 10),
      newUsersList: newUsersRes.rows
    };

    cachedDashboardStats = result;
    lastDashboardStatsTime = Date.now();

    res.json(result);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// ==========================================
// 2. GRAM WATCHERS (Real-time today's viewers)
// ==========================================
router.get('/gram-watchers', async (req, res) => {
  try {
    // Get all users who watched gram ads in the last 24 hours or have recent claims
    const query = `
      WITH active_watchers AS (
        SELECT 
          av.telegram_id,
          COUNT(*) FILTER (WHERE av.claimed = FALSE AND av.ad_type IN ('gram_ad', 'gram_gigapub')) as gigapub_ads,
          COUNT(*) FILTER (WHERE av.claimed = FALSE AND av.ad_type IN ('gram_adexium', 'gram_monetag')) as monetag_ads,
          COUNT(*) FILTER (WHERE av.claimed = FALSE AND av.ad_type IN ('gram_adexium', 'gram_monetag')) as adexium_ads,
          MAX(av.created_at) as last_watch_time,
          MIN(av.created_at) as first_watch_time
        FROM ad_views av
        WHERE av.ad_type IN ('gram_ad', 'gram_gigapub', 'gram_adexium', 'gram_monetag')
          AND av.created_at >= NOW() - INTERVAL '24 hours'
        GROUP BY av.telegram_id
      ),
      recent_claims AS (
        SELECT DISTINCT telegram_id
        FROM gram_claims
        WHERE requested_at >= NOW() - INTERVAL '24 hours'
          AND status IN ('pending', 'approved')
      ),
      all_watchers AS (
        SELECT telegram_id FROM active_watchers
        UNION
        SELECT telegram_id FROM recent_claims
      )
      SELECT 
        aw.telegram_id,
        u.first_name,
        u.username,
        u.gram_wallet_address,
        u.wallet_address,
        COALESCE(aw_data.gigapub_ads, 0)::int as raw_gigapub,
        COALESCE(aw_data.monetag_ads, 0)::int as raw_monetag,
        aw_data.last_watch_time,
        aw_data.first_watch_time,
        EXISTS (
          SELECT 1 FROM gram_claims gc 
          WHERE gc.telegram_id = aw.telegram_id 
            AND gc.status = 'pending'
            AND gc.requested_at >= NOW() - INTERVAL '24 hours'
        ) as has_pending_claim,
        EXISTS (
          SELECT 1 FROM gram_claims gc 
          WHERE gc.telegram_id = aw.telegram_id 
            AND gc.status IN ('pending', 'approved')
            AND gc.requested_at >= NOW() - INTERVAL '24 hours'
        ) as claimed_today
      FROM all_watchers aw
      LEFT JOIN active_watchers aw_data ON aw_data.telegram_id = aw.telegram_id
      LEFT JOIN users u ON u.telegram_id = aw.telegram_id
      ORDER BY 
        claimed_today ASC,
        (LEAST(30, COALESCE(aw_data.gigapub_ads, 0)) + LEAST(30, COALESCE(aw_data.monetag_ads, 0))) DESC,
        aw_data.last_watch_time DESC NULLS LAST
    `;
    const watchersRes = await pool.query(query);

    const watchers = watchersRes.rows.map(r => {
      const gigaWatched = parseInt(r.raw_gigapub, 10) || 0;
      const monetagWatched = parseInt(r.raw_monetag, 10) || 0;
      const adsWatched = Math.min(50, gigaWatched + monetagWatched);
      const isReady = adsWatched >= 50 && !r.claimed_today && !r.has_pending_claim;

      return {
        telegram_id: r.telegram_id,
        first_name: r.first_name || 'Unknown',
        username: r.username || null,
        ads_watched: adsWatched,
        gigapub_ads: gigaWatched,
        monetag_ads: monetagWatched,
        last_watch_time: r.last_watch_time,
        first_watch_time: r.first_watch_time,
        wallet: r.gram_wallet_address || r.wallet_address || null,
        has_wallet: !!(r.gram_wallet_address || r.wallet_address),
        claimed_today: !!r.claimed_today,
        has_pending_claim: !!r.has_pending_claim,
        is_ready: isReady
      };
    });

    res.json({
      total: watchers.length,
      watchers: watchers
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// ==========================================
// 2. DETAILED LEADERBOARD & USER ANALYTICS
// ==========================================
router.get('/leaderboard/detailed', async (req, res) => {
  try {
    const query = `
      SELECT 
        u.telegram_id, u.username, u.first_name, u.balance, u.total_referrals, u.valid_referrals,
        u.created_at, u.last_active, u.mining_rate, u.is_banned,
        (SELECT COUNT(*) FROM user_tasks WHERE telegram_id = u.telegram_id AND status = 'approved') as tasks_completed,
        (SELECT COUNT(*) FROM swaps WHERE telegram_id = u.telegram_id AND status = 'done') as swaps_done,
        (SELECT COALESCE(SUM(receive_amount), 0) FROM swaps WHERE telegram_id = u.telegram_id AND status = 'done') as total_withdrawn_usdt
      FROM users u
      ORDER BY u.balance DESC
      LIMIT 100
    `;
    const { rows } = await pool.query(query);
    res.json(rows);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// ==========================================
// 2b. LEADERBOARD REWARD DISTRIBUTION
// ==========================================
router.post('/leaderboard/distribute-rewards', async (req, res) => {
  const { tiers = [], customMessage = null } = req.body;
  if (!tiers || !Array.isArray(tiers) || tiers.length === 0) {
    return res.status(400).json({ error: 'No reward tiers provided' });
  }

  const client = await pool.connect();
  try {
    // Fetch top 30 real users ordered by balance
    const { rows: top30 } = await client.query(`
      SELECT telegram_id, username, first_name, balance, is_banned
      FROM users
      WHERE is_banned = false
      ORDER BY balance DESC
      LIMIT 30
    `);

    if (top30.length === 0) {
      return res.status(400).json({ error: 'No eligible users found on leaderboard' });
    }

    await client.query('BEGIN');

    let rewarded = 0;
    let skipped = 0;
    const rewardedUsers = [];

    for (let i = 0; i < top30.length; i++) {
      const rank = i + 1;
      const user = top30[i];
      const tier = tiers.find(t => rank >= t.rankStart && rank <= t.rankEnd);
      if (!tier || tier.token !== 'TASKY') {
        // USDT/GRAM payouts are manual — skip balance credit but track
        if (tier) rewardedUsers.push({ rank, user, tier, method: 'manual' });
        skipped++;
        continue;
      }

      // Credit TASKY balance directly
      await client.query(
        `UPDATE users SET balance = balance + $1, total_earned = total_earned + $1 WHERE telegram_id = $2`,
        [tier.reward, user.telegram_id]
      );

      rewardedUsers.push({ rank, user, tier, method: 'auto' });
      rewarded++;
    }

    await client.query('COMMIT');

    // Post strategic marketing announcement to Tasky Payouts channel
    let channelPost = false;
    try {
      const tBot = getActiveTelegramBot();
      if (tBot) {
        const channelRes = await pool.query('SELECT payout_channel_id FROM withdrawal_settings LIMIT 1');
        const channelId = channelRes.rows[0]?.payout_channel_id || '@TaskyPayouts';

        // Build stunning leaderboard announcement
        const rankEmojis = ['🥇','🥈','🥉','4️⃣','5️⃣','6️⃣','7️⃣','8️⃣','9️⃣','🔟'];
        const top10Lines = top30.slice(0, 10).map((u, i) => {
          const tier = tiers.find(t => (i+1) >= t.rankStart && (i+1) <= t.rankEnd);
          const handle = u.username ? `@${u.username}` : u.first_name || 'Member';
          const rewardStr = tier ? `<b>${tier.reward.toLocaleString()} ${tier.token}</b>` : '';
          return `${rankEmojis[i] || `${i+1}.`} ${handle} ${rewardStr ? '— ' + rewardStr : ''}`;
        }).join('\n');

        const msgHtml =
`🏆 <b>WEEKLY LEADERBOARD REWARDS DISTRIBUTED!</b> 🏆
━━━━━━━━━━━━━━━━━━━━━━━━

🎉 <b>Congratulations to our TOP GRINDERS!</b>
Real rewards. Real payouts. Every single week.

<b>🔥 THIS WEEK'S WINNERS:</b>
${top10Lines}

━━━━━━━━━━━━━━━━━━━━━━━━
💰 <b>REWARD BREAKDOWN:</b>
🥇 1st Place → <b>${tiers.find(t=>t.rankStart===1)?.reward?.toLocaleString() || '100'} ${tiers.find(t=>t.rankStart===1)?.token || 'USDT'}</b>
🥈 2nd Place → <b>${tiers.find(t=>t.rankStart===2)?.reward?.toLocaleString() || '50'} ${tiers.find(t=>t.rankStart===2)?.token || 'USDT'}</b>
🥉 3rd Place → <b>${tiers.find(t=>t.rankStart===3)?.reward?.toLocaleString() || '20'} ${tiers.find(t=>t.rankStart===3)?.token || 'USDT'}</b>
🏅 4th–10th → <b>50,000 TASKY</b> each
⭐ 11th–20th → <b>20,000 TASKY</b> each
✨ 21st–30th → <b>10,000 TASKY</b> each

${customMessage ? `\n💬 ${customMessage}\n` : ''}
━━━━━━━━━━━━━━━━━━━━━━━━
🚀 <b>Next season starts NOW.</b>
Grind tasks. Invite friends. Dominate the board.
<b>Your name could be here next week! 👑</b>`;

        const inline_keyboard = [[
          { text: '🏆 Start Grinding Now', url: 'https://t.me/TaskyAppbot?start=open' },
          { text: '📊 View Leaderboard', url: 'https://t.me/TaskyAppbot?start=open' }
        ]];

        // Try to send with the dynamic payout card image (Option C from payoutChannel)
        try {
          const { generatePayoutCardPngBuffer } = require('../utils/payoutChannel');
          const pngBuffer = generatePayoutCardPngBuffer({
            amount: `${top30.length} Users`,
            token: 'REWARDED',
            recipient: 'Top 30 Community Leaders',
            wallet: 'Weekly Leaderboard Season',
            type: 'Weekly Leaderboard Rewards',
            dateStr: new Date().toUTCString().replace('GMT', 'UTC')
          });
          await tBot.sendPhoto(channelId, pngBuffer, {
            caption: msgHtml,
            parse_mode: 'HTML',
            reply_markup: { inline_keyboard }
          }, { filename: 'leaderboard-rewards.png', contentType: 'image/png' });
        } catch (imgErr) {
          // Fallback to text if image fails
          await tBot.sendMessage(channelId, msgHtml, {
            parse_mode: 'HTML',
            reply_markup: { inline_keyboard }
          });
        }
        channelPost = true;
      }
    } catch (botErr) {
      console.error('[LeaderboardDistribute] Channel post error:', botErr.message);
    }

    res.json({
      success: true,
      rewarded,
      skipped,
      channelPost,
      total: top30.length,
      message: `Distributed TASKY rewards to ${rewarded} users. ${skipped} require manual USDT/GRAM payout.`
    });
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('[LeaderboardDistribute] Error:', err.message);
    res.status(500).json({ error: err.message });
  } finally {
    client.release();
  }
});

// ==========================================
// 2c. LEADERBOARD STANDALONE ANNOUNCE (no balance credit)
// ==========================================
router.post('/leaderboard/announce', async (req, res) => {
  const { users = [], tiers = [], customMessage = null } = req.body;

  try {
    const tBot = getActiveTelegramBot();
    if (!tBot) return res.status(500).json({ error: 'Bot not available' });

    const channelRes = await pool.query('SELECT payout_channel_id FROM withdrawal_settings LIMIT 1');
    const channelId = channelRes.rows[0]?.payout_channel_id || '@TaskyPayouts';

    const rankEmojis = ['🥇','🥈','🥉','4️⃣','5️⃣','6️⃣','7️⃣','8️⃣','9️⃣','🔟'];
    const lines = users.slice(0, 10).map((u, i) => {
      const tier = tiers.find(t => (i+1) >= t.rankStart && (i+1) <= t.rankEnd);
      const handle = u.username ? `@${u.username}` : u.first_name || 'Member';
      const rewardStr = tier ? `<b>${Number(tier.reward).toLocaleString()} ${tier.token}</b>` : '';
      return `${rankEmojis[i] || `${i+1}.`} ${handle}${rewardStr ? ' — ' + rewardStr : ''}`;
    }).join('\n');

    const previewText =
`🏆 WEEKLY LEADERBOARD — TOP 10 ANNOUNCEMENT 🏆

🎉 Our community's top grinders this week:

${lines}

${customMessage ? '\n💬 ' + customMessage + '\n' : ''}
🚀 Join now and compete for next week's rewards!`;

    const msgHtml =
`🏆 <b>WEEKLY LEADERBOARD — TOP 10!</b> 🏆
━━━━━━━━━━━━━━━━━━━━━━━━

🎉 <b>Our community's top grinders this week:</b>

${lines}

${customMessage ? `\n💬 <i>${customMessage}</i>\n` : ''}
━━━━━━━━━━━━━━━━━━━━━━━━
🚀 <b>Think you can beat them?</b>
Start grinding NOW — next week's rewards are waiting! 💰`;

    const inline_keyboard = [[
      { text: '🏆 Join & Compete', url: 'https://t.me/TaskyAppbot?start=open' }
    ]];

    try {
      const { generatePayoutCardPngBuffer } = require('../utils/payoutChannel');
      const pngBuffer = generatePayoutCardPngBuffer({
        amount: 'TOP 10',
        token: 'WINNERS',
        recipient: 'Weekly Leaderboard',
        wallet: 'Community Competition',
        type: 'Leaderboard Season Results',
        dateStr: new Date().toUTCString().replace('GMT', 'UTC')
      });
      await tBot.sendPhoto(channelId, pngBuffer, {
        caption: msgHtml, parse_mode: 'HTML', reply_markup: { inline_keyboard }
      }, { filename: 'leaderboard-top10.png', contentType: 'image/png' });
    } catch {
      await tBot.sendMessage(channelId, msgHtml, { parse_mode: 'HTML', reply_markup: { inline_keyboard } });
    }

    res.json({ success: true, previewText });
  } catch (err) {
    console.error('[LeaderboardAnnounce] Error:', err.message);
    res.status(500).json({ error: err.message });
  }
});


// ==========================================
// 3. CONFIGURATION (GLOBAL SETTINGS)
// ==========================================
router.get('/config', async (req, res) => {
  try {
    const wdSettings = await pool.query('SELECT * FROM withdrawal_settings LIMIT 1');
    const refRules = await pool.query('SELECT * FROM referral_rules LIMIT 1');
    
    res.json({
      withdrawal: wdSettings.rows[0] || {},
      referral: refRules.rows[0] || {}
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

router.post('/config', async (req, res) => {
  const { withdrawal, referral } = req.body;
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    
    if (withdrawal) {
      await client.query(`
        UPDATE withdrawal_settings 
        SET min_withdrawal_tasky = $1, fee_percent = $2, usdt_rate = $3,
            adsgram_block_id = $4, adsgram_ratio = $5, gigapub_ratio = $6,
            auto_payout_enabled = $7,
            payout_channel_id = $8,
            payout_channel_enabled = $9
      `, [
        withdrawal.min_withdrawal_tasky, 
        withdrawal.fee_percent, 
        withdrawal.usdt_rate,
        withdrawal.adsgram_block_id !== undefined ? withdrawal.adsgram_block_id : '8223',
        withdrawal.adsgram_ratio !== undefined ? Number(withdrawal.adsgram_ratio) : 50,
        withdrawal.gigapub_ratio !== undefined ? Number(withdrawal.gigapub_ratio) : 50,
        withdrawal.auto_payout_enabled === true ? true : false,
        withdrawal.payout_channel_id !== undefined ? (withdrawal.payout_channel_id ? withdrawal.payout_channel_id.trim() : null) : null,
        withdrawal.payout_channel_enabled === false ? false : true
      ]);
    }

    if (referral) {
      await client.query(`
        UPDATE referral_rules 
        SET reward_per_referral = $1, tasks_required_for_valid = $2, spin_reward_per_referral = $3
      `, [referral.reward_per_referral, referral.tasks_required_for_valid, referral.spin_reward_per_referral]);
    }

    await client.query('COMMIT');
    res.json({ success: true, message: 'Settings updated successfully' });
  } catch (error) {
    await client.query('ROLLBACK');
    res.status(500).json({ error: error.message });
  } finally {
    client.release();
  }
});

// Test Telegram Payout Channel broadcast
router.post('/payout-channel/test', async (req, res) => {
  const { channel_id } = req.body;
  try {
    const result = await broadcastPayoutProof(bot, {
      type: 'Demo / Test Payout Proof',
      amount: '0.02',
      token: 'GRAM',
      wallet: 'UQD1_WjEGr_9GM901K9MrnqpMVsJXAN2YNmLNPZoFRJfFxM8',
      tx_hash: 'c5c8ff5c265e3170df6504a39b3628e8188173541dfa7051412fb1da1b827e85',
      telegram_id: '8433403003',
      username: 'TaskyOfficial',
      first_name: 'Test Admin'
    });

    if (result.error) {
      return res.status(400).json({ error: result.error });
    }
    if (result.skipped) {
      return res.status(400).json({ error: `Broadcast skipped: ${result.reason}. Make sure Payout Channel handle or ID is saved.` });
    }

    res.json({ success: true, message_id: result.message_id });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ==========================================
// 3. TASK REVIEWS
// ==========================================
router.get('/tasks/auto-approve-settings', async (req, res) => {
  try {
    const settings = await getTaskAutoApproveSettings();
    res.json(settings);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

router.post('/tasks/auto-approve-settings', async (req, res) => {
  try {
    const current = await getTaskAutoApproveSettings();
    const updated = {
      enabled: req.body.enabled !== undefined ? Boolean(req.body.enabled) : current.enabled,
      delayMinutes: req.body.delayMinutes !== undefined ? Math.max(5, parseInt(req.body.delayMinutes, 10) || 60) : current.delayMinutes,
      excludeYoutube: req.body.excludeYoutube !== undefined ? Boolean(req.body.excludeYoutube) : true
    };
    await pool.query(
      `INSERT INTO system_settings (key, value)
       VALUES ('task_auto_approve', $1::jsonb)
       ON CONFLICT (key) DO UPDATE SET value = $1::jsonb`,
      [JSON.stringify(updated)]
    );
    if (updated.enabled) {
      runAutoApproveAI().catch(() => {});
    }
    res.json({ success: true, settings: updated });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

router.get('/tasks/pending', async (req, res) => {
  try {
    // Join with tasks and users to get full context
    const query = `
      SELECT 
        ut.id as user_task_id, ut.submitted_at, ut.proof_screenshot_url,
        t.id as task_id, t.title, COALESCE(t.reward_dogs, 10) as reward_dogs, COALESCE(t.reward_tasky, 0) as reward_tasky, COALESCE(t.reward_gram, 0) as reward_gram,
        t.verification_type, t.type as task_type, t.category,
        u.telegram_id, u.username, u.first_name
      FROM user_tasks ut
      JOIN tasks t ON ut.task_id = t.id
      JOIN users u ON ut.telegram_id = u.telegram_id
      WHERE ut.status = 'pending'
      ORDER BY ut.submitted_at ASC
    `;
    const { rows } = await pool.query(query);
    res.json(rows);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

router.post('/tasks/review', async (req, res) => {
  const { user_task_id, action, rejection_reason } = req.body;
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    // Get the task details to find reward and telegram_id
    const utRes = await client.query(`
      SELECT ut.telegram_id, COALESCE(t.reward_dogs, 10) as reward_dogs, COALESCE(t.reward_tasky, 0) as reward_tasky, COALESCE(t.reward_gram, 0) as reward_gram, t.title 
      FROM user_tasks ut
      JOIN tasks t ON ut.task_id = t.id
      WHERE ut.id = $1 AND ut.status = 'pending'
    `, [user_task_id]);

    if (utRes.rows.length === 0) throw new Error('Task not found or already reviewed');
    
    const { telegram_id, reward_dogs, reward_tasky, reward_gram, title } = utRes.rows[0];
    const dogsAmount = reward_dogs != null ? parseFloat(reward_dogs) : 10;
    const taskyAmount = parseFloat(reward_tasky || 0);
    const gramAmount = parseFloat(reward_gram || 0);

    if (action === 'approve') {
      await client.query(`UPDATE user_tasks SET status = 'approved', reviewed_at = NOW() WHERE id = $1`, [user_task_id]);
      await client.query(
        `UPDATE users
         SET dogs_balance = COALESCE(dogs_balance, 0) + $1,
             balance = COALESCE(balance, 0) + $2,
             gram_balance = COALESCE(gram_balance, 0) + $3
         WHERE telegram_id = $4`,
        [dogsAmount, taskyAmount, gramAmount, telegram_id]
      );
      
      if (bot && bot.sendMessage) {
        try {
          const rewardLines = [];
          if (dogsAmount > 0) rewardLines.push(`<b>+${dogsAmount} DOGS</b> 🦴`);
          if (taskyAmount > 0) rewardLines.push(`<b>+${taskyAmount} TASKY</b>`);
          if (gramAmount > 0) rewardLines.push(`<b>+${gramAmount} GRAM</b> 💎`);
          const rewardSummary = rewardLines.length > 0 ? rewardLines.join(' + ') : '<b>+0 DOGS</b>';
          await bot.sendMessage(
            telegram_id,
            `🎉 <b>HOORAY! Task Approved!</b> 🎉\n\nYour submission for the task <b>"${title}"</b> has been successfully verified!\n\n${rewardSummary} has been added to your balance. 🚀\n\nKeep completing tasks to earn more! 💸`,
            { parse_mode: 'HTML' }
          );
        } catch (e) {
          console.error('Failed to notify user of task approval:', e.message);
        }
      }
    } else if (action === 'reject') {
      await client.query(`UPDATE user_tasks SET status = 'rejected', rejection_reason = $2, reviewed_at = NOW() WHERE id = $1`, [user_task_id, rejection_reason]);
      
      if (bot && bot.sendMessage) {
        try {
          await bot.sendMessage(
            telegram_id,
            `❌ <b>Task Rejected</b>\n\nYour submission for the task <b>"${title}"</b> was rejected.\n\n<b>Reason:</b> ${rejection_reason || 'Did not meet requirements'}\n\nPlease ensure you follow all instructions carefully next time.`,
            { parse_mode: 'HTML' }
          );
        } catch (e) {
          console.error('Failed to notify user of task rejection:', e.message);
        }
      }
    } else {
      throw new Error('Invalid action');
    }

    await client.query('COMMIT');
    if (action === 'approve') {
      const { creditDogsReferralOnTaskComplete } = require('../utils/referral');
      await creditDogsReferralOnTaskComplete(pool, telegram_id);
    }
    res.json({ success: true, message: "Task " + action + "d successfully" });
  } catch (error) {
    await client.query('ROLLBACK');
    res.status(500).json({ error: error.message });
  } finally {
    client.release();
  }
});

// Review ALL tasks (with optional exclude_youtube flag)
router.post('/tasks/review-all', async (req, res) => {
  const { action, rejection_reason, exclude_youtube } = req.body;
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const ytFilter = exclude_youtube ? "AND (t.type IS NULL OR LOWER(t.type) != 'youtube')" : "";

    if (action === 'approve') {
      const pendingRes = await client.query(`
        SELECT ut.id as user_task_id, ut.telegram_id, COALESCE(t.reward_dogs, 10) as reward_dogs, COALESCE(t.reward_tasky, 0) as reward_tasky, COALESCE(t.reward_gram, 0) as reward_gram
        FROM user_tasks ut
        JOIN tasks t ON ut.task_id = t.id
        WHERE ut.status = 'pending' ${ytFilter}
      `);

      if (pendingRes.rows.length > 0) {
        const ids = pendingRes.rows.map(r => parseInt(r.user_task_id, 10));
        await client.query(`UPDATE user_tasks SET status = 'approved', reviewed_at = NOW() WHERE id = ANY($1)`, [ids]);
        
        // Group rewards by user
        const userTotals = {};
        for (const row of pendingRes.rows) {
          const tid = row.telegram_id ? row.telegram_id.toString() : null;
          if (!tid) continue;
          if (!userTotals[tid]) {
            userTotals[tid] = { dogs: 0, tasky: 0, gram: 0 };
          }
          userTotals[tid].dogs += row.reward_dogs != null ? parseFloat(row.reward_dogs) : 10;
          userTotals[tid].tasky += parseFloat(row.reward_tasky || 0);
          userTotals[tid].gram += parseFloat(row.reward_gram || 0);
        }

        for (const [tid, rewards] of Object.entries(userTotals)) {
          await client.query(
            `UPDATE users 
             SET dogs_balance = COALESCE(dogs_balance, 0) + $1,
                 balance = COALESCE(balance, 0) + $2, 
                 gram_balance = COALESCE(gram_balance, 0) + $3 
             WHERE telegram_id::text = $4::text`, 
            [rewards.dogs, rewards.tasky, rewards.gram, tid]
          );
        }
      }
      await client.query('COMMIT');
      if (pendingRes.rows.length > 0) {
        const { creditDogsReferralOnTaskComplete } = require('../utils/referral');
        const uniqueTids = [...new Set(pendingRes.rows.map(r => r.telegram_id).filter(Boolean).map(String))];
        for (const tid of uniqueTids) {
          await creditDogsReferralOnTaskComplete(pool, tid);
        }
      }
      res.json({ success: true, message: `Approved ${pendingRes.rows.length} pending tasks successfully` });
    } else if (action === 'reject') {
      const pendingRes = await client.query(`
        SELECT ut.id as user_task_id
        FROM user_tasks ut
        JOIN tasks t ON ut.task_id = t.id
        WHERE ut.status = 'pending' ${ytFilter}
      `);
      if (pendingRes.rows.length > 0) {
        const ids = pendingRes.rows.map(r => parseInt(r.user_task_id, 10));
        await client.query(`UPDATE user_tasks SET status = 'rejected', rejection_reason = $1, reviewed_at = NOW() WHERE id = ANY($2)`, [rejection_reason || 'Did not meet requirements', ids]);
      }
      await client.query('COMMIT');
      res.json({ success: true, message: `Rejected ${pendingRes.rows.length} pending tasks successfully` });
    } else {
      throw new Error('Invalid action');
    }
  } catch (error) {
    await client.query('ROLLBACK');
    console.error('Error in /tasks/review-all:', error);
    res.status(500).json({ error: error.message });
  } finally {
    client.release();
  }
});

// Review ALL tasks for a specific user (profile) with optional exclude_youtube flag
router.post('/tasks/review-user', async (req, res) => {
  const { telegram_id, action, rejection_reason, exclude_youtube } = req.body;
  if (!telegram_id) return res.status(400).json({ error: 'telegram_id is required' });

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const ytFilter = exclude_youtube ? "AND (t.type IS NULL OR LOWER(t.type) != 'youtube')" : "";

    const pendingRes = await client.query(`
      SELECT ut.id as user_task_id, COALESCE(t.reward_dogs, 10) as reward_dogs, COALESCE(t.reward_tasky, 0) as reward_tasky, COALESCE(t.reward_gram, 0) as reward_gram, t.title
      FROM user_tasks ut
      JOIN tasks t ON ut.task_id = t.id
      WHERE ut.telegram_id::text = $1::text AND ut.status = 'pending' ${ytFilter}
    `, [telegram_id.toString()]);

    if (pendingRes.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.json({ success: true, message: 'No matching pending tasks found for this profile', count: 0 });
    }

    const ids = pendingRes.rows.map(r => parseInt(r.user_task_id, 10));

    if (action === 'approve') {
      let totalDogs = 0;
      let totalReward = 0;
      let totalGram = 0;
      for (const row of pendingRes.rows) {
        totalDogs += row.reward_dogs != null ? parseFloat(row.reward_dogs) : 10;
        totalReward += parseFloat(row.reward_tasky || 0);
        totalGram += parseFloat(row.reward_gram || 0);
      }

      await client.query(`
        UPDATE user_tasks 
        SET status = 'approved', reviewed_at = NOW() 
        WHERE id = ANY($1)
      `, [ids]);

      await client.query(
        `UPDATE users 
         SET dogs_balance = COALESCE(dogs_balance, 0) + $1,
             balance = COALESCE(balance, 0) + $2, 
             gram_balance = COALESCE(gram_balance, 0) + $3 
         WHERE telegram_id::text = $4::text`,
        [totalDogs, totalReward, totalGram, telegram_id.toString()]
      );

      if (bot && bot.sendMessage) {
        try {
          const rewardLines = [];
          if (totalDogs > 0) rewardLines.push(`<b>+${totalDogs} DOGS</b> 🦴`);
          if (totalReward > 0) rewardLines.push(`<b>+${totalReward} TASKY</b>`);
          if (totalGram > 0) rewardLines.push(`<b>+${totalGram} GRAM</b> 💎`);
          const rewardSummary = rewardLines.length > 0 ? rewardLines.join(' + ') : '<b>+0 DOGS</b>';
          await bot.sendMessage(
            telegram_id,
            `🎉 <b>HOORAY! ${ids.length} Task(s) Approved!</b> 🎉\n\n${rewardSummary} added to your balance. 🚀\n\nKeep completing tasks to earn more! 💸`,
            { parse_mode: 'HTML' }
          );
        } catch (e) {
          console.error('Failed to notify user of approval:', e.message);
        }
      }

      await client.query('COMMIT');
      const { creditDogsReferralOnTaskComplete } = require('../utils/referral');
      await creditDogsReferralOnTaskComplete(pool, telegram_id);
      res.json({ success: true, message: `Approved ${ids.length} tasks for user`, count: ids.length, ids });
    } else if (action === 'reject') {
      await client.query(`
        UPDATE user_tasks 
        SET status = 'rejected', rejection_reason = $2, reviewed_at = NOW() 
        WHERE id = ANY($1)
      `, [ids, rejection_reason || 'Did not meet requirements']);

      if (bot && bot.sendMessage) {
        try {
          await bot.sendMessage(
            telegram_id,
            `❌ <b>${ids.length} Task(s) Rejected</b>\n\n<b>Reason:</b> ${rejection_reason || 'Did not meet requirements'}\n\nPlease ensure you follow all instructions carefully next time.`,
            { parse_mode: 'HTML' }
          );
        } catch (e) {
          console.error('Failed to notify user of rejection:', e.message);
        }
      }

      await client.query('COMMIT');
      res.json({ success: true, message: `Rejected ${ids.length} tasks for user`, count: ids.length, ids });
    } else {
      throw new Error('Invalid action');
    }
  } catch (error) {
    await client.query('ROLLBACK');
    console.error('Error in /tasks/review-user:', error);
    res.status(500).json({ error: error.message });
  } finally {
    client.release();
  }
});

// ==========================================
// 4. WITHDRAWALS (MAPPED TO SWAPS)
// ==========================================
router.get('/withdrawals/pending', async (req, res) => {
  try {
    const query = `
      SELECT 
        s.id as withdrawal_id, s.tasky_amount, s.receive_amount as usdt_amount, s.receive_token as token, s.wallet_address, s.requested_at,
        s.is_flagged, s.flag_reason,
        u.telegram_id, u.username, u.first_name, u.balance as current_balance
      FROM swaps s
      JOIN users u ON s.telegram_id = u.telegram_id
      WHERE s.status = 'pending'
      ORDER BY s.requested_at ASC
    `;
    const { rows } = await pool.query(query);
    res.json(rows);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

router.get('/withdrawals/history', async (req, res) => {
  try {
    const query = `
      SELECT 
        s.id as withdrawal_id, s.tasky_amount, s.receive_amount as usdt_amount, s.receive_token as token, s.wallet_address, s.requested_at, s.status, s.rejection_reason,
        u.telegram_id, u.username, u.first_name
      FROM swaps s
      JOIN users u ON s.telegram_id = u.telegram_id
      WHERE s.status IN ('done', 'rejected')
      ORDER BY s.requested_at DESC
      LIMIT 500
    `;
    const { rows } = await pool.query(query);
    res.json(rows);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

router.post('/withdrawals/review', async (req, res) => {
  const { withdrawal_id, action, rejection_reason, tx_hash, refund } = req.body;
  const shouldRefund = refund !== false;
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const wRes = await client.query('SELECT telegram_id, tasky_amount, receive_amount, receive_token, wallet_address, tx_hash FROM swaps WHERE id = $1 AND status = \'pending\'', [withdrawal_id]);
    if (wRes.rows.length === 0) throw new Error('Swap not found or already processed');

    const { telegram_id, tasky_amount, receive_amount, receive_token, wallet_address } = wRes.rows[0];
    const finalTxHash = (tx_hash && tx_hash.trim()) ? tx_hash.trim() : (wRes.rows[0].tx_hash ? wRes.rows[0].tx_hash.trim() : null);

    if (action === 'approve') {
      if (!finalTxHash || !finalTxHash.trim()) {
        await client.query('ROLLBACK');
        return res.status(400).json({ error: 'Transaction hash or Tonviewer link is mandatory to approve this payout.' });
      }
      await client.query(`UPDATE swaps SET status = 'done', processed_at = NOW(), tx_hash = $2 WHERE id = $1`, [withdrawal_id, finalTxHash.trim()]);
      await client.query(`UPDATE users SET has_unseen_approved_withdrawal = TRUE, withdrawal_popup_views = 0 WHERE telegram_id = $1`, [telegram_id]);
      
      // Fetch user profile for broadcast
      const userRes = await client.query('SELECT username, first_name FROM users WHERE telegram_id = $1', [telegram_id]);
      broadcastPayoutProof(bot, {
        type: 'Token Swap Payout',
        amount: receive_amount,
        token: receive_token || 'USDT',
        wallet: wallet_address,
        tx_hash: finalTxHash,
        telegram_id: telegram_id,
        username: userRes.rows[0]?.username,
        first_name: userRes.rows[0]?.first_name
      }).catch(e => console.error('[PayoutProof] Swap payout error:', e.message));
    } else if (action === 'reject') {
      await client.query(`UPDATE swaps SET status = 'rejected', rejection_reason = $2, processed_at = NOW() WHERE id = $1`, [withdrawal_id, rejection_reason]);
      // Refund the user's TASKY balance only if refund was requested
      if (shouldRefund) {
        await client.query(`UPDATE users SET balance = balance + $1 WHERE telegram_id = $2`, [tasky_amount, telegram_id]);
      }
    } else {
      throw new Error('Invalid action');
    }

    await client.query('COMMIT');
    res.json({ success: true, message: "Request " + action + "d successfully" });
  } catch (error) {
    await client.query('ROLLBACK');
    res.status(500).json({ error: error.message });
  } finally {
    client.release();
  }
});

// ==========================================
// 5. TASK MANAGEMENT
// ==========================================

router.get('/tasks/live', async (req, res) => {
  try {
    const query = `
      SELECT * FROM tasks 
      WHERE is_active = true
      ORDER BY created_at DESC
    `;
    const { rows } = await pool.query(query);
    res.json(rows);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

router.post('/tasks/create', async (req, res) => {
  const { 
    title, subtitle, type, reward_dogs, reward_tasky, action_url, verification_type, 
    icon, telegram_chat_id, category, reward_gram, x_subtype,
    target_audience, target_user_ids, new_user_days 
  } = req.body;
  try {
    const query = `
      INSERT INTO tasks (
        title, subtitle, type, reward_dogs, reward_tasky, action_url, verification_type, 
        icon, telegram_chat_id, category, reward_gram, x_subtype,
        target_audience, target_user_ids, new_user_days
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)
      RETURNING *
    `;
    const parsedDogs = reward_dogs != null && reward_dogs !== '' ? parseFloat(reward_dogs) : 10;
    const { rows } = await pool.query(query, [
      title, 
      subtitle, 
      type, 
      Number.isFinite(parsedDogs) ? parsedDogs : 10,
      reward_tasky || 0, 
      action_url, 
      verification_type, 
      icon || 'Default', 
      telegram_chat_id || null, 
      category || 'internal',
      reward_gram || 0,
      x_subtype || null,
      target_audience || 'all',
      target_user_ids || null,
      new_user_days ? parseInt(new_user_days, 10) : 7
    ]);
    res.json(rows[0]);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

router.delete('/tasks/:id', async (req, res) => {
  const taskId = req.params.id;
  try {
    const query = `UPDATE tasks SET is_active = false WHERE id = $1 RETURNING *`;
    const { rows } = await pool.query(query, [taskId]);
    if (rows.length === 0) return res.status(404).json({ error: 'Task not found' });
    res.json({ success: true, message: 'Task deleted successfully' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// ==========================================
// 6. AD STATISTICS
// ==========================================
router.get('/ads/stats', async (req, res) => {
  try {
    const query = `
      SELECT
        COUNT(*) FILTER (WHERE ad_type IN ('gram_gigapub', 'gram_adexium', 'gram_monetag')) as total_ads,
        COUNT(*) FILTER (WHERE ad_type IN ('gram_gigapub', 'gram_adexium', 'gram_monetag') AND created_at >= CURRENT_DATE) as ads_today,
        COUNT(*) FILTER (WHERE ad_type IN ('gram_gigapub', 'gram_adexium', 'gram_monetag') AND created_at >= CURRENT_DATE - INTERVAL '1 day' AND created_at < CURRENT_DATE) as ads_yesterday,
        COUNT(*) FILTER (WHERE ad_type = 'gram_gigapub') as gigapub_total,
        COUNT(*) FILTER (WHERE ad_type IN ('gram_adexium', 'gram_monetag')) as monetag_total,
        COUNT(*) FILTER (WHERE ad_type IN ('gram_adexium', 'gram_monetag')) as adexium_total,
        COUNT(*) FILTER (WHERE ad_type = 'gram_gigapub' AND created_at >= CURRENT_DATE) as gigapub_today,
        COUNT(*) FILTER (WHERE ad_type IN ('gram_adexium', 'gram_monetag') AND created_at >= CURRENT_DATE) as monetag_today,
        COUNT(*) FILTER (WHERE ad_type IN ('gram_adexium', 'gram_monetag') AND created_at >= CURRENT_DATE) as adexium_today,
        COUNT(*) as all_app_ads_total,
        COUNT(*) FILTER (WHERE created_at >= CURRENT_DATE) as all_app_ads_today,
        COUNT(*) FILTER (WHERE ad_type = 'task_ad') as task_ads_total,
        COUNT(*) FILTER (WHERE ad_type = 'task_ad' AND created_at >= CURRENT_DATE) as task_ads_today,
        COUNT(*) FILTER (WHERE ad_type = 'wallet_ad') as wallet_ads_total,
        COUNT(*) FILTER (WHERE ad_type = 'wallet_ad' AND created_at >= CURRENT_DATE) as wallet_ads_today
      FROM ad_views
    `;
    const { rows } = await pool.query(query);
    
    // Get last 7 continuous days for trend chart strictly for the multi-provider Gram ads
    const chartQuery = `
      WITH dates AS (
        SELECT generate_series(
          CURRENT_DATE - INTERVAL '6 days',
          CURRENT_DATE,
          '1 day'::interval
        )::date AS date
      )
      SELECT 
        TO_CHAR(d.date, 'YYYY-MM-DD') as date,
        COUNT(av.id) FILTER (WHERE av.ad_type IN ('gram_gigapub', 'gram_adexium', 'gram_monetag')) as count,
        COUNT(av.id) FILTER (WHERE av.ad_type = 'gram_gigapub') as gigapub_count,
        COUNT(av.id) FILTER (WHERE av.ad_type IN ('gram_adexium', 'gram_monetag')) as monetag_count,
        COUNT(av.id) FILTER (WHERE av.ad_type IN ('gram_adexium', 'gram_monetag')) as adexium_count
      FROM dates d
      LEFT JOIN ad_views av ON DATE(av.created_at) = d.date
      GROUP BY d.date
      ORDER BY d.date ASC
    `;
    const chartRes = await pool.query(chartQuery);

    res.json({
      stats: rows[0],
      chart: chartRes.rows
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// ==========================================
// 7. USER MANAGEMENT
// ==========================================
router.get('/users', async (req, res) => {
  try {
    const { sortBy, search } = req.query;
    let orderClause = 'u.balance DESC';
    if (sortBy === 'newest') orderClause = 'u.created_at DESC';
    else if (sortBy === 'dogs_balance') orderClause = 'COALESCE(u.dogs_balance, 0) DESC';
    else if (sortBy === 'total_referrals' || sortBy === 'referrals') orderClause = 'u.total_referrals DESC';
    else if (sortBy === 'valid_referrals') orderClause = 'u.valid_referrals DESC';
    else if (sortBy === 'referrals_today') {
      orderClause = `(SELECT COUNT(*) FROM referrals WHERE referrer_telegram_id = u.telegram_id AND created_at >= NOW() - INTERVAL '24 hours') DESC`;
    }

    let whereClause = '';
    const queryParams = [];
    if (search && search.trim() !== '') {
      const isNumber = /^\d+$/.test(search.trim());
      if (isNumber) {
        whereClause = `
          WHERE u.telegram_id = $1
             OR u.username ILIKE $2
             OR u.first_name ILIKE $2
             OR u.wallet_address ILIKE $2
             OR u.gram_wallet_address ILIKE $2
        `;
        queryParams.push(parseInt(search.trim(), 10));
        queryParams.push(`%${search.trim()}%`);
      } else {
        whereClause = `
          WHERE u.username ILIKE $1
             OR u.first_name ILIKE $1
             OR u.wallet_address ILIKE $1
             OR u.gram_wallet_address ILIKE $1
        `;
        queryParams.push(`%${search.trim()}%`);
      }
    }

    const maxRows = Math.min(1000, Math.max(50, parseInt(req.query.limit, 10) || 200));
    const query = `
      SELECT 
        u.id, u.telegram_id, u.username, u.first_name, u.balance, u.gram_balance, COALESCE(u.dogs_balance, 0) as dogs_balance, u.dogs_min_withdrawal, u.dogs_max_withdrawal, COALESCE(u.is_trusted_dogs, FALSE) as is_trusted_dogs, u.total_referrals, u.valid_referrals, u.streak_days, u.is_banned, u.created_at, u.spins_available, u.withdrawal_ads_watched, u.total_ads_watched, u.gram_wallet_address, u.referrals_paused,
        (SELECT COUNT(*) FROM user_tasks ut JOIN tasks t ON ut.task_id = t.id WHERE ut.telegram_id = u.telegram_id AND t.verification_type = 'auto_ad' AND ut.status = 'approved') as task_ads_watched,
        (SELECT COUNT(*) FROM referrals WHERE referrer_telegram_id = u.telegram_id AND created_at >= NOW() - INTERVAL '24 hours') as referrals_today
      FROM users u
      ${whereClause}
      ORDER BY ${orderClause}
      LIMIT ${maxRows}
    `;
    const { rows } = await pool.query(query, queryParams);
    res.json(rows);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

router.get('/users/:id/ad-views', async (req, res) => {
  const telegramId = req.params.id;
  const { ad_type } = req.query;
  try {
    let query;
    let params;
    if (!ad_type || ad_type === 'gram_all' || ad_type === 'gram' || ad_type === 'gram_ad') {
      query = `
        SELECT id, ad_type, created_at, claimed
        FROM ad_views
        WHERE telegram_id = $1 AND ad_type IN ('gram_ad', 'gram_gigapub', 'gram_monetag')
        ORDER BY created_at DESC
        LIMIT 300
      `;
      params = [telegramId];
    } else {
      query = `
        SELECT id, ad_type, created_at, claimed
        FROM ad_views
        WHERE telegram_id = $1 AND ad_type = $2
        ORDER BY created_at DESC
        LIMIT 300
      `;
      params = [telegramId, ad_type];
    }
    const { rows } = await pool.query(query, params);
    res.json(rows);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

router.get('/users/:id/history', async (req, res) => {
  const telegramId = req.params.id;
  try {
    const taskQuery = `
      SELECT t.title, COALESCE(t.reward_dogs, 10) as reward_dogs, t.reward_tasky as reward, ut.completed_at 
      FROM user_tasks ut
      JOIN tasks t ON ut.task_id = t.id
      WHERE ut.telegram_id = $1
      ORDER BY ut.completed_at DESC
      LIMIT 200
    `;
    const tasksRes = await pool.query(taskQuery, [telegramId]);

    const adsRes = await pool.query(`
      SELECT id, ad_type, created_at, claimed
      FROM ad_views
      WHERE telegram_id = $1
      ORDER BY created_at DESC
      LIMIT 200
    `, [telegramId]);

    res.json({
      tasks: tasksRes.rows,
      ads: adsRes.rows
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

router.get('/users/:id/referrals', async (req, res) => {
  const telegramId = req.params.id;
  try {
    const query = `
      SELECT 
        u.telegram_id, u.username, u.first_name, u.balance, u.created_at,
        r.reward_paid as is_valid
      FROM users u
      JOIN referrals r ON u.telegram_id = r.referred_telegram_id
      WHERE u.referred_by = $1
      ORDER BY u.created_at DESC
    `;
    const { rows } = await pool.query(query, [telegramId]);
    res.json(rows);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

router.post('/users/:id/ban', async (req, res) => {
  const telegramId = req.params.id;
  const { is_banned } = req.body;
  try {
    await pool.query('UPDATE users SET is_banned = $1 WHERE telegram_id = $2', [is_banned, telegramId]);
    res.json({ success: true, message: `User ${is_banned ? 'banned' : 'unbanned'} successfully` });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

router.post('/users/:id/balance', async (req, res) => {
  const telegramId = req.params.id;
  const { balance } = req.body;
  if (typeof balance !== 'number') return res.status(400).json({ error: 'Invalid balance' });
  try {
    await pool.query('UPDATE users SET balance = $1 WHERE telegram_id = $2', [balance, telegramId]);
    res.json({ success: true, message: 'Balance updated successfully' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

router.post('/users/:id/gram-balance', async (req, res) => {
  const telegramId = req.params.id;
  const { gram_balance } = req.body;
  if (typeof gram_balance !== 'number') return res.status(400).json({ error: 'Invalid GRAM balance' });
  try {
    await pool.query('UPDATE users SET gram_balance = $1 WHERE telegram_id = $2', [gram_balance, telegramId]);
    res.json({ success: true, message: 'GRAM balance updated successfully' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

router.post('/users/:id/dogs-balance', async (req, res) => {
  const telegramId = req.params.id;
  const { dogs_balance } = req.body;
  if (typeof dogs_balance !== 'number' || dogs_balance < 0) return res.status(400).json({ error: 'Invalid DOGS balance' });
  try {
    await pool.query('UPDATE users SET dogs_balance = $1 WHERE telegram_id = $2', [dogs_balance, telegramId]);
    res.json({ success: true, message: 'DOGS balance updated successfully' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Per-user DOGS withdrawal min/max override (works for ANY user: paid or non-paid)
router.post('/users/:id/dogs-limits', async (req, res) => {
  const telegramId = String(req.params.id);
  const { dogs_min_withdrawal, dogs_max_withdrawal } = req.body || {};

  const parseNullablePositive = (val) => {
    if (val === null || val === undefined || String(val).trim() === '') return { ok: true, value: null };
    const n = Number(val);
    if (!Number.isFinite(n) || n < 1) return { ok: false, value: null };
    return { ok: true, value: n };
  };

  const minParsed = parseNullablePositive(dogs_min_withdrawal);
  const maxParsed = parseNullablePositive(dogs_max_withdrawal);
  if (!minParsed.ok) return res.status(400).json({ error: 'Custom min DOGS must be blank or a number >= 1' });
  if (!maxParsed.ok) return res.status(400).json({ error: 'Custom max DOGS must be blank or a number >= 1' });
  if (minParsed.value !== null && maxParsed.value !== null && minParsed.value > maxParsed.value) {
    return res.status(400).json({ error: 'Custom min DOGS cannot be greater than custom max DOGS' });
  }

  try {
    const upd = await pool.query(
      `UPDATE users
       SET dogs_min_withdrawal = $1, dogs_max_withdrawal = $2
       WHERE telegram_id::text = $3
       RETURNING telegram_id, dogs_min_withdrawal, dogs_max_withdrawal`,
      [minParsed.value, maxParsed.value, telegramId]
    );
    if (upd.rows.length === 0) return res.status(404).json({ error: 'User not found' });
    res.json({
      success: true,
      dogs_min_withdrawal: upd.rows[0].dogs_min_withdrawal !== null ? Number(upd.rows[0].dogs_min_withdrawal) : null,
      dogs_max_withdrawal: upd.rows[0].dogs_max_withdrawal !== null ? Number(upd.rows[0].dogs_max_withdrawal) : null,
      message: (minParsed.value === null && maxParsed.value === null)
        ? 'Per-user DOGS limits reset to default'
        : 'Per-user DOGS withdrawal limits saved'
    });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

router.post('/users/:id/trust-dogs', async (req, res) => {
  const telegramId = req.params.id;
  const trusted = Boolean(req.body?.is_trusted_dogs);
  try {
    await pool.query(
      trusted
        ? 'UPDATE users SET is_trusted_dogs = TRUE, is_banned = FALSE, referrals_paused = FALSE, channels_v3_verified = TRUE WHERE telegram_id = $1'
        : 'UPDATE users SET is_trusted_dogs = FALSE WHERE telegram_id = $1',
      [telegramId]
    );
    if (trusted) {
      await pool.query(
        "UPDATE dogs_withdrawals SET is_flagged = FALSE, flag_reason = NULL WHERE telegram_id::text = $1 AND status = 'pending'",
        [String(telegramId)]
      );
    }
    res.json({ success: true, message: trusted ? 'User marked Unsuspicious / Trusted' : 'Trusted status removed' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

router.post('/users/:id/spins', async (req, res) => {
  const telegramId = req.params.id;
  const { spins_to_add } = req.body;
  if (typeof spins_to_add !== 'number') return res.status(400).json({ error: 'Invalid spin count' });
  try {
    await pool.query('UPDATE users SET spins_available = spins_available + $1 WHERE telegram_id = $2', [spins_to_add, telegramId]);
    res.json({ success: true, message: 'Spins added successfully' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

router.post('/users/:id/gram-wallet', async (req, res) => {
  const telegramId = req.params.id;
  const { gram_wallet_address } = req.body;
  try {
    const cleanAddress = gram_wallet_address ? gram_wallet_address.trim() : null;
    await pool.query('UPDATE users SET gram_wallet_address = $1 WHERE telegram_id = $2', [cleanAddress, telegramId]);
    res.json({ success: true, message: 'Gram wallet address updated successfully' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

router.post('/users/:id/pause-referrals', async (req, res) => {
  const telegramId = req.params.id;
  const { referrals_paused } = req.body;
  try {
    await pool.query('UPDATE users SET referrals_paused = $1 WHERE telegram_id = $2', [referrals_paused, telegramId]);
    res.json({ success: true, message: `Referrals ${referrals_paused ? 'paused' : 'unpaused'} successfully` });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

router.post('/users/:id/ton-wallet', async (req, res) => {
  const telegramId = req.params.id;
  const { ton_wallet_address } = req.body;
  try {
    const cleanAddress = ton_wallet_address ? ton_wallet_address.trim() : null;
    await pool.query('UPDATE users SET wallet_address = $1 WHERE telegram_id = $2', [cleanAddress, telegramId]);
    res.json({ success: true, message: 'TON wallet address updated successfully' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

router.post('/users/:id/broadcast', async (req, res) => {
  const telegramId = req.params.id;
  const { message, reply_markup } = req.body;
  try {
    if (bot && bot.sendMessage) {
      const opts = { parse_mode: 'HTML', disable_web_page_preview: true };
      if (reply_markup) opts.reply_markup = reply_markup;
      await bot.sendMessage(telegramId, message, opts);
      res.json({ success: true, message: 'Message sent successfully' });
    } else {
      res.status(500).json({ error: 'Bot is not configured' });
    }
  } catch (error) {
    console.error('Broadcast failed:', error.message);
    res.status(500).json({ error: 'Failed to send message: ' + error.message });
  }
});

router.post('/users/:id/reset-ads', async (req, res) => {
  const telegramId = req.params.id;
  try {
    await pool.query('UPDATE users SET withdrawal_ads_watched = 0 WHERE telegram_id = $1', [telegramId]);
    res.json({ success: true, message: 'Ads progress reset to 0' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// ==========================================
// 7. BROADCAST (Custom Global)
// ==========================================
router.post('/broadcast', async (req, res) => {
  const { message, target } = req.body;
  if (!message || !message.trim()) return res.status(400).json({ error: 'Message is required' });
  
  if (global.customBroadcast && global.customBroadcast.status === 'running') {
    return res.status(400).json({ error: 'Another custom broadcast is currently in progress.' });
  }

  try {
    const adminIds = ['8823265955'];
    if (process.env.ADMIN_TELEGRAM_ID && !adminIds.includes(process.env.ADMIN_TELEGRAM_ID)) {
      adminIds.push(process.env.ADMIN_TELEGRAM_ID);
    }
    let targets = [];
    if (target === 'admin') {
      targets = adminIds;
    } else {
      const usersRes = await pool.query('SELECT telegram_id FROM users WHERE is_banned = false AND telegram_id IS NOT NULL');
      targets = usersRes.rows.map(r => r.telegram_id);
    }

    console.log(`[CUSTOM BROADCAST] Target: ${target || 'admin'}, Targets Count: ${targets.length}`);

    global.customBroadcast = {
      message,
      target: target || 'admin',
      total: targets.length,
      success: 0,
      failed: 0,
      status: 'running',
      currentIdx: 0,
      startTime: Date.now()
    };

    // Run in background worker
    setImmediate(async () => {
      const BATCH_SIZE = 25;
      for (let i = 0; i < targets.length; i += BATCH_SIZE) {
        if (global.customBroadcast && global.customBroadcast.status === 'cancelled') break;

        const batch = targets.slice(i, i + BATCH_SIZE);
        await Promise.all(batch.map(async (tid) => {
          try {
            const activeBot = getActiveTelegramBot();
            if (activeBot && typeof activeBot.sendMessage === 'function') {
              // Deep-link button: clicking it sends /start to the bot, which
              // registers the user as a Telegram Monthly Active User (MAU)
              const broadcastOpts = {
                parse_mode: 'HTML',
                reply_markup: {
                  inline_keyboard: [[
                    { text: '🤖 Open TASKY 🚀', web_app: { url: 'https://tasky-v3.vercel.app' } }
                  ]]
                }
              };
              await sendWithRetry(() => activeBot.sendMessage(tid, message, broadcastOpts));
              if (global.customBroadcast) global.customBroadcast.success++;
            } else {
              if (global.customBroadcast) {
                global.customBroadcast.failed++;
                global.customBroadcast.lastError = 'Telegram bot is not initialized';
              }
            }
          } catch (err) {
            if (global.customBroadcast) {
              global.customBroadcast.failed++;
              if (!isUserBlockError(err.message)) {
                global.customBroadcast.lastError = err.message;
              }
            }
          }
        }));
        if (global.customBroadcast) {
          global.customBroadcast.currentIdx = Math.min(i + BATCH_SIZE, targets.length);
        }
        await new Promise(r => setTimeout(r, 350));
      }
      if (global.customBroadcast && global.customBroadcast.status === 'running') {
        global.customBroadcast.status = 'completed';
      }
      console.log(`[CUSTOM BROADCAST] Finished! Success: ${global.customBroadcast?.success}, Failed: ${global.customBroadcast?.failed}`);
    });

    res.json({ success: true, message: `Custom broadcast started for ${targets.length} target(s).` });
  } catch (error) {
    console.error('Broadcast Error:', error);
    res.status(500).json({ error: 'Failed to start broadcast' });
  }
});

router.post('/broadcast/special-promo', async (req, res) => {
  try {
    const caption = `🚨 <b>NEW 24H OFFER UNLOCKED!</b> 🚨\n\nYou can now instantly claim a massive reward!\n🎁 <b>1 USDT + 20,000 TASKY!</b>\n\nAll you need is <b>10 friends</b>! 🤯`;
    
    const insertRes = await pool.query(
      "INSERT INTO pending_broadcasts (message) VALUES ($1) RETURNING id",
      [caption]
    );
    const broadcastId = insertRes.rows[0].id;

    if (bot && bot.sendMessage) {
      try {
        const adminId = '8823265955';
        const msg = `📢 *Special Promo Broadcast Preview*\n\nDo you want to send the 1 USDT + 20K TASKY promo broadcast (with photo) to ALL users?`;
        bot.sendMessage(adminId, msg, {
          parse_mode: 'Markdown',
          reply_markup: {
            inline_keyboard: [
              [{ text: '✅ Approve & Send to All', callback_data: `broadcast_special_promo_${broadcastId}` }]
            ]
          }
        });
      } catch (e) {
        console.error('Failed to send special promo preview:', e.message);
      }
    }

    res.json({ success: true, message: 'Special promo broadcast preview sent to your Telegram Admin Bot for approval!' });
  } catch (error) {
    console.error('Special Promo Broadcast Error:', error);
    res.status(500).json({ error: 'Failed to start special promo broadcast' });
  }
});

// ==========================================
// 8. SYSTEM SETTINGS
// ==========================================
router.get('/system/maintenance', async (req, res) => {
  try {
    const { rows } = await pool.query("SELECT value FROM system_settings WHERE key = 'maintenance'");
    if (rows.length > 0) {
      res.json(rows[0].value);
    } else {
      res.json({ active: false });
    }
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

router.post('/system/maintenance', async (req, res) => {
  const { active } = req.body;
  try {
    await pool.query(
      "INSERT INTO system_settings (key, value) VALUES ('maintenance', $1) ON CONFLICT (key) DO UPDATE SET value = $1",
      [JSON.stringify({ active: !!active })]
    );
    res.json({ success: true, active: !!active });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// ==========================================
// 9. MACHINES MANAGEMENT
// ==========================================
router.get('/machines', async (req, res) => {
  try {
    const { rows } = await pool.query('SELECT * FROM machines ORDER BY sort_order ASC');
    res.json(rows);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

router.post('/machines', async (req, res) => {
  const { name, rarity, min_holding, speed_bonus_percent, icon_key, reveal_at_holding, sort_order } = req.body;
  try {
    const query = `
      INSERT INTO machines (name, rarity, min_holding, speed_bonus_percent, icon_key, reveal_at_holding, sort_order)
      VALUES ($1, $2, $3, $4, $5, $6, $7)
      RETURNING *
    `;
    const { rows } = await pool.query(query, [name, rarity, min_holding, speed_bonus_percent, icon_key, reveal_at_holding, sort_order]);
    res.json(rows[0]);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

router.put('/machines/:id', async (req, res) => {
  const id = req.params.id;
  const { name, rarity, min_holding, speed_bonus_percent, icon_key, reveal_at_holding, sort_order } = req.body;
  try {
    const query = `
      UPDATE machines 
      SET name = $1, rarity = $2, min_holding = $3, speed_bonus_percent = $4, icon_key = $5, reveal_at_holding = $6, sort_order = $7
      WHERE id = $8 RETURNING *
    `;
    const { rows } = await pool.query(query, [name, rarity, min_holding, speed_bonus_percent, icon_key, reveal_at_holding, sort_order, id]);
    if (rows.length === 0) return res.status(404).json({ error: 'Machine not found' });
    res.json(rows[0]);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

router.delete('/machines/:id', async (req, res) => {
  const id = req.params.id;
  try {
    await pool.query('DELETE FROM user_machines WHERE machine_id = $1', [id]);
    const query = `DELETE FROM machines WHERE id = $1 RETURNING *`;
    const { rows } = await pool.query(query, [id]);
    if (rows.length === 0) return res.status(404).json({ error: 'Machine not found' });
    res.json({ success: true, message: 'Machine deleted successfully' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// ==========================================
// 10. SPECIAL OFFER CLAIMS
// ==========================================

// GET /admin/special-offers — list all claims
router.get('/special-offers', async (req, res) => {
  try {
    const { rows } = await pool.query(`
      SELECT 
        soc.id, soc.telegram_id, soc.offer_id, soc.status,
        soc.valid_referrals_at_claim, soc.claimed_at, soc.reviewed_at, soc.rejection_reason,
        u.username, u.first_name, u.balance, u.valid_referrals as current_valid_referrals
      FROM special_offer_claims soc
      JOIN users u ON soc.telegram_id = u.telegram_id
      ORDER BY soc.claimed_at DESC
      LIMIT 500
    `);
    res.json(rows);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// POST /admin/special-offers/review — approve or reject
router.post('/special-offers/review', async (req, res) => {
  const { claim_id, action, rejection_reason } = req.body;
  const OFFER_REWARD = 20000;

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const claimRes = await client.query(
      "SELECT telegram_id, status FROM special_offer_claims WHERE id = $1",
      [claim_id]
    );
    if (claimRes.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Claim not found' });
    }

    const { telegram_id, status } = claimRes.rows[0];
    if (status !== 'pending') {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'Claim is not in pending state' });
    }

    if (action === 'approve') {
      await client.query(
        "UPDATE special_offer_claims SET status = 'approved', reviewed_at = NOW() WHERE id = $1",
        [claim_id]
      );
      await client.query(
        'UPDATE users SET balance = balance + $1 WHERE telegram_id = $2',
        [OFFER_REWARD, telegram_id]
      );
      // Notify via Telegram bot
      if (bot && bot.sendMessage) {
        try {
          await bot.sendMessage(
            telegram_id,
            `🎉 <b>Congratulations!</b>\n\nYour Special Offer claim has been <b>approved</b>!\n\n<b>+20,000 TASKY</b> has been added to your balance! 🚀\n\nKeep inviting friends to unlock more rewards!`,
            { parse_mode: 'HTML' }
          );
        } catch (e) {
          console.error('Failed to notify user:', e.message);
        }
      }
    } else if (action === 'reject') {
      await client.query(
        "UPDATE special_offer_claims SET status = 'rejected', rejection_reason = $2, reviewed_at = NOW() WHERE id = $1",
        [claim_id, rejection_reason || 'Requirements not met']
      );
      // Notify user of rejection
      if (bot && bot.sendMessage) {
        try {
          await bot.sendMessage(
            telegram_id,
            `❌ <b>Special Offer Update</b>\n\nYour claim for the <b>Invite 20 Friends</b> offer was not approved.\n\nReason: ${rejection_reason || 'Requirements not met'}\n\nIf you believe this is a mistake, please contact support.`,
            { parse_mode: 'HTML' }
          );
        } catch (e) {
          console.error('Failed to notify user:', e.message);
        }
      }
    } else {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'Invalid action' });
    }

    await client.query('COMMIT');
    res.json({ success: true, message: `Claim ${action}d successfully` });
  } catch (error) {
    await client.query('ROLLBACK');
    res.status(500).json({ error: error.message });
  } finally {
    client.release();
  }
});

// ==========================================
// 9.5 CYBER AD REACTOR CLAIMS REVIEW
// ==========================================
// GET /admin/reactor-claims — list all reactor claims
router.get('/reactor-claims', async (req, res) => {
  try {
    const { rows } = await pool.query(`
      SELECT 
        rc.id, rc.telegram_id, rc.total_ads_watched, rc.stage_reached,
        rc.reward_usdt, rc.reward_grams, rc.reward_tasky, rc.wallet_address,
        rc.status, rc.claimed_at, rc.reviewed_at, rc.reviewed_by,
        rc.payout_tx_hash, rc.rejection_reason,
        u.username, u.first_name, u.balance,
        (SELECT COUNT(*) FROM ad_views WHERE telegram_id = rc.telegram_id AND ad_type IN ('reactor_usl', 'reactor_ad')) as verified_reactor_ads,
        (SELECT COUNT(*) FROM ad_views WHERE telegram_id = rc.telegram_id) as lifetime_ads
      FROM reactor_claims rc
      LEFT JOIN users u ON rc.telegram_id = u.telegram_id
      ORDER BY rc.claimed_at DESC
      LIMIT 500
    `);
    res.json(rows);
  } catch (error) {
    console.error('[Admin] Error fetching reactor claims:', error);
    res.status(500).json({ error: error.message });
  }
});

// POST /admin/reactor-claims/review — approve or reject reactor claim
router.post('/reactor-claims/review', async (req, res) => {
  const { claim_id, action, payout_tx_hash, rejection_reason } = req.body;

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const claimRes = await client.query(
      "SELECT * FROM reactor_claims WHERE id = $1",
      [claim_id]
    );
    if (claimRes.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Reactor claim not found' });
    }

    const claim = claimRes.rows[0];
    if (claim.status !== 'pending') {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'Claim is not in pending state' });
    }

    const telegram_id = claim.telegram_id;

    if (action === 'approve') {
      await client.query(
        `UPDATE reactor_claims 
         SET status = 'approved', reviewed_at = NOW(), reviewed_by = 'admin', payout_tx_hash = $2
         WHERE id = $1`,
        [claim_id, payout_tx_hash || 'PAID_MANUAL']
      );

      // Add TASKY bonus to balance
      if (claim.reward_tasky > 0) {
        await client.query(
          'UPDATE users SET balance = balance + $1 WHERE telegram_id = $2',
          [claim.reward_tasky, telegram_id]
        );
      }

      // Add Gram bonus to gram balance if applicable
      if (claim.reward_grams > 0) {
        await client.query(
          'UPDATE users SET gram_balance = COALESCE(gram_balance, 0) + $1 WHERE telegram_id = $2',
          [claim.reward_grams, telegram_id]
        ).catch(() => {});
      }

      // Notify user via Telegram bot
      const sendMsg = (bot && bot.sendMessage) ? bot.sendMessage.bind(bot) : (bot?.telegram?.sendMessage ? bot.telegram.sendMessage.bind(bot.telegram) : null);
      if (sendMsg) {
        try {
          const rewardText = `${claim.reward_usdt > 0 ? '<b>' + claim.reward_usdt + ' USDT</b> + ' : ''}<b>${claim.reward_grams} GRAM</b> + <b>${Number(claim.reward_tasky).toLocaleString()} TASKY</b>`;
          const txText = payout_tx_hash ? `\n🔗 <b>Transaction Proof:</b> <code>${payout_tx_hash}</code>` : '';
          await sendMsg(
            telegram_id,
            `⚡ <b>CYBER REACTOR REWARD APPROVED!</b> ⚡\n\n` +
            `🎉 Congratulations! Your <b>Stage ${claim.stage_reached} Overdrive</b> claim has been approved and disbursed!\n\n` +
            `💰 <b>Rewards Sent:</b> ${rewardText}\n` +
            `💳 <b>Wallet:</b> <code>${claim.wallet_address || 'Connected Wallet'}</code>` +
            `${txText}\n\n` +
            `🚀 Keep charging the Cyber Reactor to unlock the next Overdrive Jackpot!`,
            { parse_mode: 'HTML' }
          );
        } catch (e) {
          console.error('[Admin] Failed to notify user of approved reactor claim:', e.message);
        }
      }
    } else if (action === 'reject') {
      const reason = rejection_reason || 'Incomplete or unverified ad sessions';
      await client.query(
        "UPDATE reactor_claims SET status = 'rejected', rejection_reason = $2, reviewed_at = NOW(), reviewed_by = 'admin' WHERE id = $1",
        [claim_id, reason]
      );

      // Notify user of rejection
      const sendMsg = (bot && bot.sendMessage) ? bot.sendMessage.bind(bot) : (bot?.telegram?.sendMessage ? bot.telegram.sendMessage.bind(bot.telegram) : null);
      if (sendMsg) {
        try {
          await sendMsg(
            telegram_id,
            `❌ <b>Cyber Reactor Claim Update</b>\n\n` +
            `Your claim for the Cyber Ad Reactor reward was not approved.\n\n` +
            `📌 <b>Reason:</b> ${reason}\n\n` +
            `Please watch ads fully without skipping or closing early to ensure valid verification.`,
            { parse_mode: 'HTML' }
          );
        } catch (e) {
          console.error('[Admin] Failed to notify user of rejected reactor claim:', e.message);
        }
      }
    } else {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'Invalid action. Must be approve or reject.' });
    }

    await client.query('COMMIT');
    res.json({ success: true, message: `Reactor claim ${action}d successfully` });
  } catch (error) {
    await client.query('ROLLBACK');
    console.error('[Admin] Reactor claim review error:', error);
    res.status(500).json({ error: error.message });
  } finally {
    client.release();
  }
});

// ==========================================
// 10. PROMO CODES & DAILY AUTO DROP
// ==========================================
router.get('/promos/auto-drop-settings', async (req, res) => {
  try {
    const settings = await getAutoPromoSettings();
    res.json({ settings, channels: PROMO_CHANNELS.map(c => c.handle) });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

router.post('/promos/auto-drop-settings', async (req, res) => {
  try {
    const current = await getAutoPromoSettings();
    const dogsAmt = req.body.dogsAmount !== undefined ? Math.max(1, Number(req.body.dogsAmount) || 50) : (current.dogsAmount ?? 50);
    const updated = {
      ...current,
      enabled: req.body.enabled !== undefined ? Boolean(req.body.enabled) : current.enabled,
      dogsAmount: dogsAmt,
      minTasky: 0,
      maxTasky: 0,
      maxUses: req.body.maxUses !== undefined ? Math.max(1, parseInt(req.body.maxUses, 10) || 500) : current.maxUses
    };
    if (updated.enabled && (!updated.nextRunAt || updated.nextRunAt < Date.now())) {
      updated.nextRunAt = Date.now() + 24 * 60 * 60 * 1000;
    }
    await saveAutoPromoSettings(updated);
    res.json({ success: true, settings: updated });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

router.post('/promos/auto-drop-now', async (req, res) => {
  try {
    const settings = await getAutoPromoSettings();
    const result = await executeDailyPromoDrop({ isAutomated: false, customSettings: settings });
    if (result.promo) {
      const updated = {
        ...settings,
        lastCode: result.promo.code,
        lastRewardDogs: Number(result.promo.reward_dogs || 50),
        lastRewardTasky: Number(result.promo.reward_amount || 0),
        lastRunAt: Date.now()
      };
      await saveAutoPromoSettings(updated);
      return res.json({ success: true, promo: result.promo, delivery: result.delivery, settings: updated });
    }
    res.status(500).json({ error: result.error || 'Failed to drop promo code' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

router.post('/promos/rebroadcast-today', async (req, res) => {
  try {
    const settings = await getAutoPromoSettings();
    let existingPromo = null;
    if (settings.lastCode) {
      const pRes = await pool.query(
        'SELECT * FROM promo_codes WHERE code = $1 AND is_active = TRUE AND COALESCE(reward_dogs, 0) > 0 LIMIT 1',
        [settings.lastCode]
      );
      if (pRes.rows.length > 0) existingPromo = pRes.rows[0];
    }
    if (!existingPromo) {
      const latestRes = await pool.query(
        `SELECT * FROM promo_codes
         WHERE is_active = TRUE AND COALESCE(reward_dogs, 0) > 0
         ORDER BY created_at DESC LIMIT 1`
      );
      if (latestRes.rows.length > 0) existingPromo = latestRes.rows[0];
    }

    const result = await executeDailyPromoDrop({
      isAutomated: false,
      customSettings: settings,
      existingPromo
    });
    if (result.promo) {
      const updated = {
        ...settings,
        lastCode: result.promo.code,
        lastRewardDogs: Number(result.promo.reward_dogs || 50),
        lastRewardTasky: Number(result.promo.reward_amount || 0)
      };
      await saveAutoPromoSettings(updated);
      res.json({ success: true, reused: Boolean(existingPromo), promo: result.promo, delivery: result.delivery });
    } else {
      res.status(500).json({ error: result.error || 'Failed to rebroadcast code' });
    }
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

router.get('/promos', async (req, res) => {
  try {
    const result = await pool.query('SELECT * FROM promo_codes ORDER BY created_at DESC');
    res.json(result.rows);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

router.post('/promos', async (req, res) => {
  const { code, reward_amount, reward_dogs, max_uses, expires_at, reward_gram, require_ref } = req.body;
  try {
    const dogsVal = reward_dogs != null ? Number(reward_dogs) : 0;
    const taskyVal = reward_amount != null ? Number(reward_amount) : 0;
    const gramVal = reward_gram != null ? Number(reward_gram) : 0;
    const result = await pool.query(
      `INSERT INTO promo_codes (code, reward_amount, reward_dogs, max_uses, expires_at, reward_gram, require_ref) 
       VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *`,
      [code.toUpperCase(), taskyVal, dogsVal, max_uses, expires_at || null, gramVal, require_ref === true]
    );
    const promo = result.rows[0];

    // Notify admin bot with broadcast button
    if (bot && bot.sendMessage) {
      try {
        const adminId = '8823265955';
        const STABLE_APP_URL = 'https://tasky-v3.vercel.app';
        const parts = [];
        if (parseFloat(promo.reward_dogs || 0) > 0) parts.push(`<b>${promo.reward_dogs} DOGS 🦴</b>`);
        if (parseFloat(promo.reward_amount || 0) > 0) parts.push(`<b>${promo.reward_amount} TASKY</b>`);
        if (parseFloat(promo.reward_gram || 0) > 0) parts.push(`<b>${promo.reward_gram} GRAM 💎</b>`);
        const rewardText = parts.length > 0 ? parts.join(' & ') : '<b>50 DOGS 🦴</b>';
        let msg = `<b>[BROADCAST PREVIEW]</b>\n\n🎁 <b>New Daily Gift Code!</b>\n\nA new secret code has been dropped!\nUse the code below in the app to instantly claim <b>${rewardText}</b>!\n\n🎟 <b>Code:</b> <code>${promo.code}</code>\n⚡️ <b>Max Uses:</b> ${promo.max_uses}\n\n`;
        if (promo.require_ref) {
          msg += `⚠️ <b>Note:</b> You must invite 1 new user to claim this code!\n\n`;
        }
        msg += `<i>Hurry! The code expires once all uses are claimed.</i>\n\n---\n<b>Do you want to broadcast this gift code to all users?</b>`;
        
        bot.sendMessage(adminId, msg, {
          parse_mode: 'HTML',
          reply_markup: {
            inline_keyboard: [
              [{ text: '🎁 Claim Now (Preview)', web_app: { url: STABLE_APP_URL } }],
              [{ text: '📢 Broadcast to All Users', callback_data: `broadcast_promo_${promo.id}` }]
            ]
          }
        });
      } catch (e) {
        console.error('Failed to send promo admin notification:', e.message);
      }
    }

    res.json({ success: true, promo });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

router.put('/promos/:id', async (req, res) => {
  const { id } = req.params;
  const { is_active } = req.body;
  try {
    const result = await pool.query(
      `UPDATE promo_codes SET is_active = $1 WHERE id = $2 RETURNING *`,
      [is_active, id]
    );
    res.json({ success: true, promo: result.rows[0] });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

router.delete('/promos/:id', async (req, res) => {
  const { id } = req.params;
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('DELETE FROM user_promo_claims WHERE promo_id = $1', [id]);
    await client.query('DELETE FROM promo_codes WHERE id = $1', [id]);
    await client.query('COMMIT');
    res.json({ success: true });
  } catch (error) {
    await client.query('ROLLBACK');
    res.status(500).json({ error: error.message });
  } finally {
    client.release();
  }
});

// Helper to enrich Gram claim row with real-time Telegram verification & anti-fraud analytics
async function enrichGramClaimRow(row, isHistory = false) {
  let liveName = row.first_name || '';
  let liveUsername = row.username || '';
  const fullName = `${row.first_name || ''} ${row.username || ''}`.toLowerCase();
  let hasSuffix = fullName.includes('tasky');
  let inCommunity = false;
  let inChannel = false;

  const tid = row.telegram_id;

  if (!isHistory && bot && typeof bot.getChat === 'function') {
    try {
      const chatPromise = bot.getChat(tid);
      const chat = await Promise.race([chatPromise, new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 2500))]).catch(() => null);
      if (chat) {
        const fName = chat?.first_name || '';
        const lName = chat?.last_name || '';
        liveName = `${fName} ${lName}`.trim() || row.first_name || '';
        if (chat?.username) liveUsername = chat.username;
        const fullNameLower = `${fName} ${lName}`.toLowerCase();
        hasSuffix = fullNameLower.includes('tasky');
      }
    } catch (e) {}

    try {
      const cmPromise = bot.getChatMember('@TaskyOfficialCommunity', tid);
      const cm = await Promise.race([cmPromise, new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 2500))]).catch(() => null);
      if (cm && ['member', 'administrator', 'creator'].includes(cm.status)) {
        inCommunity = true;
      }
    } catch (e) {}

    try {
      const chPromise = bot.getChatMember('@Tasky_Official', tid);
      const ch = await Promise.race([chPromise, new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 2500))]).catch(() => null);
      if (ch && ['member', 'administrator', 'creator'].includes(ch.status)) {
        inChannel = true;
      }
    } catch (e) {}
  }

  const adsCount = parseInt(row.today_gram_ads_watched || 0, 10);
  const gigaAds = parseInt(row.today_giga_ads || 0, 10);
  const monetagAds = parseInt(row.today_monetag_ads || 0, 10);
  const durationMins = parseFloat(row.watch_duration_mins || 0);
  const avgSec = parseFloat(row.avg_interval_sec || 0);
  const tasksDone = parseInt(row.tasks_completed_count || 0, 10);
  const pastPayouts = parseInt(row.approved_gram_claims_count || 0, 10);

  // Calculate Trust Score & Anti-Fraud Verdict
  let trustScore = 100;
  const riskFlags = [];
  const goodFlags = [];

  if (!hasSuffix) {
    trustScore -= 25;
    riskFlags.push('No | Tasky 🐾 Suffix in Profile Name');
  } else {
    goodFlags.push('Suffix Active');
  }

  if (!inCommunity && !isHistory) {
    trustScore -= 20;
    riskFlags.push('Not in Official Community Group');
  } else if (inCommunity) {
    goodFlags.push('Community Member');
  }

  if (!inChannel && !isHistory) {
    trustScore -= 10;
    riskFlags.push('Not in Official Channel');
  } else if (inChannel) {
    goodFlags.push('Channel Member');
  }

  if (adsCount < 50 && !isHistory) {
    trustScore -= 40;
    riskFlags.push(`Incomplete Ads: Only ${adsCount}/50 in 24h window`);
  } else if (adsCount >= 50) {
    goodFlags.push('50/50 Ads Completed');
  }

  if (adsCount >= 30 && durationMins < 3.0 && durationMins > 0) {
    trustScore -= 45;
    riskFlags.push(`Suspicious Fast Pace: 50 ads in ${durationMins}m (Avg ${avgSec}s/ad)`);
  } else if (durationMins >= 10.0) {
    goodFlags.push(`Realistic Pace: ${durationMins}m watch time`);
  }

  if (pastPayouts > 0) {
    goodFlags.push(`${pastPayouts} past payouts approved`);
  }
  if (tasksDone > 5) {
    goodFlags.push(`${tasksDone} app tasks completed`);
  }

  trustScore = Math.max(0, Math.min(100, trustScore));

  let trustVerdict = 'VERIFIED_REAL';
  if (trustScore < 50 || riskFlags.some(f => f.includes('Suspicious Fast Pace') || f.includes('Incomplete Ads'))) {
    trustVerdict = 'HIGH_RISK';
  } else if (trustScore < 80 || riskFlags.length > 0) {
    trustVerdict = 'NEEDS_REVIEW';
  }

  return {
    ...row,
    live_name: liveName,
    live_username: liveUsername,
    has_suffix: hasSuffix,
    in_community: inCommunity,
    in_channel: inChannel,
    today_gram_ads_watched: adsCount,
    today_giga_ads: gigaAds,
    today_monetag_ads: monetagAds,
    watch_duration_mins: durationMins,
    avg_interval_sec: avgSec,
    tasks_completed_count: tasksDone,
    trust_score: trustScore,
    trust_verdict: trustVerdict,
    risk_flags: riskFlags,
    good_flags: goodFlags
  };
}

// ==========================================
// 11. GRAM CLAIMS (0.02 GRAM REWARD)
// ==========================================
router.get('/gram/claims/pending', async (req, res) => {
  try {
    const query = `
      SELECT 
        gc.id as claim_id, gc.gram_wallet_address, gc.amount, gc.requested_at, gc.tx_hash, gc.is_flagged, gc.flag_reason,
        u.telegram_id, u.username, u.first_name, u.created_at, u.total_referrals, u.valid_referrals, u.total_ads_watched,
        (SELECT COUNT(*) FROM swaps WHERE telegram_id = gc.telegram_id AND status = 'done') as approved_swaps_count,
        (SELECT COUNT(*) FROM withdrawals WHERE telegram_id = gc.telegram_id AND status = 'approved') as approved_withdrawals_count,
        (SELECT COUNT(*) FROM gram_claims WHERE telegram_id = gc.telegram_id AND status = 'approved') as approved_gram_claims_count,
        (SELECT COUNT(*) FROM gram_withdrawals WHERE telegram_id = gc.telegram_id AND status = 'approved') as approved_gram_withdrawals_count,
        (SELECT COUNT(*) FROM user_tasks WHERE telegram_id = gc.telegram_id AND status = 'approved') as tasks_completed_count,
        (SELECT COUNT(*) FROM user_nft_cards WHERE telegram_id = gc.telegram_id AND is_completed = false) as active_nfts_count,
        (SELECT COUNT(*) FROM ad_views WHERE telegram_id = gc.telegram_id AND ad_type IN ('gram_ad', 'gram_gigapub', 'gram_monetag', 'gram_adexium') AND created_at >= gc.requested_at - INTERVAL '24 hours' AND created_at <= gc.requested_at) as today_gram_ads_watched,
        (SELECT COUNT(*) FILTER (WHERE ad_type IN ('gram_ad', 'gram_gigapub')) FROM ad_views WHERE telegram_id = gc.telegram_id AND created_at >= gc.requested_at - INTERVAL '24 hours' AND created_at <= gc.requested_at) as today_giga_ads,
        (SELECT COUNT(*) FILTER (WHERE ad_type IN ('gram_monetag', 'gram_adexium')) FROM ad_views WHERE telegram_id = gc.telegram_id AND created_at >= gc.requested_at - INTERVAL '24 hours' AND created_at <= gc.requested_at) as today_monetag_ads,
        (SELECT ROUND(EXTRACT(EPOCH FROM (MAX(created_at) - MIN(created_at)))::numeric / 60, 1) FROM ad_views WHERE telegram_id = gc.telegram_id AND ad_type IN ('gram_ad', 'gram_gigapub', 'gram_monetag', 'gram_adexium') AND created_at >= gc.requested_at - INTERVAL '24 hours' AND created_at <= gc.requested_at) as watch_duration_mins,
        (SELECT ROUND((EXTRACT(EPOCH FROM (MAX(created_at) - MIN(created_at)))::numeric / NULLIF(COUNT(*) - 1, 0))::numeric, 1) FROM ad_views WHERE telegram_id = gc.telegram_id AND ad_type IN ('gram_ad', 'gram_gigapub', 'gram_monetag', 'gram_adexium') AND created_at >= gc.requested_at - INTERVAL '24 hours' AND created_at <= gc.requested_at) as avg_interval_sec,
        (SELECT MIN(created_at) FROM ad_views WHERE telegram_id = gc.telegram_id AND ad_type IN ('gram_ad', 'gram_gigapub', 'gram_monetag', 'gram_adexium') AND created_at >= gc.requested_at - INTERVAL '24 hours' AND created_at <= gc.requested_at) as first_ad_at,
        (SELECT MAX(created_at) FROM ad_views WHERE telegram_id = gc.telegram_id AND ad_type IN ('gram_ad', 'gram_gigapub', 'gram_monetag', 'gram_adexium') AND created_at >= gc.requested_at - INTERVAL '24 hours' AND created_at <= gc.requested_at) as last_ad_at,
        (SELECT COUNT(*) FROM gram_claims WHERE telegram_id = gc.telegram_id AND requested_at <= gc.requested_at) as claim_seq,
        (SELECT COALESCE(processed_at, requested_at) FROM gram_claims WHERE telegram_id = gc.telegram_id AND status = 'approved' AND id != gc.id ORDER BY COALESCE(processed_at, requested_at) DESC LIMIT 1) as last_claim_at
      FROM gram_claims gc
      LEFT JOIN users u ON gc.telegram_id::text = u.telegram_id::text
      WHERE gc.status IN ('pending', 'processing')
      ORDER BY gc.requested_at ASC
    `;
    const { rows } = await pool.query(query);

    const enrichedRows = await Promise.all(rows.map(r => enrichGramClaimRow(r, false)));

    res.json(enrichedRows);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

router.get('/gram/claims/history', async (req, res) => {
  try {
    const query = `
      SELECT 
        gc.id as claim_id, gc.gram_wallet_address, gc.amount, gc.requested_at, gc.status, gc.rejection_reason, gc.processed_at, gc.tx_hash, gc.is_flagged, gc.flag_reason,
        u.telegram_id, u.username, u.first_name, u.created_at, u.total_referrals, u.valid_referrals, u.total_ads_watched,
        (SELECT COUNT(*) FROM swaps WHERE telegram_id = gc.telegram_id AND status = 'done') as approved_swaps_count,
        (SELECT COUNT(*) FROM withdrawals WHERE telegram_id = gc.telegram_id AND status = 'approved') as approved_withdrawals_count,
        (SELECT COUNT(*) FROM gram_claims WHERE telegram_id = gc.telegram_id AND status = 'approved') as approved_gram_claims_count,
        (SELECT COUNT(*) FROM gram_withdrawals WHERE telegram_id = gc.telegram_id AND status = 'approved') as approved_gram_withdrawals_count,
        (SELECT COUNT(*) FROM user_tasks WHERE telegram_id = gc.telegram_id AND status = 'approved') as tasks_completed_count,
        (SELECT COUNT(*) FROM user_nft_cards WHERE telegram_id = gc.telegram_id AND is_completed = false) as active_nfts_count,
        (SELECT COUNT(*) FROM ad_views WHERE telegram_id = gc.telegram_id AND ad_type IN ('gram_ad', 'gram_gigapub', 'gram_monetag', 'gram_adexium') AND created_at >= gc.requested_at - INTERVAL '24 hours' AND created_at <= gc.requested_at) as today_gram_ads_watched,
        (SELECT COUNT(*) FILTER (WHERE ad_type IN ('gram_ad', 'gram_gigapub')) FROM ad_views WHERE telegram_id = gc.telegram_id AND created_at >= gc.requested_at - INTERVAL '24 hours' AND created_at <= gc.requested_at) as today_giga_ads,
        (SELECT COUNT(*) FILTER (WHERE ad_type IN ('gram_monetag', 'gram_adexium')) FROM ad_views WHERE telegram_id = gc.telegram_id AND created_at >= gc.requested_at - INTERVAL '24 hours' AND created_at <= gc.requested_at) as today_monetag_ads,
        (SELECT ROUND(EXTRACT(EPOCH FROM (MAX(created_at) - MIN(created_at)))::numeric / 60, 1) FROM ad_views WHERE telegram_id = gc.telegram_id AND ad_type IN ('gram_ad', 'gram_gigapub', 'gram_monetag', 'gram_adexium') AND created_at >= gc.requested_at - INTERVAL '24 hours' AND created_at <= gc.requested_at) as watch_duration_mins,
        (SELECT ROUND((EXTRACT(EPOCH FROM (MAX(created_at) - MIN(created_at)))::numeric / NULLIF(COUNT(*) - 1, 0))::numeric, 1) FROM ad_views WHERE telegram_id = gc.telegram_id AND ad_type IN ('gram_ad', 'gram_gigapub', 'gram_monetag', 'gram_adexium') AND created_at >= gc.requested_at - INTERVAL '24 hours' AND created_at <= gc.requested_at) as avg_interval_sec,
        (SELECT MIN(created_at) FROM ad_views WHERE telegram_id = gc.telegram_id AND ad_type IN ('gram_ad', 'gram_gigapub', 'gram_monetag', 'gram_adexium') AND created_at >= gc.requested_at - INTERVAL '24 hours' AND created_at <= gc.requested_at) as first_ad_at,
        (SELECT MAX(created_at) FROM ad_views WHERE telegram_id = gc.telegram_id AND ad_type IN ('gram_ad', 'gram_gigapub', 'gram_monetag', 'gram_adexium') AND created_at >= gc.requested_at - INTERVAL '24 hours' AND created_at <= gc.requested_at) as last_ad_at,
        (SELECT COUNT(*) FROM gram_claims WHERE telegram_id = gc.telegram_id AND requested_at <= gc.requested_at) as claim_seq,
        (SELECT COALESCE(processed_at, requested_at) FROM gram_claims WHERE telegram_id = gc.telegram_id AND status = 'approved' AND id != gc.id AND (processed_at < gc.processed_at OR gc.processed_at IS NULL) ORDER BY COALESCE(processed_at, requested_at) DESC LIMIT 1) as last_claim_at
      FROM gram_claims gc
      LEFT JOIN users u ON gc.telegram_id::text = u.telegram_id::text
      WHERE gc.status IN ('approved', 'rejected')
      ORDER BY COALESCE(gc.processed_at, gc.requested_at) DESC
      LIMIT 500
    `;
    const { rows } = await pool.query(query);
    const enrichedRows = await Promise.all(rows.map(r => enrichGramClaimRow(r, true)));
    res.json(enrichedRows);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

router.post('/gram/claims/review', async (req, res) => {
  const { claim_id, action, rejection_reason, tx_hash, auto_send } = req.body || {};
  const effectiveAction = action || ((tx_hash || auto_send) ? 'approve' : (rejection_reason ? 'reject' : null));

  let resolvedTxHash = tx_hash ? String(tx_hash).trim() : '';

  if (effectiveAction === 'approve' && auto_send) {
    try {
      const { Address } = require('@ton/core');
      const { hasTreasuryBalance, sendTon } = require('../services/autoPayoutService');

      const lockRes = await pool.query(
        `UPDATE gram_claims SET status = 'processing' WHERE id = $1 AND status = 'pending' RETURNING telegram_id, amount, gram_wallet_address`,
        [claim_id]
      );
      if (lockRes.rows.length === 0) {
        const existingRes = await pool.query('SELECT status, tx_hash FROM gram_claims WHERE id = $1', [claim_id]);
        if (existingRes.rows.length > 0 && existingRes.rows[0].status === 'approved') {
          return res.json({ success: true, message: 'Claim was already approved and paid!', tx_hash: existingRes.rows[0].tx_hash });
        }
        return res.status(400).json({ error: 'Claim not found or already processing/processed' });
      }

      const lockedClaim = lockRes.rows[0];
      const payoutAmt = parseFloat(lockedClaim.amount || 0.02);
      const targetWallet = String(lockedClaim.gram_wallet_address || '').trim();

      try {
        Address.parse(targetWallet);
      } catch {
        await pool.query(`UPDATE gram_claims SET status = 'pending' WHERE id = $1 AND status = 'processing'`, [claim_id]);
        return res.status(400).json({ error: 'Invalid TON wallet address on this claim.' });
      }

      if (!Number.isFinite(payoutAmt) || payoutAmt <= 0) {
        await pool.query(`UPDATE gram_claims SET status = 'pending' WHERE id = $1 AND status = 'processing'`, [claim_id]);
        return res.status(400).json({ error: 'Invalid payout amount on this claim.' });
      }

      const hasBalance = await hasTreasuryBalance(payoutAmt);
      if (!hasBalance) {
        await pool.query(`UPDATE gram_claims SET status = 'pending' WHERE id = $1 AND status = 'processing'`, [claim_id]);
        return res.status(400).json({ error: 'Treasury TON balance too low for payout + gas (or TREASURY_MNEMONIC not set).' });
      }

      const sendRes = await sendTon(targetWallet, payoutAmt);
      if (!sendRes.success) {
        await pool.query(`UPDATE gram_claims SET status = 'pending' WHERE id = $1 AND status = 'processing'`, [claim_id]);
        return res.status(400).json({ error: sendRes.error || 'On-chain transaction failed' });
      }

      resolvedTxHash = sendRes.txHash;
    } catch (sendErr) {
      await pool.query(`UPDATE gram_claims SET status = 'pending' WHERE id = $1 AND status = 'processing'`, [claim_id]).catch(() => {});
      return res.status(500).json({ error: sendErr.message || 'On-chain send failed' });
    }
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const claimRes = await client.query('SELECT telegram_id, amount, gram_wallet_address FROM gram_claims WHERE id = $1 AND status IN (\'pending\', \'processing\')', [claim_id]);
    if (claimRes.rows.length === 0) {
      const existingRes = await client.query('SELECT status, tx_hash FROM gram_claims WHERE id = $1', [claim_id]);
      if (existingRes.rows.length > 0 && existingRes.rows[0].status === 'approved') {
        if (resolvedTxHash) {
          await client.query('UPDATE gram_claims SET tx_hash = $2 WHERE id = $1', [claim_id, resolvedTxHash]);
        }
        await client.query('COMMIT');
        return res.json({ success: true, message: 'Claim was already approved and is marked as Paid!' });
      }
      throw new Error('Claim not found or already processed');
    }

    const { telegram_id, amount, gram_wallet_address } = claimRes.rows[0];

    if (effectiveAction === 'approve') {
      if (!resolvedTxHash) {
        await client.query('ROLLBACK');
        return res.status(400).json({ error: 'Transaction hash or Tonviewer link is mandatory to approve this Gram claim.' });
      }
      await client.query(`UPDATE gram_claims SET status = 'approved', processed_at = NOW(), tx_hash = $2 WHERE id = $1`, [claim_id, resolvedTxHash]);
      
      // Check referral validity for the user who claimed
      const userRes = await client.query('SELECT referred_by, username, first_name FROM users WHERE telegram_id = $1', [telegram_id]);
      const referred_by = userRes.rows[0]?.referred_by;
      if (referred_by) {
        const { checkReferralValidity } = require('../utils/referral');
        await checkReferralValidity(client, telegram_id, referred_by);
      }

      if (bot && bot.sendMessage) {
        try {
          let txText = '';
          const txLink = resolvedTxHash ? (resolvedTxHash.startsWith('http') ? resolvedTxHash : `https://tonviewer.com/transaction/${resolvedTxHash}`) : null;
          if (txLink) {
            txText = `\n🎁 <b>Payment Proof:</b> <a href="${txLink}">View Transaction</a>`;
          }
          await bot.sendMessage(
            telegram_id,
            `🎁 <b>Gram Reward Approved & Paid!</b> 🎁\n\nYour request for the <b>${amount} GRAM</b> reward has been successfully approved and the payment has been sent to your wallet! 🚀${txText}\n\n⚠️ <b>COMPULSORY REQUIREMENT:</b>\nYou <b>MUST</b> take a screenshot of your received payment and share it in our <a href="https://t.me/TaskyOfficialCommunity">Official Community Group</a> immediately.\n\n<i>Failure to share your payment proof will result in a permanent ban from all future rewards!</i>`,
            {
              parse_mode: 'HTML',
              link_preview_options: txLink ? {
                url: txLink,
                is_disabled: false,
                prefer_large_media: true,
                show_above_text: false
              } : { is_disabled: false }
            }
          );
        } catch (e) {
          console.error('Failed to notify user of Gram claim approval:', e.message);
        }
      }

      // Broadcast verified payout proof to official Telegram Payout Channel
      const userFull = userRes.rows[0];
      broadcastPayoutProof(bot, {
        type: 'Daily Quest 0.02 GRAM',
        amount: amount || '0.02',
        token: 'GRAM',
        wallet: gram_wallet_address,
        tx_hash: resolvedTxHash || null,
        telegram_id: telegram_id,
        username: userFull?.username,
        first_name: userFull?.first_name
      }).catch(e => console.error('[PayoutProof] Gram claim error:', e.message));

    } else if (effectiveAction === 'reject') {
      await client.query(`UPDATE gram_claims SET status = 'rejected', rejection_reason = $2, processed_at = NOW() WHERE id = $1`, [claim_id, rejection_reason]);
      
      // Reset ad_views claimed flag so user can complete ads properly again
      await client.query(`
        UPDATE ad_views 
        SET claimed = FALSE 
        WHERE telegram_id = $1 
          AND ad_type IN ('gram_ad', 'gram_gigapub', 'gram_adexium', 'gram_monetag') 
          AND created_at >= NOW() - INTERVAL '48 hours'
      `, [telegram_id]);

      if (bot && bot.sendMessage) {
        try {
          await bot.sendMessage(
            telegram_id,
            `❌ <b>Gram Reward Claim Rejected</b>\n\nYour request for the <b>${amount} GRAM</b> reward was rejected.\n\n<b>Reason:</b> ${rejection_reason || 'Did not meet requirements'}\n\n<i>Your ad progress has been reset so you can complete the ads properly and re-submit.</i>`,
            { parse_mode: 'HTML' }
          );
        } catch (e) {
          console.error('Failed to notify user of Gram claim rejection:', e.message);
        }
      }
    } else {
      throw new Error('Invalid action');
    }

    await client.query('COMMIT');
    res.json({
      success: true,
      tx_hash: resolvedTxHash || undefined,
      message: auto_send && resolvedTxHash
        ? `Sent on-chain & approved! TX: ${resolvedTxHash.slice(0, 12)}...`
        : `Claim ${effectiveAction}d successfully`
    });
  } catch (error) {
    await client.query('ROLLBACK');
    res.status(500).json({ error: error.message });
  } finally {
    client.release();
  }
});

// Global tracking variables for broadcasts
global.promoBroadcast = null;
global.nftBroadcast = null;
global.customBroadcast = null;
global.gramReminderBroadcast = null;
let cachedBannerPhotoId = null;

router.get('/broadcast/promo-status', (req, res) => {
  res.json(global.promoBroadcast);
});

router.get('/broadcast/nft-status', (req, res) => {
  res.json(global.nftBroadcast);
});

router.get('/broadcast/custom-status', (req, res) => {
  res.json(global.customBroadcast);
});

router.get('/broadcast/gram-reminder-status', (req, res) => {
  res.json(global.gramReminderBroadcast);
});

router.get('/broadcast/auto-gram-status', async (req, res) => {
  try {
    const settings = await getAutoGramSettings();
    res.json({ ...settings, templates: BROADCAST_TEMPLATES });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/broadcast/toggle-auto-gram', async (req, res) => {
  try {
    const { enabled, templateIndex, intervalHours, targetAudience } = req.body;
    const settings = await getAutoGramSettings();

    const prevInterval = Number(settings.intervalHours || DEFAULT_INTERVAL_HOURS);
    const parsedHours = intervalHours !== undefined ? Math.max(1.5, parseFloat(intervalHours) || DEFAULT_INTERVAL_HOURS) : prevInterval;
    const intervalMs = parsedHours * 60 * 60 * 1000;

    settings.enabled = Boolean(enabled);
    settings.intervalHours = parsedHours;
    settings.scheduleVersion = 2;
    if (targetAudience === 'all' || targetAudience === 'non_claimants') {
      settings.targetAudience = targetAudience;
    }
    if (typeof templateIndex !== 'undefined') {
      settings.templateIndex = (parseInt(templateIndex, 10) || 0) % BROADCAST_TEMPLATES.length;
    }

    // Recompute nextRunAt cleanly on enable or when delay interval changes
    if (settings.enabled && (!settings.nextRunAt || settings.nextRunAt < Date.now() || parsedHours !== prevInterval)) {
      const baseTime = settings.lastRunAt && (settings.lastRunAt + intervalMs > Date.now())
        ? settings.lastRunAt
        : Date.now();
      settings.nextRunAt = baseTime + intervalMs;
    }

    await saveAutoGramSettings(settings);
    res.json({ success: true, settings: { ...settings, templates: BROADCAST_TEMPLATES } });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/broadcast/cancel/:type', (req, res) => {
  const { type } = req.params;
  const map = {
    nft: 'nftBroadcast',
    promo: 'promoBroadcast',
    gram: 'gramReminderBroadcast',
    custom: 'customBroadcast',
    'dogs-warn': 'dogsWarnBroadcast',
  };
  const key = map[type];
  if (key && global[key]) {
    global[key].status = 'cancelled';
    return res.json({ success: true, message: `Broadcast ${type} cancelled.` });
  }
  res.status(404).json({ error: 'No active broadcast found for type' });
});

router.get('/broadcast/diagnostics', (req, res) => {
  const tokenKeys = ['TELEGRAM_BOT_TOKEN', 'BOT_TOKEN', 'TG_BOT_TOKEN', 'TELEGRAM_TOKEN'];
  const tokenInfo = {};
  tokenKeys.forEach(k => {
    const val = process.env[k];
    tokenInfo[k] = val ? `SET (length=${val.length}, starts=${val.substring(0, 8)}...)` : 'NOT SET';
  });

  const activeBot = getActiveTelegramBot();

  res.json({
    bot_isDummy: bot ? bot.isDummy : 'bot is null',
    bot_hasSendMessage: typeof bot?.sendMessage === 'function',
    bot_hasSendPhoto: typeof bot?.sendPhoto === 'function',
    activeBot_available: activeBot !== null,
    activeBot_isDummy: activeBot ? activeBot.isDummy : 'n/a',
    token_env: tokenInfo,
    node_env: process.env.NODE_ENV || 'not set',
    nft_banner_path_exists: require('fs').existsSync(require('path').join(__dirname, '../public/uploads/nft_banner_official.jpg')),
    last_nft_broadcast: global.nftBroadcast || null
  });
});

router.post('/broadcast/nft', async (req, res) => {
  const { message, target, image_url } = req.body;
  if (!message) return res.status(400).json({ error: 'Message content is required' });

  if (global.nftBroadcast && global.nftBroadcast.status === 'running') {
    return res.status(400).json({ error: 'Another NFT broadcast is currently in progress.' });
  }

  try {
    const adminIds = ['8823265955'];
    if (process.env.ADMIN_TELEGRAM_ID && !adminIds.includes(process.env.ADMIN_TELEGRAM_ID)) {
      adminIds.push(process.env.ADMIN_TELEGRAM_ID);
    }
    let targets = [];
    if (target === 'admin') {
      targets = adminIds;
    } else {
      const usersRes = await pool.query('SELECT telegram_id FROM users WHERE is_banned = false AND telegram_id IS NOT NULL');
      targets = usersRes.rows.map(r => r.telegram_id);
    }

    console.log(`[NFT BROADCAST] Target: ${target}, Image: ${image_url || 'None'}, Targets Count: ${targets.length}`);

    global.nftBroadcast = {
      target,
      image_url: image_url || null,
      total: targets.length,
      success: 0,
      failed: 0,
      status: 'running',
      currentIdx: 0,
      startTime: Date.now()
    };

    // Run high-speed background worker
    setImmediate(async () => {
      const BATCH_SIZE = 25;
      const activeBot = getActiveTelegramBot();
      if (!activeBot) {
        if (global.nftBroadcast) {
          global.nftBroadcast.status = 'failed';
          global.nftBroadcast.lastError = 'Telegram Bot token not provided on server';
        }
        return;
      }

      const replyMarkup = {
        inline_keyboard: [
          [{ text: '⚡ Claim Your NFT Miner Now 💎', web_app: { url: 'https://tasky-v3.vercel.app' } }]
        ]
      };

      let globalBannerFileId = cachedBannerPhotoId;
      const bannerPath = path.join(__dirname, '../public/uploads/nft_banner_official.jpg');
      
      // Pre-upload image ONCE to get Telegram file_id (saves ~1.2 GB of outbound server bandwidth per broadcast)
      if (!globalBannerFileId && image_url && fs.existsSync(bannerPath) && typeof activeBot.sendPhoto === 'function' && targets.length > 0) {
        try {
          const firstRes = await activeBot.sendPhoto(targets[0], fs.createReadStream(bannerPath), {
            caption: message,
            parse_mode: 'HTML',
            reply_markup: replyMarkup
          });
          if (firstRes && firstRes.photo && firstRes.photo.length > 0) {
            globalBannerFileId = firstRes.photo[firstRes.photo.length - 1].file_id;
            cachedBannerPhotoId = globalBannerFileId;
          }
        } catch (_) {}
      }

      for (let i = 0; i < targets.length; i += BATCH_SIZE) {
        if (global.nftBroadcast && global.nftBroadcast.status === 'cancelled') break;

        const batch = targets.slice(i, i + BATCH_SIZE);
        await Promise.all(batch.map(async (tid) => {
          try {
            let sent = false;
            if (image_url && typeof activeBot.sendPhoto === 'function') {
              const photoSource = globalBannerFileId || cachedBannerPhotoId || (fs.existsSync(bannerPath) ? fs.createReadStream(bannerPath) : image_url);

              try {
                const resPhoto = await sendWithRetry(() => activeBot.sendPhoto(tid, photoSource, {
                  caption: message,
                  parse_mode: 'HTML',
                  reply_markup: replyMarkup
                }));
                sent = true;
                if (!globalBannerFileId && resPhoto && resPhoto.photo && resPhoto.photo.length > 0) {
                  globalBannerFileId = resPhoto.photo[resPhoto.photo.length - 1].file_id;
                  cachedBannerPhotoId = globalBannerFileId;
                }
              } catch (photoErr) {
                if (!isUserBlockError(photoErr.message)) {
                  console.warn(`[NFT BROADCAST] photo send error for ${tid}, falling back to text:`, photoErr.message);
                }
              }
            }

            if (!sent && typeof activeBot.sendMessage === 'function') {
              await sendWithRetry(() => activeBot.sendMessage(tid, message, {
                parse_mode: 'HTML',
                reply_markup: replyMarkup
              }));
              sent = true;
            }

            if (sent && global.nftBroadcast) {
              global.nftBroadcast.success++;
            } else if (global.nftBroadcast) {
              global.nftBroadcast.failed++;
            }
          } catch (e) {
            if (global.nftBroadcast) {
              global.nftBroadcast.failed++;
              if (!isUserBlockError(e.message)) {
                global.nftBroadcast.lastError = e.message;
              }
            }
          }
        }));

        if (global.nftBroadcast) {
          global.nftBroadcast.currentIdx = Math.min(i + BATCH_SIZE, targets.length);
        }
        await new Promise(r => setTimeout(r, 350));
      }

      if (global.nftBroadcast && global.nftBroadcast.status === 'running') {
        global.nftBroadcast.status = 'completed';
      }
      console.log(`[NFT BROADCAST] Finished! Success: ${global.nftBroadcast?.success}, Failed: ${global.nftBroadcast?.failed}`);
    });

    res.json({ success: true, message: `NFT Broadcast started for ${targets.length} target(s).` });
  } catch (err) {
    console.error('Error starting NFT broadcast:', err);
    res.status(500).json({ error: 'Failed to start NFT broadcast' });
  }
});

router.post('/broadcast/promo', async (req, res) => {
  const { code, target } = req.body;
  if (!code) return res.status(400).json({ error: 'Promo code is required' });

  if (global.promoBroadcast && global.promoBroadcast.status === 'running') {
    return res.status(400).json({ error: 'Another broadcast is currently in progress.' });
  }

  const text = `🎉 <b>NEW PROMO CODE RELEASED!</b> 🎉\n\nClaim your reward now using this code inside the app:\n👉 <code>${code.toUpperCase()}</code> 👈\n<i>(Tap the code above to copy it)</i>\n\n🚀 Open the app and enter the code to redeem!`;

  try {
    const adminIds = ['8823265955'];
    if (process.env.ADMIN_TELEGRAM_ID && !adminIds.includes(process.env.ADMIN_TELEGRAM_ID)) {
      adminIds.push(process.env.ADMIN_TELEGRAM_ID);
    }
    let targets = [];
    if (target === 'admin') {
      targets = adminIds;
    } else {
      const usersRes = await pool.query('SELECT telegram_id FROM users WHERE is_banned = false AND telegram_id IS NOT NULL');
      targets = usersRes.rows.map(r => r.telegram_id);
    }

    console.log(`[PROMO BROADCAST] Code: ${code}, Target: ${target}, Targets Count: ${targets.length}`);

    global.promoBroadcast = {
      code: code.toUpperCase(),
      target,
      total: targets.length,
      success: 0,
      failed: 0,
      status: 'running',
      currentIdx: 0,
      startTime: Date.now()
    };

    // Run high-speed background worker
    setImmediate(async () => {
      const BATCH_SIZE = 25;
      const activeBot = getActiveTelegramBot();
      if (!activeBot) {
        if (global.promoBroadcast) {
          global.promoBroadcast.status = 'failed';
          global.promoBroadcast.lastError = 'Telegram bot is not initialized';
        }
        return;
      }

      const replyMarkup = {
        inline_keyboard: [
          [{ text: '🎁 Open App & Claim Reward 🚀', web_app: { url: 'https://tasky-v3.vercel.app' } }]
        ]
      };

      for (let i = 0; i < targets.length; i += BATCH_SIZE) {
        if (global.promoBroadcast && global.promoBroadcast.status === 'cancelled') break;

        const batch = targets.slice(i, i + BATCH_SIZE);
        await Promise.all(batch.map(async (tid) => {
          try {
            await sendWithRetry(() => activeBot.sendMessage(tid, text, { 
              parse_mode: 'HTML',
              reply_markup: replyMarkup
            }));
            if (global.promoBroadcast) global.promoBroadcast.success++;
          } catch (err) {
            if (global.promoBroadcast) {
              global.promoBroadcast.failed++;
              if (!isUserBlockError(err.message)) {
                global.promoBroadcast.lastError = err.message;
              }
            }
          }
        }));

        if (global.promoBroadcast) {
          global.promoBroadcast.currentIdx = Math.min(i + BATCH_SIZE, targets.length);
        }
        await new Promise(r => setTimeout(r, 350));
      }

      if (global.promoBroadcast && global.promoBroadcast.status === 'running') {
        global.promoBroadcast.status = 'completed';
      }
      console.log(`[PROMO BROADCAST] Finished! Success: ${global.promoBroadcast?.success}, Failed: ${global.promoBroadcast?.failed}`);
    });

    res.json({ success: true, message: 'Broadcast started' });
  } catch (error) {
    console.error('[PROMO BROADCAST] Error in route:', error.message);
    res.status(500).json({ error: error.message });
  }
});

router.post('/broadcast/gram-reminder', async (req, res) => {
  const { target, templateIndex } = req.body;

  if (global.gramReminderBroadcast && global.gramReminderBroadcast.status === 'running') {
    return res.status(400).json({ error: 'Another campaign broadcast is currently in progress.' });
  }

  const idx = (parseInt(templateIndex, 10) || 0) % BROADCAST_TEMPLATES.length;
  const selectedTemplate = BROADCAST_TEMPLATES[idx] || BROADCAST_TEMPLATES[0];
  const text = selectedTemplate.text;
  const buttonText = selectedTemplate.button;

  try {
    const adminIds = ['8823265955'];
    if (process.env.ADMIN_TELEGRAM_ID && !adminIds.includes(process.env.ADMIN_TELEGRAM_ID)) {
      adminIds.push(process.env.ADMIN_TELEGRAM_ID);
    }
    let targets = [];
    if (target === 'admin') {
      targets = adminIds;
    } else if (target === 'non_claimants') {
      const query = `
        SELECT telegram_id FROM users 
        WHERE is_banned = false 
          AND telegram_id IS NOT NULL
          AND telegram_id NOT IN (
            SELECT telegram_id FROM gram_claims 
            WHERE telegram_id IS NOT NULL
              AND requested_at >= NOW() - INTERVAL '24 hours'
              AND status IN ('pending', 'approved')
          )
      `;
      const usersRes = await pool.query(query);
      targets = usersRes.rows.map(r => r.telegram_id);
    } else {
      const usersRes = await pool.query('SELECT telegram_id FROM users WHERE is_banned = false AND telegram_id IS NOT NULL');
      targets = usersRes.rows.map(r => r.telegram_id);
    }

    console.log(`[GRAM REMINDER BROADCAST] Target: ${target}, Targets Count: ${targets.length}`);

    global.gramReminderBroadcast = {
      target,
      total: targets.length,
      success: 0,
      failed: 0,
      status: 'running',
      currentIdx: 0,
      templateIndex: idx,
      startTime: Date.now()
    };

    // Run high-speed background worker
    setImmediate(async () => {
      const BATCH_SIZE = 25;
      const activeBot = getActiveTelegramBot();
      if (!activeBot) {
        if (global.gramReminderBroadcast) {
          global.gramReminderBroadcast.status = 'failed';
          global.gramReminderBroadcast.lastError = 'Telegram bot is not initialized';
        }
        return;
      }

      const replyMarkup = {
        inline_keyboard: [
          [{ text: buttonText, web_app: { url: 'https://tasky-v3.vercel.app' } }]
        ]
      };

      for (let i = 0; i < targets.length; i += BATCH_SIZE) {
        if (global.gramReminderBroadcast && global.gramReminderBroadcast.status === 'cancelled') break;

        const batch = targets.slice(i, i + BATCH_SIZE);
        await Promise.all(batch.map(async (tid) => {
          try {
            await sendWithRetry(() => activeBot.sendMessage(tid, text, { 
              parse_mode: 'HTML',
              reply_markup: replyMarkup
            }));
            if (global.gramReminderBroadcast) global.gramReminderBroadcast.success++;
          } catch (err) {
            if (global.gramReminderBroadcast) {
              global.gramReminderBroadcast.failed++;
              if (!isUserBlockError(err.message)) {
                global.gramReminderBroadcast.lastError = err.message;
              }
            }
          }
        }));

        if (global.gramReminderBroadcast) {
          global.gramReminderBroadcast.currentIdx = Math.min(i + BATCH_SIZE, targets.length);
        }
        await new Promise(r => setTimeout(r, 350));
      }

      if (global.gramReminderBroadcast && global.gramReminderBroadcast.status === 'running') {
        global.gramReminderBroadcast.status = 'completed';
      }
      console.log(`[GRAM BROADCAST] Finished! Success: ${global.gramReminderBroadcast?.success}, Failed: ${global.gramReminderBroadcast?.failed}`);
    });

    res.json({ success: true, message: 'Gram reminder broadcast started' });
  } catch (error) {
    console.error('[GRAM BROADCAST] Error in route:', error.message);
    res.status(500).json({ error: error.message });
  }
});


// POST /api/admin/broadcast/warn-gram-history
router.post('/broadcast/warn-gram-history', async (req, res) => {
  try {
    const communityLink = 'https://t.me/TaskyOfficialCommunity';
    const text =
      `⚠️ <b>Warning — Proof Required</b>\n\n` +
      `We noticed that you claimed your <b>GRAM reward</b> but have <b>not shared proof</b> of your GRAM withdrawal in our official community.\n\n` +
      `📌 <b>This is strictly required to keep your claims valid.</b>\n\n` +
      `Please post a screenshot of your GRAM transaction in our official community group and tag it with <b>#GramProof</b> <b>#taskyproof</b>:\n` +
      `👉 <a href="${communityLink}">${communityLink}</a>\n\n` +
      `Failure to do so will result in future claims being <b>rejected</b>.\n\n` +
      `— <i>Tasky Admin Team</i>`;

    const replyMarkup = {
      inline_keyboard: [
        [{ text: '💬 Join Community & Post Proof', url: communityLink }]
      ]
    };

    const usersRes = await pool.query(`
      SELECT DISTINCT telegram_id FROM gram_claims 
      WHERE telegram_id IS NOT NULL
    `);
    const targets = usersRes.rows.map(r => r.telegram_id);

    if (targets.length === 0) {
      return res.status(400).json({ error: 'No claimants found in history.' });
    }

    const activeBot = getActiveTelegramBot();
    if (!activeBot) {
      return res.status(500).json({ error: 'Telegram bot is not initialized' });
    }

    // High-speed batch delivery in background
    setImmediate(async () => {
      const BATCH_SIZE = 25;
      let success = 0;
      let failed = 0;

      for (let i = 0; i < targets.length; i += BATCH_SIZE) {
        const batch = targets.slice(i, i + BATCH_SIZE);
        await Promise.all(batch.map(async (tid) => {
          try {
            await sendWithRetry(() => activeBot.sendMessage(tid, text, {
              parse_mode: 'HTML',
              reply_markup: replyMarkup
            }));
            success++;
          } catch (err) {
            failed++;
          }
        }));
        await new Promise(r => setTimeout(r, 350));
      }
      console.log(`[WARN GRAM HISTORY] Finished! Total: ${targets.length}, Success: ${success}, Failed: ${failed}`);
    });

    res.json({
      success: true,
      total_targets: targets.length,
      message: `Broadcasting warning to ${targets.length} unique claimants from history!`
    });
  } catch (error) {
    console.error('[WARN GRAM HISTORY] Error:', error);
    res.status(500).json({ error: error.message });
  }
});

// GET /api/admin/broadcast/warn-dogs-status
router.get('/broadcast/warn-dogs-status', (req, res) => {
  res.json(global.dogsWarnBroadcast || { status: 'idle', total: 0, success: 0, failed: 0, currentIdx: 0 });
});

// POST /api/admin/broadcast/warn-dogs-history
router.post('/broadcast/warn-dogs-history', async (req, res) => {
  if (global.dogsWarnBroadcast && global.dogsWarnBroadcast.status === 'running') {
    return res.status(400).json({ error: 'A DOGS warning broadcast is already running.' });
  }
  try {
    const scope = req.body?.scope || 'approved'; // 'admin' | 'approved' | 'all_withdrawers'
    const communityLink = 'https://t.me/TaskyOfficialCommunity';
    const defaultText =
      `⚠️ <b>ACTION REQUIRED: Share Your DOGS Payout Proof!</b>\n\n` +
      `We noticed you received a <b>DOGS withdrawal</b> from <b>Tasky</b>, but have <b>not shared your payout proof</b> in our official community yet.\n\n` +
      `📌 <b>Strict Requirement:</b> Sharing payout proof keeps rewards transparent and is <b>required to unlock &amp; approve your next DOGS withdrawal</b>.\n\n` +
      `👇 <b>How to complete this in 10 seconds:</b>\n` +
      `1️⃣ Take a screenshot of your received <b>DOGS</b> in your TON wallet\n` +
      `2️⃣ Post it in 👉 <a href="${communityLink}">@TaskyOfficialCommunity</a>\n` +
      `3️⃣ Add hashtags: <b>#DogsProof</b> <b>#TaskyProof</b>\n\n` +
      `⛔ <i>Accounts that do not post payout proof risk having future DOGS claims paused or rejected.</i>\n\n` +
      `— <i>Tasky Admin Team</i>`;

    const text = (req.body?.message && String(req.body.message).trim()) || defaultText;

    const replyMarkup = {
      inline_keyboard: [
        [{ text: '💬 Share Proof in Community', url: communityLink }]
      ]
    };

    let targets = [];
    if (scope === 'admin') {
      const adminId = String(process.env.ADMIN_TELEGRAM_ID || '8823265955').trim();
      targets = [adminId];
    } else if (scope === 'all_withdrawers') {
      const usersRes = await pool.query(`
        SELECT DISTINCT dw.telegram_id
        FROM dogs_withdrawals dw
        JOIN users u ON u.telegram_id::text = dw.telegram_id::text
        WHERE dw.status IN ('approved', 'pending', 'processing')
          AND COALESCE(u.is_banned, FALSE) = FALSE
          AND dw.telegram_id IS NOT NULL
      `);
      targets = usersRes.rows.map(r => r.telegram_id);
    } else {
      const usersRes = await pool.query(`
        SELECT DISTINCT dw.telegram_id
        FROM dogs_withdrawals dw
        JOIN users u ON u.telegram_id::text = dw.telegram_id::text
        WHERE dw.status = 'approved'
          AND COALESCE(u.is_banned, FALSE) = FALSE
          AND dw.telegram_id IS NOT NULL
      `);
      targets = usersRes.rows.map(r => r.telegram_id);
    }

    if (targets.length === 0) {
      return res.status(400).json({ error: 'No non-banned DOGS withdrawal users found for this target.' });
    }

    const activeBot = getActiveTelegramBot();
    if (!activeBot) {
      return res.status(500).json({ error: 'Telegram bot is not initialized' });
    }

    global.dogsWarnBroadcast = {
      status: 'running',
      scope,
      total: targets.length,
      currentIdx: 0,
      success: 0,
      failed: 0,
      lastError: null,
      startedAt: new Date().toISOString(),
    };

    setImmediate(async () => {
      const BATCH_SIZE = 25;
      for (let i = 0; i < targets.length; i += BATCH_SIZE) {
        if (global.dogsWarnBroadcast?.status === 'cancelled') break;
        const batch = targets.slice(i, i + BATCH_SIZE);
        await Promise.all(batch.map(async (tid) => {
          try {
            await sendWithRetry(() => activeBot.sendMessage(tid, text, {
              parse_mode: 'HTML',
              disable_web_page_preview: true,
              reply_markup: replyMarkup
            }));
            if (global.dogsWarnBroadcast) global.dogsWarnBroadcast.success++;
          } catch (err) {
            if (global.dogsWarnBroadcast) {
              global.dogsWarnBroadcast.failed++;
              global.dogsWarnBroadcast.lastError = err.message;
            }
          }
        }));
        if (global.dogsWarnBroadcast) {
          global.dogsWarnBroadcast.currentIdx = Math.min(i + BATCH_SIZE, targets.length);
        }
        await new Promise(r => setTimeout(r, 350));
      }
      if (global.dogsWarnBroadcast && global.dogsWarnBroadcast.status === 'running') {
        global.dogsWarnBroadcast.status = 'completed';
      }
      console.log(`[WARN DOGS HISTORY] Finished! Total: ${targets.length}, Success: ${global.dogsWarnBroadcast?.success}, Failed: ${global.dogsWarnBroadcast?.failed}`);
    });

    res.json({
      success: true,
      total_targets: targets.length,
      scope,
      message: `Broadcasting DOGS proof warning to ${targets.length} user(s)!`
    });
  } catch (error) {
    console.error('[WARN DOGS HISTORY] Error:', error);
    if (global.dogsWarnBroadcast) {
      global.dogsWarnBroadcast.status = 'failed';
      global.dogsWarnBroadcast.lastError = error.message;
    }
    res.status(500).json({ error: error.message });
  }
});

// ─── GRAM CURRENCY WITHDRAWAL MANAGEMENT ─────────────────────────────────────

// GET /api/admin/gram-withdrawals — list all gram withdrawal requests
router.get('/gram-withdrawals', async (req, res) => {
  try {
    const { rows } = await pool.query(`
      SELECT gw.*, u.username, u.first_name
      FROM gram_withdrawals gw
      LEFT JOIN users u ON gw.telegram_id = u.telegram_id
      ORDER BY gw.requested_at DESC
      LIMIT 200
    `);

    const enriched = await Promise.all(rows.map(async (r) => {
      let liveName = r.first_name || '';
      let liveUsername = r.username || '';
      let hasSuffix = false;
      try {
        if (bot && bot.getChat) {
          const chat = await bot.getChat(r.telegram_id);
          const fName = chat?.first_name || '';
          const lName = chat?.last_name || '';
          liveName = `${fName} ${lName}`.trim() || r.first_name || '';
          if (chat?.username) liveUsername = chat.username;
          const fullNameLower = `${fName} ${lName}`.toLowerCase();
          hasSuffix = fullNameLower.includes('tasky');
        }
      } catch (e) {}
      return {
        ...r,
        live_name: liveName,
        live_username: liveUsername,
        has_suffix: hasSuffix
      };
    }));

    res.json(enriched);
  } catch (err) {
    console.error('Error fetching gram withdrawals:', err);
    res.status(500).json({ error: 'Internal server error' });
  }
});

// POST /api/admin/gram-withdrawals/:id/approve
router.post('/gram-withdrawals/:id/approve', async (req, res) => {
  const { id } = req.params;
  const { tx_hash } = req.body;
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const wRes = await client.query(
      `SELECT * FROM gram_withdrawals WHERE id = $1 AND status = 'pending' FOR UPDATE`,
      [id]
    );
    if (wRes.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Withdrawal not found or already processed' });
    }
    const w = wRes.rows[0];

    if (!tx_hash || !tx_hash.trim()) {
      await client.query('ROLLBACK');
      return res.status(400).json({ error: 'Transaction hash or Tonviewer link is mandatory to approve this GRAM withdrawal.' });
    }
    await client.query(
      `UPDATE gram_withdrawals SET status = 'approved', processed_at = NOW(), tx_hash = $2 WHERE id = $1`,
      [id, tx_hash.trim()]
    );

    // Check referral validity for the user who withdrew
    const userRes = await client.query('SELECT referred_by, username, first_name FROM users WHERE telegram_id = $1', [w.telegram_id]);
    const referred_by = userRes.rows[0]?.referred_by;
    if (referred_by) {
      const { checkReferralValidity } = require('../utils/referral');
      await checkReferralValidity(client, w.telegram_id, referred_by);
    }

    await client.query('COMMIT');
    // Notify user
    if (bot && bot.sendMessage) {
      try {
        let txText = '';
        const txLink = tx_hash ? (tx_hash.trim().startsWith('http') ? tx_hash.trim() : `https://tonviewer.com/transaction/${tx_hash.trim()}`) : null;
        if (txLink) {
          txText = `\n🔗 <b>Payment Proof:</b> <a href="${txLink}">View Transaction</a>`;
        }
        bot.sendMessage(
          w.telegram_id,
          `💎 <b>GRAM Withdrawal Approved!</b> 💎\n\n💰 <b>Amount:</b> <code>${w.amount} GRAM</code>\n🏦 <b>Address:</b> <code>${w.wallet_address}</code>\n\n🚀 Your GRAM withdrawal request has been successfully approved and is on the way!${txText}\n\n📢 <b>SHARE PROOF TO GET REWARDS:</b>\nShare a screenshot of your payment proof in our community to qualify for future bonus rewards:\n👉 <a href="https://t.me/TaskyOfficialCommunity">Join Tasky Official Community</a>\n\nThank you! 💎`,
          {
            parse_mode: 'HTML',
            link_preview_options: txLink ? {
              url: txLink,
              is_disabled: false,
              prefer_large_media: true,
              show_above_text: false
            } : { is_disabled: false }
          }
        );
      } catch (e) {}
    }

    // Check if user owns an NFT card for special NFT Payout Proof branding
    let isNftUser = false;
    let userNftName = null;
    try {
      const nftCheck = await pool.query(`
        SELECT nc.name 
        FROM user_nft_cards unc 
        JOIN nft_cards nc ON unc.nft_id = nc.id 
        WHERE unc.telegram_id = $1 
        ORDER BY unc.purchased_at DESC LIMIT 1
      `, [w.telegram_id]);
      if (nftCheck.rows.length > 0) {
        isNftUser = true;
        userNftName = nftCheck.rows[0].name;
      }
    } catch (e) {
      console.error('[AdminApprove] NFT check error:', e.message);
    }

    // Broadcast to official Telegram Payout Channel
    broadcastPayoutProof(bot, {
      type: isNftUser ? 'NFT Miner Return' : 'Gram Balance Withdrawal',
      amount: w.amount,
      token: 'GRAM',
      wallet: w.wallet_address,
      tx_hash: tx_hash || null,
      telegram_id: w.telegram_id,
      username: userRes.rows[0]?.username,
      first_name: userRes.rows[0]?.first_name,
      is_nft: isNftUser,
      nft_name: userNftName
    }).catch(e => console.error('[PayoutProof] Gram withdrawal error:', e.message));

    res.json({ success: true });
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('Error approving gram withdrawal:', err);
    res.status(500).json({ error: 'Internal server error' });
  } finally {
    client.release();
  }
});

// POST /api/admin/gram-withdrawals/:id/reject
router.post('/gram-withdrawals/:id/reject', async (req, res) => {
  const { id } = req.params;
  const { rejection_reason, refund } = req.body;
  const shouldRefund = refund !== false;
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const wRes = await client.query(
      `SELECT * FROM gram_withdrawals WHERE id = $1 AND status = 'pending' FOR UPDATE`,
      [id]
    );
    if (wRes.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Withdrawal not found or already processed' });
    }
    const w = wRes.rows[0];
    await client.query(
      `UPDATE gram_withdrawals SET status = 'rejected', rejection_reason = $2, processed_at = NOW() WHERE id = $1`,
      [id, rejection_reason || 'Rejected by admin']
    );
    if (shouldRefund) {
      await client.query(
        `UPDATE users SET gram_balance = COALESCE(gram_balance, 0) + $1 WHERE telegram_id = $2`,
        [w.amount, w.telegram_id]
      );
    }
    await client.query('COMMIT');
    // Notify user
    if (bot && bot.sendMessage) {
      try {
        bot.sendMessage(
          w.telegram_id,
          `❌ <b>GRAM Withdrawal Rejected</b>\n\nYour withdrawal of <b>${w.amount} GRAM</b> was rejected.\n<b>Reason:</b> ${rejection_reason || 'Did not meet requirements'}\n\n${shouldRefund ? 'Your GRAM balance has been refunded. 💎' : 'No refund issued due to rule violation.'}`,
          { parse_mode: 'HTML' }
        );
      } catch (e) {}
    }
    res.json({ success: true, refunded: shouldRefund });
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('Error rejecting gram withdrawal:', err);
    res.status(500).json({ error: 'Internal server error' });
  } finally {
    client.release();
  }
});

// POST /api/admin/send-gram-reminder/:telegram_id
router.post('/send-gram-reminder/:telegram_id', async (req, res) => {
  const { telegram_id } = req.params;
  
  if (bot && bot.sendMessage) {
    try {
      const msg = `⚠️ <b>You have not claimed your daily GRAM reward yet!</b>\n\nGo complete your 50 daily ads now and claim your <b>0.02 GRAM</b> reward directly to your TON wallet!\n\n💎 <b>Claim your GRAM now:</b>`;
      const opts = {
        parse_mode: 'HTML',
        reply_markup: {
          inline_keyboard: [
            [{ text: '💎 Claim your GRAM', web_app: { url: 'https://tasky-v3.vercel.app' } }]
          ]
        }
      };
      bot.sendMessage(telegram_id, msg, opts).catch(e => console.error('Bot send error', e));
      res.json({ success: true });
    } catch (err) {
      console.error('Error sending reminder:', err);
      res.status(500).json({ error: 'Failed to send message' });
    }
  } else {
    res.status(500).json({ error: 'Bot not configured' });
  }
});

// GET /api/admin/nft-holders
router.get('/nft-holders', async (req, res) => {
  try {
    const holdersQuery = `
      SELECT 
        unc.id as instance_id,
        unc.telegram_id,
        unc.purchased_at,
        unc.last_claimed_at,
        unc.claims_done,
        unc.total_earned_gram,
        unc.is_completed,
        unc.total_days,
        u.username,
        u.first_name,
        COALESCE(u.gram_balance, 0) as gram_balance,
        nc.id as nft_id,
        nc.name as nft_name,
        nc.price_gram,
        nc.daily_yield_gram,
        nc.duration_days,
        nc.total_yield_gram
      FROM user_nft_cards unc
      JOIN users u ON unc.telegram_id = u.telegram_id
      JOIN nft_cards nc ON unc.nft_id = nc.id
      ORDER BY unc.purchased_at DESC
    `;
    const { rows: rawHolders } = await pool.query(holdersQuery);

    const depositsQuery = `
      SELECT telegram_id, amount_gram, tx_hash, status, created_at
      FROM gram_deposits
      ORDER BY created_at DESC
    `;
    const { rows: rawDeposits } = await pool.query(depositsQuery).catch(() => ({ rows: [] }));

    const depositsByTelegramId = {};
    const totalDepositedByTelegramId = {};
    for (const dep of rawDeposits) {
      const tid = String(dep.telegram_id);
      if (!depositsByTelegramId[tid]) depositsByTelegramId[tid] = [];
      depositsByTelegramId[tid].push({
        amount_gram: parseFloat(dep.amount_gram || 0),
        tx_hash: dep.tx_hash,
        status: dep.status,
        created_at: dep.created_at
      });
      if (dep.status === 'approved') {
        totalDepositedByTelegramId[tid] = (totalDepositedByTelegramId[tid] || 0) + parseFloat(dep.amount_gram || 0);
      }
    }

    const withdrawalsQuery = `
      SELECT telegram_id, amount, requested_at, status, tx_hash, wallet_address
      FROM gram_withdrawals
      ORDER BY requested_at DESC
    `;
    const { rows: rawWithdrawals } = await pool.query(withdrawalsQuery).catch(() => ({ rows: [] }));

    const withdrawalsByTelegramId = {};
    const totalWithdrawnByTelegramId = {};
    for (const w of rawWithdrawals) {
      const tid = String(w.telegram_id);
      if (!withdrawalsByTelegramId[tid]) withdrawalsByTelegramId[tid] = [];
      withdrawalsByTelegramId[tid].push({
        amount_gram: parseFloat(w.amount || 0),
        requested_at: w.requested_at,
        status: w.status,
        tx_hash: w.tx_hash,
        wallet_address: w.wallet_address
      });
      if (w.status === 'approved') {
        totalWithdrawnByTelegramId[tid] = (totalWithdrawnByTelegramId[tid] || 0) + parseFloat(w.amount || 0);
      }
    }

    const holders = rawHolders.map(h => {
      const durationDays = parseInt(h.total_days || h.duration_days, 10) || 10;
      const dailyYield = parseFloat(h.daily_yield_gram) || 0;
      return {
        ...h,
        gram_balance: parseFloat(h.gram_balance || 0),
        duration_days: durationDays,
        total_yield_gram: durationDays * dailyYield
      };
    });

    // Group holders by telegram_id to build distinct users array
    const userMap = {};
    for (const h of holders) {
      const tid = String(h.telegram_id);
      if (!userMap[tid]) {
        userMap[tid] = {
          telegram_id: h.telegram_id,
          username: h.username,
          first_name: h.first_name,
          gram_balance: h.gram_balance,
          latest_purchased_at: h.purchased_at,
          total_deposited_gram: totalDepositedByTelegramId[tid] || 0,
          total_withdrawn_gram: totalWithdrawnByTelegramId[tid] || 0,
          total_spent_gram: 0,
          total_daily_yield: 0,
          total_earned_gram: 0,
          miners_count: 0,
          active_miners_count: 0,
          max_withdrawal_limit: 0.02,
          miners: [],
          deposits: depositsByTelegramId[tid] || [],
          withdrawals: withdrawalsByTelegramId[tid] || []
        };
      }

      const price = parseFloat(h.price_gram || 0);
      const dailyYield = parseFloat(h.daily_yield_gram || 0);
      const claimsDone = parseInt(h.claims_done || 0, 10);
      const durationDays = parseInt(h.duration_days || 10, 10);
      const isCompleted = claimsDone >= durationDays || h.is_completed;

      // Calculate max withdrawal limit for user based on highest tier owned
      if (price >= 5.0) {
        userMap[tid].max_withdrawal_limit = Math.max(userMap[tid].max_withdrawal_limit, 0.07);
      } else if (price >= 1.0) {
        userMap[tid].max_withdrawal_limit = Math.max(userMap[tid].max_withdrawal_limit, 0.05);
      } else if (price >= 0.5) {
        userMap[tid].max_withdrawal_limit = Math.max(userMap[tid].max_withdrawal_limit, 0.03);
      }

      userMap[tid].miners_count += 1;
      userMap[tid].total_spent_gram += price;
      userMap[tid].total_earned_gram += parseFloat(h.total_earned_gram || 0);

      if (!isCompleted) {
        userMap[tid].active_miners_count += 1;
        userMap[tid].total_daily_yield += dailyYield;
      }

      userMap[tid].miners.push({
        instance_id: h.instance_id,
        nft_id: h.nft_id,
        nft_name: h.nft_name,
        price_gram: price,
        daily_yield_gram: dailyYield,
        claims_done: claimsDone,
        duration_days: durationDays,
        total_earned_gram: parseFloat(h.total_earned_gram || 0),
        purchased_at: h.purchased_at,
        is_completed: isCompleted
      });
    }

    const users = Object.values(userMap);

    const statsQuery = `
      SELECT 
        COUNT(DISTINCT telegram_id) as total_unique_holders,
        COUNT(id) as total_miners_sold,
        COALESCE(SUM(total_earned_gram), 0) as total_yield_distributed
      FROM user_nft_cards
    `;
    const { rows: statsRows } = await pool.query(statsQuery);

    const balanceRes = await pool.query("SELECT COALESCE(SUM(gram_balance), 0) as total_gram_balance FROM users");
    const depositRes = await pool.query("SELECT COALESCE(SUM(amount_gram), 0) as total_gram_deposited FROM gram_deposits WHERE status = 'approved'");

    res.json({
      success: true,
      stats: {
        total_unique_holders: parseInt(statsRows[0].total_unique_holders, 10) || 0,
        total_miners_sold: parseInt(statsRows[0].total_miners_sold, 10) || 0,
        total_yield_distributed: parseFloat(statsRows[0].total_yield_distributed) || 0,
        total_gram_balance: parseFloat(balanceRes.rows[0].total_gram_balance) || 0,
        total_gram_deposited: parseFloat(depositRes.rows[0].total_gram_deposited) || 0
      },
      users,
      holders
    });
  } catch (err) {
    console.error('Error fetching admin NFT holders:', err);
    res.status(500).json({ error: err.message });
  }
});

// GET /api/admin/gram-deposits
router.get('/gram-deposits', async (req, res) => {
  try {
    const depositsQuery = `
      SELECT 
        gd.id,
        gd.telegram_id,
        gd.amount_gram,
        gd.tx_hash,
        gd.auto_verified,
        gd.status,
        gd.created_at,
        u.username,
        u.first_name,
        COALESCE(u.gram_balance, 0) as gram_balance
      FROM gram_deposits gd
      LEFT JOIN users u ON gd.telegram_id = u.telegram_id
      ORDER BY gd.created_at DESC
    `;
    const { rows: deposits } = await pool.query(depositsQuery);

    // Group deposits by telegram_id to build distinct depositors list
    const depositorMap = {};
    for (const d of deposits) {
      const tid = String(d.telegram_id);
      const amt = parseFloat(d.amount_gram || 0);

      if (!depositorMap[tid]) {
        depositorMap[tid] = {
          telegram_id: d.telegram_id,
          username: d.username,
          first_name: d.first_name,
          gram_balance: parseFloat(d.gram_balance || 0),
          total_deposited_gram: 0,
          deposit_count: 0,
          latest_deposit_at: d.created_at,
          latest_tx_hash: d.tx_hash,
          auto_verified: d.auto_verified,
          status: d.status,
          deposits: []
        };
      }

      depositorMap[tid].deposit_count += 1;
      if (d.status === 'approved') {
        depositorMap[tid].total_deposited_gram += amt;
      }

      depositorMap[tid].deposits.push({
        id: d.id,
        amount_gram: amt,
        tx_hash: d.tx_hash,
        auto_verified: d.auto_verified,
        status: d.status,
        created_at: d.created_at
      });
    }

    const depositors = Object.values(depositorMap);

    const statsQuery = `
      SELECT 
        COUNT(id) as total_deposits,
        COALESCE(SUM(amount_gram), 0) as total_gram_deposited,
        COUNT(DISTINCT telegram_id) as total_depositors
      FROM gram_deposits
      WHERE status = 'approved'
    `;
    const { rows: statsRows } = await pool.query(statsQuery);

    res.json({
      success: true,
      stats: {
        total_deposits: parseInt(statsRows[0].total_deposits, 10) || 0,
        total_gram_deposited: parseFloat(statsRows[0].total_gram_deposited) || 0,
        total_depositors: parseInt(statsRows[0].total_depositors, 10) || 0
      },
      depositors,
      deposits
    });
  } catch (err) {
    console.error('Error fetching gram deposits:', err);
    res.status(500).json({ error: err.message });
  }
});

// GET /api/admin/treasury-status - Wallet Balance, Previous Transactions, and System Health
router.get('/treasury-status', async (req, res) => {
  const startTime = Date.now();
  try {
    // 1. Server & System Info
    const uptimeSec = process.uptime();
    const days = Math.floor(uptimeSec / 86400);
    const hours = Math.floor((uptimeSec % 86400) / 3600);
    const minutes = Math.floor((uptimeSec % 3600) / 60);
    const seconds = Math.floor(uptimeSec % 60);
    const formattedUptime = `${days > 0 ? days + 'd ' : ''}${hours}h ${minutes}m ${seconds}s`;

    const mem = process.memoryUsage();
    const systemInfo = {
      uptimeSeconds: uptimeSec,
      uptimeFormatted: formattedUptime,
      memory: {
        rssMB: (mem.rss / 1024 / 1024).toFixed(1),
        heapTotalMB: (mem.heapTotal / 1024 / 1024).toFixed(1),
        heapUsedMB: (mem.heapUsed / 1024 / 1024).toFixed(1),
        externalMB: (mem.external / 1024 / 1024).toFixed(1)
      },
      nodeVersion: process.version,
      platform: process.platform,
      arch: process.arch,
      env: process.env.NODE_ENV || 'production',
      serverTime: new Date().toISOString()
    };

    // 2. Database Ping & Stats (retry once after 800ms for Render cold-start warmup)
    let dbPingMs = 0;
    const dbT0 = Date.now();
    const pingDB = async () => {
      await pool.query('SELECT 1');
      return Date.now() - dbT0;
    };
    try {
      dbPingMs = await pingDB();
    } catch (_firstErr) {
      try {
        await new Promise(r => setTimeout(r, 800));
        dbPingMs = await pingDB();
      } catch (dbErr) {
        dbPingMs = -1;
      }
    }

    // 3-5. Run all external TON/blockchain calls IN PARALLEL for speed (safe on Render free tier)
    const { TonClient, WalletContractV4, fromNano } = require('@ton/ton');
    const { mnemonicToWalletKey } = require('@ton/crypto');

    const TON_ENDPOINT = 'https://toncenter.com/api/v2/jsonRPC';
    const HARD_TIMEOUT_MS = 3000; // Global hard cap: all external calls finish within 3s

    // Derive wallet address first (CPU-only, fast)
    let treasuryWallet = {
      configured: false, addressFriendly: null, addressRaw: null,
      balanceTon: 0, balanceDogs: 0, balanceGram: 0, balanceNano: '0', jettons: [],
      explorerTonviewer: null, explorerTonscan: null, lowBalanceWarning: false
    };
    const mnemonicStr = process.env.TREASURY_MNEMONIC || '';
    if (mnemonicStr) {
      try {
        const words = mnemonicStr.trim().split(/\s+/);
        const key = await mnemonicToWalletKey(words);
        const wallet = WalletContractV4.create({ publicKey: key.publicKey, workchain: 0 });
        const friendly = wallet.address.toString({ bounceable: false });
        treasuryWallet.configured = true;
        treasuryWallet.addressFriendly = friendly;
        treasuryWallet.addressRaw = wallet.address.toRawString();
        treasuryWallet.explorerTonviewer = `https://tonviewer.com/${friendly}`;
        treasuryWallet.explorerTonscan = `https://tonscan.org/address/${friendly}`;

        // Fire all network calls in parallel — total wait = max(any single call) ≤ HARD_TIMEOUT_MS
        const hardDeadline = new Promise(r => setTimeout(r, HARD_TIMEOUT_MS));

        const [rpcResult, balResult, jettonResult, eventsResult] = await Promise.all([
          // TON RPC ping
          Promise.race([
            (async () => {
              const t0 = Date.now();
              const c = new TonClient({ endpoint: TON_ENDPOINT, apiKey: process.env.TONCENTER_API_KEY || undefined });
              const mc = await c.getMasterchainInfo();
              return { ok: true, latencyMs: Date.now() - t0, seqno: mc.latestSeqno || mc.last?.seqno };
            })(),
            hardDeadline.then(() => ({ ok: false, error: 'timeout' }))
          ]).catch(() => ({ ok: false, error: 'failed' })),

          // Wallet TON balance with TonAPI fallback
          Promise.race([
            (async () => {
              try {
                const c = new TonClient({ endpoint: TON_ENDPOINT, apiKey: process.env.TONCENTER_API_KEY || undefined });
                const nano = await c.getBalance(wallet.address);
                return { ok: true, nano };
              } catch (e) {
                const r = await fetch(`https://tonapi.io/v2/accounts/${encodeURIComponent(friendly)}`);
                if (r.ok) {
                  const d = await r.json();
                  return { ok: true, nano: BigInt(d.balance || 0) };
                }
                return { ok: false };
              }
            })(),
            hardDeadline.then(() => ({ ok: false }))
          ]).catch(() => ({ ok: false })),

          // Jetton balances
          Promise.race([
            fetch(`https://tonapi.io/v2/accounts/${encodeURIComponent(friendly)}/jettons`).then(r => r.ok ? r.json() : null),
            hardDeadline.then(() => null)
          ]).catch(() => null),

          // Live blockchain events
          Promise.race([
            fetch(`https://tonapi.io/v2/accounts/${encodeURIComponent(friendly)}/events?limit=30&subject_only=false`).then(r => r.ok ? r.json() : null),
            hardDeadline.then(() => null)
          ]).catch(() => null)
        ]);

        // Apply RPC result
        let tonRpcStatus = { endpoint: TON_ENDPOINT, network: process.env.TON_NETWORK || 'mainnet', connected: false, latencyMs: 0, latestSeqno: null };
        if (rpcResult?.ok) {
          tonRpcStatus.connected = true;
          tonRpcStatus.latencyMs = rpcResult.latencyMs;
          tonRpcStatus.latestSeqno = rpcResult.seqno;
        } else {
          tonRpcStatus.error = rpcResult?.error || 'timeout';
        }

        // Apply balance result
        if (balResult?.ok && balResult.nano != null) {
          const tonBal = parseFloat(fromNano(balResult.nano));
          treasuryWallet.balanceTon = tonBal;
          treasuryWallet.balanceNano = balResult.nano.toString();
          treasuryWallet.lowBalanceWarning = tonBal < 0.05;
        }

        // Apply jettons
        if (jettonResult?.balances && Array.isArray(jettonResult.balances)) {
          treasuryWallet.jettons = jettonResult.balances.map(j => {
            const dec = Number(j.jetton?.decimals ?? 9);
            const numericBal = parseFloat(j.balance || '0') / Math.pow(10, dec);
            const sym = String(j.jetton?.symbol || 'Jetton').toUpperCase();
            if (sym === 'DOGS') treasuryWallet.balanceDogs = numericBal;
            if (sym === 'GRAM') treasuryWallet.balanceGram = numericBal;
            return {
              symbol: j.jetton?.symbol || 'Jetton',
              name: j.jetton?.name || '',
              balance: numericBal.toFixed(4),
              numericBalance: numericBal,
              address: j.jetton?.address
            };
          });
        }

        // Apply blockchain events
        let blockchainTx = [];
        if (eventsResult?.events && Array.isArray(eventsResult.events)) {
          const myRaw = treasuryWallet.addressRaw?.toLowerCase();
          blockchainTx = eventsResult.events.map(ev => {
            const ts = ev.timestamp ? new Date(ev.timestamp * 1000).toISOString() : null;
            let direction = 'unknown', amountTon = 0, counterparty = null;
            const txHash = ev.event_id || null;
            if (ev.actions?.length > 0) {
              const act = ev.actions[0];
              if (act.TonTransfer) {
                const tr = act.TonTransfer;
                amountTon = (parseFloat(tr.amount || 0) / 1e9).toFixed(4);
                const senderAddr = tr.sender?.address || tr.sender?.account?.address;
                const recipAddr = tr.recipient?.address || tr.recipient?.account?.address;
                if (senderAddr && myRaw && senderAddr.toLowerCase() === myRaw) {
                  direction = 'outgoing'; counterparty = tr.recipient?.name || recipAddr || 'Unknown';
                } else {
                  direction = 'incoming'; counterparty = tr.sender?.name || senderAddr || 'Unknown';
                }
              } else if (act.JettonTransfer) {
                const jt = act.JettonTransfer;
                const dec = jt.jetton?.decimals || 9;
                amountTon = `${(parseFloat(jt.amount || 0) / Math.pow(10, dec)).toFixed(4)} ${jt.jetton?.symbol || 'JETTON'}`;
                direction = 'jetton'; counterparty = jt.recipient?.name || jt.recipient?.address || 'Unknown';
              }
            }
            return { category: direction === 'outgoing' ? 'ton_payout' : 'ton_topup', blockchain: true, direction, amount: amountTon, currency: 'TON', tx_hash: txHash, wallet_address: counterparty, status: ev.in_progress ? 'pending' : 'confirmed', created_at: ts, processed_at: ts, is_auto_payout: false, username: null, first_name: direction === 'outgoing' ? '🔴 TON Out (Payout)' : '🟢 TON In (Top-Up)', telegram_id: null };
          }).filter(t => t.direction !== 'unknown' && t.direction !== 'jetton');
        }

        // 5. Bot & Ad Status
        const botStatus = { active: true, handle: '@TaskyAppbot', payoutChannel: process.env.PAYOUT_PROOF_CHANNEL_ID || '-1003189912176' };
        const adNetworks = [
          { name: 'GigaPub', status: 'Active', unitId: '8093', type: 'Rewarded Video & Offerwall' },
          { name: 'Adexium', status: 'Active', placementId: '#13844 (WID: e93d690f...)', type: 'TMA Interstitial' },
          { name: 'Monetag', status: 'Active (Legacy/Fallback)', type: 'In-App Interstitial' }
        ];

        // Attach to outer scope for response use below
        Object.assign(treasuryWallet, {}); // already mutated above
        global._lastTreasuryFetch = { tonRpcStatus, blockchainTx, botStatus, adNetworks };
      } catch (walletErr) {
        treasuryWallet.error = walletErr.message;
      }
    }

    // Defaults when wallet not configured
    const _f = global._lastTreasuryFetch || {};
    const tonRpcStatus = _f.tonRpcStatus || { endpoint: 'https://toncenter.com/api/v2/jsonRPC', network: 'mainnet', connected: false, latencyMs: 0, latestSeqno: null };
    const blockchainTx = _f.blockchainTx || [];
    const botStatus = _f.botStatus || { active: true, handle: '@TaskyAppbot', payoutChannel: process.env.PAYOUT_PROOF_CHANNEL_ID || '-1003189912176' };
    const adNetworks = _f.adNetworks || [
      { name: 'GigaPub', status: 'Active', unitId: '8093', type: 'Rewarded Video & Offerwall' },
      { name: 'Adexium', status: 'Active', placementId: '#13844 (WID: e93d690f...)', type: 'TMA Interstitial' },
      { name: 'Monetag', status: 'Active (Legacy/Fallback)', type: 'In-App Interstitial' }
    ];



    // 6. Aggregate Transactions (Payouts & Deposits) - use allSettled so DB failure still returns system info
    const [payoutsResult, dogsPayoutsResult, depositsResult, taskyWithdrawalsResult, totalsResult, spendResult] = await Promise.allSettled([
      pool.query(`
        SELECT 
          'gram_payout' as category,
          gw.id,
          gw.telegram_id,
          gw.amount as amount,
          'GRAM' as currency,
          gw.wallet_address,
          gw.tx_hash,
          gw.status,
          gw.requested_at as created_at,
          gw.processed_at,
          gw.is_auto_payout,
          u.username,
          u.first_name
        FROM gram_withdrawals gw
        LEFT JOIN users u ON gw.telegram_id = u.telegram_id
        ORDER BY gw.requested_at DESC
        LIMIT 35
      `),
      pool.query(`
        SELECT
          'dogs_payout' as category,
          dw.id,
          dw.telegram_id,
          dw.dogs_amount as amount,
          'DOGS' as currency,
          dw.wallet_address,
          dw.tx_hash,
          dw.status,
          dw.requested_at as created_at,
          dw.processed_at,
          true as is_auto_payout,
          u.username,
          u.first_name
        FROM dogs_withdrawals dw
        LEFT JOIN users u ON dw.telegram_id = u.telegram_id
        ORDER BY dw.requested_at DESC
        LIMIT 35
      `),
      pool.query(`
        SELECT 
          'deposit' as category,
          gd.id,
          gd.telegram_id,
          gd.amount_gram as amount,
          'GRAM/TON' as currency,
          NULL as wallet_address,
          gd.tx_hash,
          gd.status,
          gd.created_at,
          gd.created_at as processed_at,
          gd.auto_verified as is_auto_payout,
          u.username,
          u.first_name
        FROM gram_deposits gd
        LEFT JOIN users u ON gd.telegram_id = u.telegram_id
        ORDER BY gd.created_at DESC
        LIMIT 35
      `),
      pool.query(`
        SELECT 
          'tasky_withdrawal' as category,
          w.id,
          w.telegram_id,
          w.amount as amount,
          'TASKY' as currency,
          w.wallet_address,
          w.tx_hash,
          w.status,
          w.created_at,
          w.created_at as processed_at,
          false as is_auto_payout,
          u.username,
          u.first_name
        FROM withdrawals w
        LEFT JOIN users u ON w.telegram_id = u.telegram_id
        ORDER BY w.created_at DESC
        LIMIT 20
      `),
      pool.query(`
        SELECT 
          (SELECT COALESCE(SUM(amount), 0) FROM gram_withdrawals WHERE status IN ('done', 'approved')) as total_gram_paid,
          (SELECT COUNT(*) FROM gram_withdrawals WHERE status IN ('done', 'approved')) as count_gram_paid,
          (SELECT COUNT(*) FROM gram_withdrawals WHERE status = 'pending') as pending_gram_payouts,
          (SELECT COALESCE(SUM(amount), 0) FROM gram_withdrawals WHERE status = 'pending') as pending_gram_amount,
          (SELECT COALESCE(SUM(dogs_amount), 0) FROM dogs_withdrawals WHERE status = 'approved') as total_dogs_paid,
          (SELECT COUNT(*) FROM dogs_withdrawals WHERE status = 'approved') as count_dogs_paid,
          (SELECT COUNT(*) FROM dogs_withdrawals WHERE status IN ('pending', 'processing')) as pending_dogs_payouts,
          (SELECT COALESCE(SUM(dogs_amount), 0) FROM dogs_withdrawals WHERE status IN ('pending', 'processing')) as pending_dogs_amount,
          (SELECT COALESCE(SUM(amount_gram), 0) FROM gram_deposits WHERE status = 'approved') as total_gram_deposited,
          (SELECT COUNT(*) FROM gram_deposits WHERE status = 'approved') as count_deposits,
          (SELECT COALESCE(SUM(amount), 0) FROM withdrawals WHERE status = 'completed') as total_tasky_paid
      `),
      pool.query(`
        SELECT
          -- DOGS spent today / yesterday (UTC)
          (SELECT COALESCE(SUM(dogs_amount), 0) FROM dogs_withdrawals WHERE status = 'approved' AND COALESCE(processed_at, requested_at) >= DATE_TRUNC('day', NOW())) AS dogs_today,
          (SELECT COUNT(*) FROM dogs_withdrawals WHERE status = 'approved' AND COALESCE(processed_at, requested_at) >= DATE_TRUNC('day', NOW())) AS dogs_today_count,
          (SELECT COALESCE(SUM(dogs_amount), 0) FROM dogs_withdrawals WHERE status = 'approved' AND COALESCE(processed_at, requested_at) >= DATE_TRUNC('day', NOW()) - INTERVAL '1 day' AND COALESCE(processed_at, requested_at) < DATE_TRUNC('day', NOW())) AS dogs_yesterday,
          (SELECT COUNT(*) FROM dogs_withdrawals WHERE status = 'approved' AND COALESCE(processed_at, requested_at) >= DATE_TRUNC('day', NOW()) - INTERVAL '1 day' AND COALESCE(processed_at, requested_at) < DATE_TRUNC('day', NOW())) AS dogs_yesterday_count,
          -- GRAM spent today / yesterday (gram_withdrawals + gram_claims)
          (
            (SELECT COALESCE(SUM(amount), 0) FROM gram_withdrawals WHERE status IN ('done', 'approved') AND COALESCE(processed_at, requested_at) >= DATE_TRUNC('day', NOW())) +
            (SELECT COALESCE(SUM(amount), 0) FROM gram_claims WHERE status = 'approved' AND COALESCE(processed_at, requested_at) >= DATE_TRUNC('day', NOW()))
          ) AS gram_today,
          (
            (SELECT COUNT(*) FROM gram_withdrawals WHERE status IN ('done', 'approved') AND COALESCE(processed_at, requested_at) >= DATE_TRUNC('day', NOW())) +
            (SELECT COUNT(*) FROM gram_claims WHERE status = 'approved' AND COALESCE(processed_at, requested_at) >= DATE_TRUNC('day', NOW()))
          ) AS gram_today_count,
          (
            (SELECT COALESCE(SUM(amount), 0) FROM gram_withdrawals WHERE status IN ('done', 'approved') AND COALESCE(processed_at, requested_at) >= DATE_TRUNC('day', NOW()) - INTERVAL '1 day' AND COALESCE(processed_at, requested_at) < DATE_TRUNC('day', NOW())) +
            (SELECT COALESCE(SUM(amount), 0) FROM gram_claims WHERE status = 'approved' AND COALESCE(processed_at, requested_at) >= DATE_TRUNC('day', NOW()) - INTERVAL '1 day' AND COALESCE(processed_at, requested_at) < DATE_TRUNC('day', NOW()))
          ) AS gram_yesterday,
          (
            (SELECT COUNT(*) FROM gram_withdrawals WHERE status IN ('done', 'approved') AND COALESCE(processed_at, requested_at) >= DATE_TRUNC('day', NOW()) - INTERVAL '1 day' AND COALESCE(processed_at, requested_at) < DATE_TRUNC('day', NOW())) +
            (SELECT COUNT(*) FROM gram_claims WHERE status = 'approved' AND COALESCE(processed_at, requested_at) >= DATE_TRUNC('day', NOW()) - INTERVAL '1 day' AND COALESCE(processed_at, requested_at) < DATE_TRUNC('day', NOW()))
          ) AS gram_yesterday_count,
          -- DOGS unique on-chain TX count today / yesterday (for gas tracking)
          (SELECT COUNT(DISTINCT tx_hash) FROM dogs_withdrawals WHERE status = 'approved' AND tx_hash IS NOT NULL AND COALESCE(processed_at, requested_at) >= DATE_TRUNC('day', NOW())) AS dogs_tx_today,
          (SELECT COUNT(DISTINCT tx_hash) FROM dogs_withdrawals WHERE status = 'approved' AND tx_hash IS NOT NULL AND COALESCE(processed_at, requested_at) >= DATE_TRUNC('day', NOW()) - INTERVAL '1 day' AND COALESCE(processed_at, requested_at) < DATE_TRUNC('day', NOW())) AS dogs_tx_yesterday
      `)
    ]);

    const payoutsRows = payoutsResult.status === 'fulfilled' ? payoutsResult.value.rows : [];
    const dogsPayoutsRows = dogsPayoutsResult.status === 'fulfilled' ? dogsPayoutsResult.value.rows : [];
    const depositsRows = depositsResult.status === 'fulfilled' ? depositsResult.value.rows : [];
    const taskyWithdrawalsRows = taskyWithdrawalsResult.status === 'fulfilled' ? taskyWithdrawalsResult.value.rows : [];
    const totalsRow = totalsResult.status === 'fulfilled' ? (totalsResult.value.rows[0] || {}) : {};
    const spendRow = spendResult.status === 'fulfilled' ? (spendResult.value.rows[0] || {}) : {};

    const combinedTx = [
      ...dogsPayoutsRows,
      ...payoutsRows,
      ...depositsRows,
      ...taskyWithdrawalsRows,
      ...blockchainTx
    ].sort((a, b) => new Date(b.created_at) - new Date(a.created_at));

    const totals = totalsRow;

    res.json({
      success: true,
      executionMs: Date.now() - startTime,
      treasuryWallet,
      systemInfo,
      databaseStatus: {
        connected: dbPingMs >= 0,
        pingMs: dbPingMs
      },
      tonRpcStatus,
      botStatus,
      adNetworks,
      spend: {
        dogs: {
          today: parseFloat(spendRow.dogs_today || 0),
          today_count: parseInt(spendRow.dogs_today_count || 0, 10),
          yesterday: parseFloat(spendRow.dogs_yesterday || 0),
          yesterday_count: parseInt(spendRow.dogs_yesterday_count || 0, 10),
          tx_today: parseInt(spendRow.dogs_tx_today || 0, 10),
          tx_yesterday: parseInt(spendRow.dogs_tx_yesterday || 0, 10),
        },
        gram: {
          today: parseFloat(spendRow.gram_today || 0),
          today_count: parseInt(spendRow.gram_today_count || 0, 10),
          yesterday: parseFloat(spendRow.gram_yesterday || 0),
          yesterday_count: parseInt(spendRow.gram_yesterday_count || 0, 10),
        },
      },
      totals: {
        total_gram_paid: parseFloat(totals.total_gram_paid || 0),
        count_gram_paid: parseInt(totals.count_gram_paid || 0, 10),
        pending_gram_payouts: parseInt(totals.pending_gram_payouts || 0, 10),
        pending_gram_amount: parseFloat(totals.pending_gram_amount || 0),
        total_dogs_paid: parseFloat(totals.total_dogs_paid || 0),
        count_dogs_paid: parseInt(totals.count_dogs_paid || 0, 10),
        pending_dogs_payouts: parseInt(totals.pending_dogs_payouts || 0, 10),
        pending_dogs_amount: parseFloat(totals.pending_dogs_amount || 0),
        total_gram_deposited: parseFloat(totals.total_gram_deposited || 0),
        count_deposits: parseInt(totals.count_deposits || 0, 10),
        total_tasky_paid: parseFloat(totals.total_tasky_paid || 0)
      },
      transactions: combinedTx
    });
  } catch (err) {
    console.error('Error fetching admin treasury status:', err);
    res.status(500).json({ error: err.message });
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// CAMPAIGN OVERVIEW & PAYOUT ALIASES FOR ADMIN PANEL
// ─────────────────────────────────────────────────────────────────────────────
function getPrizeForRankAdmin(rank) {
  if (rank === 1) return { gram: 1.00, tasky: 20000 };
  if (rank === 2) return { gram: 0.50, tasky: 10000 };
  if (rank === 3) return { gram: 0.30, tasky: 5000 };
  if (rank <= 10) return { gram: 0.10, tasky: 2000 };
  if (rank <= 30) return { gram: 0.05, tasky: 1000 };
  return { gram: 0, tasky: 0 };
}

const getCampaignAdminOverviewHandler = async (req, res) => {
  try {
    const tournamentsRes = await pool.query(
      "SELECT * FROM campaign_tournaments ORDER BY id DESC LIMIT 20"
    );

    const tournaments = [];
    for (const t of tournamentsRes.rows) {
      const statsRes = await pool.query(`
        SELECT 
          COUNT(*) as total_ads_watched,
          COUNT(DISTINCT telegram_id) as total_participants
        FROM ad_views
        WHERE created_at >= $1 AND created_at <= $2
      `, [t.start_at, t.end_at]);

      const total_ads_watched = parseInt(statsRes.rows[0]?.total_ads_watched || 0, 10);
      const total_participants = parseInt(statsRes.rows[0]?.total_participants || 0, 10);

      const top30Res = await pool.query(`
        SELECT 
          u.telegram_id,
          u.username,
          u.first_name,
          u.wallet_address,
          u.is_banned,
          COUNT(a.id) as ads_watched
        FROM ad_views a
        JOIN users u ON u.telegram_id::text = a.telegram_id::text
        WHERE a.created_at >= $1 AND a.created_at <= $2
        GROUP BY u.telegram_id, u.username, u.first_name, u.wallet_address, u.is_banned
        ORDER BY ads_watched DESC, u.telegram_id ASC
        LIMIT 30
      `, [t.start_at, t.end_at]);

      const payoutsRes = await pool.query(
        "SELECT * FROM campaign_payouts WHERE tournament_id = $1",
        [t.id]
      );
      const paidMap = {};
      payoutsRes.rows.forEach(p => {
        paidMap[p.telegram_id] = p;
      });

      const winners = top30Res.rows.map((row, idx) => {
        const rank = idx + 1;
        const prize = getPrizeForRankAdmin(rank);
        const payout = paidMap[row.telegram_id];
        return {
          rank,
          telegram_id: row.telegram_id,
          username: row.username,
          first_name: row.first_name,
          wallet_address: row.wallet_address,
          is_banned: row.is_banned,
          ads_watched: parseInt(row.ads_watched || 0, 10),
          prize_gram: prize.gram,
          prize_tasky: prize.tasky,
          payout_status: payout ? payout.status : 'unpaid',
          approved_by: payout?.approved_by || null,
          approved_at: payout?.approved_at || null
        };
      });

      tournaments.push({
        ...t,
        total_ads_watched,
        total_participants,
        winners
      });
    }

    res.json({ success: true, tournaments });
  } catch (err) {
    console.error('[Campaign Admin Overview] Error:', err.message);
    res.status(500).json({ error: 'Failed to fetch campaign admin overview' });
  }
};

router.get('/campaign/admin/overview', getCampaignAdminOverviewHandler);
router.get('/campaign/overview', getCampaignAdminOverviewHandler);

router.post('/campaign/admin/approve-payout', async (req, res) => {
  const { tournament_id, telegram_id, rank, admin_username = 'Admin' } = req.body;
  if (!tournament_id || !telegram_id || !rank) {
    return res.status(400).json({ error: 'Missing required parameters' });
  }

  try {
    const prize = getPrizeForRankAdmin(parseInt(rank, 10));
    if (prize.gram === 0 && prize.tasky === 0) {
      return res.status(400).json({ error: 'Invalid rank prize' });
    }

    const existing = await pool.query(
      "SELECT * FROM campaign_payouts WHERE tournament_id = $1 AND telegram_id = $2",
      [tournament_id, String(telegram_id)]
    );
    if (existing.rows.length > 0) {
      return res.status(400).json({ error: 'Winner payout already processed for this tournament' });
    }

    await pool.query(`
      UPDATE users 
      SET gram_balance = COALESCE(gram_balance, 0) + $1,
          balance = COALESCE(balance, 0) + $2
      WHERE telegram_id::text = $3
    `, [prize.gram, prize.tasky, String(telegram_id)]);

    await pool.query(`
      INSERT INTO campaign_payouts (tournament_id, telegram_id, rank, gram_amount, tasky_amount, status, approved_by, approved_at)
      VALUES ($1, $2, $3, $4, $5, 'approved_and_paid', $6, NOW())
    `, [tournament_id, String(telegram_id), rank, prize.gram, prize.tasky, admin_username]);

    res.json({ success: true, message: `Payout of ${prize.gram} GRAM + ${prize.tasky} TASKY approved and credited to user ${telegram_id}!` });
  } catch (err) {
    console.error('[Campaign Admin Payout] Error:', err.message);
    res.status(500).json({ error: 'Failed to process winner payout' });
  }
});

module.exports = router;
