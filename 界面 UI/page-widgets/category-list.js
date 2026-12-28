// category-list — A LIST FOLDED BY CATEGORY, as Intentions' Someday tab
// draws it: a small muted heading per category, `▸ 财务 Finance (4)`, that
// names its top entries while shut, and under it rows whose titles are the
// only prominent thing. Lifted from Intentions on 2026-12-27 for its second
// user, Master Plan ▸ Goals, Milestones then (user decision: "I mean this format, ssot
// use this page type in milestones").
//
// The look is styles/category-list.css; the chevron and its box are
// controls.js's. What a row says, which entries are picks and how folds
// are remembered are each page's own.
//
// THE PICKS SHOW only under `body.show-picks`, and only while their
// category is shut: a page that always shows them wears the class, one
// with a switch (Intentions' Show picks) turns it.

import { chevron, foldBox } from './controls.js';

const el = (tag, cls, text) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = text;
  return n;
};

/** The grey " (n)" after a heading or a name. */
export const countSpan = (n) => el('span', 'count', ' (' + n + ')');

/** One category: {section, fold} — the heading and the box that holds its
 *  rows (`fold`, a <details>, filled by the caller). `fold`, a fold made
 *  by the page's own memory: given the heading, returns the box; without
 *  one the category starts shut. `picks`: [{name, count?, row}] — `name`
 *  the pick's link as an <a class="pick"> or its text, `count` the picks
 *  under it, `row()` the row a click brings into view. */
export function categorySection(title, count, { fold = null,
                                                picks = [] } = {}) {
  const h2 = el('h2', 'section-title', title);
  h2.appendChild(countSpan(count));
  let box;
  if (fold) box = fold(h2);
  else { box = foldBox(false); h2.prepend(chevron()); }
  if (picks.length) h2.appendChild(pickList(box, picks));
  const section = el('section', 'category');
  section.append(h2, box);
  return { section, fold: box };
}

function pickList(fold, picks) {
  const list = el('span', 'picks');
  picks.forEach(({ name, count = 0, row }) => {
    const a = name instanceof Node ? name : el('a', 'pick', name);
    if (count) a.append(countSpan(count));
    a.href = '#';
    a.addEventListener('click', (ev) => {
      ev.preventDefault();
      fold.open = true;
      const box = row();
      if (box) box.scrollIntoView({ block: 'center' });
    });
    list.appendChild(a);
  });
  return list;
}

/** The muted line under a row's title: text and nodes, joined by " · ".
 *  Only the title folds (user decision 2026-10-13), so a click here never
 *  opens or shuts the row; a link in it still opens. */
export function whereLine(bits) {
  const where = el('p', 'where');
  bits.forEach((b, i) => { if (i) where.append(' · '); where.append(b); });
  where.addEventListener('click', (ev) => {
    if (!ev.target.closest('a')) ev.preventDefault();
  });
  return where;
}

/** One row: `head` (its title first, then its lines) over `body`, what the
 *  title folds. With nothing beneath there is nothing to fold: a plain
 *  block, so the row offers no arrow that would open onto nothing. `box`
 *  makes the row's <details> where the page remembers its folds. */
export function rowBox(head, body, box = () => el('details', 'project')) {
  if (!body.length) {
    const plain = el('div', 'project bare');
    plain.append(...head);
    return plain;
  }
  const d = box();
  const summary = el('summary');
  head[0].prepend(el('span', 'fold-arrow'));
  summary.append(...head);
  d.append(summary, ...body);
  return d;
}
