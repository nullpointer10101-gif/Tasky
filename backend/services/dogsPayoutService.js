/**
 * DOGS Jetton Treasury & On-Chain Auto-Payout Service (TEP-74 on TON)
 * DOGS Jetton Master: EQCvxJy4eG8hyHBFsZ7eePxrRsUQSFE_jpptRAYBmcG_DOGS (9 decimals)
 */
const { TonClient, WalletContractV4, internal, toNano, fromNano, SendMode } = require('@ton/ton');
const { beginCell, Address } = require('@ton/core');
const { mnemonicToWalletKey } = require('@ton/crypto');
const { pool } = require('../db');
const bot = require('../bot');
const { broadcastPayoutProof } = require('../utils/payoutChannel');

const DOGS_JETTON_MASTER = 'EQCvxJy4eG8hyHBFsZ7eePxrRsUQSFE_jpptRAYBmcG_DOGS';
const DOGS_DECIMALS = 9;
const FALLBACK_ADMIN_WALLET = process.env.ADMIN_WALLET || 'UQA8f9SLFDfZy3-MbKJrA7cyDX_lea8E4aAm425WKkPVerc6';
const TREASURY_MNEMONIC = process.env.TREASURY_MNEMONIC || '';
const IS_MAINNET = process.env.TON_NETWORK !== 'testnet';

let tonClient = null;
function getClient() {
  if (!tonClient) {
    tonClient = new TonClient({
      endpoint: IS_MAINNET
        ? 'https://toncenter.com/api/v2/jsonRPC'
        : 'https://testnet.toncenter.com/api/v2/jsonRPC',
      apiKey: process.env.TONCENTER_API_KEY || undefined,
    });
  }
  return tonClient;
}

const sleep = (ms) => new Promise(r => setTimeout(r, ms));

async function withRetry(fn, maxRetries = 4, delayMs = 1500) {
  for (let i = 0; i < maxRetries; i++) {
    try {
      return await fn();
    } catch (err) {
      const isRateLimit = err?.response?.status === 429 ||
        err?.message?.includes('429') ||
        err?.message?.includes('Ratelimit');
      if (isRateLimit && i < maxRetries - 1) {
        await sleep(delayMs * (i + 1));
      } else {
        throw err;
      }
    }
  }
  return await fn();
}

function normalizeRaw(addr) {
  try {
    return Address.parse(String(addr).trim()).toRawString().toLowerCase();
  } catch {
    return null;
  }
}

const DOGS_MASTER_RAW = normalizeRaw(DOGS_JETTON_MASTER);

let cachedTreasuryWallet = null;
/**
 * Derives the exact WalletV4 friendly address controlled by TREASURY_MNEMONIC
 * (this is the wallet that signs & sends DOGS/TON payouts, and where DOGS must be loaded).
 */
async function getTreasuryWalletAddress() {
  if (cachedTreasuryWallet) return cachedTreasuryWallet;
  if (!TREASURY_MNEMONIC || !TREASURY_MNEMONIC.trim()) {
    return FALLBACK_ADMIN_WALLET;
  }
  try {
    const words = TREASURY_MNEMONIC.trim().split(/\s+/);
    const key = await mnemonicToWalletKey(words);
    const wallet = WalletContractV4.create({ publicKey: key.publicKey, workchain: 0 });
    cachedTreasuryWallet = wallet.address.toString({ bounceable: false, urlSafe: true });
    return cachedTreasuryWallet;
  } catch (err) {
    console.warn('[DogsPayout] Failed to derive treasury wallet address:', err.message);
    return FALLBACK_ADMIN_WALLET;
  }
}

let lastLowDogsAlertTime = 0;
function notifyAdminLowDogsTreasury(message) {
  const now = Date.now();
  if (now - lastLowDogsAlertTime < 4 * 60 * 60 * 1000) return;
  lastLowDogsAlertTime = now;
  const adminId = process.env.ADMIN_TELEGRAM_ID || '8823265955';
  if (bot && !bot.isDummy && typeof bot.sendMessage === 'function' && adminId) {
    bot.sendMessage(adminId, message, { parse_mode: 'HTML' }).catch(() => {});
  }
}

let cachedTreasuryDogsInfo = {
  walletAddress: null,
  jettonWalletAddress: null,
  fetchedAt: 0,
};

async function fetchJsonWithRetry(url, maxRetries = 3, delayMs = 1500) {
  const headers = { Accept: 'application/json' };
  const tonApiKey = process.env.TONAPI_KEY || process.env.TON_API_KEY || '';
  if (tonApiKey) headers.Authorization = `Bearer ${tonApiKey}`;

  let lastErr = null;
  for (let i = 0; i < maxRetries; i++) {
    try {
      const res = await fetch(url, { headers });
      if (res.status === 429 || res.status >= 500) {
        lastErr = new Error(`HTTP ${res.status}`);
        if (i < maxRetries - 1) {
          await sleep(delayMs * (i + 1));
          continue;
        }
      }
      return res;
    } catch (err) {
      lastErr = err;
      if (i < maxRetries - 1) {
        await sleep(delayMs * (i + 1));
      }
    }
  }
  throw lastErr || new Error('Fetch failed');
}

/**
 * Fetches live DOGS Jetton balance, TON gas balance, and treasury jetton wallet address.
 */
async function getTreasuryDogsBalance(walletAddress = null) {
  const targetWallet = walletAddress || await getTreasuryWalletAddress();
  try {
    const [jetRes, accRes] = await Promise.all([
      fetchJsonWithRetry(`https://tonapi.io/v2/accounts/${encodeURIComponent(targetWallet)}/jettons`),
      fetchJsonWithRetry(`https://tonapi.io/v2/accounts/${encodeURIComponent(targetWallet)}`)
    ]);

    let tonBalance = null;
    if (accRes.ok) {
      const accJson = await accRes.json();
      if (accJson?.balance !== undefined) {
        tonBalance = Number(accJson.balance) / 1e9;
      }
    }

    if (!jetRes.ok) {
      return {
        walletAddress: targetWallet,
        tonBalance,
        balance: 0,
        jettonWalletAddress: cachedTreasuryDogsInfo.walletAddress === targetWallet ? cachedTreasuryDogsInfo.jettonWalletAddress : null,
        error: `TonAPI HTTP ${jetRes.status}`
      };
    }

    const json = await jetRes.json();
    const balances = Array.isArray(json?.balances) ? json.balances : [];
    const dogsEntry = balances.find(b => {
      const addrRaw = normalizeRaw(b?.jetton?.address);
      const sym = String(b?.jetton?.symbol || '').toUpperCase();
      return (addrRaw && addrRaw === DOGS_MASTER_RAW) || sym === 'DOGS';
    });

    if (!dogsEntry) {
      return {
        walletAddress: targetWallet,
        tonBalance,
        balance: 0,
        jettonWalletAddress: null,
        masterAddress: DOGS_JETTON_MASTER
      };
    }

    const decimals = Number(dogsEntry.jetton?.decimals ?? DOGS_DECIMALS);
    const balance = parseFloat(dogsEntry.balance || '0') / Math.pow(10, decimals);
    const jettonWalletAddress = dogsEntry.wallet_address?.address || null;
    if (jettonWalletAddress) {
      cachedTreasuryDogsInfo = {
        walletAddress: targetWallet,
        jettonWalletAddress,
        fetchedAt: Date.now(),
      };
    }
    return {
      walletAddress: targetWallet,
      tonBalance,
      balance,
      jettonWalletAddress,
      masterAddress: DOGS_JETTON_MASTER,
      symbol: dogsEntry.jetton?.symbol || 'DOGS',
    };
  } catch (err) {
    console.error('[DogsPayout] getTreasuryDogsBalance error:', err.message);
    return {
      walletAddress: targetWallet,
      tonBalance: null,
      balance: 0,
      jettonWalletAddress: cachedTreasuryDogsInfo.walletAddress === targetWallet ? cachedTreasuryDogsInfo.jettonWalletAddress : null,
      error: err.message
    };
  }
}

/**
 * Serializes on-chain transfers from the shared TREASURY_MNEMONIC wallet across both TON & DOGS to prevent seqno collisions.
 */
function withTreasuryTxLock(fn) {
  global._sharedTreasuryTxQueue = (global._sharedTreasuryTxQueue || Promise.resolve()).then(
    () => fn(),
    () => fn()
  );
  return global._sharedTreasuryTxQueue;
}

const ATTACHED_JETTON_TON = '0.038';
const MIN_GAS_PER_TX = 0.038;
const MIN_GAS_BUFFER = 0.01;
const BATCH_SIZE = 4;
const BATCH_MAX_WAIT_MINUTES = 30;

/**
 * Builds a minimal-gas TEP-74 Jetton transfer body (no forward_ton_amount / comment cell).
 * Skips the extra jetton_notify hop to minimize on-chain gas cost.
 */
function buildMinimalDogsTransferBody(jettonAmount, destAddress, responseAddress) {
  return beginCell()
    .storeUint(0x0f8a7ea5, 32)
    .storeUint(0, 64)
    .storeCoins(jettonAmount)
    .storeAddress(destAddress)
    .storeAddress(responseAddress)
    .storeBit(0)    // no custom_payload
    .storeCoins(0n) // forward_ton_amount = 0 (skip jetton_notify hop)
    .storeBit(0)    // empty inline forward_payload (no comment ref cell)
    .endCell();
}

/**
 * Sends DOGS Jettons on-chain from TREASURY_MNEMONIC via minimal-gas TEP-74 transfer.
 */
async function sendDogsJetton(toAddress, amountDogs) {
  const res = await sendDogsJettonBatch([{ toAddress, amountDogs }]);
  return res;
}

/**
 * Sends up to 4 DOGS Jetton transfers in a SINGLE WalletV4 transaction to share the outer wallet fee.
 * Each item: { toAddress, amountDogs }
 */
async function sendDogsJettonBatch(items) {
  if (!Array.isArray(items) || items.length === 0) {
    return { success: false, error: 'Empty payout batch' };
  }
  if (items.length > 4) {
    return { success: false, error: 'WalletV4 supports at most 4 messages per transaction' };
  }

  return withTreasuryTxLock(async () => {
    try {
      if (!TREASURY_MNEMONIC) {
        return { success: false, error: 'TREASURY_MNEMONIC not configured on server' };
      }

      const mnemonic = TREASURY_MNEMONIC.trim().split(/\s+/);
      const key = await mnemonicToWalletKey(mnemonic);
      const wallet = WalletContractV4.create({ publicKey: key.publicKey, workchain: 0 });
      const treasuryFriendly = wallet.address.toString({ bounceable: false, urlSafe: true });

      const totalDogs = items.reduce((sum, it) => sum + Number(it.amountDogs || 0), 0);
      const treasuryInfo = await getTreasuryDogsBalance(treasuryFriendly);
      if (treasuryInfo.error && !treasuryInfo.jettonWalletAddress) {
        return {
          success: false,
          error: `TonAPI balance check failed for ${treasuryFriendly}: ${treasuryInfo.error}`
        };
      }
      if (!treasuryInfo.jettonWalletAddress) {
        return {
          success: false,
          error: `No DOGS found in Treasury wallet (${treasuryFriendly}). Load DOGS into ${treasuryFriendly} first.`
        };
      }
      if (treasuryInfo.error) {
        console.warn(`[DogsPayout] TonAPI warning (${treasuryInfo.error}) — proceeding with cached jetton wallet ${treasuryInfo.jettonWalletAddress}`);
      } else if (treasuryInfo.balance < totalDogs) {
        return {
          success: false,
          error: `Insufficient DOGS in treasury (${treasuryInfo.balance.toFixed(2)} DOGS in ${treasuryFriendly}, need ${totalDogs} DOGS)`
        };
      }

      const requiredTon = (MIN_GAS_PER_TX * items.length) + MIN_GAS_BUFFER;
      const client = getClient();
      const contract = client.open(wallet);
      const tonBal = parseFloat(fromNano(await withRetry(() => contract.getBalance())));
      if (tonBal < requiredTon) {
        return {
          success: false,
          error: `Treasury TON gas too low (${tonBal.toFixed(4)} TON in ${treasuryFriendly}, need >= ${requiredTon.toFixed(3)} TON for ${items.length} tx)`
        };
      }

      const jettonWalletParsed = Address.parse(treasuryInfo.jettonWalletAddress);
      const messages = items.map((it) => {
        const parsedDest = Address.parse(String(it.toAddress).trim());
        const jettonAmount = BigInt(Math.round(Number(it.amountDogs) * Math.pow(10, DOGS_DECIMALS)));
        const body = buildMinimalDogsTransferBody(jettonAmount, parsedDest, wallet.address);
        return internal({
          to: jettonWalletParsed,
          value: toNano(ATTACHED_JETTON_TON),
          bounce: true,
          body,
        });
      });

      await sleep(800);
      const seqno = await withRetry(() => contract.getSeqno());
      await withRetry(() => contract.sendTransfer({
        secretKey: key.secretKey,
        seqno,
        sendMode: SendMode.PAY_GAS_SEPARATELY | SendMode.IGNORE_ERRORS,
        messages,
      }));

      let confirmed = false;
      for (let i = 0; i < 8; i++) {
        await sleep(3500);
        try {
          const newSeqno = await contract.getSeqno();
          if (newSeqno > seqno) {
            confirmed = true;
            break;
          }
        } catch (_) {}
      }

      let realTxHash = null;
      try {
        await sleep(1500);
        const txs = await withRetry(() => client.getTransactions(wallet.address, { limit: 1 }), 3, 2000);
        if (txs && txs.length > 0) {
          realTxHash = txs[0].hash().toString('hex');
        }
      } catch (_) {}

      return {
        success: true,
        txHash: realTxHash || `dogs_seq_${seqno}_${Date.now()}`,
        confirmed,
        batchSize: items.length,
      };
    } catch (err) {
      console.error('[DogsPayout] sendDogsJettonBatch error:', err.message);
      return { success: false, error: err.message };
    }
  });
}

/**
 * Automatically processes and pays a DOGS campaign withdrawal on-chain when safe.
 */
async function tryAutoPayoutDogs(withdrawalId, dogsAmount, walletAddress, telegramId, isFlagged = false, flagReason = null) {
  global.processingDogsPayouts = global.processingDogsPayouts || new Set();
  const lockKey = `dogs_${withdrawalId}`;
  if (global.processingDogsPayouts.has(lockKey)) return { success: false, skipped: true };
  global.processingDogsPayouts.add(lockKey);

  try {
    if (!TREASURY_MNEMONIC) {
      return { success: false, skipped: true, reason: 'No TREASURY_MNEMONIC' };
    }

    const settingsRes = await pool.query("SELECT value FROM system_settings WHERE key = 'dogs_campaign'");
    const cfg = settingsRes.rows[0]?.value || {};
    if (cfg.active === false || cfg.auto_payout === false) {
      return { success: false, skipped: true, reason: 'DOGS auto_payout disabled' };
    }

    if (isFlagged) {
      console.log(`[DogsAutoPayout] Withdrawal #${withdrawalId} flagged (${flagReason}) — leaving pending for manual review.`);
      return { success: false, skipped: true, reason: 'Flagged for manual review' };
    }

    const lockRes = await pool.query(
      `UPDATE dogs_withdrawals SET status = 'processing' WHERE id = $1 AND status = 'pending' RETURNING *`,
      [withdrawalId]
    );
    if (lockRes.rows.length === 0) {
      return { success: false, skipped: true, reason: 'Not pending' };
    }

    const result = await sendDogsJetton(walletAddress, parseFloat(dogsAmount));
    if (!result.success) {
      await pool.query(`UPDATE dogs_withdrawals SET status = 'pending' WHERE id = $1 AND status = 'processing'`, [withdrawalId]);
      notifyAdminLowDogsTreasury(
        `⚠️ <b>DOGS Auto-Payout Deferred (#${withdrawalId}):</b>\n<code>${result.error}</code>\nRequest remains pending in Admin Panel → 🦴 DOGS Campaign.`
      );
      return { success: false, error: result.error };
    }

    const txHash = result.txHash;
    await pool.query(
      `UPDATE dogs_withdrawals SET status = 'approved', tx_hash = $1, processed_at = NOW() WHERE id = $2`,
      [txHash, withdrawalId]
    );

    const userRes = await pool.query('SELECT username, first_name FROM users WHERE telegram_id = $1', [telegramId]);
    const u = userRes.rows[0] || {};
    const displayName = u.username ? `@${u.username}` : (u.first_name || String(telegramId));
    const txLink = txHash.startsWith('http') ? txHash : `https://tonviewer.com/transaction/${txHash}`;

    if (bot && !bot.isDummy && typeof bot.sendMessage === 'function') {
      bot.sendMessage(
        telegramId,
        `⚡ <b>DOGS Auto-Payout Sent!</b>\n\n` +
        `🦴 <b>Amount:</b> <b>${parseFloat(dogsAmount)} DOGS</b>\n` +
        `🏦 <b>Wallet:</b> <code>${walletAddress}</code>\n` +
        `🔗 <a href="${txLink}">View Transaction</a>`,
        { parse_mode: 'HTML' }
      ).catch(() => {});

      const adminId = process.env.ADMIN_TELEGRAM_ID || '8823265955';
      if (adminId) {
        bot.sendMessage(
          adminId,
          `⚡ <b>DOGS AUTO-PAID (#${withdrawalId})</b>\n` +
          `👤 ${displayName} (<code>${telegramId}</code>)\n` +
          `🦴 <b>${parseFloat(dogsAmount)} DOGS</b> → <code>${walletAddress}</code>\n` +
          `🔗 <a href="${txLink}">View TX</a>`,
          { parse_mode: 'HTML' }
        ).catch(() => {});
      }
    }

    broadcastPayoutProof(bot, {
      type: 'DOGS Referral Campaign',
      amount: String(parseFloat(dogsAmount)),
      token: 'DOGS',
      wallet: walletAddress,
      tx_hash: txHash,
      telegram_id: telegramId,
      username: u.username,
      first_name: u.first_name
    }).catch(() => {});

    return { success: true, txHash };
  } catch (err) {
    console.error(`[DogsAutoPayout] Error on #${withdrawalId}:`, err.message);
    try {
      await pool.query(`UPDATE dogs_withdrawals SET status = 'pending' WHERE id = $1 AND status = 'processing'`, [withdrawalId]);
    } catch (_) {}
    return { success: false, error: err.message };
  } finally {
    global.processingDogsPayouts.delete(lockKey);
  }
}

let isProcessingDogsQueue = false;
async function processPendingDogsWithdrawals() {
  if (isProcessingDogsQueue) return;
  if (!TREASURY_MNEMONIC) {
    console.warn('[DogsAutoPayout] Skipping cycle: TREASURY_MNEMONIC is not configured.');
    return;
  }
  try {
    isProcessingDogsQueue = true;
    const settingsRes = await pool.query("SELECT value FROM system_settings WHERE key = 'dogs_campaign'");
    const cfg = settingsRes.rows[0]?.value || {};
    if (cfg.active === false || cfg.auto_payout === false) {
      console.log(`[DogsAutoPayout] Skipping cycle: active=${cfg.active !== false}, auto_payout=${cfg.auto_payout !== false}`);
      return;
    }

    await pool.query(
      `UPDATE dogs_withdrawals SET status = 'pending' WHERE status = 'processing' AND requested_at < NOW() - INTERVAL '2 minutes' AND processed_at IS NULL`
    );

    const MAX_BATCHES_PER_CYCLE = 6;
    for (let batchNum = 0; batchNum < MAX_BATCHES_PER_CYCLE; batchNum++) {
      const pendingRes = await pool.query(`
        SELECT dw.id, dw.telegram_id, dw.dogs_amount, dw.wallet_address, dw.is_flagged, dw.flag_reason, dw.requested_at
        FROM dogs_withdrawals dw
        LEFT JOIN users u ON u.telegram_id = dw.telegram_id
        WHERE dw.status = 'pending'
          AND (dw.is_flagged = FALSE OR dw.is_flagged IS NULL)
          AND COALESCE(u.is_banned, FALSE) = FALSE
        ORDER BY dw.id ASC
        LIMIT 25
      `);

      if (pendingRes.rows.length === 0) {
        if (batchNum === 0) {
          const totalRes = await pool.query(`SELECT COUNT(*) AS cnt, COUNT(*) FILTER (WHERE is_flagged = TRUE) AS flagged FROM dogs_withdrawals WHERE status = 'pending'`);
          const totalPending = parseInt(totalRes.rows[0]?.cnt || 0, 10);
          const flaggedPending = parseInt(totalRes.rows[0]?.flagged || 0, 10);
          if (totalPending > 0) {
            console.log(`[DogsAutoPayout] 0 eligible pending payouts (${totalPending} total pending, ${flaggedPending} flagged — flagged/banned require manual review).`);
          }
        }
        return;
      }

      // Filter invalid TON addresses first so a malformed row never blocks the queue behind it
      const validCandidates = [];
      for (const row of pendingRes.rows) {
        try {
          Address.parse(String(row.wallet_address || '').trim());
          validCandidates.push(row);
          if (validCandidates.length >= BATCH_SIZE) break;
        } catch (_) {
          console.warn(`[DogsAutoPayout] Skipping #${row.id}: invalid TON address "${row.wallet_address}"`);
        }
      }
      if (validCandidates.length === 0) return;

      // Smart flush rule:
      //  - Flush immediately if 4 legitimate pending withdrawals are queued
      //  - Otherwise wait until the oldest legitimate withdrawal is >= 30 min old
      const oldestReqMs = new Date(validCandidates[0].requested_at).getTime();
      const oldestAgeMin = Number.isFinite(oldestReqMs) ? (Date.now() - oldestReqMs) / 60000 : BATCH_MAX_WAIT_MINUTES;
      if (validCandidates.length < BATCH_SIZE && oldestAgeMin < BATCH_MAX_WAIT_MINUTES) {
        const waitLeft = Math.max(1, Math.ceil(BATCH_MAX_WAIT_MINUTES - oldestAgeMin));
        console.log(`[DogsAutoPayout] Holding ${validCandidates.length}/${BATCH_SIZE} pending payout(s) for batching (oldest ${oldestAgeMin.toFixed(1)}m old, flushes in ~${waitLeft}m or when ${BATCH_SIZE} queued).`);
        return;
      }

      // Lock the valid batch rows atomically
      const lockedRows = [];
      for (const row of validCandidates) {
        const lockRes = await pool.query(
          `UPDATE dogs_withdrawals SET status = 'processing' WHERE id = $1 AND status = 'pending' RETURNING *`,
          [row.id]
        );
        if (lockRes.rows.length > 0) {
          lockedRows.push(row);
        }
      }

      if (lockedRows.length === 0) return;

      console.log(`[DogsAutoPayout] Processing batch #${batchNum + 1} (${lockedRows.length} payout(s): IDs ${lockedRows.map(r => r.id).join(', ')})...`);

      const batchItems = lockedRows.map(r => ({
        toAddress: r.wallet_address,
        amountDogs: parseFloat(r.dogs_amount),
      }));

      const batchRes = await sendDogsJettonBatch(batchItems);
      if (!batchRes.success) {
        console.error(`[DogsAutoPayout] Batch failed: ${batchRes.error}`);
        // Revert all locked rows back to pending
        const ids = lockedRows.map(r => r.id);
        await pool.query(
          `UPDATE dogs_withdrawals SET status = 'pending' WHERE id = ANY($1::int[]) AND status = 'processing'`,
          [ids]
        );
        const errMsg = String(batchRes.error || '').toLowerCase();
        // If a multi-item batch failed due to insufficient DOGS for the combined total,
        // retry individually so smaller legitimate payouts can still go through.
        if (lockedRows.length > 1 && errMsg.includes('insufficient dogs')) {
          for (const row of lockedRows) {
            const singleRes = await tryAutoPayoutDogs(row.id, parseFloat(row.dogs_amount), row.wallet_address, row.telegram_id, false, null);
            if (!singleRes.success && !singleRes.skipped) {
              const sErr = String(singleRes.error || '').toLowerCase();
              if (sErr.includes('no dogs found') || sErr.includes('gas too low') || sErr.includes('mnemonic') || sErr.includes('tonapi')) break;
            }
            await sleep(2500);
          }
        } else {
          notifyAdminLowDogsTreasury(
            `⚠️ <b>DOGS Batch Auto-Payout Deferred (${lockedRows.length} tx):</b>\n<code>${batchRes.error}</code>\nRequests remain pending in Admin Panel.`
          );
        }
        return;
      }

      const txHash = batchRes.txHash;
      const txLink = txHash.startsWith('http') ? txHash : `https://tonviewer.com/transaction/${txHash}`;
      const adminId = process.env.ADMIN_TELEGRAM_ID || '8823265955';

      for (const row of lockedRows) {
        await pool.query(
          `UPDATE dogs_withdrawals SET status = 'approved', tx_hash = $1, processed_at = NOW() WHERE id = $2`,
          [txHash, row.id]
        );
        const userRes = await pool.query('SELECT username, first_name FROM users WHERE telegram_id = $1', [row.telegram_id]);
        const u = userRes.rows[0] || {};
        const displayName = u.username ? `@${u.username}` : (u.first_name || String(row.telegram_id));
        const amt = parseFloat(row.dogs_amount);

        if (bot && !bot.isDummy && typeof bot.sendMessage === 'function') {
          bot.sendMessage(
            row.telegram_id,
            `⚡ <b>DOGS Auto-Payout Sent!</b>\n\n` +
            `🦴 <b>Amount:</b> <b>${amt} DOGS</b>\n` +
            `🏦 <b>Wallet:</b> <code>${row.wallet_address}</code>\n` +
            `🔗 <a href="${txLink}">View Transaction</a>`,
            { parse_mode: 'HTML' }
          ).catch(() => {});

          if (adminId) {
            bot.sendMessage(
              adminId,
              `⚡ <b>DOGS BATCH-PAID (#${row.id}, ${lockedRows.length} in 1 TX)</b>\n` +
              `👤 ${displayName} (<code>${row.telegram_id}</code>)\n` +
              `🦴 <b>${amt} DOGS</b> → <code>${row.wallet_address}</code>\n` +
              `🔗 <a href="${txLink}">View TX</a>`,
              { parse_mode: 'HTML' }
            ).catch(() => {});
          }
        }

        await broadcastPayoutProof(bot, {
          type: 'DOGS Referral Campaign',
          amount: String(amt),
          token: 'DOGS',
          wallet: row.wallet_address,
          tx_hash: txHash,
          telegram_id: row.telegram_id,
          username: u.username,
          first_name: u.first_name
        }).catch(() => {});
        if (lockedRows.length > 1) await sleep(1200);
      }

      // Short cooldown before checking the next queued batch
      if (batchNum < MAX_BATCHES_PER_CYCLE - 1) {
        await sleep(3500);
      }
    }
  } catch (err) {
    console.error('[DogsAutoPayout] queue error:', err.message);
  } finally {
    isProcessingDogsQueue = false;
  }
}

function startDogsAutoPayoutProcessor() {
  console.log('[DogsAutoPayout] ⚡ DOGS Auto-Payout Worker initialized (60s interval)');
  setInterval(processPendingDogsWithdrawals, 60000);
  setTimeout(processPendingDogsWithdrawals, 7000);
}

module.exports = {
  DOGS_JETTON_MASTER,
  getTreasuryWalletAddress,
  getTreasuryDogsBalance,
  sendDogsJetton,
  sendDogsJettonBatch,
  tryAutoPayoutDogs,
  processPendingDogsWithdrawals,
  startDogsAutoPayoutProcessor
};
