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
      subtitle: 'DOGS Jetton · TON Network',
      canvasBg: '#FFFBF5',
      panelBg: '#FFF3E0',
      panelBorder: '#FDBA74',
      gradA: '#EA580C',
      gradB: '#DB2777',
      accent: '#C2410C',
      pillBg: '#FFEDD5',
      pillText: '#9A3412',
    };
  }
  if (t.includes('TASKY')) {
    return {
      label: 'TASKY PAYOUT',
      badge: 'TASKY',
      subtitle: 'Tasky Ecosystem Reward',
      canvasBg: '#FAF5FF',
      panelBg: '#F3E8FF',
      panelBorder: '#D8B4FE',
      gradA: '#7C3AED',
      gradB: '#EC4899',
      accent: '#6D28D9',
      pillBg: '#EDE9FE',
      pillText: '#5B21B6',
    };
  }
  if (t.includes('USDT') || t.includes('TON')) {
    return {
      label: `${t} PAYOUT`,
      badge: t,
      subtitle: `${t} · TON Network`,
      canvasBg: '#F0FDF9',
      panelBg: '#CCFBF1',
      panelBorder: '#5EEAD4',
      gradA: '#059669',
      gradB: '#0284C7',
      accent: '#047857',
      pillBg: '#D1FAE5',
      pillText: '#065F46',
    };
  }
  return {
    label: `${t} PAYOUT`,
    badge: t,
    subtitle: 'GRAM Jetton · TON Network',
    canvasBg: '#F5F8FF',
    panelBg: '#E0E7FF',
    panelBorder: '#A5B4FC',
    gradA: '#4F46E5',
    gradB: '#06B6D4',
    accent: '#4338CA',
    pillBg: '#E0E7FF',
    pillText: '#3730A3',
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

function formatAccountAge(createdAt) {
  if (!createdAt) return 'Active';
  const diffMs = Math.max(0, Date.now() - new Date(createdAt).getTime());
  const days = Math.floor(diffMs / 86400000);
  if (days < 1) return 'Today';
  if (days < 30) return `${days}d`;
  const months = Math.floor(days / 30);
  if (months < 12) return `${months}mo`;
  const years = Math.floor(months / 12);
  return `${years}y ${months % 12}mo`.replace(' 0mo', '');
}

/**
 * Generates a high-contrast, razor-sharp 860x380 payout card with 3D Tasky Puppy mascot, account age, payout #, & tier styling
 */
function generatePayoutCardPngBuffer({ amount, token, recipient, wallet, type, dateStr, userTier = 'standard', planName = '', accountAge = 'Active', payoutCount = 1 }) {
  const tokenUpper = String(token || 'GRAM').toUpperCase();
  const base = getCurrencyTheme(tokenUpper);

  let p = {
    canvasBg: base.canvasBg,
    panelBorder: base.panelBorder,
    gradA: base.gradA,
    gradB: base.gradB,
    accent: base.accent,
    pillBg: base.pillBg,
    pillText: base.pillText,
    tierBadge: base.label,
    mascotFile: 'puppy-standard.png',
  };

  if (userTier === 'vip_plan') {
    const cleanPlan = (planName || 'VIP PLAN').toUpperCase().slice(0, 20);
    p = {
      canvasBg: '#F8F4FF',
      panelBorder: '#A855F7',
      gradA: '#4F46E5',
      gradB: '#EC4899',
      accent: '#6D28D9',
      pillBg: '#FEF3C7',
      pillText: '#92400E',
      tierBadge: `VIP · ${cleanPlan}`,
      mascotFile: 'puppy-vip-plan.png',
    };
  } else if (userTier === 'depositor') {
    p = {
      canvasBg: '#EFF8FF',
      panelBorder: '#0EA5E9',
      gradA: '#1D4ED8',
      gradB: '#06B6D4',
      accent: '#0369A1',
      pillBg: '#DBEAFE',
      pillText: '#1E40AF',
      tierBadge: 'PRO DEPOSITOR',
      mascotFile: 'puppy-depositor.png',
    };
  }

  const mascotUri = getMascotDataUri(p.mascotFile);
  const amountText = escapeXml(`+${amount} ${tokenUpper}`);
  const truncatedWallet = escapeXml(wallet ? (wallet.length > 20 ? `${wallet.slice(0, 8)}···${wallet.slice(-6)}` : wallet) : 'N/A');
  const rawRecipient = (recipient && recipient !== '@unknown' && recipient !== 'unknown') ? recipient : 'Verified Member';
  const cleanRecipient = escapeXml(rawRecipient.length > 18 ? `${rawRecipient.slice(0, 16)}..` : rawRecipient);
  const cleanType = escapeXml((type || `${tokenUpper} Payout`).slice(0, 26));
  const cleanDate = escapeXml(dateStr || '');
  const cleanTierBadge = escapeXml(p.tierBadge);
  const cleanAge = escapeXml(accountAge || 'Active');
  const cleanPayoutNum = escapeXml(`#${Math.max(1, parseInt(payoutCount || 1, 10))}`);

  const svg = `
  <svg width="860" height="380" viewBox="0 0 860 380" xmlns="http://www.w3.org/2000/svg">
    <defs>
      <linearGradient id="accentGrad" x1="0%" y1="0%" x2="100%" y2="0%">
        <stop offset="0%" stop-color="${p.gradA}"/>
        <stop offset="100%" stop-color="${p.gradB}"/>
      </linearGradient>
      <linearGradient id="amountGrad" x1="0%" y1="0%" x2="100%" y2="0%">
        <stop offset="0%" stop-color="#0F172A"/>
        <stop offset="42%" stop-color="${p.gradA}"/>
        <stop offset="100%" stop-color="${p.gradB}"/>
      </linearGradient>
      <clipPath id="rightPanelClip">
        <rect x="576" y="18" width="266" height="344" rx="22"/>
      </clipPath>
    </defs>

    <!-- High-Contrast Tinted Studio Canvas -->
    <rect width="860" height="380" rx="26" fill="${p.canvasBg}"/>
    <rect x="1.5" y="1.5" width="857" height="377" rx="25" fill="none" stroke="${p.panelBorder}" stroke-width="2.2"/>

    <!-- Top Header Row -->
    <rect x="24" y="20" width="7" height="34" rx="3.5" fill="url(#accentGrad)"/>
    <text x="41" y="34" font-family="Segoe UI, Arial, Liberation Sans, DejaVu Sans, sans-serif" font-size="15" font-weight="900" fill="#0F172A" letter-spacing="0.8">TASKY PAYOUTS</text>
    <text x="41" y="52" font-family="Segoe UI, Arial, Liberation Sans, DejaVu Sans, sans-serif" font-size="11" font-weight="800" fill="${p.accent}" letter-spacing="1.4">${cleanTierBadge}</text>

    <!-- Verified On TON Pill -->
    <g transform="translate(396, 22)">
      <rect width="160" height="30" rx="15" fill="#10B981"/>
      <circle cx="16" cy="15" r="4.5" fill="#FFFFFF"/>
      <text x="28" y="19.5" font-family="Segoe UI, Arial, Liberation Sans, DejaVu Sans, sans-serif" font-size="11" font-weight="900" fill="#FFFFFF" letter-spacing="0.6">VERIFIED ON TON</text>
    </g>

    <!-- Hero Amount Section -->
    <g transform="translate(24, 78)">
      <rect width="194" height="26" rx="13" fill="${p.pillBg}" stroke="${p.panelBorder}" stroke-width="1"/>
      <text x="97" y="17" font-family="Segoe UI, Arial, Liberation Sans, DejaVu Sans, sans-serif" font-size="10.5" font-weight="900" fill="${p.pillText}" letter-spacing="1.2" text-anchor="middle">${escapeXml(base.badge)} SETTLEMENT</text>

      <text x="0" y="90" font-family="Segoe UI, Arial, Liberation Sans, DejaVu Sans, sans-serif" font-size="64" font-weight="900" fill="url(#amountGrad)" letter-spacing="-1.5">${amountText}</text>
      <text x="0" y="118" font-family="Segoe UI, Arial, Liberation Sans, DejaVu Sans, sans-serif" font-size="14.5" font-weight="700" fill="#334155">${escapeXml(base.subtitle)}</text>
    </g>

    <!-- Compact High-Contrast Info Grid (Recipient | Wallet | Age | Payout #) -->
    <g transform="translate(24, 214)">
      <!-- Card 1: Recipient -->
      <rect width="192" height="62" rx="14" fill="#FFFFFF" stroke="#CBD5E1" stroke-width="1.4"/>
      <text x="14" y="22" font-family="Segoe UI, Arial, Liberation Sans, DejaVu Sans, sans-serif" font-size="9.5" font-weight="800" fill="#64748B" letter-spacing="1.2">RECIPIENT</text>
      <text x="14" y="45" font-family="Segoe UI, Arial, Liberation Sans, DejaVu Sans, sans-serif" font-size="15" font-weight="900" fill="#0F172A">${cleanRecipient}</text>

      <!-- Card 2: TON Wallet -->
      <g transform="translate(202, 0)">
        <rect width="200" height="62" rx="14" fill="#FFFFFF" stroke="#CBD5E1" stroke-width="1.4"/>
        <text x="14" y="22" font-family="Segoe UI, Arial, Liberation Sans, DejaVu Sans, sans-serif" font-size="9.5" font-weight="800" fill="#64748B" letter-spacing="1.2">TON WALLET</text>
        <text x="14" y="45" font-family="Consolas, Liberation Mono, monospace" font-size="13.5" font-weight="800" fill="${p.accent}">${truncatedWallet}</text>
      </g>

      <!-- Card 3: Age & Payout # -->
      <g transform="translate(412, 0)">
        <rect width="120" height="62" rx="14" fill="#FFFFFF" stroke="#CBD5E1" stroke-width="1.4"/>
        <text x="14" y="22" font-family="Segoe UI, Arial, Liberation Sans, DejaVu Sans, sans-serif" font-size="9.5" font-weight="800" fill="#64748B" letter-spacing="1">AGE · PAYOUT</text>
        <text x="14" y="45" font-family="Segoe UI, Arial, Liberation Sans, DejaVu Sans, sans-serif" font-size="14.5" font-weight="900" fill="#0F172A">${cleanAge} · <tspan fill="${p.accent}">${cleanPayoutNum}</tspan></text>
      </g>

      <!-- Row 2 Full Strip: Type & Date -->
      <g transform="translate(0, 72)">
        <rect width="532" height="44" rx="12" fill="#FFFFFF" stroke="#CBD5E1" stroke-width="1.4"/>
        <text x="14" y="26.5" font-family="Segoe UI, Arial, Liberation Sans, DejaVu Sans, sans-serif" font-size="12" font-weight="900" fill="${p.accent}">${cleanType}</text>
        <text x="518" y="26.5" font-family="Segoe UI, Arial, Liberation Sans, DejaVu Sans, sans-serif" font-size="12" font-weight="700" fill="#475569" text-anchor="end">${cleanDate}</text>
      </g>
    </g>

    <!-- Footer -->
    <text x="24" y="362" font-family="Segoe UI, Arial, Liberation Sans, DejaVu Sans, sans-serif" font-size="11" font-weight="800" fill="#64748B" letter-spacing="0.4">TASKY AUTOMATED TON PAYOUTS</text>
    <text x="556" y="362" font-family="Segoe UI, Arial, Liberation Sans, DejaVu Sans, sans-serif" font-size="12.5" font-weight="900" fill="${p.accent}" text-anchor="end">@TaskyAppbot</text>

    <!-- Right Showcase Panel with 3D Spotty Puppy -->
    <rect x="576" y="18" width="266" height="344" rx="22" fill="#FFFFFF" stroke="${p.panelBorder}" stroke-width="2"/>
    <rect x="576" y="18" width="266" height="12" rx="6" fill="url(#accentGrad)" clip-path="url(#rightPanelClip)"/>
    ${mascotUri ? `<image href="${mascotUri}" x="580" y="38" width="258" height="258" preserveAspectRatio="xMidYMid meet"/>` : ''}
    <rect x="598" y="308" width="222" height="34" rx="17" fill="url(#accentGrad)"/>
    <text x="709" y="329.5" font-family="Segoe UI, Arial, Liberation Sans, DejaVu Sans, sans-serif" font-size="12" font-weight="900" fill="#FFFFFF" letter-spacing="1" text-anchor="middle">${cleanTierBadge}</text>
  </svg>
  `;

  const resvg = new Resvg(svg, { fitTo: { mode: 'width', value: 1400 } });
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
    let primaryPlanProgress = null;
    let totalDepositedGram = 0;
    let withdrawalAttempt = 1;
    let lastWithdrawTs = null;
    let resolvedUsername = username;
    let resolvedFirstName = first_name;

    const tokenUpper = String(token || 'GRAM').toUpperCase();
    const isDogsToken = tokenUpper === 'DOGS';
    const isGramToken = tokenUpper === 'GRAM';

    let accountAgeLabel = 'Active';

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
            'SELECT username, first_name, valid_referrals, created_at FROM users WHERE telegram_id::text = $1 LIMIT 1',
            [tidStr]
          ),
          pool.query(
            `SELECT plan_name, plan_key, COALESCE(claims_made, 0) AS claims_made, COALESCE(max_claims, 0) AS max_claims, expires_at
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
          accountAgeLabel = formatAccountAge(uRes.rows[0].created_at);
        }

        if (plansRes.rows.length > 0) {
          activePlanNames = plansRes.rows
            .map((p) => (p.plan_name || p.plan_key || '').replace(/[<>]/g, '').trim())
            .filter(Boolean);
          const p0 = plansRes.rows[0];
          const claimedDays = Math.max(0, parseInt(p0.claims_made || 0, 10));
          const totalDays = Math.max(1, parseInt(p0.max_claims || 1, 10));
          const remainingClaims = Math.max(0, totalDays - claimedDays);
          const daysToExpiry = p0.expires_at
            ? Math.max(0, Math.ceil((new Date(p0.expires_at).getTime() - Date.now()) / 86400000))
            : remainingClaims;
          primaryPlanProgress = {
            claimedDays,
            totalDays,
            remainingClaims,
            daysToExpiry,
          };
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

    const planProgressLine = primaryPlanProgress
      ? `\n📅 <b>Plan Progress:</b> <b>${primaryPlanProgress.claimedDays}/${primaryPlanProgress.totalDays} days claimed</b> · <b>${primaryPlanProgress.remainingClaims}d left</b> (exp ${primaryPlanProgress.daysToExpiry}d)`
      : '';

    const messageHtml =
`${headerTitle}
━━━━━━━━━━━━━━━━━━

👤 <b>User:</b> ${userHandle}
${vipIcon} <b>Tier:</b> ${vipStatusText}${planProgressLine}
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
        accountAge: accountAgeLabel,
        payoutCount: withdrawalAttempt,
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
