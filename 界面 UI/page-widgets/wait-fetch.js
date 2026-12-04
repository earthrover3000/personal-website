// wait-fetch.js — a page's read of its LIVE data rides out a server restart
// (user decision 2026-12-04: "SSOT the solution … it reads data from
// somewhere but it at least loads the page frame anyway"). Said once, for
// every page that reads a local server: the plan pages (plan-renderer.js),
// the edited pages (helper-store.js `getJson`) and 采购 Procurement's.
//
// WHY. The page's frame is a built file and always loads; its data comes
// from the website server (:3000) and a loopback helper behind it, and
// either is restarted now and then — after a code change, from Origin's
// [w] → [l], by another session. For those few seconds a read failed and
// the page said "could not load … is the local server running?" over an
// empty list, though a refresh a moment later was fine.
//
// WHAT IT DOES. `window.waitFetch(url, init)` is `fetch` that, when the
// server did not answer at all (the request threw) or answered 502 (Caddy
// up, the helper behind it not yet), tries again every STEP_MS for up to
// WAIT_MS. Meanwhile a note floats at the window's foot — "Reconnecting
// to the local server…", the shelf's toast look (base.css `.page-toast`),
// over the page, never in its flow — and whatever the page has drawn
// stays. The note goes as soon as an answer comes. Any other answer (a
// 404, a 503 locked vault, a 200) is returned at once, for the page to
// read as before; after WAIT_MS the last failure is returned or thrown
// as it was, so the page's own error still says what is wrong.
//
// A plain script, like copy-text.js: classic pages load it with a
// <script src>, module scripts import it for its effect.

(function () {
  if (window.waitFetch) return;
  const STEP_MS = 1000;
  const WAIT_MS = 20000;
  let note = null;
  let waiting = 0;               // reads waiting now; the note shows while > 0

  function show(on) {
    if (on && !note) {
      note = document.createElement('div');
      note.className = 'page-toast reconnect';
      note.setAttribute('role', 'status');
      note.textContent = 'Reconnecting to the local server…';
      document.body.append(note);
    }
    if (note) note.classList.toggle('on', on);
  }

  const transient = (res) => !res || res.status === 502;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  async function waitFetch(url, init) {
    const until = Date.now() + WAIT_MS;
    let counted = false;
    try {
      for (;;) {
        let res = null;
        let err = null;
        try {
          res = await fetch(url, init);
        } catch (e) {
          err = e;
        }
        if (!transient(res) || Date.now() >= until) {
          if (err) throw err;
          return res;
        }
        if (!counted) {
          counted = true;
          waiting += 1;
          show(true);
        }
        await sleep(STEP_MS);
      }
    } finally {
      if (counted) {
        waiting -= 1;
        if (!waiting) show(false);
      }
    }
  }

  window.waitFetch = waitFetch;
})();
