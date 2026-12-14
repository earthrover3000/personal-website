// THE LINKS TAB of every plan page (user decision 2026-12-03: "every
// single planning page should come with two tabs, one plan tab and one
// links tab; links would include things like references").
//
// The plan's references live in `<id>-links.yaml`, beside the entries and
// dev halves in the plan store (plan_page OPTIONAL_KINDS):
//
//     <section id>:
//       - title: Ventoy
//         url: https://www.ventoy.net
//         note: the multi-ISO USB stick      # optional
//
// grouped by the SAME sections as the plan (the app's parts, then
// Uncategorised), so a link sits with the part it is about. Web addresses
// only (user, same day: no local files) — plan_write refuses anything
// but http(s), so a stored link can never run script on a click.
//
// It is edited with the plan, not apart from it: ✏ Edit opens both tabs
// for editing, and 💾 Save writes both in one save (plan-renderer.js
// asks `extract()` for this half). Discard draws it again from what was
// last saved. A missing file is no links yet: plan_write makes it on the
// first save.
//
// The tabs themselves are plan_page's PLAN_TABS: the shelf's view tabs
// (index_page tabs_bar / tabs_script), as on every page with views.

(function () {
  const panel = () => document.getElementById('links-panel');
  const planPanel = () => document.getElementById('plan-panel');
  const container = () => document.querySelector('.container');
  const isEditing = () => !!(container()
    && container().classList.contains('editing'));

  // edit-mode.js counts the draft's changes; loaded as plan-chrome does.
  const _here = document.currentScript ? document.currentScript.src
    : location.href;
  let EditMode = null;
  import(new URL('edit-mode.js', _here).href)
    .then((m) => { EditMode = m; })
    .catch((err) => console.error('plan-links.js: edit-mode.js', err));
  const changed = () => { if (EditMode) EditMode.noteChange(); };

  // THE PLAN'S OWN OUTLINE (user, 2026-12-03: "links should follow the
  // same sections structure as plan"): 🔧 App Development first, then the
  // structure's sections with their pages, each under the letter and
  // number the Plan tab gives it, and a Contents list over them. A link
  // is keyed by the section or page it sits on, as an entry is.
  let sections = [];     // [{id, title, letter, pages}] — the plan's
  let links = {};        // {section/page id: [{title, url, note}]} edited
  let saved = {};        // … as last saved, for Discard

  const copy = (o) => JSON.parse(JSON.stringify(o || {}));

  // ---- The tabs ----
  // The shelf's view tabs (index_page tabs_bar / tabs_script) switch the
  // two panels and remember the one on screen. One thing they cannot
  // know: an address naming a plan anchor (`#entry-U.2.1`, a section)
  // must land on the Plan tab even when Links was left open.
  function planForHash() {
    const id = decodeURIComponent(location.hash.slice(1));
    const target = id && document.getElementById(id);
    const plan = planPanel();
    if (target && plan && plan.contains(target) && plan.hidden) {
      const tab = document.querySelector('.tabs [data-view="plan-panel"]');
      if (tab) tab.click();
    }
  }

  // ---- Drawing ----
  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  }

  // Every id the outline has a place for (sections and pages).
  function outlineIds() {
    const ids = new Set();
    const walk = (pages) => (pages || []).forEach((pg) => {
      ids.add(pg.id);
      walk(pg.pages);
    });
    sections.forEach((s) => { ids.add(s.id); walk(s.pages); });
    return ids;
  }

  // The plan's sections, then any key the links file names that the plan
  // no longer has — drawn under its id, never dropped (a renamed part
  // leaves its links stranded; plan_data_check is where that is asked).
  function allSections() {
    const ids = outlineIds();
    return sections.concat(Object.keys(links)
      .filter((k) => !ids.has(k))
      .map((k) => ({ id: k, title: k + ' (not in this plan)', letter: '?',
                     pages: [] })));
  }

  // Anchors are the plan's ids under `links-`, so neither tab's
  // addresses collide with the other's.
  const anchor = (id) => 'links-' + id;
  const pageName = (pg) => (window.PlanOrder && PlanOrder.displayName
    ? PlanOrder.displayName(pg) : (pg.title || pg.id));

  // A link's number starts L. (plan-order TABS): L.U.1 beside the Plan
  // tab's entry P.U.1, so a row's number names one thing on the page.
  // Headings and the contents keep the plan's bare letters.
  const PO = () => window.PlanOrder;
  const tabHead = (letter) => (PO() && PO().tabNumber
    ? PO().tabNumber(PO().TABS.links, letter) : 'L.' + letter);

  // EXPAND ALL in the Contents' corner, as on the Plan tab: the page's
  // one button (controls.js, THE EXPAND ALL BUTTON; user decision
  // 2026-12-14), over this tab's folds (plan-chrome `wireTocFoldAll`).
  // One element, kept across redraws.
  let foldAll = null;
  function foldAllCorner() {
    if (!foldAll) {
      foldAll = el('button', 'button fold-all', 'Expand all');
      foldAll.type = 'button';
      foldAll.dataset.control = 'expandAll';
    }
    const ctl = el('div', 'toc-controls');
    ctl.appendChild(foldAll);
    return ctl;
  }

  // The Contents list, in the Plan tab's markup (nav.toc), numbered as it
  // numbers: A., A.1., A.1.1.
  function renderToc(parent, secs) {
    const nav = el('nav', 'toc');
    const head = el('div', 'toc-header');
    head.appendChild(el('h2', '', 'Contents'));
    head.appendChild(foldAllCorner());
    nav.appendChild(head);
    const ol = el('ol');
    const item = (id, label, pages, prefix) => {
      const li = el('li');
      const a = el('a', '', label);
      a.href = '#' + anchor(id);
      const sub = tocOl(pages, prefix);
      if (sub) {
        const d = el('details');
        const sm = el('summary');
        sm.appendChild(a);
        d.appendChild(sm);
        d.appendChild(sub);
        li.appendChild(d);
      } else li.appendChild(a);
      return li;
    };
    const tocOl = (pages, prefix) => {
      if (!pages || !pages.length) return null;
      const o = el('ol');
      pages.forEach((pg, i) => {
        const num = prefix + (i + 1);
        o.appendChild(item(pg.id, num + '. ' + pageName(pg), pg.pages,
                           num + '.'));
      });
      return o;
    };
    secs.forEach((s) => ol.appendChild(
      item(s.id, s.letter + '. ' + s.title, s.pages, s.letter + '.')));
    nav.appendChild(ol);
    parent.appendChild(nav);
  }

  // One place's links: its list, and in edit mode its ➕ Add link. `ctx`
  // carries the section's counters, so a row is numbered as an entry in
  // the same place is (PlanOrder.itemNumber): L.U.1., L.U.2.1.
  function renderList(parent, key, editing, ctx) {
    const rows = links[key] || [];
    const ul = el('ul', 'link-list');
    rows.forEach((row, i) => {
      const li = editing ? editRow(key, row, i, rows.length) : viewRow(row);
      const num = PO() ? tabHead(PO().itemNumber(ctx.counters,
                                                 ctx.activeDepth, i + 1))
        : '';
      const span = el('span', 'num', num);
      li.insertBefore(span, li.firstChild);
      ul.appendChild(li);
    });
    parent.appendChild(ul);
    if (editing) parent.appendChild(addButton(key, ul));
  }

  function renderPage(parent, pg, level, editing, ctx) {
    const lvl = Math.max(3, Math.min(level, 6));
    const h = el('h' + lvl, 'page-h' + lvl, pageName(pg));
    h.id = anchor(pg.id);
    parent.appendChild(h);
    if (PO()) ctx.activeDepth = PO().headingNumber(ctx.counters, lvl)
      .activeDepth;
    renderList(parent, pg.id, editing, ctx);
    (pg.pages || []).forEach((c) =>
      renderPage(parent, c, lvl + 1, editing, ctx));
  }

  // THE SEARCH BAR (user decision 2026-12-03: "search bar should be
  // available in links page everywhere"): the Plan tab's search field,
  // over this tab. It keeps a link whose title, address or note matches,
  // every link of a place whose name matches, and the contents rows of
  // either; the rest is hidden (base.css `.search-hidden`). The query
  // outlives a redraw.
  let query = '';
  const rowText = (li) => [li.textContent,
    ...[...li.querySelectorAll('input')].map((i) => i.value)]
    .join(' ').toLowerCase();

  function applySearch() {
    const p = panel();
    if (!p) return;
    const q = query.trim().toLowerCase();
    const hide = (e, on) => e.classList.toggle('search-hidden', on);
    p.querySelectorAll('.link-row').forEach((li) =>
      hide(li, !!q && !rowText(li).includes(q)));
    // A place: its heading stays when it matches or holds a match; its
    // empty list and Add button go with it.
    p.querySelectorAll('section.links-section').forEach((sec) => {
      const named = !q || sec.querySelector('h2').textContent
        .toLowerCase().includes(q);
      if (named) {
        sec.querySelectorAll('.search-hidden').forEach((e) => hide(e, false));
        hide(sec, false);
        return;
      }
      let secHit = false;
      // Deepest first, so a page stays when one of its sub-pages does.
      const heads = [...sec.querySelectorAll('h3, h4, h5, h6')];
      const level = (h) => Number(h.tagName[1]);
      const hits = new Map();
      for (let i = heads.length - 1; i >= 0; i--) {
        const h = heads[i];
        const own = [];
        for (let n = h.nextElementSibling;
             n && !/^H[1-6]$/.test(n.tagName); n = n.nextElementSibling) {
          own.push(n);
        }
        const nameHit = h.textContent.toLowerCase().includes(q);
        if (nameHit) own.forEach((n) => n.querySelectorAll
          && n.querySelectorAll('.link-row').forEach((r) => hide(r, false)));
        let childHit = false;
        for (let j = i + 1; j < heads.length
             && level(heads[j]) > level(h); j++) {
          if (hits.get(heads[j])) childHit = true;
        }
        const hit = nameHit || childHit
          || own.some((n) => n.querySelector
              && n.querySelector('.link-row:not(.search-hidden)'));
        hits.set(h, hit);
        hide(h, !hit);
        own.forEach((n) => hide(n, !hit));
        if (hit) secHit = true;
      }
      if (sec.querySelector('.link-row:not(.search-hidden)')) secHit = true;
      hide(sec, !secHit);
    });
    // A contents row stays when it matches or its place is still shown.
    p.querySelectorAll('.toc li').forEach((li) => {
      const a = li.querySelector('a');
      const target = a && document.getElementById(
        decodeURIComponent(a.getAttribute('href').slice(1)));
      hide(li, !!q && !li.textContent.toLowerCase().includes(q)
               && !(target && !target.classList.contains('search-hidden')));
    });
    if (q) p.querySelectorAll('.toc details').forEach((d) => {
      if (d.querySelector(':scope li:not(.search-hidden)')) d.open = true;
    });
  }

  function renderSearch(parent) {
    const input = el('input', 'filter');
    input.type = 'search';
    input.placeholder = 'Search…';
    input.setAttribute('aria-label', 'Filter links');
    input.value = query;
    input.addEventListener('input', () => { query = input.value;
                                            applySearch(); });
    parent.appendChild(input);
  }

  function render() {
    const p = panel();
    if (!p) return;
    p.innerHTML = '';
    const editing = isEditing();
    const secs = allSections();
    renderSearch(p);
    renderToc(p, secs);
    secs.forEach((sec) => {
      const section = el('section', 'links-section');
      section.id = anchor(sec.id);
      section.style.setProperty('--sl', '"' + sec.letter + '"');
      const ctx = { counters: [sec.letter, 0, 0, 0, 0],
                    activeDepth: 0 };
      const h2 = el('h2', 'section-title', sec.title);
      section.appendChild(h2);
      const PC = window.PlanChrome;
      const body = PC && PC.sectionCollapse ? PC.sectionCollapse(h2)
        : section;
      renderList(body, sec.id, editing, ctx);
      (sec.pages || []).forEach((pg) =>
        renderPage(body, pg, 3, editing, ctx));
      if (body !== section) section.appendChild(body);
      p.appendChild(section);
    });
    applySearch();
    const PC = window.PlanChrome;
    if (PC && PC.wireTocFoldAll) PC.wireTocFoldAll(foldAll, p);
  }

  function viewRow(row) {
    const li = el('li', 'link-row');
    const a = el('a', '', row.title || row.url);
    a.href = row.url;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    li.appendChild(a);
    if (row.note) li.appendChild(el('span', 'link-note', ' — ' + row.note));
    return li;
  }

  function field(row, key, placeholder, type) {
    const input = el('input', 'link-' + key);
    input.type = type || 'text';
    input.placeholder = placeholder;
    input.value = row[key] || '';
    input.setAttribute('aria-label', placeholder);
    // Kept as typed; counted as one change when the field is left, as
    // edit-mode.js counts an entry's text (not once per keystroke).
    input.addEventListener('input', () => {
      if (input.value.trim()) row[key] = input.value.trim();
      else delete row[key];
    });
    input.addEventListener('change', changed);
    return input;
  }

  function button(text, title, onClick, disabled) {
    const b = el('button', 'link-btn', text);
    b.type = 'button';
    b.title = title;
    b.setAttribute('aria-label', title);
    b.disabled = !!disabled;
    b.addEventListener('click', onClick);
    return b;
  }

  function editRow(secId, row, i, n) {
    const li = el('li', 'link-row editing');
    li.appendChild(field(row, 'title', 'Title'));
    li.appendChild(field(row, 'url', 'https://…', 'url'));
    li.appendChild(field(row, 'note', 'Note (optional)'));
    const rows = links[secId];
    const move = (to) => {
      rows.splice(to, 0, rows.splice(i, 1)[0]);
      changed();
      render();
    };
    li.appendChild(button('↑', 'Move up', () => move(i - 1), i === 0));
    li.appendChild(button('↓', 'Move down', () => move(i + 1), i === n - 1));
    li.appendChild(button('✕', 'Delete', () => {
      rows.splice(i, 1);
      if (!rows.length) delete links[secId];
      changed();
      render();
    }));
    return li;
  }

  function addButton(secId, ul) {
    const b = el('button', 'add-link');
    b.type = 'button';
    b.dataset.control = 'add';
    b.dataset.controlMore = 'link';
    b.textContent = '➕ Add link';  // not-identity
    b.addEventListener('click', () => {
      (links[secId] = links[secId] || []).push({});
      changed();
      render();
      const box = document.getElementById(anchor(secId));
      const inputs = box ? box.parentNode.querySelectorAll('.link-title')
        : [];
      // The new row is the last of this place's list.
      const mine = [...inputs].filter((i) => {
        const l = i.closest('ul');
        return l && l.previousElementSibling === box
          || (box && box.tagName === 'SECTION' && box.contains(l));
      });
      if (mine.length) mine[mine.length - 1].focus();
    });
    return b;
  }

  // ---- What plan-renderer.js calls ----
  // `outline`: {letters: {section id: letter}, devTitle, sections} — the
  // plan's own, as its Plan tab draws them; `data`: the links half as
  // loaded ({} when the plan has none).
  function load(outline, data) {
    const L = outline.letters || {};
    sections = [{ id: 'dev', title: '🔧 ' + (outline.devTitle  // not-identity
                  || 'App Development'), letter: L.dev || '', pages: [] }]
      .concat((outline.sections || []).map((s) => ({
        id: s.id, title: s.title || s.id, letter: L[s.id] || '',
        pages: s.pages || [] })));
    links = copy(data);
    saved = copy(data);
    render();
  }

  // The links half to save: every row with anything in it, in order. A
  // row left half-filled goes as it is, and plan_write says what it lacks.
  function extract() {
    const out = {};
    Object.keys(links).forEach((k) => {
      const rows = (links[k] || []).filter((r) => r && Object.keys(r).length);
      if (rows.length) out[k] = rows.map((r) => {
        const o = { title: r.title, url: r.url };
        if (r.note) o.note = r.note;
        return o;
      });
    });
    return out;
  }

  function keepAsSaved(data) { saved = copy(data); links = copy(data); }
  function discard() { links = copy(saved); render(); }

  // Edit mode is `.container.editing` (edit-mode.js); redraw on its turn.
  function watchEditing() {
    const c = container();
    if (!c) return;
    let was = isEditing();
    new MutationObserver(() => {
      if (isEditing() !== was) { was = isEditing(); render(); }
    }).observe(c, { attributes: true, attributeFilter: ['class'] });
  }

  window.PlanLinks = { load, extract, keepAsSaved, discard, planForHash };
  window.addEventListener('hashchange', planForHash);
  watchEditing();
})();
