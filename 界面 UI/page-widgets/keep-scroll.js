// keep-scroll.js — A REFRESH KEEPS ITS PLACE on a page that draws itself
// late (user decision 2026-12-12, for the Death Plan's Pipeline: "refresh
// the page in position"). The browser puts the scroll back as the page
// loads; a page whose rows come after a fetch and an unlock is still short
// then, and lands at the top. So the page says when it is drawn:
//
//     import { keepScroll } from '…/界面 UI/page-widgets/keep-scroll.js';
//     const backToScroll = keepScroll();     // before the first draw
//     …
//     draw();
//     backToScroll();                        // once; later calls do nothing
//
// The position is kept per browser tab and per page (sessionStorage).
// - A reload, ours (version-check.js) or the reader's, goes back to it,
//   and so does Back. A link followed from another page does not: that
//   opens at the top, or at the link's own #place.
// - Inside the shared frame (framed.js) a reload of the window loads the
//   page afresh, from frame.html: that counts as a reload too, unless the
//   address names another #place than the one that was left.
// - Until `backToScroll` runs nothing is recorded, or the short page's 0
//   would replace the position being restored.
// - A reader who scrolls before the page is drawn has chosen a place: it
//   is left alone.
export function keepScroll() {
  const KEY = 'keep-scroll:' + location.pathname;
  let held = true;
  let moved = false;
  let saved = null;
  try { saved = JSON.parse(sessionStorage.getItem(KEY)); }
  catch (e) { /* private window */ }
  const nav = performance.getEntriesByType('navigation')[0];
  const followed = nav && nav.type === 'navigate' && document.referrer
    && !new URL(document.referrer).pathname.endsWith('/frame.html');
  const back = saved && !followed && saved.hash === location.hash;
  // Only when there is a place of ours to go to: the browser's own
  // handling of a #place stays otherwise.
  if (back) history.scrollRestoration = 'manual';

  const keep = () => {
    if (held) return;
    try {
      sessionStorage.setItem(KEY, JSON.stringify(
        { y: Math.round(window.scrollY), hash: location.hash }));
    } catch (e) { /* private window */ }
  };
  let queued = false;
  window.addEventListener('scroll', () => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => { queued = false; keep(); });
  }, { passive: true });
  window.addEventListener('pagehide', keep);
  const stay = () => { if (held) moved = true; };
  window.addEventListener('wheel', stay, { passive: true, once: true });
  window.addEventListener('touchmove', stay, { passive: true, once: true });

  return () => {
    if (!held) return;
    if (back && !moved) {
      window.scrollTo({ top: saved.y, behavior: 'instant' });
      // The page may go on growing: keep-place.js holds it there.
      if (window.holdPlace) window.holdPlace(saved.y);
    }
    held = false;
    keep();
  };
}
