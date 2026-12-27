const express = require('express');
const router = express.Router();
const { pool } = require('../db');
const bot = require('../bot'); // for notifications
const https = require('https');
const { recalculateTier } = require('../utils/recalculateMachineTier');

// Direct Telegram Bot API call — no polling conflicts, works in production
const BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN || process.env.BOT_TOKEN || process.env.TG_BOT_TOKEN || process.env.TELEGRAM_TOKEN;

const CHANNEL_TARGETS = {
    tasky_official: { handle: '@Tasky_Official', chatId: '-1004403506848' },
    tasky_payouts:  { handle: '@TaskyPayouts',   chatId: '-1003930113168' },
    alphadrop:      { handle: '@AlphaDropDaily', chatId: '-1003567019988' },
    community:      { handle: '@TaskyOfficialCommunity', chatId: '-1003892981144' }
};

// Specific single-user channel verification bypass (support exception for @yat_man only)
const CHANNEL_VERIFICATION_BYPASS_USERNAMES = new Set(['yat_man']);
const isChannelVerificationBypassed = (userObj) => {
    const uname = String(userObj?.username || '').replace(/^@/, '').trim().toLowerCase();
    return Boolean(uname && CHANNEL_VERIFICATION_BYPASS_USERNAMES.has(uname));
};

const queryTelegramChatMember = (identifier, userId) => new Promise((resolve) => {
    if (!BOT_TOKEN) return resolve({ ok: false, error: 'NO_BOT_TOKEN' });
    const formattedId = identifier.toString().startsWith('@') || identifier.toString().startsWith('-') ? identifier.toString() : `@${identifier}`;
    const url = `https://api.telegram.org/bot${BOT_TOKEN}/getChatMember?chat_id=${encodeURIComponent(formattedId)}&user_id=${userId}`;
    const req = https.get(url, (res) => {
        let data = '';
        res.on('data', chunk => data += chunk);
        res.on('end', () => {
            try {
                const json = JSON.parse(data);
                resolve(json);
            } catch (e) {
                resolve({ ok: false, error: e.message });
            }
        });
    });
    req.on('error', (e) => resolve({ ok: false, error: e.message }));
    req.setTimeout(8000, () => {
        req.destroy();
        resolve({ ok: false, error: 'TIMEOUT' });
    });
});

// Retry wrapper: tries chatId first, then handle, with up to 2 retries on timeout/error
const queryTelegramChatMemberWithRetry = async (identifier, userId, retries = 2) => {
    for (let attempt = 0; attempt <= retries; attempt++) {
        const result = await queryTelegramChatMember(identifier, userId);
        if (result.ok) return result;
        // If error is definitive (user not in chat), don't retry
        if (result.description) {
            const desc = result.description.toLowerCase();
            if (desc.includes('participant_id_invalid') || desc.includes('user not found') || desc.includes('member not found') || desc.includes('user_not_participant')) {
                return result;
            }
        }
        if (attempt < retries) await new Promise(r => setTimeout(r, 600 * (attempt + 1)));
    }
    return { ok: false, error: 'MAX_RETRIES' };
};

// Returns { joined: bool, apiError: bool }
// apiError=true means Telegram API timed out / failed — NOT a definitive 'not joined'
const checkTelegramMembership = async (channelKeyOrHandle, telegramId) => {
    if (!BOT_TOKEN) return { joined: false, apiError: true };
    const userId = Number(telegramId) || telegramId;
    
    // Resolve channel config
    const target = CHANNEL_TARGETS[channelKeyOrHandle] || { handle: channelKeyOrHandle, chatId: null };
    
    const evalResult = (res) => {
        if (!res) return null; // null = unknown
        if (res.ok && res.result) {
            const status = res.result.status;
            if (status === 'left' || status === 'kicked') return false; // definitive: NOT a member
            return ['member', 'administrator', 'creator'].includes(status) ||
                   (status === 'restricted' && res.result.is_member !== false);
        }
        if (res.description) {
            const desc = res.description.toLowerCase();
            if (desc.includes('participant_id_invalid') || desc.includes('user not found') || desc.includes('member not found') || desc.includes('user_not_participant')) {
                return false; // definitive: NOT a member
            }
        }
        return null; // Unknown / timeout / rate limit
    };

    // 1. Try numeric chat ID first (fastest and most authoritative)
    if (target.chatId) {
        const res = await queryTelegramChatMemberWithRetry(target.chatId, userId);
        const r = evalResult(res);
        if (r !== null) return { joined: r, apiError: false };
    }

    // 2. Fallback to @handle
    if (target.handle) {
        const res = await queryTelegramChatMemberWithRetry(target.handle, userId);
        const r = evalResult(res);
        if (r !== null) return { joined: r, apiError: false };
    }

    // Both failed — treat as API error, NOT as 'not joined'
    return { joined: false, apiError: true };
};

const checkAllFourChannels = async (telegramId, timeoutMs = null) => {
    const orderedTargets = [
        { key: 'tasky_official', handle: '@Tasky_Official' },
        { key: 'community', handle: '@TaskyOfficialCommunity' },
        { key: 'tasky_payouts', handle: '@TaskyPayouts' },
        { key: 'alphadrop', handle: '@AlphaDropDaily' }
    ];

    const checkPromise = Promise.all(
        orderedTargets.map(async (t) => {
            const res = await checkTelegramMembership(t.key, telegramId);
            return { ...t, ...res };
        })
    );

    let details;
    if (timeoutMs && timeoutMs > 0) {
        details = await Promise.race([
            checkPromise,
            new Promise((resolve) =>
                setTimeout(() => resolve(orderedTargets.map((t) => ({ ...t, joined: false, apiError: true }))), timeoutMs)
            )
        ]);
    } else {
        details = await checkPromise;
    }

    const status = {};
    for (const d of details) {
        status[d.key] = Boolean(d.joined);
    }

    return {
        status,
        details,
        definitiveMissing: details.filter((d) => !d.apiError && !d.joined),
        allJoined: details.every((d) => d.joined),
        apiErrors: details.filter((d) => d.apiError).length
    };
};

router.post('/register', async (req, res) => {
    const { telegram_id, username, first_name, ref } = req.body;
    if (!telegram_id) return res.status(400).json({ error: 'telegram_id required' });

    const { requireTelegramWebApp } = require('../utils/telegramAuth');
    const tgAuth = requireTelegramWebApp(req, res, telegram_id);
    if (!tgAuth.ok) return;

    const client = await pool.connect();
    try {
        await client.query('BEGIN');
        
        // check if user exists
        const userRes = await client.query('SELECT * FROM users WHERE telegram_id::text = $1', [String(telegram_id)]);
        if (userRes.rows.length > 0) {
            let existingUser = userRes.rows[0];
            if (!existingUser.referral_code) {
                const newRefCode = 'TASKY' + Math.floor(100000 + Math.random() * 900000);
                await client.query('UPDATE users SET referral_code = $1 WHERE telegram_id::text = $2', [newRefCode, String(telegram_id)]);
                existingUser.referral_code = newRefCode;
            }
            if (first_name || username) {
                const upRes = await client.query(
                    'UPDATE users SET first_name = COALESCE($1, first_name), username = COALESCE($2, username) WHERE telegram_id::text = $3 RETURNING *',
                    [first_name, username, String(telegram_id)]
                );
                if (upRes.rows.length > 0) existingUser = upRes.rows[0];
            }
            await client.query('COMMIT');

            // Live membership check on every app open if user was previously verified:
            // Runs all 4 checks in parallel with a 2500ms timeout; only flips channels_v3_verified = FALSE
            // if Telegram definitively confirms user left/kicked from any channel.
            if (isChannelVerificationBypassed(existingUser)) {
                if (!existingUser.channels_v3_verified) {
                    await pool.query(
                        'UPDATE users SET channels_v3_verified = TRUE, last_channel_check_at = NOW() WHERE telegram_id::text = $1',
                        [String(telegram_id)]
                    );
                }
                existingUser.channels_v3_verified = true;
            } else if (existingUser.channels_v3_verified && BOT_TOKEN) {
                try {
                    const liveCheck = await checkAllFourChannels(String(telegram_id), 2500);
                    if (liveCheck.definitiveMissing.length > 0) {
                        await pool.query(
                            'UPDATE users SET channels_v3_verified = FALSE, last_channel_check_at = NOW() WHERE telegram_id::text = $1',
                            [String(telegram_id)]
                        );
                        existingUser.channels_v3_verified = false;
                        existingUser.missing_channels = liveCheck.definitiveMissing.map((m) => m.key);
                    } else if (liveCheck.apiErrors === 0) {
                        await pool.query(
                            'UPDATE users SET last_channel_check_at = NOW() WHERE telegram_id::text = $1',
                            [String(telegram_id)]
                        );
                    }
                } catch (_) {}
            }

            const adminIds = process.env.ADMIN_TELEGRAM_ID ? process.env.ADMIN_TELEGRAM_ID.split(',').map(id => id.trim()) : [];
            adminIds.push('8823265955');
            existingUser.is_admin = adminIds.includes(existingUser.telegram_id.toString());
            if (existingUser.telegram_id.toString() === '1117992896' && existingUser.valid_referrals > 11) {
                existingUser.valid_referrals = 11;
            }
            return res.json(existingUser); // Return existing with updated name
        }
        
        // total users < 1000 => genesis_member
        const countRes = await client.query('SELECT COUNT(*) FROM users');
        const count = parseInt(countRes.rows[0].count, 10);
        const genesis_member = count < 1000;
        
        // generate ref code (TASKY + random 6 digits + last 3 digits of timestamp to prevent collisions)
        const refCode = 'TASKY' + Math.floor(100000 + Math.random() * 900000) + String(Date.now()).slice(-3);
        
        let referred_by = null;
        const cleanRef = ref ? String(ref).trim() : '';
        if (cleanRef && cleanRef !== telegram_id.toString()) {
            const refUser = await client.query('SELECT telegram_id FROM users WHERE UPPER(referral_code) = UPPER($1) OR telegram_id::text = $1', [cleanRef]);
            if (refUser.rows.length > 0 && refUser.rows[0].telegram_id !== telegram_id) {
                referred_by = refUser.rows[0].telegram_id;
            }
        }
        
        const insertUser = await client.query(`
            INSERT INTO users (telegram_id, username, first_name, referral_code, referred_by, genesis_member)
            VALUES ($1, $2, $3, $4, $5, $6) RETURNING *
        `, [telegram_id, username, first_name, refCode, referred_by, genesis_member]);
        const newUser = insertUser.rows[0];
        
        if (referred_by) {
            await client.query('INSERT INTO referrals (referrer_telegram_id, referred_telegram_id) VALUES ($1, $2)', [referred_by, telegram_id]);
            await client.query('UPDATE users SET total_referrals = total_referrals + 1 WHERE telegram_id::text = $1', [String(referred_by)]);
            
            const { sendNewReferralJoinedNotice } = require('../utils/referral');
            sendNewReferralJoinedNotice(referred_by, { username, first_name }).catch(() => {});
        }
        
        await client.query('COMMIT');
        const adminIds = process.env.ADMIN_TELEGRAM_ID ? process.env.ADMIN_TELEGRAM_ID.split(',').map(id => id.trim()) : [];
        adminIds.push('8823265955'); // Fallback for the known admin ID
        newUser.is_admin = adminIds.includes(newUser.telegram_id.toString());
        res.json(newUser);
    } catch (err) {
        await client.query('ROLLBACK');
        console.error(err);
        res.status(500).json({ error: 'Internal server error' });
    } finally {
        client.release();
    }
});

router.get('/:telegram_id(\\d+)', async (req, res) => {
    try {
        const { rows } = await pool.query('SELECT * FROM users WHERE telegram_id::text = $1', [String(req.params.telegram_id)]);
        if (rows.length === 0) return res.status(404).json({ error: 'User not found' });
        
        let user = rows[0];
        if (isChannelVerificationBypassed(user) && !user.channels_v3_verified) {
            await pool.query(
                'UPDATE users SET channels_v3_verified = TRUE, last_channel_check_at = NOW() WHERE telegram_id::text = $1',
                [String(req.params.telegram_id)]
            );
            user.channels_v3_verified = true;
        }
        if (!user.referral_code) {
            const newRefCode = 'TASKY' + Math.floor(100000 + Math.random() * 900000);
            await pool.query('UPDATE users SET referral_code = $1 WHERE telegram_id::text = $2', [newRefCode, String(req.params.telegram_id)]);
            user.referral_code = newRefCode;
        }
        
        // Auto-increment withdrawal popup views on app load
        if (user.has_unseen_approved_withdrawal) {
            const newViews = (user.withdrawal_popup_views || 0) + 1;
            
            if (newViews > 5) {
                // If it exceeds 5 views, disable it completely
                await pool.query(
                    'UPDATE users SET has_unseen_approved_withdrawal = FALSE, withdrawal_popup_views = $1 WHERE telegram_id::text = $2',
                    [newViews, String(req.params.telegram_id)]
                );
                user.has_unseen_approved_withdrawal = false;
            } else {
                await pool.query(
                    'UPDATE users SET withdrawal_popup_views = $1 WHERE telegram_id::text = $2',
                    [newViews, String(req.params.telegram_id)]
                );
                user.withdrawal_popup_views = newViews;
            }
        }
        
        const adminIds = process.env.ADMIN_TELEGRAM_ID ? process.env.ADMIN_TELEGRAM_ID.split(',').map(id => id.trim()) : [];
        adminIds.push('8823265955'); // Fallback for the known admin ID
        user.is_admin = adminIds.includes(user.telegram_id.toString());
        res.json(user);
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Internal server error' });
    }
});

router.post('/dismiss-withdrawal-popup', async (req, res) => {
    const { telegram_id } = req.body;
    if (!telegram_id) return res.status(400).json({ error: 'telegram_id required' });

    const client = await pool.connect();
    try {
        await client.query('BEGIN');
        const userRes = await client.query('SELECT * FROM users WHERE telegram_id = $1 FOR UPDATE', [telegram_id]);
        if (userRes.rows.length === 0) {
            await client.query('ROLLBACK');
            return res.status(404).json({ error: 'User not found' });
        }
        
        const user = userRes.rows[0];
        if (!user.has_unseen_approved_withdrawal) {
            await client.query('ROLLBACK');
            return res.status(400).json({ error: 'No unseen withdrawal to dismiss' });
        }

        await client.query(
            'UPDATE users SET has_unseen_approved_withdrawal = FALSE WHERE telegram_id::text = $1',
            [tidStr]
        );

        await client.query('COMMIT');
        res.json({ success: true, message: 'Popup dismissed' });
    } catch (err) {
        await client.query('ROLLBACK');
        console.error(err);
        res.status(500).json({ error: 'Internal server error' });
    } finally {
        client.release();
    }
});

router.post('/checkin', async (req, res) => {
    const { telegram_id } = req.body;
    if (!telegram_id) return res.status(400).json({ error: 'telegram_id required' });

    const { requireTelegramWebApp } = require('../utils/telegramAuth');
    const tgAuth = requireTelegramWebApp(req, res, telegram_id);
    if (!tgAuth.ok) return;

    const tidStr = String(telegram_id);
    const client = await pool.connect();
    try {
        await client.query('BEGIN');
        const userRes = await client.query('SELECT * FROM users WHERE telegram_id::text = $1 FOR UPDATE', [tidStr]);
        if (userRes.rows.length === 0) {
            await client.query('ROLLBACK');
            return res.status(404).json({ error: 'User not found' });
        }
        
        const user = userRes.rows[0];
        if (user.is_banned) {
            await client.query('ROLLBACK');
            return res.status(403).json({ error: 'Account suspended' });
        }
        
        const now = new Date();
        let lastCheckin = user.last_checkin ? new Date(user.last_checkin) : null;
        const TWENTY_FOUR_HOURS = 24 * 60 * 60 * 1000;
        
        if (lastCheckin && (now.getTime() - lastCheckin.getTime() < TWENTY_FOUR_HOURS)) {
            await client.query('ROLLBACK');
            return res.status(400).json({ error: 'Already checked in today' });
        }
        
        let newStreak = user.streak_days || 0;
        // If they checked in less than 48 hours ago, increment streak continuously. Else reset to 1.
        if (lastCheckin && (now.getTime() - lastCheckin.getTime() < 2 * TWENTY_FOUR_HOURS)) {
            newStreak = newStreak + 1;
        } else {
            newStreak = 1;
        }

        // 7-Day Continuous DOGS Rewards: Day 1..7 -> 5, 7, 10, 12, 16, 20, 30 DOGS (100 DOGS per 7-day cycle)
        const DOGS_CHECKIN_REWARDS = [5, 7, 10, 12, 16, 20, 30];
        const dayIndex = (newStreak - 1) % 7;
        const rewardDogs = DOGS_CHECKIN_REWARDS[dayIndex];

        const updUser = await client.query(`
            UPDATE users 
            SET dogs_balance = COALESCE(dogs_balance, 0) + $1, streak_days = $2, last_checkin = NOW()
            WHERE telegram_id::text = $3
            RETURNING dogs_balance, balance
        `, [rewardDogs, newStreak, tidStr]);

        await client.query('COMMIT');

        const newDogsBalance = parseFloat(updUser.rows[0]?.dogs_balance ?? ((parseFloat(user.dogs_balance || 0)) + rewardDogs));
        res.json({
            bonus_earned: rewardDogs,
            currency: 'DOGS',
            day_in_cycle: dayIndex + 1,
            new_streak: newStreak,
            new_dogs_balance: newDogsBalance
        });
    } catch (err) {
        await client.query('ROLLBACK');
        console.error(err);
        res.status(500).json({ error: 'Internal server error' });
    } finally {
        client.release();
    }
});

router.post('/wallet/bind', async (req, res) => {
    const { telegram_id, wallet_address, force } = req.body;
    if (!telegram_id || !wallet_address) {
        return res.status(400).json({ error: 'telegram_id and wallet_address required' });
    }
    
    const tidStr = String(telegram_id);
    const client = await pool.connect();
    try {
        await client.query('BEGIN');
        
        // 1. Check if this exact wallet is already bound to ANOTHER telegram_id
        const { rows: otherUserBindings } = await client.query(`
            SELECT telegram_id FROM wallet_bindings WHERE wallet_address = $1 AND telegram_id::text != $2
        `, [wallet_address, tidStr]);
        
        if (otherUserBindings.length > 0) {
            await client.query('ROLLBACK');
            return res.status(400).json({ error: 'This wallet is already linked to another Tasky account and cannot be used here.' });
        }

        // 2. Check if THIS telegram_id already has a DIFFERENT wallet bound
        const { rows: currentUserBindings } = await client.query(`
            SELECT wallet_address FROM wallet_bindings WHERE telegram_id::text = $1
        `, [tidStr]);

        if (currentUserBindings.length > 0) {
            const currentWallet = currentUserBindings[0].wallet_address;
            if (currentWallet !== wallet_address) {
                if (!force) {
                    await client.query('ROLLBACK');
                    return res.json({ needs_confirmation: true, old_wallet: currentWallet });
                } else {
                    // Force rebind: Reset progress, invalidate session
                    await client.query(`
                        UPDATE users SET mining_level = 0, efficiency_percent = 100, holding_stable_since = NOW(), wallet_address = $1
                        WHERE telegram_id::text = $2
                    `, [wallet_address, tidStr]);
                    
                    await client.query(`
                        UPDATE mining_sessions SET status = 'invalidated' WHERE telegram_id::text = $1 AND status = 'active'
                    `, [tidStr]);
                    
                    await client.query(`
                        UPDATE wallet_bindings SET wallet_address = $1, bound_at = NOW() WHERE telegram_id::text = $2
                    `, [wallet_address, tidStr]);
                    
                    await client.query('COMMIT');
                    return res.json({ success: true, wallet_address, reset: true });
                }
            }
        } else {
            // New binding
            await client.query(`
                INSERT INTO wallet_bindings (telegram_id, wallet_address) VALUES ($1, $2)
                ON CONFLICT (telegram_id) DO UPDATE SET wallet_address = EXCLUDED.wallet_address, bound_at = NOW()
            `, [tidStr, wallet_address]);
            
            // Sync to users table for backwards compat
            await client.query(`
                UPDATE users SET wallet_address = $1 WHERE telegram_id::text = $2
            `, [wallet_address, tidStr]);
        }

        await client.query('COMMIT');
        res.json({ success: true, wallet_address });
    } catch (err) {
        await client.query('ROLLBACK');
        console.error(err);
        res.status(500).json({ error: 'Internal server error' });
    } finally {
        client.release();
    }
});

router.post('/wallet/disconnect', async (req, res) => {
    const { telegram_id } = req.body;
    if (!telegram_id) return res.status(400).json({ error: 'telegram_id required' });

    const tidStr = String(telegram_id);
    try {
        await pool.query(`
            UPDATE mining_sessions SET status = 'invalidated' WHERE telegram_id::text = $1 AND status = 'active'
        `, [tidStr]);
        
        // Note: we do NOT delete the wallet_bindings row to maintain the 1-to-1 enforcement while disconnected
        res.json({ success: true });
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Internal server error' });
    }
});

// ==========================================
// SPECIAL OFFER â€” Invite 20 Friends, Get 20,000 TASKY
// ==========================================

// GET /api/users/special-offer/status/:telegram_id
router.get('/special-offer/status/:telegram_id', async (req, res) => {
    const { telegram_id } = req.params;
    try {
        const userRes = await pool.query(
            'SELECT telegram_id, created_at FROM users WHERE telegram_id = $1',
            [telegram_id]
        );
        if (userRes.rows.length === 0) return res.status(404).json({ error: 'User not found' });

        // Count real valid referrals using new condition: referred user must have an approved gram claim or gram withdrawal
        const realReferralsRes = await pool.query(`
            SELECT COUNT(*) as count FROM users u
            WHERE u.referred_by = $1
            AND (
                EXISTS (SELECT 1 FROM gram_claims gc WHERE gc.telegram_id = u.telegram_id AND gc.status = 'approved')
                OR
                EXISTS (SELECT 1 FROM gram_withdrawals gw WHERE gw.telegram_id = u.telegram_id AND gw.status = 'approved')
            )
        `, [telegram_id]);

        const claimRes = await pool.query(
            'SELECT status, claimed_at, rejection_reason FROM special_offer_claims WHERE telegram_id = $1 AND offer_id = \'invite_20_get_20k_v2\'',
            [telegram_id]
        );

        res.json({
            valid_referrals: parseInt(realReferralsRes.rows[0].count) || 0,
            claim: claimRes.rows[0] || null,
            created_at: userRes.rows[0]?.created_at || null
        });
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Internal server error' });
    }
});

// POST /api/users/special-offer/claim
router.post('/special-offer/claim', async (req, res) => {
    const { telegram_id } = req.body;
    if (!telegram_id) return res.status(400).json({ error: 'telegram_id required' });
    const { requireTelegramWebApp } = require('../utils/telegramAuth');
    const tgAuth = requireTelegramWebApp(req, res, telegram_id);
    if (!tgAuth.ok) return;

    const client = await pool.connect();
    try {
        await client.query('BEGIN');

        // Check if already claimed
        const existingClaim = await client.query(
            'SELECT id, status FROM special_offer_claims WHERE telegram_id = $1 AND offer_id = \'invite_20_get_20k_v2\'',
            [telegram_id]
        );
        if (existingClaim.rows.length > 0) {
            await client.query('ROLLBACK');
            return res.json({ success: false, error: 'already_claimed', status: existingClaim.rows[0].status });
        }

        // Count real valid referrals using new condition: referred user must have approved gram claim or gram withdrawal
        const realReferralsRes = await client.query(`
            SELECT COUNT(*) as count FROM users u
            WHERE u.referred_by = $1
            AND (
                EXISTS (SELECT 1 FROM gram_claims gc WHERE gc.telegram_id = u.telegram_id AND gc.status = 'approved')
                OR
                EXISTS (SELECT 1 FROM gram_withdrawals gw WHERE gw.telegram_id = u.telegram_id AND gw.status = 'approved')
            )
        `, [telegram_id]);

        const validReferrals = parseInt(realReferralsRes.rows[0].count) || 0;
        if (validReferrals < 10) {
            await client.query('ROLLBACK');
            return res.json({ success: false, error: 'not_enough_referrals', valid_referrals: validReferrals });
        }

        // Insert claim record (pending admin review)
        await client.query(`
            INSERT INTO special_offer_claims (telegram_id, offer_id, status, valid_referrals_at_claim, claimed_at)
            VALUES ($1, 'invite_20_get_20k_v2', 'pending', $2, NOW())
        `, [telegram_id, validReferrals]);

        await client.query('COMMIT');
        res.json({ success: true, message: 'Claim submitted! Admin will review shortly.' });
    } catch (err) {
        await client.query('ROLLBACK');
        console.error(err);
        res.status(500).json({ error: 'Internal server error' });
    } finally {
        client.release();
    }
});

// GET /api/users/channel-status
router.get('/channel-status', async (req, res) => {
    const rawId = req.query.telegram_id || req.body?.telegram_id;
    if (!rawId) return res.status(400).json({ error: 'telegram_id required' });
    const telegram_id = String(rawId);

    try {
        const uRes = await pool.query('SELECT username FROM users WHERE telegram_id::text = $1', [telegram_id]);
        if (uRes.rows.length > 0 && isChannelVerificationBypassed(uRes.rows[0])) {
            return res.json({
                tasky_official: true,
                tasky_payouts: true,
                alphadrop: true,
                community: true,
                all_joined: true,
                definitive_missing: [],
                api_error_keys: [],
                api_errors: 0
            });
        }

        const liveCheck = await checkAllFourChannels(telegram_id);

        res.json({
            tasky_official: liveCheck.status.tasky_official,
            tasky_payouts: liveCheck.status.tasky_payouts,
            alphadrop: liveCheck.status.alphadrop,
            community: liveCheck.status.community,
            all_joined: liveCheck.allJoined,
            definitive_missing: liveCheck.definitiveMissing.map((m) => m.key),
            api_error_keys: liveCheck.details.filter((d) => d.apiError).map((d) => d.key),
            api_errors: liveCheck.apiErrors
        });
    } catch (error) {
        console.error('Error in /channel-status:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});

// POST /api/users/verify-channels
router.post('/verify-channels', async (req, res) => {
    const rawId = req.body?.telegram_id || req.query?.telegram_id;
    if (!rawId) return res.status(400).json({ error: 'telegram_id required' });
    const telegram_id = String(rawId);
    const { requireTelegramWebApp } = require('../utils/telegramAuth');
    const tgAuth = requireTelegramWebApp(req, res, telegram_id);
    if (!tgAuth.ok) return;

    try {
        const userRes = await pool.query('SELECT * FROM users WHERE telegram_id::text = $1', [telegram_id]);
        if (userRes.rows.length === 0) return res.status(404).json({ error: 'User not found' });

        const existingUser = userRes.rows[0];
        let liveStatus = {
            tasky_official: true,
            community: true,
            tasky_payouts: true,
            alphadrop: true
        };

        // Check live membership across all 4 official channels;
        // block specifically if Telegram definitively confirms user has not joined or left any channel.
        if (BOT_TOKEN && !isChannelVerificationBypassed(existingUser)) {
            const liveCheck = await checkAllFourChannels(telegram_id);
            liveStatus = liveCheck.status;

            if (liveCheck.definitiveMissing.length > 0) {
                return res.status(400).json({
                    error: `You need to join ${liveCheck.definitiveMissing.map(m => m.handle).join(', ')} before verifying.`,
                    missing: liveCheck.definitiveMissing.map(m => m.key),
                    status: liveStatus
                });
            }
        }

        // Credit +200 TASKY only if this user has not previously claimed the channel verification bonus
        const shouldGrantReward = !existingUser.has_verified_channels;
        const client = await pool.connect();
        try {
            await client.query('BEGIN');
            const updateRes = await client.query(`
                UPDATE users 
                SET balance = balance + $2, has_verified_channels = TRUE, channels_v3_verified = TRUE, last_channel_check_at = NOW()
                WHERE telegram_id::text = $1 
                RETURNING *
            `, [telegram_id, shouldGrantReward ? 200 : 0]);
            await client.query('COMMIT');

            const updatedUser = updateRes.rows[0];
            res.json({ 
                success: true, 
                user: updatedUser,
                status: liveStatus,
                new_balance: parseFloat(updatedUser.balance),
                reward_granted: shouldGrantReward,
                message: shouldGrantReward
                    ? 'Verified all 4 channels! +200 TASKY credited.'
                    : 'All 4 official channels verified! Access unlocked.'
            });
        } catch (err) {
            await client.query('ROLLBACK');
            throw err;
        } finally {
            client.release();
        }

    } catch (error) {
        console.error('Error in /verify-channels:', error);
        res.status(500).json({ error: 'Internal server error' });
    }
});

router.checkAllFourChannels = checkAllFourChannels;
router.isChannelVerificationBypassed = isChannelVerificationBypassed;
module.exports = router;
