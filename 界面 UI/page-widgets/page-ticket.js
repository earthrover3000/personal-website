/* page-ticket.js — CTRL+SHIFT+C COPIES THE PAGE'S TICKET, on every page of
   the workshop's apps, as the Lifespan Atlas does (user decision
   2026-12-30). Origin's [l] Launchpad reads it and opens an assistant
   session in the page's source folder (Origin's lpage.py).

     lpage://digital-register/model-progress?graph=days-to-go#forecast

   ONE TICKET PER PAGE: the page's own address, whose part before `?`
   picks the folder. The rest, the tab and the pills showing, only tells
   the session what was on screen. Nothing is set up per page.

   Copying is copy-text.js's, so load that first. The renderers load both
   (index_page.page_ticket_tag, or read_page_ticket_js where a page
   inlines its scripts), and tablet.js does. The Atlas has its own. The
   Personal Website's pages carry it in the LOCAL COPY only, at every
   privacy level, inside the LOCAL badge the push strips (site_facade/
   render.py): a published page must leave the browser its key. Theirs is
   short, `lpage://public/maps-projections`, and `/` is public/home. Orb
   and Portal have it the same way (site_build/page_ticket.py).

   In an outer frame (frame.html, the Noticeboard's) the key may land on
   the frame: the ticket is then the page's that fills it. */
(function () {
  var root = document.documentElement;
  // Loaded twice, or a page that wrote itself afresh: see keep-place.js.
  if (window.pageTicketOn === root) return;
  window.pageTicketOn = root;

  // What encodeURI leaves alone and the receiver does not take.
  function plain(s) {
    return s.replace(/[^A-Za-z0-9%._~+,;=:@\/?&#-]/g, function (c) {
      return '%' + c.charCodeAt(0).toString(16).toUpperCase();
    });
  }
  // The page on screen: this one, or the one filling its frame, by its
  // address, so a page still loading its scripts is named too.
  function showing() {
    var frames = document.querySelectorAll('iframe');
    for (var i = 0; i < frames.length; i++) {
      var f = frames[i];
      // Nearly the whole window: a scrollbar's strip may be kept beside it.
      if (f.offsetWidth < innerWidth * 0.9
          || f.offsetHeight < innerHeight * 0.9) continue;
      try {
        var at = f.contentWindow.location;
        if (at.protocol === location.protocol) return at;
      } catch (e) { /* another site's page */ }
    }
    return location;
  }
  function ticket() {
    var at = showing();
    var path = at.pathname.replace(/\/index\.html$/, '/')
      .replace(/^\/+|\/+$/g, '')
      .replace(/^personal-website(\/|$)/, '')
      .replace(/^contents\/pages\//, '') || 'public/home';
    return at.protocol !== 'file:'
      ? 'lpage://' + plain(path + at.search + at.hash) : '';
  }

  var note, timer;
  function say(words) {
    if (!note) {
      note = document.createElement('div');
      note.setAttribute('role', 'status');
      note.style.cssText = 'position:fixed;left:50%;bottom:24px;'
        + 'transform:translateX(-50%);z-index:2147483647;max-width:92vw;'
        + 'box-sizing:border-box;padding:8px 14px;border-radius:999px;'
        + 'background:rgba(20,20,22,.92);color:#fff;'
        + 'border:1px solid rgba(255,255,255,.35);'
        + 'font:13px/1.3 ui-monospace,Menlo,monospace;pointer-events:none;'
        + 'white-space:nowrap;overflow:hidden;text-overflow:ellipsis';
    }
    note.textContent = words;
    document.body.append(note);
    clearTimeout(timer);
    timer = setTimeout(function () { note.remove(); }, 1800);
  }

  function onKey(e) {
    // By `code`, the physical key: the same under any layout or IME.
    if (!e.ctrlKey || !e.shiftKey || e.altKey || e.metaKey
        || e.code !== 'KeyC') return;
    var text = ticket();
    if (!text) return;
    e.preventDefault();
    if (e.repeat) return;
    // copy-text.js's fallback moves the focus: put it back.
    var at = document.activeElement;
    window.copyText(text).then(function (ok) {
      if (at && at !== document.activeElement && at.focus)
        at.focus({ preventScroll: true });
      say(ok ? 'Copied ' + text : 'Copy failed');
    });
  }
  window.addEventListener('keydown', onKey);

  // A FRAME INSIDE THE PAGE may hold the keyboard (Molecule Lookup's
  // drawing editor does from the start): listen there too, unless it is a
  // page with this script of its own.
  function hear(f) {
    try {
      if (!f.contentWindow.pageTicketOn)
        f.contentWindow.addEventListener('keydown', onKey);
    } catch (e) { /* another site's page */ }
  }
  document.querySelectorAll('iframe').forEach(hear);
  document.addEventListener('load', function (e) {
    if (e.target.tagName === 'IFRAME') hear(e.target);
  }, true);
})();
