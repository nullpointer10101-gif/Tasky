const express = require('express');
const router = express.Router();
const { pool } = require('../db');

router.post('/redeem', async (req, res) => {
  const { telegram_id, code } = req.body;

  if (!telegram_id || !code) {
    return res.status(400).json({ success: false, error: 'Telegram ID and Code are required' });
  }

  const { requireTelegramWebApp } = require('../utils/telegramAuth');
  const tgAuth = requireTelegramWebApp(req, res, telegram_id);
  if (!tgAuth.ok) return;

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    // 1. Fetch user
    const userRes = await client.query('SELECT id, balance, is_banned FROM users WHERE telegram_id = $1', [telegram_id]);
    if (userRes.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ success: false, error: 'User not found' });
    }
    if (userRes.rows[0].is_banned) {
      await client.query('ROLLBACK');
      return res.status(403).json({ success: false, error: 'Account suspended' });
    }

    // 2. Fetch promo code with FOR UPDATE to prevent race conditions
    const promoRes = await client.query(
      `SELECT * FROM promo_codes WHERE code = $1 FOR UPDATE`,
      [code.toUpperCase()]
    );

    if (promoRes.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ success: false, error: 'Invalid bounty code' });
    }

    const promo = promoRes.rows[0];

    if (!promo.is_active) {
      await client.query('ROLLBACK');
      return res.status(400).json({ success: false, error: 'This code is no longer active' });
    }

    if (promo.expires_at && new Date() > new Date(promo.expires_at)) {
      await client.query('ROLLBACK');
      return res.status(400).json({ success: false, error: 'This code has expired' });
    }

    if (promo.current_uses >= promo.max_uses) {
      await client.query('ROLLBACK');
      return res.status(400).json({ success: false, error: 'This code has reached its maximum usage limit' });
    }

    // 3. Check if user already claimed
    const claimRes = await client.query(
      'SELECT id FROM user_promo_claims WHERE telegram_id = $1 AND promo_id = $2',
      [telegram_id, promo.id]
    );

    if (claimRes.rows.length > 0) {
      await client.query('ROLLBACK');
      return res.status(400).json({ success: false, error: 'You have already claimed this code' });
    }

    // 3.5 Check referral requirement
    if (promo.require_ref) {
      const refCheck = await client.query(
        `SELECT id FROM referrals 
         WHERE referrer_telegram_id = $1::bigint 
           AND created_at >= $2::timestamptz 
           AND reward_paid = TRUE 
         LIMIT 1`,
        [telegram_id, promo.created_at]
      );

      if (refCheck.rows.length === 0) {
        await client.query('ROLLBACK');
        return res.status(400).json({ 
          success: false, 
          error: 'This code requires 1 valid new referral invited after the code was created. Have your new referral complete at least 3 tasks to become valid.' 
        });
      }
    }

    // 4. Record claim
    await client.query(
      'INSERT INTO user_promo_claims (telegram_id, promo_id) VALUES ($1, $2)',
      [telegram_id, promo.id]
    );

    // 5. Update promo uses
    await client.query(
      'UPDATE promo_codes SET current_uses = current_uses + 1 WHERE id = $1',
      [promo.id]
    );

    // 6. Credit user balances (DOGS, TASKY, GRAM)
    const dogsReward = parseFloat(promo.reward_dogs || 0);
    const taskyReward = parseFloat(promo.reward_amount || 0);
    const gramReward = parseFloat(promo.reward_gram || 0);

    await client.query(
      `UPDATE users
       SET dogs_balance = COALESCE(dogs_balance, 0) + $1,
           balance = COALESCE(balance, 0) + $2,
           gram_balance = COALESCE(gram_balance, 0) + $3
       WHERE telegram_id = $4`,
      [dogsReward, taskyReward, gramReward, telegram_id]
    );

    await client.query('COMMIT');

    const rewardParts = [];
    if (dogsReward > 0) rewardParts.push(`${dogsReward} DOGS 🦴`);
    if (taskyReward > 0) rewardParts.push(`${taskyReward} TASKY`);
    if (gramReward > 0) rewardParts.push(`${gramReward} GRAM 💎`);
    const summaryText = rewardParts.length > 0 ? rewardParts.join(' + ') : '0 DOGS';

    res.json({
      success: true,
      reward_dogs: dogsReward,
      reward_amount: taskyReward,
      reward_gram: gramReward,
      message: `Successfully redeemed ${summaryText}!`
    });

  } catch (error) {
    await client.query('ROLLBACK');
    console.error('Error redeeming promo code:', error);
    res.status(500).json({ success: false, error: 'Internal server error' });
  } finally {
    client.release();
  }
});

module.exports = router;
