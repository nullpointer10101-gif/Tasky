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
    label: '0. 🔥 BIG UPDATE: Min DOGS Withdraw 500 → 250!',
    text:
      `🔥 <b>BIG UPDATE: MIN WITHDRAW REDUCED!</b>\n\n` +
      `<blockquote>Good news for ALL Tasky users! 🚀\n` +
      `• <b>1st Withdrawal:</b> Min <code>100 DOGS</code>\n` +
      `• <b>2nd+ Withdrawal:</b> Reduced from <s>500</s> ➔ <b><code>250 DOGS</code></b>!\n` +
      `• Fast on-chain payouts straight to TON ⚡</blockquote>\n\n` +
      `👇 Open your Wallet &amp; withdraw DOGS now on @TaskyAppbot:`,
    button: '🦴 Withdraw from 250 DOGS'
  },
  {
    label: '1. 🦴 +10 DOGS / Task + +100 / Ref',
    text:
      `🦴 <b>EARN DOGS ON EVERY TASK!</b>\n\n` +
      `<blockquote>• Complete any task ➔ <code>+10 DOGS</code> instant\n` +
      `• Invite 1 friend (3 tasks) ➔ <code>+100 DOGS</code>\n` +
      `• Wallet withdraw from just <code>100 DOGS</code></blockquote>\n\n` +
      `👇 Start stacking DOGS inside @TaskyAppbot:`,
    button: '🦴 Earn DOGS Now'
  },
  {
    label: '2. 🗓️ 7-Day DOGS Check-In Streak',
    text:
      `🗓️ <b>7-DAY DOGS CHECK-IN IS LIVE!</b>\n\n` +
      `<blockquote>Claim free DOGS every single day:\n` +
      `Day 1 <code>+5</code> ➔ Day 4 <code>+12</code> ➔ Day 7 <code>+30 DOGS</code></blockquote>\n\n` +
      `👇 Claim today's streak before reset:`,
    button: '🗓️ Claim Daily DOGS'
  },
  {
    label: '3. ⚡ 100 DOGS Auto-Payout to TON',
    text:
      `⚡ <b>100 DOGS AUTO-PAYOUT LIVE!</b>\n\n` +
      `<blockquote>• Wallet Withdraw: Min <code>100 DOGS</code>\n` +
      `• Referral Campaign: Min <code>300 DOGS</code>\n` +
      `• Sent automatically on-chain to TON</blockquote>\n\n` +
      `👇 Open Wallet &amp; check your balance:`,
    button: '⚡ Withdraw DOGS'
  },
  {
    label: '4. 💎 50 Ads = 0.02 GRAM Daily',
    text:
      `💎 <b>0.02 GRAM DAILY QUEST READY</b>\n\n` +
      `<blockquote>• Watch <b>50 quick ads</b> today\n` +
      `• Auto-payout <code>0.02 GRAM</code> straight to TON ⚡</blockquote>\n\n` +
      `👇 Complete your daily quest on @TaskyAppbot:`,
    button: '💎 Claim 0.02 GRAM'
  },
  {
    label: '5. 🎁 Daily 50 DOGS Bounty Code',
    text:
      `🎁 <b>DAILY 50 DOGS CODE DROPS!</b>\n\n` +
      `<blockquote>Fresh <code>50 DOGS</code> redeem code drops daily in @Tasky_Official &amp; @TaskyOfficialCommunity 🔥</blockquote>\n\n` +
      `👇 Tap Home ➔ Redeem Bounty Code to claim:`,
    button: '🎁 Redeem 50 DOGS'
  },
  {
    label: '6. 🔥 3 Friends = 300 DOGS On-Chain',
    text:
      `🔥 <b>3 FRIENDS = 300 DOGS ON-CHAIN!</b>\n\n` +
      `<blockquote>Friend completes <b>3 tasks</b> ➔ You get <code>+100 DOGS</code>\n` +
      `Plus <code>+10 DOGS</code> for every task you complete!</blockquote>\n\n` +
      `👇 Tap the floating 🦴 Campaign button:`,
    button: '🔥 Stack +100 DOGS'
  },
  {
    label: '7. 👑 EXCLUSIVE: 50G (2 Slots) & DOGS Packs',
    text:
      `👑 <b>DOGS PACKS + 50 GRAM EXCLUSIVE!</b> 🔥\n\n` +
      `<blockquote>👑 <b>Royal Sovereign (50 GRAM · 2 Slots):</b> <code>150,000/day</code> × 10d (<b>1.5M DOGS</b>)</blockquote>\n\n` +
      `• 🐋 <b>Whale King (10 GRAM):</b> <code>30,000/day</code> × 10d (<b>300K DOGS</b>)\n` +
      `• 🔥 <b>Legend (8 GRAM):</b> <code>20,000/day</code> × 10d (<b>200K DOGS</b>)\n` +
      `• ⚡ <b>Titan (5 GRAM):</b> <code>13,000/day</code> × 10d (<b>130K DOGS</b>)\n` +
      `• 👑 <b>Top Dog (2.5 GRAM):</b> <code>6,000/day</code> × 10d (<b>60K DOGS</b>)\n` +
      `• 🐺 <b>Alpha Pack (1.0 GRAM):</b> <code>4,400/day</code> × 5d (<b>22K DOGS</b>)\n` +
      `• 🎁 <b>Pup Starter (Free · 10 Refs):</b> <code>500/day</code> × 3d (<b>1,500 DOGS</b>)\n\n` +
      `⚡ Instant activation · Direct to DOGS balance! 👇`,
    button: '👑 Open DOGS Packs'
  },
  {
    label: '8. 🔥 Tasks + Check-In + 50-Ad GRAM',
    text:
      `💎 <b>STACK DOGS + GRAM EVERY DAY</b>\n\n` +
      `<blockquote>• Complete <b>50 ads</b> daily for <code>0.02 GRAM</code> 💎\n` +
      `• Earn <code>+10 DOGS</code>/task &amp; <code>+100 DOGS</code>/ref 🦴\n` +
      `• Claim daily DOGS Packs up to <code>150,000/day</code> 👑</blockquote>\n\n` +
      `👇 Open @TaskyAppbot &amp; grow both balances:`,
    button: '💎 Boost Earnings Now'
  },
  {
    label: '9. ⚡ Live Auto-Payouts on @TaskyPayouts',
    text:
      `👑 <b>AUTO-PAYOUTS LIVE ON TON</b>\n\n` +
      `<blockquote>🦴 <code>100 / 300 DOGS</code> • 💎 <code>0.02 GRAM</code>\n` +
      `Real on-chain TX proofs posted live on @TaskyPayouts ⚡</blockquote>\n\n` +
      `👇 Launch Tasky &amp; earn today:`,
    button: '👑 Launch Tasky Vault'
  },
  {
    label: '10. 🔥 DOGS Packs (1G to 50G · Up to 1.5M DOGS)',
    text:
      `🔥 <b>DOGS YIELD PACKS — UP TO 1.5M DOGS!</b> 🦴\n\n` +
      `<blockquote>👑 <b>50.0 GRAM (2 Slots Only)</b> ➔ <code>1,500,000 DOGS</code></blockquote>\n` +
      `• <b>10.0 GRAM</b> ➔ <code>300,000 DOGS</code> (10 Days) 🐋\n` +
      `• <b>8.0 GRAM</b> ➔ <code>200,000 DOGS</code> (10 Days) 🔥\n` +
      `• <b>5.0 GRAM</b> ➔ <code>130,000 DOGS</code> (10 Days) ⚡\n` +
      `• <b>2.5 GRAM</b> ➔ <code>60,000 DOGS</code> (10 Days) 👑\n` +
      `• <b>1.0 GRAM</b> ➔ <code>22,000 DOGS</code> (5 Days) 🐺\n\n` +
      `♻️ Re-buy anytime after your cycle completes! 👇`,
    button: '🚀 Claim DOGS Pack'
  },
  {
    label: '11. 🎮 NEW: Play DOGS Arcade (+60 DOGS/day)',
    text:
      `🎮 <b>DOGS ARCADE GAMES LIVE!</b> 🦴\n\n` +
      `<blockquote>• 🦴 <b>Catch the Bone:</b> up to <code>30 DOGS/day</code>\n` +
      `• 🐶 <b>Whack-a-Dog:</b> up to <code>30 DOGS/day</code></blockquote>\n\n` +
      `👇 Tap the 🎮 button in Tasky &amp; start playing:`,
    button: '🎮 Play & Earn DOGS'
  },
  {
    label: '12. 🚀 VIP Packs (5G / 8G / 10G / 50G) + Unlimited Cashout',
    text:
      `🚀 <b>UNLOCK VIP DOGS PACKS &amp; UNLIMITED CASHOUT!</b> 👑\n\n` +
      `<blockquote>👑 <b>Royal Sovereign (50 GRAM · 2 Slots):</b> <code>1,500,000 DOGS</code>\n` +
      `• 🐋 <b>Whale King (10 GRAM):</b> <code>300,000 DOGS</code>\n` +
      `• 🔥 <b>Legend (8 GRAM):</b> <code>200,000 DOGS</code>\n` +
      `• ⚡ <b>Titan (5 GRAM):</b> <code>130,000 DOGS</code></blockquote>\n\n` +
      `🔓 <b>Bonus:</b> Any paid pack removes the <code>2,000 DOGS</code> max withdrawal cap! 👇`,
    button: '👑 Upgrade Now'
  },
  {
    label: '13. 🚀 Live GRAM Crash Game (Min 0.2 Deposit → 15x)',
    text:
      `🚀 <b>LIVE GRAM CRASH GAME IS HERE!</b> 🔥\n\n` +
      `<blockquote>• 💎 <b>Min Deposit:</b> Just <code>0.2 GRAM</code> (1 / 5 / 10 / 50 packs)\n` +
      `• 🎯 <b>Min Bet:</b> <code>0.1 GRAM</code> · Multiplier up to <code>15.00x</code>\n` +
      `• ⚡ <b>Live Rounds:</b> Real-time auto rounds\n` +
      `• 💸 <b>Cashout:</b> Manual withdraw in Wallet (min <code>0.5 GRAM</code>)</blockquote>\n\n` +
      `👇 Tap below to deposit &amp; launch your first round:`,
    button: '🚀 Play Crash Now',
    url: `${MINIAPP_URL}?startapp=crash`
  },
  {
    label: '14. 🏆 10-Day 100,000 DOGS Referral Championship',
    text:
      `🏆 <b>10-DAY 100,000 DOGS REFERRAL CHAMPIONSHIP!</b> 🔥\n\n` +
      `<blockquote>🥇 <b>1st Place:</b> <code>50,000 DOGS</code>\n` +
      `🥈 <b>2nd Place:</b> <code>20,000 DOGS</code>\n` +
      `🥉 <b>3rd Place:</b> <code>10,000 DOGS</code>\n` +
      `🏅 <b>#4 – #20:</b> <code>20,000 DOGS</code> Shared Pool</blockquote>\n\n` +
      `⚡ Invite valid friends (3+ tasks) to climb the Top 20! Prizes distribute automatically after the 10-day countdown.\n\n` +
      `👇 Tap below to view live rankings:`,
    button: '🏆 View Leaderboard',
    url: `${MINIAPP_URL}?startapp=leaderboard`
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
