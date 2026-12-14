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
//     "Contents", and the page's one Expand all (controls.js, THE EXPAND
//     ALL BUTTON) in the box's corner, opening or shutting every section.
//     With fewer sections the box hides and the button stands in the
//     controls line: the page's own `#fold-all` where it draws one, else
//     this box's, moved there (`homeFoldAll`). Search narrows the
//     Contents, as on a plan page.
//
// THE LOOK IS THE PLAN PAGES' OWN STYLESHEETS', never this file's: base.css
// (.filter, .toc, .toc-header, the button) and docs.css (headings,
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
//
//   A page whose sections are drawn its own way — the Death Plan's folds,
//   whose headings carry a number, a uuid and a sealed title — names
//   them: `heads` (its section headings, each followed in its section by
//   its fold), `folds` (what Expand all opens: every fold, sub-folds
//   included, where its own button opened them all) and `label` (a
//   heading's Contents line, text or nodes).

import { CHEVRON, EMPTY_HINT, boxFoldAll, chevron, emptyHint, foldAllButton,
         foldBox, homeFoldAll, rememberFolds, syncChevrons, wireChevrons,
         wireFoldAll } from './controls.js';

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
// its words. Read off the drawn heading, so the two cannot disagree: as it
// shows (innerText), so a heading set on two lines — English over Chinese,
// the Checklist's — reads "English · 中文", and what CSS draws (a count)
// stays out.
function headLabel(h2, i) {
  const words = (h2.innerText || h2.textContent).split(/\s*\n\s*/)
    .filter(Boolean).join(' · ').replace(/\s+/g, ' ').trim();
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

// The section headings under `root`: the page's own (`heads`, a selector
// or a function), else every `section > h2.section-title`.
function headsOf(root, heads) {
  if (typeof heads === 'function') return heads();
  return [...root.querySelectorAll(heads || HEADS)];
}

// The fold a heading opens: the first box after it in its section — not
// always the very next element, since a page may keep a row under its
// heading outside the fold (the Checklist's "How to use it").
const foldOf = (h2) => {
  for (let el = h2.nextElementSibling; el; el = el.nextElementSibling) {
    if (el.matches(FOLD)) return el;
  }
  return null;
};

const boxes = new WeakMap();     // root -> {box, search, list, button, …}

function makeBox(root, before, opts) {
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
  // EXPAND ALL, the page's one (controls.js): it opens every section, or
  // — when all are open — shuts them.
  const button = foldAllButton();
  ctl.append(button);
  header.append(h, ctl);
  const list = document.createElement('ol');
  nav.append(header, list);
  box.append(search, nav);
  (before || root).before(box);

  const folds = () => (opts.folds ? opts.folds()
    : headsOf(root, opts.heads).map(foldOf).filter(Boolean));
  const sync = wireFoldAll(button, folds);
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
    const h2 = sec && sec.querySelector(':scope > h2');
    const d = h2 && foldOf(h2);
    if (d && !d.open) d.open = true;
  };
  list.addEventListener('click', (e) => {
    const a = e.target.closest('a[href^="#"]');
    if (a) openFor(decodeURIComponent(a.getAttribute('href').slice(1)));
  });
  window.addEventListener('hashchange', () => openFor(
    decodeURIComponent(location.hash.slice(1))));
  const state = { box, search, list, h, ctl, button, sync, narrow, openFor,
                  opts, first: true };
  boxes.set(root, state);
  return state;
}

/** THE CONTENTS BOX for the sections under `root`: the plan pages' Search
 *  and Contents, put before `before` (default: `root`) the first time and
 *  redrawn in place after that — so a page that redraws calls it after
 *  every draw. Shown only with two or more sections. Counts come from
 *  each heading's `data-count`, and their sum goes on "Contents" when
 *  the page counts at all. It wires the chevrons too (controls.js).
 *  `heads`, `folds` and `label`: a page's own sections (see the top). */
export function mountContents(root, { before = null, heads = null,
                                      folds = null, label = null } = {}) {
  wireChevrons();
  syncChevrons(root);
  const st = boxes.get(root)
    || makeBox(root, before, { heads, folds, label });
  const hs = headsOf(root, st.opts.heads);
  st.box.hidden = hs.length < 2;
  // THE BUTTON'S PLACE: the box's corner while it shows; else the controls
  // line — where the page keeps its own #fold-all (wired by the page, and
  // shown by docs.css once the box hides) this one waits in the box.
  if (!st.box.hidden) boxFoldAll(st.button, st.ctl);
  else if (!document.getElementById('fold-all')) homeFoldAll(st.button);
  st.list.replaceChildren(...hs.map((h2, i) => {
    const li = document.createElement('li');
    const a = document.createElement('a');
    a.href = '#' + encodeURIComponent(anchorOf(h2, i));
    a.append((st.opts.label || headLabel)(h2, i));
    if (h2.dataset.count != null) a.dataset.count = h2.dataset.count;
    li.append(a);
    return li;
  }));
  // The total: the counts' sum, or — where every count is a done count
  // ("10/23", the agreed style's point 5) — the dones over the items.
  const counts = hs.map((h2) => h2.dataset.count).filter((c) => c);
  const done = counts.length && counts.every((c) => /^\d+\/\d+$/.test(c));
  const sum = (k) => counts.reduce((n, c) => n + (+c.split('/')[k] || 0), 0);
  const total = done ? `${sum(0)}/${sum(1)}` : sum(0);
  if (done || total) st.h.dataset.count = String(total);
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
