// GENERATED from src/rules/never-block-captcha.json by scripts/pack-filter-lists.py.
// Do not edit; change the JSON and run: python3 scripts/pack-filter-lists.py --never-block-captcha-js
// Captcha widget host suffixes no tier may block (the host and every
// subdomain; lookalikes stay blockable). Classic script: the worker loads it
// with importScripts before threat/protected-hosts.js and general/update.js,
// which throw without it; tests import it for its global.
// ESSENTIAL (key "essential" of the same JSON): hosts of payment forms,
// sign-in pages, more captcha widgets and code libraries. The list tier and
// the threat tier never block them either. Only these two tiers read it.
(function (root) {
  const ESSENTIAL = Object.freeze([
    "challenges.cloudflare.com",
    "recaptcha.net",
    "arkoselabs.com",
    "js.stripe.com",
    "checkout.stripe.com",
    "hooks.stripe.com",
    "api.stripe.com",
    "www.paypal.com",
    "www.paypalobjects.com",
    "checkout.paypal.com",
    "js.braintreegateway.com",
    "assets.braintreegateway.com",
    "api.braintreegateway.com",
    "web.squarecdn.com",
    "pci-connect.squareup.com",
    "cdn.plaid.com",
    "production.plaid.com",
    "accounts.google.com",
    "login.microsoftonline.com",
    "login.microsoft.com",
    "aadcdn.msauth.net",
    "aadcdn.msftauth.net",
    "cdn.jsdelivr.net",
    "unpkg.com",
    "checkoutshopper-live.adyen.com",
    "js.klarna.com",
    "x.klarnacdn.net",
    "pay.google.com",
    "centinelapi.cardinalcommerce.com",
    "songbird.cardinalcommerce.com",
    "applepay.cdn-apple.com",
    "cdn1.affirm.com",
    "secure.checkout.visa.com",
    "appleid.apple.com",
    "appleid.cdn-apple.com",
    "cdn.auth0.com",
    "login.live.com",
    "secure.login.gov",
    "api.id.me",
    "ajax.aspnetcdn.com",
  ]);
  root.GeckoNeverBlockCaptcha = Object.freeze({ SUFFIXES: Object.freeze(["hcaptcha.com"]), ESSENTIAL });
})(typeof self !== "undefined" ? self : globalThis);
