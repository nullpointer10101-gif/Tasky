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
      c1: '#F59E0B',
      c2: '#EA580C',
      accent: '#D97706',
      softBg: '#FEF3C7',
      softBorder: '#FCD34D',
      pillText: '#92400E',
    };
  }
  if (t.includes('TASKY')) {
    return {
      label: 'TASKY PAYOUT',
      badge: 'TASKY',
      subtitle: 'Tasky Ecosystem Reward',
      c1: '#8B5CF6',
      c2: '#EC4899',
      accent: '#7C3AED',
      softBg: '#F3E8FF',
      softBorder: '#D8B4FE',
      pillText: '#5B21B6',
    };
  }
  if (t.includes('USDT') || t.includes('TON')) {
    return {
      label: `${t} PAYOUT`,
      badge: t,
      subtitle: `${t} Transfer on TON Network`,
      c1: '#10B981',
      c2: '#0D9488',
      accent: '#059669',
      softBg: '#D1FAE5',
      softBorder: '#6EE7B7',
      pillText: '#065F46',
    };
  }
  return {
    label: `${t} PAYOUT`,
    badge: t,
    subtitle: 'GRAM Jetton Transfer on TON',
    c1: '#0EA5E9',
    c2: '#6366F1',
    accent: '#0284C7',
    softBg: '#E0F2FE',
    softBorder: '#7DD3FC',
    pillText: '#075985',
  };
}

const MASCOT_CACHE = {};
function getMascotDataUri(filename) {
  if (MASCOT_CACHE[filename] !== undefined) return MASCOT_CACHE[filename];
  try {
    const p = path.join(__dirname, '../public/uploads/mascots', filename);
    if (fs.existsSync(p)) {
      MASCOT_CACHE[filename] = `data:image/png;base64,${fs.readFileSync(p).toString('base64')}`;
      return MASCOT_CACHE[filename];
    }
  } catch (_) {}
  MASCOT_CACHE[filename] = null;
  return null;
}

/**
 * Generates a bright, colorful White-Theme PNG payout banner with 3D Tasky Puppy mascots tailored to user tier & currency
 */
function generatePayoutCardPngBuffer({ amount, token, recipient, wallet, type, dateStr, userTier = 'standard', planName = '' }) {
  const tokenUpper = String(token || 'GRAM').toUpperCase();
  const base = getCurrencyTheme(tokenUpper);

  let tierPalette = {
    bannerA: base.c1,
    bannerB: base.c2,
    accent: base.accent,
    softBg: base.softBg,
    softBorder: base.softBorder,
    pillText: base.pillText,
    tierBadge: `${tokenUpper} PAYOUT`,
    mascotFile: userTier === 'vip_plan'
      ? 'puppy-vip-plan.png'
      : userTier === 'depositor'
        ? 'puppy-depositor.png'
        : 'puppy-standard.png',
  };

  if (userTier === 'vip_plan') {
    const cleanPlan = (planName || 'VIP PLAN').toUpperCase().slice(0, 22);
    tierPalette = {
      ...tierPalette,
      bannerA: '#F59E0B',
      bannerB: '#EC4899',
      accent: '#D97706',
      softBg: '#FEF3C7',
      softBorder: '#FBBF24',
      pillText: '#92400E',
      tierBadge: `VIP · ${cleanPlan}`,
    };
  } else if (userTier === 'depositor') {
    tierPalette = {
      ...tierPalette,
      bannerA: '#0284C7',
      bannerB: '#10B981',
      accent: '#0284C7',
      softBg: '#E0F2FE',
      softBorder: '#38BDF8',
      pillText: '#075985',
      tierBadge: 'PRO DEPOSITOR',
    };
  }

  const mascotUri = getMascotDataUri(tierPalette.mascotFile);
  const amountText = escapeXml(`+${amount} ${tokenUpper}`);
  const truncatedWallet = escapeXml(wallet ? (wallet.length > 20 ? `${wallet.slice(0, 8)}···${wallet.slice(-6)}` : wallet) : 'N/A');
  const rawRecipient = (recipient && recipient !== '@unknown' && recipient !== 'unknown') ? recipient : 'Verified Member';
  const cleanRecipient = escapeXml(rawRecipient.length > 22 ? `${rawRecipient.slice(0, 20)}..` : rawRecipient);
  const cleanType = escapeXml((type || `${tokenUpper} Payout`).slice(0, 30));
  const cleanDate = escapeXml(dateStr || '');
  const cleanTierBadge = escapeXml(tierPalette.tierBadge);

  const svg = `
  <svg width="900" height="470" viewBox="0 0 900 470" xmlns="http://www.w3.org/2000/svg">
    <defs>
      <linearGradient id="topRibbon" x1="0%" y1="0%" x2="100%" y2="0%">
        <stop offset="0%" stop-color="${tierPalette.bannerA}"/>
        <stop offset="100%" stop-color="${tierPalette.bannerB}"/>
      </linearGradient>
      <linearGradient id="heroGrad" x1="0%" y1="0%" x2="100%" y2="0%">
        <stop offset="0%" stop-color="#0F172A"/>
        <stop offset="55%" stop-color="${tierPalette.accent}"/>
        <stop offset="100%" stop-color="${tierPalette.bannerB}"/>
      </linearGradient>
      <clipPath id="mascotClip">
        <rect x="612" y="96" width="256" height="232" rx="22"/>
      </clipPath>
    </defs>

    <!-- Pure Crisp White Card Background -->
    <rect width="900" height="470" rx="26" fill="#FFFFFF"/>
    <rect x="1.5" y="1.5" width="897" height="467" rx="25" fill="none" stroke="#E2E8F0" stroke-width="2"/>

    <!-- Top Colorful Header Ribbon -->
    <path d="M0 26 Q0 0 26 0 L874 0 Q900 0 900 26 L900 84 L0 84 Z" fill="url(#topRibbon)"/>
    <circle cx="820" cy="18" r="65" fill="#FFFFFF" opacity="0.14"/>
    <circle cx="750" cy="70" r="40" fill="#FFFFFF" opacity="0.10"/>

    <!-- Header Content -->
    <g transform="translate(36, 18)">
      <rect width="128" height="48" rx="14" fill="#FFFFFF"/>
      <text x="64" y="30" font-family="Segoe UI, Roboto, Helvetica, Arial, sans-serif" font-size="18" font-weight="900" fill="${tierPalette.accent}" text-anchor="middle" letter-spacing="1.2">TASKY</text>

      <text x="146" y="21" font-family="Segoe UI, Roboto, Helvetica, Arial, sans-serif" font-size="18" font-weight="900" fill="#FFFFFF" letter-spacing="0.6">TASKY PAYOUTS</text>
      <text x="146" y="40" font-family="Segoe UI, Roboto, Helvetica, Arial, sans-serif" font-size="11.5" font-weight="800" fill="#FFFFFF" fill-opacity="0.92" letter-spacing="1.3">${cleanTierBadge}</text>

      <!-- Verified White Pill -->
      <g transform="translate(640, 7)">
        <rect width="188" height="34" rx="17" fill="#FFFFFF"/>
        <circle cx="19" cy="17" r="5" fill="#10B981"/>
        <text x="33" y="21.5" font-family="Segoe UI, Roboto, Helvetica, Arial, sans-serif" font-size="11.5" font-weight="800" fill="#065F46" letter-spacing="0.6">VERIFIED ON TON</text>
      </g>
    </g>

    <!-- Studio 3D Tasky Puppy Mascot (Right Side, seamless on #FFFFFF) -->
    ${mascotUri ? `<image href="${mascotUri}" x="614" y="94" width="248" height="248" clip-path="url(#mascotClip)" preserveAspectRatio="xMidYMid meet"/>` : ''}

    <!-- Hero Amount Section -->
    <g transform="translate(40, 122)">
      <rect width="235" height="28" rx="14" fill="${tierPalette.softBg}" stroke="${tierPalette.softBorder}" stroke-width="1.2"/>
      <text x="117.5" y="18" font-family="Segoe UI, Roboto, Helvetica, Arial, sans-serif" font-size="11" font-weight="800" fill="${tierPalette.pillText}" letter-spacing="1.4" text-anchor="middle">${escapeXml(base.badge)} SETTLEMENT</text>

      <text x="0" y="96" font-family="Segoe UI, Roboto, Helvetica, Arial, sans-serif" font-size="66" font-weight="900" fill="url(#heroGrad)" letter-spacing="-1">${amountText}</text>
      <text x="0" y="132" font-family="Segoe UI, Roboto, Helvetica, Arial, sans-serif" font-size="15" font-weight="700" fill="#475569">${escapeXml(base.subtitle)}</text>
    </g>

    <!-- Clean Light Metadata Strip -->
    <g transform="translate(36, 338)">
      <rect width="828" height="80" rx="18" fill="#F8FAFC" stroke="#E2E8F0" stroke-width="1.5"/>

      <text x="24" y="28" font-family="Segoe UI, Roboto, Helvetica, Arial, sans-serif" font-size="10.5" font-weight="800" fill="#64748B" letter-spacing="1.4">RECIPIENT</text>
      <text x="24" y="56" font-family="Segoe UI, Roboto, Helvetica, Arial, sans-serif" font-size="16.5" font-weight="800" fill="#0F172A">${cleanRecipient}</text>

      <line x1="242" y1="18" x2="242" y2="62" stroke="#E2E8F0" stroke-width="1.5"/>

      <text x="266" y="28" font-family="Segoe UI, Roboto, Helvetica, Arial, sans-serif" font-size="10.5" font-weight="800" fill="#64748B" letter-spacing="1.4">TON WALLET</text>
      <text x="266" y="56" font-family="Consolas, monospace" font-size="15" font-weight="700" fill="${tierPalette.accent}">${truncatedWallet}</text>

      <line x1="514" y1="18" x2="514" y2="62" stroke="#E2E8F0" stroke-width="1.5"/>

      <text x="538" y="28" font-family="Segoe UI, Roboto, Helvetica, Arial, sans-serif" font-size="10.5" font-weight="800" fill="#64748B" letter-spacing="1.4">${cleanType.toUpperCase()}</text>
      <text x="538" y="56" font-family="Segoe UI, Roboto, Helvetica, Arial, sans-serif" font-size="14" font-weight="700" fill="#334155">${cleanDate}</text>
    </g>

    <!-- Footer -->
    <g transform="translate(36, 446)">
      <text x="0" y="0" font-family="Segoe UI, Roboto, Helvetica, Arial, sans-serif" font-size="11.5" font-weight="700" fill="#94A3B8" letter-spacing="0.6">TASKY AUTOMATED TON PAYOUTS</text>
      <text x="828" y="0" font-family="Segoe UI, Roboto, Helvetica, Arial, sans-serif" font-size="12.5" font-weight="800" fill="${tierPalette.accent}" text-anchor="end">@TaskyAppbot</text>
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

    // 2. Fetch live user stats (VIP plan, depositor status, valid referrals, same-currency withdrawal attempts & last payout)
    let validReferrals = 0;
    let activePlanNames = [];
    let totalDepositedGram = 0;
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

        const [uRes, plansRes, wdRes, refRes, depRes] = await Promise.all([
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
          pool.query(
            `SELECT COALESCE(SUM(amount_gram), 0) AS total_dep FROM gram_deposits WHERE telegram_id::text = $1 AND status = 'approved'`,
            [tidStr]
          ).catch(() => ({ rows: [{ total_dep: 0 }] })),
        ]);

        totalDepositedGram = parseFloat(depRes.rows[0]?.total_dep || 0);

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

    // Option B: Generate tier-specific white/colorful PNG payout banner (VIP Plan / Depositor / Standard)
    const userTier = activePlanNames.length > 0
      ? 'vip_plan'
      : totalDepositedGram >= 0.1
        ? 'depositor'
        : 'standard';

    try {
      const pngBuffer = generatePayoutCardPngBuffer({
        amount,
        token: tokenUpper,
        recipient: userHandle,
        wallet,
        type,
        dateStr,
        userTier,
        planName: activePlanNames[0] || '',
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
 * Generates a bright, colorful White-Theme PNG banner for Plan Purchases & GRAM Deposits (distinct from withdrawal cards).
 */
function generatePromoCardPngBuffer({ mode = 'plan', badgeText, headline, subheadline, detailTitle, detailValue, recipient }) {
  const cleanRecipient = (recipient || 'Tasky Member').replace(/[<>&]/g, '').replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, '').trim().slice(0, 28) || 'Tasky Member';
  const cleanHeadline = escapeXml(headline || '');
  const cleanSub = escapeXml(subheadline || '');
  const cleanDetailTitle = escapeXml(detailTitle || '');
  const cleanDetailValue = escapeXml(detailValue || '');
  const cleanBadge = escapeXml(badgeText || '');

  const isPlan = mode === 'plan';
  const gradA = isPlan ? '#F97316' : '#0284C7';
  const gradB = isPlan ? '#EC4899' : '#10B981';
  const accent = isPlan ? '#EA580C' : '#0284C7';
  const softBg = isPlan ? '#FFF7ED' : '#ECFEFF';
  const softBorder = isPlan ? '#FDBA74' : '#67E8F9';
  const pillText = isPlan ? '#9A3412' : '#155E75';

  const mascotUri = getMascotDataUri(isPlan ? 'puppy-plan-unlock.png' : 'puppy-depositor.png');

  const svg = `
  <svg width="900" height="470" viewBox="0 0 900 470" xmlns="http://www.w3.org/2000/svg">
    <defs>
      <linearGradient id="ribbonGrad" x1="0%" y1="0%" x2="100%" y2="0%">
        <stop offset="0%" stop-color="${gradA}"/>
        <stop offset="100%" stop-color="${gradB}"/>
      </linearGradient>
      <linearGradient id="heroGrad" x1="0%" y1="0%" x2="100%" y2="0%">
        <stop offset="0%" stop-color="#0F172A"/>
        <stop offset="50%" stop-color="${gradA}"/>
        <stop offset="100%" stop-color="${gradB}"/>
      </linearGradient>
    </defs>

    <rect width="900" height="470" rx="26" fill="#FFFFFF"/>
    <rect x="1.5" y="1.5" width="897" height="467" rx="25" fill="none" stroke="#E2E8F0" stroke-width="2"/>

    <!-- Colorful Top Banner -->
    <path d="M0 26 Q0 0 26 0 L874 0 Q900 0 900 26 L900 84 L0 84 Z" fill="url(#ribbonGrad)"/>
    <circle cx="820" cy="24" r="54" fill="#FFFFFF" opacity="0.14"/>

    <!-- Header -->
    <g transform="translate(36, 22)">
      <rect width="260" height="36" rx="18" fill="#FFFFFF"/>
      <text x="130" y="22.5" font-family="Segoe UI, Arial, sans-serif" font-size="12.5" font-weight="900" fill="${pillText}" letter-spacing="1" text-anchor="middle">${cleanBadge}</text>

      <g transform="translate(636, 0)">
        <rect width="192" height="36" rx="18" fill="#FFFFFF"/>
        <circle cx="20" cy="18" r="4.5" fill="#10B981"/>
        <text x="34" y="22.5" font-family="Segoe UI, Arial, sans-serif" font-size="11.5" font-weight="800" fill="#065F46" letter-spacing="0.5">VERIFIED ON TON</text>
      </g>
    </g>

    <!-- Studio 3D Mascot (Right Side) -->
    ${mascotUri ? `<image href="${mascotUri}" x="612" y="96" width="246" height="246" preserveAspectRatio="xMidYMid meet"/>` : ''}

    <!-- Main Hero Section -->
    <g transform="translate(40, 146)">
      <text x="0" y="42" font-family="Segoe UI, Arial, sans-serif" font-size="56" font-weight="900" fill="url(#heroGrad)">${cleanHeadline}</text>
      <text x="0" y="84" font-family="Segoe UI, Arial, sans-serif" font-size="18" font-weight="700" fill="#475569">${cleanSub}</text>
    </g>

    <!-- Bottom Info Cards -->
    <g transform="translate(36, 326)">
      <rect width="400" height="86" rx="16" fill="#F8FAFC" stroke="#E2E8F0" stroke-width="1.5"/>
      <text x="22" y="30" font-family="Segoe UI, Arial, sans-serif" font-size="11" font-weight="800" fill="#64748B" letter-spacing="1.2">MEMBER</text>
      <text x="22" y="62" font-family="Segoe UI, Arial, sans-serif" font-size="19" font-weight="800" fill="#0F172A">${cleanRecipient}</text>

      <g transform="translate(428, 0)">
        <rect width="400" height="86" rx="16" fill="${softBg}" stroke="${softBorder}" stroke-width="1.5"/>
        <text x="22" y="30" font-family="Segoe UI, Arial, sans-serif" font-size="11" font-weight="800" fill="${pillText}" letter-spacing="1.2">${cleanDetailTitle}</text>
        <text x="22" y="62" font-family="Segoe UI, Arial, sans-serif" font-size="19" font-weight="900" fill="${accent}">${cleanDetailValue}</text>
      </g>
    </g>

    <!-- Footer -->
    <text x="36" y="446" font-family="Segoe UI, Arial, sans-serif" font-size="11.5" font-weight="700" fill="#94A3B8">TASKY AUTOMATED TON PAYOUTS</text>
    <text x="864" y="446" font-family="Segoe UI, Arial, sans-serif" font-size="12.5" font-weight="800" fill="${accent}" text-anchor="end">@TaskyAppbot</text>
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
