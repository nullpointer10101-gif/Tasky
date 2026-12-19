const { pool } = require('../db');
const bot = require('../bot');
const TelegramBot = require('node-telegram-bot-api');

const DEFAULT_INTERVAL_HOURS = 2;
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
 * Brand-new Tasky broadcast templates (DOGS Floating Campaign + 50-Ad GRAM + NFT Miners).
 */
const TEMPLATES = [
  {
    label: '1. 🦴 NEW: +100 DOGS per 1-Task Referral',
    text:
      `🦴 <b>NEW FLOATING DOGS CAMPAIGN IS LIVE!</b>\n\n` +
      `Earn <b>+100 DOGS</b> for every friend who joins via your invite link and completes just <b>1 simple task</b>! No ad-watch verification needed.\n\n` +
      `⚡ <b>Min Withdrawal:</b> 300 DOGS (just 3 friends)\n` +
      `💸 <b>Payout Mode:</b> Automatic on-chain to your TON wallet\n\n` +
      `👇 <b>Open the floating 🦴 DOGS campaign inside @TaskyAppbot now:</b>`,
    button: '🦴 Open DOGS Campaign & Earn +100'
  },
  {
    label: '2. ⚡ 3 Friends = 300 DOGS Auto-Payout',
    text:
      `⚡ <b>UNLOCK 300 DOGS AUTOMATICALLY ON TON!</b>\n\n` +
      `Stack <b>+100 DOGS</b> per friend (only 1 approved task required). Once you hit <b>300 DOGS</b>, submit your TON address right inside the floating DOGS campaign and get paid automatically!\n\n` +
      `🔥 <b>Tap below to invite & track your DOGS vault:</b>`,
    button: '⚡ Claim 300 DOGS Auto-Payout'
  },
  {
    label: '3. 💎 50 Daily Ads = 0.02 GRAM Instant',
    text:
      `💎 <b>DAILY 0.02 GRAM QUEST READY!</b>\n\n` +
      `Only <b>50 quick ads</b> today to claim <b>0.02 GRAM</b> straight to your TON wallet via automatic payout.\n\n` +
      `🦴 <b>Bonus:</b> While you're in the app, open the floating <b>DOGS</b> bubble to earn <b>+100 DOGS</b> per friend!\n\n` +
      `👇 <b>Start earning now:</b>`,
    button: '💎 Watch 50 Ads & Claim 0.02 GRAM'
  },
  {
    label: '4. 🚀 Double Bag: DOGS + GRAM Active',
    text:
      `🚀 <b>EARN BOTH DOGS & GRAM TODAY ON TASKY!</b>\n\n` +
      `1️⃣ <b>Floating DOGS Campaign:</b> +100 DOGS per friend (1 task) • Auto-withdraw at 300 DOGS\n` +
      `2️⃣ <b>Daily Gram Quest:</b> Complete 50 ads ➔ 0.02 GRAM sent on-chain\n\n` +
      `🔗 Check live verified payouts anytime on @TaskyPayouts!\n\n` +
      `👉 <b>Launch @TaskyAppbot now:</b>`,
    button: '🚀 Open Tasky & Earn Both'
  },
  {
    label: '5. 🔥 Zero Ad-Watch Verification for DOGS',
    text:
      `🔥 <b>DOGS REFERRALS JUST GOT EASIER!</b>\n\n` +
      `Your invited friends only need to finish <b>1 quick task</b> (zero ad-watch verification!) for you to receive <b>+100 DOGS</b>.\n\n` +
      `🏆 3 friends = <b>300 DOGS</b> unlocked for instant automatic TON payout inside the floating campaign!\n\n` +
      `👇 <b>Grab your invite link inside the app:</b>`,
    button: '🦴 Get Invite Link & Stack DOGS'
  },
  {
    label: '6. ⚡ NFT Miners + +100 DOGS Vault',
    text:
      `⚡ <b>STACK GRAM DAILY + +100 DOGS REFERRALS!</b>\n\n` +
      `Deploy high-yield NFT Digital Miners inside @TaskyAppbot for daily GRAM returns — plus don't forget to grab <b>+100 DOGS</b> per 1-task friend inside the floating DOGS campaign!\n\n` +
      `👇 <b>Tap below to boost your earnings:</b>`,
    button: '⚡ Open Tasky & Earn GRAM + DOGS'
  },
  {
    label: '7. ⏳ Daily Reset: 50 Ad Slots + DOGS Live',
    text:
      `⏳ <b>FRESH DAILY REWARDS UNLOCKED!</b>\n\n` +
      `Your daily <b>50-ad 0.02 GRAM</b> quest and the <b>+100 DOGS / referral</b> floating campaign are both live with automatic on-chain TON payouts.\n\n` +
      `💸 <b>Open @TaskyAppbot before today's window resets:</b>`,
    button: '📲 Launch Tasky Mini App'
  },
  {
    label: '8. 👑 Verified Auto-Payouts on @TaskyAppbot',
    text:
      `👑 <b>INSTANT AUTO-PAYOUTS ACTIVE ON TON!</b>\n\n` +
      `🦴 <b>DOGS Campaign:</b> +100 DOGS per 1-task referral • Auto-claim at 300 DOGS\n` +
      `💎 <b>GRAM Daily:</b> 0.02 GRAM for 50 daily ads\n` +
      `📢 Live TX proofs posted on @TaskyPayouts\n\n` +
      `👇 <b>Tap below to open your vault:</b>`,
    button: '👑 Open My Tasky Vault ⚡'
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
        intervalHours: Number.isFinite(hours) && hours >= 2 ? hours : DEFAULT_INTERVAL_HOURS,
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

  const replyMarkup = {
    inline_keyboard: [
      [{ text: buttonText, web_app: { url: MINIAPP_URL } }]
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

    const intervalHours = Math.max(2, Number(settings.intervalHours) || DEFAULT_INTERVAL_HOURS);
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

  console.log('✅ Auto Broadcast Service started (rotating 8 new templates with 2h default delay, checked every 60s)');
}

module.exports = {
  DEFAULT_INTERVAL_HOURS,
  getAutoGramSettings,
  saveAutoGramSettings,
  executeHourlyBroadcast,
  startAutoGramBroadcastService,
  TEMPLATES
};
