const fs = require('fs');
const path = require('path');
const { pool } = require('../db');
const { Resvg } = require('@resvg/resvg-js');

/**
 * Masks a Telegram ID for privacy (e.g., 8433403003 -> 8433***003)
 */
function maskTelegramId(id) {
  if (!id) return '';
  const s = String(id);
  if (s.length <= 4) return s;
  return `${s.slice(0, 4)}***${s.slice(-3)}`;
}

/**
 * Masks a Wallet address for clean display (e.g., UQD1_Wj...FxM8)
 */
function maskWallet(wallet) {
  if (!wallet) return 'N/A';
  if (wallet.length <= 12) return wallet;
  return `${wallet.slice(0, 8)}...${wallet.slice(-6)}`;
}

/**
 * Formats a clean Tonviewer / Blockchain explorer link from a tx_hash
 */
function getExplorerLink(txHash) {
  if (!txHash) return null;
  let clean = String(txHash).trim();
  clean = clean.replace(/^['"<\[(]+|['">\])]+$/g, '').trim();
  if (!clean) return null;
  if (clean.startsWith('http://') || clean.startsWith('https://')) {
    return clean;
  }
  // Auto-pad leading zero if transaction hash was copied with 63 hex characters instead of 64
  if (/^[0-9a-fA-F]{63}$/.test(clean)) {
    clean = '0' + clean;
  }
  return `https://tonviewer.com/transaction/${clean}`;
}

/**
 * Fetches the dynamic OpenGraph transfer image card URL from Tonviewer for a transaction link
 */
async function fetchTonviewerOgImage(explorerLink) {
  if (!explorerLink || !explorerLink.includes('tonviewer.com')) return null;
  try {
    const res = await fetch(explorerLink, {
      headers: { 'User-Agent': 'TelegramBot (like TwitterBot)' },
      signal: AbortSignal.timeout(4500)
    });
    if (!res.ok) return null;
    const html = await res.text();
    const match = html.match(/property=["']og:image["'][^>]+content=["']([^"']+)["']/i) || html.match(/content=["']([^"']+)["'][^>]+property=["']og:image["']/i);
    if (match && match[1]) {
      return match[1];
    }
  } catch (e) {}
  return null;
}

function escapeXml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function getCurrencyTheme(token) {
  const t = String(token || 'GRAM').toUpperCase();
  if (t.includes('DOGS')) {
    return {
      label: 'DOGS PAYOUT',
      badge: 'DOGS',
      subtitle: 'DOGS Jetton Transfer on TON',
      c1: '#fde047',
      c2: '#f59e0b',
      accent: '#fbbf24',
      glow1: '#f59e0b',
      glow2: '#ea580c',
    };
  }
  if (t.includes('TASKY')) {
    return {
      label: 'TASKY PAYOUT',
      badge: 'TASKY',
      subtitle: 'Tasky Ecosystem Reward',
      c1: '#c084fc',
      c2: '#6366f1',
      accent: '#a78bfa',
      glow1: '#a855f7',
      glow2: '#6366f1',
    };
  }
  if (t.includes('USDT') || t.includes('TON')) {
    return {
      label: `${t} PAYOUT`,
      badge: t,
      subtitle: `${t} Transfer on TON Network`,
      c1: '#6ee7b7',
      c2: '#10b981',
      accent: '#34d399',
      glow1: '#10b981',
      glow2: '#059669',
    };
  }
  return {
    label: `${t} PAYOUT`,
    badge: t,
    subtitle: 'GRAM Jetton Transfer on TON',
    c1: '#00f2fe',
    c2: '#4facfe',
    accent: '#38bdf8',
    glow1: '#00f2fe',
    glow2: '#6366f1',
  };
}

/**
 * Dynamically generates a minimalistic luxury PNG payout banner with a custom vector Tasky puppy emblem
 */
function generatePayoutCardPngBuffer({ amount, token, recipient, wallet, type, dateStr }) {
  const tokenUpper = String(token || 'GRAM').toUpperCase();
  const theme = getCurrencyTheme(tokenUpper);
  const amountText = escapeXml(`+${amount} ${tokenUpper}`);
  const truncatedWallet = escapeXml(wallet ? (wallet.length > 20 ? `${wallet.slice(0, 8)}···${wallet.slice(-6)}` : wallet) : 'N/A');
  const rawRecipient = (recipient && recipient !== '@unknown' && recipient !== 'unknown') ? recipient : 'Verified Member';
  const cleanRecipient = escapeXml(rawRecipient.length > 22 ? `${rawRecipient.slice(0, 20)}..` : rawRecipient);
  const cleanType = escapeXml((type || `${tokenUpper} Payout`).slice(0, 30));
  const cleanDate = escapeXml(dateStr || '');

  const svg = `
  <svg width="900" height="470" viewBox="0 0 900 470" xmlns="http://www.w3.org/2000/svg">
    <defs>
      <linearGradient id="bgLux" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stop-color="#05070c"/>
        <stop offset="55%" stop-color="#0b101b"/>
        <stop offset="100%" stop-color="#06080f"/>
      </linearGradient>

      <linearGradient id="goldBorder" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stop-color="${theme.accent}" stop-opacity="0.7"/>
        <stop offset="45%" stop-color="#ffffff" stop-opacity="0.12"/>
        <stop offset="100%" stop-color="${theme.c2}" stop-opacity="0.55"/>
      </linearGradient>

      <linearGradient id="amountGrad" x1="0%" y1="0%" x2="100%" y2="0%">
        <stop offset="0%" stop-color="#ffffff"/>
        <stop offset="35%" stop-color="${theme.c1}"/>
        <stop offset="100%" stop-color="${theme.c2}"/>
      </linearGradient>

      <linearGradient id="cardGlass" x1="0%" y1="0%" x2="0%" y2="100%">
        <stop offset="0%" stop-color="#ffffff" stop-opacity="0.045"/>
        <stop offset="100%" stop-color="#ffffff" stop-opacity="0.015"/>
      </linearGradient>

      <radialGradient id="spotGlow" cx="78%" cy="42%" r="48%">
        <stop offset="0%" stop-color="${theme.glow1}" stop-opacity="0.20"/>
        <stop offset="60%" stop-color="${theme.glow2}" stop-opacity="0.06"/>
        <stop offset="100%" stop-color="#05070c" stop-opacity="0"/>
      </radialGradient>

      <radialGradient id="leftGlow" cx="15%" cy="20%" r="45%">
        <stop offset="0%" stop-color="${theme.accent}" stop-opacity="0.12"/>
        <stop offset="100%" stop-color="#05070c" stop-opacity="0"/>
      </radialGradient>
    </defs>

    <!-- Base Obsidian Canvas -->
    <rect width="900" height="470" rx="24" fill="url(#bgLux)"/>
    <rect width="900" height="470" rx="24" fill="url(#spotGlow)"/>
    <rect width="900" height="470" rx="24" fill="url(#leftGlow)"/>

    <!-- Subtle Luxury Grid Lines -->
    <line x1="0" y1="96" x2="900" y2="96" stroke="#ffffff" stroke-opacity="0.06" stroke-width="1"/>
    <line x1="0" y1="322" x2="900" y2="322" stroke="#ffffff" stroke-opacity="0.06" stroke-width="1"/>

    <!-- Minimalist Outer Metallic Frame -->
    <rect x="1.5" y="1.5" width="897" height="467" rx="23" fill="none" stroke="url(#goldBorder)" stroke-width="2"/>

    <!-- Subtle Watermark Tasky Puppy Crest (Right Side) -->
    <g transform="translate(650, 118) scale(1.7)" opacity="0.085">
      <!-- Floppy Ears -->
      <path d="M22 36 C8 38, 4 64, 16 74 C24 78, 30 62, 30 46 Z" fill="${theme.accent}"/>
      <path d="M98 36 C112 38, 116 64, 104 74 C96 78, 90 62, 90 46 Z" fill="${theme.accent}"/>
      <!-- Head -->
      <ellipse cx="60" cy="54" rx="34" ry="30" fill="#ffffff"/>
      <!-- Spotty Eye Patch -->
      <ellipse cx="44" cy="48" rx="11" ry="12" fill="${theme.accent}"/>
      <!-- Eyes & Nose -->
      <circle cx="44" cy="48" r="4.5" fill="#05070c"/>
      <circle cx="75" cy="48" r="4.5" fill="#05070c"/>
      <ellipse cx="60" cy="61" rx="7" ry="5" fill="#05070c"/>
      <path d="M53 69 Q60 75 67 69" fill="none" stroke="#05070c" stroke-width="3" stroke-linecap="round"/>
    </g>

    <!-- Header Row -->
    <g transform="translate(40, 28)">
      <!-- Mini Vector Tasky Puppy Badge -->
      <rect width="42" height="42" rx="13" fill="url(#cardGlass)" stroke="${theme.accent}" stroke-opacity="0.55" stroke-width="1.2"/>
      <g transform="translate(6, 6) scale(0.25)">
        <path d="M22 36 C8 38, 4 64, 16 74 C24 78, 30 62, 30 46 Z" fill="${theme.accent}"/>
        <path d="M98 36 C112 38, 116 64, 104 74 C96 78, 90 62, 90 46 Z" fill="${theme.accent}"/>
        <ellipse cx="60" cy="54" rx="34" ry="30" fill="#f8fafc"/>
        <ellipse cx="44" cy="48" rx="11" ry="12" fill="${theme.accent}"/>
        <circle cx="44" cy="48" r="4.5" fill="#05070c"/>
        <circle cx="75" cy="48" r="4.5" fill="#05070c"/>
        <ellipse cx="60" cy="61" rx="7" ry="5" fill="#05070c"/>
      </g>

      <text x="56" y="18" font-family="Segoe UI, Roboto, Helvetica, Arial, sans-serif" font-size="16" font-weight="800" fill="#f8fafc" letter-spacing="1.2">TASKY</text>
      <text x="56" y="36" font-family="Segoe UI, Roboto, Helvetica, Arial, sans-serif" font-size="11" font-weight="700" fill="${theme.accent}" letter-spacing="2.2">${escapeXml(theme.label)}</text>

      <!-- Verified Status Pill (Properly sized, zero overflow) -->
      <g transform="translate(626, 4)">
        <rect width="194" height="34" rx="17" fill="#064e3b" fill-opacity="0.45" stroke="#10b981" stroke-opacity="0.7" stroke-width="1.2"/>
        <circle cx="20" cy="17" r="4.5" fill="#34d399"/>
        <text x="34" y="21" font-family="Segoe UI, Roboto, Helvetica, Arial, sans-serif" font-size="11.5" font-weight="800" fill="#6ee7b7" letter-spacing="0.8">VERIFIED ON-CHAIN</text>
      </g>
    </g>

    <!-- Center Luxury Hero Section -->
    <g transform="translate(40, 124)">
      <text x="0" y="16" font-family="Segoe UI, Roboto, Helvetica, Arial, sans-serif" font-size="11.5" font-weight="700" fill="#64748b" letter-spacing="2.6">CONFIRMED ${escapeXml(theme.badge)} SETTLEMENT</text>
      <text x="0" y="92" font-family="Segoe UI, Roboto, Helvetica, Arial, sans-serif" font-size="68" font-weight="900" fill="url(#amountGrad)" letter-spacing="-1">${amountText}</text>

      <!-- Currency Pill -->
      <g transform="translate(0, 118)">
        <rect width="255" height="30" rx="15" fill="url(#cardGlass)" stroke="${theme.accent}" stroke-opacity="0.35" stroke-width="1"/>
        <circle cx="16" cy="15" r="4" fill="${theme.accent}"/>
        <text x="28" y="19" font-family="Segoe UI, Roboto, Helvetica, Arial, sans-serif" font-size="11.5" font-weight="700" fill="#cbd5e1" letter-spacing="0.5">${escapeXml(theme.subtitle)}</text>
      </g>
    </g>

    <!-- Bottom Luxury Metadata Strip -->
    <g transform="translate(40, 344)">
      <rect width="820" height="78" rx="16" fill="url(#cardGlass)" stroke="#ffffff" stroke-opacity="0.08" stroke-width="1"/>

      <!-- Col 1: Recipient -->
      <text x="24" y="28" font-family="Segoe UI, Roboto, Helvetica, Arial, sans-serif" font-size="10.5" font-weight="700" fill="#64748b" letter-spacing="1.6">RECIPIENT</text>
      <text x="24" y="54" font-family="Segoe UI, Roboto, Helvetica, Arial, sans-serif" font-size="16" font-weight="800" fill="#f8fafc">${cleanRecipient}</text>

      <line x1="230" y1="16" x2="230" y2="62" stroke="#ffffff" stroke-opacity="0.08" stroke-width="1"/>

      <!-- Col 2: Wallet -->
      <text x="252" y="28" font-family="Segoe UI, Roboto, Helvetica, Arial, sans-serif" font-size="10.5" font-weight="700" fill="#64748b" letter-spacing="1.6">TON WALLET</text>
      <text x="252" y="54" font-family="Consolas, monospace" font-size="15" font-weight="700" fill="${theme.accent}">${truncatedWallet}</text>

      <line x1="495" y1="16" x2="495" y2="62" stroke="#ffffff" stroke-opacity="0.08" stroke-width="1"/>

      <!-- Col 3: Campaign & Time -->
      <text x="518" y="28" font-family="Segoe UI, Roboto, Helvetica, Arial, sans-serif" font-size="10.5" font-weight="700" fill="#64748b" letter-spacing="1.6">${cleanType.toUpperCase()}</text>
      <text x="518" y="54" font-family="Segoe UI, Roboto, Helvetica, Arial, sans-serif" font-size="13.5" font-weight="600" fill="#cbd5e1">${cleanDate}</text>
    </g>

    <!-- Footer -->
    <g transform="translate(40, 448)">
      <text x="0" y="0" font-family="Segoe UI, Roboto, Helvetica, Arial, sans-serif" font-size="11" font-weight="600" fill="#475569" letter-spacing="0.8">TASKY AUTOMATED TON PAYOUTS</text>
      <text x="820" y="0" font-family="Segoe UI, Roboto, Helvetica, Arial, sans-serif" font-size="12" font-weight="800" fill="${theme.accent}" text-anchor="end" letter-spacing="0.6">@TaskyAppbot</text>
    </g>
  </svg>
  `;

  const resvg = new Resvg(svg, { fitTo: { mode: 'width', value: 1200 } });
  return resvg.render().asPng();
}

/**
 * Broadcasts a verified payout proof post to the configured Telegram Payout Channel.
 */
async function broadcastPayoutProof(bot, {
  type = 'Daily Quest Reward',
  amount = '0.02',
  token = 'GRAM',
  wallet = '',
  tx_hash = null,
  telegram_id = '',
  username = '',
  first_name = '',
  is_nft = false,
  nft_name = ''
}) {
  try {
    if (!bot || !bot.sendMessage) {
      console.log('[PayoutChannel] Bot instance not available, skipping proof post');
      return { skipped: true, reason: 'bot_unavailable' };
    }

    // 1. Resolve Target Channel
    let channelId = process.env.PAYOUT_CHANNEL_ID || '@TaskyPayouts';
    let channelEnabled = true;

    try {
      const res = await pool.query('SELECT payout_channel_id, payout_channel_enabled FROM withdrawal_settings LIMIT 1');
      if (res.rows.length > 0) {
        if (res.rows[0].payout_channel_id && res.rows[0].payout_channel_id.trim()) {
          channelId = res.rows[0].payout_channel_id.trim();
        }
        if (res.rows[0].payout_channel_enabled === false) {
          channelEnabled = false;
        }
      }
    } catch (dbErr) {
      console.error('[PayoutChannel] DB settings fetch error:', dbErr.message);
    }

    if (!channelEnabled) {
      console.log('[PayoutChannel] Payout channel broadcast is currently disabled in settings');
      return { skipped: true, reason: 'disabled' };
    }

    if (!channelId) {
      channelId = '@TaskyPayouts';
    }

    // Deduplication check: Prevent duplicate posts for the SAME payout (tx_hash + recipient + amount).
    // Allows batched WalletV4 transactions (sharing 1 tx_hash) to post a SEPARATE proof for every paid user.
    global.broadcastedTxHashes = global.broadcastedTxHashes || new Set();
    const cleanHash = tx_hash ? String(tx_hash).trim().toLowerCase() : null;
    const recipientPart = String(telegram_id || '').trim() || String(wallet || '').trim().toLowerCase();
    const cleanHashKey = cleanHash
      ? `${cleanHash}:${recipientPart}:${String(amount || '').trim()}`
      : null;
    if (cleanHashKey && global.broadcastedTxHashes.has(cleanHashKey)) {
      console.log(`[PayoutChannel] 🛑 Skipping duplicate broadcast for payout: ${cleanHashKey}`);
      return { skipped: true, reason: 'duplicate_tx' };
    }
    if (cleanHashKey) {
      global.broadcastedTxHashes.add(cleanHashKey);
      // Keep cache size bounded
      if (global.broadcastedTxHashes.size > 5000) {
        const iter = global.broadcastedTxHashes.values();
        for (let i = 0; i < 1000; i++) global.broadcastedTxHashes.delete(iter.next().value);
      }
    }

    // Auto-detect NFT payout
    const isNftPayout = is_nft || /nft|miner/i.test(type) || !!nft_name;

    // 2. Fetch live user stats (VIP plan, valid referrals, same-currency withdrawal attempts & last payout)
    let validReferrals = 0;
    let activePlanNames = [];
    let withdrawalAttempt = 1;
    let lastWithdrawTs = null;
    let resolvedUsername = username;
    let resolvedFirstName = first_name;

    const tokenUpper = String(token || 'GRAM').toUpperCase();
    const isDogsToken = tokenUpper === 'DOGS';
    const isGramToken = tokenUpper === 'GRAM';

    if (telegram_id) {
      const tidStr = String(telegram_id);
      try {
        let wdQuery;
        if (isDogsToken) {
          wdQuery = pool.query(
            `SELECT COALESCE(processed_at, requested_at) AS ts
             FROM dogs_withdrawals
             WHERE telegram_id::text = $1
               AND status IN ('approved', 'paid', 'completed', 'done', 'sent')
               AND COALESCE(processed_at, requested_at) IS NOT NULL
             ORDER BY ts DESC`,
            [tidStr]
          );
        } else if (isGramToken) {
          wdQuery = pool.query(
            `SELECT COALESCE(processed_at, requested_at) AS ts
             FROM (
               SELECT processed_at, requested_at FROM gram_withdrawals WHERE telegram_id::text = $1 AND status IN ('approved', 'paid', 'completed', 'done', 'sent')
               UNION ALL
               SELECT processed_at, requested_at FROM gram_claims WHERE telegram_id::text = $1 AND status IN ('approved', 'paid', 'completed', 'done', 'sent')
             ) gram_wd
             WHERE COALESCE(processed_at, requested_at) IS NOT NULL
             ORDER BY ts DESC`,
            [tidStr]
          );
        } else {
          wdQuery = pool.query(
            `SELECT COALESCE(processed_at, requested_at) AS ts
             FROM withdrawals
             WHERE telegram_id::text = $1
               AND status IN ('approved', 'paid', 'completed', 'done', 'sent')
               AND COALESCE(processed_at, requested_at) IS NOT NULL
             ORDER BY ts DESC`,
            [tidStr]
          );
        }

        const [uRes, plansRes, wdRes, refRes] = await Promise.all([
          pool.query(
            'SELECT username, first_name, valid_referrals FROM users WHERE telegram_id::text = $1 LIMIT 1',
            [tidStr]
          ),
          pool.query(
            `SELECT plan_name, plan_key
             FROM user_dogs_plans
             WHERE telegram_id::text = $1
               AND status = 'active'
               AND expires_at > NOW()
               AND claims_made < max_claims
             ORDER BY paid_gram DESC NULLS LAST, activated_at DESC`,
            [tidStr]
          ),
          wdQuery,
          pool.query(
            `SELECT GREATEST(
               (SELECT COUNT(DISTINCT dr.referred_telegram_id)::int FROM dogs_referral_rewards dr WHERE dr.referrer_telegram_id::text = $1),
               (SELECT COUNT(DISTINCT r.referred_telegram_id)::int FROM referrals r WHERE r.referrer_telegram_id::text = $1 AND COALESCE(r.reward_paid, FALSE) = TRUE)
             ) AS cnt`,
            [tidStr]
          ),
        ]);

        if (uRes.rows[0]) {
          const userValid = parseInt(uRes.rows[0].valid_referrals || 0, 10) || 0;
          const actualValid = parseInt(refRes.rows[0]?.cnt || 0, 10) || 0;
          validReferrals = Math.max(userValid, actualValid);
          if (!resolvedUsername && uRes.rows[0].username) resolvedUsername = uRes.rows[0].username;
          if (!resolvedFirstName && uRes.rows[0].first_name) resolvedFirstName = uRes.rows[0].first_name;
        }

        if (plansRes.rows.length > 0) {
          activePlanNames = plansRes.rows
            .map((p) => (p.plan_name || p.plan_key || '').replace(/[<>]/g, '').trim())
            .filter(Boolean);
        }

        const wdRows = wdRes.rows || [];
        withdrawalAttempt = Math.max(1, wdRows.length);
        const nowMs = Date.now();
        const prior = wdRows.find((r) => nowMs - new Date(r.ts).getTime() > 60 * 1000);
        if (prior && prior.ts) {
          lastWithdrawTs = new Date(prior.ts);
        }
      } catch (statsErr) {
        console.warn('[PayoutChannel] User stats fetch warning:', statsErr.message);
      }
    }

    // Format User Display (Ultra clean, no clutter)
    let userHandle = '';
    if (resolvedUsername) {
      userHandle = `@${String(resolvedUsername).replace(/^@/, '').replace(/[<>]/g, '')}`;
    } else if (resolvedFirstName) {
      userHandle = String(resolvedFirstName).replace(/[<>]/g, '').trim();
    } else {
      userHandle = 'Member';
    }

    const formatUtcShort = (d) => {
      try {
        return d.toLocaleString('en-GB', {
          day: '2-digit',
          month: 'short',
          year: 'numeric',
          hour: '2-digit',
          minute: '2-digit',
          hour12: false,
          timeZone: 'UTC',
        }) + ' UTC';
      } catch {
        return d.toUTCString().replace('GMT', 'UTC');
      }
    };

    const formatRelativeAgo = (d) => {
      const diffSec = Math.max(0, Math.floor((Date.now() - d.getTime()) / 1000));
      if (diffSec < 60) return 'just now';
      const mins = Math.floor(diffSec / 60);
      if (mins < 60) return `${mins}m ago`;
      const hrs = Math.floor(mins / 60);
      if (hrs < 24) return `${hrs}h ago`;
      const days = Math.floor(hrs / 24);
      return `${days}d ago`;
    };

    const isVip = activePlanNames.length > 0 || isNftPayout;
    const vipStatusText = isNftPayout
      ? `<b>VIP · ${nft_name || 'NFT Miner'}</b>`
      : activePlanNames.length > 0
        ? `<b>VIP · ${activePlanNames[0]}</b>${activePlanNames.length > 1 ? ` (+${activePlanNames.length - 1})` : ''}`
        : 'Standard';
    const vipIcon = isVip ? '👑' : '🏷';

    const nowDate = new Date();
    const dateStr = formatUtcShort(nowDate);
    const payoutMeta = lastWithdrawTs
      ? `<b>#${withdrawalAttempt}</b> · Last: <b>${formatRelativeAgo(lastWithdrawTs)}</b>`
      : `<b>#1</b> (First ${tokenUpper} Payout)`;

    // 3. Format Transaction Explorer Link
    const explorerLink = getExplorerLink(tx_hash);

    // 4. Construct Currency-Matched Message HTML
    const tokenEmoji = isDogsToken ? '🦴' : isGramToken ? '💎' : tokenUpper === 'TASKY' ? '⚡' : '💵';
    const headerTitle = isVip
      ? `✨ ${tokenEmoji} <b>${amount} ${tokenUpper} PAID ON TON</b> ✅`
      : `${tokenEmoji} <b>${amount} ${tokenUpper} PAID ON TON</b> ✅`;

    const messageHtml =
`${headerTitle}
━━━━━━━━━━━━━━━━━━

👤 <b>User:</b> ${userHandle}
${vipIcon} <b>Tier:</b> ${vipStatusText}
👥 <b>Valid Refs:</b> <b>${validReferrals}</b>
📊 <b>${tokenUpper} Payout:</b> ${payoutMeta}
🏦 <b>Wallet:</b> <code>${maskWallet(wallet)}</code>
🕒 <b>Time:</b> ${dateStr}${explorerLink ? `\n\n🔗 <a href="${explorerLink}"><b>Verify on Tonviewer →</b></a>` : ''}`;

    // 5. Build Inline Keyboard (Uses official startapp link that works across all Telegram clients)
    const inline_keyboard = [
      [
        { text: '🚀 Open Tasky & Earn 🦴', url: 'https://t.me/TaskyAppbot?start=open' }
      ]
    ];

    if (explorerLink) {
      inline_keyboard[0].push({ text: '🌐 View on Tonviewer', url: explorerLink });
    } else if (wallet) {
      inline_keyboard[0].push({ text: '🌐 View Wallet', url: `https://tonviewer.com/${wallet}` });
    }

    // 6. Broadcast logic:
    // Option A: If NFT payout, send official NFT banner photo
    const bannerPath = path.join(__dirname, '../public/uploads/nft_banner_official.jpg');
    if (isNftPayout && fs.existsSync(bannerPath)) {
      try {
        const stream = fs.createReadStream(bannerPath);
        const nftResult = await bot.sendPhoto(channelId, stream, {
          caption: messageHtml,
          parse_mode: 'HTML',
          reply_markup: { inline_keyboard }
        });
        console.log(`[PayoutChannel] Successfully posted NFT banner photo to ${channelId} (msg_id: ${nftResult?.message_id})`);
        return { success: true, message_id: nftResult?.message_id };
      } catch (nftErr) {
        console.error(`[PayoutChannel] sendPhoto with NFT banner failed:`, nftErr.message);
      }
    }

    // Option B: Always generate our crisp currency-branded PNG payout card matching the earned token (DOGS / GRAM / TASKY / USDT)
    try {
      const pngBuffer = generatePayoutCardPngBuffer({
        amount,
        token: tokenUpper,
        recipient: username ? `@${username}` : (first_name || 'Member'),
        wallet,
        type,
        dateStr
      });

      const cardResult = await bot.sendPhoto(channelId, pngBuffer, {
        caption: messageHtml,
        parse_mode: 'HTML',
        reply_markup: { inline_keyboard }
      }, {
        filename: `payout-${tokenUpper.toLowerCase()}.png`,
        contentType: 'image/png'
      });

      console.log(`[PayoutChannel] Successfully posted ${tokenUpper} payout card to ${channelId} (msg_id: ${cardResult?.message_id})`);
      return { success: true, message_id: cardResult?.message_id };
    } catch (cardErr) {
      console.error(`[PayoutChannel] sendPhoto with dynamic PNG card failed:`, cardErr.message);
    }

    // Fallback: Send message with link_preview_options
    const textResult = await bot.sendMessage(channelId, messageHtml, {
      parse_mode: 'HTML',
      link_preview_options: explorerLink ? {
        url: explorerLink,
        is_disabled: false,
        prefer_large_media: true,
        show_above_text: false
      } : { is_disabled: false },
      reply_markup: { inline_keyboard }
    });

    console.log(`[PayoutChannel] Successfully posted payout proof text to ${channelId} (msg_id: ${textResult?.message_id})`);
    return { success: true, message_id: textResult?.message_id };
  } catch (err) {
    console.error(`[PayoutChannel] Failed to post payout proof to channel:`, err.message);
    return { error: err.message };
  }
}

/**
 * Resolves payout channel ID & enabled flag from withdrawal_settings.
 */
async function resolvePayoutChannelConfig() {
  let channelId = process.env.PAYOUT_CHANNEL_ID || '@TaskyPayouts';
  let channelEnabled = true;

  try {
    const res = await pool.query('SELECT payout_channel_id, payout_channel_enabled FROM withdrawal_settings LIMIT 1');
    if (res.rows.length > 0) {
      if (res.rows[0].payout_channel_id && res.rows[0].payout_channel_id.trim()) {
        channelId = res.rows[0].payout_channel_id.trim();
      }
      if (res.rows[0].payout_channel_enabled === false) {
        channelEnabled = false;
      }
    }
  } catch (dbErr) {
    console.error('[PayoutChannel] DB settings fetch error:', dbErr.message);
  }

  return { channelId: channelId || '@TaskyPayouts', channelEnabled };
}

/**
 * Generates an inspiring, clean dark-fintech PNG banner (zero emojis in SVG to prevent tofu boxes).
 */
function generatePromoCardPngBuffer({ mode = 'plan', badgeText, headline, subheadline, detailTitle, detailValue, recipient }) {
  const cleanRecipient = (recipient || 'Tasky Member').replace(/[<>&]/g, '').replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, '').trim().slice(0, 28) || 'Tasky Member';
  const cleanHeadline = String(headline || '').replace(/[<>&]/g, '');
  const cleanSub = String(subheadline || '').replace(/[<>&]/g, '');
  const cleanDetailTitle = String(detailTitle || '').replace(/[<>&]/g, '');
  const cleanDetailValue = String(detailValue || '').replace(/[<>&]/g, '');
  const cleanBadge = String(badgeText || '').replace(/[<>&]/g, '');

  const isPlan = mode === 'plan';
  const accentA = isPlan ? '#F59E0B' : '#38BDF8';
  const accentB = isPlan ? '#FDE68A' : '#34D399';
  const badgeBg = isPlan ? '#291D09' : '#0B2239';

  // Crisp inline vector emblem (Gold Crown/Coin for Plans, TON Diamond for Deposits)
  const vectorEmblem = isPlan
    ? `<g transform="translate(56, 134)">
         <circle cx="44" cy="44" r="42" fill="#1F1606" stroke="#F59E0B" stroke-width="2.5"/>
         <circle cx="44" cy="44" r="34" fill="none" stroke="#F59E0B" stroke-opacity="0.3" stroke-width="1"/>
         <path d="M24 54 L28 32 L38 42 L44 28 L50 42 L60 32 L64 54 Z" fill="#FBBF24"/>
         <rect x="24" y="57" width="40" height="5" rx="2.5" fill="#F59E0B"/>
       </g>`
    : `<g transform="translate(56, 134)">
         <circle cx="44" cy="44" r="42" fill="#071B2E" stroke="#38BDF8" stroke-width="2.5"/>
         <circle cx="44" cy="44" r="34" fill="none" stroke="#38BDF8" stroke-opacity="0.3" stroke-width="1"/>
         <polygon points="44,20 65,36 44,68 23,36" fill="none" stroke="#38BDF8" stroke-width="3" stroke-linejoin="round"/>
         <line x1="23" y1="36" x2="65" y2="36" stroke="#38BDF8" stroke-width="2"/>
         <line x1="44" y1="20" x2="44" y2="68" stroke="#38BDF8" stroke-opacity="0.6" stroke-width="1.5"/>
       </g>`;

  const svg = `
  <svg width="800" height="420" viewBox="0 0 800 420" xmlns="http://www.w3.org/2000/svg">
    <defs>
      <linearGradient id="bgGrad" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stop-color="#070B14"/>
        <stop offset="55%" stop-color="#0D1322"/>
        <stop offset="100%" stop-color="#05080F"/>
      </linearGradient>
      <linearGradient id="heroGrad" x1="0%" y1="0%" x2="100%" y2="0%">
        <stop offset="0%" stop-color="${accentA}"/>
        <stop offset="100%" stop-color="${accentB}"/>
      </linearGradient>
      <linearGradient id="frameGrad" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stop-color="${accentA}" stop-opacity="0.55"/>
        <stop offset="100%" stop-color="#1E293B" stop-opacity="0.4"/>
      </linearGradient>
    </defs>

    <rect width="800" height="420" rx="24" fill="url(#bgGrad)"/>
    <rect x="2" y="2" width="796" height="416" rx="22" fill="none" stroke="url(#frameGrad)" stroke-width="2"/>

    <!-- Subtle decorative grid lines -->
    <line x1="0" y1="92" x2="800" y2="92" stroke="#1E293B" stroke-opacity="0.55" stroke-width="1"/>
    <line x1="0" y1="274" x2="800" y2="274" stroke="#1E293B" stroke-opacity="0.55" stroke-width="1"/>

    <!-- Top Header -->
    <g transform="translate(36, 28)">
      <rect width="230" height="36" rx="18" fill="${badgeBg}" stroke="${accentA}" stroke-opacity="0.55" stroke-width="1.2"/>
      <text x="115" y="23" font-family="Segoe UI, Arial, sans-serif" font-size="13" font-weight="800" fill="${accentB}" letter-spacing="1" text-anchor="middle">${cleanBadge}</text>

      <g transform="translate(518, 0)">
        <rect width="210" height="36" rx="18" fill="#064E3B" fill-opacity="0.45" stroke="#10B981" stroke-width="1.2"/>
        <circle cx="22" cy="18" r="4.5" fill="#10B981"/>
        <text x="36" y="23" font-family="Segoe UI, Arial, sans-serif" font-size="12.5" font-weight="700" fill="#6EE7B7" letter-spacing="0.5">VERIFIED ON TON</text>
      </g>
    </g>

    <!-- Main Hero Section -->
    ${vectorEmblem}
    <g transform="translate(172, 134)">
      <text x="0" y="34" font-family="Segoe UI, Arial, sans-serif" font-size="48" font-weight="900" fill="url(#heroGrad)">${cleanHeadline}</text>
      <text x="0" y="72" font-family="Segoe UI, Arial, sans-serif" font-size="18" font-weight="600" fill="#CBD5E1">${cleanSub}</text>
    </g>

    <!-- Bottom Info Cards -->
    <g transform="translate(36, 294)">
      <rect width="352" height="82" rx="14" fill="#0B111E" stroke="#1E293B" stroke-width="1.2"/>
      <text x="20" y="30" font-family="Segoe UI, Arial, sans-serif" font-size="11.5" font-weight="700" fill="#64748B" letter-spacing="1">MEMBER</text>
      <text x="20" y="60" font-family="Segoe UI, Arial, sans-serif" font-size="19" font-weight="800" fill="#F8FAFC">${cleanRecipient}</text>

      <g transform="translate(376, 0)">
        <rect width="352" height="82" rx="14" fill="#0B111E" stroke="#1E293B" stroke-width="1.2"/>
        <text x="20" y="30" font-family="Segoe UI, Arial, sans-serif" font-size="11.5" font-weight="700" fill="#64748B" letter-spacing="1">${cleanDetailTitle}</text>
        <text x="20" y="60" font-family="Segoe UI, Arial, sans-serif" font-size="19" font-weight="800" fill="#34D399">${cleanDetailValue}</text>
      </g>
    </g>

    <!-- Footer -->
    <text x="36" y="402" font-family="Segoe UI, Arial, sans-serif" font-size="12" font-weight="600" fill="#475569">Tasky Automated TON Payouts</text>
    <text x="764" y="402" font-family="Segoe UI, Arial, sans-serif" font-size="12" font-weight="700" fill="${accentA}" text-anchor="end">@TaskyAppbot</text>
  </svg>`;

  const resvg = new Resvg(svg, { fitTo: { mode: 'width', value: 1200 } });
  return resvg.render().asPng();
}

/**
 * Broadcasts a clean, concise DOGS Plan purchase / activation post to @TaskyPayouts.
 */
async function broadcastPlanPurchaseProof(bot, {
  plan_key = 'pro_1500',
  plan_name = 'Pro 1500 Plan',
  daily_dogs = 1500,
  validity_days = 5,
  total_dogs = 7500,
  paid_gram = 0.2,
  payment_method = 'wallet_gram',
  tx_hash = null,
  username = '',
  first_name = '',
  telegram_id = '',
  skipDedup = false,
}) {
  try {
    if (!bot || !bot.sendMessage) return { skipped: true, reason: 'bot_unavailable' };
    const { channelId, channelEnabled } = await resolvePayoutChannelConfig();
    if (!channelEnabled) return { skipped: true, reason: 'disabled' };

    global.broadcastedPlanChannelKeys = global.broadcastedPlanChannelKeys || new Set();
    const dedupKey = tx_hash
      ? `plan_${String(tx_hash).trim().toLowerCase()}`
      : `plan_${plan_key}_${telegram_id}_${new Date().toISOString().slice(0, 13)}`;
    if (!skipDedup && global.broadcastedPlanChannelKeys.has(dedupKey)) {
      return { skipped: true, reason: 'duplicate' };
    }
    global.broadcastedPlanChannelKeys.add(dedupKey);

    const userHandle = username
      ? `@${String(username).replace(/^@/, '')}`
      : ((first_name || '').replace(/[<>]/g, '').trim() || 'Tasky Member');

    const explorerLink = getExplorerLink(tx_hash);
    const isPaid = payment_method === 'wallet_gram' || parseFloat(paid_gram || 0) > 0;
    const displayPlanName = String(plan_name || (isPaid ? 'DOGS Plan' : 'Pup Starter Pack')).trim();
    const displayPlanUpper = displayPlanName.toUpperCase();

    const caption = isPaid
      ? `👑 <b>${displayPlanUpper} UNLOCKED</b>\n\n` +
        `👤 <b>Member:</b> ${userHandle}\n` +
        `🦴 <b>Yield:</b> ${Number(daily_dogs).toLocaleString()} DOGS/day × ${validity_days}d (<b>${Number(total_dogs).toLocaleString()} DOGS</b>)\n` +
        `💎 <b>Paid:</b> ${parseFloat(paid_gram || 0.2)} GRAM · Verified ✅` +
        (explorerLink ? `\n\n🔗 <a href="${explorerLink}">View TX on Tonviewer</a>` : '')
      : `🦴 <b>${displayPlanUpper} UNLOCKED</b>\n\n` +
        `👤 <b>Member:</b> ${userHandle}\n` +
        `🎁 <b>Yield:</b> ${Number(daily_dogs).toLocaleString()} DOGS/day × ${validity_days}d (<b>${Number(total_dogs).toLocaleString()} DOGS</b>)\n` +
        `✅ <b>Unlocked:</b> 10 Valid Refs (Free)`;

    const inline_keyboard = [[
      { text: isPaid ? `👑 Get ${displayPlanName}` : '🦴 Unlock DOGS Plan', url: 'https://t.me/TaskyAppbot?start=open' }
    ]];
    if (explorerLink) {
      inline_keyboard[0].push({ text: '🌐 View TX', url: explorerLink });
    }

    const pngBuffer = generatePromoCardPngBuffer({
      mode: 'plan',
      badgeText: displayPlanUpper,
      headline: `${Number(total_dogs).toLocaleString()} DOGS`,
      subheadline: `+${Number(daily_dogs).toLocaleString()} DOGS/day for ${validity_days} Days`,
      detailTitle: isPaid ? 'PAID ON-CHAIN' : 'UNLOCKED VIA',
      detailValue: isPaid ? `${parseFloat(paid_gram || 0.2)} GRAM` : '10 Valid Refs',
      recipient: userHandle,
    });

    const msgRes = await bot.sendPhoto(channelId, pngBuffer, {
      caption,
      parse_mode: 'HTML',
      reply_markup: { inline_keyboard },
    }, {
      filename: 'dogs-plan.png',
      contentType: 'image/png',
    });

    return { success: true, message_id: msgRes?.message_id };
  } catch (err) {
    console.error('[PayoutChannel] broadcastPlanPurchaseProof error:', err.message);
    return { error: err.message };
  }
}

/**
 * Broadcasts verified GRAM deposits to @TaskyPayouts with clean banner & concise text.
 */
async function broadcastDepositToChannel(bot, {
  amount_gram = 0,
  tx_hash = null,
  username = '',
  first_name = '',
  telegram_id = '',
  skipDedup = false,
}) {
  try {
    if (!bot || !bot.sendMessage) return { skipped: true, reason: 'bot_unavailable' };
    const amt = parseFloat(amount_gram || 0);
    if (!Number.isFinite(amt) || amt < 0.1) return { skipped: true, reason: 'dust_ignored' };

    const { channelId, channelEnabled } = await resolvePayoutChannelConfig();
    if (!channelEnabled) return { skipped: true, reason: 'disabled' };

    global.broadcastedDepositChannelHashes = global.broadcastedDepositChannelHashes || new Set();
    const cleanHash = tx_hash ? String(tx_hash).trim().toLowerCase() : null;
    if (!skipDedup && cleanHash && global.broadcastedDepositChannelHashes.has(cleanHash)) {
      return { skipped: true, reason: 'duplicate_tx' };
    }
    if (cleanHash) global.broadcastedDepositChannelHashes.add(cleanHash);

    const userHandle = username
      ? `@${String(username).replace(/^@/, '')}`
      : ((first_name || '').replace(/[<>]/g, '').trim() || 'Tasky Member');
    const explorerLink = getExplorerLink(tx_hash);

    const caption =
      `💎 <b>+${amt.toFixed(2)} GRAM DEPOSIT CONFIRMED</b>\n\n` +
      `👤 <b>Member:</b> ${userHandle}\n` +
      `⚡ <b>Status:</b> Credited On-Chain ✅` +
      (explorerLink ? `\n\n🔗 <a href="${explorerLink}">View TX on Tonviewer</a>` : '');

    const inline_keyboard = [[
      { text: '🚀 Open Tasky', url: 'https://t.me/TaskyAppbot?start=open' }
    ]];
    if (explorerLink) {
      inline_keyboard[0].push({ text: '🌐 View TX', url: explorerLink });
    }

    const pngBuffer = generatePromoCardPngBuffer({
      mode: 'deposit',
      badgeText: 'TON VAULT DEPOSIT',
      headline: `+${amt.toFixed(2)} GRAM`,
      subheadline: 'Instant On-Chain Vault Credit',
      detailTitle: 'STATUS',
      detailValue: 'Confirmed on TON',
      recipient: userHandle,
    });

    const msgRes = await bot.sendPhoto(channelId, pngBuffer, {
      caption,
      parse_mode: 'HTML',
      reply_markup: { inline_keyboard },
    }, {
      filename: 'gram-deposit.png',
      contentType: 'image/png',
    });

    return { success: true, message_id: msgRes?.message_id };
  } catch (err) {
    console.error('[PayoutChannel] broadcastDepositToChannel error:', err.message);
    return { error: err.message };
  }
}

module.exports = {
  broadcastPayoutProof,
  broadcastPlanPurchaseProof,
  broadcastDepositToChannel,
  maskTelegramId,
  maskWallet,
  getExplorerLink,
  fetchTonviewerOgImage,
  generatePayoutCardPngBuffer
};
