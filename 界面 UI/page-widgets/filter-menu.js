// filter-menu.js — A FILTER AS A DROPDOWN, several options at once (user
// decision 2026-12-30: "as a dropdown list? multi-select? with an all
// option", "filters should get URLs, and can we make this code SSOT").
// THE one drawing of it, and the one reading and writing of its address;
// a page brings its options and does its own filtering. First caller:
// 数字图书馆 Digital Library's Collection, by category.
//
// WHAT THE USER SEES. A button in the page's controls line, "Category: All
// ▾", then the one name ticked, or "2 chosen". It opens a list of ticks
// (edit-mode.js's floating panel: Esc or a click outside closes it): All,
// then each option with its count. Ticks combine as ANY of them. All
// clears them, and is what no tick, or every tick, means.
//
// THE ADDRESS is `?<name>=<slug>,<slug>`, so a filtered page is a link and
// survives a reload; All leaves it bare. The page's other parameters and
// its `#` (tab-address.js) are left as they are. Replaced, never pushed,
// so Back leaves the page. A slug that names no option is ignored.
//
//     import { filterMenu } from '…/界面 UI/page-widgets/filter-menu.js';
//
//     const filter = filterMenu({
//       name: 'category', label: 'Category',
//       options: () => [{ value: 'Politics', count: 3 }, …],
//       onChange: () => draw(),
//     });
//     row.append(filter.button);
//     // in draw():
//     filter.refresh();                       // options or counts changed
//     items.filter((it) => filter.passes(it.topics));
//
// An option is {value, label?, count?, slug?}: `label` where the words
// differ from the value, `slug` where its address does. `active()`: is
// anything ticked. `chosen()`: the values ticked. `add(value)` ticks one
// more while filtering, for a link to something the filter hides.

import '../../引擎 Engines/slug/slug.js';
import { closePopover, openPopover } from './edit-mode.js';

// The one slug rule (引擎 Engines/slug); a name with no English in it is
// its own address, since no slug can be made of it.
const slugOf = (o) => o.slug || globalThis.Slug.address(o.value)
  || String(o.value).replace(/,/g, ' ');
const wordsOf = (o) => o.label || String(o.value);

/** The filter: {button, refresh, active, chosen, passes, add}. */
export function filterMenu({ name, label, options, onChange = () => {} }) {
  // By slug, so an address is kept until its options have been read.
  let ticked = new Set((new URLSearchParams(location.search).get(name) || '')
    .split(',').filter(Boolean));
  let panel = null;

  const known = () => options().filter((o) => ticked.has(slugOf(o)));
  const active = () => {
    const n = known().length;
    return n > 0 && n < options().length;
  };
  const chosen = () => (active() ? known().map((o) => o.value) : []);

  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'button';
  button.setAttribute('aria-haspopup', 'dialog');
  button.setAttribute('aria-expanded', 'false');

  function paint() {
    const on = active() ? known() : [];
    button.textContent = `${label}: ` + (!on.length ? 'All'
      : on.length === 1 ? wordsOf(on[0]) : `${on.length} chosen`) + ' ▾';
    button.classList.toggle('active', on.length > 0);
  }

  function address() {
    const q = new URLSearchParams(location.search);
    q.delete(name);
    const rest = q.toString();
    const own = active() ? `${encodeURIComponent(name)}=`
      + known().map((o) => encodeURIComponent(slugOf(o))).join(',') : '';
    const search = [rest, own].filter(Boolean).join('&');
    history.replaceState(history.state, '',
      location.pathname + (search ? '?' + search : '') + location.hash);
  }

  function changed() {
    ticked = new Set(active() ? known().map(slugOf) : []);
    address();
    refresh();
    onChange();
  }

  function row(words, on, pick, count) {
    const l = document.createElement('label');
    l.className = 'pick';
    const box = document.createElement('input');
    box.type = 'checkbox';
    box.checked = on;
    box.addEventListener('change', () => pick(box));
    l.append(box, ' ' + words + (count == null ? '' : ` (${count})`));
    return l;
  }

  function fill(list) {
    const at = [...list.querySelectorAll('input')]
      .indexOf(document.activeElement);
    const on = active();
    list.replaceChildren(
      row('All', !on, () => { ticked.clear(); changed(); }),
      ...options().map((o) => row(wordsOf(o), on && ticked.has(slugOf(o)),
        (box) => {
          if (box.checked) ticked.add(slugOf(o));
          else ticked.delete(slugOf(o));
          changed();
        }, o.count)));
    if (at >= 0) list.querySelectorAll('input')[at]?.focus();
  }

  /** Draw the button, and the list if it is open, from `options()` now. */
  function refresh() {
    paint();
    if (panel) fill(panel);
  }

  button.addEventListener('click', () => {
    if (panel) { closePopover(); return; }
    const list = document.createElement('div');
    list.setAttribute('role', 'group');
    list.setAttribute('aria-label', label);
    fill(list);
    openPopover(button, list, { onClose: () => {
      panel = null;
      button.setAttribute('aria-expanded', 'false');
    } });
    panel = list;
    button.setAttribute('aria-expanded', 'true');
    list.querySelector('input').focus();
  });

  paint();
  return { button, refresh, active, chosen,
    /** Whether something with these values shows under the filter. */
    passes: (values) => !active()
      || values.some((v) => chosen().includes(v)),
    add: (value) => {
      const o = options().find((x) => x.value === value);
      if (!o || !active() || ticked.has(slugOf(o))) return;
      ticked.add(slugOf(o));
      changed();
    } };
}
