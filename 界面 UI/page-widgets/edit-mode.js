// edit-mode.js — THE shelf's edit mode: how a page turns from reading into
// editing, and how its text is edited where it is read (user decision
// 2026-10-24: share the editing layer, keep each app's data its own).
// First caller: 临终规划 Death Plan's lists.
//
// WHAT THE USER SEES. A page reads clean. "✏ Edit" (index_page's
// EDIT_BUTTON, first in the page's `.controls-row` under its status line —
// one place on every edited page, user decision 2026-11-15) turns
// it to "✏ Editing…": the page's text becomes editable IN PLACE — same
// font, same size, same spot, a faint dashed outline marking each field —
// and the editing controls (delete, add) appear. Enter commits a one-line
// field, Esc puts it back, and leaving a field commits it. Nothing pops
// up: a delete asks in its own line ("Delete this? Delete · Keep").
//
// WHERE THE LINE FALLS (plan-chrome.js's test, kept): this module knows how
// editing LOOKS and BEHAVES, never what is being edited or how it is saved.
// A field tells its page "this changed to X" (`onCommit`) and the page
// saves however it saves — the planner seals and stores it at once.
//
// HOW TO USE IT:
//
//     <link rel="stylesheet" href="…/界面 UI/styles/docs.css">
//     <div class="container"> … </div>
//     <div class="controls-row">                 (index_page EDIT_BUTTON)
//       <button id="edit-btn" data-control="edit" hidden>Edit</button>
//     </div>
//
//     import { editToggle, isEditing, editable, editableRegion,
//              stopEditing, confirmInline, keepEditFocus, openPopover,
//              closePopover }
//       from '…/界面 UI/page-widgets/edit-mode.js';
//
//     editToggle($('edit-btn'), { onChange: (on) => redraw() });
//     // while drawing a row, in edit mode:
//     const t = document.createElement('span');
//     t.dataset.field = 'title';            // keepEditFocus finds it by this
//     editable(t, { value: entry.title, placeholder: 'Title',
//                   onCommit: (v) => save(id, { title: v }) });
//     // around every redraw:
//     keepEditFocus(listRoot, () => redraw());
//
// - The mode is the `.editing` class on `.container`, the plan pages' own,
//   so docs.css's `.editing …` rules (grips, controls) mean the same thing
//   on every page.
// - `keepEditFocus` lets a page redraw while a field is being typed in — a
//   tick saved elsewhere, a field committed — without losing the caret or
//   the unsaved text: the field is found again by its row's `data-id` and
//   its own `data-field`.
// - `editable` edits ONE value as text (the planner's fields); a block that
//   holds more — the plan pages' bilingual rows, links in them — uses
//   `editableRegion`, which keeps the block's children and only reports
//   that it changed. One behaviour either way: Enter, Esc, leave to commit.
// - A PAIR — one thing in English and Chinese — is edited in ONE box
//   (`editablePair`, user decisions 2026-12-13: "one box like the plan
//   pages'", "make sure all pages are SSOT"): its two lines are armed as
//   any field is, and the box around them is the one outline. Their names
//   while empty come from `pairNames`, so every page words them alike.
// - The look (the outline, the placeholder, the button) is docs.css's.
//
// SAVE, OR DISCARD (user decision 2026-10-24: "offer to save or click edit
// again to discard changes … and SSOT this logic"). A page that passes
// `draft` to `editToggle` edits a DRAFT: nothing is written while editing.
// The controls row shows "💾 Save (3 changes)"; Save writes the lot and
// leaves edit mode; ✏ again with changes made asks in the row — "Discard
// 3 changes? Discard · Keep editing" — and with none simply leaves. Leaving
// the page with changes gets the browser's own "leave site?". The page
// says what changed (`noteChange`, once per edit), how to write it
// (`draft.save`, which returns false on failure: edit mode stays, the
// draft kept) and how to put itself back (`draft.discard`). This module
// counts, words the buttons and asks; the page owns the data, as above.
//
//     const set = editToggle($('edit-btn'), { onChange, draft: {
//       save: async () => writeAll(),   // false: not saved
//       discard: () => redrawFromSaved(),
//     } });
//     // after each edit:  noteChange();
//
// EVERY EDIT HAS ITS SAVE (user decision 2026-12-07: "SSOT the save
// button, not just the editing button. everywhere there's edit, there
// should be a save button"). A page with no `draft` writes each field
// as it is left (采购 Procurement's Sourcing and Addresses); it still
// gets "💾 Save", which commits the field being typed in and leaves edit
// mode — the same button and the same exit as a draft page's with
// nothing staged. So no caller makes a Save of its own.
//
// The Save button is the page's `#save-btn` if it has one (the plan
// pages'), else made beside ✏. `saveKey` names its words in controls.js:
// `commit` ("Save") by default, `save` ("Save to file") for a download.
//
// Callers: 临终规划 Death Plan's lists (lists.js), and since the
// same day every plan page and the site map (plan-chrome.js) — all three
// on the draft too (lists.js, plan-renderer.js, the site map's page) —
// then the Master Plan's Intentions and Dependencies, the Healing Log's
// Therapy, and Procurement's Sourcing and Addresses (no draft).

import { label } from './controls.js';

/** The page's `.container`, which carries the mode. */
const box = () => document.querySelector('.container');

/** Whether the page is in edit mode. */
export const isEditing = () => !!(box()
  && box().classList.contains('editing'));

/** Wire `button` as the page's edit switch. `onChange(on)` after each
 *  switch. Returns `set(on)`, to switch from code, with `set.toggle()` —
 *  what a click does (with a draft, ask before discarding). `listen:
 *  false` when the page's markup already calls something on click (the
 *  plan pages' `onclick="toggleEdit()"`), which then calls `set.toggle`.
 *  `draft`: {save, discard, saveButton?, saveKey?} — see SAVE, OR
 *  DISCARD in the header. */
// An approved phone or tablet reads only (引擎 Engines/device_door, whose
// PORT this is): there the button is not shown.
const READ_ONLY_PORT = '3444';

export function editToggle(button, { onChange = () => {}, listen = true,
                                     draft = null } = {}) {
  const set = (on) => {
    box().classList.toggle('editing', on);
    button.textContent = label(on ? 'editing' : 'edit');
    button.classList.toggle('active', on);
    button.setAttribute('aria-pressed', on ? 'true' : 'false');
    if (D) {
      D.count = 0;
      D.ask.replaceChildren();
      paintSave();
    }
    onChange(on);
  };
  const toggle = () => {
    if (!isEditing()) set(true);
    else if (!D || !D.count) set(false);
    else askDiscard();
  };
  set.toggle = toggle;
  if (button.tagName === 'BUTTON') button.type = 'button';
  button.textContent = label('edit');
  button.title = 'Edit the text where it is (Esc puts a field back)';
  if (listen) button.addEventListener('click', toggle);
  if (location.port === READ_ONLY_PORT) button.style.display = 'none';
  // No draft: every edit is already written, so Save has nothing more
  // to write than the field being typed in (EVERY EDIT HAS ITS SAVE).
  wireDraft(button, set, draft || { save: () => true, discard: () => {} });
  return set;
}

// ---- the draft (SAVE, OR DISCARD) ----
let D = null;       // {count, set, save, discard, saveButton, saveKey, ask}

function wireDraft(button, set, draft) {
  let b = draft.saveButton || document.getElementById('save-btn');
  if (!b) {
    b = document.createElement('button');
    b.id = 'save-btn';
    button.after(b);
  }
  b.type = 'button';
  b.onclick = null;                  // the markup's onclick="saveFile()"
  b.removeAttribute('onclick');
  b.removeAttribute('data-control');  // its words are this module's now
  const ask = document.createElement('span');
  ask.className = 'edit-ask';
  ask.setAttribute('role', 'status');
  b.after(ask);
  D = { count: 0, set, save: draft.save, discard: draft.discard,
        saveButton: b, saveKey: draft.saveKey || 'commit', ask };
  b.addEventListener('click', () => { saveEdits(); });
  window.addEventListener('beforeunload', (ev) => {
    if (!pendingChanges()) return;
    ev.preventDefault();
    ev.returnValue = '';
  });
  paintSave();
}

function paintSave() {
  const b = D.saveButton;
  const on = isEditing();
  b.hidden = !on;
  // Set, not cleared: docs.css hides #save-btn until a page shows it.
  b.style.display = on ? 'inline-block' : 'none';
  // Never disabled (user decision 2026-12-04: "if nothing is staged,
  // still let save exit with no change"): with nothing to write it leaves
  // edit mode (`saveEdits`).
  b.disabled = false;
  b.textContent = label(D.saveKey) + (D.count ? ' (' + D.count
    + (D.count === 1 ? ' change)' : ' changes)') : '');
}

function changesText() {
  return D.count + (D.count === 1 ? ' change' : ' changes');
}

function askDiscard() {
  confirmInline(D.ask, 'Discard ' + changesText() + '?', {
    yes: 'Discard', no: 'Keep editing',
    onYes: () => discardEdits(),
    onNo: () => D.ask.replaceChildren(),
  });
}

/** One edit made to the draft: a field left changed, a row dragged, added
 *  or deleted. Counted only in edit mode on a page with a draft. */
export function noteChange() {
  if (!D || !isEditing()) return;
  D.count += 1;
  D.ask.replaceChildren();
  paintSave();
}

/** One edit taken back out of the draft before it is saved — a staged
 *  link undone on Dependencies (user decision 2026-11-28): the count
 *  drops by one, so Save says what is really left. */
export function unnoteChange() {
  if (!D || !isEditing() || !D.count) return;
  D.count -= 1;
  D.ask.replaceChildren();
  paintSave();
}

/** How many edits the draft holds (0 outside edit mode). */
export const pendingChanges = () => (D && isEditing() ? D.count : 0);

/** Write the draft (`draft.save`); on success leave edit mode. Resolves
 *  to whether it was saved. The field being typed in is committed first. */
export async function saveEdits() {
  if (!D || !isEditing()) return true;
  const a = document.activeElement;
  if (a && a.isContentEditable) a.blur();
  if (!D.count) {
    D.set(false);
    return true;
  }
  D.saveButton.disabled = true;
  let ok = false;
  try {
    ok = (await D.save()) !== false;
  } catch (err) {
    console.error('edit-mode: the save failed', err);
  }
  if (ok) D.set(false);
  else paintSave();
  return ok;
}

/** Throw the draft away: leave edit mode, then `draft.discard` puts the
 *  page back as last saved. */
export function discardEdits() {
  if (!D) return;
  const was = isEditing();
  D.set(false);
  if (was) D.discard();
}

const lastCommitted = new WeakMap();   // element → its HTML when last left

/** Make `el` editable in place AS IT IS — its children kept, for text that
 *  is more than one value (a plan row's English, its Chinese twin, its
 *  links). `onCommit(el)` when it is left (or Enter, unless `multiline`)
 *  changed since it was last left; Esc puts back what it held then (or
 *  calls `restore`). Calling it again on the same element does nothing
 *  more; `stopEditing` ends it. */
export function editableRegion(el, { multiline = false, onCommit = () => {},
                                     restore = null } = {}) {
  el.classList.add('inline-edit');
  if (multiline) el.classList.add('inline-edit-multi');
  try {
    el.contentEditable = 'plaintext-only';
  } catch (err) {
    el.contentEditable = 'true';          // and paste is made plain below
  }
  el.spellcheck = true;
  el.setAttribute('role', 'textbox');
  if (multiline) el.setAttribute('aria-multiline', 'true');
  lastCommitted.set(el, el.innerHTML);
  if (el.__editRegion) {
    el.__editRegion = { multiline, onCommit, restore };
    return el;
  }
  el.__editRegion = { multiline, onCommit, restore };
  el.addEventListener('keydown', (ev) => {
    if (!el.isContentEditable) return;
    const o = el.__editRegion;
    if (ev.key === 'Escape') {
      ev.preventDefault();
      if (o.restore) o.restore();
      else el.innerHTML = lastCommitted.get(el);
      el.blur();
    } else if (ev.key === 'Enter' && !o.multiline) {
      ev.preventDefault();
      el.blur();
    }
  });
  // Text edited where it is read may sit inside something a click would
  // set off — a link, a checkbox's label, a fold's summary. While it is
  // editable a click only places the caret (it lands on mousedown).
  el.addEventListener('click', (ev) => {
    if (el.isContentEditable) ev.preventDefault();
  });
  el.addEventListener('keyup', (ev) => {
    if (el.isContentEditable && ev.key === ' ') ev.preventDefault();
  });
  el.addEventListener('paste', (ev) => {
    if (!el.isContentEditable) return;
    ev.preventDefault();
    const text = (ev.clipboardData || window.clipboardData).getData('text');
    document.execCommand('insertText', false, el.__editRegion.multiline
      ? text : text.replace(/\s*\n\s*/g, ' '));
  });
  el.addEventListener('blur', () => {
    // Redrawn away mid-edit: keepEditFocus carries the text over.
    if (!el.isConnected || !el.isContentEditable) return;
    if (el.innerHTML === lastCommitted.get(el)) return;
    lastCommitted.set(el, el.innerHTML);
    el.__editRegion.onCommit(el);
    // A commit may refuse the text and put the old one back: what the
    // field holds NOW is what the next edit is measured against, or the
    // same edit made again would go unnoticed.
    lastCommitted.set(el, el.innerHTML);
  });
  return el;
}

/** End `el`'s in-place editing (edit mode left) — a field, or a pair's
 *  box (`editablePair`) and its lines. */
export function stopEditing(el) {
  el.removeAttribute('contenteditable');
  el.classList.remove('inline-edit', 'inline-edit-multi', 'inline-edit-pair',
                      'inline-edit-pair-inline', 'inline-edit-line');
  el.removeAttribute('role');
  el.removeAttribute('aria-multiline');
}

/** Make `el` editable in place, showing `value` — one value, as text.
 *  `onCommit(text)` when it is left (or Enter, on a one-line field) with
 *  text that differs from `value`; Esc restores `value`. `multiline` keeps
 *  Enter as a new line. Built on `editableRegion`. */
export function editable(el, { value = '', placeholder = '', multiline = false,
                               onCommit = () => {} } = {}) {
  el.textContent = value;
  el.dataset.placeholder = placeholder;
  if (placeholder) el.setAttribute('aria-label', placeholder);
  el.dataset.saved = value;
  return editableRegion(el, {
    multiline,
    restore: () => { el.textContent = el.dataset.saved; },
    onCommit: () => {
      const text = multiline ? el.innerText.replace(/\n$/, '')
        : el.textContent.replace(/\s+/g, ' ');
      const clean = text.trim();
      if (!clean) el.textContent = '';    // so the placeholder shows
      if (clean !== el.dataset.saved) {
        el.dataset.saved = clean;
        onCommit(clean);
      }
    },
  });
}

// ONE BOX FOR A PAIR (user decisions 2026-12-13: "the Chinese and English
// seems to be one entry" on the plan pages, separate boxes elsewhere — "I
// want to unify the style", "make sure all pages are SSOT"). One thing in
// two languages is edited as the plan pages edit a row: in one box, its
// English and Chinese lines inside it. Each line is still its own field,
// armed by `editable` or `editableRegion` and committed on its own, so a
// page saves a pair as it saved two fields; only the box is new. Where
// the text is sealed, both lines are typed by hand (no model may read it
// to translate); where it is not, a plan row's Chinese may come from
// Claude — the box is the same either way.
//
// An empty line shows its name greyed, as any empty field. While its twin
// has text it shows only when its box is being typed in (docs.css), so
// arming a page moves nothing (user decision 2026-10-24) and a twin still
// to be written is one Tab or click away. It stays in the page, a line of
// no height, so `keepEditFocus` can put the caret back in it.

/** The names a pair's two lines show while empty, and a sealed pair's
 *  bars: the field's own name on the English line and that name · 中文
 *  on the Chinese one; "English" and "中文" for a pair with no name of its
 *  own. `zhFirst`: the Chinese line leads (a pair whose Chinese is the
 *  main line, as Procurement's). Returns [first line's, second line's]. */
export function pairNames(label = '', { zhFirst = false } = {}) {
  const en = label || 'English';
  const zh = label ? label + ' · 中文' : '中文';
  return zhFirst ? [zh, en] : [en, zh];
}

/** Draw a pair's two lines, `first` and `second` (already armed), in ONE
 *  box: `box`, which holds them both, becomes the dashed outline, and the
 *  lines draw none of their own — any other field in the box (a Checklist
 *  item's count) keeps its own. `inline`: the two share a line, a name and
 *  its twin ("中文 · English"), rather than one under the other; an empty
 *  half of one then stays shown, as it costs no line. Returns `box`. */
export function editablePair(box, first, second, { inline = false } = {}) {
  box.classList.add('inline-edit-pair');
  box.classList.toggle('inline-edit-pair-inline', inline);
  for (const line of [first, second]) {
    if (line) line.classList.add('inline-edit-line');
  }
  return box;
}

// THE FLOATING PANEL (user decision 2026-10-24: in edit mode nothing may
// move). What a row does not show — a field that is empty, or never shown
// — is edited in a panel floating under the button that opened it, over
// the page rather than in it, so opening it pushes nothing. One at a time;
// Esc or a click outside closes it. `place(anchor)` puts it under another
// button — the same one, redrawn.
let openPanel = null;

/** Float `content` under `anchor`; returns `{el, place, close}`. */
export function openPopover(anchor, content, { onClose = () => {} } = {}) {
  closePopover();
  const pop = document.createElement('div');
  pop.className = 'edit-popover';
  pop.setAttribute('role', 'dialog');
  pop.append(content);
  document.body.appendChild(pop);
  let at = anchor;
  const place = (a = at) => {
    at = a;
    const r = a.getBoundingClientRect();
    pop.style.top = (r.bottom + window.scrollY + 4) + 'px';
    pop.style.left = Math.max(8, r.right + window.scrollX
                              - pop.offsetWidth) + 'px';
  };
  const outside = (ev) => {
    if (!pop.contains(ev.target) && !at.contains(ev.target)) closePopover();
  };
  const esc = (ev) => { if (ev.key === 'Escape') closePopover(); };
  document.addEventListener('pointerdown', outside, true);
  document.addEventListener('keydown', esc);
  place();
  openPanel = {
    el: pop, place,
    close: () => {
      document.removeEventListener('pointerdown', outside, true);
      document.removeEventListener('keydown', esc);
      pop.remove();
      onClose();
    },
  };
  return openPanel;
}

/** Close the floating panel, if one is open. */
export function closePopover() {
  if (!openPanel) return;
  const p = openPanel;
  openPanel = null;
  p.close();
}

// A ROW'S FLOATING ✕ AND ⋯ (Death Plan's, lifted here on 2026-12-10 so
// every edited list wears the same: user, "SSOT with existing designs").
// Under ✏ Edit a row stays the row it reads as; these two float at its
// top-right (docs.css `.li-controls`), taking no room. ✕ asks in their
// place (`confirmInline`); ⋯, when the row has more to edit than it
// shows, opens `more()` in the floating panel, one at a time.
// After a redraw, `replaceRowPanel()` puts an open panel back under its
// row's new ⋯ (closing it if the row is gone) and, for a row made with
// `refresh`, rebuilds its content from what was saved.
// The float is docs.css's `.row-float` (the Death Plan's own rule
// until 2026-12-19, so Sourcing's took a column and pushed its row).
// `yes` names what ✕ does where that is not deleting (the PC Guide's
// "Take off": a step off one system, 2026-12-22).
// Callers: Death Plan's lists, Procurement's Sourcing, the PC Guide.
let rowPanelFor = null;

const rowMoreButton = (id) => [...document.querySelectorAll('.row-more')]
  .find((b) => b.dataset.panelFor === id);

/** A row's ✕ (and ⋯ when `more` builds a panel), as one `.li-controls`.
 *  `remove: false` for a row that is edited but not deleted here. */
export function rowControls(id, {
  more = null, question = 'Delete this?', onDelete = () => {},
  onKeep = () => {}, refresh = false, moreTitle = 'More fields',
  yes = 'Delete', remove = true,
} = {}) {
  const ctrl = document.createElement('span');
  ctrl.className = 'li-controls row-controls row-float';
  const btn = (glyph, title, act) => {
    const b = document.createElement('button');
    b.className = 'li-btn';
    b.type = 'button';
    b.textContent = glyph;
    b.title = title;
    b.setAttribute('aria-label', title);
    b.addEventListener('click', (ev) => {
      ev.preventDefault();          // the button's click, nothing else's
      ev.stopPropagation();
      act(b);
    });
    return b;
  };
  if (more) {
    const m = btn('⋯', moreTitle, (b) => toggleRowPanel(id, b, more));
    m.classList.add('row-more');
    m.dataset.panelFor = id;
    m.rowPanel = { build: more, refresh };
    ctrl.appendChild(m);
  }
  if (!remove) return ctrl;
  const del = btn('✕', yes, () => confirmInline(ctrl, question,
    { yes, onYes: onDelete, onNo: onKeep }));
  del.classList.add('del');
  ctrl.appendChild(del);
  return ctrl;
}

function toggleRowPanel(id, anchor, build) {
  if (rowPanelFor === id) {
    closePopover();
    return;
  }
  rowPanelFor = id;
  openPopover(anchor, build(), {
    onClose: () => { if (rowPanelFor === id) rowPanelFor = null; },
  });
}

/** Open row `id`'s ⋯ panel, if it has one (a new entry's fields). */
export function openRowPanel(id) {
  const b = rowMoreButton(id);
  if (b) b.click();
}

/** After a redraw: the open row panel back under its row's new ⋯. */
export function replaceRowPanel() {
  if (!rowPanelFor || !openPanel) return;   // another panel's, or none
  const b = rowMoreButton(rowPanelFor);
  if (!b) {
    closePopover();
    return;
  }
  if (b.rowPanel.refresh) openPanel.el.replaceChildren(b.rowPanel.build());
  openPanel.place(b);
}

/** A panel's body: one labelled control per `[label, control]`. */
export function popFields(rows) {
  const box = document.createElement('div');
  box.className = 'pop-fields';
  for (const [text, control] of rows) {
    const r = document.createElement('div');
    r.className = 'pop-field';
    const l = document.createElement('span');
    l.className = 'pop-label';
    l.textContent = text;
    r.append(l, control);
    box.appendChild(r);
  }
  return box;
}

// ＋ AN ADD ROW (user decision 2026-12-19: "is there SSOT?" — Sourcing,
// the Friend Book and Styling each drew their own, three widths and
// three gaps): ＋, the page's fields, then one button, as a form, so
// Enter in any field adds. The fields stretch and the button keeps one
// width on every row, so two add rows one under the other line up
// (docs.css `.add-form`). A pair of names is ONE field here: pass the
// `editablePair` box. The page owns what Add writes (`onAdd`).
// Callers: Procurement's Sourcing, the Friend Book, Styling.

/** An add row: ＋, `fields`, then a `label` button; `onAdd()` on submit. */
export function addRow(fields, onAdd, { label = 'Add', title = '' } = {}) {
  const row = document.createElement('form');
  row.className = 'add-item-row add-form';
  const plus = document.createElement('span');
  plus.className = 'add-plus';
  plus.textContent = '＋';
  const add = document.createElement('button');
  add.type = 'submit';
  add.className = 'button small';
  add.textContent = label;
  if (title) add.title = title;
  row.append(plus, ...fields, add);
  row.addEventListener('submit', (ev) => {
    ev.preventDefault();
    onAdd();
  });
  return row;
}

/** Ask `question` in place of `host`'s contents: "question Delete · Keep".
 *  Restores nothing itself — `onNo` usually redraws. */
export function confirmInline(host, question, {
  yes = 'Delete', no = 'Keep', onYes = () => {}, onNo = () => {},
} = {}) {
  const button = (text, cls, act) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = cls;
    b.textContent = text;
    b.addEventListener('click', act);
    return b;
  };
  host.replaceChildren(question + ' ',
    button(yes, 'linkish danger', onYes), ' · ',
    button(no, 'linkish', onNo));
  host.querySelector('button').focus();
}

/** Run `redraw()` without losing the field being typed in under `root`:
 *  it is found again by its row's `data-id` and its `data-field`, gets the
 *  unsaved text back, and keeps the caret at its end. */
export function keepEditFocus(root, redraw) {
  const a = document.activeElement;
  const row = a && a.dataset && a.dataset.field && root.contains(a)
    && a.closest('[data-id]');
  const was = row ? { id: row.dataset.id, field: a.dataset.field,
                      text: a.textContent, saved: a.dataset.saved } : null;
  redraw();
  if (!was) return;
  const item = [...root.querySelectorAll('[data-id]')]
    .find((n) => n.dataset.id === was.id);
  const f = item && [...item.querySelectorAll('[data-field]')]
    .find((n) => n.dataset.field === was.field);
  if (!f) return;
  if (f.isContentEditable && f.textContent !== was.text) {
    // Unsaved typing comes back; what counts as saved is the new draw's.
    if (f.dataset.saved === was.saved) f.textContent = was.text;
  }
  f.focus();
  if (f.isContentEditable) {
    const range = document.createRange();
    range.selectNodeContents(f);
    range.collapse(false);
    const sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(range);
  }
}
