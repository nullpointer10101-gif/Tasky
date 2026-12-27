const { INTERNAL_BOT_SECRET } = require('./telegramAuth');

const SCRIPT_UA_REGEX = /(python-requests|python-httpx|aiohttp|urllib|curl\/|wget\/|go-http-client|node-fetch|undici|axios\/|postman|insomnia|httpie|okhttp|java\/|ruby|php\/)/i;

// Sliding 30-minute map: ip -> Map<telegram_id, lastSeenMs>
const ipAccountsMap = new Map();
const IP_WINDOW_MS = 30 * 60 * 1000;
const MAX_ACCOUNTS_PER_IP = 5;

const SENSITIVE_PATHS = new Set([
  '/api/dogs/withdraw',
  '/api/dogs/start-withdrawal-ad',
  '/api/dogs/watch-withdrawal-ad',
  '/api/games/claim',
  '/api/tasks/complete',
  '/api/users/register',
]);

function getClientIp(req) {
  const xff = req.headers['x-forwarded-for'];
  if (typeof xff === 'string' && xff.trim()) {
    return xff.split(',')[0].trim();
  }
  return req.ip || req.connection?.remoteAddress || 'unknown';
}

function antiBotMiddleware(req, res, next) {
  if (req.method !== 'POST' && req.method !== 'PUT' && req.method !== 'PATCH') {
    return next();
  }

  // Allow internal bot calls
  const internalSecret = req.headers['x-internal-bot-secret'];
  if (internalSecret && internalSecret === INTERNAL_BOT_SECRET) {
    return next();
  }

  // Skip admin, postbacks, and webhook routes
  const fullPath = (req.originalUrl || req.url || '').split('?')[0];
  if (
    fullPath.startsWith('/api/admin') ||
    fullPath.startsWith('/api/ads/postback') ||
    fullPath.startsWith('/api/postback') ||
    fullPath.startsWith('/mads-reward') ||
    fullPath.startsWith('/api/mads-reward') ||
    fullPath.startsWith('/bot-webhook')
  ) {
    return next();
  }

  // 1. Block non-browser / script User-Agents
  const ua = String(req.headers['user-agent'] || '').trim();
  if (!ua || SCRIPT_UA_REGEX.test(ua) || (!ua.includes('Mozilla/') && !ua.includes('Telegram'))) {
    return res.status(403).json({
      error: 'Automated scripts are not allowed. Please open Tasky inside Telegram (@TaskyAppbot).'
    });
  }

  // 2. Multi-account IP clustering guard on sensitive endpoints
  if (SENSITIVE_PATHS.has(fullPath)) {
    const tid = req.body?.telegram_id ? String(req.body.telegram_id).trim() : null;
    const ip = getClientIp(req);
    if (tid && ip && ip !== 'unknown' && ip !== '127.0.0.1' && ip !== '::1' && ip !== '::ffff:127.0.0.1') {
      const now = Date.now();
      let accMap = ipAccountsMap.get(ip);
      if (!accMap) {
        accMap = new Map();
        ipAccountsMap.set(ip, accMap);
      }

      // Prune expired entries for this IP
      for (const [k, ts] of accMap.entries()) {
        if (now - ts > IP_WINDOW_MS) accMap.delete(k);
      }

      if (!accMap.has(tid) && accMap.size >= MAX_ACCOUNTS_PER_IP) {
        return res.status(429).json({
          error: 'Too many accounts from this network. Please use your own device and connection.'
        });
      }
      accMap.set(tid, now);

      // Periodic global cleanup
      if (ipAccountsMap.size > 5000) {
        for (const [kIp, m] of ipAccountsMap.entries()) {
          for (const [kTid, ts] of m.entries()) {
            if (now - ts > IP_WINDOW_MS) m.delete(kTid);
          }
          if (m.size === 0) ipAccountsMap.delete(kIp);
        }
      }
    }
  }

  next();
}

module.exports = { antiBotMiddleware, getClientIp };
