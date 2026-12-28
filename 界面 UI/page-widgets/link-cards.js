// link-cards.js — A LINK AS A CARD, and a list of them (user decision
// 2026-12-28: "yes, if you SSOT the elements"). The one drawing of a link
// a page keeps for the user: its name, its site in grey, a note. Reference
// Sites and Website Inspiration drew it in Python (link_list_page) until
// that day; Sourcing Methodology's links are read live and may be sealed,
// so only the browser can draw them, and one drawing serves all three.
//
// THE CARD is the standard entry card (docs.css `li.entry-grid.plan-mini`
// with its `.entry-num` and `.li-text`), so a link here and an entry on a
// plan are one design. THE LOOK is docs.css's `.link-cards`, never here.
//
// A LINK is {url, label?, note?} as the links files hold it, and, on a
// hand-kept list, {note_zh, also: [{url, label}], random, host}. No label:
// it is called by its site. `host` is the site as Python spells it (an
// `xn--` name decoded); without it, read from the address.
//
// A MIRROR LIST (user decision 2026-12-28) is a second address,
// `mirror_list`: the page that lists a site's mirrors. It "shares the same
// position" as the URL, "mirror list first, and then the url", and either
// may stand alone. The name opens the first of the two. They are two
// fields, a bracket each; the grey words "mirror list" before the one,
// outside its bracket, tell them apart, never a colour. `mirrors: true`
// offers its field on an edited list; a link that already has one keeps
// the field on any list, so dragging it elsewhere loses nothing.
//
// TO SHOW A LIST built in Python: <ul class="link-cards" data-section="2"
// data-links='[…]'></ul>, then `drawLinkCards(root)`.
//
// TO EDIT ONE, on edit-mode.js's draft:
//
//     box.append(...linkList(rows, { section: 2, editing: isEditing(),
//                                    group: 'my-tab', say,
//                                    onChange: (redraw) => { … } }));
//
// `rows` is the page's draft and is changed in place. `onChange(true)`
// asks for a redraw (a link added, deleted or dragged); a field typed in
// place needs none. Every part is edit-mode.js's or drag-order.js's: the
// fields, ✕, the ＋ row, the grip. Lists of one `group` trade links.

import { addRow, editable, noteChange, rowControls } from './edit-mode.js';
import { dragHandle, dragOrder, focusGrip } from './drag-order.js';

const el = (tag, cls, text) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = text;
  return n;
};

/** `text` as a web address, or '' when it is not one. http and https
 *  only, so a stored link can never run script on a click; one typed
 *  without its scheme gets https. */
export function webUrl(text) {
  const t = String(text || '').trim();
  if (!t || /\s/.test(t)) return '';
  const full = /^[a-z][a-z0-9+.-]*:/i.test(t) && !/^[^/:]+:\d/.test(t)
    ? t : 'https://' + t;
  try {
    const u = new URL(full);
    return /^https?:$/.test(u.protocol)
      && (u.hostname.includes('.') || u.hostname === 'localhost')
      ? full : '';
  } catch (e) { return ''; }
}

/** The site an address is on: its host, without `www.`. */
export function siteOf(url) {
  try { return new URL(url).host.replace(/^www\./, ''); }
  catch (e) { return url; }
}

function anchor(url, text) {
  const a = el('a', '', text);
  const href = webUrl(url);
  if (href) a.href = href;
  a.target = '_blank';
  a.rel = 'noopener';
  return a;
}

// A draft row's name while the page is open: what drag-order.js and
// keepEditFocus find it by. Never stored.
const ids = new WeakMap();
let made = 0;
const idOf = (row) => {
  if (!ids.has(row)) ids.set(row, `link-${made += 1}`);
  return ids.get(row);
};

function card(row, number) {
  const li = el('li', 'entry-grid plan-mini');
  const text = el('span', 'li-text');
  const title = el('span', 'li-title');
  li.append(el('span', 'entry-num', number), text);
  text.append(title);
  return { li, text, title };
}

// `sealed`: opened words go in the blue key's 「」, as everywhere.
const worn = (node, sealed) => {
  if (sealed) node.classList.add('sealed-value');
  return node;
};

// A sealed link's name is its own bracket around its own anchor — the
// card's one place an address is worn (see `linkCard`).
const sealedAnchor = (url, text, sealed) => {
  const w = worn(el('span'), sealed);
  w.append(anchor(url, text));
  return w;
};

/** One link to read, numbered `number`. */
export function linkCard(row, number, { sealed = false } = {}) {
  const { li, text, title } = card(row, number);
  const mirrors = row.mirror_list;
  const site = row.url ? row.host || siteOf(row.url) : '';
  const name = row.label || (mirrors ? siteOf(mirrors) : site);
  const same = (s) => name.toLowerCase() === s.toLowerCase();
  // NAME AND SITE ARE TWO FIELDS, so two brackets (user decision
  // 2026-12-28): each is its own sealed value, though both are in the one
  // token on disk. A site left outside the brackets read as in the clear.
  title.append(sealedAnchor(mirrors || row.url, name, sealed));
  // The site after the name, unless the name says it already.
  if (!mirrors && !same(site)) {
    title.append(' ', worn(el('span', 'host', site), sealed));
  }
  // With a mirror list the name opens that, so each site is a link too.
  if (mirrors) {
    const host = el('span', 'host', 'mirror list');
    const at = siteOf(mirrors);
    if (!same(at)) host.append(' ', sealedAnchor(mirrors, at, sealed));
    if (site) host.append(' · ', sealedAnchor(row.url, site, sealed));
    title.append(' ', host);
  }
  // Sister sites on the title line, after the name they belong to: their
  // names are fields of their own, so their own brackets too.
  if (row.also && row.also.length) {
    const also = el('span', 'also', '+ ');
    row.also.forEach((s, i) => also.append(i ? ' · ' : '',
      sealedAnchor(s.url, s.label || siteOf(s.url), sealed)));
    title.append(' ', also);
  }
  if (row.note) text.append(worn(el('span', '', row.note), sealed));
  if (row.note_zh) text.append(el('span', 'zh', row.note_zh));
  if (row.random) li.dataset.random = row.random;
  return li;
}

function editCard(rows, row, number, { onChange, say, mirrors }) {
  const { li, text, title } = card(row, number);
  li.dataset.id = idOf(row);
  const field = (key, cls, placeholder, commit) => {
    const f = el('span', cls);
    f.dataset.field = key;
    return editable(f, { value: row[key] || '', placeholder,
      onCommit: (v) => {
        if (commit && !commit(f, v)) return;
        if (!commit) {
          if (v) row[key] = v; else delete row[key];
        }
        noteChange();
        onChange(false);
      } });
  };
  const address = (key, other, placeholder) =>
    field(key, 'host', placeholder, (f, v) => {
      const url = webUrl(v);
      if (!v && row[other]) {          // the other address still stands
        delete row[key];
        return true;
      }
      if (!url) {                      // not one: the old address back
        f.textContent = f.dataset.saved = row[key] || '';
        say(v ? 'Not a web address: ' + v : 'A link needs an address.',
          true);
        return false;
      }
      row[key] = f.textContent = f.dataset.saved = url;
      return true;
    });
  title.append(field('label', '', 'Name'), ' ');
  if (mirrors || row.mirror_list) {
    const f = address('mirror_list', 'url', 'URL');
    f.setAttribute('aria-label', 'Mirror list');
    title.append(el('span', 'host', 'mirror list'), ' ', f, ' ');
  }
  title.append(address('url', 'mirror_list', 'URL'));
  text.append(field('note', '', 'Note'));
  li.append(dragHandle(), rowControls(li.dataset.id, {
    question: 'Delete this link?',
    onDelete: () => {
      rows.splice(rows.indexOf(row), 1);
      noteChange();
      onChange(true);
    },
    onKeep: () => onChange(true) }));
  return li;
}

function addLine(rows, { onChange, say, mirrors }) {
  const box = (placeholder) => {
    const f = el('input', 'field');
    f.type = 'text';
    f.placeholder = placeholder;
    f.setAttribute('aria-label', placeholder);
    return f;
  };
  const [name, url, note] = ['Name', 'URL', 'Note'].map(box);
  const list = mirrors ? box('Mirror list') : null;
  const addresses = list ? [list, url] : [url];
  for (const f of addresses) f.inputMode = 'url';
  return addRow([name, ...addresses, note], () => {
    const wrong = addresses.find((f) => f.value.trim() && !webUrl(f.value));
    if (wrong || !addresses.some((f) => f.value.trim())) {
      say(wrong ? 'Not a web address: ' + wrong.value
        : list ? 'A link needs its URL or its mirror list.'
          : 'A link needs its URL.', true);
      (wrong || url).focus();
      return;
    }
    const row = {};
    if (list && list.value.trim()) row.mirror_list = webUrl(list.value);
    if (url.value.trim()) row.url = webUrl(url.value);
    if (name.value.trim()) row.label = name.value.trim();
    if (note.value.trim()) row.note = note.value.trim();
    rows.push(row);
    noteChange();
    onChange(true);
  }, { title: 'Add this link' });
}

/** The list `rows` as nodes: its cards, and under ✏️ Edit its ＋ row.
 *  `section` starts each number ("2." makes 2.1.); `sealed` when the
 *  words came out of a token; `mirrors` offers the mirror list's field.
 *  See the header. */
export function linkList(rows, { section, editing = false, sealed = false,
                                 mirrors = false, group = null,
                                 onChange = () => {},
                                 say = () => {} } = {}) {
  const ul = el('ul', 'link-cards');
  const num = (i) => `${section}.${i + 1}.`;
  if (!editing) {
    ul.append(...rows.map((r, i) => linkCard(r, num(i), { sealed })));
    return [ul];
  }
  const opts = { onChange, say, mirrors };
  ul.append(...rows.map((r, i) => editCard(rows, r, num(i), opts)));
  ul.linkRows = rows;
  dragOrder(ul, { group, onDrop: (order, { moved, from, to, keyboard }) => {
    const src = from.linkRows;
    const [row] = src.splice(src.findIndex((r) => idOf(r) === moved), 1);
    to.linkRows.push(row);
    to.linkRows.sort((a, b) => order.indexOf(idOf(a))
      - order.indexOf(idOf(b)));
    noteChange();
    onChange(true);
    if (keyboard) focusGrip(document, moved);
  } });
  return [ul, addLine(rows, opts)];
}

/** Fill every list under `root` written by Python (see the header). */
export function drawLinkCards(root = document) {
  for (const ul of root.querySelectorAll('ul.link-cards[data-links]')) {
    ul.append(...JSON.parse(ul.dataset.links).map((row, i) =>
      linkCard(row, `${ul.dataset.section}.${i + 1}.`)));
    ul.removeAttribute('data-links');
  }
}
