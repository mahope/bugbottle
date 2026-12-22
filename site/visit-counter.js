// The visit counter's two hooks for the Umami tracker next to it in <head>, kept in a file because the CSP allows no
// inline script. It is listed before the tracker, so the hook exists before the tracker's first page view.

// The tracker's data-before-send hook. It reports the full page URL and Umami stores the query string, so only the
// path and the campaign tags (utm_*, ref) go out. A same-site referrer arrives as a relative path. Umami also fires
// on replaceState, so a page view whose URL did not change is dropped.
(function () {
  var last = null;
  window.umamiBeforeSend = function (type, payload) {
    try {
      var u = new URL(payload.url, location.origin), keep = new URLSearchParams();
      u.searchParams.forEach(function (v, k) { if (/^utm_/i.test(k) || k.toLowerCase() === 'ref') keep.set(k, v); });
      var q = keep.toString();
      payload.url = u.pathname + (q ? '?' + q : '');
    } catch (e) { return false; }
    if (payload.referrer) {
      try {
        var r = new URL(payload.referrer, location.origin);
        payload.referrer = r.origin === location.origin ? r.pathname : r.origin + r.pathname;
      } catch (e) { delete payload.referrer; }
    }
    if (!payload.name) { if (payload.url === last) return false; last = payload.url; }
    return payload;
  };
})();

// Where a visit came from: the utm_* tags of the first page that had any, kept in sessionStorage until the tab is
// closed, and nothing stored when there are none. Values are cut down to what Stripe accepts on a payment link, which
// silently drops a parameter holding anything else.
var bugbottleSource = (function () {
  var KEY = 'bugbottle-utm', TAGS = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term'];
  function clean(value, max) { return String(value).replace(/[^A-Za-z0-9_-]+/g, '-').slice(0, max); }
  function pick(get) {
    var out = {};
    TAGS.forEach(function (tag) { var v = get(tag); if (v) out[tag] = clean(v, 150); });
    return out;
  }
  var tags = {};
  try { var query = new URLSearchParams(location.search); tags = pick(function (t) { return query.get(t); }); } catch (e) {}
  try {
    var stored = JSON.parse(sessionStorage.getItem(KEY) || 'null');
    if (stored) tags = pick(function (t) { return stored[t]; });
    else if (Object.keys(tags).length) sessionStorage.setItem(KEY, JSON.stringify(tags));
  } catch (e) {}
  return {
    name: tags.utm_source || 'ingen-utm',
    // The donation link with the tags and a reference on it. set() rather than append(), so a second click is the same.
    decorate: function (href) {
      var u = new URL(href);
      var page = clean(location.pathname.replace(/^\/+|\/+$/g, ''), 80) || 'home';
      TAGS.forEach(function (tag) { if (tags[tag]) u.searchParams.set(tag, tags[tag]); });
      u.searchParams.set('client_reference_id', clean(['bugbottle', page].concat(tags.utm_source || []).join('_'), 200));
      return u.href;
    }
  };
})();

// Clicks on links to another host ("Outbound Link: Click") and to files ("File Download"), both with the link's
// address as `url`, as the old counter's outbound-link and file-download options did. The three destinations that
// matter get an event of their own beside it, with the source: `checkout-klik` for the donation link (the name every
// Mahope site uses for a click towards Stripe), `github-klik` and `npm-klik`. Umami has no queue before its script has
// loaded, so a click waits up to 15 s for it, and nothing here ever throws.
(function () {
  var DOWNLOAD = /\.(pdf|xlsx|docx|txt|rtf|csv|exe|key|pps|ppt|pptx|7z|pkg|rar|gz|zip|avi|mov|mp4|mpeg|wmv|midi|mp3|wav|wma|dmg)$/i;
  function report(name, data, tries) {
    try {
      if (window.umami && typeof window.umami.track === 'function') { window.umami.track(name, data); return; }
      if ((tries || 0) < 30) setTimeout(function () { report(name, data, (tries || 0) + 1); }, 500);
    } catch (e) {}
  }
  function onLink(e) {
    try {
      var a = e.target && e.target.closest ? e.target.closest('a[href]') : null;
      if (!a || !/^https?:$/.test(a.protocol)) return;
      if (e.type === 'auxclick' && e.button !== 1) return;
      var source = bugbottleSource.name;
      if (a.host === 'donate.stripe.com') {
        var plain = a.protocol + '//' + a.host + a.pathname;
        a.href = bugbottleSource.decorate(a.href);
        report('Outbound Link: Click', { url: plain });
        report('checkout-klik', { produkt: 'bugbottle-donation', kilde: source });
      } else if (DOWNLOAD.test(a.pathname)) report('File Download', { url: a.href });
      else if (a.host !== location.host) {
        report('Outbound Link: Click', { url: a.href });
        if (a.host === 'github.com') report('github-klik', { url: a.href, kilde: source });
        if (a.host === 'www.npmjs.com') report('npm-klik', { url: a.href, kilde: source });
      }
    } catch (err) {}
  }
  document.addEventListener('click', onLink, true);
  document.addEventListener('auxclick', onLink, true);
})();
