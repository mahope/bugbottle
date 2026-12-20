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

// Clicks on links to another host ("Outbound Link: Click") and to files ("File Download"), both with the link's
// address as `url`, as the old counter's outbound-link and file-download options did. Umami has no queue before its
// script has loaded, so a click waits up to 15 s for it, and nothing here ever throws.
(function () {
  var DOWNLOAD = /\.(pdf|xlsx|docx|txt|rtf|csv|exe|key|pps|ppt|pptx|7z|pkg|rar|gz|zip|avi|mov|mp4|mpeg|wmv|midi|mp3|wav|wma|dmg)$/i;
  function report(name, url, tries) {
    try {
      if (window.umami && typeof window.umami.track === 'function') { window.umami.track(name, { url: url }); return; }
      if ((tries || 0) < 30) setTimeout(function () { report(name, url, (tries || 0) + 1); }, 500);
    } catch (e) {}
  }
  function onLink(e) {
    try {
      var a = e.target && e.target.closest ? e.target.closest('a[href]') : null;
      if (!a || !/^https?:$/.test(a.protocol)) return;
      if (e.type === 'auxclick' && e.button !== 1) return;
      if (DOWNLOAD.test(a.pathname)) report('File Download', a.href);
      else if (a.host !== location.host) report('Outbound Link: Click', a.href);
    } catch (err) {}
  }
  document.addEventListener('click', onLink, true);
  document.addEventListener('auxclick', onLink, true);
})();
