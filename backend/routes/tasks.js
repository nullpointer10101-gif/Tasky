const express = require('express');
const router = express.Router();
const { pool } = require('../db');
const bot = require('../bot');
const { recalculateTier } = require('../utils/recalculateMachineTier');
const { creditDogsReferralOnTaskComplete } = require('../utils/referral');

// Admin Middleware
const isAdmin = (req, res, next) => {
    const adminId = process.env.ADMIN_TELEGRAM_ID;
    const reqAdminId = req.headers['x-admin-id'] || req.body.admin_telegram_id;
    if (!adminId || (reqAdminId !== adminId && reqAdminId !== parseInt(adminId))) {
        return res.status(403).json({ error: 'Forbidden' });
    }
    next();
};

// ─── GET /api/tasks/latest-post ──────────────────────────────────────────
router.get('/latest-post', async (req, res) => {
    try {
        const { channel } = req.query;
        if (!channel) return res.status(400).json({ error: 'Channel is required' });
        
        const response = await fetch(`https://t.me/s/${channel}`);
        const html = await response.text();
        
        // Find all data-post="channel/id"
        const regex = new RegExp(`data-post="${channel}\\/(\\d+)"`, 'gi');
        const matches = [...html.matchAll(regex)];
        
        if (matches.length > 0) {
            // Get the last match which is usually the latest post on the page
            const latestId = matches[matches.length - 1][1];
            return res.json({ latestUrl: `https://t.me/${channel}/${latestId}` });
        }
        
        // Fallback to just the channel if no posts found
        return res.json({ latestUrl: `https://t.me/${channel}` });
    } catch (e) {
        console.error('Error fetching latest post:', e);
        return res.status(500).json({ error: 'Failed to fetch latest post' });
    }
});

// ─── GET /api/tasks ────────────────────────────────────────────────────────
router.get('/', async (req, res) => {
    const { telegram_id } = req.query;
    try {
        let queryStr = 'SELECT * FROM tasks WHERE is_active = TRUE';
        const adminId = process.env.ADMIN_TELEGRAM_ID;
        if (!telegram_id || (adminId && telegram_id.toString() !== adminId.toString())) {
            queryStr += ' AND admin_only = FALSE';
        }
        queryStr += ' ORDER BY is_featured DESC, created_at DESC';
        const tasksRes = await pool.query(queryStr);
        let tasks = tasksRes.rows;

        if (telegram_id) {
            // Fetch user info for audience targeting
            const uRes = await pool.query('SELECT created_at, username FROM users WHERE telegram_id = $1', [telegram_id]);
            const userRecord = uRes.rows[0] || null;

            // Filter tasks by target audience
            tasks = tasks.filter(t => {
                const audience = t.target_audience || 'all';
                if (audience === 'all') return true;

                if (audience === 'new_users') {
                    if (!userRecord || !userRecord.created_at) return true;
                    const daysOld = (Date.now() - new Date(userRecord.created_at).getTime()) / (1000 * 60 * 60 * 24);
                    const maxDays = t.new_user_days != null ? parseInt(t.new_user_days, 10) : 7;
                    return daysOld <= maxDays;
                }

                if (audience === 'specific_users') {
                    if (!t.target_user_ids) return false;
                    const targets = t.target_user_ids.split(',').map(s => s.trim().toLowerCase().replace(/^@/, ''));
                    const userTid = telegram_id.toString().toLowerCase();
                    const userName = (userRecord?.username || '').toLowerCase().replace(/^@/, '');
                    return targets.includes(userTid) || (userName && targets.includes(userName));
                }

                return true;
            });

            // Return task_id + status + submitted_at so frontend knows pending/approved too
            const completedRes = await pool.query(
                `SELECT ut.task_id, ut.status, ut.submitted_at, t.is_daily 
                 FROM user_tasks ut 
                 JOIN tasks t ON ut.task_id = t.id 
                 WHERE ut.telegram_id = $1 
                 ORDER BY ut.submitted_at DESC`,
                [telegram_id]
            );
            const submissionMap = {};
            const lastSubmissionTimeMap = {};
            completedRes.rows.forEach(r => { 
                if (!submissionMap[r.task_id]) {
                    submissionMap[r.task_id] = r.status; 
                    lastSubmissionTimeMap[r.task_id] = r.submitted_at;
                }
            });

            // Get ad completion counts for the last 24 hours (including stealth rejected ones to hide the logic from user)
            const adCountsRes = await pool.query(
                `SELECT task_id, COUNT(*) as count, MAX(submitted_at) as last_ad_time FROM user_tasks WHERE telegram_id = $1 AND status IN ('approved', 'rejected', 'pending') AND submitted_at >= NOW() - INTERVAL '24 hours' GROUP BY task_id`,
                [telegram_id]
            );
            const adCountMap = {};
            adCountsRes.rows.forEach(r => { adCountMap[r.task_id] = { count: parseInt(r.count), last_ad_time: r.last_ad_time }; });

            const result = tasks.map(t => {
                if (t.verification_type === 'auto_ad') {
                    const timesCompleted = adCountMap[t.id]?.count || 0;
                    const lastAdTime = adCountMap[t.id]?.last_ad_time || null;
                    if (timesCompleted < 60) {
                        return {
                            ...t,
                            completed: false,
                            submission_status: null,
                            last_ad_time: lastAdTime,
                            subtitle: `${timesCompleted}/60 completed in last 24h.${t.subtitle ? ' ' + t.subtitle : ''}`
                        };
                    }
                }
                let completed = submissionMap[t.id] === 'approved';
                let submission_status = submissionMap[t.id] || null;

                const isRepeatableTask = Boolean(
                    t.is_daily === true ||
                    t.type === 'daily' ||
                    t.type === 'hourly' ||
                    t.id === 17 ||
                    (t.title && t.title.toLowerCase().includes('react to our latest post'))
                );
                const cooldownHours = isRepeatableTask
                    ? (t.cooldown_hours != null
                        ? parseFloat(t.cooldown_hours)
                        : ((t.id === 17 || (t.title && t.title.toLowerCase().includes('react to our latest post')) || t.type === 'hourly') ? 1 : 24))
                    : null;

                if (cooldownHours && submission_status) {
                    const lastSubTime = new Date(lastSubmissionTimeMap[t.id]);
                    const hoursSinceSub = (new Date() - lastSubTime) / (1000 * 60 * 60);
                    if (hoursSinceSub >= cooldownHours) {
                        completed = false;
                        submission_status = null;
                    }
                }

                return {
                    ...t,
                    completed,
                    submission_status,
                };
            });
            return res.json(result);
        }

        res.json(tasks);
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Internal server error' });
    }
});

// ─── POST /api/tasks/complete ──────────────────────────────────────────────
// Updated: checks proof_required; proof tasks go pending, no-proof tasks auto-approve
router.post('/complete', async (req, res) => {
    const { telegram_id, task_id, proof_screenshot_url } = req.body;
    if (!telegram_id || !task_id) return res.status(400).json({ error: 'Missing params' });

    const { requireTelegramWebApp } = require('../utils/telegramAuth');
    const tgAuth = requireTelegramWebApp(req, res, telegram_id);
    if (!tgAuth.ok) return;

    const client = await pool.connect();
    try {
        await client.query('BEGIN');

        // Get task first so we know its type
        const taskRes = await client.query(
            'SELECT * FROM tasks WHERE id = $1 AND is_active = TRUE',
            [task_id]
        );
        if (taskRes.rows.length === 0) {
            await client.query('ROLLBACK');
            return res.status(404).json({ error: 'Task not found or inactive' });
        }
        const task = taskRes.rows[0];

        // Check if already submitted (unless it's an auto_ad which allows 60 per 24 hours)
        let existingTask = null;
        if (task.verification_type === 'auto_ad') {
            const adCountRes = await client.query(
                "SELECT COUNT(*), MAX(submitted_at) as last_ad_time FROM user_tasks WHERE telegram_id = $1 AND task_id = $2 AND status IN ('approved', 'rejected', 'pending') AND submitted_at >= NOW() - INTERVAL '24 hours'",
                [telegram_id, task_id]
            );
            if (parseInt(adCountRes.rows[0].count) >= 60) {
                await client.query('ROLLBACK');
                return res.status(400).json({ error: 'Ad limit reached (60 ads per 24 hours). Please wait.' });
            }

            const lastAdTime = adCountRes.rows[0].last_ad_time;
            if (lastAdTime) {
                const secondsSinceLastAd = (new Date() - new Date(lastAdTime)) / 1000;
                if (secondsSinceLastAd < 4) {
                    const timeLeft = Math.ceil(4 - secondsSinceLastAd);
                    await client.query('ROLLBACK');
                    return res.status(429).json({ error: `Please wait ${timeLeft} seconds before watching another ad.` });
                }
            }
        } else {
            const checkRes = await client.query(
                'SELECT * FROM user_tasks WHERE telegram_id = $1 AND task_id = $2 ORDER BY submitted_at DESC LIMIT 1',
                [telegram_id, task_id]
            );
            if (checkRes.rows.length > 0) {
                existingTask = checkRes.rows[0];
                if (existingTask.status !== 'rejected') {
                    const isRepeatableTask = Boolean(
                        task.is_daily === true ||
                        task.type === 'daily' ||
                        task.type === 'hourly' ||
                        task.id === 17 ||
                        (task.title && task.title.toLowerCase().includes('react to our latest post'))
                    );
                    const cooldownHours = isRepeatableTask
                        ? (task.cooldown_hours != null
                            ? parseFloat(task.cooldown_hours)
                            : ((task.id === 17 || (task.title && task.title.toLowerCase().includes('react to our latest post')) || task.type === 'hourly') ? 1 : 24))
                        : null;

                    if (cooldownHours) {
                        const hoursSinceSub = (new Date() - new Date(existingTask.submitted_at)) / (1000 * 60 * 60);
                        if (hoursSinceSub < cooldownHours) {
                            const minutesLeft = Math.ceil((cooldownHours - hoursSinceSub) * 60);
                            await client.query('ROLLBACK');
                            return res.status(400).json({ 
                                error: cooldownHours === 1 
                                    ? `You can complete this task again in ${minutesLeft} minute(s).` 
                                    : `You can only complete this task once every ${cooldownHours} hours.` 
                            });
                        }
                    } else {
                        await client.query('ROLLBACK');
                        return res.status(400).json({
                            error: existingTask.status === 'approved' 
                                ? 'Task already completed' 
                                : 'Task completion is pending review'
                        });
                    }
                }
            }
        }

        // Get user
        const userRes = await client.query(
            'SELECT * FROM users WHERE telegram_id = $1',
            [telegram_id]
        );
        if (userRes.rows.length === 0) {
            await client.query('ROLLBACK');
            return res.status(404).json({ error: 'User not found' });
        }
        const user = userRes.rows[0];
        if (user.is_banned) {
            await client.query('ROLLBACK');
            return res.status(403).json({ error: 'Account suspended' });
        }

        // Global anti-bot cooldown across non-ad tasks: minimum 8s between task completions
        if (task.verification_type !== 'auto_ad') {
            const globalSubRes = await client.query(
                `SELECT MAX(submitted_at) AS last_sub
                 FROM user_tasks
                 WHERE telegram_id = $1 AND status IN ('approved', 'pending')`,
                [telegram_id]
            );
            const lastSub = globalSubRes.rows[0]?.last_sub;
            if (lastSub) {
                const secsSinceLast = (Date.now() - new Date(lastSub).getTime()) / 1000;
                if (secsSinceLast < 8) {
                    const waitLeft = Math.ceil(8 - secsSinceLast);
                    await client.query('ROLLBACK');
                    return res.status(429).json({ error: `Please wait ${waitLeft} second(s) before completing another task.` });
                }
            }
        }

        if (task.verification_type === 'auto_telegram' || task.verification_type === 'none' || task.verification_type === 'auto_referral' || task.verification_type === 'auto_ad' || task.verification_type === 'timer_10s' || task.verification_type === 'telegram_suffix') {
            if (task.verification_type === 'auto_referral') {
                if (user.valid_referrals < 5) {
                    await client.query('ROLLBACK');
                    return res.status(400).json({ error: `You need at least 5 valid referrals to complete this task. You have ${user.valid_referrals}.` });
                }
            }

            if (task.verification_type === 'telegram_suffix') {
                let chat = null;
                try {
                    if (bot && bot.getChat) {
                        chat = await bot.getChat(telegram_id);
                    }
                } catch (e) {
                    console.log('Bot getChat failed for suffix check (falling back to user payload):', e.message);
                }

                const tgUser = req.body.telegram_user || {};
                const fName = (chat?.first_name || tgUser.first_name || user.first_name || '').trim();
                const lName = (chat?.last_name || tgUser.last_name || '').trim();
                const fullName = `${fName} ${lName}`.toLowerCase();

                // Check for Tasky presence anywhere in the user's name
                const hasSuffix = fullName.includes('tasky') || 
                                  fullName.includes('🐾') || 
                                  fName.toLowerCase().includes('tasky') || 
                                  lName.toLowerCase().includes('tasky');

                if (!hasSuffix) {
                    await client.query('ROLLBACK');
                    return res.status(400).json({ error: "Verification failed. We couldn't find '| Tasky 🐾' in your Telegram profile name. Please go to Telegram Settings -> Edit Name, add '| Tasky 🐾' to your name, and click Verify Suffix again." });
                }

                // Update users table in background if name changed
                if (fName && fName !== user.first_name) {
                    pool.query('UPDATE users SET first_name = $1 WHERE telegram_id = $2', [fName, telegram_id]).catch(() => {});
                }
            }

            // ── Auto-verified: approve and pay ────────────────────────────
            const reward = parseFloat(task.reward_tasky || 0);
            const rewardDogs = task.reward_dogs != null ? parseFloat(task.reward_dogs) : 10;
            const rewardGram = parseFloat(task.reward_gram || 0);
            
            let finalStatus = 'approved';

            await client.query(`
                INSERT INTO user_tasks (telegram_id, task_id, status, submitted_at, reviewed_at, proof_screenshot_url, rejection_reason, approved_by)
                VALUES ($1, $2, $3, NOW(), NOW(), 'auto_verified_by_bot', null, 'auto')
            `, [telegram_id, task_id, finalStatus]);

            let updatedUser = { rows: [user] };

            if (task.verification_type === 'auto_ad') {
                updatedUser = await client.query(
                    `UPDATE users
                     SET dogs_balance = COALESCE(dogs_balance, 0) + $1,
                         balance = COALESCE(balance, 0) + $2,
                         total_ads_watched = COALESCE(total_ads_watched, 0) + 1
                     WHERE telegram_id = $3
                     RETURNING balance, gram_balance, dogs_balance`,
                    [rewardDogs, reward, telegram_id]
                );
                await client.query(
                    'INSERT INTO ad_views (telegram_id, ad_type) VALUES ($1, $2)',
                    [telegram_id, 'task_ad']
                );
            } else if (rewardDogs > 0 || reward > 0 || rewardGram > 0) {
                updatedUser = await client.query(
                    `UPDATE users
                     SET dogs_balance = COALESCE(dogs_balance, 0) + $1,
                         balance = COALESCE(balance, 0) + $2,
                         gram_balance = COALESCE(gram_balance, 0) + $3
                     WHERE telegram_id = $4
                     RETURNING balance, gram_balance, dogs_balance`,
                    [rewardDogs, reward, rewardGram, telegram_id]
                );
            }

            await client.query('COMMIT');
            await creditDogsReferralOnTaskComplete(pool, telegram_id);
            const newBalance = parseFloat(updatedUser.rows[0].balance || 0);
            const newDogsBalance = parseFloat(updatedUser.rows[0].dogs_balance || 0);
            if (bot && bot.sendMessage && task.verification_type !== 'auto_ad') {
                try { 
                    const parts = [];
                    if (rewardDogs > 0) parts.push(`${rewardDogs} DOGS 🦴`);
                    if (reward > 0) parts.push(`${reward} TASKY`);
                    if (rewardGram > 0) parts.push(`${rewardGram} GRAM 💎`);
                    const rewardSummary = parts.length > 0 ? parts.join(' + ') : '0 DOGS';
                    bot.sendMessage(telegram_id, `🎉 You completed "${task.title}" and earned ${rewardSummary}!`); 
                } catch (e) {}
            }
            if (reward > 0) {
                await recalculateTier(telegram_id);
            }
            return res.json({ 
                status: 'approved', 
                new_balance: newBalance,
                dogs_balance: newDogsBalance,
                dogs_earned: rewardDogs,
                tokens_earned: reward,
                gram_balance: parseFloat(updatedUser.rows[0].gram_balance || 0),
                reward_gram: rewardGram
            });

        } else if (task.verification_type === 'proof_url' || task.verification_type === 'proof_username') {
            let proof_data = req.body.proof_url;
            let adminMessage = '';
            
            if (task.verification_type === 'proof_url') {
                if (!proof_data || !/^https?:\/\//i.test(proof_data)) {
                    await client.query('ROLLBACK');
                    return res.status(400).json({ error: 'Valid URL is required as proof' });
                }
                adminMessage = `📋 New URL submission from @${user.username || user.first_name} for task: ${task.title}\nProof: ${proof_data}`;
            } else if (task.verification_type === 'proof_username') {
                if (!proof_data || proof_data.trim().length < 2) {
                    await client.query('ROLLBACK');
                    return res.status(400).json({ error: 'Username is required as proof' });
                }
                proof_data = proof_data.trim();
                proof_data = proof_data.startsWith('@') ? proof_data : '@' + proof_data;
                adminMessage = `📋 New follow verification from @${user.username || user.first_name} for task: ${task.title}\nX Handle submitted: ${proof_data}`;
            }

            let userTaskId;
            if (existingTask) {
                const result = await client.query(`
                    UPDATE user_tasks SET status = 'pending', proof_screenshot_url = $3, submitted_at = NOW()
                    WHERE telegram_id = $1 AND task_id = $2
                    RETURNING id
                `, [telegram_id, task_id, proof_data]);
                userTaskId = result.rows[0].id;
            } else {
                const result = await client.query(`
                    INSERT INTO user_tasks (telegram_id, task_id, status, proof_screenshot_url, submitted_at)
                    VALUES ($1, $2, 'pending', $3, NOW())
                    RETURNING id
                `, [telegram_id, task_id, proof_data]);
                userTaskId = result.rows[0].id;
            }

            await client.query('COMMIT');

            // Task verification is reviewed directly in Admin Panel (DM notifications disabled)
            return res.json({ status: 'pending', message: 'Submitted for review' });

        } else {
            // Default to proof_screenshot logic
            if (!proof_screenshot_url || (!proof_screenshot_url.startsWith('http') && !proof_screenshot_url.includes('/uploads/'))) {
                await client.query('ROLLBACK');
                return res.status(400).json({ error: 'Screenshot proof required' });
            }

            let userTaskId;
            if (existingTask) {
                const result = await client.query(`
                    UPDATE user_tasks SET status = 'pending', proof_screenshot_url = $3, submitted_at = NOW()
                    WHERE telegram_id = $1 AND task_id = $2
                    RETURNING id
                `, [telegram_id, task_id, proof_screenshot_url]);
                userTaskId = result.rows[0].id;
            } else {
                const result = await client.query(`
                    INSERT INTO user_tasks (telegram_id, task_id, status, proof_screenshot_url, submitted_at)
                    VALUES ($1, $2, 'pending', $3, NOW())
                    RETURNING id
                `, [telegram_id, task_id, proof_screenshot_url]);
                userTaskId = result.rows[0].id;
            }

            await client.query('COMMIT');

            // Task verification is reviewed directly in Admin Panel (DM notifications disabled)
            return res.json({ status: 'pending', message: 'Submitted for review' });
        }

    } catch (err) {
        await client.query('ROLLBACK');
        console.error(err);
        res.status(500).json({ error: 'Internal server error' });
    } finally {
        client.release();
    }
});

// ─── GET /api/tasks/my-submissions/:telegram_id ────────────────────────────
router.get('/my-submissions/:telegram_id(\\d+)', async (req, res) => {
    try {
        const { rows } = await pool.query(`
            SELECT ut.id, ut.task_id, ut.status, ut.proof_screenshot_url,
                   ut.submitted_at, ut.reviewed_at, ut.rejection_reason, ut.approved_by,
                   t.title, COALESCE(t.reward_dogs, 10) as reward_dogs, t.reward_tasky, t.reward_gram, t.icon, t.type, t.x_subtype, t.verification_type
            FROM user_tasks ut
            JOIN tasks t ON ut.task_id = t.id
            WHERE ut.telegram_id = $1
            ORDER BY ut.submitted_at DESC
        `, [req.params.telegram_id]);
        res.json(rows);
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Internal server error' });
    }
});

// ─── GET /api/tasks/admin/pending ─────────────────────────────────────────
router.get('/admin/pending', isAdmin, async (req, res) => {
    try {
        const { rows } = await pool.query(`
            SELECT ut.id, ut.telegram_id, ut.task_id, ut.proof_screenshot_url,
                   ut.submitted_at, ut.status,
                   u.username, u.first_name,
                   t.title, COALESCE(t.reward_dogs, 10) as reward_dogs, t.reward_tasky, COALESCE(t.reward_gram, 0) as reward_gram, t.verification_type, t.x_subtype
            FROM user_tasks ut
            JOIN users u ON ut.telegram_id = u.telegram_id
            JOIN tasks t ON ut.task_id = t.id
            WHERE ut.status = 'pending' AND t.verification_type IN ('proof_screenshot', 'proof_url', 'proof_username')
            ORDER BY ut.submitted_at ASC
        `);
        // The frontend will label it as "Screenshot" or "Proof URL" based on t.verification_type
        res.json(rows);
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Internal server error' });
    }
});

// ─── POST /api/tasks/admin/review ─────────────────────────────────────────
router.post('/admin/review', isAdmin, async (req, res) => {
    const { user_task_id, decision, rejection_reason } = req.body;
    if (!user_task_id || !decision) return res.status(400).json({ error: 'Missing params' });
    if (!['approve', 'reject', 'retry'].includes(decision)) return res.status(400).json({ error: 'Invalid decision' });

    const client = await pool.connect();
    try {
        await client.query('BEGIN');

        // Get the user_task with task + user info
        const utRes = await client.query(`
            SELECT ut.*, COALESCE(t.reward_dogs, 10) as reward_dogs, COALESCE(t.reward_tasky, 0) as reward_tasky, COALESCE(t.reward_gram, 0) as reward_gram, t.title,
                   u.username, u.first_name, u.referred_by, u.valid_referrals
            FROM user_tasks ut
            JOIN tasks t ON ut.task_id = t.id
            JOIN users u ON ut.telegram_id = u.telegram_id
            WHERE ut.id = $1
        `, [user_task_id]);

        if (utRes.rows.length === 0) {
            await client.query('ROLLBACK');
            return res.status(404).json({ error: 'Submission not found' });
        }
        const ut = utRes.rows[0];

        if (ut.status !== 'pending') {
            await client.query('ROLLBACK');
            return res.status(400).json({ error: `Already ${ut.status}` });
        }

        if (decision === 'approve') {
            const rewardDogs = ut.reward_dogs != null ? parseFloat(ut.reward_dogs) : 10;
            const rewardTasky = parseFloat(ut.reward_tasky || 0);
            const rewardGram = parseFloat(ut.reward_gram || 0);

            // Approve + pay (mark as admin-approved)
            await client.query(`
                UPDATE user_tasks
                SET status = 'approved', reviewed_at = NOW(), approved_by = 'admin'
                WHERE id = $1
            `, [user_task_id]);

            await client.query(
                `UPDATE users
                 SET dogs_balance = COALESCE(dogs_balance, 0) + $1,
                     balance = COALESCE(balance, 0) + $2,
                     gram_balance = COALESCE(gram_balance, 0) + $3
                 WHERE telegram_id = $4`,
                [rewardDogs, rewardTasky, rewardGram, ut.telegram_id]
            );

            await client.query('COMMIT');
            await creditDogsReferralOnTaskComplete(pool, ut.telegram_id);

            if (bot && bot.sendMessage) {
                try {
                    const parts = [];
                    if (rewardDogs > 0) parts.push(`+${rewardDogs} DOGS 🦴`);
                    if (rewardTasky > 0) parts.push(`+${rewardTasky} TASKY`);
                    if (rewardGram > 0) parts.push(`+${rewardGram} GRAM 💎`);
                    const rewardSummary = parts.length > 0 ? parts.join(' + ') : '+0 DOGS';
                    bot.sendMessage(ut.telegram_id, `✅ Task approved! "${ut.title}" — ${rewardSummary} added to your balance.`);
                    
                    // Send hype notification to community group
                    const name = ut.username ? `@${ut.username}` : ut.first_name;
                    const hypeParts = [];
                    if (rewardDogs > 0) hypeParts.push(`${rewardDogs} DOGS`);
                    if (rewardTasky > 0) hypeParts.push(`${rewardTasky} TASKY`);
                    if (rewardGram > 0) hypeParts.push(`${rewardGram} GRAM`);
                    const hypeSummary = hypeParts.length > 0 ? hypeParts.join(' + ') : '0 DOGS';
                    bot.sendMessage('@TaskyOfficialCommunity', `🔥 *${name}* just received *${hypeSummary}* for completing a task! 🚀\n\n💰 Complete tasks and earn now!`, { parse_mode: 'Markdown' });
                } catch (e) {
                    console.error('Error sending hype message:', e);
                }
            }

            if (rewardTasky > 0) {
                await recalculateTier(ut.telegram_id);
                if (ut.referred_by) await recalculateTier(ut.referred_by);
            }

            res.json({ status: 'approved', reward_paid: rewardDogs, reward_dogs: rewardDogs, reward_tasky: rewardTasky });

        } else if (decision === 'retry') {
            // Delete the submission so the user can try again
            await client.query(`
                DELETE FROM user_tasks
                WHERE id = $1
            `, [user_task_id]);

            await client.query('COMMIT');

            if (bot && bot.sendMessage) {
                try {
                    bot.sendMessage(ut.telegram_id,
                        `🔄 Task returned: "${ut.title}"\nReason: ${rejection_reason || 'Please review the requirements and submit again.'}\nYou can now try again!`
                    );
                } catch (e) {}
            }

            res.json({ status: 'retry' });
        } else {
            // Reject — no balance change, permanent
            await client.query(`
                UPDATE user_tasks
                SET status = 'rejected', reviewed_at = NOW(), rejection_reason = $1
                WHERE id = $2
            `, [rejection_reason || 'Does not meet requirements', user_task_id]);

            await client.query('COMMIT');

            if (bot && bot.sendMessage) {
                try {
                    bot.sendMessage(ut.telegram_id,
                        `❌ Task rejected: "${ut.title}"\nReason: ${rejection_reason || 'Does not meet requirements'}`
                    );
                } catch (e) {}
            }

            res.json({ status: 'rejected' });
        }

    } catch (err) {
        await client.query('ROLLBACK');
        console.error(err);
        res.status(500).json({ error: 'Internal server error' });
    } finally {
        client.release();
    }
});

// ─── POST /api/tasks/admin/create ─────────────────────────────────────────
router.post('/admin/create', isAdmin, async (req, res) => {
    const { 
        title, subtitle, type, reward_dogs, reward_tasky, action_url, is_featured, 
        verification_type, telegram_chat_id, x_subtype, category,
        target_audience, target_user_ids, new_user_days
    } = req.body;
    try {
        const parsedDogs = reward_dogs != null && reward_dogs !== '' ? parseFloat(reward_dogs) : 10;
        const insertRes = await pool.query(`
            INSERT INTO tasks (
                title, subtitle, type, reward_dogs, reward_tasky, action_url, is_featured, 
                verification_type, telegram_chat_id, x_subtype, category,
                target_audience, target_user_ids, new_user_days
            )
            VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14) RETURNING *
        `, [
            title, subtitle, type, Number.isFinite(parsedDogs) ? parsedDogs : 10, reward_tasky || 0, action_url, is_featured || false, 
            verification_type || 'proof_screenshot', telegram_chat_id || null, 
            x_subtype || null, category || 'internal',
            target_audience || 'all', target_user_ids || null,
            new_user_days ? parseInt(new_user_days, 10) : 7
        ]);
        res.json(insertRes.rows[0]);
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Internal server error' });
    }
});

// ─── POST /api/tasks/admin/deactivate ─────────────────────────────────────
router.post('/admin/deactivate', isAdmin, async (req, res) => {
    const { task_id } = req.body;
    try {
        const updateRes = await pool.query('UPDATE tasks SET is_active = FALSE WHERE id = $1 RETURNING *', [task_id]);
        if (updateRes.rows.length === 0) return res.status(404).json({ error: 'Task not found' });
        res.json(updateRes.rows[0]);
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Internal server error' });
    }
});

module.exports = router;
