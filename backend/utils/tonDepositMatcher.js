const { Address } = require('@ton/ton');

const ADMIN_WALLET = process.env.ADMIN_WALLET || 'UQDAqNQO65I06uJT4oxnfQPAQoE3qnMYYSeXtat_fF-JioNR';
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
 * Validates that a TonAPI action is a confirmed INCOMING native transfer TO ADMIN_WALLET.
 * Rejects outgoing transfers from ADMIN_WALLET, self-transfers, failed actions, and dust.
 */
function parseIncomingTonDeposit(action) {
  if (!action || action.type !== 'TonTransfer' || !action.TonTransfer) return null;
  if (action.status && action.status !== 'ok') return null;

  const transfer = action.TonTransfer;
  const recipientRaw = normalizeTonAddress(transfer.recipient?.address || transfer.recipient?.user_friendly);
  const senderRaw = normalizeTonAddress(transfer.sender?.address || transfer.sender?.user_friendly);

  // Must be strictly INCOMING to ADMIN_WALLET and NOT sent by ADMIN_WALLET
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

module.exports = {
  ADMIN_WALLET,
  ADMIN_WALLET_RAW,
  MIN_DEPOSIT_GRAM,
  normalizeTonAddress,
  getAddressVariants,
  extractStrictMemoTelegramId,
  parseIncomingTonDeposit
};
