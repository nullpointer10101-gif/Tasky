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

/**
 * Dynamically generates a high-DPI crisp PNG payout card image displaying the amount, recipient, and status
 */
function generatePayoutCardPngBuffer({ amount, token, recipient, wallet, type, dateStr }) {
  const amountText = `+${amount} ${token}`;
  const truncatedWallet = wallet ? (wallet.length > 20 ? `${wallet.slice(0, 10)}...${wallet.slice(-8)}` : wallet) : 'N/A';
  const cleanRecipient = (recipient || 'Active Member').replace(/[<>&]/g, '');

  const svg = `
  <svg width="800" height="420" viewBox="0 0 800 420" xmlns="http://www.w3.org/2000/svg">
    <defs>
      <linearGradient id="bgGrad" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stop-color="#0a0f1d"/>
        <stop offset="50%" stop-color="#0f172a"/>
        <stop offset="100%" stop-color="#070a14"/>
      </linearGradient>

      <linearGradient id="amountGrad" x1="0%" y1="0%" x2="100%" y2="0%">
        <stop offset="0%" stop-color="#00f2fe"/>
        <stop offset="100%" stop-color="#4facfe"/>
      </linearGradient>

      <linearGradient id="badgeGrad" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stop-color="#1e293b"/>
        <stop offset="100%" stop-color="#0f172a"/>
      </linearGradient>

      <linearGradient id="borderGrad" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stop-color="#38bdf8" stop-opacity="0.6"/>
        <stop offset="50%" stop-color="#1e293b" stop-opacity="0.2"/>
        <stop offset="100%" stop-color="#818cf8" stop-opacity="0.4"/>
      </linearGradient>

      <filter id="glow" x="-20%" y="-20%" width="140%" height="140%">
        <feGaussianBlur stdDeviation="12" result="blur"/>
        <feComposite in="SourceGraphic" in2="blur" operator="over"/>
      </filter>
    </defs>

    <!-- Outer Frame & Background -->
    <rect width="800" height="420" rx="20" fill="url(#bgGrad)"/>
    <rect x="2" y="2" width="796" height="416" rx="18" fill="none" stroke="url(#borderGrad)" stroke-width="2"/>

    <!-- Decorative Glow Accents -->
    <circle cx="120" cy="80" r="140" fill="#00f2fe" opacity="0.08" filter="url(#glow)"/>
    <circle cx="680" cy="340" r="160" fill="#6366f1" opacity="0.08" filter="url(#glow)"/>

    <!-- Header Section -->
    <g transform="translate(30, 40)">
      <!-- Tasky Brand Pill -->
      <rect width="210" height="36" rx="18" fill="url(#badgeGrad)" stroke="#38bdf8" stroke-opacity="0.4" stroke-width="1"/>
      <text x="16" y="23" font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif" font-size="14" font-weight="700" fill="#38bdf8">⚡ TASKY PAYOUT</text>
      <text x="175" y="23" font-size="14">💎</text>

      <!-- Status Pill -->
      <g transform="translate(510, 0)">
        <rect width="230" height="36" rx="18" fill="#065f46" fill-opacity="0.4" stroke="#10b981" stroke-width="1.5"/>
        <circle cx="20" cy="18" r="5" fill="#10b981"/>
        <text x="34" y="23" font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif" font-size="13" font-weight="700" fill="#34d399">VERIFIED ON BLOCKCHAIN</text>
      </g>
    </g>

    <!-- Center Hero Card (Amount Container) -->
    <g transform="translate(30, 95)">
      <rect width="740" height="150" rx="16" fill="url(#badgeGrad)" stroke="#1e293b" stroke-width="1.5"/>
      
      <!-- Label -->
      <text x="370" y="38" font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif" font-size="13" font-weight="600" fill="#94a3b8" letter-spacing="1.5" text-anchor="middle">TOTAL AMOUNT SENT</text>
      
      <!-- Big Amount Text -->
      <text x="370" y="98" font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif" font-size="52" font-weight="900" fill="url(#amountGrad)" text-anchor="middle" filter="url(#glow)">${amountText}</text>
      
      <!-- Subtitle Badge -->
      <text x="370" y="130" font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif" font-size="13" font-weight="500" fill="#38bdf8" text-anchor="middle">Instant TON Blockchain Transfer</text>
    </g>

    <!-- Details Grid -->
    <g transform="translate(30, 265)">
      <!-- Box Left: User & Wallet -->
      <rect width="360" height="100" rx="12" fill="#0f172a" stroke="#1e293b" stroke-width="1"/>
      <text x="20" y="32" font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif" font-size="13" font-weight="500" fill="#64748b">RECIPIENT</text>
      <text x="20" y="54" font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif" font-size="15" font-weight="700" fill="#f8fafc">${cleanRecipient}</text>
      
      <text x="20" y="80" font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif" font-size="13" font-weight="500" fill="#94a3b8">Tonkeeper: <tspan fill="#38bdf8" font-family="monospace">${truncatedWallet}</tspan></text>

      <!-- Box Right: Type & Time -->
      <g transform="translate(380, 0)">
        <rect width="360" height="100" rx="12" fill="#0f172a" stroke="#1e293b" stroke-width="1"/>
        <text x="20" y="32" font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif" font-size="13" font-weight="500" fill="#64748b">REWARD DETAILS</text>
        <text x="20" y="54" font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif" font-size="14" font-weight="700" fill="#f8fafc">${type}</text>
        <text x="20" y="80" font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif" font-size="12" font-weight="500" fill="#64748b">Date: ${dateStr}</text>
      </g>
    </g>

    <!-- Footer Branding -->
    <g transform="translate(30, 388)">
      <text x="0" y="14" font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif" font-size="12" font-weight="600" fill="#475569">Tasky Bot Community • Earn Daily Crypto Rewards</text>
      <text x="740" y="14" font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif" font-size="12" font-weight="700" fill="#38bdf8" text-anchor="end">@TaskyAppbot</text>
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

    // Deduplication check: Prevent duplicate posts for the same transaction hash
    global.broadcastedTxHashes = global.broadcastedTxHashes || new Set();
    const cleanHashKey = tx_hash ? String(tx_hash).trim().toLowerCase() : null;
    if (cleanHashKey && global.broadcastedTxHashes.has(cleanHashKey)) {
      console.log(`[PayoutChannel] 🛑 Skipping duplicate broadcast for tx: ${cleanHashKey}`);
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

    // 2. Format User Display (Ultra clean, no clutter)
    let userHandle = '';
    if (username) {
      userHandle = `@${username.replace(/^@/, '')}`;
    } else if (first_name) {
      userHandle = (first_name || '').replace(/[<>]/g, '').trim();
    } else {
      userHandle = 'Active Member';
    }

    // 3. Format Transaction Explorer Link & Fetch OG Image Card
    const explorerLink = getExplorerLink(tx_hash);
    const ogImageUrl = await fetchTonviewerOgImage(explorerLink);
    console.log('[PayoutChannel] Explorer link:', explorerLink, '| OG Image URL:', ogImageUrl ? 'Found' : 'Not Found');

    const dateStr = new Date().toUTCString().replace('GMT', 'UTC');

    // 4. Construct Clean, High-Dopamine Message HTML
    let messageHtml = '';

    if (isNftPayout) {
      // 🌟 NFT VIP PAYOUT THEME 🚀
      messageHtml = 
`✨ <b>${amount} ${token} VIP PAYOUT SENT!</b> 🚀
━━━━━━━━━━━━━━━━━━━━

👤 <b>VIP Holder:</b> ${userHandle}
💎 <b>NFT Miner:</b> <b>${nft_name || 'NFT Digital Miner'}</b>
🏦 <b>Wallet:</b> <code>${maskWallet(wallet)}</code>
⚡️ <b>Status:</b> <b>Confirmed & Paid on TON Blockchain</b> ✅

${explorerLink ? `🔗 <a href="${explorerLink}"><b>View Transaction on Tonviewer</b></a>` : ''}`;
    } else {
      // 💎 STANDARD VERIFIED PAYOUT THEME 🚀
      messageHtml = 
`💎 <b>${amount} ${token} SENT SUCCESSFULLY!</b> 🚀
━━━━━━━━━━━━━━━━━━━━

👤 <b>User:</b> ${userHandle}
🏷 <b>Reward:</b> ${type}
🏦 <b>Wallet:</b> <code>${maskWallet(wallet)}</code>
⚡️ <b>Status:</b> <b>Confirmed & Paid on TON Blockchain</b> ✅

${explorerLink ? `🔗 <a href="${explorerLink}"><b>View Transaction on Tonviewer</b></a>` : ''}`;
    }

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
    // Option A: If Tonviewer OG image card URL is found and NOT generic fallback white logo, send Tonviewer card photo
    if (ogImageUrl && !ogImageUrl.includes('og-image.png') && !ogImageUrl.includes('assets/images')) {
      try {
        const photoResult = await bot.sendPhoto(channelId, ogImageUrl, {
          caption: messageHtml,
          parse_mode: 'HTML',
          reply_markup: { inline_keyboard }
        });
        console.log(`[PayoutChannel] Successfully posted Tonviewer transaction photo card to ${channelId} (msg_id: ${photoResult?.message_id})`);
        return { success: true, message_id: photoResult?.message_id };
      } catch (photoErr) {
        console.error(`[PayoutChannel] sendPhoto with ogImageUrl failed:`, photoErr.message);
      }
    }

    // Option B: If NFT payout, send official NFT banner photo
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

    // Option C: Generate dynamic crisp PNG payout card displaying exact amount (+0.02 GRAM) & recipient details
    try {
      const pngBuffer = generatePayoutCardPngBuffer({
        amount,
        token,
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
        filename: 'payout-proof.png',
        contentType: 'image/png'
      });

      console.log(`[PayoutChannel] Successfully posted custom dynamic amount card to ${channelId} (msg_id: ${cardResult?.message_id})`);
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
 * Generates an inspiring custom PNG card for DOGS Plans & GRAM Deposits.
 */
function generatePromoCardPngBuffer({ badgeText, headline, subheadline, detailTitle, detailValue, recipient, footerTag }) {
  const cleanRecipient = (recipient || 'Tasky Member').replace(/[<>&]/g, '').slice(0, 32);
  const cleanHeadline = String(headline || '').replace(/[<>&]/g, '');
  const cleanSub = String(subheadline || '').replace(/[<>&]/g, '');
  const cleanDetailTitle = String(detailTitle || '').replace(/[<>&]/g, '');
  const cleanDetailValue = String(detailValue || '').replace(/[<>&]/g, '');

  const svg = `
  <svg width="800" height="420" viewBox="0 0 800 420" xmlns="http://www.w3.org/2000/svg">
    <defs>
      <linearGradient id="bgGrad" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stop-color="#110b22"/>
        <stop offset="50%" stop-color="#17122b"/>
        <stop offset="100%" stop-color="#090714"/>
      </linearGradient>
      <linearGradient id="goldGrad" x1="0%" y1="0%" x2="100%" y2="0%">
        <stop offset="0%" stop-color="#fbbf24"/>
        <stop offset="50%" stop-color="#f59e0b"/>
        <stop offset="100%" stop-color="#34d399"/>
      </linearGradient>
      <linearGradient id="borderGold" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stop-color="#fbbf24" stop-opacity="0.7"/>
        <stop offset="100%" stop-color="#34d399" stop-opacity="0.5"/>
      </linearGradient>
    </defs>
    <rect width="800" height="420" rx="22" fill="url(#bgGrad)"/>
    <rect x="2" y="2" width="796" height="416" rx="20" fill="none" stroke="url(#borderGold)" stroke-width="2"/>

    <g transform="translate(32, 36)">
      <rect width="260" height="36" rx="18" fill="#1f1738" stroke="#fbbf24" stroke-opacity="0.5"/>
      <text x="18" y="23" font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif" font-size="13" font-weight="800" fill="#fbbf24">${badgeText}</text>
      <g transform="translate(506, 0)">
        <rect width="230" height="36" rx="18" fill="#065f46" fill-opacity="0.45" stroke="#10b981" stroke-width="1.5"/>
        <circle cx="20" cy="18" r="5" fill="#10b981"/>
        <text x="34" y="23" font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif" font-size="13" font-weight="700" fill="#34d399">LIVE ON @TaskyAppbot</text>
      </g>
    </g>

    <g transform="translate(32, 94)">
      <rect width="736" height="155" rx="18" fill="#181230" stroke="#fbbf24" stroke-opacity="0.25" stroke-width="1.5"/>
      <text x="368" y="42" font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif" font-size="14" font-weight="700" fill="#94a3b8" letter-spacing="1.5" text-anchor="middle">${footerTag}</text>
      <text x="368" y="98" font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif" font-size="44" font-weight="900" fill="url(#goldGrad)" text-anchor="middle">${cleanHeadline}</text>
      <text x="368" y="132" font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif" font-size="14" font-weight="600" fill="#e2e8f0" text-anchor="middle">${cleanSub}</text>
    </g>

    <g transform="translate(32, 268)">
      <rect width="356" height="96" rx="14" fill="#120d26" stroke="#2e2652"/>
      <text x="20" y="34" font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif" font-size="12" font-weight="700" fill="#64748b">MEMBER</text>
      <text x="20" y="64" font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif" font-size="18" font-weight="800" fill="#f8fafc">${cleanRecipient}</text>

      <g transform="translate(380, 0)">
        <rect width="356" height="96" rx="14" fill="#120d26" stroke="#2e2652"/>
        <text x="20" y="34" font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif" font-size="12" font-weight="700" fill="#64748b">${cleanDetailTitle}</text>
        <text x="20" y="64" font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif" font-size="17" font-weight="800" fill="#34d399">${cleanDetailValue}</text>
      </g>
    </g>

    <g transform="translate(32, 390)">
      <text x="0" y="12" font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif" font-size="12" font-weight="600" fill="#64748b">Instant TON Auto-Payouts • Earn Daily DOGS &amp; GRAM</text>
      <text x="736" y="12" font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif" font-size="12" font-weight="700" fill="#fbbf24" text-anchor="end">@TaskyAppbot</text>
    </g>
  </svg>`;

  const resvg = new Resvg(svg, { fitTo: { mode: 'width', value: 1200 } });
  return resvg.render().asPng();
}

/**
 * Broadcasts an inspiring DOGS Plan purchase / activation announcement to @TaskyPayouts.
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

    const caption = isPaid
      ? `👑 <b>PRO ${Number(daily_dogs).toLocaleString()} DOGS PLAN UNLOCKED!</b> 🔥\n` +
        `━━━━━━━━━━━━━━━━━━━━\n\n` +
        `👤 <b>Member:</b> ${userHandle}\n` +
        `📦 <b>Plan:</b> <b>${plan_name}</b>\n` +
        `🦴 <b>Daily Yield:</b> <b>+${Number(daily_dogs).toLocaleString()} DOGS / day</b> × ${validity_days} days (<b>${Number(total_dogs).toLocaleString()} DOGS Total</b>)\n` +
        `💎 <b>Entry Price:</b> Only <b>${parseFloat(paid_gram || 0.2)} GRAM</b> (On-Chain Verified ✅)\n\n` +
        `⚡ <i>Auto-payouts hit your TON wallet straight from Tasky! Unlock your Pro 1500 Plan now inside the app.</i>` +
        (explorerLink ? `\n\n🔗 <a href="${explorerLink}"><b>View TX on Tonviewer</b></a>` : '')
      : `🆓 <b>FREE STARTER 500 DOGS PLAN UNLOCKED!</b> 🦴\n` +
        `━━━━━━━━━━━━━━━━━━━━\n\n` +
        `👤 <b>Member:</b> ${userHandle}\n` +
        `📦 <b>Plan:</b> <b>${plan_name}</b> (10 Valid Refs)\n` +
        `🦴 <b>Daily Yield:</b> <b>+${Number(daily_dogs).toLocaleString()} DOGS / day</b> × ${validity_days} days (<b>${Number(total_dogs).toLocaleString()} DOGS Total</b>)\n\n` +
        `🔥 <i>Invite 10 active friends or unlock the Pro 1500 Plan for just 0.2 GRAM!</i>`;

    const inline_keyboard = [[
      { text: isPaid ? '👑 Unlock Pro 1500 Plan' : '🦴 Get Your DOGS Plan', url: 'https://t.me/TaskyAppbot/app' }
    ]];
    if (explorerLink) {
      inline_keyboard[0].push({ text: '🌐 View on Tonviewer', url: explorerLink });
    }

    const pngBuffer = generatePromoCardPngBuffer({
      badgeText: isPaid ? '👑 DOGS PRO PLAN' : '🦴 STARTER 500 PLAN',
      footerTag: isPaid ? 'ON-CHAIN PLAN ACTIVATED' : 'FREE REFERRAL PLAN UNLOCKED',
      headline: `${Number(total_dogs).toLocaleString()} DOGS`,
      subheadline: `+${Number(daily_dogs).toLocaleString()} DOGS Daily × ${validity_days} Days`,
      detailTitle: isPaid ? 'PAID ON-CHAIN' : 'UNLOCK METHOD',
      detailValue: isPaid ? `${parseFloat(paid_gram || 0.2)} GRAM ✅` : '10 Valid Refs 🎁',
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
 * Broadcasts verified GRAM deposits to @TaskyPayouts to showcase active user trust & plan funding.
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
      `💎 <b>NEW ${amt.toFixed(2)} GRAM DEPOSIT VERIFIED!</b> ⚡\n` +
      `━━━━━━━━━━━━━━━━━━━━\n\n` +
      `👤 <b>Member:</b> ${userHandle}\n` +
      `💰 <b>Deposited:</b> <b>+${amt.toFixed(3)} GRAM</b>\n` +
      `✅ <b>Status:</b> Confirmed on TON Blockchain\n\n` +
      `🚀 <i>Users are funding their Vault &amp; activating <b>DOGS Yield Plans (1,500 DOGS/day)</b>. Join now &amp; start earning!</i>` +
      (explorerLink ? `\n\n🔗 <a href="${explorerLink}"><b>View TX on Tonviewer</b></a>` : '');

    const inline_keyboard = [[
      { text: '💎 Open Tasky & Earn', url: 'https://t.me/TaskyAppbot/app' }
    ]];
    if (explorerLink) {
      inline_keyboard[0].push({ text: '🌐 View on Tonviewer', url: explorerLink });
    }

    const pngBuffer = generatePromoCardPngBuffer({
      badgeText: '💎 TON VAULT DEPOSIT',
      footerTag: 'VERIFIED ON-CHAIN DEPOSIT',
      headline: `+${amt.toFixed(2)} GRAM`,
      subheadline: 'Credited Instantly via TON Auto-Watcher',
      detailTitle: 'BLOCKCHAIN STATUS',
      detailValue: 'Confirmed ✅',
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
