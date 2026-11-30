// version-check.js — "New version available" pill for the site's static
// pages, mirroring the lifespan-atlas update prompt (UpdateToast +
// useUpdatePrompt) without a service worker.
//
// SSOT: <site root>/version.json — the build-provenance sidecar build.py
// derives from deploy_state's build-state.json. Its `fp` is the deploy
// fingerprint behind the sync dot and Settings → Developer; a changed fp IS
// the definition of "a new version was deployed", so this widget compares
// nothing else. The site root is derived from this script's own src URL
// (the tag is injected per-page with a depth-correct relative path by
// site_facade.render.inject_favicons_and_badge), so the widget needs no
// per-page configuration.
//
// Mechanism (cadence copied from the atlas hook): the first successful fetch
// after load is the BASELINE — the version this tab is looking at. Polling
// runs only while the document is visible (torn down on hide, immediate
// re-check on return, so switching back to a tab picks up a new deploy right
// away). A later fetch with a different fp shows the pill; Refresh is a
// plain reload (static pages have no worker cache to rotate); ✕ hides it
// for this page-view only. Fetch failures (offline / flaky) are swallowed
// and retried next tick.
//
// TWO OPTIONS ON THE SCRIPT TAG (user decision 2026-10-20, for the
// Noticeboard on the tablet — the same check, not a second copy):
//   data-version="<url>"  the version file to watch, resolved against the
//                         page, instead of <site root>/version.json — for a
//                         page built outside the site (its own build writes
//                         it: site_build.deploy_state.write_tree_version);
//   data-auto             no pill and no question: reload the moment the
//                         fingerprint changes. For a wall display nobody is
//                         reading closely enough to tap Refresh.
//
// PUSHED, FOR A PAGE THAT IS TOLD (user decision 2026-10-21, the
// Noticeboard's push channel): `window.versionCheck.now()` checks at once,
// so a page that hears of a build asks then rather than at its next tick;
// `data-interval="<seconds>"` slows the tick to a backup for such a page.
//
// …AND `data-push`, FOR A PAGE THAT LISTENS ITSELF (user decision
// 2026-11-30: "any tablet pages should be able to push updates this way,
// SSOT"): the widget holds the board feed's stream (/board-data/stream)
// and checks at once on its `version` topic, which every build and every
// push to the vault announce. A page served straight from the vault names
// its version as /board-data/page-version?surface=<key> (board_feed
// page_version), a fingerprint of the files it reads.
(function () {
  var script = document.currentScript;
  if (!script || !script.src || !window.fetch) return;
  var CHECK_INTERVAL_MS =
    (Number(script.getAttribute('data-interval')) || 60) * 1000;
  var auto = script.hasAttribute('data-auto');
  var url = script.getAttribute('data-version');
  if (url) {
    url = new URL(url, window.location.href).href;
  } else {
    // …/界面 UI/page-widgets/version-check.js → strip the last TWO path
    // segments' folders to land on the site root the 界面 UI folder sits in.
    var src = script.src;
    var i = src.lastIndexOf('/page-widgets/version-check.js');
    if (i < 0) return;
    var root = src.slice(0, src.lastIndexOf('/', i - 1) + 1);
    url = root + 'version.json';
  }

  var baseline = null;
  var shown = false;
  var timer;

  function check() {
    fetch(url, { cache: 'no-store' })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (v) {
        if (!v || !v.fp) return;
        if (baseline === null) { baseline = v.fp; stamp(v.at); return; }
        if (v.fp !== baseline) showPill();
      })
      .catch(function () { /* offline / flaky — next tick retries */ });
  }

  // "UPDATED … AGO" (user decision 2026-11-30: "also show me an updated
  // x time ago, SSOT"): a page that holds an element marked
  // `data-version-at` gets the time its version was made — the version
  // file's `at` — as relative-time.js words, re-worded every second as
  // the Noticeboard's "refreshed …" is, so the seconds count up.
  var atEl = document.querySelector('[data-version-at]');
  function stamp(at) {
    if (!atEl || !at) return;
    var t = document.createElement('time');
    t.className = 'relative-time';
    t.setAttribute('datetime', at);
    t.title = new Date(at).toLocaleString();
    atEl.replaceChildren('updated ', t);
    render();
  }
  function render() {
    if (atEl && window.relativeTime) window.relativeTime.render(atEl);
  }
  window.addEventListener('relativeTimeReady', render);
  window.setInterval(render, 1000);

  function stop() { window.clearInterval(timer); timer = undefined; }
  function sync() {
    if (document.visibilityState === 'visible') {
      if (timer === undefined) {
        check();
        timer = window.setInterval(check, CHECK_INTERVAL_MS);
      }
    } else {
      stop();
    }
  }

  function showPill() {
    if (shown) return;
    if (auto) { shown = true; window.location.reload(); return; }
    shown = true;
    stop();
    document.removeEventListener('visibilitychange', sync);

    var pill = document.createElement('div');
    pill.setAttribute('role', 'status');
    pill.setAttribute('aria-live', 'polite');
    pill.style.cssText =
      'position:fixed;left:50%;bottom:24px;transform:translateX(-50%);' +
      'z-index:2147483647;max-width:92vw;display:flex;align-items:center;' +
      'gap:10px;padding:8px 10px 8px 14px;border-radius:999px;' +
      'background:rgba(20,20,22,0.92);color:#fff;' +
      'border:1px solid var(--accent,#d4156c);' +
      'box-shadow:0 4px 16px rgba(0,0,0,0.35);' +
      'font:13px/1.3 system-ui,sans-serif;white-space:nowrap;';

    var icon = document.createElement('span');
    icon.setAttribute('aria-hidden', 'true');
    icon.textContent = '🔄';

    var label = document.createElement('span');
    label.textContent = 'New version available';

    var refresh = document.createElement('button');
    refresh.type = 'button';
    refresh.textContent = 'Refresh';
    refresh.style.cssText =
      'border:none;border-radius:999px;padding:5px 12px;' +
      'background:var(--accent,#d4156c);color:#fff;font:inherit;' +
      'font-weight:600;cursor:pointer;';
    refresh.addEventListener('click', function () { window.location.reload(); });

    var dismiss = document.createElement('button');
    dismiss.type = 'button';
    dismiss.setAttribute('aria-label', 'Dismiss');
    dismiss.textContent = '✕';
    dismiss.style.cssText =
      'border:none;background:none;color:rgba(255,255,255,0.6);' +
      'font:inherit;padding:5px 4px;cursor:pointer;';
    dismiss.addEventListener('click', function () { pill.remove(); });

    pill.appendChild(icon);
    pill.appendChild(label);
    pill.appendChild(refresh);
    pill.appendChild(dismiss);
    document.body.appendChild(pill);
  }

  window.versionCheck = { now: check };
  sync();
  document.addEventListener('visibilitychange', sync);
  // data-push: hear the feed's `version` topic and check then. EventSource
  // reconnects by itself; on (re)connecting the feed sends every topic,
  // `version` with them, which is the catch-up after a sleep.
  if (script.hasAttribute('data-push') && window.EventSource) {
    var src = new EventSource('/board-data/stream');
    src.onmessage = function (e) {
      var m;
      try { m = JSON.parse(e.data); } catch (err) { return; }
      if (m && m.topic === 'version') check();
    };
  }
})();
