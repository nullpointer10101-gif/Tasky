require('dotenv').config();

// Global crash protection to keep server always alive
process.on('uncaughtException', (err) => {
  console.error('[CRASH PREVENTION] Uncaught Exception:', err.message, err.stack);
});
process.on('unhandledRejection', (reason, promise) => {
  console.error('[CRASH PREVENTION] Unhandled Rejection:', reason?.message || reason);
});

const express = require('express');
const cors = require('cors');
const compression = require('compression');
const path = require('path');
const { initDB } = require('./db');
const bot = require('./bot');
const { startAutoApproveAI } = require('./autoApproveAI');
const { startMiningJob } = require('./jobs/updateMiningLevels');
const { startFakeLeaderboardJob } = require('./jobs/fakeLeaderboardJob');
const { startDepositWatcher } = require('./services/depositWatcher');
const { startAutoPayoutProcessor } = require('./services/autoPayoutService');
const { startDogsAutoPayoutProcessor } = require('./services/dogsPayoutService');
const { startAutoGramBroadcastService } = require('./services/autoGramBroadcastService');
const { startAutoPromoDropService } = require('./services/autoPromoDropService');
const { startDbMaintenanceService } = require('./services/dbMaintenanceService');

const app = express();

// Maximum Gzip compression for all responses — level 9 saves the most bandwidth
// threshold: 512 ensures even small JSON API responses are compressed
app.use(compression({
  threshold: 128,
  level: 9,
  filter: (req, res) => {
    // Always compress unless the client explicitly opts out
    if (req.headers['x-no-compression']) return false;
    return compression.filter(req, res);
  }
}));

app.use(cors({
  origin: '*',
  allowedHeaders: ['Content-Type', 'Authorization', 'x-admin-password', 'x-telegram-init-data']
}));
app.use(express.json());

// Redirection middleware: Redirect all Admin Panel & Mini App UI traffic on Render to Vercel CDNs
app.use((req, res, next) => {
  if (
    req.path.startsWith('/api') || 
    req.path.startsWith('/uploads') || 
    req.path.startsWith('/health') || 
    req.path === '/bot-webhook' || 
    req.path === '/tonconnect-manifest.json' ||
    req.path === '/mads-reward'
  ) {
    return next();
  }

  if (req.path === '/admin' || req.path.startsWith('/admin/')) {
    return res.redirect(302, 'https://tasky-d81s.vercel.app');
  }

  return res.redirect(302, `https://tasky-v3.vercel.app${req.originalUrl}`);
});

// Long-lived caching headers for static hashed assets (1 year) & no-cache for index.html
// Vite content-hashes filenames so 1yr cache is safe — browser only re-fetches on new deploy
const staticCacheOptions = {
  maxAge: '365d',
  immutable: true,
  etag: true,
  lastModified: true,
  setHeaders: (res, filePath) => {
    if (filePath.endsWith('.html')) {
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
    } else if (filePath.match(/\.(js|css|woff2?|ttf|eot|svg|png|jpg|jpeg|ico|webp)$/)) {
      // Content-hashed assets: cache for 1 year, immutable
      res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    }
  }
};

app.use(express.static(path.join(__dirname, 'public'), staticCacheOptions));

// Deployment Version & Build Status Endpoint
app.get('/api/version', (req, res) => {
  res.json({
    status: 'ok',
    version: '1.0.5',
    deploy_time: '2026-12-19T17:30:00Z',
    message: 'DOGS currency, 7-day check-in, auto-payouts, 1h task auto-approve & daily promo drops active'
  });
});

// In-memory tracker for active users and recent logs
global.onlineUsers = new Map();
global.recentLogs = [];

const mapPathToAction = (path, method) => {
  if (path.includes('/register')) return 'Registered Account';
  if (path.includes('/checkin')) return 'Claimed Daily Check-in';
  if (path.includes('/spin/play')) return 'Played Spin Wheel';
  if (path.includes('/tasks/complete')) return 'Completed a Task';
  if (path.includes('/tasks') && method === 'GET') return 'Viewed Tasks List';
  if (path.includes('/mining/start')) return 'Started Mining Session';
  if (path.includes('/mining/claim')) return 'Claimed Mining Rewards';
  if (path.includes('/wallet/bind')) return 'Bound Wallet Address';
  if (path.includes('/gram/start-watch')) return 'Watching Gram Ad';
  if (path.includes('/gram/watch-ad')) return 'Watched Gram Ad';
  if (path.includes('/gram/claim')) return 'Claimed 0.02 GRAM Bounty';
  if (path.includes('/gram/save-address')) return 'Updated Gram Wallet';
  if (path.includes('/offerwall/claim')) return 'Completed Offerwall Task';
  if (path.includes('/upload')) return 'Uploaded Proof Image';
  return `Visited ${path}`;
};

app.use((req, res, next) => {
  let telegramId = req.body?.telegram_id || req.query?.telegram_id;

  if (!telegramId && req.path) {
    const match = req.path.match(/\/(\d{5,15})\b/);
    if (match) {
      telegramId = match[1];
    }
  }

  if (telegramId) {
    const action = mapPathToAction(req.path, req.method);
    const tidStr = telegramId.toString();

    // Always mark user as online immediately (so they show as active)
    global.onlineUsers.set(tidStr, {
      timestamp: Date.now(),
      lastAction: action
    });

    // Only log the action to recentLogs AFTER the response is sent
    // and only if it was a successful response (2xx). This prevents
    // false "Watched Gram Ad" entries from rate-limited / failed requests.
    res.on('finish', () => {
      const statusCode = res.statusCode;
      if (statusCode >= 200 && statusCode < 300) {
        const entry = {
          telegram_id: tidStr,
          action,
          timestamp: Date.now()
        };
        global.recentLogs.unshift(entry);
        if (global.recentLogs.length > 50) {
          global.recentLogs.pop();
        }
        // Update the lastAction to the confirmed successful action
        global.onlineUsers.set(tidStr, {
          timestamp: Date.now(),
          lastAction: action
        });
      }
    });
  }
  next();
});

// Cleanup old online users every minute
setInterval(() => {
  const now = Date.now();
  for (const [id, data] of global.onlineUsers.entries()) {
    const timestamp = typeof data === 'object' ? data.timestamp : data;
    if (now - timestamp > 5 * 60 * 1000) { // 5 minutes
      global.onlineUsers.delete(id);
    }
  }
}, 60000);

const PORT = process.env.PORT || 3000;

// Health check
app.get('/health', (req, res) => {
  res.json({ status: 'Tasky Bot Backend is running', db: global.dbConnected ? 'connected' : 'disconnected' });
});
app.get('/api/health', (req, res) => {
  res.json({ status: 'Tasky Bot Backend is running', db: global.dbConnected ? 'connected' : 'disconnected' });
});

// TonConnect Manifest (Strictly required for Telegram @wallet, Tonkeeper, MyTonWallet)
app.get('/tonconnect-manifest.json', (req, res) => {
  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.json({
    url: 'https://tasky-v3.vercel.app',
    name: 'TASKY',
    iconUrl: 'https://tasky-v3.vercel.app/assets/tasky-coin-CftrDQ6_.jpg',
    termsOfUseUrl: 'https://tasky-v3.vercel.app',
    privacyPolicyUrl: 'https://tasky-v3.vercel.app'
  });
});

// Global Maintenance Middleware (Skip /api/admin) with 15s in-memory cache
let _lastMaintenanceCheck = 0;
let _cachedMaintenanceActive = false;

app.use(async (req, res, next) => {
  // Skip maintenance check for admin routes AND the bot webhook
  if (req.path.startsWith('/api/admin') || req.path === '/bot-webhook') {
    return next();
  }

  const now = Date.now();
  if (global.dbConnected && now - _lastMaintenanceCheck > 15000) {
    _lastMaintenanceCheck = now;
    try {
      const { pool } = require('./db');
      const { rows } = await pool.query("SELECT value FROM system_settings WHERE key = 'maintenance'");
      _cachedMaintenanceActive = Boolean(rows.length > 0 && rows[0].value && rows[0].value.active);
    } catch (e) {
      console.error('Maintenance check error:', e.message);
    }
  }

  if (_cachedMaintenanceActive) {
    return res.status(503).json({ error: 'MAINTENANCE_MODE', message: 'Tasky is currently under maintenance. We will be back shortly!' });
  }
  next();
});

// Upload Endpoint
const multer = require('multer');
const fs = require('fs');

const uploadsDir = path.join(__dirname, 'public/uploads');
if (!fs.existsSync(uploadsDir)) {
  fs.mkdirSync(uploadsDir, { recursive: true });
}

const storage = multer.diskStorage({
  destination: function (req, file, cb) {
    cb(null, uploadsDir)
  },
  filename: function (req, file, cb) {
    const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1E9)
    cb(null, uniqueSuffix + path.extname(file.originalname))
  }
});
const upload = multer({ storage: storage });

app.post('/api/upload', upload.single('image'), (req, res) => {
  if (!req.file) {
    return res.status(400).json({ error: 'No image uploaded' });
  }
  // If behind a proxy like Railway, host might not be perfectly localhost:3000 but the url is relative enough.
  // Actually let's just return the absolute local or relative path
  const url = `${req.protocol}://${req.get('host')}/uploads/${req.file.filename}`;
  res.json({ success: true, url });
});

// Routes
const { antiBotMiddleware } = require('./utils/antiBot');
app.use('/api', antiBotMiddleware);
app.use('/api/users', require('./routes/users'));
app.use('/api/tasks', require('./routes/tasks'));
app.use('/api/referral', require('./routes/referral'));
app.use('/api/spin', require('./routes/spin'));
app.use('/api/swap', require('./routes/swap'));
app.use('/api/withdrawal', require('./routes/withdrawal'));
app.use('/api/mining', require('./routes/mining'));
app.use('/api/promo', require('./routes/promo'));
app.use('/api/gram', require('./routes/gram'));
app.use('/api/gram-currency', require('./routes/gram_currency'));
app.use('/api/ads/postback', require('./routes/postback'));
app.use('/api/postback', require('./routes/postback'));
app.use('/api/nft', require('./routes/nft'));
app.use('/api/offerwall', require('./routes/offerwall'));
app.use('/api/reactor', require('./routes/reactor'));
app.use('/api/campaign', require('./routes/campaign'));
app.use('/api/admin/campaign', require('./routes/campaign'));
app.use('/api/partner', require('./routes/partner'));
app.use('/api/dogs/plans', require('./routes/dogsPlans'));
app.use('/api/games', require('./routes/games'));
app.use('/api/crash', require('./routes/crash'));
const dogsRoutes = require('./routes/dogs');
app.use('/api/dogs', dogsRoutes.publicRouter);
app.use('/api/admin/dogs', dogsRoutes.adminRouter);
app.use('/api/admin', require('./routes/admin'));
app.use('/mads-reward', require('./routes/mads'));
app.use('/api/mads-reward', require('./routes/mads'));

// Always start Express first — DB failure won't block the UI

app.listen(PORT, '0.0.0.0', () => {
  console.log(`Server is running on 0.0.0.0:${PORT}`);
  console.log(`Test UI: http://localhost:${PORT}/test.html`);
  console.log(`Admin Panel Live: http://localhost:${PORT}/admin`);

  // Ensure Telegram Webhook is deleted asynchronously so it never blocks Render port detection
  if (bot && !bot.isDummy && typeof bot.deleteWebHook === 'function') {
    bot.deleteWebHook({ drop_pending_updates: false })
      .then(() => console.log('✅ Cleared Telegram webhooks — Active Polling Enabled'))
      .catch((e) => console.warn('⚠️ Delete webhook warning:', e.message));
  }
});

// Webhook Fallback Route — ACK immediately and process update if present
app.post('/bot-webhook', (req, res) => {
  res.sendStatus(200);
  if (req.body && req.body.update_id && bot && !bot.isDummy && typeof bot.processUpdate === 'function') {
    try {
      bot.processUpdate(req.body);
    } catch (e) {
      console.error('[Webhook] processUpdate error:', e.message);
    }
  }
});

// Try DB init separately so crash doesn't kill the Express server
global.dbConnected = false;
initDB()
  .then(() => {
    global.dbConnected = true;
    console.log('Database connected and initialized.');
    startAutoApproveAI(); // Auto-approves non-YT pending tasks older than configured delay (default 1 hr)
    startMiningJob();
    startFakeLeaderboardJob();
    // Deposit watcher: check TON API every 5 min (was 60s) to reduce outbound bandwidth
    startDepositWatcher(5 * 60 * 1000);
    startAutoPayoutProcessor();
    startDogsAutoPayoutProcessor();
    startAutoGramBroadcastService();
    startAutoPromoDropService();
    startDbMaintenanceService();
  })
  .catch((err) => {
    console.error('Database connection failed:', err.message);
    console.warn('Server running without DB — API routes will fail until DB is available.');
  });

