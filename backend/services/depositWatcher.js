/**
 * Automatic Background Deposit Watcher
 * Polls TON API for incoming transfers to the Admin Wallet and credits users automatically.
 */

const https = require('https');
const { pool } = require('../db');
const bot = require('../bot');
const { notifyAdmins } = require('../utils/adminNotify');
const { broadcastDepositToChannel } = require('../utils/payoutChannel');
const { processPendingPlanPayments } = require('../routes/dogsPlans');
const {
  ADMIN_WALLET,
  ADMIN_WALLET_RAW,
  getAddressVariants,
  extractStrictMemoTelegramId,
  parseIncomingTonDeposit,
  isReservedAppMemo,
  expandHashVariants,
  getActionHashes,
  getAllUsedTxHashes,
} = require('../utils/tonDepositMatcher');

function sendAdminBroadcast(message, extraOpts = {}) {
  notifyAdmins(message, extraOpts).catch(() => {});
}

function fetchTonApiEvents(limit = 10) {
  return new Promise((resolve, reject) => {
    const tonApiUrl = `https://tonapi.io/v2/accounts/${encodeURIComponent(ADMIN_WALLET)}/events?limit=${limit}`;
    https.get(tonApiUrl, (res) => {
      let body = '';
      res.on('data', chunk => body += chunk);
      res.on('end', () => {
        try {
          const json = JSON.parse(body);
          resolve(json.events || []);
        } catch (e) {
          reject(e);
        }
      });
    }).on('error', reject);
  });
}

/**
 * Scan recent events and credit all uncredited deposits matching users
 */
async function processIncomingDeposits() {
  try {
    const events = await fetchTonApiEvents(50);
    if (!events || events.length === 0) return { credited: 0 };

    // 1. Fetch ALL already-used transaction hashes across all payment features
    const creditedHashes = await getAllUsedTxHashes(pool);

    let creditedCount = 0;

    for (const ev of events) {
      if (ev.in_progress || ev.is_scam) continue;
      const eventId = ev.event_id;
      if (!eventId || expandHashVariants(eventId).some(v => creditedHashes.has(v))) continue;

      for (const action of (ev.actions || [])) {
        const actionHashes = getActionHashes(ev, action);
        if (actionHashes.some(v => creditedHashes.has(v))) continue;

        const parsed = parseIncomingTonDeposit(action);
        if (!parsed) continue;

        const { depositedGram, comment, senderRaw } = parsed;
        if (isReservedAppMemo(comment)) continue;

        // Try to extract Telegram ID strictly from explicit Tasky deposit memo
        let targetTelegramId = extractStrictMemoTelegramId(comment);

        let userRow = null;
        if (targetTelegramId) {
          const userRes = await pool.query('SELECT telegram_id, username, first_name, gram_balance, balance FROM users WHERE telegram_id = $1', [targetTelegramId]);
          if (userRes.rows.length > 0) {
            userRow = userRes.rows[0];
          }
        }

        // If no memo match, check by normalized sender wallet address (never matching ADMIN_WALLET)
        if (!userRow && !targetTelegramId && senderRaw && senderRaw !== ADMIN_WALLET_RAW) {
          const variants = getAddressVariants(senderRaw).map(v => v.toLowerCase());
          const walletRes = await pool.query(
            `SELECT telegram_id, username, first_name, gram_balance, balance
             FROM users
             WHERE LOWER(COALESCE(gram_wallet_address, '')) = ANY($1::text[])
                OR LOWER(COALESCE(wallet_address, '')) = ANY($1::text[])`,
            [variants]
          );
          if (walletRes.rows.length === 1) {
            userRow = walletRes.rows[0];
            targetTelegramId = userRow.telegram_id;
          }
        }

        if (userRow && targetTelegramId) {
          // Found a valid uncredited incoming deposit for this user! Credit it atomically.
          const client = await pool.connect();
          try {
            await client.query('BEGIN');

            // Check again inside transaction to prevent race condition
            const check = await client.query('SELECT id FROM gram_deposits WHERE tx_hash = $1', [eventId]);
            if (check.rows.length === 0) {
              await client.query(
                `INSERT INTO gram_deposits (telegram_id, amount_gram, tx_hash, auto_verified, status)
                 VALUES ($1, $2, $3, TRUE, 'approved')`,
                [targetTelegramId, depositedGram, eventId]
              );

              const updateRes = await client.query(
                `UPDATE users 
                 SET gram_balance = COALESCE(gram_balance, 0) + $1
                 WHERE telegram_id = $2
                 RETURNING telegram_id, username, first_name, gram_balance, balance`,
                [depositedGram, targetTelegramId]
              );

              await client.query('COMMIT');
              creditedHashes.add(eventId);
              creditedCount++;

              const displayName = userRow.username ? `@${userRow.username}` : (userRow.first_name || targetTelegramId);
              const txHashDisplay = eventId.length > 20 ? `${eventId.substring(0, 10)}...${eventId.substring(eventId.length - 6)}` : eventId;

              console.log(`[DepositWatcher] ✅ Automatically credited +${depositedGram} GRAM to user ${targetTelegramId} (tx: ${txHashDisplay})`);

              sendAdminBroadcast(
                `💰 <b>AUTOMATIC GRAM DEPOSIT VERIFIED!</b>\n\n` +
                `👤 <b>User:</b> ${displayName} (<code>${targetTelegramId}</code>)\n` +
                `💎 <b>Amount Credited:</b> +${depositedGram.toFixed(3)} GRAM\n` +
                `🔗 <b>Tx Hash:</b> <code>${txHashDisplay}</code>\n` +
                `⚡ <b>Verification:</b> TON Blockchain Auto-Watcher\n` +
                `💳 <b>New User Balance:</b> ${parseFloat(updateRes.rows[0]?.gram_balance || 0).toFixed(3)} GRAM`,
                {
                  reply_markup: {
                    inline_keyboard: [[{ text: '🔍 View TX on Tonviewer', url: `https://tonviewer.com/transaction/${eventId}` }]],
                  },
                }
              );

              broadcastDepositToChannel(bot, {
                amount_gram: depositedGram,
                tx_hash: eventId,
                username: userRow.username,
                first_name: userRow.first_name,
                telegram_id: targetTelegramId,
              }).catch(() => {});

              if (bot && !bot.isDummy && typeof bot.sendMessage === 'function') {
                bot.sendMessage(
                  targetTelegramId,
                  `🎉 <b>Deposit Received & Credited!</b>\n\n` +
                  `Your deposit of <b>+${depositedGram.toFixed(3)} GRAM</b> has been automatically verified on the blockchain and added to your Vault balance.`,
                  { parse_mode: 'HTML' }
                ).catch(() => {});
              }
            } else {
              await client.query('ROLLBACK');
            }
          } catch (dbErr) {
            await client.query('ROLLBACK');
            console.error('[DepositWatcher] DB Credit error:', dbErr.message);
          } finally {
            client.release();
          }
        }
      }
    }

    // Automatically activate any paid Pro 1500 DOGS Plan invoices matching DPLAN_ memos
    await processPendingPlanPayments(events);

    return { credited: creditedCount };
  } catch (err) {
    console.error('[DepositWatcher] Error processing deposits:', err.message);
    return { credited: 0, error: err.message };
  }
}

/**
 * Start the continuous deposit watcher
 */
function startDepositWatcher(intervalMs = 60000) {
  console.log(`[DepositWatcher] Starting TON deposit watcher (interval: ${intervalMs / 1000}s)...`);
  
  // Initial run
  setTimeout(() => {
    processIncomingDeposits().catch(err => console.error('[DepositWatcher] Initial scan failed:', err.message));
  }, 3000);

  // Periodic poll
  setInterval(() => {
    processIncomingDeposits().catch(err => console.error('[DepositWatcher] Interval scan failed:', err.message));
  }, intervalMs);
}

module.exports = {
  startDepositWatcher,
  processIncomingDeposits
};
