/* framed.js — a tablet page lives INSIDE the shared outer frame (user
   decision 2026-11-30: "adopt the outer frame / inner frame structure so
   refresh doesn't usually quit full screen, make it SSOT"). Full screen
   belongs to the page that asked for it, and a reload of that page leaves
   it; so the window holds frame.html (beside this file), which holds the
   page in one iframe. ↗️ (fullscreen.js) takes the OUTER page full
   screen, and a version reload (version-check.js) reloads only the inner
   one: full screen stays.

   Load it FIRST in the page's <head>. Opened on its own, the page moves
   into the frame at once (location.replace, so Back is not doubled);
   already in a frame, or opened as a file, or with ?noframe, it does
   nothing. The Noticeboard keeps its own outer page (nbShell), which
   also switches between its parts. */
(function () {
  if (window.top !== window.self) return;
  if (location.protocol === 'file:') return;
  if (/[?&]noframe\b/.test(location.search)) return;
  var me = document.currentScript && document.currentScript.src;
  if (!me) return;
  var shell = new URL('frame.html', me);
  shell.searchParams.set('page',
                         location.pathname + location.search + location.hash);
  location.replace(shell.href);
})();
