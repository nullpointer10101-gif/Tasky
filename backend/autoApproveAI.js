const { pool } = require('./db');
const { recalculateTier } = require('./utils/recalculateMachineTier');
const { creditDogsReferralOnTaskComplete } = require('./utils/referral');

let bot;
try {
  bot = require('./bot');
} catch (_) {}

const DEFAULT_TASK_AUTO_APPROVE = {
  enabled: true,
  delayMinutes: 60,
  excludeYoutube: true
};

async function getTaskAutoApproveSettings(dbClient = pool) {
  try {
    const res = await dbClient.query("SELECT value FROM system_settings WHERE key = 'task_auto_approve'");
    if (res.rows.length > 0 && res.rows[0].value) {
      return {
        ...DEFAULT_TASK_AUTO_APPROVE,
        ...res.rows[0].value,
        enabled: res.rows[0].value.enabled !== false,
        delayMinutes: Math.max(5, parseInt(res.rows[0].value.delayMinutes || 60, 10)),
        excludeYoutube: res.rows[0].value.excludeYoutube !== false
      };
    }
  } catch (err) {
    console.warn('[TaskAutoApprove] Failed to load settings:', err.message);
  }
  return DEFAULT_TASK_AUTO_APPROVE;
}

let isRunningAutoApprove = false;

async function runAutoApproveAI() {
  if (isRunningAutoApprove) return;
  isRunningAutoApprove = true;

  const client = await pool.connect();
  try {
    const settings = await getTaskAutoApproveSettings(client);
    if (!settings.enabled) {
      return;
    }

    const ytFilter = settings.excludeYoutube
      ? "AND (t.type IS NULL OR LOWER(t.type) != 'youtube')"
      : '';

    const { rows: pendingTasks } = await client.query(`
      SELECT ut.id as user_task_id, ut.telegram_id, COALESCE(t.reward_dogs, 10) as reward_dogs, COALESCE(t.reward_tasky, 0) as reward_tasky, COALESCE(t.reward_gram, 0) as reward_gram, t.title
      FROM user_tasks ut
      JOIN tasks t ON ut.task_id = t.id
      WHERE ut.status = 'pending'
        AND ut.submitted_at <= NOW() - ($1::int * INTERVAL '1 minute')
        ${ytFilter}
      ORDER BY ut.submitted_at ASC
      LIMIT 25
    `, [settings.delayMinutes]);

    if (pendingTasks.length === 0) {
      return;
    }

    console.log(`[TaskAutoApprove] Auto-approving ${pendingTasks.length} pending task(s) older than ${settings.delayMinutes}m (YT skipped=${settings.excludeYoutube})...`);

    const approvedTids = new Set();

    for (const task of pendingTasks) {
      await client.query('BEGIN');
      try {
        const updRes = await client.query(
          `UPDATE user_tasks
           SET status = 'approved', reviewed_at = NOW(), approved_by = 'auto_1hr'
           WHERE id = $1 AND status = 'pending'
           RETURNING id`,
          [task.user_task_id]
        );
        if (updRes.rowCount === 0) {
          await client.query('ROLLBACK');
          continue;
        }

        const rewardDogs = task.reward_dogs != null ? parseFloat(task.reward_dogs) : 10;
        const rewardTasky = parseFloat(task.reward_tasky || 0);
        const rewardGram = parseFloat(task.reward_gram || 0);

        await client.query(
          `UPDATE users
           SET dogs_balance = COALESCE(dogs_balance, 0) + $1,
               balance = COALESCE(balance, 0) + $2,
               gram_balance = COALESCE(gram_balance, 0) + $3
           WHERE telegram_id::text = $4::text`,
          [rewardDogs, rewardTasky, rewardGram, String(task.telegram_id)]
        );

        await client.query('COMMIT');
        approvedTids.add(String(task.telegram_id));

        if (bot && !bot.isDummy && typeof bot.sendMessage === 'function') {
          const rewardLines = [];
          if (rewardDogs > 0) rewardLines.push(`<b>+${rewardDogs} DOGS</b> 🦴`);
          if (rewardTasky > 0) rewardLines.push(`<b>+${rewardTasky} TASKY</b>`);
          if (rewardGram > 0) rewardLines.push(`<b>+${rewardGram} GRAM</b> 💎`);
          const rewardSummary = rewardLines.length > 0 ? rewardLines.join(' + ') : '<b>+0 DOGS</b>';
          bot.sendMessage(
            task.telegram_id,
            `✅ <b>Task Auto-Approved!</b>\n\nYour submission for <b>"${task.title}"</b> was automatically verified!\n\n${rewardSummary} added to your balance.`,
            { parse_mode: 'HTML' }
          ).catch(() => {});
        }
      } catch (e) {
        await client.query('ROLLBACK');
        console.error(`[TaskAutoApprove] Failed task #${task.user_task_id}:`, e.message);
      }
    }

    for (const tid of approvedTids) {
      try { await recalculateTier(tid); } catch (_) {}
      try { await creditDogsReferralOnTaskComplete(pool, tid); } catch (_) {}
    }

    console.log(`[TaskAutoApprove] Processed ${pendingTasks.length} pending task(s).`);
  } catch (error) {
    console.error('[TaskAutoApprove] Error running job:', error.message);
  } finally {
    client.release();
    isRunningAutoApprove = false;
  }
}

function startAutoApproveAI() {
  const intervalMs = 2 * 60 * 1000; // Check every 2 minutes
  console.log('✅ [TaskAutoApprove] Scheduled every 2m (auto-approves non-YT tasks after 1 hr)');
  setInterval(runAutoApproveAI, intervalMs);
  setTimeout(runAutoApproveAI, 15000);
}

module.exports = {
  startAutoApproveAI,
  runAutoApproveAI,
  getTaskAutoApproveSettings,
  DEFAULT_TASK_AUTO_APPROVE
};
