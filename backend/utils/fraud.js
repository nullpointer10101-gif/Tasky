const { Address } = require('@ton/core');

function getTonAddressVariants(addr) {
  const clean = String(addr || '').trim();
  if (!clean) return [];
  try {
    const parsed = Address.parse(clean);
    return Array.from(new Set([
      clean,
      parsed.toString({ bounceable: false, urlSafe: true }),
      parsed.toString({ bounceable: true, urlSafe: true }),
      parsed.toRawString(),
      parsed.toRawString().toLowerCase(),
    ]));
  } catch {
    return [clean];
  }
}

async function checkFraud(telegram_id, walletAddress, client, adsWatchedToday = 0) {
  const flags = [];

  // 0. Admin-verified Trusted / Unsuspicious user bypasses heuristic fraud flags
  const selfRes = await client.query(
    `SELECT referred_by, created_at, COALESCE(total_ads_watched, 0) AS total_ads_watched,
            COALESCE(is_trusted_dogs, FALSE) AS is_trusted_dogs
     FROM users WHERE telegram_id::text = $1`,
    [String(telegram_id)]
  );
  const selfUser = selfRes.rows[0];
  if (selfUser?.is_trusted_dogs) {
    return { flagged: false, reason: null };
  }

  // 1. Same TON or Gram wallet (including UQ/EQ/raw forms) used by 2+ different telegram accounts
  const walletVariants = getTonAddressVariants(walletAddress);
  if (walletVariants.length > 0) {
    const walletDupRes = await client.query(
      `SELECT COUNT(DISTINCT telegram_id) as cnt FROM users WHERE wallet_address = ANY($1) OR gram_wallet_address = ANY($1)`,
      [walletVariants]
    );
    if (parseInt(walletDupRes.rows[0]?.cnt || 0) > 1) {
      flags.push('wallet_shared_across_users');
    }

    const claimDupRes = await client.query(
      `SELECT COUNT(DISTINCT telegram_id) as cnt FROM gram_claims WHERE gram_wallet_address = ANY($1) AND telegram_id != $2`,
      [walletVariants, telegram_id]
    );
    if (parseInt(claimDupRes.rows[0]?.cnt || 0) > 0) {
      flags.push('wallet_previously_claimed_by_another_user');
    }

    const wdDupRes = await client.query(
      `SELECT COUNT(DISTINCT telegram_id) as cnt FROM dogs_withdrawals WHERE wallet_address = ANY($1) AND telegram_id::text != $2 AND status IN ('approved', 'pending', 'processing')`,
      [walletVariants, String(telegram_id)]
    );
    if (parseInt(wdDupRes.rows[0]?.cnt || 0) > 0) {
      flags.push('wallet_previously_withdrawn_by_another_user');
    }
  }

  // 2. Rapid Ad Clustering Check (Anti-Script / Anti-Bot)
  // Audit time gaps between consecutive unclaimed ad views in the last 24h (excluding reactor_usl)
  const adTimestampsRes = await client.query(
    `SELECT created_at FROM ad_views
     WHERE telegram_id = $1 
       AND claimed = FALSE 
       AND ad_type IN ('gram_ad', 'gram_gigapub', 'gram_adexium', 'gram_monetag', 'gram_taddy')
       AND created_at >= NOW() - INTERVAL '24 hours'
     ORDER BY created_at ASC`,
    [telegram_id]
  );

  const adRows = adTimestampsRes.rows;
  if (adRows.length >= 15) {
    let fastGapsCount = 0;
    let totalGapsSec = 0;

    for (let i = 1; i < adRows.length; i++) {
      const prev = new Date(adRows[i - 1].created_at).getTime();
      const curr = new Date(adRows[i].created_at).getTime();
      const gapSec = (curr - prev) / 1000;
      totalGapsSec += gapSec;
      if (gapSec < 4) {
        fastGapsCount++;
      }
    }

    const avgGapSec = totalGapsSec / (adRows.length - 1);
    if (avgGapSec < 5.0) {
      flags.push(`rapid_ad_cluster:avg_${avgGapSec.toFixed(1)}s`);
    } else if (fastGapsCount >= 15) {
      flags.push(`fast_ad_bursts:${fastGapsCount}_under_4s`);
    }
  }

  // 3. Referrals all joined in the same 24h window (referral farming)
  const refFarmRes = await client.query(
    `SELECT COUNT(*) as total,
            SUM(CASE WHEN created_at >= NOW() - INTERVAL '24 hours' THEN 1 ELSE 0 END) as recent
     FROM users WHERE referred_by::text = $1`,
    [String(telegram_id)]
  );
  const totalRefs = parseInt(refFarmRes.rows[0]?.total || 0);
  const recentRefs = parseInt(refFarmRes.rows[0]?.recent || 0);
  if (totalRefs > 0 && totalRefs === recentRefs && totalRefs >= 5) {
    flags.push('referral_farm');
  }

  // 4. Child bot-farm cluster check (only applies if this child has < 5 ads watched & no paid plan,
  // so genuine ad-watching users referred by large public promoters are NOT false-flagged)
  if (selfUser) {
    const selfAdsWatched = parseInt(selfUser.total_ads_watched || 0, 10);
    const adminIds = new Set(['6446145632', '8823265955', String(process.env.ADMIN_TELEGRAM_ID || '')]);
    if (selfUser.referred_by && !adminIds.has(String(selfUser.referred_by)) && selfAdsWatched < 5) {
      const refIdStr = String(selfUser.referred_by);
      const clusterRes = await client.query(
        `SELECT COUNT(*) AS sib_24h,
                SUM(CASE WHEN COALESCE(total_ads_watched, 0) = 0 THEN 1 ELSE 0 END) AS sib_zero_ad_24h
         FROM users
         WHERE referred_by::text = $1 AND created_at >= NOW() - INTERVAL '24 hours'`,
        [refIdStr]
      );
      const sib24h = parseInt(clusterRes.rows[0]?.sib_24h || 0, 10);
      const sibZeroAd24h = parseInt(clusterRes.rows[0]?.sib_zero_ad_24h || 0, 10);

      const sibWithdrawRes = await client.query(
        `SELECT COUNT(DISTINCT w.telegram_id) AS sib_withdraws
         FROM dogs_withdrawals w
         JOIN users u ON u.telegram_id::text = w.telegram_id::text
         WHERE u.referred_by::text = $1 AND w.requested_at >= NOW() - INTERVAL '24 hours'`,
        [refIdStr]
      );
      const sibWithdraws = parseInt(sibWithdrawRes.rows[0]?.sib_withdraws || 0, 10);

      if ((sib24h >= 5 && sibZeroAd24h / sib24h >= 0.7) || sibWithdraws >= 4) {
        flags.push('referral_cluster_farm');
      }
    }

    // 5. Fast scripted auto-task burst (>= 5 auto tasks completed within <= 45 seconds total)
    const fastTaskRes = await client.query(
      `SELECT COUNT(*) AS cnt,
              EXTRACT(EPOCH FROM (MAX(submitted_at) - MIN(submitted_at))) AS span_s
       FROM user_tasks
       WHERE telegram_id::text = $1 AND proof_screenshot_url = 'auto_verified_by_bot'`,
      [String(telegram_id)]
    );
    const taskCnt = parseInt(fastTaskRes.rows[0]?.cnt || 0, 10);
    const spanS = parseFloat(fastTaskRes.rows[0]?.span_s || 9999);
    if (taskCnt >= 5 && Number.isFinite(spanS) && spanS <= 45) {
      flags.push('fast_script_tasks');
    }
  }

  // Note: Cyber Reactor USL ads (reactor_usl / reactor_ad) have ZERO daily limits.
  // Users are 100% free to binge-watch all 1,000 USL ads in a single day.

  if (flags.length > 0) {
    return { flagged: true, reason: flags.join(', ') };
  }
  return { flagged: false, reason: null };
}

module.exports = { checkFraud };


