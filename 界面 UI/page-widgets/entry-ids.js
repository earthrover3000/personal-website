// entry-ids.js — an entry's UUID in the browser, said once (user decisions
// 2026-10-25: a UUID for every plan entry, SSOT, enforced). The Python half,
// and the why, is 引擎 Engines/entry_ids: the same key (`uuid`), the same
// short form (the first 8 hex digits).
//
// A plain script, so the classic plan pages (plan-chrome.js) and the
// Death Plan's module scripts can both use it: it sets
// `window.EntryIds`. It also fits the row grid's NUMBER COLUMN, the label
// the uuid lines up beside (`fitNumbers`, at the end).
//
// THE DAY IT WAS ADDED (user decision 2026-12-03; the why is in the Python
// half): `added:`, stamped by whoever mints an entry's uuid — `today()`
// here, the sleep day from 引擎 Engines/day_cut, which sits beside this
// shelf wherever a page is served (…/界面 UI and …/引擎 Engines). That
// module is loaded as this script loads; `today()` is '' until it is in
// (or if it cannot be had), and an entry stamped '' simply has no date,
// as an old one does — never a guessed one.
//
// Minted from crypto.getRandomValues, not crypto.randomUUID: the plan pages
// are served over plain http on the LAN, where randomUUID does not exist.

(function () {
  if (window.EntryIds) return;   // the page and its frame both loaded it
  const KEY = 'uuid';
  const ADDED = 'added';
  const SHORT = 8;

  let dayCut = null;
  const here = document.currentScript && document.currentScript.src;
  if (here) {
    import(new URL('../../引擎 Engines/day_cut/day-cut.js', here).href)
      .then((m) => { dayCut = m; })
      .catch(() => { /* no date then, never a wrong one */ });
  }

  /** Today, the sleep day on this device's clock (YYYY-MM-DD), or ''. */
  function today() {
    if (!dayCut) return '';
    return dayCut.dayOf(Date.now(), dayCut.DAY_CUT.SLEEP,
      Intl.DateTimeFormat().resolvedOptions().timeZone);
  }

  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug',
                  'Sep', 'Oct', 'Nov', 'Dec'];
  /** An `added:` as words, "Added 3 Dec 2026"; '' for none or a bad one. */
  function addedLabel(day) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(day || ''));
    if (!m || !MONTHS[m[2] - 1]) return '';
    return `Added ${Number(m[3])} ${MONTHS[m[2] - 1]} ${m[1]}`;
  }

  /** A fresh RFC 4122 version-4 UUID. */
  function newId() {
    const b = crypto.getRandomValues(new Uint8Array(16));
    b[6] = (b[6] & 0x0f) | 0x40;
    b[8] = (b[8] & 0x3f) | 0x80;
    const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
    return h.slice(0, 8) + '-' + h.slice(8, 12) + '-' + h.slice(12, 16)
      + '-' + h.slice(16, 20) + '-' + h.slice(20);
  }

  /** The short form of `id` — its first 8 hex digits. */
  const short = (id) => String(id || '').slice(0, SHORT);

  /** The id label: the short form, the whole uuid on hover — and the day
   *  it was added under it, when known. */
  function idLabel(id, cls = 'uid', added = '') {
    const s = document.createElement('span');
    s.className = cls;
    s.textContent = short(id);
    s.title = id + (addedLabel(added) ? '\n' + addedLabel(added) : '');
    s.setAttribute('contenteditable', 'false');
    return s;
  }

  /** A card row's labels (docs.css `li.entry-grid`): its number ('' on a
   *  page that lets `numberRows` count), then its entry's uuid. Every Card list draws them with this (user
   *  decision 2026-12-27: one uuid system for the page style). */
  function rowLabels(number, item) {
    const n = document.createElement('span');
    n.className = 'entry-num';
    n.textContent = number;
    return item && item[KEY]
      ? [n, idLabel(item[KEY], 'uid', item[ADDED])] : [n];
  }

  // A ROW'S NUMBER IS ITS PLACE, ALWAYS (user decision 2026-12-27: "the
  // numbering should always be automatically ordered, this should SSOT
  // into the page style"). The page says only what a list's numbers start
  // with, `data-num="P.C."` on the list or anything around it, and draws
  // no number: this counts the rows under each start, down the page, and
  // again whenever a row is added, dropped elsewhere or taken away. Two
  // lists with one start are one count (the drives in several PCs). A row
  // inside a row, with no start nearer, goes on from its number: P.D.3.1.
  // A plan page numbers its own the same way, by section (plan-chrome).
  function numberRows() {
    const count = new Map();
    const given = new Map();
    for (const li of document.querySelectorAll('[data-num] li.entry-grid')) {
      const n = li.querySelector(':scope > .entry-num');
      if (!n) continue;
      const from = li.parentElement.closest('[data-num], li.entry-grid');
      const start = from.dataset.num != null ? from.dataset.num
        : given.get(from) || '';
      count.set(start, (count.get(start) || 0) + 1);
      const text = `${start}${count.get(start)}.`;
      given.set(li, text);
      if (n.textContent !== text) n.textContent = text;
    }
  }

  // ONE NUMBER COLUMN PER PAGE (user decision 2026-10-25): an entry row's
  // first line is number · grip · uuid · chips (docs.css, the row grid).
  // A uuid is always one width, so once the number column is too, every
  // uuid, chip and text starts on one vertical line down the page. The
  // column is the page's WIDEST number: `--entry-num-col` on each
  // `.container` (the page; a page without one uses the root). Kept here,
  // with the label it lines up, because every page drawing those rows
  // already loads this file — and it fits itself: any change to a number,
  // anywhere, refits its page, so no page has to remember to call it.
  //
  // Measured off-layout, with each number's own computed font (0.85em of
  // its row, tabular figures) plus its margin and a pixel of slack, so a
  // number inside a closed fold — which has no layout box — still counts.
  const NUMS = 'li[data-entry] > .num, li.entry-grid > .entry-num';
  let gauge = null;

  function widthOf(n) {
    if (!gauge) {
      gauge = document.createElement('span');
      gauge.setAttribute('aria-hidden', 'true');
      gauge.style.cssText = 'position:absolute;left:-9999px;top:0;'
        + 'visibility:hidden;white-space:nowrap;';
      document.body.appendChild(gauge);
    }
    const c = getComputedStyle(n);
    for (const p of ['fontFamily', 'fontSize', 'fontWeight', 'fontStyle',
                     'fontVariantNumeric', 'letterSpacing']) {
      gauge.style[p] = c[p];
    }
    gauge.textContent = n.textContent;
    return gauge.getBoundingClientRect().width
      + (parseFloat(c.marginRight) || 0) + 1;
  }

  /** Set every page container's number column to its widest number. */
  function fitNumbers() {
    const widest = new Map();
    for (const n of document.querySelectorAll(NUMS)) {
      const box = n.closest('.container') || document.documentElement;
      widest.set(box, Math.max(widest.get(box) || 0, widthOf(n)));
    }
    for (const [box, w] of widest) {
      box.style.setProperty('--entry-num-col', Math.ceil(w) + 'px');
    }
  }

  // Refit once per burst of changes, ignoring the gauge's own.
  let queued = false;
  function refit(records) {
    if (records && records.every((r) => gauge
        && (r.target === gauge || gauge.contains(r.target)))) return;
    if (queued) return;
    queued = true;
    setTimeout(() => {
      numberRows();
      fitNumbers();
      queued = false;
    }, 0);
  }
  function start() {
    new MutationObserver(refit).observe(document.body,
      { childList: true, subtree: true, characterData: true });
    refit();
    if (document.fonts) document.fonts.ready.then(() => refit());
  }
  if (document.body) start();
  else document.addEventListener('DOMContentLoaded', start);

  window.EntryIds = { KEY, ADDED, SHORT, newId, short, idLabel, rowLabels,
                      today, addedLabel, numberRows, fitNumbers };
})();
