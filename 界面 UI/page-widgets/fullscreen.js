/* fullscreen.js — the ↗️ FULL SCREEN button, every page's that has one
   (user decision 2026-11-30: "setup companion needs a SSOT expand full
   screen button too"; the Noticeboard's since 2026-10-23, lifted out of
   build_noticeboard.py, which now inlines this file). The page holds a
   `<button class="fs-toggle fs-full" hidden>` in its .head-controls;
   this shows it where the browser can go full screen, flips ↗️ / ↙️, and
   takes the WHOLE window: inside a frame of the same site (the
   Noticeboard's parts) it is the top page that goes full screen.
   Load it after the button, or at the end of the page. Its look is
   base.css's .fs-toggle. */
(() => {
  const btn = document.querySelector('.fs-full');
  let doc = document;
  try { doc = window.top.document; } catch (e) { /* not ours: stay */ }
  const root = doc.documentElement;
  if (!btn || !(doc.fullscreenEnabled && root.requestFullscreen)) return;
  btn.hidden = false;
  const label = () => {
    const on = !!doc.fullscreenElement;
    btn.title = on ? 'Leave full screen' : 'Full screen';
    btn.textContent = on ? '↙️' : '↗️';
    btn.setAttribute('aria-label', btn.title);
    btn.classList.toggle('fs-on', on);
  };
  btn.addEventListener('click', () => {
    if (doc.fullscreenElement) doc.exitFullscreen();
    else root.requestFullscreen({ navigationUI: 'hide' }).catch(() => {});
  });
  doc.addEventListener('fullscreenchange', label);
  label();
})();
