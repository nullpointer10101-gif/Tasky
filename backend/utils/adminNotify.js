const https = require('https');
const bot = require('../bot');

function getAdminIds() {
  const raw = [
    process.env.ADMIN_TELEGRAM_ID,
    ...(process.env.ADMIN_TELEGRAM_IDS ? process.env.ADMIN_TELEGRAM_IDS.split(',') : []),
    '8823265955',
  ]
    .map((id) => String(id || '').trim())
    .filter(Boolean);
  return Array.from(new Set(raw));
}

function getBotToken() {
  return (
    process.env.TELEGRAM_BOT_TOKEN ||
    process.env.BOT_TOKEN ||
    process.env.TG_BOT_TOKEN ||
    process.env.TELEGRAM_TOKEN ||
    ''
  ).trim();
}

function sendViaHttps(chatId, text, extraOpts = {}) {
  return new Promise((resolve, reject) => {
    const token = getBotToken();
    if (!token) return reject(new Error('No bot token configured'));

    const payload = JSON.stringify({
      chat_id: chatId,
      text,
      parse_mode: 'HTML',
      disable_web_page_preview: true,
      ...extraOpts,
    });

    const req = https.request(
      {
        hostname: 'api.telegram.org',
        path: `/bot${token}/sendMessage`,
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(payload),
        },
        timeout: 10000,
      },
      (res) => {
        let body = '';
        res.on('data', (c) => (body += c));
        res.on('end', () => {
          if (res.statusCode >= 200 && res.statusCode < 300) {
            resolve(body);
          } else {
            reject(new Error(`HTTP ${res.statusCode}: ${body}`));
          }
        });
      }
    );
    req.on('error', reject);
    req.on('timeout', () => req.destroy(new Error('Telegram HTTPS timeout')));
    req.write(payload);
    req.end();
  });
}

/**
 * Broadcasts an HTML notification to all configured Admin Telegram IDs.
 * Uses active `bot.sendMessage` first, with direct HTTPS Bot API fallback.
 */
async function notifyAdmins(message, extraOpts = {}) {
  const adminIds = getAdminIds();
  const opts = { parse_mode: 'HTML', disable_web_page_preview: true, ...extraOpts };

  await Promise.allSettled(
    adminIds.map(async (adminId) => {
      try {
        if (bot && !bot.isDummy && typeof bot.sendMessage === 'function') {
          await bot.sendMessage(adminId, message, opts);
          return;
        }
      } catch (botErr) {
        console.warn(`[AdminNotify] bot.sendMessage failed for ${adminId}, trying HTTPS:`, botErr.message);
      }

      try {
        await sendViaHttps(adminId, message, opts);
      } catch (httpsErr) {
        console.warn(`[AdminNotify] HTTPS send failed for ${adminId}:`, httpsErr.message);
      }
    })
  );
}

module.exports = { notifyAdmins, getAdminIds };
