const { pool } = require('../db');
const bot = require('../bot');
const TelegramBot = require('node-telegram-bot-api');

const DEFAULT_INTERVAL_HOURS = 1.5;
const MINIAPP_URL = 'https://tasky-v3.vercel.app';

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
        await new Promise(r => setTimeout(r, (retrySec + 1) * 1000));
      } else {
        throw err;
      }
    }
  }
}

/**
 * Brand-new Tasky broadcast templates (+10 DOGS/Task, 7-Day Check-In, +100 DOGS/Ref, 100 DOGS Auto-Payout, Daily Bounty Code, 50-Ad GRAM, DOGS Yield Plans).
 */
const TEMPLATES = [
  {
    label: '1. 🔥 Min Withdraw: 500 → 250 DOGS',
    text:
      `🔥 <b>MIN WITHDRAW REDUCED!</b>\n\n` +
      `<blockquote>• <b>1st Withdraw:</b>  <code>100 DOGS</code>\n` +
      `• <b>2nd+ Withdraw:</b>  <s>500</s> ➔ <b><code>250 DOGS</code></b></blockquote>\n\n` +
      `⚡ Fast on-chain payouts straight to TON.\n\n` +
      `👇 Open Wallet on @TaskyAppbot:`,
    button: '🦴 Withdraw from 250 DOGS'
  },
  {
    label: '2. 🎮 NEW: Sky Dog Dash (100 DOGS/Day)',
    text:
      `🎮 <b>NEW GAME · 100 DOGS / DAY!</b>\n\n` +
      `<blockquote>• 🦴 <b>Catch the Bone:</b>  <code>30 DOGS/day</code>\n` +
      `• 🐶 <b>Whack-a-Dog:</b>  <code>30 DOGS/day</code>\n` +
      `• 🚀 <b>Sky Dog Dash (Hard):</b>  <code>40 DOGS/day</code></blockquote>\n\n` +
      `🏆 Total daily arcade pool: <b><code>100 DOGS</code></b>\n\n` +
      `👇 Play now on @TaskyAppbot:`,
    button: '🚀 Play Sky Dog Dash'
  },
  {
    label: '3. 🦴 Earn Daily (+10 Task · +100 Ref)',
    text:
      `🦴 <b>STACK DOGS EVERY DAY</b>\n\n` +
      `<blockquote>• ✅ <b>Every Task:</b>  <code>+10 DOGS</code>\n` +
      `• 👥 <b>Valid Referral:</b>  <code>+100 DOGS</code>\n` +
      `• 🎮 <b>3 Arcade Games:</b>  <code>100 DOGS/day</code></blockquote>\n\n` +
      `⚡ Withdraw from <code>100 DOGS</code> (1st) · <code>250 DOGS</code> (2nd+).\n\n` +
      `👇 Start earning on @TaskyAppbot:`,
    button: '🦴 Earn DOGS Now'
  },
  {
    label: '4. 🗓️ 7-Day Check-In (100 DOGS/wk)',
    text:
      `🗓️ <b>7-DAY DOGS CHECK-IN</b>\n\n` +
      `<blockquote>• <b>Day 1:</b>  <code>+5 DOGS</code>\n` +
      `• <b>Day 4:</b>  <code>+12 DOGS</code>\n` +
      `• <b>Day 7:</b>  <code>+30 DOGS</code></blockquote>\n\n` +
      `🔥 Total cycle: <b><code>100 DOGS / week</code></b>\n\n` +
      `👇 Claim today on @TaskyAppbot:`,
    button: '🗓️ Claim Daily Streak'
  },
  {
    label: '5. 💎 50-Ad Quest = 0.02 GRAM',
    text:
      `💎 <b>DAILY GRAM QUEST</b>\n\n` +
      `<blockquote>• 📺 <b>Goal:</b>  <code>50 Ads</code>\n` +
      `• 💰 <b>Reward:</b>  <code>0.02 GRAM</code></blockquote>\n\n` +
      `⚡ Sent straight to your TON wallet.\n\n` +
      `👇 Complete today's quest on @TaskyAppbot:`,
    button: '💎 Claim 0.02 GRAM'
  },
  {
    label: '6. 🎁 Daily 50 DOGS Bounty Code',
    text:
      `🎁 <b>DAILY BOUNTY CODE</b>\n\n` +
      `<blockquote>• 🦴 <b>Reward:</b>  <code>+50 DOGS</code>\n` +
      `• 📢 <b>Channel:</b>  @Tasky_Official\n` +
      `• 💬 <b>Group:</b>  @TaskyOfficialCommunity</blockquote>\n\n` +
      `⚡ Open Home ➔ Redeem Code before it fills.\n\n` +
      `👇 Launch @TaskyAppbot:`,
    button: '🎁 Redeem 50 DOGS'
  },
  {
    label: '7. ⚡ Live TON Payouts (@TaskyPayouts)',
    text:
      `⚡ <b>LIVE ON-CHAIN PAYOUTS</b>\n\n` +
      `<blockquote>• 🦴 <b>DOGS:</b>  <code>100</code> (1st) · <code>250</code> (2nd+)\n` +
      `• 💎 <b>GRAM:</b>  <code>0.02</code> Daily Quest\n` +
      `• 🔗 <b>Proofs:</b>  @TaskyPayouts</blockquote>\n\n` +
      `✅ Every payout verified on Tonviewer.\n\n` +
      `👇 Open @TaskyAppbot now:`,
    button: '⚡ Open Tasky'
  }
];

let _serviceTimer = null;
let _isDispatchingScheduled = false;

async function getAutoGramSettings() {
  try {
    const { rows } = await pool.query("SELECT value FROM system_settings WHERE key = 'auto_gram_broadcast'");
    if (rows.length > 0 && rows[0].value) {
      const val = rows[0].value;
      const hours = Number(val.intervalHours);
      return {
        enabled: Boolean(val.enabled),
        templateIndex: parseInt(val.templateIndex || 0, 10) % TEMPLATES.length,
        intervalHours: Number.isFinite(hours) && hours >= 1.5 ? hours : DEFAULT_INTERVAL_HOURS,
        targetAudience: val.targetAudience === 'non_claimants' ? 'non_claimants' : 'all',
        lastRunAt: val.lastRunAt || null,
        nextRunAt: val.nextRunAt || null,
        runCount: parseInt(val.runCount || 0, 10),
        totalSentSuccess: parseInt(val.totalSentSuccess || 0, 10),
        scheduleVersion: val.scheduleVersion || 2
      };
    }
  } catch (e) {
    console.error('[AUTO BROADCAST] Error loading settings:', e.message);
  }
  return {
    enabled: false,
    templateIndex: 0,
    intervalHours: DEFAULT_INTERVAL_HOURS,
    targetAudience: 'all',
    lastRunAt: null,
    nextRunAt: null,
    runCount: 0,
    totalSentSuccess: 0,
    scheduleVersion: 2
  };
}

async function saveAutoGramSettings(settings) {
  try {
    await pool.query(
      `INSERT INTO system_settings (key, value)
       VALUES ('auto_gram_broadcast', $1::jsonb)
       ON CONFLICT (key) DO UPDATE SET value = $1::jsonb`,
      [JSON.stringify(settings)]
    );
  } catch (e) {
    console.error('[AUTO BROADCAST] Error saving settings:', e.message);
  }
}

async function executeHourlyBroadcast(templateIdx = 0, isAutomated = true, targetAudience = 'all') {
  if (global.gramReminderBroadcast && global.gramReminderBroadcast.status === 'running') {
    console.log('[AUTO BROADCAST] Skip: Another campaign broadcast is currently running.');
    return { success: false, reason: 'BROADCAST_RUNNING' };
  }

  const idx = (parseInt(templateIdx, 10) || 0) % TEMPLATES.length;
  const selectedTemplate = TEMPLATES[idx] || TEMPLATES[0];
  const text = selectedTemplate.text;
  const buttonText = selectedTemplate.button;

  const query = targetAudience === 'non_claimants'
    ? `
      SELECT telegram_id FROM users
      WHERE is_banned = false
        AND telegram_id IS NOT NULL
        AND telegram_id NOT IN (
          SELECT telegram_id FROM gram_claims
          WHERE telegram_id IS NOT NULL
            AND requested_at >= NOW() - INTERVAL '24 hours'
            AND status IN ('pending', 'approved')
        )
    `
    : `
      SELECT telegram_id FROM users
      WHERE is_banned = false
        AND telegram_id IS NOT NULL
    `;

  const usersRes = await pool.query(query);
  const targets = usersRes.rows.map(r => r.telegram_id);

  console.log(`[AUTO BROADCAST] ${isAutomated ? 'Scheduled 2h Auto-Run' : 'Manual Run'} | Audience: ${targetAudience} (${targets.length} users) | Template #${idx + 1}`);

  global.gramReminderBroadcast = {
    target: targetAudience,
    total: targets.length,
    success: 0,
    failed: 0,
    status: 'running',
    currentIdx: 0,
    templateIndex: idx,
    startTime: Date.now(),
    isAutomated
  };

  const activeBot = getActiveTelegramBot();
  if (!activeBot) {
    global.gramReminderBroadcast.status = 'failed';
    global.gramReminderBroadcast.lastError = 'Telegram bot is not initialized';
    return { success: false, reason: 'NO_BOT' };
  }

  const targetUrl = selectedTemplate.url || MINIAPP_URL;
  const replyMarkup = {
    inline_keyboard: [
      [{ text: buttonText, web_app: { url: targetUrl } }]
    ]
  };

  const BATCH_SIZE = 25;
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

  const sentCount = global.gramReminderBroadcast?.success || 0;
  const failCount = global.gramReminderBroadcast?.failed || 0;

  if (isAutomated && sentCount > 0) {
    try {
      const latest = await getAutoGramSettings();
      latest.totalSentSuccess = (latest.totalSentSuccess || 0) + sentCount;
      await saveAutoGramSettings(latest);
    } catch (_) { }
  }

  console.log(`[AUTO BROADCAST] Finished Template #${idx + 1} | Sent: ${sentCount}, Failed: ${failCount}`);
  return {
    success: true,
    sent: sentCount,
    failed: failCount
  };
}

async function checkAndRunScheduledBroadcast() {
  if (_isDispatchingScheduled) return;
  _isDispatchingScheduled = true;

  try {
    const settings = await getAutoGramSettings();
    if (!settings || !settings.enabled) return;

    const intervalHours = Math.max(1.5, Number(settings.intervalHours) || DEFAULT_INTERVAL_HOURS);
    const intervalMs = intervalHours * 60 * 60 * 1000;
    const now = Date.now();

    if (settings.nextRunAt && now < settings.nextRunAt) {
      return; // Still inside delay window
    }

    if (global.gramReminderBroadcast && global.gramReminderBroadcast.status === 'running') {
      return;
    }

    console.log(`[AUTO BROADCAST] ${intervalHours}h scheduled trigger activated!`);

    const currentTemplateIdx = (parseInt(settings.templateIndex, 10) || 0) % TEMPLATES.length;
    const nextTemplateIdx = (currentTemplateIdx + 1) % TEMPLATES.length;

    settings.intervalHours = intervalHours;
    settings.lastRunAt = now;
    settings.nextRunAt = now + intervalMs;
    settings.runCount = (settings.runCount || 0) + 1;
    settings.templateIndex = nextTemplateIdx;
    settings.scheduleVersion = 2;

    await saveAutoGramSettings(settings);

    console.log(`[AUTO BROADCAST] Dispatching Template #${currentTemplateIdx + 1}. Next run in ${intervalHours}h (${new Date(settings.nextRunAt).toISOString()}) with Template #${nextTemplateIdx + 1}.`);

    await executeHourlyBroadcast(currentTemplateIdx, true, settings.targetAudience || 'all');
  } catch (err) {
    console.error('[AUTO BROADCAST] Scheduled dispatch error:', err.message);
  } finally {
    _isDispatchingScheduled = false;
  }
}

function startAutoGramBroadcastService() {
  if (_serviceTimer) clearInterval(_serviceTimer);

  // Check schedule every 60 seconds
  _serviceTimer = setInterval(() => {
    checkAndRunScheduledBroadcast().catch(err => console.error('[AUTO BROADCAST SERVICE] Error:', err.message));
  }, 60000);

  // Initial check 12s after startup
  setTimeout(() => {
    checkAndRunScheduledBroadcast().catch(err => console.error('[AUTO BROADCAST SERVICE INITIAL] Error:', err.message));
  }, 12000);

  console.log(`✅ Auto Broadcast Service started (rotating ${TEMPLATES.length} templates with 1.5h default delay, checked every 60s)`);
}

module.exports = {
  DEFAULT_INTERVAL_HOURS,
  getAutoGramSettings,
  saveAutoGramSettings,
  executeHourlyBroadcast,
  startAutoGramBroadcastService,
  TEMPLATES
};
