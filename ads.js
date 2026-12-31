// Ads (AdMob banner, OFF for launch) and the one-off Home Compass Pro purchase (product ID remove_ads).
// To bring ads back: set ADS_ON = true, npm install @capacitor-community/admob, and restore the
// AdMob meta-data in AndroidManifest.xml (see the note there). Pro would then also remove ads again.
const ADS_ON = false;
// Test builds always show Google's test ads (tapping your own real ads can get an AdMob account banned).
// The signed Play Store build is marked as release by scripts/build-www.js and shows real ads.
window.HC_RELEASE = false; // set to true automatically for Play Store builds
window.HC_ADS_CONFIG = {
  bannerId: window.HC_RELEASE ? 'ca-app-pub-3857491012429636/6388462602' : 'ca-app-pub-3940256099942544/9214589741',
  testing: !window.HC_RELEASE,
  product: 'remove_ads' // the in-app product ID created in Play Console
};

window.HomeCompassAds = (() => {
  const cfg = window.HC_ADS_CONFIG;
  const cap = window.Capacitor;
  const native = !!(cap && cap.isNativePlatform && cap.isNativePlatform());
  const plugin = n => cap && (cap.registerPlugin ? cap.registerPlugin(n) : cap.Plugins && cap.Plugins[n]);
  const AdMob = native && ADS_ON ? (cap.Plugins && cap.Plugins.AdMob) || null : null;
  const Pay = native ? plugin('NativePurchases') : null;
  const KEY = 'homecompass.adfree.v1';
  let adFree = false, bannerUp = false, hidden = false, privacyNeeded = false, onChange = () => {};
  try { adFree = localStorage.getItem(KEY) === '1'; } catch (e) {}

  const setAdFree = v => {
    adFree = v;
    try { localStorage.setItem(KEY, v ? '1' : '0'); } catch (e) {}
    if (v) removeBanner();
    onChange();
  };
  const setPad = h => document.documentElement.style.setProperty('--adh', (h || 0) + 'px');

  async function showBanner() {
    if (!AdMob || adFree || bannerUp) return;
    try {
      await AdMob.showBanner({ adId: cfg.bannerId, adSize: 'ADAPTIVE_BANNER', position: 'BOTTOM_CENTER', margin: 0, isTesting: cfg.testing });
      bannerUp = true;
      if (hidden) AdMob.hideBanner();
    } catch (e) { /* no ad this time */ }
  }
  async function removeBanner() {
    if (!AdMob || !bannerUp) return;
    bannerUp = false; setPad(0);
    try { await AdMob.removeBanner(); } catch (e) {}
  }

  // Checks with Google Play whether this account bought Home Compass Pro (also catches refunds)
  async function checkOwned() {
    if (!Pay) return adFree;
    try {
      const { purchases } = await Pay.getPurchases({ productType: 'inapp' });
      const owned = purchases.some(p => p.productIdentifier === cfg.product && (p.purchaseState == null || String(p.purchaseState) === '1'));
      if (owned !== adFree) setAdFree(owned);
      return owned;
    } catch (e) { return adFree; }
  }

  async function start(changed) {
    onChange = changed || onChange;
    if (!native) return;
    await checkOwned();
    if (adFree || !AdMob) return onChange();
    try {
      AdMob.addListener('bannerAdSizeChanged', s => setPad(hidden ? 0 : s.height));
      // Ask for consent where the law needs it (EU, UK and some US states)
      let info = await AdMob.requestConsentInfo();
      if (!info.canRequestAds && info.isConsentFormAvailable && info.status === 'REQUIRED') info = await AdMob.showConsentForm();
      privacyNeeded = info.privacyOptionsRequirementStatus === 'REQUIRED';
      onChange();
      if (!info.canRequestAds) return;
      await AdMob.initialize({ initializeForTesting: cfg.testing });
      await showBanner();
    } catch (e) { /* ads are optional, the compass works without them */ }
  }

  async function price() {
    if (!Pay) return '';
    try { const { product } = await Pay.getProduct({ productIdentifier: cfg.product, productType: 'inapp' }); return product.priceString || ''; }
    catch (e) { return ''; }
  }

  async function buy() {
    if (!Pay) throw new Error('Purchases only work in the app from Google Play.');
    const t = await Pay.purchaseProduct({ productIdentifier: cfg.product, productType: 'inapp', autoAcknowledgePurchases: true });
    if (t && t.purchaseState != null && String(t.purchaseState) !== '1') return 'pending';
    setAdFree(true);
    return 'done';
  }

  async function restore() {
    if (!Pay) return false;
    try { await Pay.restorePurchases(); } catch (e) {}
    return checkOwned();
  }

  // Overlays (search, map) hide the banner so it never covers buttons
  function cover(on) {
    hidden = on;
    if (!AdMob || !bannerUp) return;
    if (on) { AdMob.hideBanner(); setPad(0); }
    else AdMob.resumeBanner().then(() => AdMob.getBannerSize?.()).then(s => s && setPad(s.height)).catch(() => {});
  }

  return {
    native, start, buy, restore, price, cover, adsOn: ADS_ON,
    privacyOptions: () => AdMob && AdMob.showPrivacyOptionsForm(),
    get adFree() { return adFree; },
    get privacyNeeded() { return privacyNeeded; }
  };
})();
