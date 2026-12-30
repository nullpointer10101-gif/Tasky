/**
 * Ad Manager
 * - Provider 1: Adexium Interstitial / Rewarded Slot (WID: e93d690f-bdc3-4ed5-8d9f-8f208afa3774)
 * - Provider 2: MiniEmpire / Mini Ads (Block: mb-667a558f1f) - Fallback after Adexium (rewarded, interstitial & Auto Ads)
 */

// Adexium Config
const ADEXIUM_SCRIPT_URL = 'https://cdn.tgads.space/assets/js/adexium-widget.min.js';
const ADEXIUM_SCRIPT_ID  = 'adexium-widget-sdk';
const ADEXIUM_WID        = 'e93d690f-bdc3-4ed5-8d9f-8f208afa3774';

// Mini Ads Config
const MINIADS_BLOCK_ID = 'mb-667a558f1f';
const MINIADS_BOT_ID   = '8286005446';

// GigaPub Config
const GIGAPUB_SCRIPT_URL = 'https://ad.gigapub.tech/script?id=7451';
const GIGAPUB_SCRIPT_ID  = 'gigapub-ad-sdk';

let miniAdsController = null;
let activeAdInFlight = false;

/**
 * Creates the Mini Ads controller ONCE (singleton) as soon as the app loads.
 * Also starts Mini Ads AUTO ADS configured in the Mini Ads panel.
 */
export function initMiniAds() {
  if (miniAdsController) return miniAdsController;
  if (typeof window !== 'undefined' && window.MiniAds && typeof window.MiniAds.init === 'function') {
    try {
      miniAdsController = window.MiniAds.init({
        blockId: MINIADS_BLOCK_ID,
        botId: MINIADS_BOT_ID
      });
      console.log('[AdManager] 🚀 MiniAds controller initialized (Block: mb-667a558f1f)');
    } catch (e) {
      console.error('[AdManager] MiniAds init error:', e);
    }
  }
  return miniAdsController;
}

// Lazy-initialize Mini Ads ONLY when needed as 3rd fallback (prevents MiniEmpire Auto Ads from hijacking Adexium)
// Eagerly initialize Adexium at module load so 1st priority is always warm
if (typeof window !== 'undefined') {
  setTimeout(() => { try { initAdexium(); } catch (_) {} }, 0);
}

export function initGigaAds() {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  if (!document.getElementById(GIGAPUB_SCRIPT_ID) && !document.querySelector('script[src*="ad.gigapub.tech/script"]')) {
    try {
      const s = document.createElement('script');
      s.id = GIGAPUB_SCRIPT_ID;
      s.src = GIGAPUB_SCRIPT_URL;
      s.async = true;
      document.head.appendChild(s);
      console.log('[AdManager] 🚀 Initialized GigaPub ad SDK (Unit 7451)');
    } catch (e) {
      console.error('[AdManager] GigaPub script injection error:', e);
    }
  }
}

/**
 * Initializes the Adexium Ad SDK script & instance
 */
export function initAdexium() {
  if (typeof window === 'undefined' || typeof document === 'undefined') return null;

  if (!document.getElementById(ADEXIUM_SCRIPT_ID)) {
    try {
      const s = document.createElement('script');
      s.id = ADEXIUM_SCRIPT_ID;
      s.src = ADEXIUM_SCRIPT_URL;
      s.async = true;
      document.head.appendChild(s);
      console.log('[AdManager] 🚀 Injected Adexium SDK script');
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
    console.log('[AdManager] 🚀 Adexium widget ready — showing all eligible ads without restrictions');
    return instance;
  } catch (e) {
    console.error('[AdManager] Failed to construct AdexiumWidget:', e);
    return null;
  }
}

export function prefetchGramAd() {
  initAdexium();
  initGigaAds();
}

/**
 * Executes a Mini Ads rewarded ad using the singleton controller.
 * Rewards ONLY if r.done === true.
 */
export async function showMiniAdsRewarded(providerName = 'miniads') {
  if (typeof window === 'undefined') {
    return { success: false, network: providerName, state: 'error', error: 'Browser environment required' };
  }

  const ad = initMiniAds();
  if (!ad) {
    console.warn('[AdManager] MiniAds SDK not available.');
    return {
      success: false,
      network: providerName,
      state: 'error',
      description: 'MiniAds SDK not loaded',
      error: 'Ad sponsor is warming up. Please try again later.'
    };
  }

  try {
    console.log('[AdManager] 🚀 Executing MiniAds rewarded ad (Block: mb-667a558f1f)...');
    const r = await ad.show();
    if (r && r.done === true) {
      console.log(`[AdManager] ✅ MiniAds rewarded ad completed (test=${!!r.test})`);
      return {
        success: true,
        network: 'miniads',
        test: !!r.test
      };
    }
    return {
      success: false,
      network: 'miniads',
      state: r?.state || 'error',
      description: r?.description || 'Ad not completed',
      error: 'Ad was not completed. Please watch the full ad.'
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
        error: 'No ad right now, try again later'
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
      error: description || 'Ad could not be shown. Please try again later.'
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

let gigaInFlight = false;

/**
 * Executes a GigaPub rewarded ad session using window.showGiga() (Unit 7451).
 */
export async function showGigaPubDirect() {
  if (typeof window === 'undefined') {
    return { success: false, network: 'gigapub', error: 'Browser environment required' };
  }
  if (gigaInFlight) {
    return { success: false, network: 'gigapub', state: 'busy', error: 'An ad is already on screen.' };
  }

  initGigaAds();

  const getFn = () =>
    window.showGiga ||
    window.showGigaPubAd ||
    window.showGigaAd ||
    (window.GigaPub && (window.GigaPub.showAd || window.GigaPub.show));

  let fn = getFn();
  if (typeof fn !== 'function') {
    let waited = 0;
    while (!getFn() && waited < 2500) {
      await new Promise((r) => setTimeout(r, 100));
      waited += 100;
    }
    fn = getFn();
  }

  if (typeof fn !== 'function') {
    console.warn('[AdManager] GigaPub SDK unit 7451 not ready.');
    return { success: false, network: 'gigapub', state: 'error', error: 'GigaPub SDK warming up.' };
  }

  gigaInFlight = true;
  const startTime = Date.now();
  try {
    console.log('[AdManager] 🚀 Executing GigaPub rewarded ad (Unit 7451)...');
    const timeoutPromise = new Promise((_, reject) =>
      setTimeout(() => reject(new Error('ad_timeout')), 45000)
    );
    const result = await Promise.race([
      fn.call(window.GigaPub || window),
      timeoutPromise
    ]);

    const elapsedSec = (Date.now() - startTime) / 1000;
    if (
      result === false ||
      (result && typeof result === 'object' && (
        result.completed === false ||
        result.status === 'error' ||
        result.userClosed === true ||
        result.skipped === true ||
        result.canceled === true
      ))
    ) {
      return {
        success: false,
        network: 'gigapub',
        error: 'Ad was closed early. You must watch the entire ad to get credit.'
      };
    }

    if (elapsedSec < 3.5) {
      return {
        success: false,
        network: 'gigapub',
        error: `Ad was closed early (${elapsedSec.toFixed(1)}s). Please watch the full ad to receive credit.`
      };
    }

    console.log(`[AdManager] ✅ GigaPub ad completed (${elapsedSec.toFixed(1)}s)`);
    return { success: true, network: 'gigapub' };
  } catch (err) {
    console.warn('[AdManager] GigaPub ad error:', err?.message || err);
    return {
      success: false,
      network: 'gigapub',
      state: 'error',
      error: 'GigaPub ad unavailable or closed early.'
    };
  } finally {
    gigaInFlight = false;
  }
}

/**
 * Fallback right after Adexium (1st):
 * Strict Waterfall: 2nd GigaPub (Unit 7451) -> 3rd MiniEmpire (Mini Ads) as last resort only.
 */
async function showFallbackAfterAdexium(providerName = 'adexium') {
  console.log('[AdManager] 🔄 Adexium unavailable — trying 2nd priority: GigaPub (Unit 7451)...');
  const gigaRes = await showGigaPubDirect();
  if (gigaRes.success) return gigaRes;

  // If user actively closed GigaPub early, do not switch to MiniEmpire — tell user to watch full ad
  if (gigaRes.error && gigaRes.error.includes('closed early')) {
    return gigaRes;
  }

  console.log('[AdManager] 🔄 GigaPub unavailable — trying 3rd (last resort): Mini Ads (MiniEmpire)...');
  return await showMiniAdsRewarded(providerName);
}

/**
 * Executes an Adexium interstitial ad without restrictions,
 * falling back to Mini Ads (MiniEmpire) if Adexium has no fill/fails/times out.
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
      await new Promise(r => setTimeout(r, 100));
      waited += 100;
      widget = getOrInitAdexiumWidget();
    }
  }

  // If widget is unavailable or failed to initialize, instantly fall back
  if (!widget) {
    console.warn('[AdManager] Adexium SDK warming up...');
    if (allowFallback) {
      console.warn('[AdManager] Seamlessly playing rewarded video ad via Mini Ads fallback...');
      return await showFallbackAfterAdexium('adexium');
    }
    return {
      success: false,
      network: 'adexium',
      error: 'Ad sponsor is warming up. Please tap again in a moment!'
    };
  }

  const startTime = Date.now();

  return new Promise((resolve) => {
    let isSettled = false;
    let playbackCompleted = false;
    let requestTimer = null;

    const cleanup = () => {
      if (requestTimer) {
        clearTimeout(requestTimer);
        requestTimer = null;
      }
      try {
        widget.off('adReceived', onAdReceived);
        widget.off('adPlaybackCompleted', onCompleted);
        widget.off('adClosed', onClosed);
        widget.off('requestAdError', onError);
        widget.off('noAdFound', onNoAd);
      } catch (e) {}
    };

    const onAdReceived = (ad) => {
      // Adexium delivered an ad — cancel the request timeout so fallback never interrupts playback!
      if (requestTimer) {
        clearTimeout(requestTimer);
        requestTimer = null;
      }
      console.log('[AdManager] 🎯 Adexium adReceived — showing eligible ad instantly...');
      try {
        if (typeof widget.displayAd === 'function') {
          widget.displayAd(ad);
        }
      } catch (e) {
        console.error('[AdManager] Error calling displayAd:', e);
        onError();
      }
    };

    const onCompleted = () => {
      console.log('[AdManager] ✅ Adexium ad playback completed');
      playbackCompleted = true;
    };

    const onClosed = () => {
      if (isSettled) return;
      isSettled = true;
      cleanup();
      const elapsed = (Date.now() - startTime) / 1000;
      console.log(`[AdManager] Adexium ad closed. Elapsed: ${elapsed.toFixed(1)}s, playbackCompleted: ${playbackCompleted}`);

      if (elapsed >= 10.0 || playbackCompleted) {
        resolve({ success: true, network: 'adexium' });
      } else {
        resolve({
          success: false,
          network: 'adexium',
          error: `Ad was closed early (${elapsed.toFixed(1)}s). You must watch at least 10 seconds to receive credit.`
        });
      }
    };

    const onError = async () => {
      if (isSettled) return;
      isSettled = true;
      cleanup();
      console.log('[AdManager] Adexium requestAdError (filling via Mini Ads fallback)...');
      if (allowFallback) {
        const fb = await showFallbackAfterAdexium('adexium');
        resolve(fb);
      } else {
        resolve({
          success: false,
          network: 'adexium',
          error: 'Ad sponsor is temporarily busy. Please tap again to retry!'
        });
      }
    };

    const onNoAd = async () => {
      if (isSettled) return;
      isSettled = true;
      cleanup();
      console.log('[AdManager] Adexium noAdFound (filling via Mini Ads fallback)...');
      if (allowFallback) {
        const fb = await showFallbackAfterAdexium('adexium');
        resolve(fb);
      } else {
        resolve({
          success: false,
          network: 'adexium',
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
      console.log(`[AdManager] 🚀 Requesting Adexium eligible ad (WID: ${ADEXIUM_WID})...`);
      widget.requestAd('interstitial');
    } catch (err) {
      console.warn('[AdManager] Exception requesting Adexium ad:', err);
      onError();
    }

    // Safety timeout of 10 seconds ONLY for receiving an ad response (cleared once adReceived fires)
    requestTimer = setTimeout(() => {
      if (!isSettled) {
        isSettled = true;
        cleanup();
        if (playbackCompleted) {
          resolve({ success: true, network: 'adexium' });
        } else if (allowFallback) {
          console.log('[AdManager] Adexium request timed out — falling back to GigaPub -> MiniEmpire...');
          showFallbackAfterAdexium('adexium').then(resolve);
        } else {
          resolve({
            success: false,
            network: 'adexium',
            error: 'Ad session timed out. Please tap again to watch an ad.'
          });
        }
      }
    }, 10000);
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
 * 1st: Adexium -> 2nd (if Adexium fails/no-fill): GigaPub -> 3rd (last resort): MiniEmpire (Mini Ads)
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
    console.log('[AdManager] 🎯 Executing Waterfall (1st Adexium -> 2nd GigaPub -> 3rd MiniEmpire)...');

    // 1st: Adexium (pure, no internal fallback so we control sequential waterfall cleanly)
    const adexiumRes = await showAdexiumAd(false);
    if (adexiumRes.success) return adexiumRes;
    if (adexiumRes.error && (adexiumRes.error.includes('closed early') || adexiumRes.error.includes('at least 10 seconds'))) {
      return adexiumRes;
    }

    // 2nd: GigaPub (only after Adexium fails / no-fill)
    console.log('[AdManager] 🔄 Adexium unavailable — trying 2nd: GigaPub (Unit 7451)...');
    const gigaRes = await showGigaPubDirect();
    if (gigaRes.success) return gigaRes;
    if (gigaRes.error && gigaRes.error.includes('closed early')) {
      return gigaRes;
    }

    // 3rd: MiniEmpire / Mini Ads (last resort only)
    console.log('[AdManager] 🔄 GigaPub unavailable — trying 3rd (last resort): Mini Ads (MiniEmpire)...');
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
