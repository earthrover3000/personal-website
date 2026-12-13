// plan-sections.js — THE PLAN PAGES' LOOK FOR ANY PAGE IN SECTIONS (user
// decisions 2026-12-13: "make all pages in my workshop that uses the plan
// page template or have a similar layout use the same SSOT style with the
// plan pages"; the style agreed that day, point by point). A page whose
// entries sit under headings draws them as a plan page does, through
// here, rather than in a way of its own:
//
//   - A SECTION is a <section> holding an h2.section-title, then the
//     details.section-collapse it folds. docs.css numbers the heading off
//     its section counter (or prints the letter in `--sl`), the chevron in
//     the margin folds it (controls.js CHEVRON), and `data-count` shows
//     "(n)" after it in grey. Each page keeps whether its sections start
//     open or shut.
//   - AN ENTRY is the plan card — li.entry-grid.plan-mini or a plan row,
//     laid out by docs.css. The page draws its own, since its fields are
//     its own.
//   - AN EMPTY SECTION holds controls.js's one hint, "Nothing here yet."
//     (user decision 2026-12-04), and nothing else.
//   - THE CONTENTS BOX (`mountContents`): on a page with two or more
//     sections, the plan pages' Search and Contents above the first one —
//     every section with its number and "(n)", the page's total on
//     "Contents", and Expand all in the box's header, which opens or shuts
//     every section (a page's own Collapse all in the controls row goes:
//     this is where it lives now). Search narrows the Contents, as on a
//     plan page.
//
// THE LOOK IS THE PLAN PAGES' OWN STYLESHEETS', never this file's: base.css
// (.filter, .toc, .toc-header, .toc-toggle-btn) and docs.css (headings,
// counts, cards). plan-chrome.js draws the plan pages' own Contents from
// their plan model (nested, lettered); this one reads a drawn page's
// headings. Same markup, so the two read as one.
//
// HOW TO USE IT:
//
//   A page that draws in the browser writes each section with
//   `sectionHtml`, then calls `mountContents` after every draw:
//
//     import { sectionHtml, emptyHintHtml, mountContents }
//       from '…/界面 UI/page-widgets/plan-sections.js';
//     list.innerHTML = sections.map((s) => sectionHtml({
//       id: s.id, title: s.title, count: s.items.length,
//       body: s.items.length ? cardsHtml(s) : emptyHintHtml() })).join('');
//     mountContents(list);
//
//   A page built as HTML writes the same markup minus the fold —
//   <section id="…"><h2 class="section-title" data-count="3">Title</h2>
//   …its cards…</section> — and `foldSections` adds the chevron and the
//   fold around what follows each heading:
//
//     foldSections(root, { remember: 'my-page-folds' });
//     mountContents(root);

import { CHEVRON, CONTROLS, EMPTY_HINT, chevron, emptyHint, foldBox,
         rememberFolds, syncChevrons, wireChevrons } from './controls.js';

const esc = (s) => String(s == null ? '' : s)
  .replace(/&/g, '&amp;').replace(/</g, '&lt;')
  .replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const FOLD = 'details.section-collapse';
const HEADS = 'section > h2.section-title';

/** The one hint an empty section holds (controls.js EMPTY_HINT), as HTML:
 *  docs.css's `.empty-hint`, as `emptyHint()` makes it. */
export const emptyHintHtml = () =>
  `<p class="empty-hint">${esc(EMPTY_HINT)}</p>`;

/** A section as HTML: its heading — `title` (text) or `titleHtml`, after
 *  the chevron — and its fold holding `body` (HTML). `id` is the
 *  section's: its anchor, and the fold's name for rememberFolds. `count`
 *  is the "(n)" after the heading — none at 0, as a plan page shows an
 *  empty heading (plan-chrome updateCounts); `letter` prints in place of
 *  the number, as a plan section's does; `open` is how it starts.
 *  `attrs`, more attributes for the <section>, already escaped. */
export function sectionHtml({ id, title = '', titleHtml = null, count = null,
                              letter = null, open = true, body = '',
                              attrs = '' }) {
  const sl = letter ? ` style="--sl:'${esc(letter)}'"` : '';
  const n = count ? ` data-count="${esc(count)}"` : '';
  return `<section id="${esc(id)}" data-sec="${esc(id)}"${sl}${attrs}>`
    + `<h2 class="section-title"${n}>${CHEVRON}`
    + `${titleHtml == null ? esc(title) : titleHtml}</h2>`
    + `<details class="section-collapse" data-fold="${esc(id)}"`
    + `${open ? ' open' : ''}><summary></summary>${body}</details>`
    + '</section>';
}

/** A page built as HTML, folded as a plan page is: each `section > h2.
 *  section-title` under `root` gets its chevron, and what follows it in
 *  its section goes into its fold, named by the section's id. A section
 *  with nothing after its heading gets the one hint, so a page built in
 *  Python never spells it. `open`, how they start; `remember`, a
 *  localStorage key under which each fold keeps how it was left
 *  (controls.js rememberFolds). Run once, after load. */
export function foldSections(root, { open = true, remember = null } = {}) {
  root.querySelectorAll(HEADS).forEach((h2, i) => {
    if (h2.nextElementSibling && h2.nextElementSibling.matches(FOLD)) return;
    const sec = h2.parentElement;
    const rest = [];
    for (let el = h2.nextElementSibling; el; el = el.nextElementSibling) {
      rest.push(el);
    }
    const box = foldBox(open, ...(rest.length ? rest : [emptyHint()]));
    box.dataset.fold = sec.id || `section-${i + 1}`;
    h2.after(box);
    if (!h2.querySelector(':scope > .section-chevron')) h2.prepend(chevron());
  });
  wireChevrons();
  if (remember) rememberFolds(remember, () => [...root.querySelectorAll(
    `${FOLD}[data-fold]`)]);
  syncChevrons(root);
}

// ---- the Contents box -------------------------------------------------

// What a heading is called in the Contents: its letter or number as docs.
// css prints it (nothing, where a page has turned the numbering off), then
// its words. Read off the drawn heading, so the two cannot disagree.
function headLabel(h2, i) {
  const words = h2.textContent.replace(/\s+/g, ' ').trim();
  const before = getComputedStyle(h2, '::before').content;
  if (!before || before === 'none' || before === 'normal') return words;
  const sl = getComputedStyle(h2.parentElement).getPropertyValue('--sl')
    .trim().replace(/^["']|["']$/g, '');
  return `${sl || i + 1}. ${words}`;
}

function anchorOf(h2, i) {
  const sec = h2.parentElement;
  if (!sec.id) sec.id = `section-${i + 1}`;
  return sec.id;
}

// The fold a heading opens: the box right after it.
const foldOf = (h2) => {
  const d = h2.nextElementSibling;
  return d && d.matches(FOLD) ? d : null;
};

const boxes = new WeakMap();     // root -> {box, search, list, toggle}

function makeBox(root, before) {
  const box = document.createElement('div');
  box.className = 'plan-contents';
  const search = document.createElement('input');
  search.type = 'search';
  search.className = 'filter';
  search.placeholder = 'Search…';
  search.setAttribute('aria-label', 'Search the contents');
  const nav = document.createElement('nav');
  nav.className = 'toc';
  const header = document.createElement('div');
  header.className = 'toc-header';
  const h = document.createElement('h2');
  h.textContent = 'Contents';
  const ctl = document.createElement('div');
  ctl.className = 'toc-controls';
  const toggle = document.createElement('button');
  toggle.type = 'button';
  toggle.className = 'toc-toggle-btn';
  ctl.append(toggle);
  header.append(h, ctl);
  const list = document.createElement('ol');
  nav.append(header, list);
  box.append(search, nav);
  (before || root).before(box);

  const folds = () => [...root.querySelectorAll(`${HEADS} + ${FOLD}`)];
  // The words without their emoji, as the plan pages' Contents says them
  // (a link-like word in the box's corner, not a button in the row).
  const sync = () => {
    toggle.textContent = folds().some((d) => !d.open)
      ? CONTROLS.expandAll.text : CONTROLS.collapseAll.text;
  };
  // EXPAND ALL opens every section, or — when all are open — shuts them.
  toggle.addEventListener('click', () => {
    const open = folds().some((d) => !d.open);
    for (const d of folds()) d.open = open;
    sync();
  });
  document.addEventListener('toggle', (e) => {
    if (e.target.matches && e.target.matches(FOLD)) sync();
  }, true);
  // SEARCH narrows the Contents, as on a plan page.
  const narrow = () => {
    const q = search.value.trim().toLowerCase();
    list.querySelectorAll('li').forEach((li) => li.classList.toggle(
      'search-hidden', !!q && !li.textContent.toLowerCase().includes(q)));
  };
  search.addEventListener('input', narrow);
  // A Contents row, or an address with its section's anchor, opens the
  // section it names before the page goes there.
  const openFor = (id) => {
    const sec = id && document.getElementById(id);
    const h2 = sec && sec.querySelector(':scope > h2.section-title');
    const d = h2 && foldOf(h2);
    if (d && !d.open) d.open = true;
  };
  list.addEventListener('click', (e) => {
    const a = e.target.closest('a[href^="#"]');
    if (a) openFor(decodeURIComponent(a.getAttribute('href').slice(1)));
  });
  window.addEventListener('hashchange', () => openFor(
    decodeURIComponent(location.hash.slice(1))));
  const state = { box, search, list, h, sync, narrow, openFor,
                  first: true };
  boxes.set(root, state);
  return state;
}

/** THE CONTENTS BOX for the sections under `root`: the plan pages' Search
 *  and Contents, put before `before` (default: `root`) the first time and
 *  redrawn in place after that — so a page that redraws calls it after
 *  every draw. Shown only with two or more sections. Counts come from
 *  each heading's `data-count`, and their sum goes on "Contents" when
 *  the page counts at all. It wires the chevrons too (controls.js). */
export function mountContents(root, { before = null } = {}) {
  wireChevrons();
  syncChevrons(root);
  const st = boxes.get(root) || makeBox(root, before);
  const heads = [...root.querySelectorAll(HEADS)];
  st.box.hidden = heads.length < 2;
  st.list.replaceChildren(...heads.map((h2, i) => {
    const li = document.createElement('li');
    const a = document.createElement('a');
    a.href = '#' + encodeURIComponent(anchorOf(h2, i));
    a.textContent = headLabel(h2, i);
    if (h2.dataset.count != null) a.dataset.count = h2.dataset.count;
    li.append(a);
    return li;
  }));
  const total = heads.reduce((n, h2) => n + (+h2.dataset.count || 0), 0);
  if (total) st.h.dataset.count = String(total);
  else delete st.h.dataset.count;
  st.narrow();
  st.sync();
  // The address's section, once there is one to open: on the first draw.
  if (st.first && location.hash) {
    st.first = false;
    st.openFor(decodeURIComponent(location.hash.slice(1)));
  }
  return st.box;
}
