/**
 * Ad Manager
 * - Provider 1 (ALWAYS FORCED FIRST): Adexium Interstitial / Rewarded Slot (WID: e93d690f-bdc3-4ed5-8d9f-8f208afa3774)
 * - Provider 2 (FALLBACK ONLY): MiniEmpire / Mini Ads (Block: mb-667a558f1f)
 */

// Adexium Config
const ADEXIUM_SCRIPT_URL = 'https://cdn.tgads.space/assets/js/adexium-widget.min.js';
const ADEXIUM_SCRIPT_ID  = 'adexium-widget-sdk';
const ADEXIUM_WID        = 'e93d690f-bdc3-4ed5-8d9f-8f208afa3774';

// Mini Ads (MiniEmpire) Config
const MINIADS_SCRIPT_URL = 'https://app.miniempire.app/mads/sdk.js';
const MINIADS_SCRIPT_ID  = 'miniempire-ad-sdk';
const MINIADS_BLOCK_ID   = 'mb-667a558f1f';
const MINIADS_BOT_ID     = '8286005446';

let miniAdsController = null;
let activeAdInFlight = false;

/**
 * Ensures Mini Ads SDK script is injected if missing.
 */
function ensureMiniAdsScript() {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  if (!document.getElementById(MINIADS_SCRIPT_ID) && !document.querySelector('script[src*="miniempire.app/mads/sdk.js"]')) {
    try {
      const s = document.createElement('script');
      s.id = MINIADS_SCRIPT_ID;
      s.src = MINIADS_SCRIPT_URL;
      s.async = true;
      document.head.appendChild(s);
    } catch (e) {
      console.warn('[AdManager] MiniAds script injection error:', e);
    }
  }
}

/**
 * Creates the Mini Ads controller ONCE (singleton).
 * Called lazily ONLY when Adexium has no fill / fails so MiniEmpire never hijacks Adexium.
 */
export function initMiniAds() {
  if (miniAdsController) return miniAdsController;
  if (typeof window !== 'undefined' && window.MiniAds && typeof window.MiniAds.init === 'function') {
    try {
      miniAdsController = window.MiniAds.init({
        blockId: MINIADS_BLOCK_ID,
        botId: MINIADS_BOT_ID
      });
      console.log('[AdManager] MiniAds controller initialized (Block: mb-667a558f1f)');
    } catch (e) {
      console.error('[AdManager] MiniAds init error:', e);
    }
  }
  return miniAdsController;
}

// Eagerly initialize Adexium at module load so 1st priority is always warm
if (typeof window !== 'undefined') {
  setTimeout(() => { try { initAdexium(); } catch (_) {} }, 0);
}

/**
 * Initializes the Adexium Ad SDK script & instance
 */
export function initAdexium() {
  if (typeof window === 'undefined' || typeof document === 'undefined') return null;

  if (!document.getElementById(ADEXIUM_SCRIPT_ID) && !document.querySelector('script[src*="adexium-widget"]')) {
    try {
      const s = document.createElement('script');
      s.id = ADEXIUM_SCRIPT_ID;
      s.src = ADEXIUM_SCRIPT_URL;
      s.async = true;
      document.head.appendChild(s);
      console.log('[AdManager] Injected Adexium SDK script');
    } catch (e) {
      console.error('[AdManager] Adexium script injection error:', e);
    }
  }

  return getOrInitAdexiumWidget();
}

/**
 * Ensures Telegram environment variables are available for Adexium SDK
 */
export function setupAdexiumTelegramEnv() {
  if (typeof window === 'undefined') return;
  try {
    const tg = window.Telegram?.WebApp;
    const user = tg?.initDataUnsafe?.user;

    // 1. Polyfill window.Telegram.WebView so Adexium's tryGetUser never throws
    if (window.Telegram && !window.Telegram.WebView) {
      window.Telegram.WebView = {
        initParams: {
          tgWebAppPlatform: tg?.platform || 'android',
          tgWebAppData: tg?.initData || ''
        }
      };
    }

    // 2. Populate sessionStorage with __telegram__initParams
    if (tg?.initData) {
      try {
        sessionStorage.setItem('__telegram__initParams', JSON.stringify({
          tgWebAppData: tg.initData,
          tgWebAppPlatform: tg.platform || 'android'
        }));
      } catch (e) {}
    }

    // 3. Pre-populate Adexium local storage user cache
    if (user && user.id) {
      try {
        const uObj = {
          id: user.id,
          first_name: user.first_name || '',
          last_name: user.last_name || '',
          username: user.username || '',
          language_code: user.language_code || 'en',
          is_premium: !!user.is_premium,
          platform: tg?.platform || 'android',
          initData: tg?.initData || '',
          serialized: JSON.stringify(user),
          from: 'window'
        };
        localStorage.setItem('tg-ads-co-interstitial-userData', JSON.stringify(uObj));
      } catch (e) {}
    }
  } catch (err) {
    console.warn('[AdManager] setupAdexiumTelegramEnv warning:', err);
  }
}

/**
 * Returns or creates the singleton Adexium widget instance
 */
export function getOrInitAdexiumWidget() {
  if (typeof window === 'undefined') return null;
  setupAdexiumTelegramEnv();

  if (window.__adexiumInstance) return window.__adexiumInstance;
  if (window.adexiumWidget) {
    window.__adexiumInstance = window.adexiumWidget;
    return window.__adexiumInstance;
  }

  const WidgetClass = window.AdexiumWidget || window.TGAdsWidget;
  if (typeof WidgetClass !== 'function') return null;

  try {
    const instance = new WidgetClass({
      wid: ADEXIUM_WID,
      adFormat: 'interstitial',
      debug: false
    });

    window.adexiumWidget = instance;
    window.__adexiumInstance = instance;
    console.log('[AdManager] Adexium widget ready (1st priority)');
    return instance;
  } catch (e) {
    console.error('[AdManager] Failed to construct AdexiumWidget:', e);
    return null;
  }
}

export function prefetchGramAd() {
  initAdexium();
}

/**
 * Executes a Mini Ads (MiniEmpire) rewarded ad using the singleton controller.
 * Waits up to 3.5s for async SDK load so fallback works reliably on mobile connections.
 */
export async function showMiniAdsRewarded(providerName = 'miniads') {
  if (typeof window === 'undefined') {
    return { success: false, network: providerName, state: 'error', error: 'Browser environment required' };
  }

  ensureMiniAdsScript();

  let ad = initMiniAds();
  if (!ad) {
    let waited = 0;
    while (!ad && waited < 3500) {
      await new Promise((r) => setTimeout(r, 150));
      waited += 150;
      ad = initMiniAds();
    }
  }

  if (!ad) {
    console.warn('[AdManager] MiniAds SDK not available after wait.');
    return {
      success: false,
      network: providerName,
      state: 'error',
      description: 'MiniAds SDK not loaded',
      error: 'No ad available right now. Please tap Watch Ad again in a few seconds!'
    };
  }

  const startTime = Date.now();
  try {
    console.log('[AdManager] Executing MiniAds rewarded ad (Block: mb-667a558f1f)...');
    const timeoutPromise = new Promise((_, reject) =>
      setTimeout(() => reject({ state: 'timeout', description: 'Ad session timed out.' }), 60000)
    );
    const r = await Promise.race([ad.show(), timeoutPromise]);
    const elapsedSec = (Date.now() - startTime) / 1000;

    if (r && (r.done === true || r.completed === true || r.state === 'done')) {
      console.log(`[AdManager] MiniAds rewarded ad completed (${elapsedSec.toFixed(1)}s, test=${!!r.test})`);
      return {
        success: true,
        network: 'miniads',
        test: !!r.test
      };
    }

    // Some MiniAds formats resolve without explicit `done` after full display duration
    if (elapsedSec >= 6.0 && r?.state !== 'closed_early' && r?.skipped !== true) {
      console.log(`[AdManager] MiniAds resolved after ${elapsedSec.toFixed(1)}s — crediting view.`);
      return {
        success: true,
        network: 'miniads',
        test: !!r?.test
      };
    }

    return {
      success: false,
      network: 'miniads',
      state: r?.state || 'error',
      description: r?.description || 'Ad not completed',
      error: 'Ad was closed early. Please watch the full ad to receive credit.'
    };
  } catch (r) {
    const state = r?.state || 'error';
    const description = r?.description || r?.message || '';
    console.warn(`[AdManager] MiniAds rejected: state=${state}`, description ? `description=${description}` : '');

    if (state === 'no_fill') {
      return {
        success: false,
        network: 'miniads',
        state: 'no_fill',
        description,
        error: 'No ad right now, please tap Watch Ad again shortly.'
      };
    }
    if (state === 'busy') {
      return {
        success: false,
        network: 'miniads',
        state: 'busy',
        description,
        error: 'An ad is already on screen.'
      };
    }
    return {
      success: false,
      network: 'miniads',
      state,
      description,
      error: description || 'Ad could not be shown. Please try again in a moment.'
    };
  }
}

/**
 * Shows an ad right after a user completes/submits a non-ad task:
 * Uses the global single-ad lock so two providers never run at once.
 */
export async function showPostTaskAd() {
  try {
    if (activeAdInFlight) return { success: false, state: 'busy' };
    return await showRewardedAd();
  } catch (_) {
    return { success: false };
  }
}

/**
 * Shows a non-blocking break ad through the same single-ad lock.
 */
export function showMiniAdsInterstitial() {
  try {
    if (activeAdInFlight) return;
    showRewardedAd().catch(() => {});
  } catch (_) {}
}

/**
 * Executes an Adexium interstitial/rewarded ad (ALWAYS forced 1st).
 * Tracks `adShownAt` separately from `requestAd` start time so short/fast ads
 * and ads that don't emit `adPlaybackCompleted` still credit users properly.
 */
export async function showAdexiumAd(allowFallback = true) {
  if (typeof window === 'undefined') {
    return { success: false, error: 'Browser environment required' };
  }

  try {
    if (window.Telegram?.WebApp) {
      window.Telegram.WebApp.ready();
    }
  } catch (e) {}

  setupAdexiumTelegramEnv();
  initAdexium();

  let widget = getOrInitAdexiumWidget();
  if (!widget) {
    let waited = 0;
    while (!widget && waited < 4500) {
      await new Promise((r) => setTimeout(r, 150));
      waited += 150;
      widget = getOrInitAdexiumWidget();
    }
  }

  if (!widget) {
    console.warn('[AdManager] Adexium SDK unavailable after wait.');
    if (allowFallback) {
      console.log('[AdManager] Falling back to Mini Ads (MiniEmpire)...');
      return await showMiniAdsRewarded('miniads');
    }
    return {
      success: false,
      network: 'adexium',
      state: 'unavailable',
      error: 'Ad sponsor is warming up. Please tap again in a moment!'
    };
  }

  const requestStartTime = Date.now();

  return new Promise((resolve) => {
    let isSettled = false;
    let hasReceivedAd = false;
    let adShownAt = 0;
    let playbackCompleted = false;
    let requestTimer = null;

    const cleanup = () => {
      if (requestTimer) {
        clearTimeout(requestTimer);
        requestTimer = null;
      }
      try {
        if (typeof widget.off === 'function') {
          widget.off('adReceived', onAdReceived);
          widget.off('adPlaybackCompleted', onCompleted);
          widget.off('adClosed', onClosed);
          widget.off('requestAdError', onError);
          widget.off('noAdFound', onNoAd);
        }
      } catch (e) {}
    };

    const settle = (result) => {
      if (isSettled) return;
      isSettled = true;
      cleanup();
      resolve(result);
    };

    const onAdReceived = (ad) => {
      if (isSettled) return;
      hasReceivedAd = true;
      adShownAt = Date.now();
      // Cancel request timeout once ad arrives so playback is never interrupted!
      if (requestTimer) {
        clearTimeout(requestTimer);
        requestTimer = null;
      }
      console.log('[AdManager] Adexium adReceived — displaying ad...');
      try {
        if (typeof widget.displayAd === 'function') {
          widget.displayAd(ad);
        }
      } catch (e) {
        console.error('[AdManager] Error calling displayAd:', e);
        hasReceivedAd = false;
        onError();
      }
    };

    const onCompleted = () => {
      console.log('[AdManager] Adexium adPlaybackCompleted');
      playbackCompleted = true;
    };

    const onClosed = () => {
      const totalElapsed = (Date.now() - requestStartTime) / 1000;
      const shownElapsed = adShownAt ? (Date.now() - adShownAt) / 1000 : totalElapsed;
      console.log(`[AdManager] Adexium adClosed (shown=${shownElapsed.toFixed(1)}s, total=${totalElapsed.toFixed(1)}s, completed=${playbackCompleted})`);

      // Credit if SDK signalled playbackCompleted OR user viewed the ad for >= 4.0s
      if (playbackCompleted || shownElapsed >= 4.0 || totalElapsed >= 5.0) {
        settle({ success: true, network: 'adexium' });
      } else {
        settle({
          success: false,
          network: 'adexium',
          state: 'closed_early',
          error: `Ad was closed early (${shownElapsed.toFixed(1)}s). Please watch the full ad to get credit.`
        });
      }
    };

    const onError = async () => {
      if (isSettled) return;
      // Ignore transient error events if playback already completed
      if (playbackCompleted) {
        settle({ success: true, network: 'adexium' });
        return;
      }
      if (hasReceivedAd) return;

      isSettled = true;
      cleanup();
      console.log('[AdManager] Adexium requestAdError.');
      if (allowFallback) {
        const fb = await showMiniAdsRewarded('miniads');
        resolve(fb);
      } else {
        resolve({
          success: false,
          network: 'adexium',
          state: 'error',
          error: 'Ad sponsor is temporarily busy. Please tap again to retry!'
        });
      }
    };

    const onNoAd = async () => {
      if (isSettled) return;
      if (playbackCompleted) {
        settle({ success: true, network: 'adexium' });
        return;
      }
      if (hasReceivedAd) return;

      isSettled = true;
      cleanup();
      console.log('[AdManager] Adexium noAdFound.');
      if (allowFallback) {
        const fb = await showMiniAdsRewarded('miniads');
        resolve(fb);
      } else {
        resolve({
          success: false,
          network: 'adexium',
          state: 'no_fill',
          error: 'Ad sponsor is currently refreshing inventory. Please tap again shortly.'
        });
      }
    };

    widget.on('adReceived', onAdReceived);
    widget.on('adPlaybackCompleted', onCompleted);
    widget.on('adClosed', onClosed);
    widget.on('requestAdError', onError);
    widget.on('noAdFound', onNoAd);

    try {
      console.log(`[AdManager] Requesting Adexium ad (WID: ${ADEXIUM_WID})...`);
      widget.requestAd('interstitial');
    } catch (err) {
      console.warn('[AdManager] Exception requesting Adexium ad:', err);
      onError();
    }

    // Timeout ONLY for receiving an ad response (cleared immediately on adReceived)
    requestTimer = setTimeout(() => {
      if (isSettled) return;
      if (playbackCompleted) {
        settle({ success: true, network: 'adexium' });
        return;
      }
      if (hasReceivedAd) return;

      isSettled = true;
      cleanup();
      if (allowFallback) {
        console.log('[AdManager] Adexium request timed out — falling back to Mini Ads (MiniEmpire)...');
        showMiniAdsRewarded('miniads').then(resolve);
      } else {
        resolve({
          success: false,
          network: 'adexium',
          state: 'timeout',
          error: 'Ad session timed out. Please tap again to watch an ad.'
        });
      }
    }, 9000);
  });
}

/**
 * Backward compatibility alias
 */
export async function showMonetagAd() {
  return await showAdexiumAd();
}

/**
 * Rewarded Ads Router (Strictly ONE provider runs at a time):
 * 1st (ALWAYS FORCED): Adexium -> 2nd (Fallback ONLY): MiniEmpire (Mini Ads)
 */
export async function showRewardedAd() {
  if (typeof window !== 'undefined' && window.location.search.includes('mock=true')) {
    return { success: true, network: 'mock' };
  }
  if (activeAdInFlight) {
    return {
      success: false,
      state: 'busy',
      error: 'An ad is already running. Please finish watching it first.'
    };
  }

  activeAdInFlight = true;
  try {
    console.log('[AdManager] Executing Waterfall: 1st Adexium (forced) -> 2nd MiniEmpire (fallback)...');

    // 1st: ALWAYS Adexium first
    const adexiumRes = await showAdexiumAd(false);
    if (adexiumRes.success) return adexiumRes;

    // If user actively closed Adexium early, do not switch to fallback — ask them to watch full ad
    if (adexiumRes.state === 'closed_early') {
      return adexiumRes;
    }

    // 2nd: MiniEmpire / Mini Ads fallback ONLY when Adexium has no fill / error / timeout
    console.log('[AdManager] Adexium unavailable — falling back to Mini Ads (MiniEmpire)...');
    return await showMiniAdsRewarded('miniads');
  } finally {
    activeAdInFlight = false;
  }
}

// Backward-compatibility aliases
export const showTowerAd = showRewardedAd;
export const showUSLAd = showRewardedAd;
export const initTowerAds = () => {};
export const getOrInitTowerAds = () => null;

export async function triggerStartupAd() {
  return { success: false, skipped: true };
}

export function startPeriodicAdLoop() {}

export function initMonetagAds() {
  initAdexium();
}
