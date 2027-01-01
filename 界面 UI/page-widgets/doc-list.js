// doc-list.js — a list of documents in folding groups, the one clicked
// open in a card beside it (user decision 2026-12-03: "the Healing Log's
// Disclosures page's style" for 总体规划 Master Plan's LLM Enquiries).
// Drawn by Disclosures and Notes in 疗愈日志 Healing Log and by LLM
// Enquiries; its folds, its archived switch and its open-one rows are
// also every other Healing Log list's (Candidates, Emails, Questions).
// Moved here from healing.js that day, unchanged in what it draws.
//
// THE SHAPE (user decisions 2026-11-21 to 2026-11-28, on Disclosures):
// one list, numbered straight through, under captions that fold; each row
// a small ↗ that opens its file, the document's name, and the page's
// own facts at its right end (a date, a word count); a column heading on
// a caption's line over those dates; the archive behind a "Show archived"
// switch; the row clicked opens the document in the card, a Copy button
// at its top right, and stays open across a refresh.
//
// The ↗ is a `.open[data-open]` span: the PAGE opens the file, through
// its own helper (a click handler on `.open[data-open]`). This module
// only draws it and keeps a click on it from toggling the row.
//
// Its look: styles/doc-list.css, with base.css's split page
// (.container.split, #pane) and email.css's card (.mail).

import { esc, copyText } from './email-box.js';
import { EMPTY_HINT, label, mountFoldAll } from './controls.js';
import { confirmInline } from './edit-mode.js';
import { dragHandle, dragOrder } from './drag-order.js';

const p = (cls, html) => (html ? `<p class="${cls}">${html}</p>` : '');

// ---- folds -----------------------------------------------------------------

// A fold is a plan-page section: its heading, with the chevron in the
// margin that opens and shuts the .section-collapse under it (docs.css;
// wired below). The <summary> stays, hidden, for find-in-page.
// TWO LEVELS (user decision 2026-12-05, the split page type's rule —
// page_types, its Page Types demo): `fold` is the UPPER level, shut at
// first, holding `docGroups`' captions (`foldGroup`), each over its
// rows; a list with one level uses the captions alone. 菜谱 Recipe
// Book's Cook Table was the first to fold in two.
export const CHEVRON = '<button type="button" class="section-chevron" '
  + 'aria-expanded="false" aria-label="Show" title="Show"></button>';

export function fold(title, inside, id) {
  return `<div class="ht-sec"><h2 class="section-title">${CHEVRON}`
    + `${esc(title)}</h2><details class="section-collapse" `
    + `data-fold="${esc(id || title)}"><summary>${esc(title)}</summary>`
    + `<div class="inside">${inside}</div></details></div>`;
}

// A LIST'S SECTION THAT FOLDS (user decision 2026-11-24, Disclosures):
// its caption with the fold's chevron in the margin, over a
// details.section-collapse holding the rows. Open until shut; then
// remembered as left (the page's `rememberFolds`).
// `aside`, when given, is a column heading at the caption's right end,
// over what the rows show there (Disclosures' dates, 2026-11-28).
// `i`, when given, makes the caption's words a row of `openOne`'s, item
// `i`: they open a card for the whole group (Questions' Ready to ask,
// user decision 2026-12-17). The chevron still folds it.
export function foldGroup(title, rows, aside, i = null) {
  return (i === null ? `<h3 class="row-group">${CHEVRON}${esc(title)}`
    : `<h3 class="row-group" data-i="${i}">${CHEVRON}`
      + `<a href="#" title="Open them all in one card">${esc(title)}</a>`)
    + (aside ? `<span class="col-head">${esc(aside)}</span>` : '') + '</h3>'
    + `<details class="section-collapse list-fold" data-fold="${esc(title)}"`
    + ` open><summary>${esc(title)}</summary>`
    + `<ul class="compact">${rows}</ul></details>`;
}

// Each chevron says whether its fold is open, and opens it. Wired once,
// for the page's #content and #pane.
const FOLDS = ':is(#content, #pane)';
export function syncChevrons() {
  document.querySelectorAll(`${FOLDS} details.section-collapse`)
    .forEach((d) => {
      const btn = d.previousElementSibling
        && d.previousElementSibling.querySelector('.section-chevron');
      if (!btn) return;
      btn.setAttribute('aria-expanded', String(d.open));
      btn.title = d.open ? 'Hide' : 'Show';
      btn.setAttribute('aria-label', btn.title);
    });
}
document.addEventListener('toggle', syncChevrons, true);
document.addEventListener('click', (e) => {
  // Handled already (controls.js wireChevrons, on a page that has both):
  // a second toggle would put the fold straight back.
  if (e.defaultPrevented) return;
  const btn = e.target.closest
    && e.target.closest(`${FOLDS} .section-chevron`);
  if (!btn) return;
  e.preventDefault();
  const d = btn.parentElement.nextElementSibling;
  if (d && d.matches('details.section-collapse')) d.open = !d.open;
});

// EXPAND ALL over a split page's folds — both levels, in its list and its
// card — is the page's one button (controls.js, THE EXPAND ALL BUTTON;
// user decision 2026-12-14), in its controls line (index_page
// FOLD_BUTTON). `listFolds` is what it opens; `mountListFoldAll()` wires
// it, once, and returns its `sync` for after a redraw.
export const listFolds = () => [...document.querySelectorAll(
  `${FOLDS} details`)];
export const mountListFoldAll = () => mountFoldAll(listFolds);

// ---- the archived switch ---------------------------------------------------
// ONE SWITCH (user decisions 2026-11-24): the shelf's pill (base.css
// `.chips`), at the top of the page. The label says
// what a click does; no count. ALWAYS THERE on a page whose list has an
// archive, with nothing in it yet too (user decision 2026-12-31: "i'd
// show it everywhere with this page style"; none was drawn before).

const archivedLabel = (on) => `${on ? 'Hide' : 'Show'} archived`;

export function archivedSwitch(on = false) {
  return '<div class="chips"><button type="button" role="switch" '
    + `id="show-archived" aria-checked="${on}">${archivedLabel(on)}`
    + '</button></div>';
}

// LEFT AS IT WAS (user decision 2026-12-30; off on every load before):
// each list's switch is remembered on this device under a key of its own.
// `archivedShown(key)` reads it, off at first. `showArchived(key, on)`
// sets it; with `keep` false only until the page is left, for a link
// straight to an archived row, which is not the user's choice of view.
const archivedNow = new Map();
export function archivedShown(key) {
  if (archivedNow.has(key)) return archivedNow.get(key);
  try { return localStorage.getItem(key) === '1'; }
  catch (e) { return false; }                               // private
}
export function showArchived(key, on, { keep = true } = {}) {
  archivedNow.set(key, on);
  if (!keep) return;
  try { localStorage.setItem(key, on ? '1' : '0'); }
  catch (e) { /* private */ }
}

export function wireArchivedSwitch(onToggle) {
  const t = document.getElementById('show-archived');
  if (!t) return;
  t.addEventListener('click', () => {
    const on = t.getAttribute('aria-checked') !== 'true';
    t.setAttribute('aria-checked', String(on));
    t.textContent = archivedLabel(on);
    onToggle(on);
  });
}

// ---- one open at a time ----------------------------------------------------

// A LIST WHOSE ROWS OPEN IN A BOX (user decisions 2026-11-11, 2026-11-21):
// a click on a row draws `draw(item)` into `box`, a click on the same row
// shuts it. THE OPEN ONE SURVIVES A REFRESH (user decision 2026-11-23):
// the open item is kept under `key` for the tab's session, by
// `idOf(item)`, and reopened on refresh. ONLY ITS ROW CLOSES IT (user
// decision 2026-12-02): a click anywhere else leaves the pane open.
// An item may have no row (a grouped question, 2026-12-31): the page
// opens it through `key`. Returns what is open now, as a function.
export function openOne(list, box, items, { key, idOf, draw, after }) {
  let shown = null;
  const show = (i) => {
    shown = shown === i ? null : i;
    try {
      if (shown === null) sessionStorage.removeItem(key);
      else sessionStorage.setItem(key, idOf(items[shown]));
    } catch (e) { /* private */ }
    const html = draw(shown === null ? null : items[shown]);
    box.innerHTML = html;
    box.hidden = !html;
    // wire what the box holds (Thoughts' log is a form)
    if (after && shown !== null) after(items[shown]);
    list.querySelectorAll(':is(li, h3)[data-i]').forEach((li) => li.classList
      .toggle('on', li.dataset.i === String(shown)));
  };
  list.addEventListener('click', (ev) => {
    // a row, or a caption's words (`foldGroup`'s `i`), never its chevron
    const hit = ev.target.closest('li[data-i], h3[data-i] > a');
    const li = hit && hit.closest('[data-i]');
    // a file link in the row opens the file, not the row
    if (!li || ev.target.closest('.open[data-open]')) return;
    ev.preventDefault();
    show(Number(li.dataset.i));
  });
  box.hidden = true;
  let kept = null;
  try { kept = sessionStorage.getItem(key); } catch (e) { /* private */ }
  const at = items.findIndex((x) => idOf(x) === kept);
  if (at >= 0) show(at);
  return () => (shown === null ? null : items[shown]);
}

// ---- rows and groups -------------------------------------------------------

// AN EMPTY SECTION SAYS SO (user decisions 2026-11-24): one line under its
// caption, drawn as a page's `p('empty', …)` is (`.empty`). ONE HINT FOR
// EVERY EMPTY SECTION (user decision 2026-12-04): the shelf's, controls.js
// `EMPTY_HINT`, not words of each list's own.
export const emptyRow = () =>
  `<li class="row-empty empty">${esc(EMPTY_HINT)}</li>`;

// THE ↗ STANDS BEFORE THE NAME (user decision 2026-12-30; after it
// before, wherever each name ended), in a slot of one width, so the
// arrows line up and the names do too. A row with no file keeps the slot
// empty; a list where no row has one shows no slot (doc-list.css).
export const OPEN_GAP = '<span class="doc-open-gap"></span>';

// One document's row: its number, the ↗ that opens its file when it has
// one, its name, then `tail`, the page's own facts at the row's right
// end (doc-list.css lines them up). `x.nameHtml`, when given, is the name
// as the page draws it, already escaped (a sealed value's 「」, LLM
// Enquiries' E2EE part).
export function docRow(x, i, tail = '') {
  return `<li data-i="${i}"><a href="#">`
    + `<span class="num">${i + 1}.</span> `
    + (x.open ? `<span class="open doc-open" data-open="${esc(x.open)}" `
      + 'role="link" title="Open in VS Code" aria-label="Open in VS Code">'
      + '</span>' : OPEN_GAP)
    + `${x.nameHtml ?? esc(x.name)}${tail}</a></li>`;
}

// `rows` (one per item, in the items' order) filed by stage: `stages` is
// [[caption, column heading]…] in page order, `stageOf(item)` its caption.
// The items come sorted by stage, so the numbers run straight through.
export function byStage(items, rows, stages, stageOf) {
  return stages.map(([g, aside]) =>
    [g, rows.filter((_, i) => stageOf(items[i]) === g), aside]);
}

// The groups as folds. EVERY CAPTION, EMPTY OR NOT (user decision
// 2026-11-24), the empty hint when it has no rows; the `archived` one
// only with the archive shown.
export function docGroups(groups, { archived = null,
                                    showArchived = false } = {}) {
  return groups
    .filter(([g, r]) => r.length || g !== archived || showArchived)
    .map(([title, r, aside, i]) => foldGroup(title,
      r.length ? r.join('') : emptyRow(), aside, i));
}

// ---- the page --------------------------------------------------------------

// A DOCUMENT'S CARD (user decisions 2026-11-21, 2026-11-24): its whole
// markdown as HTML (`x.html`, rendered by the page's helper), a Copy
// button at its top right for the text, plain, and an Edit button left of
// it when the page lets this one be edited (`canEdit`). Nothing while
// closed; "Not found." for a lost file.
// THE BUTTONS' LINE ALWAYS HOLDS A TITLE (user decision 2026-12-17): a
// document that doesn't open with its own heading (an invitation, shown
// without it) gets its name there, or its first words would run under
// Copy. It stands outside `.self-context`, so Copy never takes it.
// `tools`, the page's own buttons, already drawn, go first on the line
// (Healing Log's Sessions page's Next session button, 2026-12-18).
const ownTitle = (x) => /^\s*<h1[\s>]/.test(x.html);
export function docCard(x, canEdit = false, tools = '') {
  if (!x) return '';
  return x.found
    ? `<div class="doc-tools">${tools}`
      + (canEdit ? '<button type="button" class="cp doc-edit" '
        + `title="Edit this document">${esc(label('edit'))}</button>` : '')
      + '<button type="button" class="cp doc-copy" title="Copy this '
      + 'document">Copy</button></div>'
      + (ownTitle(x) ? ''
        : `<h1 class="doc-title">${x.nameHtml ?? esc(x.name)}</h1>`)
      + `<div class="self-context">${x.html}</div>`
    : p('empty', 'Not found.');
}

// What Copy takes: the document as it reads, with its list numbers and
// link addresses (copy-text.js's plainText, loaded by email-box.js).
const plainText = (el) => window.plainText(el);

export function wireDocCopy(box) {
  box.addEventListener('click', (ev) => {
    const btn = ev.target.closest('.doc-copy');
    if (!btn) return;
    copyText(plainText(box.querySelector('.self-context')), btn);
  });
}

// A DOCUMENT EDITED IN ITS CARD (user decision 2026-12-12, Disclosures):
// Edit turns the card into one box holding the file's own markdown
// (`x.text`), its buttons Cancel and Save where Edit and Copy were; Copy
// is away meanwhile, so a half-changed text is never copied. `save(x,
// text)` is the page's: it writes the file and redraws, or resolves to
// false, and the box stays with what was typed. NOTHING TYPED IS LOST BY
// A CLICK: with changes made, Cancel, another row, a drag or the archived
// switch asks in the card first, and leaving the page gets the browser's
// own question.
// MORE THAN THE TEXT (user decision 2026-12-30, Disclosures' questions):
// `extra(x)`, when given, is what the page edits along with it, under the
// box: {el, dirty()}, handed to `save` as its third argument, or null.
// `textOf(x)`, when given, is the text to edit, where `x.text` is not it.
let editing = null;       // {dirty(), ask()} while a card is being edited
// A card the page draws and edits itself (Questions' Ready to ask, user
// decision 2026-12-17) keeps its changes the same way: it hands over its
// {dirty(), ask()} here, and null when it is done.
export function setEditing(e) {
  editing = e;
  if (e) guardEditing(document.getElementById('content'));
}

window.addEventListener('beforeunload', (ev) => {
  if (!editing || !editing.dirty()) return;
  ev.preventDefault();
  ev.returnValue = '';
});

function wireDocEdit(content, box, current,
                     { can, save, extra = () => null,
                       textOf = (x) => x.text }, tools, after) {
  const open = (x) => {
    box.innerHTML = '<div class="doc-tools">'
      + '<button type="button" class="cp doc-cancel">Cancel</button>'
      + '<button type="button" class="cp doc-save">'
      + `${esc(label('commit'))}</button></div>`
      + '<div class="doc-ask" role="status"></div>'
      + '<textarea class="doc-text" spellcheck="true"></textarea>';
    const area = box.querySelector('.doc-text');
    const ask = box.querySelector('.doc-ask');
    const saveBtn = box.querySelector('.doc-save');
    area.setAttribute('aria-label', x.name);
    // without the file's last line end, so typing goes on from its last
    // line (an empty bullet, say); the writer puts it back
    area.value = textOf(x).replace(/\n+$/, '');
    const was = area.value;       // as the box holds it, line ends and all
    const more = extra(x);
    if (more) box.append(more.el);
    const changed = () => area.value !== was || !!(more && more.dirty());
    const close = () => {
      editing = null;
      box.innerHTML = docCard(x, true, tools(x));
      if (after) after(x);        // the card drawn again, wired again
    };
    editing = {
      dirty: () => area.isConnected && changed(),
      ask: () => confirmInline(ask, 'Discard your changes?', {
        yes: 'Discard', no: 'Keep editing', onYes: close,
        onNo: () => { ask.replaceChildren(); area.focus(); },
      }),
    };
    box.querySelector('.doc-cancel').addEventListener('click', () => {
      if (editing.dirty()) editing.ask();
      else close();
    });
    saveBtn.addEventListener('click', async () => {
      if (!changed()) { close(); return; }
      const mine = editing;
      saveBtn.disabled = true;
      area.readOnly = true;
      const ok = await save(x, area.value, more);
      if (ok !== false) {
        if (editing === mine) editing = null;
        return;
      }
      saveBtn.disabled = false;
      area.readOnly = false;
    });
    area.focus({ preventScroll: true });
    area.setSelectionRange(was.length, was.length);
  };
  box.addEventListener('click', (ev) => {
    const x = current();
    if (ev.target.closest('.doc-edit') && x && can(x)) open(x);
  });
  guardEditing(content);
}

function guardEditing(content) {
  if (content.dataset.docEditGuard) return;    // it outlives a redraw
  content.dataset.docEditGuard = '1';
  const guard = (sel) => (ev) => {
    if (!editing || !editing.dirty() || !ev.target.closest(sel)) return;
    // the card's own rows, where it stands beside the list, are the edit
    if (ev.target.closest('.doc-box')) return;
    ev.preventDefault();
    ev.stopPropagation();
    editing.ask();
  };
  content.addEventListener('click', guard('li, h3 > a, #show-archived'), true);
  for (const t of ['pointerdown', 'mousedown', 'touchstart', 'keydown']) {
    content.addEventListener(t, guard('.drag-handle'),
                             { capture: true, passive: false });
  }
}

// The whole list into #content, the card into #pane (or beside the list
// when the page has no pane): `groups` from `docGroups`; `archived`, when
// not null, draws the switch in that state and calls `onArchived(on)`
// when it is flipped; `items` the rows' items in number order, opened by
// `openKey`/`idOf`; `cls` the page's own class on the list's wrapper;
// `draw(item)` the card (`docCard`'s by default) and `after(item)` what
// wires it once drawn. `drag`, when given, makes the rows draggable
// (`wireStageDrag`, below). `edit`, when given, lets the card be edited
// (`wireDocEdit`, above; with `docCard` only): {can(item), save(item,
// text, extra), extra(item)?, textOf(item)?}. `tools(item)`, when given,
// is the page's own buttons on the card's line (`docCard`'s `tools`), for
// the default card and an edited one; a page's own `draw` puts them in itself.
const noTools = () => '';
export function drawDocList({ groups, items, openKey, idOf,
                              archived = null, onArchived = () => {},
                              draw = null, after = null, cls = '',
                              drag = null, edit = null, tools = noTools }) {
  const content = document.getElementById('content');
  const pane = document.getElementById('pane');
  const box = '<div class="mail doc-box" id="doc-box"></div>';
  content.innerHTML = (archived === null ? '' : archivedSwitch(archived))
    + `<div class="row site-index ${cls}"><div class="main">`
    + (groups.length
      ? `<div id="doc-list" class="doc-list">${groups.join('')}</div>`
      : p('empty', esc(EMPTY_HINT)))
    + '</div>'
    + (pane ? '' : `<div class="side">${box}</div>`) + '</div>';
  if (pane) pane.innerHTML = `<div class="${cls}">${box}</div>`;
  wireArchivedSwitch(onArchived);
  // shut until a row is clicked, and for good when there is none
  document.getElementById('doc-box').hidden = true;
  if (drag) wireStageDrag(document.getElementById('doc-list'), items, idOf,
                          drag);
  if (!items.length) return;
  const current = openOne(document.getElementById('doc-list'),
    document.getElementById('doc-box'), items,
    { key: openKey, idOf, after,
      draw: edit ? (x) => docCard(x, !!x && edit.can(x), x ? tools(x) : '')
        : draw || ((x) => docCard(x, false, x ? tools(x) : '')) });
  wireDocCopy(document.getElementById('doc-box'));
  if (edit) {
    wireDocEdit(content, document.getElementById('doc-box'), current, edit,
                tools, after);
  }
}

// ---- dragging rows between stages ------------------------------------------

// A ROW MOVES UP, DOWN, OR INTO ANOTHER STAGE BY ITS GRIP (user decisions
// 2026-12-04, Questions and Disclosures, "any page with this flow"): the
// shelf's drag (drag-order.js), one ⠇ per row. The folds named in
// `stages` share one drag group, so a row dropped into another of them
// changes its stage; every other fold (Disclosures' Supporting
// documents) only reorders within itself. A row is an item's
// (`data-i`, given `idOf(item)` as its id) or carries its own `data-id`.
// `onMove({id, stage, ids, keyboard})` gets the row moved, the caption of
// the fold it landed in and that fold's ids in their new order; the page
// saves and redraws.
export function wireStageDrag(list, items, idOf, { stages, onMove }) {
  if (!list) return;
  for (const fold of list.querySelectorAll('details.list-fold')) {
    const ul = fold.querySelector(':scope > ul');
    const stage = fold.dataset.fold;
    if (!ul) continue;
    for (const li of ul.children) {
      if (li.dataset.i !== undefined && items[+li.dataset.i]) {
        li.dataset.id = idOf(items[+li.dataset.i]);
      }
      if (li.dataset.id) li.prepend(dragHandle());
    }
    dragOrder(ul, {
      group: stages.includes(stage) ? 'doc-stages' : `doc-fold:${stage}`,
      onDrop: (ids, { moved, keyboard }) =>
        onMove({ id: moved, stage, ids, keyboard }),
    });
  }
}
