/* tablet.js — EVERYTHING A PAGE OPEN TO THE LOCAL NETWORK DOES, in one
   include (user decision 2026-11-30: "every app should have this on the
   local network or not status, and all of the design choices is
   downstream of a single switch SSOT"). The switch is the app's row in
   surfaces (`lan`); a page of such an app carries exactly this tag, FIRST
   in its <head>, naming its row:

     <script src="…/界面 UI/page-widgets/tablet.js" data-surface="<key>"></script>

   and surfaces' check fails a `lan` page without it, or a page with it
   whose row is not `lan`. What it brings, each the shelf's own file:
     · framed.js     — into the shared outer frame (frame.html), so a
                       reload keeps full screen;
     · theme-init.js — the reader's own Dark / Light / auto;
     · keep-place.js — F5 comes back to the same place;
     · page-ticket.js — Ctrl+Shift+C copies the page's ticket, with
                       copy-text.js;
     · sun-theme.js  — auto is dark from sunset to sunrise, as the Hub;
     · version-check — reloads when a push changes what the page reads
                       (/board-data/page-version?surface=<key>, pushed by
                       the board feed's `version` topic);
     · "updated … ago" — the version's time, relative-time.js's words;
     · ↗️ full screen  — fullscreen.js, on the trail line's right end.
   The first six are written in place (blocking, before first paint);
   the rest are added once the page is parsed. The KIT below is read by
   surfaces too, to open these files to the network: keep it the list of
   every file this script loads. */
(function () {
  var KIT = ['framed.js', 'frame.html', 'theme-init.js', 'keep-place.js',
             'copy-text.js', 'page-ticket.js', 'sun-theme.js',
             'version-check.js', 'fullscreen.js', 'relative-time.js',
             'relative-time-loader.js'];
  var me = document.currentScript;
  if (!me || !me.src) return;
  var at = function (f) { return new URL(f, me.src).href; };
  var surface = me.getAttribute('data-surface') || '';
  // Blocking, in order, before first paint.
  ['framed.js', 'theme-init.js', 'keep-place.js',
   'copy-text.js', 'page-ticket.js', 'sun-theme.js'].forEach(function (f) {
    document.write('<script src="' + at(f) + '"><\/script>');
  });
  function add(f, attrs) {
    var s = document.createElement('script');
    s.src = at(f);
    for (var k in attrs || {}) s.setAttribute(k, attrs[k]);
    document.head.append(s);
  }
  function wire() {
    // The trail line's right end: "updated … ago" first, ↗️ last.
    var line = document.querySelector('.crumb-line');
    if (line) {
      var ctl = line.querySelector('.head-controls');
      if (!ctl) {
        ctl = document.createElement('span');
        ctl.className = 'head-controls';
        line.append(ctl);
      }
      if (!ctl.querySelector('[data-version-at]')) {
        var v = document.createElement('span');
        v.className = 'version-at';
        v.setAttribute('data-version-at', '');
        ctl.prepend(v);
      }
      if (!ctl.querySelector('.fs-full')) {
        var b = document.createElement('button');
        b.type = 'button';
        b.className = 'fs-toggle fs-full';
        b.hidden = true;
        b.title = 'Full screen';
        b.setAttribute('aria-label', 'Full screen');
        b.textContent = '↗️';
        ctl.append(b);
      }
    }
    add('fullscreen.js');
    if (surface) {
      add('version-check.js', {
        'data-version': '/board-data/page-version?surface='
          + encodeURIComponent(surface),
        'data-auto': '', 'data-push': '', 'data-interval': '300' });
    }
    add('relative-time-loader.js', { type: 'module' });
  }
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', wire);
  } else {
    wire();
  }
})();
