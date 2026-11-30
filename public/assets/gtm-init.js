/* Google Tag Manager with Consent Mode v2: the container loads in <head>, but until the visitor accepts measurement in the
   cookie bar analytics storage stays denied. km-ux.ts sends gtag('consent','update',…) on the visitor's choice. */
(function () {
  window.dataLayer = window.dataLayer || [];
  window.gtag = function () { window.dataLayer.push(arguments); };
  var ok = /(?:^|;\s*)km_consent=1/.test(document.cookie);
  gtag('consent', 'default', { analytics_storage: ok ? 'granted' : 'denied', ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied', wait_for_update: 500 });
  window.dataLayer.push({ 'gtm.start': new Date().getTime(), event: 'gtm.js' });
})();
