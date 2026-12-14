// plan-chrome — the shared DOM layer every plan-shaped page wears.
//
// WHAT IT IS. Tags, legend, filter bar, hierarchical numbering, drag-and-drop,
// the edit-mode controls, the long-body disclosure, linked text, the TOC list
// and Save's download. Everything a plan page does TO THE DOM that does not
// depend on which data model it is showing.
//
// WHY IT EXISTS. There were two copies. `page-widgets/plan-renderer.js` drives
// the sixteen app-plan pages; `contents/docs/site-map.html` inlined its own
// near-identical duplicate to draw the website's page tree. A function-level
// diff on 2026-08-25 put numbers on it: 53 shared names, 23 byte-identical,
// and 994 of site-map's 1,507 lines sitting under a name the shelf already had.
//
// It was drifting, and not theoretically — that same week. A day's work on the
// plan pages (the 'No stage' legend row, the named-stage colours, sentence-
// cased tokens, click-the-row-to-open details, the hover highlight) reached all
// sixteen of them and none of the site map, because the site map's buildLegend
// was a byte-level twin of the version those changes had just replaced —
// comment and all.
//
// WHERE THE LINE FALLS, and why. A page's DATA MODEL is its own: the app plans
// walk a flat section->entries map, the site map walks a page tree carrying
// tiers, built-state and per-page URLs. Those renderers, their fetches and
// their extractors are not shared and should not be. The test is 'does this
// function need to know the shape of the data' — if it does, it stayed home.
//
// TWO HOOKS cross that line and are injected through `configure` rather than
// imported: hierarchical numbering needs each section's letter, and the TOC
// needs a page's sub-groups. Both answers come out of the host's own documents,
// so the host supplies them. The defaults return empty, so a page that
// configures nothing still renders — it just numbers without section letters.
//
// STATE. The chrome owns what is chrome's: the version order and the colours
// derived from it, the legend rows and their heading, the active filter, and
// the drag cursor. The host owns its documents, hands the legend in with
// `setLegend`, and hands in whatever token order its vocabulary produces with
// `setVersionOrder`.
//
// Loaded as a bare <script> AFTER plan-order.js and BEFORE whichever renderer
// uses it. Exposes window.PlanChrome, and attaches the handlers that inline
// HTML onclick/oninput attributes call (toggleEdit, filterItems, onTocSearch,
// tocToggleAll) plus window._appPlan for the per-item buttons addControls wires.

(function () {
  'use strict';

  // Pure ordering/naming logic, loaded before this file. Named here so a
  // missing <script> says so at load rather than at the first tag drawn.
  const PlanOrder = window.PlanOrder;
  if (!PlanOrder) {
    console.error('plan-chrome.js: 引擎 Engines/plan-order/plan-order.js must load first');
    return;
  }
  // Every entry's uuid (user decision 2026-10-25): minted and shown by the
  // shelf's entry-ids.js, which loads before this file.
  const EntryIds = window.EntryIds;
  if (!EntryIds) {
    console.error('plan-chrome.js: page-widgets/entry-ids.js must load first');
    return;
  }

  // AN ENTRY'S UUID ON ITS ROW (user decisions 2026-10-25: a uuid for every
  // plan entry, enforced; shown on the first line, right of the number,
  // with the stage chip moved there too). `li.dataset.uuid` is the row's
  // copy, which a save writes back (extractItemsFromUl); the label shows
  // the short form, the whole uuid on hover. A row drawn from an entry that
  // has none — the plan-data check should have stopped that — says so in
  // red rather than minting one silently. A new row (`id` omitted with
  // `fresh`) is given its uuid here, as it is made — and with it the day
  // it was added (`added:`, user decision 2026-12-03; entry_ids says why),
  // kept on `li.dataset.added` for the save and shown on the uuid's hover.
  // An entry from before then has none, and gets none.
  function setEntryId(li, id, fresh, added) {
    if (!id && fresh) {
      id = EntryIds.newId();
      added = EntryIds.today();
    }
    // js-yaml reads a bare 2026-12-03 as a Date: back to the day it says
    if (added instanceof Date) added = added.toISOString().slice(0, 10);
    if (added) li.dataset.added = String(added);
    else delete li.dataset.added;
    li.querySelectorAll(':scope > .uid').forEach((n) => n.remove());
    if (id) {
      li.dataset.uuid = id;
      li.appendChild(EntryIds.idLabel(id, 'uid', li.dataset.added));
    } else {
      delete li.dataset.uuid;
      const miss = document.createElement('span');
      miss.className = 'uid missing';
      miss.textContent = 'no uuid';
      miss.setAttribute('contenteditable', 'false');
      li.appendChild(miss);
    }
    return id;
  }

  // ---- Chrome state (see STATE above) ----
  let _versionOrder = [];
  let _versionColors = {};
  let _legend = null;      // [{token, title, description?, past?}] from plan-versions.json, or null
  let _legendMeta = {};    // {label, href} — the legend's own heading
  let _legendOpen = false;    // descriptions shown?
  let _legendEarlier = false; // past stages shown as rows? (hidden by default)
  let _activeFilter = 'all';

  // THE SHELF'S DRAG AND EDIT MODE (user decision 2026-10-24: one drag and
  // one edit mode for every page): drag-order.js and edit-mode.js, ES
  // modules beside this file, loaded from this classic script. The plan
  // pages render after fetching their YAML, by which time these are in;
  // whatever arrives first waits on `_mods`.
  const _here = document.currentScript ? document.currentScript.src
    : location.href;
  let DragOrder = null;
  let EditMode = null;
  let Controls = null;      // controls.js: every control's emoji and words
  const _mods = Promise.all([
    import(new URL('drag-order.js', _here).href),
    import(new URL('edit-mode.js', _here).href),
    import(new URL('controls.js', _here).href),
  ]).then(([d, e, c]) => {
    DragOrder = d; EditMode = e; Controls = c;
    c.paintControls();      // the controls row's [data-control] buttons
    wireFoldAllButton();    // and Expand all, in the controls row
  }).catch((err) => console.error('plan-chrome.js: shelf modules', err));
  // "➕ Add item", as controls.js says it (before it loads: the bare words,
  // and painted as soon as it does).
  function addItemLabel(btn) {
    btn.dataset.control = 'add';
    btn.dataset.controlMore = 'item';
    btn.textContent = Controls ? Controls.label('add', 'item') : 'Add item';
  }

  // ---- Host hooks (see TWO HOOKS above) ----
  let _hooks = {
    sectionLetters: () => ({}),
    entriesGroupsFor: () => [],
    // Which <ul>s a drag may drop INTO. The plan pages' sections are flat, so
    // any descendant list is a target; the site map's are a page tree, where
    // only certain levels accept a drop and a descendant selector would offer
    // nested sub-page lists it deliberately excludes. Narrower than the default
    // is the whole reason this is a hook.
    dropTargetSelector: 'section ul',
    // Does this page want Chinese line-breaks MEASURED at runtime? The plan
    // pages do: their zh sits inline after the English and stacks only when
    // it would not fit. The site map does not — its docs.css stacks zh
    // unconditionally, so measuring would fight the stylesheet and leave
    // inline styles behind. Off by default: a host opts in, never inherits.
    zhBreaks: false,
    // Does this page want an entry COUNT on every heading and TOC row? The
    // plan pages do (user decision 2026-09-15) — see updateCounts. Off by
    // default for the same reason zhBreaks is: a host opts in.
    entryCounts: false,
    // The tab head an ENTRY's number starts with (plan-order TABS): 'P' on
    // a plan page, beside its Links tab; none on a page without tabs.
    entryHead: '',
    // SAVE, OR DISCARD (user decision 2026-10-24, edit-mode.js's draft):
    // editing is a draft; every edit — a drag, a row deleted, a field left
    // changed, a chip cycled — is counted, and nothing is written until
    // 💾 Save calls `save()` (false: not saved, editing goes on). ✏ again
    // with changes offers Discard, which calls `discard()` to draw the
    // page afresh from what was last saved. `saveKey` is the button's
    // words in controls.js: `commit` (Save) where the host writes the
    // store, `save` (Save to file) where it downloads.
    save: () => (window.saveFile ? window.saveFile() : false),
    discard: () => {},
    saveKey: 'save',
  };
  function configure(hooks) { _hooks = Object.assign({}, _hooks, hooks || {}); }

  // What a legend meant before it named itself — see buildLegend.
  const LEGACY_LEGEND = { label: 'Roadmap', href: '../../pages/public/site-roadmap/' };

  // ---- State in / out ----
  function setLegend(versions, meta) {
    _legend = versions || null;
    _legendMeta = meta || {};
  }
  function legend() { return _legend; }

  // Set the canonical token order and recompute the tag hues from it. ONE call
  // rather than two fields: the colours are a pure function of the order, and
  // letting a host set one without the other is exactly how they desync.
  function setVersionOrder(order) {
    _versionOrder = order || [];
    _versionColors = PlanOrder.versionColors(_versionOrder);
  }
  function versionOrder() { return _versionOrder; }

  // One token's hue, for a host that paints something of its own with it
  // (the site map's mini-cards take it as a CSS custom property).
  // Undefined for a token with no colour — a named stage, or no stage.
  function versionColor(token) { return _versionColors[token]; }
  function activeFilter() { return _activeFilter; }

  // Chrome for a tag / legend chip / filter button, in three kinds:
  //   version token  → 'planv' + the hue PlanOrder.versionColors computed for
  //                    it, set inline (an open series, so it is generated)
  //   ladder stage   → 'planstage stage-<token>', coloured by docs.css (a
  //                    fixed set of words, so it is authored)
  //   no stage       → 'unset', the neutral chrome
  // Before 2026-08-25 there were only the first and last, so `now` / `next` /
  // `later` all fell through to the same grey as no-stage-at-all — a priority
  // axis whose three rungs were indistinguishable at a glance.
  function styleVersionEl(el, baseClass, token) {
    const c = _versionColors[token];
    if (c) { el.className = baseClass + ' planv'; el.style.background = c; return; }
    el.style.background = '';
    const stage = PlanOrder.stageClass(token);
    el.className = baseClass + (stage ? ' planstage ' + stage : ' unset');
  }

  // ---- The agent axis (引擎 Engines/plan-fields/fields.json, `agent`) ----
  // A SECOND axis on a leaf, and deliberately not a fourth rung of the stage
  // ladder: `stage` answers WHEN an entry is due, this answers WHO can take
  // it. The two are independent — a task can be up next and unsuitable for an
  // agent, or not scheduled at all and perfect for one. Its consumer is the
  // Planning Hub's Overnight view, which gathers every `overnight` leaf across
  // every plan so the queue is read in one place instead of eight documents.
  //
  // TWO STATES, ONE WRITTEN. `overnight` is authored; the other is the
  // ABSENCE of the key, exactly as a stage-less entry omits `stage:` (see
  // extractItemsFromUl, which writes that absence back as an absence).
  // `unset` is this module's name for the hole, never a value you author —
  // the same relationship PlanOrder.UNSET has to a missing `stage:`.
  //
  // ABSENCE MEANS NOT A CANDIDATE, not "never looked at" (user decision
  // 2026-09-07). A `no` token stood here for one day, on the argument that
  // separating "judged and unsuitable" from "unexamined" is what makes a
  // triage sweep converge. It went because almost every entry in a plan is
  // not an overnight candidate, so `no` was a chip you would write hundreds
  // of times to record the answer nobody looks up — and the ring made you
  // pass through it to get back to nothing. The common case is the silent
  // one, and the cycle is now a toggle.
  //
  // NO BRIEF IS STORED (user decision 2026-09-07). The tag marks CANDIDACY and
  // nothing else — what the agent is actually to do gets settled in
  // conversation before the handover, so there is no content field here and
  // none is coming.
  //
  // THE VOCABULARY IS THE REGISTRY'S, mirrored here rather than fetched:
  // plan-fields/fields.json declares `agent`'s `values` and its `unset`, and
  // Agenda's picker reads them from there. This side cannot — a leaf renders
  // synchronously and a fetch would make every chip wait on the network — so
  // it mirrors, exactly as plan-order.js mirrors stages.json's `unset` key for
  // the same reason. Change the tokens in the registry and change them here.
  const AGENT_UNSET = 'unset';
  const AGENT_RING = [AGENT_UNSET, 'overnight'];
  // Chip face + tooltip. The chip is the TOKEN, as on the stage axis — but
  // that axis has a legend to decode it and this one does not (the legend is
  // built from plan-versions.json, which is the stage vocabulary), so the
  // decoding rides a `title` instead of a second legend block.
  const AGENT_LABELS = {
    unset: '—', overnight: 'overnight',
  };
  const AGENT_TITLES = {
    unset: 'agent: not a candidate — click to mark it overnight',
    overnight: 'agent: overnight — a candidate for a long unattended run',
  };

  // An authored value this build has never heard of is KEPT, not normalised
  // away: it styles as the bare chip, shows itself in the tooltip, and
  // round-trips through Save untouched. A typo in a YAML should look wrong on
  // the page, not disappear from the file.
  function styleAgentEl(el, token) {
    const t = token || AGENT_UNSET;
    el.className = 'tag agent agent-' + t;
    el.textContent = AGENT_LABELS[t] || t;
    el.title = AGENT_TITLES[t] || ('agent: ' + t);
  }

  // Cycle — → overnight → no → —, shift-click to walk it backwards, exactly
  // like the stage chip beside it. Edit mode only, for the same reason.
  function toggleAgent(tag, e) {
    if (!isEditing()) return;
    const li = tag.closest('li');
    if (!li) return;
    let i = AGENT_RING.indexOf(li.dataset.agent || AGENT_UNSET);
    if (i < 0) i = 0;
    const step = (e && e.shiftKey) ? -1 : 1;
    const next = AGENT_RING[(i + step + AGENT_RING.length) % AGENT_RING.length];
    li.dataset.agent = next;
    styleAgentEl(tag, next);
    edited();
  }

  function buildTocOl(pages, prefix, parentPageId) {
    // Append both real sub-pages (manifest sub-pages) and entries.yaml-defined
    // sub-groups (titled entry clusters under a page). Pages get linked anchors;
    // sub-groups get inline anchors when they declare an id.
    const subGroupsForParent = _hooks.entriesGroupsFor(parentPageId);
    if ((!pages || !pages.length) && !subGroupsForParent.length) return null;
    const ol = document.createElement('ol');
    ol.style.marginTop = '0.3rem';
    let idx = 0;
    (pages || []).forEach(p => {
      idx++;
      const num = prefix + idx;
      const li = document.createElement('li');
      const a = document.createElement('a');
      a.href = '#' + p.id;
      a.textContent = num + '. ' + p.title;
      const subOl = buildTocOl(p.pages, num + '.', p.id);
      if (subOl) {
        const details = document.createElement('details');
        const summary = document.createElement('summary');
        summary.appendChild(a);
        details.appendChild(summary);
        details.appendChild(subOl);
        li.appendChild(details);
      } else {
        li.appendChild(a);
      }
      ol.appendChild(li);
    });
    subGroupsForParent.forEach(g => {
      idx++;
      const num = prefix + idx;
      const li = document.createElement('li');
      const a = document.createElement('a');
      a.href = '#' + (g.id || (parentPageId + '-' + slugify(g.title)));
      a.textContent = num + '. ' + g.title;
      li.appendChild(a);
      ol.appendChild(li);
    });
    return ol;
  }

  // plan-order's, which is 引擎 Engines/slug's quiet rule.
  const slugify = PlanOrder.slugify;

  function appendAddRow(parent, ul) {
    const row = document.createElement('div');
    row.className = 'add-item-row';
    const btn = document.createElement('button');
    btn.className = 'add-item-btn';
    addItemLabel(btn);
    btn.onclick = () => addItemToSection(ul);
    row.appendChild(btn);
    parent.appendChild(row);
  }

  function escHtml(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  const URL_RE = /https?:\/\/[^\s<>"'()（）【】《》]+[^\s<>"'().,;:!?（）【】《》，。、；：！？]/g;
  function appendLinkedText(parent, text) {
    let last = 0;
    text.replace(URL_RE, (url, offset) => {
      if (offset > last) parent.appendChild(document.createTextNode(text.slice(last, offset)));
      const a = document.createElement('a');
      a.href = url;
      a.textContent = url;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      parent.appendChild(a);
      last = offset + url.length;
      return url;
    });
    if (last < text.length) parent.appendChild(document.createTextNode(text.slice(last)));
  }

  // ---- Numbering (computed against the rendered DOM so dnd reorders work) ----
  // The counter scheme lives in the shared engine (PlanOrder.numberSection); here
  // we only walk the DOM into the {h}/{u} step sequence it expects, then stamp the
  // numbers it returns back onto the <li>s — so the page and the launchpad number
  // identically.
  // ---- Which <li> is an ENTRY ----
  // A plan page holds other bullet lists too — the site map's Privacy-spec
  // notes under each project — and the numbering and counting walks below
  // took every <ul> they met, so those notes were numbered as entries (the
  // site map showed F.8.1–F.8.3 twice) and counted under their heading. An
  // entry row is now MARKED where it is made — renderLeafItem, addBelow,
  // addItemToSection, the site map's renderItem — and the walks count marked
  // rows only. Marking the entries rather than the exceptions means a new
  // kind of list can never be numbered by accident; an unmarked new entry
  // builder shows itself at once, as a row with no number.
  function markEntry(li) { li.dataset.entry = ''; return li; }
  function isEntryRow(el) {
    return el.tagName === 'LI' && el.dataset.entry !== undefined;
  }

  function renumberLis() {
    const SL = _hooks.sectionLetters();
    const sectionEls = [
      ...document.querySelectorAll('#dev-container > section'),
      ...document.querySelectorAll('#sections-container > section'),
    ];
    sectionEls.forEach((sec, sIdx) => {
      const seq = [];
      const uls = [];
      (function walk(el) {
        for (const c of el.children) {
          const m = /^H([3-6])$/.exec(c.tagName);
          if (m) {
            seq.push({ h: parseInt(m[1]) });
          } else if (c.tagName === 'UL') {
            const lis = [...c.children].filter(isEntryRow);
            seq.push({ u: lis.length });
            uls.push(lis);
          } else if (c.children.length) {
            walk(c);
          }
        }
      })(sec);
      let ui = 0;
      PlanOrder.numberSection(SL[sec.id] || (sIdx + 1), seq).forEach(step => {
        if (step.u == null) return;
        const lis = uls[ui++];
        step.numbers.forEach((num, j) => setLiNum(lis[j],
          PlanOrder.tabNumber(_hooks.entryHead, num)));
      });
    });
    updateCounts();
  }

  // ---- The numbering tripwire ----
  // A page numbers its entries by walking what it DREW (renumberLis, which
  // edit mode needs); the terminal Planner and the Overnight view number the
  // same plan from its DATA (PlanOrder.buildModel). Two ways to one answer
  // drift silently — the site map was nine rows apart before anyone looked
  // (2026-10-22). So each page, once numbered at load, asks the engine for
  // the same plan and compares; a mismatch is reported in the console with
  // the first row that differs. `opts` is buildModel's input as this page
  // understands its own plan. Load-time only: after an edit the DOM is
  // AHEAD of the data, and a difference then is the edit, not drift.
  function checkNumbering(opts) {
    let model;
    try { model = PlanOrder.buildModel(opts); } catch (e) {
      console.warn('plan numbering check could not run:', e);
      return;
    }
    const want = model.rows.filter(r => r.type === 'entry').map(r => r.number);
    const got = [...document.querySelectorAll(
      '#dev-container li, #sections-container li')].filter(isEntryRow)
      .map(li => {
        const n = li.querySelector(':scope > .num');
        return n ? n.textContent.trim() : '';
      });
    const len = Math.max(want.length, got.length);
    for (let i = 0; i < len; i++) {
      if (want[i] !== got[i]) {
        console.warn('plan numbering drift: this page has ' + got.length
          + ' entries, PlanOrder.buildModel ' + want.length + '; first'
          + ' difference at row ' + (i + 1) + ': page "' + (got[i] || '—')
          + '", engine "' + (want[i] || '—') + '"');
        return;
      }
    }
  }

  // ---- Entry counts on headings and TOC rows ----
  // How many entries sit beneath each heading, stamped as `data-count` and
  // drawn by docs.css (`[data-count]::after`) — NEVER as text inside the
  // heading. The save path reads a heading's textContent back as its title
  // (extractDevData, walkSectionForEntries), so a "(12)" written into the
  // heading would be written into the YAML at the next save.
  //
  // LIVE, not fixed (user decision 2026-09-15): the count is of the entries
  // SHOWING under the heading right now, so it follows the stage filter —
  // toggle a chip and every number on the page says what that chip left. A
  // fixed total would match the terminal editor's `(n)` tally, but the
  // terminal has no filter; here the two numbers would disagree the moment a
  // chip was pressed, and the visible one is the question the reader asked.
  // Recomputed wherever the lists change: renumberLis (every edit path ends
  // there, and render() ends with it) and filterItems.
  //
  // A heading counts everything until the next heading at ITS level or
  // above, so a page's number includes its sub-pages' entries and a
  // section's h2 carries the whole section. Zero stamps nothing: an empty
  // stub reads as an empty heading rather than "(0)" — the terminal's rule.
  // The TOC reads the same map by anchor, so the two never drift, and its
  // "Contents" header carries the whole page's total (user decision
  // 2026-09-15) — the one number for the plan, sitting directly above the
  // per-section numbers it sums.
  //
  // THE FILTER CHIPS COUNT DIFFERENTLY (user decision 2026-09-15): each
  // stage chip says how many entries on the page are IN that stage, hidden
  // or not — a number on the control tells you what pressing it will show.
  // The heading counts follow the filter because the filter is a question
  // about headings ("what is left under here?"); a filter is a question
  // about stages, so the chips are where the answer has to stay whole —
  // filtered to 'later', chips that followed along would read later=3 and
  // every other stage 0, which says nothing the press did not. The `All`
  // chip stays bare: the Contents header already carries the total. Edits
  // still move it: a status toggle or a deleted row ends in renumberLis like
  // everything else. The chips rather than the legend because every plan
  // page has chips and only a page whose build supplied a ladder has a
  // legend; and the legend floats off the reading column on a wide screen.
  // A chip DOES say "(0)" (user decision 2026-09-15), unlike a heading: an
  // empty stage in a row of counted ones would otherwise read as uncounted.
  function updateCounts() {
    if (!_hooks.entryCounts) return;
    const counts = {};                       // section / heading id → n
    let grand = 0;
    const stamp = (el, n) => {
      if (!el) return;
      if (n) el.dataset.count = n; else delete el.dataset.count;
    };
    const sectionEls = [
      ...document.querySelectorAll('#dev-container > section'),
      ...document.querySelectorAll('#sections-container > section'),
    ];
    sectionEls.forEach(sec => {
      const open = [];                       // headings still accumulating
      let total = 0;
      const closeTo = lvl => {
        while (open.length && open[open.length - 1].level >= lvl) {
          const h = open.pop();
          counts[h.el.id] = h.n;
          stamp(h.el, h.n);
        }
      };
      (function walk(el) {
        for (const c of el.children) {
          const m = /^H([3-6])$/.exec(c.tagName);
          if (m) {
            closeTo(+m[1]);
            open.push({ el: c, level: +m[1], n: 0 });
          } else if (c.tagName === 'UL') {
            const n = [...c.children].filter(x =>
              isEntryRow(x) && !x.classList.contains('hidden')).length;
            total += n;
            open.forEach(h => { h.n += n; });
          } else if (c.children.length) {
            walk(c);
          }
        }
      })(sec);
      closeTo(0);
      counts[sec.id] = total;
      grand += total;
      stamp(sec.querySelector(':scope > h2'), total);
    });
    stamp(document.querySelector('.toc-header > h2'), grand);
    const byStage = {};
    document.querySelectorAll('section li[data-status]').forEach(li => {
      byStage[li.dataset.status] = (byStage[li.dataset.status] || 0) + 1;
    });
    document.querySelectorAll('.filter-btn[data-filter]').forEach(b => {
      if (b.dataset.filter !== 'all') b.dataset.count = byStage[b.dataset.filter] || 0;
    });
    document.querySelectorAll('.toc a[href^="#"]').forEach(a => {
      const id = decodeURIComponent(a.getAttribute('href').slice(1));
      stamp(a, counts[id] || 0);
    });
  }

  function setLiNum(li, num) {
    let span = li.querySelector(':scope > .num');
    if (!span) {
      span = document.createElement('span');
      span.className = 'num';
      span.setAttribute('contenteditable', 'false');
      const text = li.querySelector(':scope > .li-text');
      if (text) li.insertBefore(span, text);
      else li.appendChild(span);
    }
    span.textContent = num;
  }

  // ---- Editing helpers ----
  function isEditing() { return document.querySelector('.container').classList.contains('editing'); }

  function sortList(ul) {
    if (!ul) return;
    const items = Array.from(ul.children).filter(el => el.tagName === 'LI');
    items.sort((a, b) => PlanOrder.compareVersion(a.dataset.status, b.dataset.status));
    items.forEach(li => ul.appendChild(li));
  }

  // Click-cycle through [unset, …versions present]. Editing is view-only here
  // (Save downloads YAML); the terminal manager is the real editor, so the cycle
  // only needs to reach versions already in the data.
  function toggleStatus(tag, e) {
    if (!isEditing()) return;
    const li = tag.closest('li');
    if (!li) return;
    const ring = [PlanOrder.UNSET.token].concat(_versionOrder);
    let i = ring.indexOf(li.dataset.status || PlanOrder.UNSET.token);
    if (i < 0) i = 0;
    const step = (e && e.shiftKey) ? -1 : 1;
    const next = ring[(i + step + ring.length) % ring.length];
    li.dataset.status = next;
    styleVersionEl(tag, 'tag', next);
    tag.textContent = PlanOrder.tokenLabel(next);
    edited();
  }

  // ---- One entry row ----
  // How a plan leaf is read — authored `stage` / `summary_en` / `summary_zh`,
  // legacy `status` / `text` / `zh` still accepted (see plan-renderer's
  // AUTHORED FIELD NAMES note for why both).
  const leafStatus = (it) => it.stage      || it.status;
  const leafText   = (it) => it.summary_en || it.text;
  const leafZh     = (it) => it.summary_zh || it.zh;

  // THE row an entry is drawn as, appended to `ul`: stage chip, agent chip,
  // bilingual line and the long body behind the delegated click below. Lives
  // on the chrome (moved from plan-renderer.js 2026-10-22) so every page that
  // shows a plan entry draws the same row — the plan pages, and the Planning
  // Room's Overnight view, which lists entries gathered from many plans.
  // Returns the <li>.
  // The long-body disclosure under an entry line, its ONE renderer: every
  // leaf renderer calls it, renderLeafItem and the site map's own row code
  // alike. The site map drew its rows without it until 2026-12-03, so its
  // entries' details never showed there.
  function appendDetail(li, item) {
    // Optional long-form body (detail_en/detail_zh) behind a disclosure — the
    // leaf stays a one-liner until opened. View-only in the browser (edit via
    // the YAML / terminal editor); the rendered divs are ALSO the save-path
    // source (see extractItemsFromUl), so the DOM stays the one copy.
    // Opened by clicking the entry LINE, which also selects it — see
    if (item.detail_en || item.detail_zh) {
      const det = document.createElement('details');
      det.className = 'li-detail';
      det.setAttribute('contenteditable', 'false');
      // Its look and its place below the entry line are docs.css's
      // (`.li-detail`: the detail field's one style, shared with the
      // Death Plan since 2026-10-25), no longer inline here.
      // The <summary> exists but shows nothing: a <details> WITHOUT one gets
      // the UA's own 'Details' marker, so it cannot simply be dropped. Hidden
      // by docs.css, which leaves <details>'s open/closed machinery — and the
      // browser's find-in-page reveal — intact while the entry line becomes
      // the only control (user decision 2026-08-25).
      const sum = document.createElement('summary');
      det.appendChild(sum);
      [['detail-en', item.detail_en], ['detail-zh', item.detail_zh]].forEach(([cls, val]) => {
        if (!val) return;
        const div = document.createElement('div');
        div.className = cls;
        appendLinkedText(div, String(val).replace(/\s+$/, ''));
        det.appendChild(div);
      });
      // The day it was added, small and grey under the body, when known.
      // Not a .detail-en/.detail-zh, so a save never reads it as the body.
      const day = li.dataset.added || item[EntryIds.ADDED];
      const said = EntryIds.addedLabel(day instanceof Date
        ? day.toISOString().slice(0, 10) : day);
      if (said) {
        const div = document.createElement('div');
        div.className = 'detail-added';
        div.textContent = said;
        det.appendChild(div);
      }
      // Marks the row as carrying a body. The click that opens it is handled
      // by plan-chrome's ONE delegated listener, not a listener per row.
      li.classList.add('has-detail');
      li.appendChild(det);
    }
  }

  function renderLeafItem(ul, item) {
    const li = markEntry(document.createElement('li'));
    // A stage-less entry is tagged `unset` rather than left bare (2026-08-25).
    // It had been rendering as an untagged line, which cost it two things: the
    // 'unset' filter button matched nothing, because the button filters on
    // li.dataset.status and there was none to match; and there was no chip to
    // click, so the one status you could not reach by cycling was the one every
    // new entry starts in. The chip is the TOKEN in every case — `now`, `p0.4`,
    // `unset` alike — and the legend is what decodes it (PlanOrder.UNSET.title,
    // 'No stage'). Authored files still say it by OMITTING `stage:`; see
    // extractItemsFromUl, which writes the absence back as an absence.
    const text = leafText(item), zh = leafZh(item);
    const status = leafStatus(item) || PlanOrder.UNSET.token;
    li.dataset.status = status;
    li.__planItem = item;     // its keys the row does not show, for a save

    // The shared card look (styles/planner-cards.css) — the same `.plan-mini`
    // the website's site map uses, so a plan entry and a site-map entry are
    // one thing wearing one design rather than two that happen to rhyme. The
    // left edge carries the stage's colour: a computed hue for a version
    // token, and for a rung of the named ladder the palette docs.css maps off
    // the class below.
    li.classList.add('plan-mini');
    const stageCls = PlanOrder.stageClass(status);
    if (stageCls) li.classList.add(stageCls);
    const hue = versionColor(status);
    if (hue) li.style.setProperty('--stage-color', hue);

    const handle = document.createElement('span');
    handle.className = 'drag-handle';
    handle.textContent = '⠇';
    li.appendChild(handle);

    const tag = document.createElement('span');
    styleVersionEl(tag, 'tag', status);
    tag.setAttribute('contenteditable', 'false');
    tag.textContent = PlanOrder.tokenLabel(status);
    tag.addEventListener('click', (e) => toggleStatus(tag, e));
    li.appendChild(tag);

    // The agent chip — the second axis (see plan-chrome's AGENT block for the
    // model). Sits next to the stage chip on the right edge, and carries the
    // token the same way, so the two read as one row of state rather than a
    // chip and an ornament.
    //
    // AN ENTRY THAT IS NOT A CANDIDATE SHOWS NOTHING outside edit mode
    // (docs.css hides it), so reading a plan looks exactly as it did before
    // this axis existed and only the tagged rows carry a mark. Which is most
    // of them: since 2026-09-07 the axis is `overnight` or an absent key, so
    // the silent state is the normal one rather than a backlog. In edit mode
    // every leaf shows its chip, unmarked ones included — marking is what
    // edit mode is for, and a state you cannot click is one you cannot
    // leave.
    const agent = item.agent || AGENT_UNSET;
    li.dataset.agent = agent;
    const agentTag = document.createElement('span');
    styleAgentEl(agentTag, agent);
    agentTag.setAttribute('contenteditable', 'false');
    agentTag.addEventListener('click', (e) => toggleAgent(agentTag, e));
    li.appendChild(agentTag);
    setEntryId(li, item[EntryIds.KEY], false, item[EntryIds.ADDED]);

    const textSpan = document.createElement('span');
    textSpan.className = 'li-text';
    // Optional short title, bold above the summary line — the site map's,
    // folded in here with the rest of its row on 2026-12-03 (no entry uses
    // one yet).
    if (item.title) {
      const titleSpan = document.createElement('span');
      titleSpan.className = 'li-title';
      appendLinkedText(titleSpan, item.title);
      if (item.titleZh) {
        const tz = document.createElement('span');
        tz.className = 'zh';
        appendLinkedText(tz, item.titleZh);
        titleSpan.appendChild(document.createTextNode(' '));
        titleSpan.appendChild(tz);
      }
      textSpan.appendChild(titleSpan);
    }
    appendLinkedText(textSpan, ' ' + (text || ''));
    if (zh) {
      const zhSpan = document.createElement('span');
      zhSpan.className = 'zh';
      appendLinkedText(zhSpan, zh);
      textSpan.appendChild(document.createTextNode(' '));
      textSpan.appendChild(zhSpan);
    }
    li.appendChild(textSpan);

    const ctrl = document.createElement('span');
    ctrl.className = 'li-controls';
    ctrl.setAttribute('contenteditable', 'false');
    li.appendChild(ctrl);

    appendDetail(li, item);

    ul.appendChild(li);
    return li;
  }

  // ---- Row selection + the long-body disclosure ----
  // Clicking an entry SELECTS it, and the highlight persists after the pointer
  // leaves so you keep your place while reading (user decision 2026-08-25).
  // Every entry is selectable, body or no body. If it has one, the same click
  // opens or closes it — there is no ▶ marker, by an earlier decision taken
  // knowing a row that opens looks like one that does not; selection is what
  // now gives that click an answer.
  //
  // ONE DELEGATED LISTENER, not one per <li>. Per-row listeners were attached
  // in renderLeafItem inside the `has a detail` branch, so they reached only
  // rows that existed at render AND had a long body: a row added in edit mode
  // was inert, and a row without a body could never be clicked at all. Neither
  // survives a requirement that every entry be selectable.
  //
  // Five things already claim a click inside a leaf and are handed back: the
  // status chip cycles, .li-controls are the edit buttons, the drag handle is a
  // grab target, summary text can carry links, and an OPEN body is prose you
  // may want to select without it shutting under you. Edit mode bows out
  // entirely — the text is contenteditable there and a click places the caret.
  // A click that merely ENDS a drag-selection is not a click for this either.
  let _selected = null;
  function selectedRow() { return _selected; }
  function clearSelection() {
    if (_selected) _selected.classList.remove('selected');
    _selected = null;
  }

  function _onRowClick(e) {
    if (isEditing()) return;
    const t = e.target;
    if (!t || !t.closest) return;
    const li = t.closest('section li');
    if (!li) { clearSelection(); return; }
    if (t.closest('.tag, .li-controls, .drag-handle, a')) return;
    const sel = window.getSelection();
    if (sel && !sel.isCollapsed) return;
    if (li !== _selected) {
      clearSelection();
      _selected = li;
      li.classList.add('selected');
    }
    // A click inside the open body moves the caret; it must not re-close it.
    if (t.closest('.li-detail')) return;
    const det = li.querySelector(':scope > details.li-detail');
    if (det) det.open = !det.open;
  }
  document.addEventListener('click', _onRowClick);

  // ---- Arriving at one entry: `#entry-U.2.1` ----
  // A link from elsewhere (the Planning Room's Overnight view) names an entry
  // by its NUMBER — already its address on this page, so nothing new is
  // stored. The row is scrolled to and SELECTED, the highlight a click
  // gives; its long body stays shut (user decision 2026-10-22). Numbers are
  // computed fresh on every load, so a link kept while entries are added
  // above it lands on whatever holds that number now.
  //
  // The browser's own fragment jump cannot do this: the rows do not exist
  // when it fires, since the page fills in after its fetches. So each
  // renderer calls this once its rows are numbered, and a later change of
  // hash (a second link followed in the same tab) calls it again.
  const ENTRY_HASH = 'entry-';
  function entryHash(number) {
    return '#' + ENTRY_HASH + String(number).replace(/\.$/, '');
  }
  function revealFromHash() {
    let h = '';
    try { h = decodeURIComponent(location.hash.slice(1)); } catch (_) { return; }
    if (!h.startsWith(ENTRY_HASH)) return;
    const want = h.slice(ENTRY_HASH.length).replace(/\.$/, '') + '.';
    const find = (num) => [...document.querySelectorAll('section li')]
      .find(x => {
        const n = x.querySelector(':scope > .num');
        return n && n.textContent.trim() === num;
      });
    // A number written before the tab head (`#entry-U.2.1`, before
    // 2026-12-03) is the Plan tab's: P.U.2.1 now (plan-order TABS).
    const P = window.PlanOrder;
    const li = find(want) || (P && P.TABS
      ? find(P.tabNumber(P.TABS.plan, want)) : null);
    if (!li) return;
    // On a tab not on screen (the plan page's Plan / Links): open it.
    const panel = li.closest('[hidden]');
    const tab = panel && panel.id
      && document.querySelector('.tabs [data-view="' + panel.id + '"]');
    if (tab) tab.click();
    clearSelection();
    _selected = li;
    li.classList.add('selected');
    li.scrollIntoView({ block: 'center' });
  }
  window.addEventListener('hashchange', revealFromHash);

  // The legend's rows: whatever the build supplied, then ALWAYS the 'No stage'
  // row (PlanOrder.UNSET). That last one is not part of either vocabulary — it
  // is the absence of a stage, which every plan can have — so it is appended
  // here rather than emitted into plan-versions.json by two separate builds.
  function legendRows() {
    const rows = (_legend || []).filter(v => !PlanOrder.isUnset(v.token) && !v.past);
    return rows.concat([PlanOrder.UNSET]);
  }
  // The stages BEFORE the current one — `past: true` in the website's payload
  // (since 2026-09-15); a console payload never flags any. They are here so a
  // reader can see where the site has been, not to decode any tag: no live
  // entry carries a shipped stage, so they take no colour, no filter button
  // and no place in the edit-cycle (plan-renderer keeps them out of the order).
  // Hidden by default and shown on request (user decision 2026-09-16), and
  // when shown they are ORDINARY rows, dimmed — see buildLegend.
  function legendPastRows() {
    return (_legend || []).filter(v => v.past && !PlanOrder.isUnset(v.token));
  }

  // Legend (token → meaning) so a compact tag like "p0.3" — or a bare grey chip
  // — is decodable. Inserted above the filter bar; styled by .plan-legend in
  // the shared docs.css, which floats it against the right margin on a wide
  // viewport and drops it inline below 1200px.
  //
  // Only shown when the build supplied plan-versions.json (the legend source);
  // a page without it has no vocabulary to explain and gets no legend, since a
  // lone 'No stage' row would explain nothing.
  function buildLegend() {
    const bar = document.getElementById('filter-bar');
    let el = document.getElementById('plan-legend');
    if (!_legend || !_legend.length || !bar) { if (el) el.remove(); return; }
    if (!el) {
      el = document.createElement('div');
      el.id = 'plan-legend';
      el.className = 'plan-legend';
      bar.parentNode.insertBefore(el, bar);
    }
    el.innerHTML = '';
    // Label and link come from the legend's OWN payload (_legendMeta), not from
    // here. The website emits 'Roadmap' + the deployed site-roadmap URL, since
    // its tokens ARE that page's stages; a console emits 'Stage' and no href,
    // because the named ladder lives in a JSON file with no page to open. This
    // was hardcoded to the website's pair, which meant every console plan page
    // would have offered a link that resolves to nothing.
    //
    // A payload carrying NEITHER key is a plan-versions.json written before
    // those keys existed, and gets the old hardcoded pair back. This matters:
    // the shared shelf reaches a deployed site the moment the vault syncs,
    // while its plans/ files only change when the site is REBUILT, so for that
    // window the website is serving new renderer + old payload. Falling back
    // on 'href missing' alone would have been wrong in the other direction —
    // a console legend legitimately has a label and no href.
    const meta = ('label' in _legendMeta || 'href' in _legendMeta)
      ? _legendMeta : LEGACY_LEGEND;
    const href = meta.href;
    const label = document.createElement(href ? 'a' : 'span');
    label.className = 'plan-legend-label';
    label.textContent = (meta.label || 'Roadmap') + ':';
    if (href) {
      label.href = href;
      label.target = '_blank';
      label.rel = 'noopener';
    }
    el.appendChild(label);

    // DETAILS ON DEMAND (user decision 2026-09-15). A stage may carry a
    // `description` (a sentence or two). Shown always, eight-odd rows of
    // prose would push the fixed legend past the viewport, so they fold
    // behind a toggle: folded, a row is chip + title; open, every row grows
    // its description. A description is ALSO the row's tooltip, so a mouse
    // reads it without opening anything.
    //
    // EARLIER STAGES (user decision 2026-09-16). The past rows fold behind a
    // SECOND toggle, independent of the first, and are hidden by default:
    // they are orientation only, so a reader who never clicks sees the live
    // ladder alone. Shown, they are the same rows as everything else —
    // first, in ladder order, with a dimmed chip — and open with the same
    // descriptions. They used to be a separate line of chips when folded
    // and a headed group when open; one toggle for two unrelated questions
    // (prose? history?) and three rendering paths were more than the rows
    // deserved. Each toggle only appears when there is something to unfold.
    const past = legendPastRows();
    const rows = legendRows();
    const hasDesc = rows.some(v => v.description) || (_legendEarlier && past.some(v => v.description));
    if (hasDesc || past.length) {
      const toggles = document.createElement('span');
      toggles.className = 'plan-legend-toggles';
      const mkToggle = (open, textOpen, textClosed, titleOpen, titleClosed, onClick) => {
        const tog = document.createElement('button');
        tog.type = 'button';
        tog.className = 'plan-legend-toggle';
        tog.textContent = open ? textOpen : textClosed;
        tog.title = open ? titleOpen : titleClosed;
        tog.setAttribute('aria-expanded', String(open));
        tog.addEventListener('click', () => { onClick(); buildLegend(); });
        toggles.appendChild(tog);
      };
      if (hasDesc) {
        mkToggle(_legendOpen, 'less', 'more',
                 'Hide stage descriptions', 'Show stage descriptions',
                 () => { _legendOpen = !_legendOpen; });
      }
      if (past.length) {
        const n = past.length;
        mkToggle(_legendEarlier, 'hide earlier', n + ' earlier',
                 'Hide the ' + n + ' earlier stage' + (n === 1 ? '' : 's'),
                 'Show the ' + n + ' earlier stage' + (n === 1 ? '' : 's'),
                 () => { _legendEarlier = !_legendEarlier; });
      }
      label.insertAdjacentElement('afterend', toggles);
      el.classList.toggle('plan-legend-open', _legendOpen);
    }

    const mkRow = (v, cls) => {
      const item = document.createElement('span');
      item.className = 'plan-legend-item' + (cls ? ' ' + cls : '');
      if (v.description) item.title = v.description;
      const chip = document.createElement('span');
      styleVersionEl(chip, 'tag', v.token);
      if (cls) chip.classList.add('plan-legend-past-chip');
      chip.textContent = PlanOrder.tokenLabel(v.token);
      item.appendChild(chip);
      const title = document.createElement('span');
      title.className = 'plan-legend-title';
      title.textContent = v.title || '';
      item.appendChild(title);
      if (_legendOpen && v.description) {
        const desc = document.createElement('span');
        desc.className = 'plan-legend-desc';
        desc.textContent = v.description;
        item.appendChild(desc);
      }
      return item;
    };

    if (_legendEarlier) past.forEach(v => el.appendChild(mkRow(v, 'plan-legend-past')));
    rows.forEach(v => el.appendChild(mkRow(v)));
  }

  // Filter bar built from the canonical version order: All, one button per
  // version (positional colour class), then unset. Replaces any static buttons
  // in the page shell so the controls always match the roadmap.
  function buildFilterBar() {
    const bar = document.getElementById('filter-bar');
    if (!bar) return;
    bar.innerHTML = '';
    const label = document.createElement('span');
    label.textContent = 'Filter:';
    bar.appendChild(label);
    const mk = (filter, text, cls) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'filter-btn' + (cls ? ' ' + cls : '');
      b.dataset.filter = filter;
      b.textContent = text;
      b.addEventListener('click', () => filterItems(filter));
      bar.appendChild(b);
      return b;
    };
    mk('all', 'All', '').classList.toggle('active', _activeFilter === 'all');
    _versionOrder.forEach(token => {
      const b = mk(token, PlanOrder.tokenLabel(token), '');
      styleVersionEl(b, 'filter-btn', token);   // overwrites className → set state after
      b.dataset.filter = token;
      if (token === _activeFilter) b.classList.add('active');
    });
    // Last button = the 'No stage' filter. Labelled with its TOKEN, like every
    // other button here, so the legend row above decodes both alike.
    mk(PlanOrder.UNSET.token, PlanOrder.tokenLabel(PlanOrder.UNSET.token), 'unset')
      .classList.toggle('active', _activeFilter === PlanOrder.UNSET.token);
  }

  function filterItems(status) {
    if (status !== 'all' && status === _activeFilter) status = 'all';
    _activeFilter = status;
    document.querySelectorAll('.filter-btn').forEach(b => b.classList.toggle('active', b.dataset.filter === status));
    document.querySelectorAll('li[data-status]').forEach(li => {
      li.classList.toggle('hidden', status !== 'all' && li.dataset.status !== status);
    });
    updateCounts();
  }

  // ---- Drag (the shelf's drag-order.js, since 2026-10-24) ----
  // Every list that holds rows, and every list the host names as a drop
  // target (`dropTargetSelector`, empty ones included), is one drag group:
  // a row goes anywhere among them, as it could before. Only in edit mode.
  function addHandle(li) {
    if (!DragOrder) { _mods.then(() => addHandle(li)); return; }
    const old = li.querySelector(':scope > .drag-handle');
    if (old) old.remove();
    li.prepend(DragOrder.dragHandle());
    wireDrag(li.parentNode);
    queueWireTargets();
  }

  function wireDrag(ul) {
    if (!ul || ul.tagName !== 'UL' || !DragOrder) return;
    DragOrder.dragOrder(ul, { group: 'plan', items: 'li', always: false,
                              enabled: isEditing, onDrop: afterDrop });
  }

  let _wireQueued = false;
  function queueWireTargets() {
    if (_wireQueued) return;
    _wireQueued = true;
    queueMicrotask(() => {
      _wireQueued = false;
      document.querySelectorAll(_hooks.dropTargetSelector).forEach(wireDrag);
    });
  }

  function afterDrop() {
    document.querySelectorAll('section li').forEach(li => { addControls(li); wrapLiText(li); });
    renumberLis();
    applyEditables();
    edited();
  }

  // ---- Item controls ----
  function addControls(li) {
    const old = li.querySelector(':scope > .li-controls');
    if (old) old.remove();
    const ctrl = document.createElement('span');
    ctrl.className = 'li-controls';
    ctrl.setAttribute('contenteditable', 'false');
    // No ↑ ↓ since 2026-10-24: the grip drags (drag-order.js).
    ctrl.innerHTML =
      '<button class="li-btn" title="Add below" onclick="window._appPlan.addBelow(this)">＋</button>' +
      '<button class="li-btn del" title="Delete" onclick="window._appPlan.deleteLi(this)">✕</button>';
    li.appendChild(ctrl);
  }

  function moveLi(btn, dir) {
    const li = btn.closest('li');
    const sib = dir === -1 ? li.previousElementSibling : li.nextElementSibling;
    if (!sib) return;
    dir === -1 ? li.parentNode.insertBefore(li, sib) : li.parentNode.insertBefore(sib, li);
    renumberLis();
  }

  function addBelow(btn) {
    const li = btn.closest('li');
    const newLi = markEntry(document.createElement('li'));
    newLi.dataset.status = PlanOrder.UNSET.token;
    li.parentNode.insertBefore(newLi, li.nextSibling);
    addHandle(newLi);
    const tag = document.createElement('span');
    tag.className = 'tag unset';
    tag.textContent = PlanOrder.tokenLabel(PlanOrder.UNSET.token);
    tag.addEventListener('click', (e) => toggleStatus(tag, e));
    newLi.querySelector('.drag-handle').after(tag);
    newLi.classList.add('plan-mini');   // the card every entry row wears
    setEntryId(newLi, null, true);
    const textSpan = document.createElement('span');
    textSpan.className = 'li-text';
    textSpan.appendChild(document.createTextNode(' '));
    newLi.appendChild(textSpan);
    if (isEditing()) makeEditable(textSpan);   // in its row: an entry's
    addControls(newLi);
    renumberLis();
    placeCaret(textSpan);
  }

  // The caret at the start of a new row's text: in its English line while
  // editing (`armRow`), else in the text itself.
  function placeCaret(textSpan) {
    const at = textSpan.querySelector(':scope > .li-en') || textSpan;
    const range = document.createRange();
    range.setStart(at.firstChild || at, 0);
    range.collapse(true);
    const sel = window.getSelection();
    sel.removeAllRanges();
    sel.addRange(range);
    if (at.isContentEditable) at.focus();
  }

  // Asked in the row's own controls, not a browser dialog (edit-mode.js
  // `confirmInline`, 2026-10-24).
  function deleteLi(btn) {
    const li = btn.closest('li');
    const ctrl = btn.closest('.li-controls');
    const gone = () => { li.remove(); renumberLis(); edited(); };
    if (!EditMode) { if (confirm('Delete this item?')) gone(); return; }
    EditMode.confirmInline(ctrl, 'Delete?', { onYes: gone,
                                              onNo: () => addControls(li) });
  }

  function addItemToSection(ul) {
    const newLi = markEntry(document.createElement('li'));
    newLi.dataset.status = PlanOrder.UNSET.token;
    ul.appendChild(newLi);
    addHandle(newLi);
    const tag = document.createElement('span');
    tag.className = 'tag unset';
    tag.textContent = PlanOrder.tokenLabel(PlanOrder.UNSET.token);
    tag.addEventListener('click', (e) => toggleStatus(tag, e));
    newLi.querySelector('.drag-handle').after(tag);
    newLi.classList.add('plan-mini');   // the card every entry row wears
    setEntryId(newLi, null, true);
    const textSpan = document.createElement('span');
    textSpan.className = 'li-text';
    textSpan.appendChild(document.createTextNode(' '));
    newLi.appendChild(textSpan);
    if (isEditing()) makeEditable(textSpan);   // in its row: an entry's
    addControls(newLi);
    renumberLis();
    placeCaret(textSpan);
  }

  function addSectionControls() {
    document.querySelectorAll('.add-item-row').forEach(el => el.remove());
    document.querySelectorAll('section ul').forEach(ul => {
      const row = document.createElement('div');
      row.className = 'add-item-row';
      const btn = document.createElement('button');
      btn.className = 'add-item-btn';
      addItemLabel(btn);
      btn.onclick = () => addItemToSection(ul);
      row.appendChild(btn);
      ul.after(row);
    });
    addHeadingFolds();
  }

  function wrapLiText(li) {
    if (li.querySelector(':scope > .li-text')) return;
    const skip = new Set([
      ...li.querySelectorAll(':scope > .drag-handle, :scope > .tag, :scope > .li-controls, :scope > .num')
    ]);
    const nodes = [...li.childNodes].filter(n => !skip.has(n));
    if (!nodes.length) return;
    const span = document.createElement('span');
    span.className = 'li-text';
    li.insertBefore(span, nodes[0]);
    nodes.forEach(n => span.appendChild(n));
  }

  // ---- Edit mode ----
  // The shelf's edit-mode.js since 2026-10-24: a row's text and the
  // headings are edited in place with its one behaviour and look (Enter or
  // leaving commits, Esc puts it back; `editableRegion`); each commit is an
  // edit (`edited`).
  // A ROW IS A PAIR IN ONE BOX, the shelf's (edit-mode.js `editablePair`,
  // user decisions 2026-12-13: every page edits an English/Chinese pair
  // as this page edits a row — "make sure all pages are SSOT"): its
  // English and its 中文 are a line each in the row's box (`armRow`), so a
  // row with no Chinese has an empty line for it, greyed "中文" while the
  // box is typed in. Until then the row was one region holding both, and
  // a Chinese line could not be started here. Only an ENTRY's row is a
  // pair (`isEntryRow`): a note under one (the site map's Privacy-spec
  // lines) saves no Chinese, so it stays one region, offered no line it
  // could not keep.
  const EDITABLE = 'section .li-text, section h3, section h4, section h5, section h6';
  function makeEditable(el) {
    if (!EditMode) { el.setAttribute('contenteditable', 'true'); return; }
    if (el.classList.contains('li-text') && el.parentElement
        && isEntryRow(el.parentElement)) {
      armRow(el);
      return;
    }
    EditMode.editableRegion(el, { onCommit: () => edited() });
  }

  // A row's text as two lines in its box: the English — its words and
  // links, gathered into a line of their own (`.li-en`) while editing —
  // and its `.zh`, made empty when it has none. An optional `.li-title`
  // keeps a box of its own. An armed row is left as it is.
  function armRow(liText) {
    if (liText.querySelector(':scope > .li-en')) return;
    const title = liText.querySelector(':scope > .li-title');
    let zh = liText.querySelector(':scope > .zh');
    const en = document.createElement('span');
    en.className = 'li-en';
    [...liText.childNodes].filter(n => n !== title && n !== zh)
      .forEach(n => en.appendChild(n));
    // Blank (a new row's lone space, there for a caret) is empty, so the
    // line shows its name as an empty half does.
    if (!en.textContent.trim()) en.textContent = '';
    if (title) title.after(en);
    else liText.prepend(en);
    if (!zh) {
      zh = document.createElement('span');
      zh.className = 'zh';
      liText.appendChild(zh);
    }
    [en.dataset.placeholder, zh.dataset.placeholder] = EditMode.pairNames();
    for (const line of title ? [title, en, zh] : [en, zh]) {
      EditMode.editableRegion(line, { onCommit: () => edited() });
    }
    EditMode.editablePair(liText, en, zh);
  }

  // Edit mode left: the English back as the row's own text, an empty 中文
  // dropped (a row draws none, renderLeafItem), and the box undone — so
  // the row is as it was drawn, and a save reads it as before.
  function disarmRow(liText) {
    const en = liText.querySelector(':scope > .li-en');
    if (en) en.replaceWith(...en.childNodes);
    const zh = liText.querySelector(':scope > .zh');
    if (zh && !zh.textContent.trim()) zh.remove();
    else if (zh) delete zh.dataset.placeholder;
    EditMode.stopEditing(liText);
  }

  function applyEditables() {
    document.querySelectorAll(EDITABLE).forEach(makeEditable);
  }

  function removeEditables() {
    if (EditMode) {
      document.querySelectorAll('section .li-text.inline-edit-pair')
        .forEach(disarmRow);
    }
    document.querySelectorAll('[contenteditable]').forEach(el => {
      if (EditMode) EditMode.stopEditing(el);
      else el.removeAttribute('contenteditable');
    });
  }

  // One edit made to the plan, counted for the draft's Save button.
  function edited() {
    if (EditMode) EditMode.noteChange();
  }

  // The page's ✏ Edit (its markup calls this on click): edit-mode.js's
  // switch, so the mode is `.container.editing` and the button reads as it
  // does on every page — and its draft: the page's #save-btn becomes 💾
  // Save (n changes), and ✏ with changes made asks before discarding them.
  let _setEditing = null;
  function toggleEdit() {
    if (!EditMode) { _mods.then(toggleEdit); return; }
    if (!_setEditing) {
      _setEditing = EditMode.editToggle(document.getElementById('edit-btn'),
        { listen: false, onChange: onEditMode,
          draft: { save: () => _hooks.save(), discard: () => _hooks.discard(),
                   saveKey: _hooks.saveKey } });
    }
    _setEditing.toggle();
  }

  function onEditMode(on) {
    on ? applyEditables() : removeEditables();
  }

  // ---- Save-path extraction ----
  // Entries whose text was cleared in the browser. Collected here rather than
  // returned, because extraction happens per-<ul> and the report is per-save.
  let _extractWarnings = [];
  const _ROW_KEYS = new Set(['uuid', 'added', 'stage', 'status', 'agent',
    'summary_en', 'summary_zh', 'text', 'zh', 'title_en', 'title_zh',
    'detail_en', 'detail_zh']);
  function beginExtract() { _extractWarnings = []; }

  // Entries keyed to a page the STRUCTURE does not contain never render, so
  // the DOM cannot hand them back, and a Save rebuilt from the DOM drops them
  // without a word. Found 2026-08-25 by round-tripping site-entries.yaml: 61
  // leaves went in and 60 came out. The missing one hung off `page-synesthesia`,
  // an id no section in site-structure.yaml declares — so it had been invisible
  // and one Save away from gone since whenever that page was renamed or
  // dropped. Pre-dated the extractor being shared; caught only because the
  // round-trip was checked rather than assumed.
  //
  // Carried forward verbatim rather than repaired: an orphaned key is a real
  // question (was the page renamed, or the entry stranded?) and silently
  // re-homing it would be a second guess on top of the first. `plan_data_check`
  // is where orphans get reported; this just refuses to be the thing that
  // deletes them. Pass the doc AS LOADED — before any in-place mutation the
  // page does for rendering, or the legacy keys go back into the file.
  function carryForwardUnrendered(extracted, loaded) {
    Object.keys(loaded || {}).forEach(k => {
      if (!(k in extracted)) extracted[k] = loaded[k];
    });
    return extracted;
  }
  function extractWarnings() { return _extractWarnings.slice(); }

  // An li's visible number ('C.2.') for the warning, falling back to its
  // position — the entry has no text left to name it by, which is the point.
  function _liLabel(li) {
    const num = li.querySelector(':scope > .num');
    if (num && num.textContent.trim()) return num.textContent.trim();
    const sibs = li.parentNode ? [...li.parentNode.children] : [li];
    return 'item ' + (sibs.indexOf(li) + 1);
  }

  // Text of `el`, minus the nodes in `skip` and any nested .zh / .li-title.
  function _textExcept(el, skip) {
    let text = '';
    el.childNodes.forEach(n => {
      if (skip.indexOf(n) !== -1) return;
      if (n.nodeType === Node.TEXT_NODE) { text += n.textContent; return; }
      if (n.nodeType === Node.ELEMENT_NODE &&
          !n.classList.contains('zh') && !n.classList.contains('li-title')) {
        text += n.textContent;
      }
    });
    return text.trim();
  }

  // ONE extractor for both page styles (unified 2026-08-25). Before that each
  // had its own, and each dropped what the other kept: the site map's ignored
  // detail_en/detail_zh entirely, so a Save there would have silently deleted
  // any long body; the plan pages' ignored title_en/title_zh, which the site
  // map both reads and writes. Neither had bitten yet — no plan used `title`,
  // and only Origin's used `detail` — which is exactly what a latent
  // divergence looks like right up until it costs you a file.
  //
  // EMPTY ENTRIES ARE KEPT, not dropped (user decision 2026-08-25). An entry
  // whose text you cleared stays in the file and is named in the save report.
  // A row that silently disappears is the worse failure, and this path has
  // form: it once round-tripped every entry to an empty string (see AUTHORED
  // FIELD NAMES in plan-renderer.js). Deleting is what the ✕ button is for.
  function extractItemsFromUl(ul) {
    const items = [];
    ul.querySelectorAll(':scope > li').forEach(li => {
      const item = {};
      // The uuid first, so it heads the entry in the file (entry_ids).
      if (li.dataset.uuid) item[EntryIds.KEY] = li.dataset.uuid;
      if (li.dataset.added) item[EntryIds.ADDED] = li.dataset.added;
      // `unset` is this module's name for a MISSING stage, never an authored
      // value: an entry with no stage saves with no `stage:` key, exactly as
      // it was written. Every li carries dataset.status (renderLeafItem tags
      // the stage-less ones), so without this guard a Save would stamp
      // `stage: unset` across every untagged entry in the file.
      if (li.dataset.status && !PlanOrder.isUnset(li.dataset.status)) {
        item.stage = li.dataset.status;
      }
      // The agent axis, under the same absence rule and for the same reason:
      // `unset` is this module's name for a missing key, so an entry that is
      // not an overnight candidate saves with no `agent:` at all — which is
      // the whole vocabulary now, and a Save must never stamp a key across
      // every leaf that simply is not one. Written second so the file's key
      // order matches the registry's field order (stage, agent, summary, …).
      if (li.dataset.agent && li.dataset.agent !== AGENT_UNSET) {
        item.agent = li.dataset.agent;
      }
      const textEl = li.querySelector(':scope > .li-text');
      if (textEl) {
        // DIRECT children only: an optional .li-title carries its own .zh, and
        // a descendant lookup would take that for the summary's.
        const titleEl = textEl.querySelector(':scope > .li-title');
        const zhEl = textEl.querySelector(':scope > .zh');
        item.summary_en = _textExcept(textEl, [zhEl, titleEl]);
        if (zhEl && zhEl.textContent.trim()) item.summary_zh = zhEl.textContent.trim();
        if (titleEl) {
          const tzh = titleEl.querySelector('.zh');
          const ten = _textExcept(titleEl, [tzh]);
          if (ten) item.title_en = ten;
          if (tzh && tzh.textContent.trim()) item.title_zh = tzh.textContent.trim();
        }
      }
      // detail_en/zh round-trip from their rendered (view-only) divs, so an
      // in-browser edit + save never drops a leaf's long-form body.
      const det = li.querySelector(':scope > details.li-detail');
      if (det) {
        const dEn = det.querySelector('.detail-en');
        const dZh = det.querySelector('.detail-zh');
        if (dEn) item.detail_en = dEn.textContent;
        if (dZh) item.detail_zh = dZh.textContent;
      }
      // Keys the row does not show come back from the entry it was drawn
      // from, so a save keeps them (2026-10-24). The ones this function
      // writes — and their legacy names — are its own.
      const orig = li.__planItem;
      if (orig) {
        Object.keys(orig).forEach(k => {
          if (!(k in item) && !_ROW_KEYS.has(k)) item[k] = orig[k];
        });
      }
      if (item.summary_en === undefined) return;   // not an entry row at all
      if (!item.summary_en && !item.summary_zh) _extractWarnings.push(_liLabel(li));
      items.push(item);
    });
    return items;
  }

  function downloadFile(name, content, type) {
    const blob = new Blob([content], { type });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  // ---- Zh line-break logic ----
  function updateZhBreaks() {
    document.querySelectorAll('.li-text').forEach(liText => {
      const zh = liText.querySelector('.zh');
      if (!zh) return;
      zh.style.display = '';
      zh.style.marginLeft = '';
      zh.style.marginTop = '';
      zh.style.display = 'none';
      const engHeight = liText.getBoundingClientRect().height;
      zh.style.display = '';
      const lineHeight = parseFloat(getComputedStyle(liText).lineHeight) || 24;
      if (engHeight > lineHeight * 1.5) {
        zh.style.display = 'block';
        zh.style.marginLeft = '0';
        zh.style.marginTop = '0.1rem';
      }
    });
  }

  // ---- Folding: every heading level has a chevron ----
  // A chevron hangs in the margin left of every section and page heading
  // and folds what is under it (user decisions 2026-10-30: first the
  // sections, whose "▾ Hide tasks" line it replaced, then every level).
  // The buttons hold no text — the glyph is docs.css's — because the save
  // path reads a heading's textContent back as its title.
  //
  // A SECTION (<h2>) folds its <details>: the <summary> stays, hidden by
  // docs.css, so find-in-page still opens a closed section.
  // A PAGE HEADING (<h3>–<h6>) has no box of its own: a section's headings,
  // descriptions and lists are flat siblings, which the save and drag code
  // walk as such. So a folded heading (`data-folded`) hides the siblings
  // after it down to the next heading of its level or higher, with
  // `hidden="until-found"` — find-in-page reveals a match, and `beforematch`
  // unfolds the headings above it.
  //
  // ONE delegated click listener, not one per button: editing a heading and
  // pressing Escape puts its saved innerHTML back, button included, but no
  // listener with it.
  const FOLD_MARK = 'data-fold-hidden';

  function chevron() {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'section-chevron';
    btn.setAttribute('contenteditable', 'false');
    return btn;
  }

  function syncChevron(btn, open) {
    if (!btn) return;
    btn.setAttribute('aria-expanded', String(open));
    btn.setAttribute('aria-label', open ? 'Hide tasks' : 'Show tasks');
    btn.title = btn.getAttribute('aria-label');
  }

  // ---- An empty heading says so ----
  // AN EMPTY SECTION SHOWS ITS HEADING AND THE ONE HINT (user decision
  // 2026-12-04, controls.js EMPTY_HINT). The plan pages took it on
  // 2026-12-13, when every page in sections took the plan look and the
  // plan pages took this one thing from the others. A heading with no
  // entries anywhere beneath it holds "Nothing here yet." in grey
  // (docs.css .empty-hint); one with sub-headings leaves it to them. Only
  // for no entries — never for entries the stage filter hides, which are
  // still there ("yet" would be wrong).
  // A hint sits before EVERY list that belongs to a heading of its own,
  // and docs.css shows it only while that list is empty — so a list
  // emptied by a drag in edit mode says so at once, and one that gains
  // an entry stops, with no redraw. The save path reads lists and
  // headings only, so a hint is never saved.
  const hintLevel = el => {
    const m = /^H([2-6])$/.exec(el.tagName);
    return m ? +m[1] : 0;
  };
  function markEmpty(root = document) {
    const words = Controls ? Controls.EMPTY_HINT : 'Nothing here yet.';
    const hint = () => {
      const p = document.createElement('p');
      p.className = 'empty-hint';
      p.dataset.planEmpty = '';
      p.textContent = words;
      return p;
    };
    root.querySelectorAll('.empty-hint[data-plan-empty]')
      .forEach(p => p.remove());
    root.querySelectorAll('section > details.section-collapse')
      .forEach(box => {
        const kids = Array.from(box.children);
        if (!kids.some(k => k.tagName === 'UL' || hintLevel(k))) {
          box.appendChild(hint());       // a section with nothing in it
          return;
        }
        let owner = 2;                   // the section's own h2
        kids.forEach((k, i) => {
          const lv = hintLevel(k);
          if (lv) { owner = lv; return; }
          if (k.tagName !== 'UL') return;
          // The next heading: a deeper one is this heading's own child, so
          // this heading's entries are those below it, and it says nothing.
          const next = kids.slice(i + 1).find(n => hintLevel(n));
          if (next && hintLevel(next) > owner) return;
          k.before(hint());
        });
      });
  }

  function sectionCollapse(h2) {
    const details = document.createElement('details');
    details.className = 'section-collapse';
    details.open = true;
    details.appendChild(document.createElement('summary'));
    const btn = chevron();
    details.addEventListener('toggle', () => syncChevron(
      h2.querySelector(':scope > .section-chevron'), details.open));
    syncChevron(btn, true);
    h2.prepend(btn);
    return details;
  }

  const headLevel = el => {
    const m = /^H([3-6])$/.exec(el.tagName);
    return m ? +m[1] : 0;
  };

  function setFoldHidden(el, on) {
    if (on && !el.hasAttribute('hidden')) {
      el.setAttribute('hidden', 'until-found');
      el.setAttribute(FOLD_MARK, '');
    } else if (!on && el.hasAttribute(FOLD_MARK)) {
      el.removeAttribute('hidden');
      el.removeAttribute(FOLD_MARK);
    }
  }

  // Hide and show a section's body to match its headings' folds.
  function refold(box) {
    const open = [];                       // [{lv, folded}] of the headings in scope
    for (const el of box.children) {
      if (el.tagName === 'SUMMARY') continue;
      const lv = headLevel(el);
      if (lv) while (open.length && open[open.length - 1].lv >= lv) open.pop();
      setFoldHidden(el, open.some(o => o.folded));
      if (lv) {
        const folded = el.hasAttribute('data-folded');
        open.push({ lv, folded });
        syncChevron(el.querySelector(':scope > .section-chevron'), !folded);
      }
    }
  }

  // Give every page heading its chevron (idempotent), then apply the folds.
  // Each renderer calls it after drawing; edit mode's controls call it too,
  // since they add rows.
  function addHeadingFolds() {
    document.querySelectorAll('.section-collapse').forEach(box => {
      for (const el of box.children) {
        if (headLevel(el) && !el.querySelector(':scope > .section-chevron'))
          el.prepend(chevron());
      }
      refold(box);
    });
    syncFoldAll();
  }

  document.addEventListener('click', e => {
    const btn = e.target.closest && e.target.closest('.section-chevron');
    if (!btn) return;
    e.preventDefault();
    e.stopPropagation();
    const head = btn.parentElement;
    if (head.tagName === 'H2') {
      const details = head.parentElement
        .querySelector(':scope > .section-collapse');
      if (details) details.open = !details.open;
      return;
    }
    head.toggleAttribute('data-folded');
    refold(head.parentElement);
    syncFoldAll();
  }, true);

  // ---- Expand all ----
  // THE PAGE'S ONE EXPAND ALL (controls.js, THE EXPAND ALL BUTTON; user
  // decision 2026-12-14), in the controls row after ✏️ Edit (plan_page
  // `CONTROLS_LINE`): it opens or shuts every fold in the tab on screen
  // — Plan or Links — the sections, their sub-headings, and the
  // Contents' own sub-lists. From 2026-12-13 until then each tab kept
  // one in its Contents' corner; before that the corner held a grey
  // word (`tocToggleAll`, below, kept for a page drawn before), which
  // opened the Contents' sub-lists and nothing on the page. A
  // sub-heading folds by `data-folded` (above), so it is handed as a
  // stand-in with an `open` to read and set; its chevron's click resyncs.
  let syncFoldAll = () => {};
  function tabFolds(root) {
    const out = [...root.querySelectorAll(
      'details.section-collapse, .toc details')];
    root.querySelectorAll('.section-collapse > :is(h3, h4, h5, h6)')
      .forEach(h => {
        if (!h.querySelector(':scope > .section-chevron')) return;
        out.push({
          get open() { return !h.hasAttribute('data-folded'); },
          set open(v) {
            h.toggleAttribute('data-folded', !v);
            refold(h.parentElement);
          },
        });
      });
    return out;
  }
  // The tab on screen: the first panel not hidden, or — a page without
  // tabs (the website's site map) — the whole page.
  const PANELS = ['plan-panel', 'links-panel'];
  function shownTab() {
    const shown = PANELS.map(id => document.getElementById(id))
      .find(p => p && !p.hidden);
    return shown || document;
  }
  function wireFoldAllButton() {
    // A page drawn before the move keeps its button in the Contents.
    const btn = document.getElementById('fold-all')
      || document.querySelector('.toc-header .fold-all');
    if (!btn) return;
    syncFoldAll = Controls.wireFoldAll(btn, () => tabFolds(shownTab()));
    syncFoldAll();
    // Switching tabs changes which folds it reads, so which word is right.
    const watch = new MutationObserver(() => syncFoldAll());
    PANELS.forEach(id => {
      const p = document.getElementById(id);
      if (p) watch.observe(p, { attributes: true,
                                attributeFilter: ['hidden'] });
    });
  }

  // Find-in-page found a match in a fold: unfold every heading above it.
  document.addEventListener('beforematch', e => {
    let el = e.target;
    while (el && !(el.parentElement &&
                   el.parentElement.classList.contains('section-collapse')))
      el = el.parentElement;
    if (!el) return;
    let below = headLevel(el) || 7;
    for (let p = el.previousElementSibling; p; p = p.previousElementSibling) {
      const lv = headLevel(p);
      if (lv && lv < below) { p.removeAttribute('data-folded'); below = lv; }
    }
    refold(el.parentElement);
    syncFoldAll();
  });

  // ---- TOC search + toggle ----
  function onTocSearch(query) {
    const q = (query || '').trim().toLowerCase();
    // The Plan tab's own contents: the Links tab searches its own.
    const root = document.getElementById('plan-panel') || document;
    const items = root.querySelectorAll('.toc li');
    items.forEach(li => {
      if (!q) { li.classList.remove('search-hidden'); return; }
      const text = li.textContent.toLowerCase();
      li.classList.toggle('search-hidden', !text.includes(q));
    });
    if (q) {
      root.querySelectorAll('.toc details').forEach(d => {
        if (d.querySelector(':scope li:not(.search-hidden)')) d.open = true;
      });
    }
  }

  // The Contents' own grey word, before every page's one Expand all took
  // its place (above, 2026-12-14): only a page drawn before that day — or
  // the website's test page — still calls it.
  function tocToggleAll() {
    const details = document.querySelectorAll('.toc details');
    const anyClosed = Array.from(details).some(d => !d.open);
    details.forEach(d => { d.open = anyClosed; });
    const btn = document.getElementById('toc-toggle-btn');
    if (btn) btn.textContent = anyClosed ? 'Collapse all' : 'Expand all';
  }


  // ---- Refresh in place ----
  // A plan page redraws itself when one of its files changed while it sat in
  // another tab (user decision 2026-12-10: "should refresh in place"). Checked
  // when the tab comes back to the front, not polled: that is the moment you
  // look, and a hidden tab costs nothing. `urls` is a function (sync or
  // async) giving the files to compare; `reload` the page's own load-and-draw
  // (async). Never while editing: a redraw would throw the draft away. The
  // scroll position survives the redraw.
  function watchFiles(urls, reload) {
    let last = null, busy = false;
    const snapshot = async () => {
      const list = await urls();
      const texts = await Promise.all(list.map(u =>
        fetch(u, { cache: 'no-store' })
          .then(r => (r.ok ? r.text() : ''), () => null)));
      // A failed read (server restarting) is not a change: skip this round.
      return texts.includes(null) ? null : texts.join('\u0000');
    };
    const check = async () => {
      if (busy || document.hidden || isEditing()) return;
      busy = true;
      try {
        const now = await snapshot();
        if (now === null) return;
        if (last !== null && now !== last && !isEditing()) {
          const x = window.scrollX, y = window.scrollY;
          await reload();
          window.scrollTo(x, y);
        }
        last = now;
      } finally { busy = false; }
    };
    check();
    document.addEventListener('visibilitychange', check);
    window.addEventListener('focus', check);
  }

  // ---- Public surface ----
  window.PlanChrome = {
    watchFiles,
    configure, setLegend, legend, setVersionOrder, versionOrder, versionColor,
    activeFilter, beginExtract, extractWarnings, carryForwardUnrendered,
    selectedRow, clearSelection, sectionCollapse, addHeadingFolds, markEmpty,
    syncFoldAll: () => syncFoldAll(),
    styleVersionEl, buildTocOl, slugify, appendAddRow, escHtml,
    appendLinkedText, renumberLis, updateCounts, setLiNum, isEditing, sortList,
    toggleStatus, legendRows, buildLegend, buildFilterBar,
    AGENT_UNSET, styleAgentEl, toggleAgent,
    leafStatus, leafText, leafZh, renderLeafItem, appendDetail, entryHash, revealFromHash,
    markEntry, isEntryRow, checkNumbering, setEntryId,
    filterItems, addHandle,
    addControls, moveLi, addBelow, deleteLi, addItemToSection,
    addSectionControls, wrapLiText, applyEditables, removeEditables,
    toggleEdit, extractItemsFromUl, downloadFile, updateZhBreaks,
    onTocSearch, tocToggleAll
  };

  // Handlers the page shells call from inline onclick / oninput attributes, and
  // the per-item buttons addControls wires up. Attached here rather than by each
  // host, so a page gets them simply by loading this file.
  window._appPlan = { moveLi, addBelow, deleteLi };
  window.toggleEdit = toggleEdit;
  window.filterItems = filterItems;
  window.onTocSearch = onTocSearch;
  window.tocToggleAll = tocToggleAll;

  // Chinese lines wrap differently at different widths; re-measure on resize.
  let _zhResizeTimer;
  window.addEventListener('resize', () => {
    if (!_hooks.zhBreaks) return;
    clearTimeout(_zhResizeTimer);
    _zhResizeTimer = setTimeout(updateZhBreaks, 120);
  });
})();
