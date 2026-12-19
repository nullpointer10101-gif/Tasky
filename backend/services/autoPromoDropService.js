/**
 * Daily Auto Promo / Redeem Code Generator & Channel Drop Service
 * - Generates random TASKY-only redeem codes (1,000 to 10,000 TASKY, 0 GRAM)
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
  minTasky: 1000,
  maxTasky: 10000,
  maxUses: 500,
  lastRunDate: null,
  lastRunAt: null,
  nextRunAt: null,
  lastCode: null,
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
      const minT = Math.max(1000, Math.min(10000, parseInt(v.minTasky || 1000, 10)));
      const maxT = Math.max(minT, Math.min(10000, parseInt(v.maxTasky || 10000, 10)));
      return {
        ...DEFAULT_AUTO_PROMO_SETTINGS,
        ...v,
        enabled: v.enabled !== false,
        minTasky: minT,
        maxTasky: maxT,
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

function pickRandomTaskyAmount(minTasky = 1000, maxTasky = 10000) {
  const clampedMin = Math.max(1000, Math.min(10000, Number(minTasky) || 1000));
  const clampedMax = Math.max(clampedMin, Math.min(10000, Number(maxTasky) || 10000));
  const minStep = Math.ceil(clampedMin / 100);
  const maxStep = Math.floor(clampedMax / 100);
  if (maxStep <= minStep) return minStep * 100;
  return (Math.floor(Math.random() * (maxStep - minStep + 1)) + minStep) * 100;
}

/**
 * Generates & stores a random TASKY-only promo code (1,000 - 10,000 TASKY, 0 GRAM).
 */
async function createDailyRandomPromo({ minTasky = 1000, maxTasky = 10000, maxUses = 500 } = {}) {
  const rewardAmount = pickRandomTaskyAmount(minTasky, maxTasky);
  const uses = Math.max(1, parseInt(maxUses || 500, 10));
  const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);

  for (let attempt = 0; attempt < 5; attempt++) {
    const code = generateRandomCodeString();
    try {
      const res = await pool.query(
        `INSERT INTO promo_codes (code, reward_amount, reward_gram, max_uses, expires_at, require_ref, is_active)
         VALUES ($1, $2, 0, $3, $4, FALSE, TRUE)
         RETURNING *`,
        [code, rewardAmount, uses, expiresAt]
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
  const taskyFormatted = Number(promo.reward_amount).toLocaleString();

  const text =
    `🎁 <b>DAILY REDEEM CODE • ${todayLabel}</b>\n\n` +
    `💰 <b>Reward:</b> <b>${taskyFormatted} TASKY</b>\n` +
    `👥 <b>Limit:</b> First ${promo.max_uses} Claims (24h)\n\n` +
    `📋 <b>Tap Code to Copy:</b>\n` +
    `<code>${promo.code}</code>\n\n` +
    `👇 Redeem inside @TaskyAppbot now:`;

  const primaryMarkup = {
    inline_keyboard: [
      [
        { text: `📋 Copy ${promo.code}`, copy_text: { text: promo.code } },
        { text: '🚀 Redeem in Tasky', url: 'https://t.me/TaskyAppbot?start=redeem' }
      ]
    ]
  };

  const fallbackMarkup = {
    inline_keyboard: [
      [{ text: '🚀 Open @TaskyAppbot & Redeem', url: 'https://t.me/TaskyAppbot?start=redeem' }]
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
 * Generates or reuses a TASKY-only promo code and posts it to Main Channel & Tasky Community.
 */
async function executeDailyPromoDrop({ isAutomated = true, customSettings = null, existingPromo = null } = {}) {
  const settings = customSettings || await getAutoPromoSettings();
  const activeBot = getActiveTelegramBot();
  if (!activeBot) {
    return { success: false, error: 'Telegram bot is not initialized' };
  }

  const promo = existingPromo || await createDailyRandomPromo({
    minTasky: settings.minTasky,
    maxTasky: settings.maxTasky,
    maxUses: settings.maxUses
  });

  const { text, primaryMarkup, fallbackMarkup } = buildDailyPromoMessage(promo);

  const channelRes = await sendToTargetChannel(activeBot, CHANNEL_TARGETS[0], text, primaryMarkup, fallbackMarkup);
  const communityRes = await sendToTargetChannel(activeBot, CHANNEL_TARGETS[1], text, primaryMarkup, fallbackMarkup);

  console.log(
    `[AutoPromoDrop] ${isAutomated ? 'Daily Auto' : 'Manual'} code ${promo.code} (${promo.reward_amount} TASKY) -> ` +
    `Main=${channelRes.ok ? 'OK' : channelRes.error}, Community=${communityRes.ok ? 'OK' : communityRes.error}`
  );

  const adminId = process.env.ADMIN_TELEGRAM_ID || '8823265955';
  if (adminId) {
    activeBot.sendMessage(
      adminId,
      `🎁 <b>Daily Auto Redeem Code Dropped!</b>\n\n` +
      `🔑 <b>Code:</b> <code>${promo.code}</code>\n` +
      `💰 <b>Reward:</b> <b>${Number(promo.reward_amount).toLocaleString()} TASKY</b>\n` +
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
      updatedPre.lastRewardTasky = Number(dropRes.promo.reward_amount);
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

  console.log('✅ Daily Auto Promo Drop Service started (1,000–10,000 TASKY codes -> Main Channel & Community)');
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
