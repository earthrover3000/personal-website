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
// fields, a bracket each, and A LINE EACH under the name, "Mirrors" and
// "Site" in grey before them, outside the bracket (user decision
// 2026-12-31): the place and the word tell them apart, never a colour.
// A link with a URL alone stays on one line, unlabelled.
//
// A WIKIPEDIA PAGE (user decision 2026-12-31) is a third, `wikipedia`, on
// a line of its own above those two: the article's title, read off its
// address, as every one of them is on the same site. The name opens it
// only when the link has no mirror list or URL. Only a Wikipedia address
// is taken, here and by the server's check.
//
// A GROUP CHAT AND A SOCIAL MEDIA PAGE (user ask, same day), `group_chat`
// and `social_media`, a line each under the site: shown with their path,
// as the site alone names the app and not the group. Any one address of
// the five is enough.
//
// `mirrors: true` offers all these fields on an edited list; a link that already has one keeps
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

/** `text` as a Wikipedia address, or '' when it is not one. */
export function wikiUrl(text) {
  const url = webUrl(text);
  return url && /(^|\.)wikipedia\.org$/.test(new URL(url).hostname)
    ? url : '';
}

/** The article a Wikipedia address names: `/wiki/Title`, a Chinese
 *  variant's `/zh-cn/Title`, or `?title=`; else its site. */
export function wikiTitle(url) {
  try {
    const u = new URL(url);
    const t = u.searchParams.get('title')
      || decodeURIComponent(u.pathname.replace(/^\/[^/]+\//, ''));
    return t.replace(/_/g, ' ').replace(/^\/+/, '').trim() || siteOf(url);
  } catch (e) { return siteOf(url); }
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

/** An address without its scheme: a page on a site many share. */
function pageOf(url) {
  try {
    const u = new URL(url);
    let path = u.pathname.replace(/\/$/, '');
    try { path = decodeURIComponent(path); } catch (e) { /* as it is */ }
    return siteOf(url) + path;
  } catch (e) { return url; }
}

// A LINK'S ADDRESSES beside or in place of one another, in the order
// their lines stand: [key, label, what reads one typed, its words].
const ADDRESSES = [
  ['wikipedia', 'Wikipedia', wikiUrl, wikiTitle],
  ['mirror_list', 'Mirrors', webUrl, siteOf],
  ['url', 'Site', webUrl, siteOf],
  ['group_chat', 'Group chat', webUrl, pageOf],
  ['social_media', 'Social media', webUrl, pageOf],
];
// More than a URL alone; and which address the name opens, the first held.
const EXTRA = ADDRESSES.map(([key]) => key).filter((key) => key !== 'url');
const OPENS = ['mirror_list', 'url', 'wikipedia', 'group_chat',
  'social_media'];

// The labelled lines of a link that has, or may have, one of EXTRA:
// [label, node] each, the labels in one column (docs.css `.addresses`).
const addressLines = (lines) => {
  const box = el('span', 'addresses');
  for (const [label, node] of lines) {
    box.append(el('span', 'host', label), node);
  }
  return box;
};

/** One link to read, numbered `number`. */
export function linkCard(row, number, { sealed = false } = {}) {
  const { li, text, title } = card(row, number);
  const lines = EXTRA.some((k) => row[k]);
  const site = row.url ? row.host || siteOf(row.url) : '';
  // One address as its line words it.
  const shown = (key) => (key === 'url' ? site
    : ADDRESSES.find(([k]) => k === key)[3](row[key]));
  const opens = OPENS.find((k) => row[k]) || 'url';
  const name = row.label || shown(opens);
  // NAME AND SITE ARE TWO FIELDS, so two brackets (user decision
  // 2026-12-28): each is its own sealed value, though both are in the one
  // token on disk. A site left outside the brackets read as in the clear.
  title.append(sealedAnchor(row[opens], name, sealed));
  // The site after a name the user typed, even one that spells the site
  // ("Venice.ai"); a link with no name is called by its site already
  // (user decision 2026-12-31).
  if (!lines && row.label) {
    title.append(' ', worn(el('span', 'host', site), sealed));
  }
  // Sister sites on the title line, after the name they belong to: their
  // names are fields of their own, so their own brackets too.
  if (row.also && row.also.length) {
    const also = el('span', 'also', '+ ');
    row.also.forEach((s, i) => also.append(i ? ' · ' : '',
      sealedAnchor(s.url, s.label || siteOf(s.url), sealed)));
    title.append(' ', also);
  }
  // The name opens one of them, so each address is a link of its own.
  if (lines) {
    text.append(addressLines(ADDRESSES.filter(([key]) => row[key])
      .map(([key, label]) => [label,
        sealedAnchor(row[key], shown(key), sealed)])));
  }
  if (row.note) text.append(worn(el('span', '', row.note), sealed));
  if (row.note_zh) text.append(el('span', 'zh', row.note_zh));
  if (row.random) li.dataset.random = row.random;
  return li;
}

const notOne = (label, text) => (label === 'Wikipedia'
  ? 'Not a Wikipedia address: ' : 'Not a web address: ') + text;

function editCard(rows, row, number, { onChange, say, mirrors }) {
  const { li, text, title } = card(row, number);
  li.dataset.id = idOf(row);
  const full = mirrors || EXTRA.some((k) => row[k]);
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
  const address = ([key, label, read]) => {
    const node = field(key, 'host', 'URL', (f, v) => {
      const url = read(v);
      if (!v && ADDRESSES.some(([k]) => k !== key && row[k])) {
        // another address still stands
        delete row[key];
        return true;
      }
      if (!url) {                      // not one: the old address back
        f.textContent = f.dataset.saved = row[key] || '';
        say(v ? notOne(label, v) : full
          ? 'Fill in another address first, then clear this one.'
          : 'A link needs an address.', true);
        return false;
      }
      row[key] = f.textContent = f.dataset.saved = url;
      return true;
    });
    if (full) node.setAttribute('aria-label', label);
    return node;
  };
  title.append(field('label', '', 'Name'));
  if (full) {
    text.append(addressLines(ADDRESSES.map((a) => [a[1], address(a)])));
  } else {
    title.append(' ', address(ADDRESSES.find(([key]) => key === 'url')));
  }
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
  const [name, note] = ['Name', 'Note'].map(box);
  const addresses = ADDRESSES.filter(([key]) => mirrors || key === 'url')
    .map(([key, label, read]) => ({ key, label, read,
      f: box(mirrors ? label : 'URL') }));
  for (const { f } of addresses) f.inputMode = 'url';
  return addRow([name, ...addresses.map(({ f }) => f), note], () => {
    const typed = addresses.filter(({ f }) => f.value.trim());
    const wrong = typed.find(({ f, read }) => !read(f.value));
    if (wrong || !typed.length) {
      say(wrong ? notOne(wrong.label, wrong.f.value)
        : mirrors ? 'A link needs at least one address.'
          : 'A link needs its URL.', true);
      (wrong || addresses.find(({ key }) => key === 'url')).f.focus();
      return;
    }
    const row = {};
    for (const { key, f, read } of typed) row[key] = read(f.value);
    if (name.value.trim()) row.label = name.value.trim();
    if (note.value.trim()) row.note = note.value.trim();
    rows.push(row);
    noteChange();
    onChange(true);
  }, { title: 'Add this link' });
}

/** The list `rows` as nodes: its cards, and under ✏️ Edit its ＋ row.
 *  `section` starts each number ("2." makes 2.1.); `sealed` when the
 *  words came out of a token; `mirrors` offers the fields for
 *  its other addresses (ADDRESSES).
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
