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
    label: '1. 🦴 +10 DOGS / Task + +100 / Ref',
    text:
      `🦴 <b>EARN DOGS ON EVERY TASK!</b>\n\n` +
      `• Complete any task ➔ <b>+10 DOGS</b> instant 🦴\n` +
      `• Invite 1 friend (3 tasks) ➔ <b>+100 DOGS</b> ⚡\n` +
      `• Wallet withdraw from just <b>100 DOGS</b>!\n\n` +
      `👇 Start stacking DOGS inside @TaskyAppbot:`,
    button: '🦴 Earn DOGS Now'
  },
  {
    label: '2. 🗓️ 7-Day DOGS Check-In Streak',
    text:
      `🗓️ <b>7-DAY DOGS CHECK-IN IS LIVE!</b>\n\n` +
      `Claim free DOGS every single day:\n` +
      `Day 1 <b>+5</b> ➔ Day 4 <b>+12</b> ➔ Day 7 <b>+30 DOGS</b> 🦴\n\n` +
      `👇 Claim today's streak before reset:`,
    button: '🗓️ Claim Daily DOGS'
  },
  {
    label: '3. ⚡ 100 DOGS Auto-Payout to TON',
    text:
      `⚡ <b>100 DOGS AUTO-PAYOUT LIVE!</b>\n\n` +
      `• Wallet Withdraw: Min <b>100 DOGS</b> 🦴\n` +
      `• Referral Campaign: Min <b>300 DOGS</b> 🚀\n` +
      `Sent automatically on-chain to your TON wallet!\n\n` +
      `👇 Open Wallet & check your balance:`,
    button: '⚡ Withdraw DOGS'
  },
  {
    label: '4. 💎 50 Ads = 0.02 GRAM Daily',
    text:
      `💎 <b>0.02 GRAM DAILY QUEST READY</b>\n\n` +
      `• Watch <b>50 quick ads</b> today\n` +
      `• Auto-payout <b>0.02 GRAM</b> straight to TON ⚡\n\n` +
      `👇 Complete your daily quest on @TaskyAppbot:`,
    button: '💎 Claim 0.02 GRAM'
  },
  {
    label: '5. 🎁 Daily 50 DOGS Bounty Code',
    text:
      `🎁 <b>DAILY 50 DOGS CODE DROPS!</b>\n\n` +
      `Fresh <b>50 DOGS 🦴</b> redeem code drops daily in @Tasky_Official & @TaskyOfficialCommunity 🔥\n\n` +
      `👇 Tap Home ➔ Redeem Bounty Code to claim:`,
    button: '🎁 Redeem 50 DOGS'
  },
  {
    label: '6. 🔥 3 Friends = 300 DOGS On-Chain',
    text:
      `🔥 <b>3 FRIENDS = 300 DOGS ON-CHAIN!</b>\n\n` +
      `No ad-watch needed — friend completes <b>3 tasks</b> ➔ You get <b>+100 DOGS</b> 🦴\n` +
      `Plus <b>+10 DOGS</b> for every task you do!\n\n` +
      `👇 Tap the floating 🦴 Campaign button:`,
    button: '🔥 Stack +100 DOGS'
  },
  {
    label: '7. 👑 NEW: DOGS Packs (Up to 400K DOGS)',
    text:
      `👑 <b>NEW DOGS PACKS ARE LIVE!</b> 🔥\n\n` +
      `• 🐋 <b>Whale King (10.0 GRAM):</b> <b>40,000/day</b> × 10d (400K DOGS)\n` +
      `• 🔥 <b>Legend (8.0 GRAM):</b> <b>25,000/day</b> × 12d (300K DOGS)\n` +
      `• ⚡ <b>Titan (5.0 GRAM):</b> <b>13,000/day</b> × 10d (130K DOGS)\n` +
      `• 👑 <b>Top Dog (2.5 GRAM):</b> <b>6,000/day</b> × 10d (60K DOGS)\n` +
      `• 🐺 <b>Alpha Pack (1.0 GRAM):</b> <b>4,400/day</b> × 5d (22K DOGS)\n` +
      `• 🎁 <b>Pup Starter (Free · 10 Refs):</b> 500/day × 3d (1,500 DOGS)\n\n` +
      `⚡ Instant activation · Direct to DOGS balance! 👇`,
    button: '👑 Open DOGS Packs'
  },
  {
    label: '8. 🔥 Tasks + Check-In + 50-Ad GRAM',
    text:
      `💎 <b>STACK DOGS + GRAM EVERY DAY</b>\n\n` +
      `• Complete <b>50 ads</b> daily for <b>0.02 GRAM</b> 💎\n` +
      `• Earn <b>+10 DOGS</b>/task & <b>+100 DOGS</b>/ref 🦴\n` +
      `• Claim daily DOGS Packs up to <b>40,000 DOGS/day</b> 👑\n\n` +
      `👇 Open @TaskyAppbot & grow both balances:`,
    button: '💎 Boost Earnings Now'
  },
  {
    label: '9. ⚡ Live Auto-Payouts on @TaskyPayouts',
    text:
      `👑 <b>AUTO-PAYOUTS LIVE ON TON</b>\n\n` +
      `🦴 <b>100 / 300 DOGS</b> • 💎 <b>0.02 GRAM</b>\n` +
      `Real on-chain TX proofs posted on @TaskyPayouts ⚡\n\n` +
      `👇 Launch Tasky & earn today:`,
    button: '👑 Launch Tasky Vault'
  },
  {
    label: '10. 🔥 DOGS Packs (1.0 to 10.0 GRAM · Up to 400K DOGS)',
    text:
      `🔥 <b>NEW DOGS PACKS — START FROM 1.0 GRAM!</b> 🦴\n\n` +
      `• <b>10.0 GRAM</b> ➔ <b>400,000 DOGS</b> (10 Days) 👑\n` +
      `• <b>8.0 GRAM</b> ➔ <b>300,000 DOGS</b> (12 Days) 🔥\n` +
      `• <b>5.0 GRAM</b> ➔ <b>130,000 DOGS</b> (10 Days)\n` +
      `• <b>2.5 GRAM</b> ➔ <b>60,000 DOGS</b> (10 Days) ⭐\n` +
      `• <b>1.0 GRAM</b> ➔ <b>22,000 DOGS</b> (5 Days)\n\n` +
      `♻️ Re-buy anytime after your cycle completes! 👇`,
    button: '🚀 Claim DOGS Pack'
  },
  {
    label: '11. 🎮 NEW: Play DOGS Arcade (+60 DOGS/day)',
    text:
      `🎮 <b>NEW: DOGS ARCADE GAMES LIVE!</b> 🦴\n\n` +
      `Play 2 fun mini-games daily & earn <b>+60 DOGS/day</b>:\n` +
      `• 🦴 <b>Catch the Bone:</b> up to <b>30 DOGS/day</b>\n` +
      `• 🐶 <b>Whack-a-Dog:</b> up to <b>30 DOGS/day</b>\n\n` +
      `👇 Tap the 🎮 button in Tasky & start playing:`,
    button: '🎮 Play & Earn DOGS'
  },
  {
    label: '12. 🚀 VIP Packs (5G / 8G / 10G) + Unlimited Withdraw',
    text:
      `🚀 <b>UNLOCK VIP DOGS PACKS & UNLIMITED CASHOUT!</b> 👑\n\n` +
      `• 🐋 <b>Whale King (10 GRAM):</b> <b>40,000/day</b> × 10d (400K DOGS)\n` +
      `• 🔥 <b>Legend (8 GRAM):</b> <b>25,000/day</b> × 12d (300K DOGS)\n` +
      `• ⚡ <b>Titan (5 GRAM):</b> <b>13,000/day</b> × 10d (130K DOGS)\n\n` +
      `🔓 <b>Bonus:</b> Any paid pack removes the <b>2,000 DOGS</b> max withdrawal cap! 👇`,
    button: '👑 Upgrade Now'
  },
  {
    label: '13. 🚀 NEW: Live GRAM Crash Game (0.1 GRAM → 15x)',
    text:
      `🚀 <b>NEW: LIVE GRAM CRASH GAME IS HERE!</b> 🔥\n\n` +
      `• 💎 <b>Min Bet:</b> Just <b>0.1 GRAM</b>\n` +
      `• 📈 <b>Multiplier:</b> Watch it climb up to <b>15.00x</b>\n` +
      `• ⚡ <b>Live Rounds:</b> Real-time auto rounds every 9s\n` +
      `• 💸 <b>Cashout:</b> Withdraw winnings anytime in Wallet\n\n` +
      `👇 Tap below to deposit 0.1 GRAM & launch your first round:`,
    button: '🚀 Play Crash Now',
    url: `${MINIAPP_URL}?startapp=crash`
  },
  {
    label: '14. 🏆 10-Day 100,000 DOGS Referral Championship',
    text:
      `🏆 <b>10-DAY 100,000 DOGS REFERRAL CHAMPIONSHIP!</b> 🔥\n\n` +
      `Invite valid friends (3+ tasks completed) and climb the Top 20 Leaderboard!\n\n` +
      `🥇 <b>1st Place:</b> 50,000 DOGS\n` +
      `🥈 <b>2nd Place:</b> 20,000 DOGS\n` +
      `🥉 <b>3rd Place:</b> 10,000 DOGS\n` +
      `🏅 <b>#4 – #20:</b> 20,000 DOGS Shared Pool\n\n` +
      `⏱️ <b>10 Days Only!</b> Prizes are distributed automatically once the championship ends.\n\n` +
      `👇 Tap below to view the live rankings & your invite count:`,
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
