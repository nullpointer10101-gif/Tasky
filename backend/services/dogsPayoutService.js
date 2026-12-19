/**
 * DOGS Jetton Treasury & On-Chain Payout Service (TEP-74 on TON)
 * DOGS Jetton Master: EQCvxJy4eG8hyHBFsZ7eePxrRsUQSFE_jpptRAYBmcG_DOGS (9 decimals)
 */
const { TonClient, WalletContractV4, internal, toNano, fromNano, SendMode } = require('@ton/ton');
const { beginCell, Address } = require('@ton/core');
const { mnemonicToWalletKey } = require('@ton/crypto');

const DOGS_JETTON_MASTER = 'EQCvxJy4eG8hyHBFsZ7eePxrRsUQSFE_jpptRAYBmcG_DOGS';
const DOGS_DECIMALS = 9;
const DEFAULT_ADMIN_WALLET = process.env.ADMIN_WALLET || 'UQDAqNQO65I06uJT4oxnfQPAQoE3qnMYYSeXtat_fF-JioNR';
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

function normalizeRaw(addr) {
  try {
    return Address.parse(String(addr).trim()).toRawString().toLowerCase();
  } catch {
    return null;
  }
}

const DOGS_MASTER_RAW = normalizeRaw(DOGS_JETTON_MASTER);

/**
 * Fetches live DOGS Jetton balance and treasury jetton wallet address from TonAPI.
 */
async function getTreasuryDogsBalance(walletAddress = DEFAULT_ADMIN_WALLET) {
  try {
    const res = await fetch(`https://tonapi.io/v2/accounts/${encodeURIComponent(walletAddress)}/jettons`);
    if (!res.ok) {
      return { balance: 0, jettonWalletAddress: null, error: `TonAPI HTTP ${res.status}` };
    }
    const json = await res.json();
    const balances = Array.isArray(json?.balances) ? json.balances : [];
    const dogsEntry = balances.find(b => {
      const addrRaw = normalizeRaw(b?.jetton?.address);
      const sym = String(b?.jetton?.symbol || '').toUpperCase();
      return (addrRaw && addrRaw === DOGS_MASTER_RAW) || sym === 'DOGS';
    });

    if (!dogsEntry) {
      return { balance: 0, jettonWalletAddress: null, masterAddress: DOGS_JETTON_MASTER };
    }

    const decimals = Number(dogsEntry.jetton?.decimals ?? DOGS_DECIMALS);
    const balance = parseFloat(dogsEntry.balance || '0') / Math.pow(10, decimals);
    const jettonWalletAddress = dogsEntry.wallet_address?.address || null;
    return {
      balance,
      jettonWalletAddress,
      masterAddress: DOGS_JETTON_MASTER,
      symbol: dogsEntry.jetton?.symbol || 'DOGS',
    };
  } catch (err) {
    console.error('[DogsPayout] getTreasuryDogsBalance error:', err.message);
    return { balance: 0, jettonWalletAddress: null, error: err.message };
  }
}

/**
 * Sends DOGS Jettons on-chain from TREASURY_MNEMONIC via TEP-74 transfer.
 */
async function sendDogsJetton(toAddress, amountDogs, comment = '🐶 TASKY DOGS Campaign Payout') {
  try {
    if (!TREASURY_MNEMONIC) {
      return { success: false, error: 'TREASURY_MNEMONIC not configured on server' };
    }

    const parsedDest = Address.parse(String(toAddress).trim());
    const mnemonic = TREASURY_MNEMONIC.trim().split(/\s+/);
    const key = await mnemonicToWalletKey(mnemonic);
    const wallet = WalletContractV4.create({ publicKey: key.publicKey, workchain: 0 });
    const treasuryFriendly = wallet.address.toString({ bounceable: false, urlSafe: true });

    const treasuryInfo = await getTreasuryDogsBalance(treasuryFriendly);
    if (!treasuryInfo.jettonWalletAddress) {
      return { success: false, error: 'Treasury wallet has no DOGS Jetton wallet yet. Deposit DOGS into treasury first.' };
    }
    if (treasuryInfo.balance < Number(amountDogs)) {
      return {
        success: false,
        error: `Insufficient DOGS in treasury (${treasuryInfo.balance.toFixed(2)} DOGS available, need ${amountDogs} DOGS)`
      };
    }

    const client = getClient();
    const contract = client.open(wallet);
    const tonBal = parseFloat(fromNano(await contract.getBalance()));
    if (tonBal < 0.065) {
      return { success: false, error: `Treasury TON gas too low (${tonBal.toFixed(4)} TON, need >= 0.065 TON for Jetton transfer)` };
    }

    const jettonAmount = BigInt(Math.round(Number(amountDogs) * Math.pow(10, DOGS_DECIMALS)));
    const forwardPayload = beginCell()
      .storeUint(0, 32)
      .storeStringTail(comment)
      .endCell();

    const body = beginCell()
      .storeUint(0x0f8a7ea5, 32)
      .storeUint(0, 64)
      .storeCoins(jettonAmount)
      .storeAddress(parsedDest)
      .storeAddress(wallet.address)
      .storeBit(0)
      .storeCoins(toNano('0.000000001'))
      .storeBit(1)
      .storeRef(forwardPayload)
      .endCell();

    const seqno = await contract.getSeqno();
    await contract.sendTransfer({
      secretKey: key.secretKey,
      seqno,
      sendMode: SendMode.PAY_GAS_SEPARATELY | SendMode.IGNORE_ERRORS,
      messages: [
        internal({
          to: Address.parse(treasuryInfo.jettonWalletAddress),
          value: toNano('0.055'),
          bounce: true,
          body,
        })
      ]
    });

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
      const txs = await client.getTransactions(wallet.address, { limit: 1 });
      if (txs && txs.length > 0) {
        realTxHash = txs[0].hash().toString('hex');
      }
    } catch (_) {}

    return {
      success: true,
      txHash: realTxHash || `dogs_seq_${seqno}_${Date.now()}`,
      confirmed
    };
  } catch (err) {
    console.error('[DogsPayout] sendDogsJetton error:', err.message);
    return { success: false, error: err.message };
  }
}

module.exports = {
  DOGS_JETTON_MASTER,
  getTreasuryDogsBalance,
  sendDogsJetton
};
