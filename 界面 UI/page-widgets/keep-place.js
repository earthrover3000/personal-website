/* keep-place.js — F5 COMES BACK TO THE SAME PLACE, on every page (user decision
   2026-12-27: "F5 should refresh in position. this should apply to all of
   my web interfaces"). Every page loads it, through the renderer that
   draws the page (index_page, inner_page, plan_page, source_stats.page,
   tablet.js, the Noticeboard's settings) or in its own <head>, so no
   page has to ask for it. It loads before the page's own scripts.

   The browser's own restore fails on a page drawn after a fetch: it is
   still short when the scroll is put back. So the place is noted as the
   page is left, and on a reload (or Back) held as the page grows, until
   the page settles or the reader moves. The place is the window's scroll
   and that of any element with an id that scrolls on its own.

   - A link followed from another page opens at the top, or at its #place.
   - Inside an outer frame (frame.html) the window's F5 loads the page
     afresh, so the outer page's own reload is asked.
   - A PAGE THAT KEEPS ITS OWN PLACE sets history.scrollRestoration to
     'manual' (keep-scroll.js, controls.js keepScroll, the Setup
     Companion's index, a fitted React canvas): this then does nothing,
     unless asked: holdPlace(y) holds the window there the same way.
   - A page that writes itself afresh (document.open, a stats page's live
     numbers) loses its listeners with its old root element, so the guard
     is that element: the new document starts this again. */
(function () {
  var root = document.documentElement;
  if (window.keepPlaceOn === root) return;        // loaded twice
  window.keepPlaceOn = root;
  var KEY = 'keep-place:' + location.pathname;
  var SETTLED = 1500, LONGEST = 15000;   // ms: no growth, and in all
  var own = function () { return history.scrollRestoration === 'manual'; };
  var holding = null, inner = new Set();

  function navType(w) {
    var n = w.performance.getEntriesByType('navigation')[0];
    return n ? n.type : '';
  }
  function returning() {
    var type = navType(window);
    if (type !== 'navigate') return type === 'reload' ||
      type === 'back_forward';
    try {
      return window.top !== window && navType(window.top) === 'reload' &&
        new URL(document.referrer).pathname === window.top.location.pathname;
    } catch (e) { return false; }        // no referrer, or another site's
  }

  // `scroll` does not bubble, so it is caught on the way down.
  document.addEventListener('scroll', function (e) {
    if (e.target.id) inner.add(e.target.id);
  }, { capture: true, passive: true });
  window.addEventListener('pagehide', function () {
    // Left before it was drawn: the place it was going back to stands.
    if (own() || holding) return;
    var els = {};
    inner.forEach(function (id) {
      var el = document.getElementById(id);
      if (el) els[id] = [el.scrollLeft, el.scrollTop];
    });
    try {
      sessionStorage.setItem(KEY, JSON.stringify({ href: location.href,
        x: window.scrollX, y: window.scrollY, els: els }));
    } catch (e) { /* private window */ }
  });

  var was = null;
  try { was = JSON.parse(sessionStorage.getItem(KEY)); } catch (e) {}
  var start, grown, size, asked;
  var stop = function () { holding = null; };
  // The reader moving is the reader choosing.
  ['wheel', 'touchstart', 'pointerdown', 'keydown'].forEach(function (t) {
    window.addEventListener(t, stop, { capture: true, passive: true });
  });
  function begin(place, byPage) {
    var running = holding;
    holding = was = place;
    asked = byPage;
    start = grown = Date.now();
    size = 0;
    if (!running) hold();
  }
  function hold() {
    if (!holding) return;
    if (own() && !asked) { stop(); return; }
    var now = Date.now();
    if (root.scrollHeight !== size) { size = root.scrollHeight; grown = now; }
    if (Math.abs(window.scrollY - was.y) > 1 ||
        Math.abs(window.scrollX - was.x) > 1)
      window.scrollTo({ left: was.x, top: was.y, behavior: 'instant' });
    for (var id in was.els) {
      var el = document.getElementById(id);
      if (el && el.scrollTop !== was.els[id][1]) el.scrollTop = was.els[id][1];
      if (el && el.scrollLeft !== was.els[id][0])
        el.scrollLeft = was.els[id][0];
    }
    // Settled only once the place is there to go to: a slow fetch may
    // leave the page short for seconds.
    var there = size - window.innerHeight >= was.y - 1;
    if ((there && document.readyState === 'complete' &&
         now - grown > SETTLED) || now - start > LONGEST) { stop(); return; }
    requestAnimationFrame(hold);
  }
  window.holdPlace = function (y) { begin({ x: 0, y: y, els: {} }, true); };
  if (was && was.href === location.href && returning()) begin(was, false);
})();
