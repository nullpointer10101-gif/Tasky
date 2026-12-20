const crypto = require('crypto');

const BOT_TOKEN = process.env.BOT_TOKEN || process.env.TELEGRAM_BOT_TOKEN;
const INTERNAL_BOT_SECRET = BOT_TOKEN
  ? crypto.createHmac('sha256', BOT_TOKEN).update('tasky-internal-bot').digest('hex')
  : 'dev-internal-secret';

/**
 * Verifies Telegram WebApp initData HMAC-SHA256 signature and extracts the parsed user object.
 * Returns { valid: true, user } or { valid: false, reason }.
 */
function verifyTelegramInitData(initData) {
  if (!initData || typeof initData !== 'string') {
    return { valid: false, reason: 'missing_init_data' };
  }
  if (!BOT_TOKEN) {
    return { valid: false, reason: 'missing_bot_token' };
  }
  try {
    const urlParams = new URLSearchParams(initData);
    const hash = urlParams.get('hash');
    if (!hash) return { valid: false, reason: 'missing_hash' };

    const entries = [];
    for (const [key, value] of urlParams.entries()) {
      if (key !== 'hash') entries.push(`${key}=${value}`);
    }
    entries.sort();
    const dataCheckString = entries.join('\n');

    const secretKey = crypto.createHmac('sha256', 'WebAppData').update(BOT_TOKEN).digest();
    const calculatedHash = crypto.createHmac('sha256', secretKey).update(dataCheckString).digest('hex');

    if (calculatedHash.length !== hash.length) {
      return { valid: false, reason: 'invalid_signature' };
    }
    const isMatch = crypto.timingSafeEqual(Buffer.from(calculatedHash, 'hex'), Buffer.from(hash, 'hex'));
    if (!isMatch) {
      return { valid: false, reason: 'invalid_signature' };
    }

    let user = null;
    const rawUser = urlParams.get('user');
    if (rawUser) {
      try {
        user = JSON.parse(rawUser);
      } catch {
        return { valid: false, reason: 'invalid_user_json' };
      }
    }

    return { valid: true, user };
  } catch {
    return { valid: false, reason: 'parse_error' };
  }
}

/**
 * Enforces signed Telegram WebApp initData + matching user.id on protected endpoints.
 * Skips enforcement only when BOT_TOKEN is unconfigured (local dev without bot token).
 */
function requireTelegramWebApp(req, res, claimedTelegramId) {
  if (!BOT_TOKEN) return { ok: true, user: null };

  const internalSecret = req.headers['x-internal-bot-secret'];
  if (internalSecret && internalSecret === INTERNAL_BOT_SECRET) {
    return { ok: true, internalBot: true, user: null };
  }

  const initData = req.headers['x-telegram-init-data'] || req.body?.telegram_init_data;
  const check = verifyTelegramInitData(initData);
  if (!check.valid) {
    res.status(403).json({ error: 'Security verification failed. Please launch Tasky inside Telegram (@TaskyAppbot).' });
    return { ok: false };
  }

  if (claimedTelegramId != null && check.user?.id != null) {
    if (String(check.user.id) !== String(claimedTelegramId)) {
      res.status(403).json({ error: 'Telegram session mismatch. Please reopen Tasky from @TaskyAppbot.' });
      return { ok: false };
    }
  }

  return { ok: true, user: check.user };
}

module.exports = { verifyTelegramInitData, requireTelegramWebApp, INTERNAL_BOT_SECRET };
