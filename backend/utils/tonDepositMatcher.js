const { Address } = require('@ton/ton');

const ADMIN_WALLET = process.env.ADMIN_WALLET || 'UQA8f9SLFDfZy3-MbKJrA7cyDX_lea8E4aAm425WKkPVerc6';
const MIN_DEPOSIT_GRAM = 0.005;

/**
 * Normalizes any TON address (UQ..., EQ..., or raw 0:...) to canonical raw format.
 */
function normalizeTonAddress(addr) {
  if (!addr || typeof addr !== 'string') return null;
  const trimmed = addr.trim();
  if (!trimmed) return null;
  try {
    return Address.parse(trimmed).toRawString().toLowerCase();
  } catch {
    return null;
  }
}

const ADMIN_WALLET_RAW = normalizeTonAddress(ADMIN_WALLET);

/**
 * Formats a canonical raw TON address into both bounceable (EQ) and non-bounceable (UQ) forms.
 */
function getAddressVariants(rawAddr) {
  if (!rawAddr) return [];
  try {
    const parsed = Address.parseRaw(rawAddr);
    return [
      rawAddr.toLowerCase(),
      parsed.toString({ bounceable: false, urlSafe: true }),
      parsed.toString({ bounceable: true, urlSafe: true })
    ];
  } catch {
    return [rawAddr.toLowerCase()];
  }
}

/**
 * Strictly extracts a Telegram ID only from valid Tasky deposit memos:
 * - TASKY_<id> or VERIFY_<id>
 * - Or a comment consisting strictly of a 6-15 digit Telegram ID
 */
function extractStrictMemoTelegramId(comment) {
  if (!comment || typeof comment !== 'string') return null;
  const trimmed = comment.trim();
  if (!trimmed) return null;

  const prefixed = trimmed.match(/\b(?:TASKY|VERIFY)_(\d{5,15})\b/i);
  if (prefixed) return prefixed[1];

  const exactNumeric = trimmed.match(/^(\d{6,15})$/);
  if (exactNumeric) return exactNumeric[1];

  return null;
}

/**
 * Validates that a TonAPI action is a confirmed INCOMING native TON or GRAM Jetton transfer TO ADMIN_WALLET.
 * Rejects outgoing transfers from ADMIN_WALLET, self-transfers, failed actions, scam jettons, and dust.
 */
function parseIncomingTonDeposit(action) {
  if (!action) return null;
  if (action.status && action.status !== 'ok') return null;

  if (action.type === 'TonTransfer' && action.TonTransfer) {
    const transfer = action.TonTransfer;
    const recipientRaw = normalizeTonAddress(transfer.recipient?.address || transfer.recipient?.user_friendly);
    const senderRaw = normalizeTonAddress(transfer.sender?.address || transfer.sender?.user_friendly);

    if (!ADMIN_WALLET_RAW || !recipientRaw || recipientRaw !== ADMIN_WALLET_RAW) {
      return null;
    }
    if (senderRaw && senderRaw === ADMIN_WALLET_RAW) {
      return null;
    }

    let depositedGram = 0;
    try {
      const nanoAmount = BigInt(transfer.amount || 0);
      depositedGram = Number(nanoAmount) / 1e9;
    } catch {
      return null;
    }

    if (!Number.isFinite(depositedGram) || depositedGram < MIN_DEPOSIT_GRAM) {
      return null;
    }

    return {
      depositedGram,
      comment: (transfer.comment || '').trim(),
      senderRaw,
      recipientRaw
    };
  }

  if (action.type === 'JettonTransfer' && action.JettonTransfer) {
    const jt = action.JettonTransfer;
    const recipientRaw = normalizeTonAddress(jt.recipient?.address || jt.recipient?.user_friendly);
    const senderRaw = normalizeTonAddress(jt.sender?.address || jt.sender?.user_friendly);

    if (!ADMIN_WALLET_RAW || !recipientRaw || recipientRaw !== ADMIN_WALLET_RAW) {
      return null;
    }
    if (senderRaw && senderRaw === ADMIN_WALLET_RAW) {
      return null;
    }
    if (jt.jetton?.is_scam || jt.jetton?.verification === 'blacklist') {
      return null;
    }
    const sym = String(jt.jetton?.symbol || '').toUpperCase();
    if (sym !== 'GRAM') {
      return null;
    }

    const decimals = Number.isFinite(Number(jt.jetton?.decimals)) ? Number(jt.jetton.decimals) : 9;
    let depositedGram = 0;
    try {
      depositedGram = Number(BigInt(jt.amount || 0)) / Math.pow(10, decimals);
    } catch {
      return null;
    }

    if (!Number.isFinite(depositedGram) || depositedGram < MIN_DEPOSIT_GRAM) {
      return null;
    }

    return {
      depositedGram,
      comment: (jt.comment || '').trim(),
      senderRaw,
      recipientRaw
    };
  }

  return null;
}

function isReservedAppMemo(comment) {
  if (!comment || typeof comment !== 'string') return false;
  return /^(DPLAN_|PROMO_)/i.test(comment.trim());
}

function expandHashVariants(cleanHash) {
  if (!cleanHash || typeof cleanHash !== 'string') return [];
  const trimmed = cleanHash.trim();
  if (!trimmed) return [];
  const variants = new Set([trimmed.toLowerCase()]);
  if (/^[A-Za-z0-9+/_-]{43,44}={0,2}$/.test(trimmed)) {
    try {
      const b64 = trimmed.replace(/-/g, '+').replace(/_/g, '/');
      const hex = Buffer.from(b64, 'base64').toString('hex').toLowerCase();
      if (hex.length === 64) variants.add(hex);
    } catch {}
  }
  if (/^[0-9a-f]{64}$/i.test(trimmed)) {
    try {
      variants.add(Buffer.from(trimmed, 'hex').toString('base64').toLowerCase());
    } catch {}
  }
  return Array.from(variants);
}

function getActionHashes(ev, action) {
  const hashes = new Set();
  const push = (val) => {
    if (!val) return;
    for (const v of expandHashVariants(String(val))) hashes.add(v);
  };
  push(ev?.event_id);
  push(ev?.ext_msg_hash);
  if (Array.isArray(action?.base_transactions)) {
    for (const h of action.base_transactions) push(h);
  }
  return Array.from(hashes);
}

/**
 * Loads ALL already-used on-chain TX hash variants across every payment feature
 * (gram_deposits, dogs_plan_invoices, user_dogs_plans, partner_promotions)
 * so one blockchain payment can NEVER be reused across different features.
 */
async function getAllUsedTxHashes(db) {
  const queries = [
    'SELECT tx_hash FROM gram_deposits WHERE tx_hash IS NOT NULL',
    'SELECT tx_hash FROM dogs_plan_invoices WHERE tx_hash IS NOT NULL',
    'SELECT tx_hash FROM user_dogs_plans WHERE tx_hash IS NOT NULL',
    'SELECT tx_hash FROM partner_promotions WHERE tx_hash IS NOT NULL',
  ];
  const results = await Promise.allSettled(queries.map((q) => db.query(q)));
  const used = new Set();
  for (const r of results) {
    if (r.status === 'fulfilled' && Array.isArray(r.value?.rows)) {
      for (const row of r.value.rows) {
        for (const v of expandHashVariants(String(row.tx_hash || ''))) {
          used.add(v);
        }
      }
    }
  }
  return used;
}

async function isSenderOwnedByOtherUser(db, tidStr, senderRaw) {
  if (!senderRaw) return false;
  const variants = getAddressVariants(senderRaw).map((v) => v.toLowerCase());
  const ownerCheck = await db.query(
    `SELECT telegram_id FROM users
     WHERE telegram_id::text <> $1
       AND (LOWER(COALESCE(wallet_address, '')) = ANY($2::text[])
         OR LOWER(COALESCE(gram_wallet_address, '')) = ANY($2::text[]))
     LIMIT 1`,
    [String(tidStr), variants]
  );
  return ownerCheck.rows.length > 0;
}

module.exports = {
  ADMIN_WALLET,
  ADMIN_WALLET_RAW,
  MIN_DEPOSIT_GRAM,
  normalizeTonAddress,
  getAddressVariants,
  extractStrictMemoTelegramId,
  parseIncomingTonDeposit,
  isReservedAppMemo,
  expandHashVariants,
  getActionHashes,
  getAllUsedTxHashes,
  isSenderOwnedByOtherUser,
};
