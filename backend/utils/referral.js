const bot = require('../bot');

function escapeHtml(str) {
    return String(str || '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
}

/**
 * Notifies the referrer with an accurate, upbeat message when a new friend joins via their invite link.
 */
async function sendNewReferralJoinedNotice(referrerTelegramId, referredUser = {}) {
    if (!referrerTelegramId || !bot || bot.isDummy || typeof bot.sendMessage !== 'function') return;
    try {
        const rawName = referredUser.username
            ? `@${referredUser.username}`
            : (referredUser.first_name || 'A new friend');
        const safeName = escapeHtml(rawName);
        const message =
            `🦴 <b>NEW FRIEND JOINED YOUR SQUAD!</b>\n\n` +
            `👤 <b>Invited:</b> ${safeName}\n\n` +
            `🔥 <b>Remind them to complete 3 quick tasks</b> so you unlock <b>+100 DOGS 🦴</b> straight to your DOGS balance!\n\n` +
            `⚡ Keep inviting friends to earn +100 DOGS each!`;

        await bot.sendMessage(String(referrerTelegramId), message, {
            parse_mode: 'HTML',
            reply_markup: {
                inline_keyboard: [
                    [{ text: '🦴 Open Tasky & Track Rewards', web_app: { url: 'https://tasky-v3.vercel.app' } }]
                ]
            }
        });
    } catch (err) {
        console.warn('[Referral] Failed to notify referrer on join:', err.message);
    }
}

/**
 * Credits +100 DOGS (per dogs_campaign settings) to the referrer once
 * the referred user completes at least 3 approved tasks — no ad-watch verification needed.
 */
async function creditDogsReferralOnTaskComplete(dbClient, referredTelegramId) {
    if (!referredTelegramId) return 0;
    const tidStr = String(referredTelegramId);

    try {
        const refUserRes = await dbClient.query(
            'SELECT referred_by, username, first_name FROM users WHERE telegram_id::text = $1',
            [tidStr]
        );
        const referredUser = refUserRes.rows[0];
        const referred_by = referredUser?.referred_by;
        if (!referred_by || String(referred_by) === tidStr) return 0;

        if (referredUser.is_banned) return 0;

        const checkReferrer = await dbClient.query(
            'SELECT referrals_paused, is_banned FROM users WHERE telegram_id::text = $1',
            [String(referred_by)]
        );
        if (checkReferrer.rows[0]?.referrals_paused || checkReferrer.rows[0]?.is_banned) return 0;

        const dogsSettingsRes = await dbClient.query("SELECT value FROM system_settings WHERE key = 'dogs_campaign'");
        const dogsCfg = dogsSettingsRes.rows[0]?.value || { active: true, reward_per_referral: 100, tasks_required: 3 };
        const requiredTasks = Math.max(1, Number(dogsCfg.tasks_required ?? 3));

        const approvedTasksRes = await dbClient.query(
            `SELECT COUNT(*)::int AS cnt,
                    COALESCE(EXTRACT(EPOCH FROM (MAX(completed_at) - MIN(completed_at))), 0)::int AS span_sec
             FROM user_tasks
             WHERE telegram_id::text = $1 AND status = 'approved'`,
            [tidStr]
        );
        const taskCount = approvedTasksRes.rows[0]?.cnt || 0;
        const taskSpanSec = approvedTasksRes.rows[0]?.span_sec || 0;
        if (taskCount < requiredTasks) return 0;
        if (requiredTasks >= 2 && taskSpanSec < 90) {
            console.log(`[Referral DOGS] Skipped +100 DOGS for ${tidStr} -> ${referred_by} (task span ${taskSpanSec}s < 90s)`);
            return 0;
        }

        const dogsReward = Number(dogsCfg.reward_per_referral ?? 100);
        if (dogsCfg.active === false || dogsReward <= 0) return 0;

        const dogsIns = await dbClient.query(
            `INSERT INTO dogs_referral_rewards (referrer_telegram_id, referred_telegram_id, dogs_amount)
             VALUES ($1, $2, $3)
             ON CONFLICT (referred_telegram_id) DO NOTHING
             RETURNING id`,
            [String(referred_by), tidStr, dogsReward]
        );

        if (dogsIns.rowCount > 0) {
            await dbClient.query(
                `UPDATE users SET dogs_balance = COALESCE(dogs_balance, 0) + $1 WHERE telegram_id::text = $2`,
                [dogsReward, String(referred_by)]
            );

            if (bot && !bot.isDummy && typeof bot.sendMessage === 'function') {
                const name = referredUser.username ? `@${referredUser.username}` : (referredUser.first_name || 'Your friend');
                bot.sendMessage(
                    String(referred_by),
                    `🦴 <b>+${dogsReward} DOGS Unlocked!</b>\n\n` +
                    `👤 <b>${name}</b> completed ${requiredTasks} tasks!\n` +
                    `💰 <b>+${dogsReward} DOGS</b> has been added to your floating DOGS Campaign vault.\n\n` +
                    `Open the 🦴 <b>DOGS</b> campaign bubble in Tasky to track & claim automatically!`,
                    { parse_mode: 'HTML' }
                ).catch(() => { });
            }
            return dogsReward;
        }
        return 0;
    } catch (err) {
        console.warn('[Referral] creditDogsReferralOnTaskComplete warning:', err.message);
        return 0;
    }
}

async function checkReferralValidity(client, telegram_id, referred_by) {
    if (!referred_by) return;

    try {
        // Check if referrer is paused
        const checkReferrer = await client.query('SELECT referrals_paused FROM users WHERE telegram_id = $1', [referred_by]);
        const isPaused = checkReferrer.rows[0]?.referrals_paused || false;

        // Check if referral already paid
        const refCheck = await client.query('SELECT reward_paid FROM referrals WHERE referrer_telegram_id = $1::bigint AND referred_telegram_id = $2::bigint', [referred_by, telegram_id]);
        if (refCheck.rowCount === 0 || refCheck.rows[0].reward_paid) return;

        // Count approved Gram claims
        const claimsCountRes = await client.query(
            `SELECT COUNT(*) FROM gram_claims WHERE telegram_id = $1 AND status = 'approved'`,
            [telegram_id]
        );
        const claimsCount = parseInt(claimsCountRes.rows[0].count, 10);

        // Count approved Gram withdrawals
        const withdrawalsCountRes = await client.query(
            `SELECT COUNT(*) FROM gram_withdrawals WHERE telegram_id = $1 AND status = 'approved'`,
            [telegram_id]
        );
        const withdrawalsCount = parseInt(withdrawalsCountRes.rows[0].count, 10);

        const totalValidActions = claimsCount + withdrawalsCount;

        const rulesRes = await client.query('SELECT * FROM referral_rules LIMIT 1');
        const rules = rulesRes.rows[0] || { reward_per_referral: 300, tasks_required_for_valid: 3, spin_reward_per_referral: 1 };

        // Referral is valid if they completed at least 1 withdrawal (either Gram claim or Gram withdrawal)
        if (totalValidActions >= 1) {
            const referrerRes = await client.query(
                'UPDATE referrals SET reward_paid = TRUE WHERE referrer_telegram_id = $1::bigint AND referred_telegram_id = $2::bigint AND reward_paid = FALSE RETURNING *',
                [referred_by, telegram_id]
            );
            if (referrerRes.rowCount > 0 && !isPaused) {
                await client.query(`UPDATE users SET balance = balance + $1, valid_referrals = valid_referrals + 1, spins_available = spins_available + $3 WHERE telegram_id = $2`, [rules.reward_per_referral, referred_by, rules.spin_reward_per_referral]);

                if (bot && bot.sendMessage) {
                    const userRes = await client.query('SELECT username, first_name FROM users WHERE telegram_id = $1', [telegram_id]);
                    const u = userRes.rows[0] || {};
                    const name = u.username ? `@${u.username}` : (u.first_name || 'Your referral');
                    const message = `💰 <b>Referral Reward Unlocked!</b>\n\n` +
                        `👤 <b>${name}</b> is now active!\n\n` +
                        `🎁 <b>You received:</b>\n` +
                        `➕ <b>+${rules.reward_per_referral} TASKY</b>\n` +
                        `➕ <b>+${rules.spin_reward_per_referral} Spin Wheel Ticket${rules.spin_reward_per_referral > 1 ? 's' : ''}</b>\n\n` +
                        `Let's keep the streak going! 🚀`;
                    try { bot.sendMessage(referred_by, message, { parse_mode: 'HTML' }); } catch (e) { }
                }
            }
        }
    } catch (e) {
        console.error('Error checking referral validity:', e);
    }
}

module.exports = { checkReferralValidity, creditDogsReferralOnTaskComplete, sendNewReferralJoinedNotice };
