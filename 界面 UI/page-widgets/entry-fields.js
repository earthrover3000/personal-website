// entry-fields.js — EVERY FIELD OF AN ENTRY EDITABLE, on any Card list
// (user decision 2026-12-27: "make all fields editable? This should SSOT
// into page style"). It stands on edit-mode.js: the page's one ✏️ Edit,
// its draft and its 💾 Save. Under Edit,
//
//   - a field the card shows is typed over where it stands: the page
//     draws its value in an element with `data-field="<key>"`;
//   - the ⋯ at the row's right opens every field the entry can have,
//     shown on the card or not, empty ones too.
//
//     import { entryFields, NOT_SURE } from '…/entry-fields.js';
//     const F = entryFields({ onChange: (d) => redrawRow(d) });
//     // for each row drawn, `li.dataset.id` its entry's uuid:
//     F.arm(li, d, FIELDS);
//     // in the draft:  save → PUT { fields: F.changes() }, then F.clear()
//
// FIELDS is the page's: [{ key, label, list?, options?, required?,
// unsure? }], in the order the file writes them. `list`, several values,
// typed with commas between; `options`, a choice of these, each a
// value or [value, its label], '' for none; `required`,
// never empty; `unsure`, the field has a "?" box, kept in the entry's
// own list NOT_SURE. `d` is changed as it is edited, so a redraw shows
// it; `changes()` is {uuid: {key: value, or null when it was emptied}}.
// Callers: 数字登记册 Digital Register.

import { editable, isEditing, noteChange, popFields, rowControls }
  from './edit-mode.js';

export const NOT_SURE = 'unsure';

const asText = (v) => (v == null ? '' : [].concat(v).join(', '));

export function entryFields({ onChange = () => {} } = {}) {
  let changed = {};

  function set(d, key, value) {
    if (value == null) delete d[key];
    else d[key] = value;
    (changed[d.uuid] = changed[d.uuid] || {})[key] = value;
    noteChange();
    onChange(d, key);
  }
  function type(d, f, text) {
    const v = f.list ? text.split(/[,，]/).map((t) => t.trim())
      .filter(Boolean) : text.trim();
    set(d, f.key, v.length ? v : null);
  }
  function doubt(d, f, on) {
    const rest = (d[NOT_SURE] || []).filter((k) => k !== f.key);
    if (on) rest.push(f.key);
    set(d, NOT_SURE, rest.length ? rest : null);
  }

  // The ⋯ panel's control for one field.
  function control(d, f) {
    const row = document.createElement('span');
    row.className = 'entry-field';
    const box = document.createElement(f.options ? 'select' : 'input');
    if (f.options) {
      box.append(...f.options.map((o) => (Array.isArray(o)
        ? new Option(o[1], o[0]) : new Option(o, o))));
    } else {
      box.type = 'text';
      box.autocomplete = 'off';
      if (f.list) box.placeholder = 'commas between them';
    }
    box.value = asText(d[f.key]);
    box.setAttribute('aria-label', f.label);
    box.addEventListener('change', () => {
      if (f.required && !box.value.trim()) box.value = asText(d[f.key]);
      else if (box.value.trim() !== asText(d[f.key])) type(d, f, box.value);
    });
    row.append(box);
    if (f.unsure) {
      const l = document.createElement('label');
      const tick = document.createElement('input');
      tick.type = 'checkbox';
      tick.checked = (d[NOT_SURE] || []).includes(f.key);
      tick.addEventListener('change', () => doubt(d, f, tick.checked));
      l.title = 'Not sure';
      l.append(tick, '?');
      row.append(l);
    }
    return row;
  }

  /** Arm row `li` of entry `d`, while the page is in edit mode. Only its
   *  own fields: an entry inside it is a row of its own. */
  function arm(li, d, fields) {
    if (!isEditing()) return;
    const own = (n) => n.closest('li.entry-grid') === li;
    for (const n of li.querySelectorAll('[data-field]')) {
      const f = own(n) && fields.find((x) => x.key === n.dataset.field);
      if (!f || f.options) continue;
      editable(n, { value: asText(d[f.key]), placeholder: f.label,
        onCommit: (text) => {
          if (f.required && !text) {
            n.textContent = n.dataset.saved = asText(d[f.key]);
          } else type(d, f, text);
        } });
    }
    li.append(rowControls(d.uuid, { remove: false, moreTitle: 'All fields',
      more: () => popFields(fields.map((f) => [f.label, control(d, f)])) }));
  }

  return { arm, changes: () => changed, clear: () => { changed = {}; } };
}
