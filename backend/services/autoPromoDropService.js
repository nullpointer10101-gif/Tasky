/**
 * Daily Auto Promo / Redeem Code Generator & Channel Drop Service
 * - Permanently generates daily 50 DOGS redeem codes (0 TASKY, 0 GRAM)
 * - Drops once per day automatically to @Tasky_Official and @TaskyOfficialCommunity
 * - Short emoji template with today's date, tap-to-copy <code>CODE</code>, and 1-click Copy button
 */
const TelegramBot = require('node-telegram-bot-api');
const { pool } = require('../db');
const bot = require('../bot');

const CHANNEL_TARGETS = [
  { name: 'Main Channel', handle: '@Tasky_Official', chatId: '-1004403506848' },
  { name: 'Tasky Community', handle: '@TaskyOfficialCommunity', chatId: '-1003892981144' }
];

const DEFAULT_AUTO_PROMO_SETTINGS = {
  enabled: true,
  dogsAmount: 50,
  minTasky: 0,
  maxTasky: 0,
  maxUses: 500,
  lastRunDate: null,
  lastRunAt: null,
  nextRunAt: null,
  lastCode: null,
  lastRewardDogs: null,
  lastRewardTasky: null,
  runCount: 0
};

function getActiveTelegramBot() {
  if (bot && !bot.isDummy && typeof bot.sendMessage === 'function') {
    return bot;
  }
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

function getTodayDateIst() {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }); // YYYY-MM-DD
}

function getTodayDisplayDateIst() {
  return new Date().toLocaleDateString('en-US', {
    timeZone: 'Asia/Kolkata',
    month: 'short',
    day: 'numeric',
    year: 'numeric'
  });
}

async function getAutoPromoSettings(dbClient = pool) {
  try {
    const res = await dbClient.query("SELECT value FROM system_settings WHERE key = 'auto_promo_drop'");
    if (res.rows.length > 0 && res.rows[0].value) {
      const v = res.rows[0].value;
      const dogsAmt = v.dogsAmount != null ? Math.max(1, Number(v.dogsAmount) || 50) : 50;
      return {
        ...DEFAULT_AUTO_PROMO_SETTINGS,
        ...v,
        enabled: v.enabled !== false,
        dogsAmount: dogsAmt,
        minTasky: 0,
        maxTasky: 0,
        maxUses: Math.max(1, parseInt(v.maxUses || 500, 10))
      };
    }
  } catch (err) {
    console.warn('[AutoPromoDrop] Load settings warning:', err.message);
  }
  return { ...DEFAULT_AUTO_PROMO_SETTINGS };
}

async function saveAutoPromoSettings(settings, dbClient = pool) {
  await dbClient.query(
    `INSERT INTO system_settings (key, value)
     VALUES ('auto_promo_drop', $1::jsonb)
     ON CONFLICT (key) DO UPDATE SET value = $1::jsonb`,
    [JSON.stringify(settings)]
  );
}

function generateRandomCodeString() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let suffix = '';
  for (let i = 0; i < 5; i++) {
    suffix += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return `TASKY${suffix}`;
}

/**
 * Generates & stores a permanent daily 50 DOGS promo code (0 TASKY, 0 GRAM).
 */
async function createDailyRandomPromo({ dogsAmount = 50, maxUses = 500 } = {}) {
  const rewardDogs = Math.max(1, Number(dogsAmount) || 50);
  const uses = Math.max(1, parseInt(maxUses || 500, 10));
  const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);

  for (let attempt = 0; attempt < 5; attempt++) {
    const code = generateRandomCodeString();
    try {
      const res = await pool.query(
        `INSERT INTO promo_codes (code, reward_amount, reward_dogs, reward_gram, max_uses, expires_at, require_ref, is_active)
         VALUES ($1, 0, $2, 0, $3, $4, FALSE, TRUE)
         RETURNING *`,
        [code, rewardDogs, uses, expiresAt]
      );
      return res.rows[0];
    } catch (err) {
      if (err.code === '23505') continue; // retry unique collision
      throw err;
    }
  }
  throw new Error('Failed to generate unique promo code after retries');
}

function buildDailyPromoMessage(promo) {
  const todayLabel = getTodayDisplayDateIst();
  const dogsVal = parseFloat(promo.reward_dogs || 0);
  const rewardLine = dogsVal > 0
    ? `🦴 <b>Reward:</b> <b>${dogsVal} DOGS</b>`
    : `💰 <b>Reward:</b> <b>${Number(promo.reward_amount).toLocaleString()} TASKY</b>`;

  const text =
    `🎁 <b>DAILY REDEEM CODE • ${todayLabel}</b>\n\n` +
    `${rewardLine}\n` +
    `👥 <b>Limit:</b> First ${promo.max_uses} Claims (24h)\n\n` +
    `📋 <b>Tap Code to Copy:</b>\n` +
    `<code>${promo.code}</code>\n\n` +
    `👇 Redeem inside @TaskyAppbot now:`;

  const primaryMarkup = {
    inline_keyboard: [
      [
        { text: `📋 Copy ${promo.code}`, copy_text: { text: promo.code } },
        { text: dogsVal > 0 ? '🦴 Redeem 50 DOGS' : '🚀 Redeem in Tasky', url: 'https://t.me/TaskyAppbot?start=redeem' }
      ]
    ]
  };

  const fallbackMarkup = {
    inline_keyboard: [
      [{ text: '🦴 Open @TaskyAppbot & Redeem', url: 'https://t.me/TaskyAppbot?start=redeem' }]
    ]
  };

  return { text, primaryMarkup, fallbackMarkup };
}

async function sendToTargetChannel(activeBot, target, text, primaryMarkup, fallbackMarkup) {
  const candidates = [target.handle, target.chatId].filter(Boolean);
  let lastError = null;

  for (const chat of candidates) {
    try {
      await activeBot.sendMessage(chat, text, {
        parse_mode: 'HTML',
        disable_web_page_preview: true,
        reply_markup: primaryMarkup
      });
      return { ok: true, chat };
    } catch (err) {
      const msg = String(err?.message || '');
      if (/BUTTON_TYPE_INVALID|copy_text|reply_markup/i.test(msg)) {
        try {
          await activeBot.sendMessage(chat, text, {
            parse_mode: 'HTML',
            disable_web_page_preview: true,
            reply_markup: fallbackMarkup
          });
          return { ok: true, chat, fallbackButton: true };
        } catch (fallbackErr) {
          lastError = fallbackErr.message;
        }
      } else {
        lastError = msg;
      }
    }
  }
  return { ok: false, error: lastError || 'Unknown send error' };
}

function getNextDailyIstRunTimestamp(targetHourIst = 17) {
  // Compute next occurrence of targetHourIst:00 IST (UTC+05:30)
  const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
  const nowIstMs = Date.now() + IST_OFFSET_MS;
  const istDate = new Date(nowIstMs);
  istDate.setUTCHours(targetHourIst, 0, 0, 0);
  // Schedule for tomorrow at targetHourIst:00 IST
  istDate.setUTCDate(istDate.getUTCDate() + 1);
  return istDate.getTime() - IST_OFFSET_MS;
}

/**
 * Generates or reuses a permanent daily 50 DOGS promo code and posts it to Main Channel & Tasky Community.
 */
async function executeDailyPromoDrop({ isAutomated = true, customSettings = null, existingPromo = null } = {}) {
  const settings = customSettings || await getAutoPromoSettings();
  const activeBot = getActiveTelegramBot();
  if (!activeBot) {
    return { success: false, error: 'Telegram bot is not initialized' };
  }

  const promo = existingPromo || await createDailyRandomPromo({
    dogsAmount: settings.dogsAmount ?? 50,
    maxUses: settings.maxUses
  });

  const { text, primaryMarkup, fallbackMarkup } = buildDailyPromoMessage(promo);

  const channelRes = await sendToTargetChannel(activeBot, CHANNEL_TARGETS[0], text, primaryMarkup, fallbackMarkup);
  const communityRes = await sendToTargetChannel(activeBot, CHANNEL_TARGETS[1], text, primaryMarkup, fallbackMarkup);

  const dogsReward = parseFloat(promo.reward_dogs || 0);
  const rewardLog = dogsReward > 0 ? `${dogsReward} DOGS` : `${promo.reward_amount} TASKY`;
  const rewardHtml = dogsReward > 0
    ? `<b>${dogsReward} DOGS</b> 🦴`
    : `<b>${Number(promo.reward_amount).toLocaleString()} TASKY</b>`;

  console.log(
    `[AutoPromoDrop] ${isAutomated ? 'Daily Auto' : 'Manual'} code ${promo.code} (${rewardLog}) -> ` +
    `Main=${channelRes.ok ? 'OK' : channelRes.error}, Community=${communityRes.ok ? 'OK' : communityRes.error}`
  );

  const adminId = process.env.ADMIN_TELEGRAM_ID || '8823265955';
  if (adminId) {
    activeBot.sendMessage(
      adminId,
      `🎁 <b>Daily Auto Redeem Code Dropped!</b>\n\n` +
      `🔑 <b>Code:</b> <code>${promo.code}</code>\n` +
      `🦴 <b>Reward:</b> ${rewardHtml}\n` +
      `📢 <b>Main Channel:</b> ${channelRes.ok ? '✅ Sent' : '❌ ' + channelRes.error}\n` +
      `💬 <b>Community:</b> ${communityRes.ok ? '✅ Sent' : '❌ ' + communityRes.error}`,
      { parse_mode: 'HTML' }
    ).catch(() => {});
  }

  return {
    success: Boolean(channelRes.ok || communityRes.ok),
    promo,
    delivery: {
      mainChannel: channelRes,
      community: communityRes
    }
  };
}

let _promoTimer = null;
let _isDispatchingPromo = false;

async function checkAndRunDailyPromoDrop() {
  if (_isDispatchingPromo) return;
  _isDispatchingPromo = true;

  try {
    const settings = await getAutoPromoSettings();
    if (!settings.enabled) return;

    const now = Date.now();
    const todayIst = getTodayDateIst();

    // Prevent double-drop on same IST day even across restarts
    if (settings.lastRunDate === todayIst) {
      return;
    }

    if (settings.nextRunAt && now < settings.nextRunAt) {
      return;
    }

    // Reserve schedule lock BEFORE dispatching (next run anchored to 17:00 IST tomorrow)
    const nextRun = getNextDailyIstRunTimestamp(17);
    const updatedPre = {
      ...settings,
      lastRunDate: todayIst,
      lastRunAt: now,
      nextRunAt: nextRun,
      runCount: (settings.runCount || 0) + 1
    };
    await saveAutoPromoSettings(updatedPre);

    const dropRes = await executeDailyPromoDrop({ isAutomated: true, customSettings: updatedPre });
    if (dropRes.promo) {
      updatedPre.lastCode = dropRes.promo.code;
      updatedPre.lastRewardDogs = Number(dropRes.promo.reward_dogs || 50);
      updatedPre.lastRewardTasky = Number(dropRes.promo.reward_amount || 0);
      await saveAutoPromoSettings(updatedPre);
    }
  } catch (err) {
    console.error('[AutoPromoDrop] Scheduled check error:', err.message);
  } finally {
    _isDispatchingPromo = false;
  }
}

function startAutoPromoDropService() {
  if (_promoTimer) clearInterval(_promoTimer);
  _promoTimer = setInterval(() => {
    checkAndRunDailyPromoDrop().catch(err => console.error('[AutoPromoDrop] Interval error:', err.message));
  }, 5 * 60 * 1000); // Check every 5 minutes

  setTimeout(() => {
    checkAndRunDailyPromoDrop().catch(err => console.error('[AutoPromoDrop] Startup check error:', err.message));
  }, 20000);

  console.log('✅ Daily Auto Promo Drop Service started (permanent 50 DOGS daily codes -> Main Channel & Community)');
}

module.exports = {
  CHANNEL_TARGETS,
  getAutoPromoSettings,
  saveAutoPromoSettings,
  getNextDailyIstRunTimestamp,
  executeDailyPromoDrop,
  buildDailyPromoMessage,
  startAutoPromoDropService
};
