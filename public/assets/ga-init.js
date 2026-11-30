/* GA4 with Google Consent Mode v2: the tag is always present (Google sees it installed), but until the visitor
   accepts measurement in the cookie bar it runs with storage denied (no cookies, only anonymous pings).
   km-ux.ts switches consent to granted/denied when the visitor clicks the bar. */
(function () {
  var s = document.currentScript, id = s && s.getAttribute('data-id');
  if (!id) return;
  window.dataLayer = window.dataLayer || [];
  window.gtag = function () { window.dataLayer.push(arguments); };
  var ok = /(?:^|;\s*)km_consent=1/.test(document.cookie);
  var v = ok ? 'granted' : 'denied';
  gtag('consent', 'default', { analytics_storage: v, ad_storage: 'denied', ad_user_data: 'denied', ad_personalization: 'denied', wait_for_update: 500 });
  gtag('js', new Date());
  gtag('config', id, { page_type: s.getAttribute('data-page-type') || undefined, merchant_slug: s.getAttribute('data-merchant') || undefined });
})();
