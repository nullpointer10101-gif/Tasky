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

// TADS Config (reads data-app from index.html; placement ID: 14877)
const TADS_WIDGET_ID = (typeof import.meta !== 'undefined' && import.meta.env?.VITE_TADS_WIDGET_ID) || 14877;

function isTadsConfigured() {
  if (typeof document === 'undefined' || typeof window === 'undefined') return false;
  const tag = document.querySelector('script[src*="w.tads.me/widget.js"]');
  const appKey = tag?.getAttribute('data-app') || '';
  if (!appKey || appKey === 'YOUR_APP_KEY') return false;
  if (!TADS_WIDGET_ID) return false;
  return Boolean(
    (window.tads?.ads && typeof window.tads.ads.init === 'function') ||
    (window.tads && typeof window.tads.init === 'function')
  );
}

let miniAdsController = null;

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

// Initialize singleton immediately at module load
initMiniAds();

export function initGigaAds() {}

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
  initMiniAds();
  initAdexium();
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
 * 1st: Adexium interstitial -> 2nd fallback: Mini Ads (MiniEmpire).
 * Non-blocking so task rewards and UI remain instant.
 */
export async function showPostTaskAd() {
  try {
    console.log('[AdManager] 🎬 Triggering post-task ad (1st Adexium -> 2nd Mini Ads)...');
    return await showAdexiumAd(true);
  } catch (_) {
    return { success: false };
  }
}

/**
 * Shows a non-blocking Mini Ads interstitial at natural breaks.
 */
export function showMiniAdsInterstitial() {
  try {
    const ad = initMiniAds();
    if (!ad) return;
    ad.show({ type: 'interstitial' }).catch(() => {});
  } catch (_) {}
}

/**
 * Executes a TADS fullscreen rewarded ad via window.tads.ads.init({ placement, type: 'FULLSCREEN_REWARDED' }).
 */
export async function showTadsRewarded() {
  if (!isTadsConfigured()) {
    return {
      success: false,
      network: 'tads',
      state: 'not_configured',
      error: 'TADS SDK or widget ID not configured yet.'
    };
  }

  return new Promise((resolve) => {
    let settled = false;
    const finish = (result) => {
      if (settled) return;
      settled = true;
      resolve(result);
    };

    try {
      const onShowReward = (adId) => {
        console.log('[AdManager] ✅ TADS FULLSCREEN_REWARDED ad completed:', adId);
        finish({ success: true, network: 'tads', adId });
      };
      const onAdsNotFound = () => {
        console.warn('[AdManager] TADS no ads found.');
        finish({ success: false, network: 'tads', state: 'no_fill', error: 'No TADS ad available right now.' });
      };

      console.log(`[AdManager] 🚀 Executing TADS FULLSCREEN_REWARDED ad (placement: ${TADS_WIDGET_ID})...`);

      if (window.tads?.ads && typeof window.tads.ads.init === 'function') {
        const tadsAdPromise = window.tads.ads.init({
          placement: TADS_WIDGET_ID,
          type: 'FULLSCREEN_REWARDED',
          onShowReward,
          onAdsNotFound,
        });

        Promise.resolve(tadsAdPromise)
          .then((controller) => {
            if (!controller || typeof controller.showAd !== 'function') {
              finish({ success: false, network: 'tads', state: 'error', error: 'TADS controller unavailable.' });
              return;
            }
            return controller.showAd();
          })
          .catch((err) => {
            console.warn('[AdManager] TADS showAd error:', err);
            finish({ success: false, network: 'tads', state: 'error', error: err?.message || 'TADS ad closed or failed.' });
          });
      } else {
        const tadsController = window.tads.init({
          widgetId: TADS_WIDGET_ID,
          type: 'fullscreen',
          debug: false,
          onShowReward,
          onAdsNotFound,
        });
        if (!tadsController || typeof tadsController.showAd !== 'function') {
          finish({ success: false, network: 'tads', state: 'error', error: 'TADS controller unavailable.' });
          return;
        }
        tadsController.showAd().catch((err) => {
          console.warn('[AdManager] TADS legacy showAd error:', err);
          finish({ success: false, network: 'tads', state: 'error', error: err?.message || 'TADS ad closed or failed.' });
        });
      }

      setTimeout(() => {
        finish({ success: false, network: 'tads', state: 'timeout', error: 'TADS ad timed out.' });
      }, 30000);
    } catch (err) {
      console.error('[AdManager] TADS init/show exception:', err);
      finish({ success: false, network: 'tads', state: 'error', error: 'TADS initialization error.' });
    }
  });
}

/**
 * Fallback right after Adexium:
 * 50% TADS / 50% MiniEmpire (Mini Ads), with automatic cross-fallback if the selected one has no fill.
 */
async function showFallbackAfterAdexium(providerName = 'adexium') {
  if (!isTadsConfigured()) {
    console.log('[AdManager] 🔄 Falling back to Mini Ads (MiniEmpire) after Adexium (TADS key pending)...');
    return await showMiniAdsRewarded(providerName);
  }

  const useTadsFirst = Math.random() < 0.5;
  if (useTadsFirst) {
    console.log('[AdManager] 🔄 50/50 Fallback: Trying TADS first...');
    const tadsRes = await showTadsRewarded();
    if (tadsRes.success) return tadsRes;
    console.log('[AdManager] 🔄 TADS had no fill/failed — cross-falling back to Mini Ads (MiniEmpire)...');
    return await showMiniAdsRewarded(providerName);
  } else {
    console.log('[AdManager] 🔄 50/50 Fallback: Trying Mini Ads (MiniEmpire) first...');
    const miniRes = await showMiniAdsRewarded(providerName);
    if (miniRes.success) return miniRes;
    console.log('[AdManager] 🔄 Mini Ads had no fill/failed — cross-falling back to TADS...');
    return await showTadsRewarded();
  }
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
  initMiniAds();
  initAdexium();

  let widget = getOrInitAdexiumWidget();
  if (!widget) {
    let waited = 0;
    while (!widget && waited < 2000) {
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

    const cleanup = () => {
      try {
        widget.off('adReceived', onAdReceived);
        widget.off('adPlaybackCompleted', onCompleted);
        widget.off('adClosed', onClosed);
        widget.off('requestAdError', onError);
        widget.off('noAdFound', onNoAd);
      } catch (e) {}
    };

    const onAdReceived = (ad) => {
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

    // Safety timeout of 7 seconds: if Adexium doesn't answer within 7s, ensure ad comes via Mini Ads fallback
    setTimeout(() => {
      if (!isSettled) {
        isSettled = true;
        cleanup();
        if (playbackCompleted) {
          resolve({ success: true, network: 'adexium' });
        } else if (allowFallback) {
          console.log('[AdManager] Adexium response timed out — ensuring ad displays via Mini Ads fallback...');
          showFallbackAfterAdexium('adexium').then(resolve);
        } else {
          resolve({
            success: false,
            network: 'adexium',
            error: 'Ad session timed out. Please tap again to watch an ad.'
          });
        }
      }
    }, 7000);
  });
}

/**
 * Backward compatibility alias
 */
export async function showMonetagAd() {
  return await showAdexiumAd();
}

/**
 * Rewarded Ads Router:
 * ALWAYS runs 1st: Adexium -> 2nd (Fallback): Mini Ads (MiniEmpire)
 * No 3rd fallback.
 */
export async function showRewardedAd() {
  if (typeof window !== 'undefined' && window.location.search.includes('mock=true')) {
    return { success: true, network: 'mock' };
  }
  console.log('[AdManager] 🎯 Executing Ad Chain (1st Adexium -> 2nd Mini Ads)...');
  return await showAdexiumAd(true);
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
