/* sun-theme.js — "auto" follows the SUN, not the device (user decision
   2026-11-30: "I thought the dark mode determination should be SSOT?
   noticeboard has the dark mode fine?"). The tablet's own setting stayed
   light after sunset, so every page that left the theme to the device
   (theme-init.js "auto") was light there while the Coordination Console, which
   follows the sun (hub_theme.py), was dark.

   THE RULE IS NOT HERE. When it is dark is sun-countdown/spec.json's
   dark_from → dark_until (sunset → sunrise), asked through that engine's
   isDark — the rule the Hub and this PC's darkman keep. "Here" is the
   board feed's /board-data/here (whereabouts). This script only applies
   the answer, and only while the reader's choice is "auto": a stored Dark
   or Light (theme-init.js `site-theme`) always wins.

   A PRIVATE PAGE'S SCRIPT, not the website's: the public site keeps
   theme-init.js alone, since its visitors are not here. Load it as a
   blocking <script> right after theme-init.js. Before first paint it puts
   back this device's last answer while it is fresh (half an hour), so a
   page opened at night is not light first; then it asks the sun, every
   minute and whenever the page comes back into view. Where the feed or
   the engine cannot be reached (a file:// page, another network), the
   last known place stands, and with none, the device's own setting. */
(function () {
  var root = document.documentElement;
  var ANSWER = 'sun-theme';          // {theme: 'dark'|'light', at: ms}
  var PLACE = 'sun-theme-here';      // {lat, lon}
  var FRESH = 30 * 60 * 1000;
  var self = document.currentScript && document.currentScript.src;
  function manual() {
    try {
      var m = localStorage.getItem('site-theme');
      return m === 'dark' || m === 'light';
    } catch (e) { return false; }
  }
  function show(theme) {
    if (manual()) return;
    if (theme) root.setAttribute('data-theme', theme);
    else root.removeAttribute('data-theme');
  }
  function kept(key) {
    try { return JSON.parse(localStorage.getItem(key) || 'null'); }
    catch (e) { return null; }
  }
  function keep(key, v) {
    try { localStorage.setItem(key, JSON.stringify(v)); } catch (e) {}
  }

  // Before first paint: the last answer, while fresh.
  var last = kept(ANSWER);
  if (last && Date.now() - last.at < FRESH) show(last.theme);

  if (!self || typeof fetch !== 'function') return;
  var engine = new URL('../../引擎 Engines/sun-countdown/sun-countdown.js',
                       self).href;
  var isDark = null;
  var here = kept(PLACE);
  function apply() {
    if (!isDark || !here || manual()) return;
    var dark = isDark(here.lat, here.lon, Date.now());
    var theme = dark === null ? null : (dark ? 'dark' : 'light');
    keep(ANSWER, { theme: theme, at: Date.now() });
    show(theme);
  }
  function ask() {
    return fetch('/board-data/here', { cache: 'no-store' })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (h) {
        if (h && typeof h.lat === 'number' && typeof h.lon === 'number') {
          here = { lat: h.lat, lon: h.lon };
          keep(PLACE, here);
        }
      }, function () {});
  }
  import(engine).then(function (m) { isDark = m.isDark; apply(); },
                      function () {});
  ask().then(apply);
  setInterval(apply, 60000);
  document.addEventListener('visibilitychange', function () {
    if (!document.hidden) ask().then(apply);
  });
  // Back to "auto" in Settings: the sun again, at once.
  if (window.onSiteThemeChange) {
    window.onSiteThemeChange(function (mode) { if (mode === 'auto') apply(); });
  }
})();
