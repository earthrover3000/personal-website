// Stats-page behaviours, shared by the website's /site-stats (网站统计) and
// the console app-stats pages (应用统计). Pairs with styles/stats.css.
//
// Two independent behaviours:
//   1. Click-to-sort on the first .stats-table (columns discovered from the
//      markup — no hardcoded column map, so tables with different column
//      sets work unchanged).
//   2. Live time refresh: "From today" cells, the "Last updated" head line,
//      and the line-history chart's time axis all track the moment the page
//      LOADED, not the moment the build ran.
//
// The two meet in one place: a table row carrying data-series is a click
// target for the chart, which then draws that project's history alone (see
// "One project at a time" below).

// A live stats page (source_stats.page) swaps its baked copy for a fresh
// render with document.write, which keeps this window — and a module runs
// once per window. Wait until the swap has settled, so the widgets below
// bind to the document that stays on screen, not the one thrown away.
// Pages without the swap set no promise and start at once — synchronously,
// which the roadmap needs: it loads this as a classic script that must run
// where it stands (source_stats.page `widget_module`), so no top-level await.
function whenSettled(start) {
  if (window.statsPageSettled) window.statsPageSettled.then(start);
  else start();
}

// ── Line colours ─────────────────────────────────────────────────────────
// THE LIST AND THE RULE ARE series-colours.js's (user decisions
// 2026-12-04: a Glasbey sequence clear of the Total's blue, handed out by
// size, biggest first), which source_stats/series_colours.py reads too.
// One page, one colour per part: a page with two charts (Workshop Stats'
// lines and size) keeps the first chart's choices and only fills in keys
// the first did not have.
const _pageSeriesColours = {};
// Loaded with the charts (below): this file is also a classic script on
// the site roadmap, so it may not `import` at the top.
let assignSeriesColours = null;
// The event-marks engine, loaded with the colours so a chart's year is
// placed before it draws (below): null until then, or when unreachable.
let yearMarks = null;
// Which years there are and the ‹ › switch (year-window.js), loaded with it.
let yearWindow = null;
// The pills in the page's address (view-address.js), loaded with them.
let viewAddress = null;
function lineColours(expanded) {
  const series = {};
  for (const k of Object.keys(expanded)) series[k] = expanded[k].total;
  // Without the module (never expected) every line wears the accent.
  if (!assignSeriesColours) return {};
  const out = assignSeriesColours(series, _pageSeriesColours);
  for (const [k, c] of Object.entries(out)) {
    if (!_pageSeriesColours[k]) _pageSeriesColours[k] = c;
  }
  return out;
}
// The totals line's word on every chart (user decisions 2026-11-29: the
// readout says Total on every page; `All projects` until then), where a
// page names it no other way.
const TOTAL_LABEL = 'Total';

// Click-to-sort table headers. Default order is what the server renders, so
// crawlers + JS-disabled browsers see the canonical sort. JS only affects
// the order; the data is already in the DOM.
whenSettled(function () {
  const table = document.querySelector('.stats-table');
  if (!table) return;
  const tbody = table.querySelector('tbody');
  const thead = table.querySelector('thead');
  if (!tbody || !thead) return;
  const headers = thead.querySelectorAll('th[data-sort]');

  // Column index + value type are discovered from the markup itself:
  //   index — the header's own cell position;
  //   type  — data-bytes on a cell ⇒ byte count; a .touched-date span ⇒
  //           date triplet; a .num header ⇒ numeric text; else plain text.
  const COL_IDX = {};
  const COL_KIND = {};
  headers.forEach(h => {
    const col = h.dataset.sort;
    COL_IDX[col] = h.cellIndex;
    COL_KIND[col] = h.classList.contains('num') ? 'num' : 'text';
  });
  for (const r of tbody.children) {
    if (r.classList.contains('section-bar') || r.classList.contains('nofold')) continue;
    for (const col of Object.keys(COL_IDX)) {
      const td = r.children[COL_IDX[col]];
      if (!td) continue;
      if (td.dataset && td.dataset.bytes !== undefined) COL_KIND[col] = 'bytes';
      else if (td.querySelector && td.querySelector('.touched-date')) COL_KIND[col] = 'date';
    }
    break; // one data row is enough to sniff cell kinds
  }

  // Natural first-click direction: dates read as a forward timeline (asc),
  // numbers lead with the heaviest (desc), text alphabetically (asc).
  // A header can override via data-natural-dir ("asc"/"desc") — e.g. the
  // site's "Last touched" column wants recency-leading desc.
  function naturalDir(col) {
    const th = thead.querySelector('th[data-sort="' + col + '"]');
    if (th && th.dataset.naturalDir) return th.dataset.naturalDir;
    const kind = COL_KIND[col];
    if (kind === 'num' || kind === 'bytes') return 'desc';
    return 'asc';
  }

  // Initial sort state: the server-rendered order, declared on the table
  // (data-default-sort / data-default-dir); falls back to the first
  // sortable numeric column descending.
  // A table with no sortable headers (e.g. the roadmap's Site History, which
  // only wants the collapsible sections) has no default column — sorting then
  // no-ops while folding + time-refresh still run.
  const _firstSortable = Array.from(headers).find(h => h.classList.contains('num')) || headers[0];
  let current = {
    col: table.dataset.defaultSort || (_firstSortable ? _firstSortable.dataset.sort : null),
    dir: table.dataset.defaultDir || 'desc',
  };

  const groupToggle = document.getElementById('group-categories');
  // Snapshot the initial (correctly grouped) section structure ONCE, so
  // either layout can be rebuilt regardless of how rows get reordered by
  // later sorts or by flattening. Each entry: { bar, rows: [...], collapsed }.
  const sections = [];
  {
    let cur = null;
    for (const r of Array.from(tbody.children)) {
      if (r.classList.contains('section-bar')) { cur = { bar: r, rows: [], collapsed: false }; sections.push(cur); }
      else if (r.classList.contains('nofold')) { /* global marker (e.g. Today line) — never folds */ }
      else if (cur) cur.rows.push(r);
    }
  }
  // A plain list, no sections, that names its order: all its rows sort
  // together. An outline without sections names none: its rows stay in the
  // order the page gives them.
  const loose = !sections.length && table.dataset.defaultSort
    ? Array.from(tbody.children) : [];

  // ---- Collapsible sections + expand/collapse-all ----
  // Click a grey bar to fold/unfold its section. Fold state lives on the
  // section object and survives sorting (classes ride with the row
  // elements); it SUSPENDS while the table is flattened (group toggle off —
  // the bars are hidden, every row shows) and restores on re-grouping.
  // EXPAND ALL is every page's one button (controls.js, THE EXPAND ALL
  // BUTTON; user decision 2026-12-14), its words and its wiring the shelf's.
  // A page may draw it itself, from the first paint (the outline,
  // source_stats.outline): take that one up. Else it is made here, so every
  // stats page gets it without templating changes: into the .group-toggle
  // row when one exists, else into a fresh row above the table. Not at all
  // on a table with no sections (Workshop Stats' Parts): nothing there
  // folds. While the table is flattened nothing folds either, and the
  // button stays in its place, greyed (user decision 2026-12-07: "there
  // all the time"); it was hidden until 2026-12-14.
  const drawn = document.querySelector('.group-toggle > .fold-all');
  let syncFoldAll = () => {};

  function applyFolds() {
    const grouped = !groupToggle || groupToggle.checked;
    for (const s of sections) {
      s.bar.classList.toggle('collapsed', s.collapsed);
      for (const r of s.rows) r.classList.toggle('fold-hidden', grouped && s.collapsed);
    }
    syncFoldAll();
  }

  sections.forEach(s => {
    s.bar.addEventListener('click', () => {
      s.collapsed = !s.collapsed;
      applyFolds();
    });
  });

  // A section as the shelf's button reads a fold: open, or not. None
  // while flattened.
  const folds = () => ((!groupToggle || groupToggle.checked)
    ? sections.map(s => ({ get open() { return !s.collapsed; } })) : []);
  if (sections.length) {
    import('./controls.js').then((C) => {
      let btn = drawn;
      if (!btn) {
        btn = C.foldAllButton();
        btn.classList.add('small');
        let host = document.querySelector('.group-toggle');
        if (!host) {
          host = document.createElement('div');
          host.className = 'group-toggle';
          table.parentNode.insertBefore(host, table);
        }
        host.appendChild(btn);
      }
      syncFoldAll = C.wireFoldAll(btn, folds, { apply: (open) => {
        sections.forEach(s => { s.collapsed = !open; });
        applyFolds();
      } });
      syncFoldAll();
    }).catch((e) => console.error('stats-table.js: controls.js', e));
  }

  function cellText(td) {
    if (!td.querySelector('.cell-sub')) return td.textContent.trim();
    const copy = td.cloneNode(true);
    copy.querySelectorAll('.cell-sub').forEach(el => el.remove());
    return copy.textContent.trim();
  }

  function getKey(row, col) {
    const td = row.children[COL_IDX[col]];
    if (!td) return '';
    // A cell that names its own sort value (the outline's, whose figures
    // read on two scales at once: source_stats.outline).
    if (td.dataset && td.dataset.sortValue !== undefined) {
      return Number(td.dataset.sortValue);
    }
    const kind = COL_KIND[col];
    if (kind === 'bytes') return Number(td.dataset.bytes || 0);
    if (kind === 'num') {
      // '—' (em-dash) means "not applicable" — treat as 0 so projects
      // without that metric sort below those with it under desc, and at the
      // top under asc (which still reads as "lowest first").
      // A .cell-sub second line (Workshop Stats' footprint under Lines)
      // is not the cell's value: read the text around it.
      const txt = cellText(td);
      if (txt === '—' || txt === '') return 0;
      return parseFloat(txt.replace(/,/g, '')) || 0;
    }
    if (kind === 'date') {
      // Sort by underlying YYYY-MM-DD even when the toggle shows blocks,
      // so date- and block-view sort identically by chronology.
      // Em-dash means "not yet" — a future date — so we map it to a
      // high-sentinel string that lexically sorts after any YYYY-MM-DD
      // value. This makes ascending end with `—` and descending start
      // with `—` (not-yet = newest possible).
      const span = td.querySelector('.touched-date');
      const text = span ? span.textContent.trim() : '';
      if (text === '—' || text === '') return '￿';
      return text;
    }
    return cellText(td).toLowerCase();
  }

  // The empty grey cell: nothing is known, which is neither low nor high,
  // so its row goes last whichever way the column is sorted.
  const unknown = (row, col) => {
    const td = row.children[COL_IDX[col]];
    return !!td && td.classList.contains('cell-before')
      && td.dataset.sortValue === undefined;
  };

  function sortRows(col, dir) {
    const cmpFn = (a, b) => {
      const last = unknown(a, col) - unknown(b, col);
      if (last) return last;
      const ka = getKey(a, col);
      const kb = getKey(b, col);
      let cmp;
      if (typeof ka === 'number' && typeof kb === 'number') cmp = ka - kb;
      else cmp = ka < kb ? -1 : ka > kb ? 1 : 0;
      return dir === 'desc' ? -cmp : cmp;
    };
    // Grouped (default): sort data rows WITHIN each section; the
    // .section-bar pins to the top of its section and the aggregate
    // "Others" rollup (.agg) pins to the bottom, so a click on Lines
    // reorders each section without intermixing them. Only .agg is pinned —
    // NOT every .others row: the Libraries rows share the .others *style*
    // (muted/italic) but are real data and must sort like any other row.
    //
    // Flat (category toggle off): the grey section bars are hidden via CSS
    // and every entry sorts together across all sections. The aggregate
    // "Others" rollup (.agg) still sinks to the very bottom; the Total in
    // <tfoot> is untouched by sorting either way.
    const grouped = !groupToggle || groupToggle.checked;
    const out = [...loose].sort(cmpFn);
    if (grouped) {
      for (const s of sections) {
        out.push(s.bar);
        const agg = s.rows.filter(r => r.classList.contains('agg'));
        const data = s.rows.filter(r => !r.classList.contains('agg'));
        data.sort(cmpFn);
        out.push(...data, ...agg);
      }
    } else {
      const allRows = sections.flatMap(s => s.rows);
      const agg = allRows.filter(r => r.classList.contains('agg'));
      const data = allRows.filter(r => !r.classList.contains('agg'));
      data.sort(cmpFn);
      // Hidden section bars ride along (display:none) so toggling back to
      // grouped restores them in place; their order here is irrelevant.
      out.push(...sections.map(s => s.bar), ...data, ...agg);
    }
    out.forEach(r => tbody.appendChild(r));

    headers.forEach(h => h.classList.remove('sort-asc', 'sort-desc'));
    const active = thead.querySelector('th[data-sort="' + col + '"]');
    if (active) active.classList.add(dir === 'asc' ? 'sort-asc' : 'sort-desc');
    current = { col, dir };
  }

  headers.forEach(h => {
    h.addEventListener('click', () => {
      const col = h.dataset.sort;
      // Click active header → toggle direction. Click new header → start
      // with the column's natural direction (see naturalDir above).
      const dir = current.col === col
        ? (current.dir === 'desc' ? 'asc' : 'desc')
        : naturalDir(col);
      sortRows(col, dir);
    });
  });

  // Re-sort under the new scope whenever the grouping toggle flips, and
  // re-apply folds (suspended while flat, restored when grouped).
  if (groupToggle) {
    groupToggle.addEventListener('change', () => {
      sortRows(current.col, current.dir);
      applyFolds();
    });
  }

  // Initial state: render the indicator on the default sort column.
  if (current.col) sortRows(current.col, current.dir);
  applyFolds();

  // Freeze column widths at their first-load values so nothing reflows the
  // columns afterwards — folding a section (which removes its rows, and with
  // them whatever content was widest), re-sorting, or swapping the date view
  // all keep every column exactly where it loaded. Measure once with every
  // section expanded (the initial state), pin the measurements on the header
  // cells, then switch to fixed layout so content no longer drives sizing.
  // A table with nothing to fold or sort has nothing to reflow it, and is
  // left free: Workshop Stats' Parts hides one group of columns at load
  // and shows it later, which a freeze would pin at zero width.
  // Nor the outline (source_stats.outline): its switches show and hide
  // whole groups of columns, which a freeze would pin at zero.
  if ((sections.length || headers.length)
      && !table.classList.contains('outline-table')) {
    const ths = table.querySelectorAll('thead th');
    const widths = Array.from(ths, th => th.getBoundingClientRect().width);
    ths.forEach((th, i) => { th.style.width = widths[i] + 'px'; });
    table.style.tableLayout = 'fixed';
  }
});

// Live time refresh — both the "From today" labels and the
// line-history chart's right-edge use the moment the page LOADED, not
// the moment the build ran. A page sitting in a browser tab a week
// after the last build still shows accurate "X days ago" values and a
// chart whose time-axis ends at today.
whenSettled(function () {
  const now = new Date();
  function fmtAgo(dateStr) {
    if (!dateStr || dateStr === '—') return '—';
    const e = new Date(dateStr + 'T00:00:00Z');
    if (isNaN(e.getTime())) return '—';
    const r = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
    const diffDays = Math.round((e - r) / 86400000);
    if (diffDays === 0) return 'today';
    const future = diffDays > 0;
    const absDays = Math.abs(diffDays);
    if (absDays < 70) {                 // days up to 70 (2026-11-18)
      const body = `${absDays} day${absDays === 1 ? '' : 's'}`;
      return future ? `in ${body}` : body;
    }
    const earlier = future ? r : e;
    const later = future ? e : r;
    let years = later.getUTCFullYear() - earlier.getUTCFullYear();
    let months = later.getUTCMonth() - earlier.getUTCMonth();
    if (later.getUTCDate() < earlier.getUTCDate()) months -= 1;
    if (months < 0) { years -= 1; months += 12; }
    const body = years === 0 ? `${months}mo` : `${years}yr ${months}mo`;
    return future ? `in ${body}` : body;
  }
  // Update every "From today" cell against page-load now.
  document.querySelectorAll('[data-date]').forEach(el => {
    el.textContent = fmtAgo(el.dataset.date);
  });
  // "Last updated" head line — the one "X ago" spelling, `agoText` from
  // 引擎 Engines/time-ago (user decision 2026-10-20: one copy everywhere),
  // which fits a build-delta of minutes-to-days better than the
  // projects-table format above (designed for years-scale spans).
  // Imported relative to this file, as event-marks is below: every page
  // that loads it keeps 界面 UI/ and 引擎 Engines/ side by side. Until it
  // answers, the cell keeps the text the build wrote.
  const builds = document.querySelectorAll('[data-build-ts]');
  if (builds.length) {
    import('../../引擎 Engines/time-ago/time-ago.js')
      .then(({ fullAgoText: agoText }) => builds.forEach(el => {
        const dt = new Date(el.dataset.buildTs);
        if (isNaN(dt.getTime())) return;
        el.textContent = agoText((now - dt) / 1000);
      }))
      .catch(() => { /* not deployed yet: the built text stands */ });
  }

  // Re-render each line-history chart so the time axis ends at now — or, once
  // the event-marks engine has loaded (below), at the end of the CURRENT
  // blocks, the same edge the atlas Blocks view's Current section ends at.
  //
  // EVERY chart on the page, each with its own controls (2026-10-05). This
  // took the first SVG and looked its controls up by document id until the
  // Backlog page drew a second chart, which then had no crosshair, no unit
  // axis, no table, and buttons that drove the chart above it. Nothing below
  // may reach for a control through `document`: go through ctl / ctlGroup.
  const charts = document.querySelectorAll('.line-history-svg[data-chart-points]');
  // THE SLEEP DAY (引擎 Engines/day_cut, 04:00 to 04:00 on this clock):
  // the readout's `24h` and `today`, and the Days view's days (user
  // decision 2026-11-08). Each chart draws at once and redraws when it
  // lands (`dayCut` below); until then its changes read as dashes.
  const dayCutLoad = charts.length
    ? import('../../引擎 Engines/day_cut/day-cut.js') : null;
  const TZ = Intl.DateTimeFormat().resolvedOptions().timeZone;
  // THE CHARTS DRAW ONCE THE LINE COLOURS HAVE LOADED (series-colours.js,
  // user decisions 2026-12-04): a moment after the page, which the
  // outline table follows through `chart-projection`. Not re-indented.
  const drawCharts = () => {
  charts.forEach((svg, chartIdx) => {
    // What other code may ask of this chart (the alternates switch below):
    // filled in as the pieces it needs are made.
    svg.chartApi = {};
    // This chart's control bar: source_stats.chart.render_section emits it
    // directly ahead of the SVG. A page that placed a lone bar elsewhere by
    // hand still has only one to mean.
    const prev = svg.previousElementSibling;
    const controls = prev && prev.matches('.chart-controls') ? prev
      : charts.length === 1 ? document.querySelector('.chart-controls') : null;
    // Matched by id / name PREFIX: the engine suffixes both per chart so two
    // bars stay two radio groups ('scale-log-open-todoist-tasks'), and a page
    // built before it did carries the bare form. Both answer to 'scale-log'.
    const ctl = id => controls ? controls.querySelector(`input[id^="${id}"]`) : null;
    const ctlGroup = name => controls ? controls.querySelectorAll(`input[name^="${name}"]`) : [];
    const isOn = id => { const el = ctl(id); return !!el && el.checked; };
    // The server's payload, never written to. Everything below reads
    // `points`, a VIEW of it — the same snapshots, or one per day — rebuilt by
    // loadPoints() when the resolution radio moves.
    let rawPoints;
    try { rawPoints = JSON.parse(svg.dataset.chartPoints); } catch (e) { rawPoints = null; }
    if (rawPoints && rawPoints.length) {
      // W is the drawing's width in viewBox units — `let`: fitWidth (below)
      // redraws the chart at its box's own width.
      let W = +svg.dataset.chartW;
      const H = +svg.dataset.chartH;
      // padL is `let`: fitPadLeft widens it past the server's when a
      // zoomed axis needs longer labels, and returns it after.
      const basePadL = +svg.dataset.chartPadLeft;
      let padL = basePadL;
      const padR = +svg.dataset.chartPadRight;
      // Set further down; declared here because redraw calls both when
      // fitPadLeft moves the plot, which can happen before they are set.
      let refreshAxis = () => {};
      let onWidth = () => {};       // the crosshair's refresh, once it exists
      const padT = +svg.dataset.chartPadTop, padB = +svg.dataset.chartPadBottom;
      // The server sized these for the totals. `let`, like the log bounds
      // below: showing one project re-measures both axes (measure()).
      let yMaxLines = +svg.dataset.chartYMaxLines;
      // Display unit (source_stats.chart `unit_scale` / `decimals`): the
      // points are raw whole numbers (bytes); what the reader sees is
      // divided by unitScale and shown to `decimals` places. 1 / 0 = as
      // before.
      let unitScale = +svg.dataset.chartUnitScale || 1;
      let decimals = +svg.dataset.chartDecimals || 0;
      let plain = unitScale === 1 && !decimals;
      // DAYS | BLOCKS | MONTHS (user decision 2026-12-28): a chart whose
      // values are days (chart.py `in_days`) reads them in longer units
      // too. A block is the current average, unrounded: the marks engine's,
      // off the block dates, so it moves as the blocks are redefined. A
      // month is a solar year / 12. One choice for the page, kept over a
      // refresh; greyed where the values are not days.
      const unitKey = `chart-unit:${location.pathname}`;
      const unitDays = { days: 1, blocks: 0, months: 0 };
      try {
        unitDays.months = yearMarks.DAYS_PER_YEAR / 12;
        unitDays.blocks = yearMarks.computeBlockContext(
          JSON.parse(svg.dataset.chartBlockBoundaries || '[]'),
          yearMarks.localTodayDayMs(now)).avgLenFloat;
      } catch (e) { /* no engine: days alone; no blocks: none of those */ }
      const unitOf = el => el.id.split('-')[1];
      const unitOn = () => Object.keys(unitDays)
        .find(u => unitDays[u] > 0 && isOn(`unit-${u}`)) || 'days';
      const setUnit = () => {
        if (!svg.dataset.chartInDays) return;
        unitScale = unitDays[unitOn()];
        plain = unitScale === 1;
        decimals = plain ? 0 : 2;
      };
      let unitKept = null;
      try { unitKept = sessionStorage.getItem(unitKey); }
      catch (e) { /* storage off: days */ }
      if (!(unitDays[unitKept] > 0)) unitKept = 'days';
      const unitSaid = { blocks: 'the current average',
                         months: 'a solar year / 12' };
      ctlGroup('chart-unit').forEach(el => {
        const u = unitOf(el);
        el.checked = u === unitKept;
        if (!(unitDays[u] > 0)) el.disabled = true;
        else if (unitSaid[u] && el.labels[0]) {
          el.labels[0].title = `1 ${u.slice(0, -1)} = `
            + `${unitDays[u].toFixed(2)} days, ${unitSaid[u]}`;
        }
      });
      setUnit();
      // Options a page asks for (source_stats.chart, user decision
      // 2026-12-28, Model Progress): FIT, the year's axis fitted to its
      // values as Zoom's is; NO TOTAL, lines that add up to nothing, so
      // no Total among them; OPEN, the lines ticked at first.
      // ZERO fits too, but always with 0 on the axis: a difference, which
      // may go below it.
      const fitAxis = !!svg.dataset.chartFit;
      let level = null;                      // {value, label}, or none
      try { level = JSON.parse(svg.dataset.chartLevel || 'null'); }
      catch (e) { /* no level */ }
      const fitZero = svg.dataset.chartFit === 'zero';
      const noTotal = svg.dataset.chartNoTotal === '1';
      // One formatter per decimal count, made once: toLocaleString builds
      // a fresh one on every call in Chrome (~13 µs with options, less
      // without), and pinColumns formats every point — 533 ms of Workshop
      // Stats' load (measured 2026-11-03). A default NumberFormat writes
      // exactly what a bare toLocaleString() does.
      const plainFormat = new Intl.NumberFormat();
      const formatters = new Map();
      const formatter = places => {
        let f = formatters.get(places);
        if (!f) {
          f = new Intl.NumberFormat(undefined, {
            minimumFractionDigits: places, maximumFractionDigits: places });
          formatters.set(places, f);
        }
        return f;
      };
      const fmtNum = (v, places) => plain ? plainFormat.format(v)
        : formatter(places).format(v / unitScale);
      let yMaxWords = +svg.dataset.chartYMaxWords;
      let chartW = W - padL - padR;
      const chartH = H - padT - padB;
      const DAY_MS = 86400000;

      // ── Count / Share (user decision 2026-10-24) ────────────────────────
      // Where the server names parts in data-chart-share (source_stats.chart
      // `share`), the Share radio redraws the chart as each part's
      // percentage of the record's total, one line per part. Nothing new
      // rides in the payload: a share is a part's own series divided by the
      // totals, point by point (see "One project at a time" below). The
      // axis is linear and runs to at most 100%; the scale radios go inert.
      let shareKeys = [];
      try { shareKeys = JSON.parse(svg.dataset.chartShare || '[]'); } catch (e) { shareKeys = []; }
      // ── Own | With libraries (user decision 2026-11-13) ─────────────────
      // Where the chart publishes data-chart-libs (source_stats.chart
      // `libs`: Workshop Stats' app and site parts), each such part's line
      // can be drawn as its footprint — its own lines plus the Libraries
      // code it reaches — instead. Share still works (user decision
      // 2026-11-14): a footprint's share of the real Total, as the Parts
      // table's grey line gives it. Footprints overlap wherever two parts
      // share a module, so those shares need not add up to 100%.
      let libsSteps = {};
      try { libsSteps = JSON.parse(svg.dataset.chartLibs || '{}'); } catch (e) { libsSteps = {}; }
      const libsOn = () => Object.keys(libsSteps).length > 0
        && isOn('libs-with');
      const shareOn = () => shareKeys.length > 0 && isOn('measure-share');

      // ── Point resolution: every snapshot, or one point per day ───────────
      // The public page's payload arrives collapsed to days (data-chart-daily
      // — a privacy rule the engine applies before the timestamps reach the
      // markup, source_stats.chart._collapse_daily) and offers no choice. A
      // payload that kept its clock times — the private page, the consoles —
      // carries a Snapshots / Days radio instead, and Days applies THE SAME
      // RULE here: the sleep day (day_cut, since 2026-11-08; the UTC
      // calendar day before), the day's last snapshot, stamped midnight, idle days carrying the previous value forward so the series
      // holds flat and steps rather than ramping across a gap. So the private
      // page's Days view is the public page's chart, point for point — one of
      // its views, not a different page. Change one rule, change both.
      //
      // One extension the server cannot make (2026-10-07): the grid runs
      // THROUGH TODAY, not just to the last snapshot's day. The carry-forward
      // argument does not stop at the last build — a day since then with no
      // build is the same kind of idle day, and the count really held — so
      // the Days view reaches the present and its 24h row reads a plain zero
      // there. A page is built by a build, so the server's grid already ends
      // on its own today and only goes stale afterwards; the points the two
      // share stay identical. Never past today: there is no value there.
      // Snapshots mode gets no such point — its points are real builds, and
      // a synthetic one at now would be the chart's one invented reading.
      //
      // Returns one entry per output point: the ts to show and the index of
      // the raw snapshot it reads. Snapshots mode is the identity.
      // The sleep day a timestamp falls in; a bare date is its own day.
      // Before day_cut has loaded, the UTC date — only ever for a moment.
      let dayCut = null;
      const dayKey = ts => {
        const t = String(ts);
        const ms = Date.parse(t);
        return dayCut && t.length > 10 && !isNaN(ms)
          ? dayCut.dayOf(ms, dayCut.DAY_CUT.SLEEP, TZ) : t.slice(0, 10);
      };
      const collapseDaily = raw => {
        const lastOf = new Map();   // 'YYYY-MM-DD' → index of that day's LAST snapshot
        raw.forEach((p, i) => {
          const day = dayKey(p.ts);
          const j = lastOf.get(day);
          // Not trusting payload order: a mis-ordered input would otherwise
          // stamp some other build's values onto the day.
          if (j === undefined || raw[j].ts <= p.ts) lastOf.set(day, i);
        });
        const days = [...lastOf.keys()].filter(d => !isNaN(Date.parse(d))).sort();
        if (!days.length) return raw.map((p, i) => ({ ts: p.ts, j: i }));
        const out = [];
        let carried = lastOf.get(days[0]);
        const end = Math.max(Date.parse(days[days.length - 1]),
                             Date.parse(dayKey(now.toISOString())));
        for (let ms = Date.parse(days[0]); ms <= end; ms += DAY_MS) {
          const day = new Date(ms).toISOString().slice(0, 10);
          if (lastOf.has(day)) carried = lastOf.get(day);
          out.push({ ts: `${day}T00:00:00Z`, j: carried });
        }
        return out;
      };
      const serverDaily = svg.dataset.chartDaily === '1';
      const daysMode = () => isOn('res-days');

      // ── One year at a time, from a solstice (user decision 2026-12-18)
      // Which years, the one that opens and how far the arrows go are
      // year-window.js's (`yearWindows`), over the event-marks engine's
      // Half-year rule. THE PROJECTION takes no part (user decision
      // 2026-12-19: "projection does not participate in the consideration
      // of the display window"): ticking it only draws the dashed line in
      // the year on screen, and where it runs past the edge, › goes on to
      // it. The origin is the page's (data-chart-origin); without it or
      // the engine, `yr` is null: the whole history.
      const originMs = svg.dataset.chartOrigin
        ? Number(svg.dataset.chartOrigin) : NaN;
      const { years, open: openIdx, first: firstIdx, last: lastIdx } =
        yearMarks && yearWindow && Number.isFinite(originMs)
          ? yearWindow.yearWindows(yearMarks, {
            firstDay: yearWindow.localDayMs(Math.min(...rawPoints
              .map(p => Date.parse(p.ts)).filter(Number.isFinite))),
            today: yearWindow.localDayMs(+now),
            originMs,
          }) : { years: [], open: -1, first: -1, last: -1 };
      let yearIdx = openIdx;
      let yr = years.length ? years[yearIdx] : null;
      // Back to the year that opens, once the arrows are built (below).
      let reopenYear = () => {};
      let bringPin = () => {};               // likewise
      // THE WINDOW SURVIVES A RELOAD (user request 2026-12-28), as the
      // choice of lines does: per page and chart in this tab, one between
      // graphs that take turns. `year` by name, `zoom` by its first block's
      // start; null on today's, which so moves on with the date; `span`,
      // whether it is zoomed. Kept when the reader changes it, never on
      // loading: a graph waiting its turn would keep its own over theirs.
      // `pin`, the selected date, goes with it (user decision, same day).
      // A page's second set of graphs taking turns keeps its own.
      const altsAt = [...document.querySelectorAll('[data-chart-alts]')]
        .indexOf(svg.closest('[data-chart-alts]'));
      const keptAs = altsAt < 0 ? chartIdx : `alts${altsAt || ''}`;
      const winKey = `chart-window:${location.pathname}:${keptAs}`;
      const keptWin = { year: null, zoom: null, span: false, pin: null };
      try {
        Object.assign(keptWin, JSON.parse(sessionStorage.getItem(winKey)));
      } catch (e) { /* storage off: today's window */ }
      ctlGroup('chart-span').forEach(el => {
        el.checked = el.id.startsWith('span-zoom') === keptWin.span;
      });
      const keepWin = () => {
        keptWin.span = zoomOn();
        keptWin.pin = isNaN(pinMs) ? null : pinMs;
        keptWin.year = yearIdx === openIdx ? null : yr && yr.name;
        // Not before the blocks are here: Zoom has no place yet.
        if (zoomBlocks.length) {
          keptWin.zoom = canZoomOn() ? zoomBlocks[zoomPos].startMs : null;
        }
        try { sessionStorage.setItem(winKey, JSON.stringify(keptWin)); }
        catch (e) { /* storage off: the window just doesn't persist */ }
      };
      // The All projects line BEFORE its first reading (source_stats.chart
      // `projection.back`, user decisions 2026-11-17): from 0 on `zero` to
      // that reading, shown from `from`. Read here, ahead of the forward
      // projection, because the domain and Zoom's blocks reach back to it.
      const backSpan = (() => {
        try {
          const b = (JSON.parse(svg.dataset.chartProjection || 'null')
                     || {}).back;
          if (!b) return null;
          const at = iso => {
            const [y, m, d] = iso.split('-').map(Number);
            return new Date(y, m - 1, d).getTime();
          };
          return { zeroMs: at(b.zero), fromMs: at(b.from) };
        } catch (e) { return null; }
      })();

      // What `points` currently is, and everything derived from its shape.
      // All `let`: loadPoints() rebuilds the lot, and every function below
      // reads these bindings live rather than caching a value.
      let points, dates, idxMap, span24, spanToday, dayGranular;
      let dataEndMs, domainMinMs, domainMaxMs;
      // The current blocks' end once the engine has said where it is, so a
      // rebuilt domain keeps the window the axis was widened to (whole-history
      // fallback only).
      let winEndMs = 0;
      // ── Zoom (user decision 2026-10-30; one pill with Year) ──────────────
      // Zoom shows THREE BLOCKS (user decision 2026-11-16; two until then)
      // and fits the linear axis to what they show, floor and all
      // (measure). It opens on the block before today's, today's, and the
      // one after it — recorded or projected — and the year arrows step it
      // a block at a time, the width never changing (user decisions
      // 2026-11-14): back to the block holding the first reading, forward
      // to where it opened. The blocks are the marks
      // engine's, so they wait for it (below); without blocks (data vault
      // unmounted) the window is ZOOM_FALLBACK_DAYS, stepped by as much.
      // Every chart opens on its year; the year and Zoom keep their own
      // positions.
      let zoomWin = null;                    // {startMs, endMs}
      let zoomBlocks = [];                   // [{startMs, endMs, label}]
      let zoomPos = -1;                      // zoomBlocks index of the window's first
      const ZOOM_BLOCKS = 3;
      let zoomBack = 0;                      // fallback windows stepped back
      const zoomOn = () => isOn('span-zoom');
      const ZOOM_FALLBACK_DAYS = 120;
      let syncSpanNav = () => {};            // the year arrows, once built
      const setZoomPair = () => {
        const a = zoomBlocks[zoomPos];
        const b = zoomBlocks[Math.min(zoomPos + ZOOM_BLOCKS - 1,
                                      zoomBlocks.length - 1)];
        zoomWin = { startMs: a.startMs, endMs: b.endMs };
      };
      const canZoomBack = () => zoomBlocks.length
        ? zoomPos > 0 : dates.length > 0 && domainMinMs > +dates[0];
      const canZoomOn = () => zoomBlocks.length
        ? zoomPos < zoomBlocks.length - ZOOM_BLOCKS : zoomBack > 0;
      function setDomain() {
        if (zoomOn()) {
          if (zoomWin) {
            domainMinMs = zoomWin.startMs; domainMaxMs = zoomWin.endMs;
          } else {
            domainMaxMs = Math.max(dataEndMs, +now)
              - zoomBack * ZOOM_FALLBACK_DAYS * DAY_MS;
            domainMinMs = domainMaxMs - ZOOM_FALLBACK_DAYS * DAY_MS;
          }
          return;
        }
        if (yr) { domainMinMs = yr.startMs; domainMaxMs = yr.endMs; return; }
        domainMinMs = Math.min(+dates[0],
                               backSpan ? backSpan.fromMs : Infinity);
        domainMaxMs = Math.max(dataEndMs, winEndMs);
      }
      // One value per point out of a per-RAW-snapshot array — how a project's
      // series (indexed by the server against the raw payload) follows the
      // view: a day shows the value its last snapshot had.
      const pick = arr => idxMap.map(j => arr[j]);
      // ── Live ─────────────────────────────────────────────────────────────
      // A chart that names a live count (`data-chart-live`, source_stats.
      // chart `live` — user decisions 2026-10-30, the Backlog's open tasks)
      // gets it as one more point after its newest reading: the line runs on
      // to it, the readout and the 24h row read it. READ, NEVER RECORDED — the payload is untouched,
      // so the log stays one reading a day. Asked on open and every five
      // minutes (below). A series chart's lines get their live values too,
      // by key, where the live answer carries them (liveHook).
      const liveUrl = svg.dataset.chartLive || '';
      let live = null;                       // {ms, total[, line keys]}
      // A series chart's live values (filed / unfiled): its picker fills
      // them in, at the live point's own index (below).
      let liveHook = () => {};
      // ── Checked ──────────────────────────────────────────────────────────
      // A chart of commit-checked counts (`data-chart-checked`, source_stats
      // .chart `checked` — user decision 2026-11-13) learns when the counts
      // were last CHECKED. A reading is recorded only when a count changes,
      // so without this a quiet line stops at its last change; with it the
      // line runs on, flat, to the check — never further. Read on open and
      // every five minutes, like the live point.
      const checkedUrl = svg.dataset.chartChecked || '';
      let checkedMs = NaN;
      function loadPoints() {
        const view = daysMode() ? collapseDaily(rawPoints) : rawPoints.map((p, i) => ({ ts: p.ts, j: i }));
        idxMap = view.map(v => v.j);
        points = view.map(v => ({ ts: v.ts, total: rawPoints[v.j].total, words: rawPoints[v.j].words }));
        dates = points.map(p => new Date(p.ts));
        if (live && dates.length && live.ms > +dates[dates.length - 1]) {
          points.push({ ts: new Date(live.ms).toISOString(), total: live.total,
                        words: null, live: true });
          dates.push(new Date(live.ms));
          // Its own slot, one past the payload: a series' value there is the
          // live one (liveHook), never the last recorded reading.
          idxMap.push(rawPoints.length);
        }
        const tail = points[points.length - 1];
        // In Days, a check on the newest day adds nothing: that day's point
        // already stands for it.
        if (dates.length && checkedMs > +dates[dates.length - 1]
            && !(daysMode() && dayKey(new Date(checkedMs).toISOString())
                 === dayKey(tail.ts))) {
          points.push({ ts: new Date(checkedMs).toISOString(),
                        total: tail.total, words: tail.words, checked: true });
          dates.push(new Date(checkedMs));
          // The newest reading's slot again: every series holds its value.
          idxMap.push(idxMap[idxMap.length - 1]);
        }
        const last = dates[dates.length - 1];
        // Where the DATA ends: the newest snapshot, or now. The chart's
        // domain starts here too, and widens to the current blocks' end
        // once the engine can say where that is.
        dataEndMs = +(last > now ? last : now);
        setDomain();
        dayGranular = serverDaily || daysMode();
        // span24[i] / spanToday[i] — the [from, to] points whose difference
        // is point i's `24h` and `today` change (the readout, below), or
        // null where the history does not reach back that far. THE RULE
        // IS day_cut's `changeSpans` (user decision 2026-11-22: one rule
        // for every readout, the Noticeboard's card included): `24h` the
        // last whole sleep day before point i's, 04:00 to 04:00, `today`
        // its own sleep day so far, each edge's figure the newest reading
        // before it. Precomputed, so a hover is an array lookup.
        // DAYS (a day per point): a day's `24h` is the day before's point
        // to its own, and a day has no `today`. The LIVE point is a
        // moment, and reads both by the rule: a chart with a live point
        // records one reading a day at its 04:00 (todoist.stats, the plan
        // entries), so its day D stands, for this, for the figure at D's
        // 04:00 — an instant just before that edge.
        span24 = new Array(points.length).fill(null);
        spanToday = new Array(points.length).fill(null);
        const ms = dates.map(d => d.getTime());
        if (dayGranular) {
          let j = -1;
          for (let i = 0; i < points.length; i++) {
            const cutoff = ms[i] - DAY_MS;
            while (j + 1 < points.length && ms[j + 1] <= cutoff) j++;
            if (j >= 0) span24[i] = [j, i];
          }
          const li = points.length - 1;
          if (dayCut && li >= 0 && points[li].live) {
            const SLEEP = dayCut.DAY_CUT.SLEEP;
            const at = points.map((p, i) => i === li ? ms[i]
              : dayCut.dayWindow(p.ts.slice(0, 10), SLEEP, TZ)[0] - 1);
            const { day, today } = dayCut.changeSpans(at, TZ)[li];
            span24[li] = day;
            spanToday[li] = today;
          }
        } else if (dayCut) {
          dayCut.changeSpans(ms, TZ).forEach(({ day, today }, i) => {
            span24[i] = day;
            spanToday[i] = today;
          });
        }
      }
      loadPoints();
      const xForMs = ms => padL + chartW * (ms - domainMinMs) / Math.max(1, domainMaxMs - domainMinMs);
      const xs = d => xForMs(+d);

      // Two y-scale modes, selected by the Linear/Logarithmic toggle:
      //   • linear — raw counts against the server-rendered nice-max axis
      //     (yMaxLines / yMaxWords); labels are the counts themselves.
      //   • log    — natural log (base e): each value maps to ln(count). The
      //     lower end is floor(ln min); the tick STEP snaps to a 1-2-5 ladder
      //     value (…, 0.1, 0.2, 0.5, 1, 2, 5, 10, …) — the smallest whose 4 steps
      //     still cover the data — so every label is a 1/2/5 × power-of-ten
      //     multiple (e.g. 9, 9.5, 10; never 7.8 or 9.2). The 5 gridlines never
      //     move; only label text + path geometry do. (A nice step means the top
      //     isn't a tight ceil(ln max) — a little head-room buys clean numbers.)
      const ln = v => Math.log(Math.max(v, 1));
      // Points inside the window plus one neighbour each side, whose segments
      // cross the (clipped) plot edges.
      function onScreen() {
        let before = -1, after = -1;
        const out = [];
        for (let i = 0; i < points.length; i++) {
          const t = +dates[i];
          if (t < domainMinMs) before = i;
          else if (t < domainMaxMs) out.push(i);
          else { after = i; break; }
        }
        if (before >= 0) out.unshift(before);
        if (after >= 0) out.push(after);
        return out;
      }
      // On-screen values without gaps (a project is null where it did not
      // exist). Filled by measure().
      let totals = [], wordVals = [];
      // Smallest 1-2-5 ladder value ≥ raw (…, 0.1, 0.2, 0.5, 1, 2, 5, 10, …).
      const niceStep = raw => {
        const p = Math.pow(10, Math.floor(Math.log10(raw)));
        return [1, 2, 5, 10].map(m => m * p).find(v => v >= raw - 1e-9) || 10 * p;
      };
      // A page's fixed floor, in ln units (data-chart-log-floor, source_stats
      // .chart render_svg `log_floor`; user decision 2026-11-05): the axis
      // starts no lower, so a young part's first readings run off the bottom
      // instead of squashing every other line. Ignored when nothing on
      // screen reaches above it, so the chart never goes blank.
      const logFloor = svg.dataset.chartLogFloor !== undefined
        ? +svg.dataset.chartLogFloor : null;
      const lnBounds = (vals, floor = null) => {
        if (!vals.length) return { lo: 0, hi: 2, step: 0.5 };
        let lo = Math.floor(ln(Math.min(...vals)));
        if (floor !== null && ln(Math.max(...vals)) > floor) {
          lo = Math.max(lo, floor);
        }
        const raw = Math.max(ln(Math.max(...vals)) - lo, 1e-6) / 4; // per-step to cover data
        const step = niceStep(raw);
        return { lo, hi: lo + step * 4, step };
      };
      let lnLines, lnWords;
      // Totals' axis top: mirrors source_stats.chart._round_up_axis_max.
      const roundUpAxisMax = vals => {
        const raw = vals.length ? Math.max(...vals) : 0;
        if (raw <= 0) return 4;
        const rawStep = raw / 4;
        const mag = rawStep >= 1
          ? Math.pow(10, Math.floor(Math.log10(rawStep))) : 1;
        const norm = rawStep / mag;
        return 4 * mag * (norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 5 ? 5 : 10);
      };
      // One project's axis top: four equal whole-number steps, the smallest
      // that cover the project's own maximum. A FINER ladder than the 1-2-5
      // the totals axis is sized on: that one can leave a curve in the bottom
      // 40% of the plot — 8,677 lines would sit under a 20,000 axis — which
      // is tolerable for the one chart the page opens on and wrong for a view
      // whose whole point is this project's shape. Here the same count gets
      // 10,000.
      //
      // ROUND STEPS ONLY (user decision 2026-10-18): every gridline lands on
      // a 1 / 2 / 2.5 / 5 × power-of-ten multiple, the same rule the log
      // axis keeps. The ladder had 1.5, 3, 4, 6 and 8 too, which drew lines
      // every 80,000 or 150,000 — whole numbers, but not round ones. A curve
      // can now top out a little lower (at worst about half the height,
      // where it was two-thirds), which buys a grid that reads at a glance.
      const AXIS_STEPS = [1, 2, 2.5, 5, 10];
      const niceMax = vals => {
        const raw = Math.max(1, Math.max(0, ...vals) / 4);
        const mag = Math.pow(10, Math.floor(Math.log10(raw)));
        return 4 * AXIS_STEPS.map(m => m * mag)
          .find(step => Number.isInteger(step) && step >= raw - 1e-9);
      };
      // Zoom's linear axis: four round steps (AXIS_STEPS) from a floor at a
      // step multiple, the smallest that cover the window's values — so the
      // axis may start above 0, and its bottom label says where. `whole`
      // keeps counts on whole-number steps.
      let yMinLines = 0, yMinWords = 0;
      const fitBounds = (vals, whole) => {
        const lo0 = Math.min(...vals), hi0 = Math.max(...vals);
        const raw = Math.max((hi0 - lo0) / 4, Math.abs(hi0) * 0.005,
                             whole ? 1 : 1e-9);
        let mag = Math.pow(10, Math.floor(Math.log10(raw)));
        for (let t = 0; t < 3; t++, mag *= 10) {
          for (const m of AXIS_STEPS) {
            const step = m * mag;
            if (whole && !Number.isInteger(step)) continue;
            const lo = Math.max(lo0 < 0 ? -Infinity : 0,
                                Math.floor(lo0 / step) * step);
            if (lo + 4 * step >= hi0 - 1e-9) return { lo, hi: lo + 4 * step };
          }
        }
        return { lo: 0, hi: roundUpAxisMax(vals) };
      };
      let scoped = false;   // `points` holds one project, not the totals
      // OVERLAY (user decision 2026-10-18): two or more projects chosen at
      // once are drawn together, one line each, on one left axis. Each rides
      // `points` under its own key (o0, o1, …) — the same per-point shape the
      // totals and words use — so tracing, the 24h deltas, the pinned
      // columns and the log scale all serve every line with no second code
      // path. Empty = the single-series chart, exactly as before.
      let overlayKeys = [], overlayPaths = [], overlayDots = [], overlayInfo = [];
      // EVERY LINE IN THE READOUT (user decision 2026-11-17): each series
      // the chart has, drawn or not, under a key of its own in `points`
      // (r0, r1, …), in the table's order. `drawn` says which are on the
      // graph; the rest read in grey, and a click on a row ticks it. Empty
      // on a chart with no series, which keeps its single Lines row.
      let roRows = [], roHideOff = false, roLargest = false;
      // Nothing ticked in the picker (user decision 2026-10-24): an empty
      // frame, in Count and Share alike.
      let emptyChart = false;
      // ── Projection (user decisions 2026-11-16, Workshop Stats) ──────────
      // The All projects line's dashed continuation, from its newest point
      // to the end of the block after today's, at its own rate a day since
      // the previous block began (`start`, source_stats.chart
      // `projection`) — or since its first reading, if later. Wherever
      // that line is drawn: alone or beside parts, in Count or Share, Own
      // or With libraries; never for a part. The Projection checkbox turns
      // it on; the axis makes room for where it ends.
      let projData = null;
      try { projData = JSON.parse(svg.dataset.chartProjection || 'null'); }
      catch (e) { projData = null; }
      const localMs = iso => {
        const [y, m, d] = iso.split('-').map(Number);
        return new Date(y, m - 1, d).getTime();
      };
      const projStartMs = projData ? localMs(projData.start) : NaN;
      // Until the marks engine says where the block after today's ends
      // (below), the server's end: today's block's.
      let projEndMs = projData ? localMs(projData.end) : NaN;
      // The points key the All projects line rides under and its overlay
      // index (-1 drawn alone), or null when it is not drawn.
      // `drawn`: whether the line is there to project, checkbox aside.
      function projLine(drawn = false) {
        if (!projData || emptyChart) return null;
        if (!drawn && !isOn('projection-on')) return null;
        if (overlayKeys.length) {
          const n = overlayInfo.findIndex(o => o.key === '');
          return n < 0 ? null : { k: overlayKeys[n], n };
        }
        return scoped ? null : { k: 'total', n: -1 };
      }
      const projOn = () => !!projLine();
      // The line's newest point {t, v}, its rate a day and its key, or
      // null once it has reached the end.
      function projFrom() {
        const line = projLine();
        if (!line) return null;
        const from = projBase(points.map(p => p[line.k]));
        return from && { ...from, ...line };
      }
      // THE RULE, once: the newest of `vals` (one per point) {t, v} and
      // its rate a day since `start` (or its first reading, if later);
      // null once it has reached the end. The dashed line reads it off the
      // line it is drawn on, Parts (chartApi.projection) off the counts.
      function projBase(vals) {
        let last = -1, base = -1;
        for (let i = vals.length - 1; i >= 0; i--) {
          if (vals[i] == null) continue;
          if (last < 0) last = i;
          base = i;                          // the earliest so far…
          if (+dates[i] < projStartMs) break; // …or the last before start
        }
        if (last < 0 || +dates[last] >= projEndMs) return null;
        const t = +dates[last], v = vals[last];
        const days = (t - +dates[base]) / DAY_MS;
        const rate = days > 0 ? (v - vals[base]) / days : 0;
        return { t, v, rate };
      }
      const projAt = (from, t) => from.v + from.rate * (t - from.t) / DAY_MS;
      // The back piece as projFrom gives the forward one — its first
      // reading {t, v}, its rate a day from 0 on `zero`, its key — plus
      // `startMs`, where it shows from; null in a share, or with no line
      // or no room. Drawn whatever the Projection checkbox says.
      function backFrom() {
        if (!backSpan || shareOn()) return null;
        const line = projLine(true);
        if (!line) return null;
        const i = points.findIndex(p => p[line.k] != null);
        if (i < 0) return null;
        const t = +dates[i], v = points[i][line.k];
        const days = (t - backSpan.zeroMs) / DAY_MS;
        const startMs = Math.max(backSpan.fromMs, backSpan.zeroMs);
        if (days <= 0 || startMs >= t) return null;
        return { t, v, rate: v / days, startMs, ...line };
      }
      // The piece holding the moment ms: the back one before the first
      // reading, the forward one (while ticked) after the newest.
      function projFor(ms) {
        const back = backFrom();
        if (back && ms < back.t) return back;
        const from = projFrom();
        return from && ms > from.t ? from : null;
      }
      // Size both axes to what the window shows.
      function measure() {
        const idx = onScreen();
        const lineKeys = overlayKeys.length ? overlayKeys : ['total'];
        totals = idx.flatMap(i => lineKeys.map(k => points[i][k])).filter(v => v != null);
        // The projection's highest visible value, where it leaves the
        // window or ends.
        const from = projFrom();
        if (from && from.t < domainMaxMs && projEndMs > domainMinMs) {
          totals.push(projAt(from, Math.min(projEndMs, domainMaxMs)));
        }
        // …and the back piece's lowest, where it enters the window.
        const back = backFrom();
        if (back && back.startMs < domainMaxMs && back.t > domainMinMs) {
          totals.push(projAt(back, Math.max(back.startMs, domainMinMs)));
        }
        if (level && !shareOn()) totals.push(level.value);
        wordVals = idx.map(i => points[i].words).filter(v => v != null);
        lnLines = lnBounds(totals, logFloor);
        lnWords = wordVals.length
          ? lnBounds(wordVals) : { lo: 0, hi: 2, step: 0.5 };
        // An empty chart keeps the counts axis it had; a share axis is 100%.
        if (shareOn()) {
          yMaxLines = totals.length ? Math.min(100, niceMax(totals)) : 100;
        } else if (totals.length) {
          yMaxLines = unitScale !== 1
            ? niceMax(totals.map(v => v / unitScale)) * unitScale
            : scoped ? niceMax(totals) : roundUpAxisMax(totals);
        }
        yMaxWords = scoped ? niceMax(wordVals)
          : wordVals.length ? roundUpAxisMax(wordVals) : 0;
        yMinLines = 0; yMinWords = 0;
        if ((zoomOn() || fitAxis) && !shareOn() && totals.length) {
          const b = fitBounds([...totals.map(v => v / unitScale),
                               ...(fitZero ? [0] : [])], unitScale === 1);
          yMinLines = b.lo * unitScale; yMaxLines = b.hi * unitScale;
        }
        if (zoomOn() && wordVals.length) {
          const b = fitBounds(wordVals, true);
          yMinWords = b.lo; yMaxWords = b.hi;
        }
      }
      measure();
      // Label a tick with just enough decimals for its step (0.5→"9.5", 1→"9").
      const fmtStep = (v, step) => {
        const d = Math.max(0, -Math.floor(Math.log10(step) + 1e-9));
        return Number(v.toFixed(d)).toString();
      };
      const lnPos = (v, b) => (ln(v) - b.lo) / (b.hi - b.lo);
      // Counts on an axis reaching 10,000 read in thousands, "400k" (user
      // decision 2026-11-08); source_stats.chart `_shown` is the same rule.
      const kTick = (v, top) => {
        const r = Math.round(v);
        return top >= 10000 && r
          ? `${(r / 1000).toLocaleString(
            undefined, { maximumFractionDigits: 2 })}k`
          : r.toLocaleString();
      };

      const SCALES = {
        linear: {
          yl: v => padT + chartH * (1 - (v - yMinLines) / (yMaxLines - yMinLines)),
          yw: v => yMaxWords <= yMinWords ? padT + chartH
            : padT + chartH * (1 - (v - yMinWords) / (yMaxWords - yMinWords)),
          labL: i => {
            const v = yMinLines + (yMaxLines - yMinLines) * i / 4;
            return shareOn() ? `${Math.round(v)}%`
              : unitScale !== 1
              ? (v / unitScale).toLocaleString(
                undefined, { maximumFractionDigits: 2 })
              : kTick(v, yMaxLines);
          },
          labR: i => kTick(
            yMinWords + (yMaxWords - yMinWords) * i / 4, yMaxWords),
        },
        log: {
          yl: v => padT + chartH * (1 - lnPos(v, lnLines)),
          yw: v => padT + chartH * (1 - lnPos(v, lnWords)),
          labL: i => fmtStep(lnLines.lo + lnLines.step * i, lnLines.step),
          labR: i => fmtStep(lnWords.lo + lnWords.step * i, lnWords.step),
        },
      };

      const linesPath = svg.querySelector('path.lines-series');
      const wordsPath = svg.querySelector('path.words-series');
      // Clip the series to the plot's x-range: they run through the points
      // either side of the window.
      // Zoom too: its fitted axis leaves older values above the plot or
      // below its floor, so the clip closes top and bottom as well.
      let plotClip = null;          // its rect, which fitWidth resizes
      {
        const clipNS = 'http://www.w3.org/2000/svg';
        const clip = document.createElementNS(clipNS, 'clipPath');
        clip.id = 'stats-plot-clip-' + Math.random().toString(36).slice(2, 10);
        const rect = document.createElementNS(clipNS, 'rect');
        rect.setAttribute('x', padL); rect.setAttribute('y', padT - 2);
        rect.setAttribute('width', chartW);
        rect.setAttribute('height', chartH + 4);
        plotClip = rect;
        clip.appendChild(rect);
        svg.appendChild(clip);
        [linesPath, wordsPath].forEach(
          p => p && p.setAttribute('clip-path', `url(#${clip.id})`));
      }
      // The plot's shade (source_stats.chart `plot_shade`, user decision
      // 2026-12-13) is the server's first child. It stays the plot's size
      // with the clip (placePlot), and stays at the very back: the layers
      // this script puts behind the series go in after it (behind).
      const plotShade = svg.querySelector('rect.plot-area');
      const behind = el => svg.insertBefore(el,
        plotShade ? plotShade.nextSibling : svg.firstChild);
      function placePlot() {
        [plotClip, plotShade].forEach(r => {
          if (!r) return;
          r.setAttribute('x', padL);
          r.setAttribute('width', chartW);
        });
      }
      // A words curve needs two points to be a curve — the server's own rule
      // for emitting the path, asked again of whichever series is on screen.
      const hasWords = () => !!wordsPath && wordVals.length >= 2;
      const leftLabels = svg.querySelectorAll('.y-label-left');
      const rightLabels = svg.querySelectorAll('.y-label-right');
      const legendLines = svg.querySelector('.legend-lines');
      const legendWords = svg.querySelector('.legend-words');

      // One series as path data. The pen LIFTS over a null rather than
      // bridging it: a project that left the log and came back did not hold a
      // value in between, and a line across the gap would draw one.
      const trace = (key, y, fromMs = -Infinity, toMs = Infinity) => {
        let d = '', pen = false;
        points.forEach((p, i) => {
          if (p[key] == null) { pen = false; return; }
          if (+dates[i] < fromMs || +dates[i] > toMs) return;
          d += `${pen ? ' L ' : ' M '}${xs(dates[i]).toFixed(1)},${y(p[key]).toFixed(1)}`;
          pen = true;
        });
        return d.trim();
      };
      // ── Today ────────────────────────────────────────────────────────────
      // A dashed red guide at now (stats.css .today-line — the atlas's anchor
      // red, user decision 2026-10-07), drawn only when the newest point is
      // more than 24 hours old (placeToday; user decision 2026-11-13). The
      // axis runs past now to the end of the current blocks; while the data
      // is fresh the series' own end shows where it stops, so the line is
      // kept for the stale case: no data since the series ends, or a page
      // not rebuilt since an earlier day. Behind the series like the
      // boundary lines, and placed by redraw(): the domain it sits in widens
      // once the marks engine says where the current blocks end. Drawn in
      // both resolutions — today is a fact of the clock, not of the series.
      // The strip beyond it reads the newest point (indexAt, user decision
      // 2026-11-08), as the strip before the first point reads the first.
      const SVGNS = 'http://www.w3.org/2000/svg';
      const STALE_AFTER_MS = 24 * 3600 * 1000;
      const todayLayer = document.createElementNS(SVGNS, 'g');
      todayLayer.setAttribute('class', 'today-layer');
      const todayLine = document.createElementNS(SVGNS, 'line');
      todayLine.setAttribute('class', 'today-line');
      todayLine.setAttribute('y1', padT);
      todayLine.setAttribute('y2', H - padB);
      const todayTip = document.createElementNS(SVGNS, 'title');
      todayTip.textContent = `Today · ${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
      todayLine.appendChild(todayTip);
      todayLayer.appendChild(todayLine);
      behind(todayLayer);
      // ── Marks ────────────────────────────────────────────────────────────
      // Dated guides the page asked for (source_stats.chart `marks`, user
      // decision 2026-10-23 — the day the repository was built): a quiet
      // dashed line behind the series with its label above the plot, hidden
      // when its day falls outside the window. Placed with today's line.
      let markData = [];
      try { markData = JSON.parse(svg.dataset.chartMarks || '[]'); } catch (e) { markData = []; }
      const markEls = markData.map(([ts, label]) => {
        const g = document.createElementNS(SVGNS, 'g');
        g.setAttribute('class', 'mark-layer');
        const line = document.createElementNS(SVGNS, 'line');
        line.setAttribute('class', 'mark-line');
        line.setAttribute('y1', padT);
        line.setAttribute('y2', H - padB);
        const tip = document.createElementNS(SVGNS, 'title');
        tip.textContent = `${label} · ${ts.slice(0, 10)}`;
        line.appendChild(tip);
        const text = document.createElementNS(SVGNS, 'text');
        text.setAttribute('class', 'mark-label');
        text.setAttribute('y', padT - 14);
        text.textContent = label;
        // Its date on a second line, smaller and greyer (user decision
        // 2026-11-16), as a block's length sits under its number.
        const date = document.createElementNS(SVGNS, 'text');
        date.setAttribute('class', 'mark-date');
        date.setAttribute('y', padT - 4);
        date.textContent = ts.slice(0, 10);
        g.appendChild(line);
        g.appendChild(text);
        g.appendChild(date);
        behind(g);
        return { ms: +new Date(ts), g, line, text, date };
      });
      function placeMarks() {
        markEls.forEach(m => {
          const x = xForMs(m.ms);
          m.line.setAttribute('x1', x.toFixed(1));
          m.line.setAttribute('x2', x.toFixed(1));
          // Too near the right edge, the label turns to the line's left.
          m.wide = 5.8 * m.text.textContent.length;
          m.left = x + m.wide > W - padR;
          [m.text, m.date].forEach(el => {
            el.setAttribute('x', x.toFixed(1));
            if (m.left) el.setAttribute('text-anchor', 'end');
            else el.removeAttribute('text-anchor');
          });
          m.g.style.display = x > padL + 0.5 && x < W - padR - 0.5 ? '' : 'none';
        });
      }
      // ── Notes and dashed ends (user decisions 2026-12-28) ────────────────
      // Things that happened ON a line (source_stats.chart `notes`): a
      // label below-right of the line that day, under a line that rises,
      // and none where it does not fit (newest first). No dot: the line's own corner shows the day (user
      // decision 2026-12-28). `dashed`,
      // {series: day}: that line from that day on in dashes — its value is
      // only what is known so far.
      let notes = [], dashedFrom = {};
      try { notes = JSON.parse(svg.dataset.chartNotes || '[]'); }
      catch (e) { notes = []; }
      try { dashedFrom = JSON.parse(svg.dataset.chartDashed || '{}'); }
      catch (e) { dashedFrom = {}; }
      notes = notes.map(n => ({ ...n, ms: Date.parse(n.day) }))
        .sort((a, b) => b.ms - a.ms);
      const noteLayer = document.createElementNS(SVGNS, 'g');
      noteLayer.setAttribute('class', 'note-layer');
      if (notes.length || Object.keys(dashedFrom).length) {
        svg.appendChild(noteLayer);
      }
      // THE BROKEN LINE, one for the charts (stats.css .line-broken; user
      // decision 2026-12-28: "must start hollow and end drawn, so the two
      // ends are clear"): it opens on a gap and closes on a whole dash,
      // the pattern stretched to go into its length a whole number of
      // times. The projection's and a `dashed` end's alike.
      const GAP = 4, DASH_LEN = 5;
      function breakLine(path) {
        const at = (path.getAttribute('d').match(/-?[\d.]+,-?[\d.]+/g) || [])
          .map(s => s.split(',').map(Number));
        const long = at.reduce((sum, [x, y], i) => !i ? 0
          : sum + Math.hypot(x - at[i - 1][0], y - at[i - 1][1]), 0);
        const times = Math.max(1, Math.round(long / (GAP + DASH_LEN)));
        const k = long / times / (GAP + DASH_LEN) || 1;
        path.classList.add('line-broken');
        path.style.strokeDasharray = `${DASH_LEN * k} ${GAP * k}`;
        path.style.strokeDashoffset = `${DASH_LEN * k}`;
      }
      // The one line on screen when there is no overlay: its series and
      // colour (show, below).
      let single = { key: '', color: '' };
      const drawnLines = () => emptyChart ? [] : overlayKeys.length
        ? overlayInfo.map((o, n) => ({ key: o.key, color: o.color,
          name: o.code || o.label, k: overlayKeys[n],
          path: overlayPaths[n] }))
        : [{ ...single, name: 'There', k: 'total', path: linesPath }];
      // The newest note on a series by the moment ms, for the readout.
      const noteAt = (key, ms) =>
        notes.find(n => n.key === key && !n.wait && n.ms <= ms);
      // The level the lines are read against (chart.py `level`): a flat line
      // across the plot, named above its right end, where the days ahead
      // leave room. With a `unit`, HOW FAR EACH LINE IS FROM IT is drawn
      // too (user decision 2026-12-28: "show the difference in the graph"):
      // a bar in the line's colour from its newest reading up to the level,
      // the distance beside it, one bar after another to the right; a line
      // already there is named over the level with the day it got there.
      const levelLayer = document.createElementNS(SVGNS, 'g');
      levelLayer.setAttribute('class', 'level-layer');
      svg.appendChild(levelLayer);
      let levelBoxes = [];
      function placeLevel(y) {
        levelLayer.replaceChildren();
        levelBoxes = [];
        if (!level || shareOn()) return;
        const at = y(level.value), right = padL + chartW;
        if (!(at >= padT - 0.5 && at <= padT + chartH + 0.5)) return;
        const rule = (x1, y1, x2, y2, color, cls) => {
          const el = document.createElementNS(SVGNS, 'line');
          for (const [k, v] of Object.entries({ x1, y1, x2, y2 })) {
            el.setAttribute(k, v.toFixed(1));
          }
          if (cls) el.setAttribute('class', cls);
          if (color) el.style.stroke = color;
          levelLayer.append(el);
          levelBoxes.push([Math.min(x1, x2), Math.min(y1, y2),
                           Math.max(x1, x2), Math.max(y1, y2)]);
        };
        // Answers its width. Hidden, a chart measures nothing: then by its
        // letters.
        const write = (words, x, ty, end) => {
          const el = document.createElementNS(SVGNS, 'text');
          el.setAttribute('x', x.toFixed(1));
          el.setAttribute('y', ty.toFixed(1));
          if (end) el.setAttribute('text-anchor', 'end');
          el.textContent = words;
          levelLayer.append(el);
          const wide = el.getComputedTextLength() || 5.6 * words.length;
          const a = end ? x - wide : x;
          levelBoxes.push([a, ty - 8, a + wide, ty + 1]);
          return wide;
        };
        rule(padL, at, right, at);
        write(level.label, right - 4, at - 5, true);
        if (!level.unit) return;
        const short = [];
        let over = at - 5;
        for (const l of drawnLines()) {
          let last = -1, met = -1;
          points.forEach((p, i) => {
            if (p[l.k] == null) return;
            last = i;
            if (met < 0 && p[l.k] >= level.value) met = i;
          });
          if (last < 0) continue;
          if (met >= 0) {
            const day = points[met].ts.slice(0, 10);
            over -= 12;
            // Without the "since" where that would run into the line's end.
            const said = `${l.name} since ${day}`;
            const fits = right - 8 - 5.6 * said.length
              > xForMs(+dates[last]);
            write(fits ? said : `${l.name} ${day}`, right - 4, over, true);
          } else if (+dates[last] >= domainMinMs
                     && +dates[last] < domainMaxMs) {
            const left = level.value - points[last][l.k];
            // Never "0.0" for a line still short of it.
            const least = unitScale / 10 ** decimals;
            short.push({ x: xForMs(+dates[last]), y: y(points[last][l.k]),
                         color: l.color,
                         by: (left < least / 2 ? '<' : '')
                           + fmtNum(Math.max(left, least / 2), decimals) });
          }
        }
        // The unit goes where the days ahead are too few to hold it.
        const step = (words) => 18 + 5.6 * words.length;
        const need = short.reduce(
          (sum, s) => sum + step(`${s.by} ${level.unit}`), 0);
        const unit = short.length && short[0].x + need <= right
          ? ` ${level.unit}` : '';
        // The nearest line first, so no bar crosses another's number.
        short.sort((a, b) => a.y - b.y);
        let x = short.length ? short[0].x : 0;
        for (const s of short) {
          x += 9;
          if (s.y > padT + chartH || x > right - 4) continue;
          rule(s.x, s.y, x + 3, s.y, s.color, 'level-foot');
          rule(x, s.y, x, at, s.color, 'level-gap');
          // Beside the bar's middle; under the level where it is short.
          const mid = Math.max((s.y + at) / 2 + 3, at + 11);
          x += 5 + write(s.by + unit, x + 5, mid);
        }
      }
      svg.chartApi.setLevel = to => {
        level = to;
        measure();
        redraw(currentMode());
        onWidth();
      };
      function placeNotes(y) {
        placeLevel(y);
        noteLayer.replaceChildren();
        const add = (tag, attrs, text) => {
          const el = document.createElementNS(SVGNS, tag);
          for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
          if (text) el.textContent = text;
          noteLayer.appendChild(el);
          return el;
        };
        const taken = [];
        const right = padL + chartW, foot = padT + chartH;
        const free = ([a, b, c, d]) => a >= padL && c <= right && b >= padT
          && d <= foot && taken.every(([p, q, r, s]) =>
            c < p || a > r || d < q || b > s);
        const spots = [];
        // No label over a line, a dated guide's included: each step of each
        // line drawn, as the box it fills.
        const inked = markEls.filter(m => m.g.style.display !== 'none')
          .map(m => +m.line.getAttribute('x1')).map(x => [x, padT, x, foot]);
        inked.push(...levelBoxes);
        for (const line of drawnLines()) {
          let last = null;
          points.forEach((p, i) => {
            const v = p[line.k], ms = +dates[i];
            if (v == null || ms < domainMinMs - 2 * DAY_MS
                || ms > domainMaxMs + 2 * DAY_MS) { last = null; return; }
            const at = [xForMs(ms), y(v)];
            if (last) {
              inked.push([Math.min(last[0], at[0]), Math.min(last[1], at[1]),
                          Math.max(last[0], at[0]), Math.max(last[1], at[1])]);
            }
            last = at;
          });
        }
        const clear = ([a, b, c, d]) => inked.every(([p, q, r, s]) =>
          c < p || a > r || d < q || b > s);
        for (const line of drawnLines()) {
          const cut = Date.parse(dashedFrom[line.key]);
          if (line.path && !isNaN(cut)) {
            line.path.setAttribute('d', trace(line.k, y, -Infinity, cut));
            const tail = line.path.cloneNode(false);
            // The line may still be hidden here: applyVisibility shows it
            // after the redraw, and would not know of this copy.
            tail.style.display = '';
            // From the day itself, not the next reading.
            const v = points.reduce((a, p, i) =>
              +dates[i] <= cut && p[line.k] != null ? p[line.k] : a, null);
            const from = v === null || cut < domainMinMs ? ''
              : `M ${xForMs(cut).toFixed(1)},${y(v).toFixed(1)}`;
            const rest = trace(line.k, y, cut);
            tail.setAttribute('d', from
              ? from + rest.replace(/^\s*M/, ' L') : rest);
            breakLine(tail);
            noteLayer.appendChild(tail);
          }
          for (const n of notes) {
            if (!n.label || n.key !== line.key || n.ms < domainMinMs
                || n.ms >= domainMaxMs) continue;
            let v = null;
            points.forEach((p, i) => {
              if (+dates[i] <= n.ms && p[line.k] != null) v = p[line.k];
            });
            if (v === null) continue;
            const px = xForMs(n.ms), py = y(v);
            if (py < padT - 1 || py > foot + 1) continue;
            spots.push({ n, px, py });
          }
        }
        spots.sort((a, b) => b.n.ms - a.n.ms);
        for (const { n, px, py } of spots) {
          const text = add('text', { class: 'note-label' }, n.label);
          // Hidden, a chart measures nothing: then by its letters.
          const wide = text.getComputedTextLength() || 5.6 * n.label.length;
          let placed = false;
          // Under a line that rises, over one that falls (`down`), always
          // at the step's right, a little further off where a neighbour is
          // in the way. At its left only by the plot's right edge: there a
          // name stood over the step before, and read as stranded (user,
          // 2026-12-28).
          const off = [0, 2, 4, 6, 8];
          const late = px + 4 + wide > right;
          const [x, anchorAt] = late ? [px - 4, 'end'] : [px + 4, 'start'];
          const under = off.map(o => [x, py + 12 + o, anchorAt]);
          const over = off.map(o => [x, py - 5 - o, anchorAt]);
          const corners = !!n.down === late
            ? [...under, ...over] : [...over, ...under];
          for (const [tx, ty, anchor] of corners) {
            const a = anchor === 'end' ? tx - wide : tx;
            const box = [a, ty - 8, a + wide, ty + 1];
            if (!free(box) || !clear(box)) continue;
            taken.push(box);
            text.setAttribute('x', tx.toFixed(1));
            text.setAttribute('y', ty.toFixed(1));
            text.setAttribute('text-anchor', anchor);
            placed = true;
            break;
          }
          if (!placed) text.remove();
        }
      }
      function placeToday() {
        placeMarks();
        const x = xForMs(+now);
        todayLine.setAttribute('x1', x.toFixed(1));
        todayLine.setAttribute('x2', x.toFixed(1));
        // Only once the data is more than a day old (user decision
        // 2026-11-13): while it is fresh, where the series ends already says
        // where it stops, and the line only repeated it. `dates` carries the
        // live point and the last check too, so either counts as fresh.
        const newest = dates.length ? +dates[dates.length - 1] : -Infinity;
        const stale = +now - newest > STALE_AFTER_MS;
        // Only strictly inside the plot — on the right edge it would double
        // the frame's own line.
        todayLayer.style.display =
          stale && x > padL + 0.5 && x < W - padR - 0.5 ? '' : 'none';
      }

      // The projection's path: the All projects line's, cloned each
      // redraw (its stroke — the accent alone, its colour beside parts —
      // and its clip), dashed and faint (stats.css .projection-series),
      // drawn after it. Sampled, not one segment, so it is the same line
      // on a log axis. The hover reads it (showProjected).
      const projCb = projData ? ctl('projection-on') : null;
      const projKey = `chart-projection:${location.pathname}`;
      let projPath = null, backPath = null;
      // On or off survives a reload in this tab, as the choice of lines.
      if (projCb) {
        try { projCb.checked = sessionStorage.getItem(projKey) === 'on'; }
        catch (e) { /* storage off */ }
      }
      // One dashed piece of the All projects line, t0 to t1, after it.
      function dashed(from, t0, t1, y) {
        const host = from.n < 0 ? linesPath : overlayPaths[from.n];
        if (!host) return null;
        const N = 48;
        let d = '';
        for (let k = 0; k <= N; k++) {
          const t = t0 + (t1 - t0) * k / N;
          d += `${k ? ' L ' : 'M '}${xForMs(t).toFixed(1)},`
            + `${y(projAt(from, t)).toFixed(1)}`;
        }
        const path = host.cloneNode(false);
        path.classList.add('projection-series');
        path.style.display = '';
        path.setAttribute('d', d);
        breakLine(path);
        host.after(path);
        return path;
      }
      function drawProjection(y) {
        if (projPath) { projPath.remove(); projPath = null; }
        if (backPath) { backPath.remove(); backPath = null; }
        // The back piece, always (user decision 2026-11-17); drawn from
        // the first reading back, so its dashes meet the line with a gap
        // as the forward piece's leave it.
        const back = backFrom();
        if (back) backPath = dashed(back, back.t, back.startMs, y);
        if (!projCb) return;
        // Greyed while there is no All projects line to project.
        projCb.disabled = !projLine(true);
        const from = projFrom();
        if (from) projPath = dashed(from, from.t, projEndMs, y);
        announceProjection();
      }
      // ── The projection for Workshop Stats' Parts (user decision
      // 2026-11-26) ──────────────────────────────────────────────────────
      // The table projects the Total's lines from this chart, never on its
      // own: `chartApi.projection()` is the All projects line's in counts
      // — whatever this chart shows — by the rule above, with today's
      // block and the one after it as the marks engine has them
      // (`projBlocks`, below), and the Projection pill's state. Null until
      // the engine has said, or with nothing to project. Every redraw
      // tells the page (`chart-projection`, bubbling), so the table
      // repaints with the line.
      let projBlocks = null;      // [{startMs, endMs, label}] ×2
      svg.chartApi.projection = () => {
        if (!projData || !projBlocks || !projCb) return null;
        // The payload's totals in the view's points (`points.total`
        // follows whatever line is drawn): the live point's own, past it.
        const vals = idxMap.map(j => j < rawPoints.length
          ? rawPoints[j].total : live ? live.total : null);
        const from = projBase(vals);
        if (!from) return null;
        // The counts at a moment: recorded up to the newest point (the
        // last reading before it), projected after.
        const at = ms => {
          if (ms > from.t) return projAt(from, ms);
          let v = null;
          for (let i = 0; i < vals.length && +dates[i] < ms; i++) {
            if (vals[i] != null) v = vals[i];
          }
          return v;
        };
        return { at, rate: from.rate, blocks: projBlocks,
                 on: projCb.checked,
                 set: on => {
                   if (projCb.checked === on) return;
                   projCb.checked = on;
                   projCb.dispatchEvent(new Event('change'));
                 } };
      };
      function announceProjection() {
        if (!projData) return;
        svg.dispatchEvent(new CustomEvent('chart-projection',
                                          { bubbles: true }));
      }

      function redraw(mode) {
        const s = SCALES[mode] || SCALES.linear;
        if (linesPath) linesPath.setAttribute('d', overlayKeys.length ? '' : trace('total', s.yl));
        overlayPaths.forEach((path, n) => path.setAttribute('d', trace(overlayKeys[n], s.yl)));
        drawProjection(s.yl);
        if (wordsPath) wordsPath.setAttribute('d', trace('words', s.yw));
        leftLabels.forEach((el, i) => { el.textContent = s.labL(i); });
        rightLabels.forEach((el, i) => { el.textContent = s.labR(i); });
        placeToday();
        placeNotes(s.yl);
        if (fitPadLeft()) { redraw(mode); refreshAxis(); onWidth(); }
      }

      // The left margin fits the left labels (source_stats.chart sizes it
      // the same way, for the full-history axis). It never goes below the
      // server's, so only a zoomed axis whose labels run longer ("19.975k")
      // moves the plot.
      function fitPadLeft() {
        const widest = Math.max(0, ...[...leftLabels]
          .map(el => el.textContent.length));
        const np = Math.max(basePadL, Math.round(widest * 5.7) + 10);
        if (np === padL) return false;
        svg.querySelectorAll('line').forEach(l => {
          if (+l.getAttribute('x1') === padL) l.setAttribute('x1', np);
        });
        leftLabels.forEach(el => el.setAttribute('x', np - 6));
        svg.querySelectorAll('.legend-lines')
          .forEach(el => el.setAttribute('x', np));
        padL = np;
        chartW = W - padL - padR;
        placePlot();
        return true;
      }

      // Series visibility — two orthogonal checkboxes. Each hides its path, that
      // axis's labels, and its legend swatch; unchecking both leaves a bare
      // gridded frame.
      const showLines = ctl('series-lines');
      const showWords = ctl('series-words');
      const setVis = (els, on) => els.forEach(el => { if (el) el.style.display = on ? '' : 'none'; });
      function applyVisibility() {
        const lOn = !showLines || showLines.checked;
        if (projPath) projPath.style.display = lOn ? '' : 'none';
        if (emptyChart) {
          // Every line unticked: an empty frame, its axis kept.
          setVis([linesPath, legendLines, wordsPath, legendWords, ...rightLabels], false);
          setVis([...leftLabels], lOn);
          noteLayer.replaceChildren();
          return;
        }
        if (overlayKeys.length) {
          // The picker's swatches are the legend while several lines show.
          setVis([linesPath, legendLines, wordsPath, legendWords, ...rightLabels], false);
          setVis([...overlayPaths, ...leftLabels], lOn);
          return;
        }
        setVis([linesPath, legendLines, ...leftLabels], lOn);
        setVis([wordsPath, legendWords, ...rightLabels], hasWords() && (!showWords || showWords.checked));
      }
      // No words series on this page → the Words checkbox controls nothing.
      if (!wordsPath && showWords) { showWords.checked = false; showWords.disabled = true; }

      // Initial y-scale draw + series visibility (Linear default), then wire the
      // scale + series controls to re-scale / re-filter in place.
      // A share is always drawn linear: the log radio keeps its state but
      // stands aside while Share shows.
      const currentMode = () => !shareOn() && isOn('scale-log') ? 'log' : 'linear';
      const syncScaleRadios = () => ctlGroup('chart-scale').forEach(r => {
        r.disabled = shareOn();
      });
      redraw(currentMode());
      applyVisibility();
      if (liveUrl) {
        const askLive = async () => {
          try {
            const r = await fetch(liveUrl, { cache: 'no-store' });
            if (!r.ok) return;
            const d = await r.json();
            const ms = Date.parse(d.at);
            if (typeof d.total !== 'number' || isNaN(ms)) return;
            if (live && live.ms === ms
                && JSON.stringify(live.values) === JSON.stringify(d)) return;
            live = { ms, total: d.total, values: d };
            liveHook();
            // The Snapshots / Days rebuild: the index space changed.
            loadPoints();
            activeIdx = -1;
            reapply();
            refreshAxis();
          } catch (e) { /* no live point; the line is unchanged */ }
        };
        askLive();
        setInterval(askLive, 300000);
      }
      if (checkedUrl) {
        const askChecked = async () => {
          try {
            const r = await fetch(checkedUrl, { cache: 'no-store' });
            if (!r.ok) return;
            const ms = Date.parse((await r.json()).ts);
            if (isNaN(ms) || ms === checkedMs) return;
            checkedMs = ms;
            loadPoints();
            activeIdx = -1;
            reapply();
            refreshAxis();
          } catch (e) { /* no check time; the line ends at its reading */ }
        };
        askChecked();
        setInterval(askChecked, 300000);
      }
      ctlGroup('chart-scale').forEach(radio => {
        radio.addEventListener('change', () => redraw(currentMode()));
      });
      ctlGroup('chart-unit').forEach(radio => {
        radio.addEventListener('change', () => {
          if (!radio.checked) return;
          const base = unitOn();
          try { sessionStorage.setItem(unitKey, base); }
          catch (e) { /* storage off: not kept */ }
          setUnit();
          reapply();
          // The page's other charts follow; each then finds none left.
          document.querySelectorAll(`input[id^="unit-${base}"]`)
            .forEach(el => {
              if (el.checked) return;
              el.checked = true;
              el.dispatchEvent(new Event('change', { bubbles: true }));
            });
        });
      });
      [showLines, showWords].forEach(cb => cb && cb.addEventListener('change', applyVisibility));
      if (projCb) projCb.addEventListener('change', () => {
        try { sessionStorage.setItem(projKey, projCb.checked ? 'on' : 'off'); }
        catch (e) { /* storage off */ }
        applySpan();
      });

      // Count / delta formatting, shared by the hover readout below and the
      // ledger table. U+2212 MINUS, not a hyphen: the deltas sit in the same
      // tabular-nums column as the counts, and a hyphen is narrower than a digit.
      const DASH = '—';
      // A share reads to one place, its movement in percentage POINTS — a
      // part going from 20% to 22% moved two points, not ten percent.
      const fmtDelta = d => {
        if (!shareOn()) {
          return (d > 0 ? '+' : d < 0 ? '−' : '') + fmtNum(Math.abs(d), decimals);
        }
        const r = Math.abs(d).toFixed(1);
        return (r === '0.0' ? '' : d > 0 ? '+' : '−') + r + ' pt';
      };
      const fmtCount = v => v == null ? DASH
        : shareOn() ? `${v.toFixed(1)}%` : fmtNum(v, decimals);

      // ── X-axis: block / month boundary labels ───────────────────────────
      // Mirrors the lifespan-atlas clock view: a faint boundary gridline at each
      // period START + the unit label (block no. / month) centred
      // at the period MIDPOINT. Blocks is the default. The math comes from the
      // shared event-marks engine (引擎 Engines/event-marks) — the SAME module the
      // Atlas uses — so the numbers agree. Loaded via dynamic import so an
      // engine-load failure disables only the x-axis, not the table sorting.
      const EN_MONTHS = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
      const clampX = x => Math.max(padL, Math.min(W - padR, x));
      let boundaries = [];
      try { boundaries = JSON.parse(svg.dataset.chartBlockBoundaries || '[]'); } catch (e) { boundaries = []; }
      let phaseBnd = [];
      try { phaseBnd = JSON.parse(svg.dataset.chartPhaseBoundaries || '[]'); } catch (e) { phaseBnd = []; }

      // Likewise the unit axis: its boundary lines are placed against the
      // domain, which moves when the first point does (a day starts at
      // midnight, its first snapshot later). (`refreshAxis` is declared
      // beside padL: redraw may call it before this point runs.)

      // The ledger (event-marks/ledger.js) is the marks engine's sibling: it
      // slices the range into periods of one unit (the same walk the axis
      // labels use; user decision 2026-11-08 took away the Table view that
      // read the series at each period's close). One Promise.all, so both
      // fail together if the engine is unreachable.
      Promise.all([
        import('../../引擎 Engines/event-marks/marks.js'),
        import('../../引擎 Engines/event-marks/ledger.js'),
      ]).then(([marks, ledger]) => {
        // Engine loaded → the server date fallbacks give way to unit labels.
        svg.querySelectorAll('.x-date-fallback').forEach(el => el.remove());
        // Today, not the domain end: the context's synthetic current block is
        // sized off todayMs, exactly as the atlas Blocks view sizes it.
        // projLen and the day are the shared rules (2026-10-18): the
        // me.yaml projection, resolved server-side into
        // data-chart-block-proj (empty = the personal average), and TODAY
        // as the 04:00 sleep day on the block grid (since 2026-11-03) — not
        // the raw instant.
        const projLen = svg.dataset.chartBlockProj ? Number(svg.dataset.chartBlockProj) : undefined;
        const blockCtx = marks.computeBlockContext(boundaries, marks.localTodayDayMs(now), projLen);
        // Draw to the end of the current blocks (user decision 2026-09-30):
        // the engine's currentBlocks, the segmenting the atlas Blocks view's
        // Current section uses — the block containing today, or, when its end
        // is not recorded yet, today's slot N AND the projected N+1. So the
        // chart can never stop short of or run past what the atlas calls
        // current. Whatever unit the axis shows — the extent must not jump
        // when the reader toggles Blocks → Months. No blocks (an unmounted
        // data vault) → no window, and the axis ends at now as before.
        const current = marks.currentBlocks(blockCtx);
        const win = marks.currentBlocksWindow(blockCtx);
        if (win) winEndMs = win.endMs;
        // Zoom's blocks: from the one holding the first reading to the one
        // after today's (user decision 2026-11-16), each labelled as the
        // axis labels it ("21", "*23"). It opens on the last three. The
        // projection runs to the same end.
        if (win && current.length) {
          const today = current.find(b => b.startMs <= blockCtx.todayMs
                                         && blockCtx.todayMs < b.endMs)
            || current[0];
          const after = marks.getBlockMarksInRange(
            today.endMs, today.endMs, blockCtx)
            .find(b => b.startMs === today.endMs);
          const zoomEnd = after ? after.endMs : win.endMs;
          const from = Math.min(dates.length ? +dates[0] : Infinity,
                                backSpan ? backSpan.fromMs : Infinity,
                                current[0].startMs);
          zoomBlocks = marks.getBlockMarksInRange(from, zoomEnd - 1,
                                                  blockCtx)
            .filter(b => b.startMs < zoomEnd)
            .map(b => ({ startMs: b.startMs, endMs: b.endMs,
                         label: marks.formatBlockText(b.label) }));
          if (zoomBlocks.length) {
            const last = Math.max(0, zoomBlocks.length - ZOOM_BLOCKS);
            const kept = zoomBlocks.findIndex(
              b => b.startMs === keptWin.zoom);
            zoomPos = kept < 0 ? last : Math.min(kept, last);
            setZoomPair();
          }
          if (projData && after) {
            projEndMs = after.endMs;
            // Labelled as Zoom's blocks are (the axis's "*23").
            projBlocks = [today, after].map(b => {
              const z = zoomBlocks.find(zb => zb.startMs === b.startMs);
              return { startMs: b.startMs, endMs: b.endMs,
                       label: z ? z.label : '' };
            });
          }
          if (zoomOn() || projOn()) applySpan();
          announceProjection();
        }
        if (!yr && winEndMs > domainMaxMs) {
          domainMaxMs = winEndMs;
          redraw(currentMode());
          refreshCrosshair();
        }
        // A period-boundary gridline at x: faint, solid, full plot height. ONE
        // style for every boundary — the axis layer's and the chart's end.
        const boundaryLine = x => {
          const line = document.createElementNS(SVGNS, 'line');
          line.setAttribute('x1', x.toFixed(1)); line.setAttribute('x2', x.toFixed(1));
          line.setAttribute('y1', padT); line.setAttribute('y2', H - padB);
          line.setAttribute('stroke', 'currentColor'); line.setAttribute('stroke-opacity', '0.08');
          return line;
        };
        // …and, in Blocks mode only, closes on a boundary line like any
        // other: the right edge IS a block boundary, so the Blocks axis draws
        // it (drawXAxis, below). Under Phases / Months that edge is
        // no boundary of theirs, so nothing is drawn there.
        const currentBlocksEndLine = () => {
          if (yr || !win || win.endMs < domainMaxMs) return null;
          const endLine = boundaryLine(xForMs(win.endMs));
          endLine.setAttribute('class', 'current-blocks-end');
          const last = current[current.length - 1];
          const tip = document.createElementNS(SVGNS, 'title');
          tip.textContent = `End of block ${last.blockIndex}`
            + ` · ${new Date(win.endMs).toISOString().slice(0, 10)}`
            + (last.recorded ? '' : ' (projected)');
          endLine.appendChild(tip);
          return endLine;
        };
        // Website version phases: [iso, label] pairs → { startMs, label }.
        const phases = phaseBnd.map(([iso, label]) => ({ startMs: marks.isoToDayMs(iso), label }));
        const labelY = H - padB + 16;
        // The engine returns numbers (month index, block label);
        // naming is ours. `long` is the table's form, which must stand alone
        // in a column — "Sep" under an axis is fine, "Sep 2026" in a row is
        // needed — while the axis keeps the short form it always had.
        const labelFor = (p, long) => {
          if (p.unit === 'months') return long ? `${EN_MONTHS[p.monthIndex]} ${p.calendarYear}` : EN_MONTHS[p.monthIndex];
          if (p.unit === 'blocks') {
            // The atlas's block syntax: "*23" for a projected block.
            const text = marks.formatBlockText(p.label);
            return long ? `Block ${text}` : text;
          }
          return p.label; // phases carry their own "p0.4"
        };
        // Periods of one unit overlapping the data range, already filtered to
        // those that overlap: the engine emits one period early (for the Atlas
        // ring's midpoint labels), which on a linear axis would otherwise clamp
        // a non-overlapping label (e.g. a month before the first snapshot)
        // onto the left edge.
        // `endMs` defaults to the chart's domain.
        const periodsFor = (mode, endMs = domainMaxMs) =>
          ledger.periodsFor(mode, domainMinMs, endMs, { blockCtx, phases });
        // The day count under a Blocks / Phases mark and in the table's Days
        // column — the engine's periodDays, printed the way the atlas Blocks
        // view prints its rows: "57d" a known length, "12d+" still running
        // (days so far), "~54d" a projected block. Months carry none:
        // their lengths are a given, so a January has its YEAR there
        // instead (user decision 2026-12-28), however narrow it is. (No Weeks on any chart since
        // 2026-11-29, user decision: source_stats.chart.)
        const DAYS_UNITS = ['blocks', 'phases'];
        const fmtDays = p => {
          const r = marks.periodDays(p, +now);
          return r.kind === 'elapsed' ? `${r.days}d+` : r.kind === 'projected' ? `~${r.days}d` : `${r.days}d`;
        };
        const ticksFor = mode => periodsFor(mode).map(p => ({
          ...p, text: labelFor(p, false),
          days: DAYS_UNITS.includes(mode) ? fmtDays(p) : '',
          year: p.unit === 'months' && p.monthIndex === 0
            ? String(p.calendarYear) : '',
        }));
        function drawXAxis(mode) {
          const existing = svg.querySelector('.x-axis-layer');
          if (existing) existing.remove();
          const layer = document.createElementNS(SVGNS, 'g');
          layer.setAttribute('class', 'x-axis-layer');
          if (mode === 'blocks') {
            const endLine = currentBlocksEndLine();
            if (endLine) layer.appendChild(endLine);
          }
          for (const t of ticksFor(mode)) {
            const bx = xForMs(t.startMs);
            // Boundary gridline — only when it lands strictly inside the plot,
            // and, for blocks, only where the Clock ring would draw its tick
            // (event-marks boundaryTickShown — one rule for both surfaces):
            // the boundary between today's block and the next is not drawn
            // while it is a projection, so the chart never rules a line at a
            // transition nobody has dated.
            const drawn = mode !== 'blocks' || marks.boundaryTickShown(t.blockIndex, blockCtx);
            if (drawn && bx > padL + 0.5 && bx < W - padR - 0.5) {
              layer.appendChild(boundaryLine(bx));
            }
            // Label centred at the period midpoint, clamped into the plot so an
            // edge period whose midpoint is off-range still shows its number.
            if (t.text) {
              const txt = document.createElementNS(SVGNS, 'text');
              txt.setAttribute('x', clampX(xForMs(t.midMs)).toFixed(1));
              txt.setAttribute('y', labelY);
              txt.setAttribute('text-anchor', 'middle'); txt.setAttribute('font-size', '10');
              txt.setAttribute('fill', 'currentColor'); txt.setAttribute('fill-opacity', '0.75');
              txt.textContent = t.text;
              layer.appendChild(txt);
            }
            // Its length, smaller and fainter, on a second line — only where
            // the period is wide enough to hold the text (a three-day phase
            // at the start of the log is not), so counts never collide
            // before the labels above them do.
            const under = t.year || t.days;
            if (under) {
              const visW = xForMs(Math.min(t.endMs, domainMaxMs)) - xForMs(Math.max(t.startMs, domainMinMs));
              if (t.year || visW >= under.length * 5 + 6) {
                const sub = document.createElementNS(SVGNS, 'text');
                sub.setAttribute('class', 'x-days');
                sub.setAttribute('x', clampX(xForMs(t.midMs)).toFixed(1));
                sub.setAttribute('y', labelY + 10);
                sub.setAttribute('text-anchor', 'middle'); sub.setAttribute('font-size', '9');
                sub.setAttribute('fill', 'currentColor'); sub.setAttribute('fill-opacity', '0.65');
                sub.textContent = under;
                layer.appendChild(sub);
              }
            }
          }
          // Behind the series paths (just after the plot's shade) so
          // gridlines don't cross them.
          behind(layer);
        }
        const xMode = () =>
          isOn('xaxis-months') ? 'months' :
          isOn('xaxis-phases') ? 'phases' :
          isOn('xaxis-blocks') ? 'blocks' :
          'months';  // no toggle present (e.g. app-stats) → sensible month labels
        drawXAxis(xMode());
        ctlGroup('chart-xaxis').forEach(radio => {
          radio.addEventListener('change', () => drawXAxis(xMode()));
        });
        refreshAxis = () => drawXAxis(xMode());
      }).catch(err => {
        // Log it: a throw anywhere in the axis setup lands here too,
        // and silence once hid a dead axis behind the fallback dates.
        console.error('stats-table: event-marks engine step failed', err);
        // Engine unavailable → keep the server date fallbacks; refresh the
        // right-edge label to the live "now" (its old build-time behaviour).
        const lbl = svg.querySelector('text.x-label-right');
        if (lbl) {
          const yyyy = now.getUTCFullYear();
          const mm = String(now.getUTCMonth() + 1).padStart(2, '0');
          const dd = String(now.getUTCDate()).padStart(2, '0');
          lbl.textContent = `${yyyy}-${mm}-${dd}`;
        }
      }).finally(() => {
        // NO FLASH (user decision 2026-10-19). The server draws the whole
        // history; this script narrows it to the year and redraws the axis.
        // stats.css keeps the plot hidden until this attribute is set, so
        // the full-length line is never painted first. Set once the axis
        // is settled either way — engine loaded or not.
        svg.dataset.chartReady = '1';
      });

      // ── Hover crosshair: vertical guide + per-series readout ─────────────
      // Snaps to the NEAREST snapshot rather than interpolating along the
      // segment under the cursor: the series are straight lines between real
      // builds, so a value read off a segment's interior would be invented.
      // Every readout is therefore a real (timestamp, lines, words) triple
      // straight out of data-chart-points.
      //
      // Nothing positional is cached: redraw() rewrites each path's `d` on
      // every scale change, so geometry is recomputed from live state (via
      // SCALES[currentMode()]) on each move and on each toggle.
      // The readout sits BELOW the chart in normal flow, never floating over
      // the plot: the series are dense (thousands of builds on a mature log),
      // so a box tracking the cursor would cover the very curve being read.
      // Its height is reserved whether or not a point is active — it toggles
      // visibility, not display — so hovering never reflows the page.
      const wrap = document.createElement('div');
      wrap.className = 'chart-hover-wrap';
      svg.parentNode.insertBefore(wrap, svg);
      wrap.appendChild(svg);
      const readout = document.createElement('div');
      // ch-grid: the column-aligned, row-per-series readout (stats.css).
      // The other consumer of .chart-readout (site-log-rings) emits a single
      // line of prose and keeps the plain flex layout.
      readout.className = 'chart-readout ch-grid';
      wrap.appendChild(readout);
      // BESIDE THE GRAPH, INSIDE THE COLUMN (user decision 2026-11-05): the
      // graph narrows and the readout takes a fixed column on its right, so
      // the pair is as wide as the rest of the page (stats.css .ch-side). The
      // SVG scales with its box, so its text shrinks with it — accepted. On
      // a column under 35rem (a phone) the readout goes back underneath. The
      // test reads only the column's width, never the readout's content, so
      // ticking a line cannot flip it. (In the margin beyond the column, on
      // wide windows only, earlier the same day.)
      // Beside it, the bars split too (user decision 2026-11-08): the pills
      // over the graph alone, the year and the picker over the readout —
      // both moved into the wrap's grid (stats.css .ch-side areas). Under
      // it, they go back above the wrap as before.
      let navRow = null;
      // Only the bar render_section put right ahead of this chart moves; a
      // lone bar a page placed elsewhere by hand stays where it was put.
      const ownBar = !!controls && wrap.previousElementSibling === controls;
      const placeBars = () => {
        const side = wrap.classList.contains('ch-side');
        if (side) {
          if (navRow) wrap.prepend(navRow);
          if (ownBar) wrap.prepend(controls);
        } else {
          if (navRow) wrap.before(navRow);
          if (ownBar) (navRow || wrap).after(controls);
        }
      };
      const placeReadout = () => {
        const w = wrap.getBoundingClientRect().width;
        if (!w) return;                  // a hidden chart: keep the last place
        const rem = parseFloat(
          getComputedStyle(document.documentElement).fontSize);
        const side = w >= 35 * rem;
        if (side === wrap.classList.contains('ch-side') && wrap.dataset.placed)
          return;
        wrap.dataset.placed = '1';
        wrap.classList.toggle('ch-side', side);
        placeBars();
      };
      placeReadout();
      window.addEventListener('resize', placeReadout);

      // ── DRAWN AT ITS OWN WIDTH (user decision 2026-11-05) ───────────────
      // The server draws at a nominal 800 wide; here the drawing takes the
      // box's real width, one unit per CSS pixel, so its text is the same
      // size in a full column, beside the readout and on a phone, and its
      // height never changes — it is not a picture scaled to fit. Until
      // then the whole drawing scaled with its box. What sits against the
      // right edge moves with it: the server's horizontal gridlines, the
      // Words labels and legend, the last date, the plot's clip; the rest
      // (paths, axis, marks, crosshair) is redrawn from W.
      function setChartWidth(nw) {
        nw = Math.round(nw);
        if (!(nw > padL + padR) || nw === W) return false;
        const old = W, d = nw - old;
        svg.querySelectorAll('line').forEach(l => {
          if (+l.getAttribute('x1') === padL
              && +l.getAttribute('x2') === old - padR) {
            l.setAttribute('x2', nw - padR);
          }
        });
        svg.querySelectorAll('.y-label-right, .legend-words, .x-label-right')
          .forEach(el => el.setAttribute('x', +el.getAttribute('x') + d));
        W = nw;
        chartW = W - padL - padR;
        placePlot();
        svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
        return true;
      }
      function fitWidth() {
        const cs = getComputedStyle(svg);
        const box = svg.getBoundingClientRect().width;
        if (!box) return;               // a hidden chart: drawn when shown
        const inner = box - parseFloat(cs.paddingLeft)
          - parseFloat(cs.paddingRight) - parseFloat(cs.borderLeftWidth)
          - parseFloat(cs.borderRightWidth);
        if (!setChartWidth(inner)) return;
        redraw(currentMode());
        refreshAxis();
        onWidth();
      }
      fitWidth();
      // Any change of the box's width — the window, the readout moving
      // beside it or back, a fold opening, a chart taking its turn — redraws.
      // On the next frame: redrawing inside the observer's own callback
      // resizes what it watches, the loop browsers warn about.
      if (window.ResizeObserver) new ResizeObserver(() => {
        requestAnimationFrame(() => { placeReadout(); fitWidth(); });
      }).observe(wrap);

      // Crosshair layer is APPENDED (not inserted first like .x-axis-layer):
      // the guide and its markers read on top of the series, not behind them.
      const chLayer = document.createElementNS(SVGNS, 'g');
      chLayer.setAttribute('class', 'crosshair-layer');
      chLayer.style.display = 'none';
      const chLine = document.createElementNS(SVGNS, 'line');
      chLine.setAttribute('class', 'ch-line');
      chLine.setAttribute('y1', padT);
      chLine.setAttribute('y2', H - padB);
      chLayer.appendChild(chLine);
      const mkDot = cls => {
        const c = document.createElementNS(SVGNS, 'circle');
        c.setAttribute('class', `ch-dot ${cls}`);
        c.setAttribute('r', '3.5');
        chLayer.appendChild(c);
        return c;
      };
      const chDotLines = mkDot('ch-dot-lines');
      const chDotWords = mkDot('ch-dot-words');
      // The guide's day after today (placeDate): at the top, to
      // the right of the guide, as a mark's label sits (user decision
      // 2026-12-18: "date to the right on the top like repository built";
      // not in the readout's heading, which dates the numbers under it).
      const chDate = document.createElementNS(SVGNS, 'text');
      chDate.setAttribute('class', 'ch-date');
      chDate.setAttribute('y', padT + 10);
      chDate.style.display = 'none';
      chLayer.appendChild(chDate);
      svg.appendChild(chLayer);

      // Readouts follow the series checkboxes — a hidden series contributes
      // neither a marker nor a tooltip row.
      const linesOn = () => !showLines || showLines.checked;
      const wordsOn = () => hasWords() && (!showWords || showWords.checked);

      const p2 = n => String(n).padStart(2, '0');
      // Two labelling modes, set by the server or by the Days radio
      // (loadPoints):
      //   • full  — snapshots are stored UTC and rendered in LOCAL time, which
      //     is what "when was I working" means to the reader. Unlabelled.
      //   • daily — the points are one per day and stamped midnight UTC, so
      //     they carry no real clock. Read the ISO date straight off the
      //     string: passing it through Date would print an invented 00:00 and,
      //     for any reader west of UTC, roll the date back a day.
      const fmtWhen = i => {
        if (dayGranular && !points[i].live && !points[i].checked) {
          return points[i].ts.slice(0, 10);
        }
        const d = dates[i];
        return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())} ` +
               `${p2(d.getHours())}:${p2(d.getMinutes())}`;
      };

      // Only points inside the window answer the pointer.
      function nearestIndex(vbX) {
        let best = -1, bestD = Infinity;
        for (let i = 0; i < points.length; i++) {
          const t = +dates[i];
          if (t < domainMinMs || t >= domainMaxMs) continue;
          const d = Math.abs(xs(dates[i]) - vbX);
          if (d < bestD) { bestD = d; best = i; }
        }
        return best;
      }

      // ── The 24h and today columns ───────────────────────────────────────
      // The readout's last columns (user decision 2026-11-08; one rolling
      // 24h before): `24h`, how much each count moved over the last whole
      // SLEEP day, 04:00 to 04:00, and `today`, over its own sleep day so
      // far — both read from the moment the heading reports, the hovered
      // snapshot or the newest build at rest, never the reader's clock: a
      // "today" under a line reporting a build from March would be two
      // moments stacked in one box.
      //
      // The figure at an edge is the newest snapshot before it, and that is
      // EXACT: the counts are a step function, changing only where a build
      // recorded a snapshot. A quiet fortnight means that snapshot is a
      // fortnight old and the change is correctly zero. In Days mode every
      // point is a sleep day, so `24h` is the day's change over the day
      // before, and `today` is not drawn. The [from, to] pair per point
      // (span24, spanToday) is built with the points, in loadPoints.
      // WHAT IS NEW IS GROWTH ON THE DAY IT IS CREATED (user decisions
      // 2026-12-03, reversing 2026-11-28's baseline: "it should be
      // counted as if it's written all in the date where it's created"):
      // a new project's first count is its part's change that day, and a
      // row with no reading at a window's start reads its whole count
      // there, in brackets — the next day it is the 24h's, and today's a
      // plain change. The Total counts both. workshop.change, the
      // Noticeboard card's, agrees.
      const isTotal = key => key === 'total'
        || roRows.some(r => r.key === '' && r.k === key);
      // A part's first reading inside the window (not the Total's).
      const firstIn = (span, key) => !!span && !isTotal(key)
        && points[span[0]][key] == null && points[span[1]][key] != null;
      const change = (span, key) => {
        if (!span) return null;
        const a = points[span[0]][key];
        const b = points[span[1]][key];
        if (firstIn(span, key)) return b;
        if (a == null || b == null) return null;
        return b - a;
      };
      // AT REST, THIS MOMENT (user request 2026-12-04: the Noticeboard
      // card read today 0 while this readout still read yesterday's
      // +7,023). Unhovered, the newest point's `24h` and `today` are
      // counted at NOW, as board_feed._day_changes counts the card's:
      // changeSpans over the readings plus this moment, whose figure is
      // the newest reading's. Past 04:00 with no reading yet, today is
      // 0. The line itself still ends at its reading (or check).
      // Only the tail is passed: the edges lie within two sleep days.
      function spansNow() {
        const n = dates.length;
        const nowMs = Math.max(Date.now(), +dates[n - 1]);
        let k = n - 1;
        while (k > 0 && +dates[k] >= nowMs - 3 * DAY_MS) k--;
        const ms = dates.slice(k).map(d => +d);
        const s = dayCut.changeSpans([...ms, nowMs], TZ)[ms.length];
        const at = sp => sp && [sp[0] + k, Math.min(sp[1] + k, n - 1)];
        return [at(s.day), at(s.today)];
      }
      // The `today` column: snapshots, or a live point — a day per point
      // (the Days view, a public page) has no today of its own (user
      // decisions 2026-11-08, 2026-11-22), so a past day reads a dash
      // there, and the column stays put on a hover.
      const todayOn = () => !dayGranular
        || (points.length > 0 && !!points[points.length - 1].live);
      // A change as the readout writes it: a part's first reading in
      // the window is its count, in brackets, unsigned (as the table's
      // first block, `blk-first`).
      const changeText = (span, k, d) => d === null ? DASH
        : firstIn(span, k) ? `(${fmtCount(d)})` : fmtDelta(d);

      // ── Pinned value columns ──────────────────────────────────
      // Counts are not all the same width (41,578 → 115,793), so an auto track
      // resizes as the pointer moves and shunts everything to its right along
      // with it — on a series this dense, a permanent shimmer under the cursor.
      // Each value column is measured ONCE against the widest string it will
      // ever hold — its longest count, its longest delta, or the dash — and
      // pinned there, so only the digits change while the layout holds still.
      // Measured with a probe carrying .ch-val rather than with a canvas, so it
      // inherits the real font and tabular-nums instead of a reconstruction.
      // Per series and per column (count, exponent, delta): the readout pins
      // each column to the widest of the series it is showing.
      const colW = {};
      // THE FLOOR EVERY SELECTION SHARES (user request 2026-11-08: ticking
      // `total` moved the key column). The key and count tracks are never
      // narrower than the widest key any series may show — `total` and
      // every part's code, set by the line picker (keyFloorHtml) — and the
      // widest count of the totals, which no part exceeds. The readout sits
      // flush right beside the graph, so a track that grew with the rows
      // showing pushed everything left of it.
      let keyFloorHtml = [];
      const floor = { key: 0, count: 0 };
      // Logarithmic shows each count as its natural log, `e^10.000`, in the
      // count's place, the `e^` grey (user decisions 2026-11-05; it ran
      // after the count, `· e^10.00`, earlier the same day): the axis is in
      // ln steps, so this is the reading in the axis's own terms. Three
      // places (user decision 2026-11-05; two earlier that day): 0.001 is
      // 0.1% growth, so a quiet day still moves it. The column is pinned to the wider of the two forms, so
      // switching scale never moves the readout or the graph beside it.
      const lnOn = () => currentMode() === 'log';
      const lnText = v => v > 0 ? `e^${Math.log(v).toFixed(3)}` : DASH;
      const lnHtml = v => v > 0
        ? `<span class="ch-e">e^</span>${Math.log(v).toFixed(3)}` : DASH;
      // Its 24h change is the exponent's — ln now − ln 24h ago, no `e^`
      // again — in thousandths, always: `+12`, under a `24h (×10⁻³)` heading
      // (user decisions 2026-11-05; `+0.012`, then `+12×10⁻³` on every row,
      // earlier the same day). 1×10⁻³ is about 0.1% growth. The heading's
      // `(×10⁻³)` is grey like the `e^` — bracketed, the usual form for a
      // heading's multiplier, so it cannot read as "24h times" — and a
      // change that rounds to nothing is a bare 0, as the counts' is.
      // `today` takes the same multiplier. Since 2026-11-08 each change
      // column has its own, on a line of its own under its heading (user
      // requests: narrower columns — `today (×10⁻³)` set the column's
      // width on the linear scale too — then one under 24h as well; a
      // single one spanning both read as today's alone).
      const LN_MULT = '(×10⁻³)';
      const lnChange = (span, key) => {
        if (!span) return DASH;
        const u = points[span[0]][key];
        const v = points[span[1]][key];
        if (!(v > 0) || !(u > 0)) return DASH;
        const n = Math.round(1000 * (Math.log(v) - Math.log(u)));
        return n === 0 ? '0' : (n > 0 ? '+' : '−') + Math.abs(n);
      };
      // EVERY WIDTH IN ONE READ (2026-11-23): each text goes into one hidden
      // box and the box is measured once. A single probe rewritten and read
      // per text forced a style pass each time, ~800 ms of Workshop Stats'
      // load. Only a series' extremes can be its longest text, so only they
      // are formatted.
      function pinColumns() {
        const box = document.createElement('div');
        box.style.cssText = 'position:absolute;visibility:hidden;display:flex;'
          + 'flex-direction:column;align-items:flex-start;white-space:pre';
        const asked = new Map();
        const ask = (text, cls = 'ch-val', isHtml = false) => {
          const id = `${cls}\n${isHtml}\n${text}`;
          let el = asked.get(id);
          if (!el) {
            el = document.createElement('span');
            el.className = cls;
            if (isHtml) el.innerHTML = text; else el.textContent = text;
            box.append(el);
            asked.set(id, el);
          }
          return el;
        };
        const longest = strs => strs.reduce((a, b) => b.length > a.length ? b : a, '');
        // [the longest count, the longest exponent] of a series.
        const widest = (list, key) => {
          let lo = Infinity, hi = -Infinity, pos = Infinity;
          for (const q of list) {
            const v = q[key];
            if (v == null) continue;
            if (v < lo) lo = v;
            if (v > hi) hi = v;
            if (v > 0 && v < pos) pos = v;
          }
          if (hi === -Infinity) return [DASH, DASH];
          return [longest([fmtCount(hi), fmtCount(lo)]),
                  longest([lnText(hi), lnText(pos === Infinity ? hi : pos)])];
        };
        // A change column is as wide as a change of four digits (−9,999;
        // −9.99 on a chart with decimals, −99.9 pt for a share), whatever
        // the history holds (user requests 2026-11-08: "24h and today would
        // ever only likely be 4 digits", and the width must not move): the
        // same before day_cut has landed, when every change is a dash, as
        // after. A rarer, bigger change runs into the gap beside it.
        const unit = (plain ? 9999 : 10 - 10 ** -decimals) * unitScale;
        const wide = [`−${fmtNum(unit, decimals)}`, DASH];
        if (shareKeys.length) wide.push('−99.9 pt');
        const changes = head => [...wide, head]
          .map(t => ask(t, 'ch-val ch-d'));
        const columns = ['total', 'words', ...roRows.map(r => r.k)]
          .map(key => ({
            key,
            count: [...widest(points, key), DASH].map(t => ask(t)),
            delta: changes('24h'),
            today: changes('today'),
            // Every name its row can show: its own, and its `notes`'.
            names: roRows.filter(r => r.k === key && r.key !== '')
              .flatMap(r => [r.label, ...notes.filter(
                n => n.key === r.key && n.name && !n.wait).map(n => n.name)])
              .map(t => ask(t, 'ch-name')),
          }));
        const keys = keyFloorHtml.map(h => ask(h, 'ch-key', true));
        const totals = shareOn() ? []
          : widest(rawPoints, 'total').map(t => ask(t));
        readout.appendChild(box);
        const px = new Map();
        for (const el of asked.values()) {
          px.set(el, el.getBoundingClientRect().width);
        }
        box.remove();
        const most = els => Math.ceil(
          els.reduce((w, el) => Math.max(w, px.get(el)), 0));
        for (const { key, count, delta, today, names } of columns) {
          colW[key] = {
            count: most(count), delta: most(delta), today: most(today),
            name: most(names),
          };
        }
        floor.key = most(keys);
        floor.count = most(totals);
      }

      // ONE ROW PER SERIES (user decision 2026-11-05): a heading row — the
      // moment being read, and `24h` over the change column — then each
      // visible series as key · count · exponent (Logarithmic only) · 24h
      // change. Series ran side by side, the changes on a second row, until
      // then; with several parts and their exponents that row ran off the
      // box. Ticking a series now adds a row, so the page below moves on a
      // tick, never on a hover.
      // Counts are always the raw values: the Log toggle changes the axis, not
      // what the number is — except that Logarithmic writes it as its
      // exponent (lnHtml).
      // A point predating word tracking has words == null and reads as a dash
      // rather than dropping its row.
      // `proj` — {ms, v, k, rate}: a moment on the projection instead of
      // point i (user decision 2026-11-16): its date marked *, the All
      // projects line's projected value (under its key `k`), its rate a
      // day under 24h, no today; any part beside it a dash.
      function renderReadout(i, proj, atRest) {
        // At rest on the newest point: the changes at this moment.
        const [s24, sToday] = atRest && !proj && !dayGranular && dayCut
          && i === points.length - 1 && i >= 0
          ? spansNow() : [span24[i], spanToday[i]];
        // A projection is a guess: whole lines, whole lines a day (user
        // decision 2026-11-16); a share keeps its place.
        const whole = v => shareOn() ? v : Math.round(v);
        // A projection is the All projects line's: its row's key, where
        // every line has a row.
        const totRow = roRows.find(r => r.key === '');
        const pk = !proj ? null : totRow ? totRow.k : proj.k;
        const p = proj ? { [pk]: whole(proj.v) } : points[i];
        const ln = lnOn();
        // A part's share on its name line: whole percent, a LABEL beside
        // the count (source_stats.shares `LABEL`, user decisions
        // 2026-11-05 and again 2026-11-28; one place for a few hours that
        // day) — Share mode's own figures are the ones read to a tenth,
        // `fmtCount`. Its own cell in the change's
        // column, right-aligned so the percentages line up; no dot before
        // it — the column already sets it apart from the name (user
        // decisions 2026-11-05). Each part rounded on its own, halves up
        // — source_stats.shares' rule, which the Parts table and the Hub
        // widget take from there (user decision 2026-11-28).
        const fmtShare = v => v == null ? ''
          : `<span class="ch-pct">${Math.round(v)}%</span>`;
        // [css class, key html, series key, name line beneath or '',
        //  roRows index — what a click on the row ticks]
        const rows = [];
        if (roRows.length) {
          const parts = [], apart = [], tot = [], foot = [];
          // Largest first (user decision 2026-12-23): by each line's newest
          // reading, never the hovered one, so no row moves under the
          // pointer. `n` stays the roRows index a click reads.
          const seq = roRows.map((r, n) => [r, n]);
          if (roLargest) {
            seq.sort(([a], [b]) => (b.newest ?? -1) - (a.newest ?? -1));
          }
          seq.forEach(([r, n]) => {
            const on = linesOn() && r.drawn;
            // The bar's Hide unticked (user decision 2026-11-17).
            if (!on && roHideOff) return;
            const sw = '<span class="ch-swatch"'
              + (on ? ` style="background:${r.color}"` : '') + '></span>';
            // The total wears .ch-sum: bold, the Noticeboard widget's
            // format; the footer's rows (Raw Code) do not (user
            // decisions 2026-11-18).
            const sum = r.key === '' ? ' ch-sum' : '';
            // The total's word is set as a code wherever the parts have
            // none, so ONE rule (stats.css `.ch-code`) makes it bold on
            // every page, as on Workshop Stats (user decision 2026-11-29).
            const code = r.code || (r.key === '' ? r.label : '');
            (r.key === '' ? tot : r.foot ? foot
              : r.apart ? apart : parts).push([
              (on ? 'ch-f-line' : 'ch-f-line ch-off') + sum,
              code || r.twoLine ? `${sw}<span class="ch-code">${code}</span>`
                : sw + r.label,
              r.k, (r.code || r.twoLine) && r.key !== ''
                ? [(!proj && (noteAt(r.key, +dates[i]) || {}).name)
                   || r.label, fmtShare(p[r.share])] : '',
              n, r.still]);
          });
          // The totals after the parts, under a grey rule, as the
          // Noticeboard widget has them (user decision 2026-11-05) — the
          // rule only beneath parts. A row the table keeps in its footer
          // below the Total (Workshop Stats' Raw Code, outside the total)
          // follows it here too (user decision 2026-11-17).
          rows.push(...parts);
          // Between the two, a part set apart (data-series-apart: Workshop
          // Stats' Digital Infrastructure, user decision 2026-12-31), a
          // rule above it and one below.
          for (const more of [apart, [...tot, ...foot]]) {
            if (rows.length && more.length) rows.push(['rule']);
            rows.push(...more);
          }
          if (wordsOn() && !overlayKeys.length) {
            rows.push(['ch-f-words', 'Words', 'words']);
          }
        } else {
          // A chart with no rows' lines (a Size, the Atlas's Words) shows
          // its one line as every page's Total row (user decision
          // 2026-11-29): swatch, the word in bold, the figures. The
          // measure's name stays on the axis.
          if (linesOn()) {
            rows.push(['ch-f-line ch-sum',
                       '<span class="ch-swatch" style="background:'
                       + 'var(--accent, #7c9ef5)"></span>'
                       + `<span class="ch-code">${TOTAL_LABEL}</span>`,
                       'total']);
          }
          if (wordsOn()) rows.push(['ch-f-words', 'Words', 'words']);
        }
        const two = todayOn();
        // A projected moment wears a * before its date, as a projected
        // block's number does on the axis (*23); it hangs outside the
        // heading, so the readout never moves between past and future.
        const head = proj
          ? `<span class="ch-proj">*</span>${fmtDay(proj.ms)} 04:00`
          : fmtWhen(i);
        // LARGEST FIRST, above the counts it sorts (user decision
        // 2026-12-23): the tables' own marks, a faint ↕ in the usual
        // order and ↓ in the accent while on (stats.css). Only where
        // there are parts to order.
        const sortable = roRows.filter(r => r.key !== '' && !r.foot);
        const sort = sortable.length < 2 ? ''
          : '<button type="button" class="ch-sort" title="Largest first" '
            + `aria-label="Largest first" aria-pressed="${roLargest}">`
            + `${roLargest ? '↓' : '↕'}</button>`;
        let html = '<span class="ch-when ch-head">'
          + `<span>${head}</span>${sort}</span>` +
          '<span class="ch-when ch-since">24h</span>' +
          (two ? '<span class="ch-when ch-since">today</span>' : '') +
          (ln ? `<span class="ch-e ch-mult ch-mult-24">${LN_MULT}</span>`
            + (two ? `<span class="ch-e ch-mult">${LN_MULT}</span>` : '')
            : '');
        for (const [cls, label, k, name, ro, still] of rows) {
          if (cls === 'rule') { html += '<span class="ch-rule"></span>'; continue; }
          const d = still ? null : proj ? (k === pk ? whole(proj.rate) : null)
            : change(s24, k);
          const lnD = still ? DASH : !proj ? lnChange(s24, k)
            : d === null || !(p[k] - d > 0) ? DASH
            : '+' + Math.round(1000 * (Math.log(p[k]) - Math.log(p[k] - d)));
          html += `<span class="ch-field ${cls}"`
            + (ro === undefined ? '' : ` data-ro="${ro}"`) + '>' +
            `<span class="ch-key">${label}</span>` +
            `<span class="ch-val">${ln ? lnHtml(p[k]) : fmtCount(p[k])}` +
            '</span>' +
            `<span class="ch-val ch-d">${ln ? lnD
              : proj ? (d === null ? DASH : fmtDelta(d))
              : changeText(s24, k, d)}` +
            '</span>' +
            (two ? `<span class="ch-val ch-d">${proj || still ? DASH
              : ln ? lnChange(sToday, k)
              : changeText(sToday, k, change(sToday, k))}</span>` : '') +
            (name ? `<span class="ch-name">${name[0]}</span>` +
              `<span class="ch-name ch-name-share">${name[1]}</span>` : '') +
            '</span>';
        }
        // Key, count, [exponent], change — each value track pinned to the
        // widest of the rows showing. A pinned width of 0 means the probe
        // measured inside a hidden box: fall back to an auto track rather
        // than clamping the column shut.
        const track = part => {
          const w = Math.max(floor[part] || 0, ...rows.filter(r => r[2])
            .map(r => (colW[r[2]] || {})[part] || 0));
          return w ? `${w}px` : 'auto';
        };
        // THE WIDTH NEVER MOVES ON A HOVER (user decision 2026-12-28, every
        // stats page): a name under its row may change with the day, so the
        // key's column holds the widest it can be — the name's cell runs
        // over the columns up to the last (stats.css .ch-name).
        const gap = parseFloat(getComputedStyle(readout).columnGap) || 0;
        const over = ['count', ...(two ? ['delta'] : [])]
          .reduce((w, part) => w + gap + (parseFloat(track(part)) || 0), 0);
        const names = Math.max(0, ...rows.filter(r => r[3])
          .map(r => (colW[r[2]] || {}).name || 0));
        const keyW = Math.max(floor.key, Math.ceil(names - over));
        const keyTrack = keyW ? `minmax(${keyW}px, auto)` : 'auto';
        readout.style.gridTemplateColumns = `${keyTrack} ${track('count')}`
          + ` ${track('delta')}` + (two ? ` ${track('today')}` : '');
        readout.classList.toggle('ch-today', two);
        // A redraw replaces the sort mark: focus on it goes to the new one.
        const onSort = document.activeElement
          && document.activeElement.className === 'ch-sort'
          && readout.contains(document.activeElement);
        readout.innerHTML = html;
        if (onSort) {
          const b = readout.querySelector('.ch-sort');
          if (b) b.focus({ preventScroll: true });
        }
        // Beside the graph, the readout's column only ever grows: measured
        // when the set of lines changes, never on a mere move.
        const shape = (ln ? 'ln|' : '') + (two ? 'today|' : '')
          + rows.map(r => r[2]).sort().join(',');
        if (shape !== readoutShape && wrap.classList.contains('ch-side')) {
          readoutShape = shape;
          readout.style.minWidth = '';
          const w = Math.ceil(readout.getBoundingClientRect().width);
          readoutW = Math.max(readoutW, w);
          readout.style.minWidth = `${readoutW}px`;
        }
      }
      let readoutShape = '', readoutW = 0;

      let activeIdx = -1;
      let activeProj = NaN;                  // ms on the projection, or NaN
      let activeFuture = NaN;          // the guide's ms past the data, or NaN
      function showAt(i) {
        activeIdx = i;
        activeProj = NaN;
        activeFuture = NaN;
        chDate.style.display = 'none';
        const s = SCALES[currentMode()] || SCALES.linear;
        const p = points[i];
        const x = xs(dates[i]);
        chLine.setAttribute('x1', x.toFixed(1));
        chLine.setAttribute('x2', x.toFixed(1));
        // A reading below the axis's bottom (a log floor, or Zoom's fitted
        // axis) gets no dot (user decision 2026-11-05): its line is clipped
        // there, so a dot under the plot would point at nothing.
        const above = y => y <= padT + chartH + 0.5;
        const lOn = linesOn() && p.total != null
          && above(s.yl(p.total));
        const wOn = wordsOn() && p.words != null && above(s.yw(p.words));
        if (lOn) {
          chDotLines.setAttribute('cx', x.toFixed(1));
          chDotLines.setAttribute('cy', s.yl(p.total).toFixed(1));
        }
        if (wOn) {
          chDotWords.setAttribute('cx', x.toFixed(1));
          chDotWords.setAttribute('cy', s.yw(p.words).toFixed(1));
        }
        chDotLines.style.display = lOn && !overlayKeys.length ? '' : 'none';
        chDotWords.style.display = wOn && !overlayKeys.length ? '' : 'none';
        overlayDots.forEach((dot, n) => {
          const v = points[i][overlayKeys[n]];
          const on = linesOn() && v != null && above(s.yl(v));
          if (on) {
            dot.setAttribute('cx', x.toFixed(1));
            dot.setAttribute('cy', s.yl(v).toFixed(1));
          }
          dot.style.display = on ? '' : 'none';
        });
        chLayer.style.display = '';
        renderReadout(i);
      }

      // A moment on the projection (user decision 2026-11-16): the guide
      // and the Total's dot follow the dashed line past the newest point,
      // and the readout reads it (renderReadout's `proj`).
      const fmtDay = ms => {
        const d = new Date(ms);
        return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
      };
      function showProjected(ms) {
        const from = projFor(ms);
        if (!from) { restCrosshair(); return; }
        activeIdx = -1;
        activeProj = ms;
        activeFuture = NaN;
        chDate.style.display = 'none';
        const s = SCALES[currentMode()] || SCALES.linear;
        const v = projAt(from, ms);
        const x = xForMs(ms);
        chLine.setAttribute('x1', x.toFixed(1));
        chLine.setAttribute('x2', x.toFixed(1));
        const y = s.yl(v);
        const on = linesOn() && y <= padT + chartH + 0.5 && y >= padT - 0.5;
        // The All projects line's own dot, alone or among the parts'.
        const dot = from.n < 0 ? chDotLines : overlayDots[from.n];
        if (on && dot) {
          dot.setAttribute('cx', x.toFixed(1));
          dot.setAttribute('cy', y.toFixed(1));
        }
        [chDotLines, chDotWords, ...overlayDots].forEach(el => {
          el.style.display = on && el === dot ? '' : 'none';
        });
        chLayer.style.display = '';
        renderReadout(-1, { ms, v, k: from.k, rate: from.rate });
        // On the dashed line after today, the day beside the guide too
        // (user decision 2026-12-19: "anything after today"); the back
        // piece, before the first reading, has none.
        if (ms > Date.now()) placeDate(ms, x);
      }
      // The guide's day at its top right, as a mark's label sits; too
      // near the right edge, it turns to the guide's left.
      function placeDate(ms, x) {
        chDate.textContent = fmtDay(ms);
        chDate.style.display = '';
        const left = x + 4 + chDate.getBBox().width > W - padR;
        chDate.setAttribute('text-anchor', left ? 'end' : 'start');
        chDate.setAttribute('x', (left ? x - 4 : x + 4).toFixed(1));
      }

      // PAST THE LAST DATA THE GUIDE GOES ON (user decision 2026-12-18:
      // "allow the line to go past but let the numbers (and the dots) snap
      // to the latest where there is data"): the guide follows the pointer
      // day by day, its day in a label at its foot, while the readout
      // stays on the last data — the newest reading, or in projection mode
      // the dashed line's last day. The dots go (user decision 2026-12-19:
      // "not show dot is okay, as there's no ambiguity"): only each line's
      // end could be meant, and a dot away from the guide points at
      // nothing it marks. Before this the guide
      // stopped there too (2026-11-08; 2026-11-16 for the projection).
      const at4Day = (t, add) => {
        const d = new Date(t);
        return new Date(d.getFullYear(), d.getMonth(), d.getDate() + add,
                        4).getTime();
      };
      // The last data in the window: { ms, proj } on the projection's
      // last day, { ms, i } on the newest reading, or null.
      function lastData() {
        const from = projOn() ? projFrom() : null;
        if (from) {
          const endMs = Math.min(projEndMs, domainMaxMs);
          const day = [0, -1].map(k => at4Day(endMs, k))
            .find(t => t <= endMs && t > from.t);
          if (day !== undefined) return { ms: day, proj: true };
        }
        const i = restIndex();
        if (i < 0) return null;
        const t = +dates[i];
        return t >= domainMinMs && t < domainMaxMs ? { ms: t, i } : null;
      }
      function showFuture(ms) {
        const last = lastData();
        if (!last || ms <= last.ms || ms > domainMaxMs) {
          restCrosshair();
          return;
        }
        if (last.proj) showProjected(last.ms);
        else {
          showAt(last.i);
          // The readout as at rest (user decision 2026-12-18: "the 24h and
          // today readout differs from when i don't hover by a day, i
          // think they should be the same"): the newest reading's `24h`
          // and `today` counted at this moment (spansNow), not at it.
          renderReadout(last.i, null, true);
        }
        activeFuture = ms;
        [chDotLines, chDotWords, ...overlayDots]
          .forEach(el => { el.style.display = 'none'; });
        const x = xForMs(ms);
        chLine.setAttribute('x1', x.toFixed(1));
        chLine.setAttribute('x2', x.toFixed(1));
        placeDate(ms, x);
      }
      // The day under a pointer event past the last data, at 04:00 (the
      // start of a sleep day, as the projection reads), or NaN.
      function futureMsAt(evt) {
        const ctm = svg.getScreenCTM();
        if (!ctm) return NaN;
        const q = svg.createSVGPoint();
        q.x = evt.clientX; q.y = evt.clientY;
        const vx = q.matrixTransform(ctm.inverse()).x;
        const last = lastData();
        if (!last || vx <= xForMs(last.ms) || vx > W - padR + 8) return NaN;
        const ms = Math.min(domainMaxMs, domainMinMs
          + (vx - padL) / chartW * (domainMaxMs - domainMinMs));
        const near = [-1, 0, 1].map(k => at4Day(ms, k))
          .filter(t => t > last.ms && t <= domainMaxMs)
          .sort((a, b) => Math.abs(a - ms) - Math.abs(b - ms));
        return near.length ? near[0] : NaN;
      }

      // Resting state: no guide (nothing is being pointed at), but the line
      // still reports the most recent build rather than going blank — the
      // number a visitor most likely wants is the current one (in a past
      // year, its last reading).
      function restIndex() {
        for (let i = points.length - 1; i >= 0; i--) {
          if (+dates[i] < domainMaxMs) return i;
        }
        return points.length - 1;
      }
      // ── Pinning (user decision 2026-10-18) ──────────────────────────────
      // A click PINS the crosshair at the moment under the pointer: the guide
      // and the readout — every line's count at that point — stay there while
      // the pointer moves on, and a click elsewhere moves the pin. A
      // right-click lets go (and is left to the browser's own menu when
      // nothing is pinned). Pinning never changes WHICH lines are drawn; a
      // change of lines keeps the pin, and its readout follows them. SO DOES
      // EVERY PILL (user decision 2026-12-28: "the date selection line should
      // persist when i toggle the pills"; until then whatever rebuilt the
      // time index let go): the pin is a moment, `pinMs`, found again after
      // each rebuild. In a window without it the guide is away and the
      // pointer reads as usual; a window with it brings it back. `pinned`:
      // it is on screen.
      let pinned = false;
      let pinMs = keptWin.pin ?? NaN;
      const setPinned = on => {
        pinned = on;
        chLayer.classList.toggle('pinned', on);
      };
      const pinHere = () => {
        pinMs = !isNaN(activeFuture) ? activeFuture
          : !isNaN(activeProj) ? activeProj
          : activeIdx >= 0 ? +dates[activeIdx] : NaN;
        setPinned(!isNaN(pinMs));
        keepWin();
      };
      // Draws the pin where it is now; false where it cannot be.
      function holdPin() {
        if (isNaN(pinMs) || pinMs < domainMinMs || pinMs >= domainMaxMs) {
          setPinned(false);
          return false;
        }
        const last = lastData();
        if (last && pinMs > last.ms) showFuture(pinMs);
        else if (projFor(pinMs)) showProjected(pinMs);
        else {
          let at = -1;
          dates.forEach((d, i) => {
            if (+d < domainMinMs || +d >= domainMaxMs) return;
            if (at < 0 || Math.abs(+d - pinMs) < Math.abs(+dates[at] - pinMs)) {
              at = i;
            }
          });
          if (at < 0) { setPinned(false); return false; }
          showAt(at);
        }
        const held = activeIdx >= 0 || !isNaN(activeProj)
          || !isNaN(activeFuture);
        setPinned(held);
        return held;
      }
      function restCrosshair() {
        activeIdx = -1;
        activeProj = NaN;
        activeFuture = NaN;
        chDate.style.display = 'none';
        setPinned(false);
        chLayer.style.display = 'none';
        renderReadout(restIndex(), null, true);
      }
      // A page left open across 04:00 turns its day with the card: the
      // resting readout is redrawn each minute.
      setInterval(() => {
        if (activeIdx < 0 && isNaN(activeProj) && isNaN(activeFuture)
            && !pinned) {
          renderReadout(restIndex(), null, true);
        }
      }, 60000);

      // The snapshot under a pointer event, or -1 for "pointing at nothing".
      function indexAt(evt) {
        const ctm = svg.getScreenCTM();
        if (!ctm) return -1;
        const q = svg.createSVGPoint();
        q.x = evt.clientX; q.y = evt.clientY;
        // Screen → viewBox units: the SVG is width:100% with a fixed viewBox,
        // so the CTM is the only reliable way to undo the responsive scaling.
        const v = q.matrixTransform(ctm.inverse());
        if (v.x < padL - 8 || v.x > W - padR + 8) return -1;
        // Past now the series has no value yet, so the strip beyond the
        // today guide snaps to the newest point, as the strip before the
        // first point snaps to the first (user decision 2026-11-08; inert
        // since 2026-10-07 before). No points lie past now, so the nearest
        // one is already the newest.
        return nearestIndex(v.x);
      }
      // The moment on the projection under a pointer event, or NaN: in
      // projection mode the strip past the newest point reads the dashed
      // line, to its end or the window's (user decision 2026-11-16).
      function projMsAt(evt) {
        const ctm = svg.getScreenCTM();
        if (!ctm) return NaN;
        const q = svg.createSVGPoint();
        q.x = evt.clientX; q.y = evt.clientY;
        const vx = q.matrixTransform(ctm.inverse()).x;
        const msAt = x => domainMinMs
          + (x - padL) / chartW * (domainMaxMs - domainMinMs);
        const at4 = (t, add) => {
          const d = new Date(t);
          return new Date(d.getFullYear(), d.getMonth(), d.getDate() + add,
                          4).getTime();
        };
        // Before the first reading, the back piece (user decision
        // 2026-11-17): every day at 04:00 from where it shows to the
        // reading; left of where it shows, nothing to read.
        const back = backFrom();
        if (back && vx < xForMs(back.t)) {
          const lo = Math.max(back.startMs, domainMinMs);
          if (vx < xForMs(lo) - 8) return NaN;
          const ms = Math.max(lo, msAt(vx));
          const near = [-1, 0, 1].map(k => at4(ms, k))
            .filter(t => t >= lo && t < back.t)
            .sort((a, b) => Math.abs(a - ms) - Math.abs(b - ms));
          return near.length ? near[0] : NaN;
        }
        if (!projOn()) return NaN;
        const from = projFrom();
        if (!from) return NaN;
        const endMs = Math.min(projEndMs, domainMaxMs);
        if (vx <= xForMs(from.t) || vx > W - padR + 8
            || from.t >= endMs) return NaN;
        // Past the plot's right edge, still the projection's last day.
        const ms = Math.min(endMs, msAt(vx));
        // Every day at 04:00, the start of a sleep day (user decision
        // 2026-11-16): the nearest one after the newest point and by the
        // end, as a reading the day it began.
        const near = [-1, 0, 1].map(k => at4(ms, k))
          .filter(t => t > from.t && t <= endMs)
          .sort((a, b) => Math.abs(a - ms) - Math.abs(b - ms));
        return near.length ? near[0] : NaN;
      }

      svg.addEventListener('pointermove', evt => {
        if (pinned) return;
        const fut = futureMsAt(evt);
        if (!isNaN(fut)) { showFuture(fut); return; }
        const ms = projMsAt(evt);
        if (!isNaN(ms)) { showProjected(ms); return; }
        const i = indexAt(evt);
        if (i < 0) { restCrosshair(); return; }
        showAt(i);
      });
      svg.addEventListener('pointerleave', () => { if (!pinned) restCrosshair(); });
      svg.addEventListener('click', evt => {
        const fut = futureMsAt(evt);
        if (!isNaN(fut)) { showFuture(fut); pinHere(); return; }
        const ms = projMsAt(evt);
        if (!isNaN(ms)) { showProjected(ms); pinHere(); return; }
        const i = indexAt(evt);
        if (i < 0) return;
        showAt(i);
        pinHere();
      });
      svg.addEventListener('contextmenu', evt => {
        if (!pinned) return;
        evt.preventDefault();
        pinMs = NaN;
        keepWin();
        restCrosshair();
      });
      pinColumns();
      restCrosshair();

      // Re-render whatever the line is currently showing when a toggle moves
      // the geometry or changes which series count. Registered after the
      // redraw()/applyVisibility() listeners above, so the paths and visibility
      // are already settled by the time this runs.
      const refreshCrosshair = () =>
        holdPin() ? undefined
          : !isNaN(activeFuture) ? showFuture(activeFuture)
          : !isNaN(activeProj) && projFor(activeProj) ? showProjected(activeProj)
          : activeIdx >= 0 ? showAt(activeIdx) : restCrosshair();
      onWidth = refreshCrosshair;
      // For the alternates switch: the pin goes along to the next graph.
      svg.chartApi.getPin = () => pinMs;
      svg.chartApi.setPin = ms => {
        pinMs = ms;
        refreshCrosshair();
        keepWin();
      };
      ctlGroup('chart-scale').forEach(radio => {
        radio.addEventListener('change', refreshCrosshair);
      });
      [showLines, showWords].forEach(cb => cb && cb.addEventListener('change', refreshCrosshair));
      // ── One project at a time ──────────────────────────────────────────
      // The chart opens on the totals. Where the server also published
      // per-project series (data-chart-series — source_stats.chart's
      // `breakdown`), a table row carrying the matching data-series is a
      // click target: the SAME chart redraws for that project alone — its own
      // axes, readout, 24h row and ledger. A second click on the row, the
      // Total row, or the picker's first option goes back to everything.
      //
      // Nothing above knows a selection exists. show() rewrites
      // points[i].total / .words in place — `points` always holds the series
      // ON SCREEN — then re-runs the measure → redraw → readout steps the
      // page load ran, so the paths, the crosshair and the ledger all follow
      // without a second code path. The time axis does NOT move: every
      // project is drawn against the same year window, so a project begun in
      // August starts two-thirds of the way across, where August is.
      // Re-run the measure → redraw → readout steps for whatever `points` now
      // holds. The default is the totals' path; where per-project series
      // exist (below) it becomes show(shown), which does the same for the
      // selected project.
      let reapply = () => {
        measure();
        redraw(currentMode());
        applyVisibility();
        pinColumns();
        refreshCrosshair();
      };

      // The row above the pills: year arrows left, project picker right —
      // or, beside the graph, the two stacked over the readout (placeBars).
      const navRowEl = () => {
        if (!navRow) {
          navRow = document.createElement('div');
          navRow.className = 'chart-nav-row';
          (controls || wrap).before(navRow);
          placeBars();
        }
        return navRow;
      };

      let series = {};
      try { series = JSON.parse(svg.dataset.chartSeries || '{}'); } catch (e) { series = {}; }
      if (Object.keys(series).length) {
        // Steps back to one value per RAW snapshot: [[i, v], …] says v holds
        // from snapshot i until the next step, and nothing (null) before the
        // first. The server indexed the steps against its payload, so they
        // expand against rawPoints, and pick() carries the result into
        // whatever view `points` is.
        const expand = steps => {
          const out = new Array(rawPoints.length).fill(null);
          (steps || []).forEach(([from, v], k) => {
            out.fill(v, from, k + 1 < steps.length ? steps[k + 1][0] : rawPoints.length);
          });
          return out;
        };
        const all = { total: rawPoints.map(p => p.total), words: rawPoints.map(p => p.words) };
        const expanded = {};
        for (const key of Object.keys(series)) {
          expanded[key] = { total: expand(series[key].lines), words: expand(series[key].words) };
        }
        // Each footprint part's line With libraries, against the same raw
        // snapshots; `countsOf` is a part's count in whichever is on.
        const withLibs = {};
        for (const key of Object.keys(libsSteps)) {
          if (expanded[key]) withLibs[key] = expand(libsSteps[key]);
        }
        const countsOf = key => libsOn() && withLibs[key]
          ? withLibs[key] : expanded[key].total;
        // Each shared part's percentage of the totals at every raw snapshot:
        // null where the part has no reading or the totals none yet (a
        // merged chart's Total starts once every part is recorded).
        const shareSet = new Set(shareKeys.filter(k => expanded[k]));
        const percent = vals => vals.map((v, i) => {
          const t = all.total[i];
          return v == null || !t ? null : 100 * v / t;
        });
        const shares = {}, libsShares = {};
        shareSet.forEach(key => {
          shares[key] = percent(expanded[key].total);
          if (withLibs[key]) libsShares[key] = percent(withLibs[key]);
        });
        // A part's share in whichever count is on: its footprint's, With
        // libraries, still against the real Total.
        const shareOf = key => libsOn() && libsShares[key]
          ? libsShares[key] : shares[key];
        // A project's axes are sized by niceMax (measure(), above) — a finer
        // ladder than the totals' 1-2-5.

        // Rows that answer to this chart: a project it has a series for, or
        // the empty key — the Total row, which IS the totals.
        const rows = Array.from(document.querySelectorAll('tr[data-series]'))
          .filter(r => r.dataset.series === '' || series[r.dataset.series]);
        const rowOf = key => rows.find(r => r.dataset.series === key);
        // The choice from beside the chart, so comparing projects is not a
        // scroll back up to the table for each. A MULTI-SELECT since
        // 2026-10-18 (user decision): tick several and they are drawn
        // together (the overlay above); one alone is the single-series
        // chart as before; none is an empty frame. THE READOUT IS THE
        // PICKER since 2026-11-17 (user decision): it lists every line, a
        // ticked one in its colour, and a click on a row ticks it — so
        // the drop-down list that did this (2026-10-18) is gone, and only
        // its All / None stay, in this bar, with Hide unticked beside
        // them.
        const picker = document.createElement('div');
        picker.className = 'chart-bulk';
        picker.setAttribute('role', 'group');
        picker.setAttribute('aria-label', 'Which lines to chart');
        // ONE FIXED COLOUR PER LINE (user decision 2026-10-18): a line's
        // colour belongs to its series, not to the order it was ticked in,
        // so a project wears the same colour alone and beside others. The
        // totals keep the page accent.
        // A chart that names its colours (data-chart-colours, chosen on
        // the server by source_stats.series_colours — series-colours.js's
        // rule in Python) keeps them: the Status Board's Workshop
        // Stats card wears the same ones (user decision 2026-11-08).
        try {
          const given = JSON.parse(svg.dataset.chartColours || '{}');
          for (const [k, c] of Object.entries(given)) {
            if (!_pageSeriesColours[k]) _pageSeriesColours[k] = c;
          }
        } catch (e) { /* none given: the widget chooses */ }
        const seriesColour = lineColours(expanded);
        const colourOf = key =>
          seriesColour[key] || 'var(--accent, #7c9ef5)';

        let shown = '';
        // The lines on screen, in tick order. '' is the TOTALS — a line like
        // any other since 2026-10-18 (user decision), so a project can be
        // drawn against the whole. [''] alone is the default chart.
        let chosen = [''];
        try { chosen = JSON.parse(svg.dataset.chartOpen || '[""]'); }
        catch (e) { /* the totals */ }
        const valuesOf = key => shareOn() && shares[key] ? shareOf(key)
          : key === '' ? all.total : countsOf(key);
        // The lines actually drawn. Counts: the choice. Share: the shared
        // parts in it — the totals would be a flat 100% and a part outside
        // the total has no share — or, when it names none, every shared
        // part, so switching to Share on the default chart shows the split.
        // An EMPTY choice — None, or the last line unticked — draws an empty
        // frame in either measure (user decision 2026-10-24).
        const sharedParts = () =>
          Object.keys(series).filter(k => shareSet.has(k) && listed(k));
        // A part of the total listed on its own above it, which All leaves
        // unticked (data-series-apart, user decision 2026-12-31).
        const isApart = key => {
          const row = key === '' ? null : rowOf(key);
          return !!row && row.hasAttribute('data-series-apart');
        };
        const drawnKeys = () => {
          if (!shareOn()) return chosen;
          if (!chosen.length) return [];
          const ks = chosen.filter(k => shareSet.has(k) && listed(k));
          return ks.length ? ks : sharedParts();
        };
        // A page with no table of rows names its lines on the chart itself
        // (data-chart-series-labels, source_stats.chart `series_labels` —
        // the Backlog's All / Filed / Unfiled, 2026-10-30).
        let seriesLabels = {};
        try { seriesLabels = JSON.parse(svg.dataset.chartSeriesLabels || '{}'); } catch (e) { seriesLabels = {}; }
        const labelOf = key => {
          // The totals row may name the whole (data-series-label on its
          // `data-series=""` row); a page that does not says `Total`, as
          // Workshop Stats does — every stats page alike (user decision
          // 2026-11-29; `All projects` until then, Workshop Stats' own
          // `Total` its exception).
          if (key === '') {
            const t = rowOf('');
            return (t && t.dataset.seriesLabel) || seriesLabels[''] || TOTAL_LABEL;
          }
          const r = rowOf(key);
          // data-series-label: the row's name where the table's own cell is
          // ambiguous out of its section (two `Scripts` rows, say). Only
          // its LAST level shows (user decision 2026-11-29: "AI Coding
          // Assistants, not System Environment › AI Coding Assistants"),
          // so the readout never grows wide with a path.
          const full = r ? (r.dataset.seriesLabel || r.cells[0].textContent.trim())
            : seriesLabels[key] || key;
          return String(full).split(' › ').pop();
        };
        // A part's three-letter code, where its row shows one (Workshop
        // Stats' `atl`, the .part-key span) — the readout's key, with the
        // name beneath it (user decision 2026-11-05). '' elsewhere.
        // The totals line, on such a page, is `Total`, with no name beneath
        // (the widget's own word for it; user decision 2026-11-05).
        // THE CHART'S OWN CODES FIRST (data-chart-series-codes, source_stats
        // .workshop.chart_parts — user decision 2026-11-20), so a page
        // whose table shows none (the Backlog) reads the same; a row's
        // .part-key otherwise.
        let chartCodes = {};
        try { chartCodes = JSON.parse(svg.dataset.chartSeriesCodes || '{}'); } catch (e) { chartCodes = {}; }
        const rowCode = key => {
          const k = rowOf(key) && rowOf(key).querySelector('.part-key');
          return k ? k.textContent.trim() : '';
        };
        const partCode = key => chartCodes[key] || rowCode(key);
        const coded = Object.keys(series).some(k => k !== '' && partCode(k));
        // TWO LINES A ROW wherever the chart has rows' lines (user decision
        // 2026-11-29; Workshop Stats' format, coded pages alone until
        // then): the key line — swatch, code (blank where a row has none),
        // figures — then the name, with its share at the right. The total
        // stays one line, its word where a code goes.
        const twoLine = Object.keys(series).some(k => k !== '');
        const codeOf = key => key === '' ? (twoLine ? labelOf('') : '')
          : partCode(key);
        if (twoLine) {
          keyFloorHtml = [...Object.keys(series).map(partCode).filter(Boolean),
                          labelOf('')].map(c =>
            `<span class="ch-swatch"></span><span class="ch-code">${c}</span>`);
          pinColumns();
        }
        // The live point's slot (loadPoints): the totals and each series at
        // index rawPoints.length, from the live answer's same-named fields.
        liveHook = () => {
          const L = rawPoints.length;
          const v = live ? live.values : {};
          all.total[L] = live ? live.total : null;
          all.words[L] = null;
          for (const key of Object.keys(expanded)) {
            expanded[key].total[L] = typeof v[key] === 'number' ? v[key] : null;
            expanded[key].words[L] = null;
          }
        };
        function show(key) {
          const s = expanded[key];
          shown = s ? key : '';
          single = { key: shown, color: s ? colourOf(key) : '' };
          const t = pick(s ? countsOf(key) : all.total);
          const w = pick(s ? s.words : all.words);
          points.forEach((p, i) => { p.total = t[i]; p.words = w[i]; });
          scoped = !!s;
          // The single line wears its series' fixed colour; the totals the
          // stylesheet's accent.
          if (linesPath) linesPath.style.stroke = s ? colourOf(key) : '';
          chDotLines.style.fill = s ? colourOf(key) : '';
          measure();
          // A project with no prose has no words curve. Its checkbox goes
          // inert rather than unchecked, so the choice it held is still the
          // reader's when the totals come back.
          if (showWords && wordsPath) showWords.disabled = !hasWords();
          redraw(currentMode());
          applyVisibility();
          pinColumns();
          refreshCrosshair();
        }
        function clearOverlay() {
          overlayPaths.forEach(el => el.remove());
          overlayDots.forEach(el => el.remove());
          overlayKeys = []; overlayPaths = []; overlayDots = []; overlayInfo = [];
        }
        function showOverlay(keys) {
          clearOverlay();
          shown = '';
          // `total` follows the first line (the ledger reads it); words are
          // off — several projects' prose on one right axis would say
          // nothing.
          const first = pick(valuesOf(keys[0]));
          points.forEach((p, i) => { p.total = first[i]; p.words = null; });
          // Each part's share of the Total at every point, for its name
          // line in the readout (user decision 2026-11-05): only where the
          // page offers that part a Share, and not while Share is drawn —
          // the count is the share then.
          const grand = pick(all.total);
          keys.forEach((key, n) => {
            const k = 'o' + n;
            const vals = pick(valuesOf(key));
            points.forEach((p, i) => { p[k] = vals[i]; });
            // With libraries, `vals` are the footprint: its share follows.
            const share = !shareOn() && shareSet.has(key) ? 's' + n : '';
            if (share) points.forEach((p, i) => {
              p[share] = vals[i] == null || !grand[i] ? null
                : 100 * vals[i] / grand[i];
            });
            overlayKeys.push(k);
            overlayInfo.push({ key, label: labelOf(key), code: codeOf(key),
                               share, color: colourOf(key) });
            const path = linesPath.cloneNode(false);
            path.removeAttribute('d');
            path.classList.add('overlay-series');
            path.style.stroke = colourOf(key);
            linesPath.after(path);
            overlayPaths.push(path);
            const dot = mkDot('ch-dot-overlay');
            dot.style.fill = colourOf(key);
            overlayDots.push(dot);
          });
          scoped = true;
          measure();
          if (showWords && wordsPath) showWords.disabled = true;
          redraw(currentMode());
          applyVisibility();
          pinColumns();
          refreshCrosshair();
        }
        // THE CHOICE SURVIVES A RELOAD (user request 2026-10-28): kept per
        // page and per chart in this tab's sessionStorage, so F5 — or the
        // live render replacing the baked page — redraws the same lines.
        // Charts that take turns in one place (data-chart-alts, below) keep
        // ONE choice between them, so a switch or a reload keeps the lines.
        const choiceKey = `chart-choice:${location.pathname}:${keptAs}`;
        const saveChoice = () => {
          try { sessionStorage.setItem(choiceKey, JSON.stringify(chosen)); }
          catch (e) { /* storage off: the choice just doesn't persist */ }
        };
        const savedChoice = () => {
          try {
            const v = JSON.parse(sessionStorage.getItem(choiceKey));
            return Array.isArray(v) ? v : null;
          } catch (e) { return null; }
        };
        // Every line's values for the readout (roRows, above): each series
        // the table lists, in its order, then any it does not (a chart
        // with no table), the Total among them. In the measure on screen:
        // under Share a line with no share reads as dashes. A part's share
        // of the Total rides beside it, as the overlay's does.
        function fillReadout(drawn) {
          const order = [...rows.map(r => r.dataset.series),
                         '', ...Object.keys(series)];
          const keys = [...new Set(order)]
            .filter(k => k === '' ? !noTotal : expanded[k] && listed(k));
          const grand = pick(all.total);
          roRows = keys.map((key, n) => {
            const k = 'r' + n;
            const vals = shareOn() && !shareSet.has(key) ? null
              : pick(valuesOf(key));
            const share = !shareOn() && key !== '' && shareSet.has(key)
              ? 'rs' + n : '';
            points.forEach((q, i) => {
              q[k] = vals ? vals[i] : null;
              if (share) {
                q[share] = vals[i] == null || !grand[i] ? null
                  : 100 * vals[i] / grand[i];
              }
            });
            const row = key === '' ? null : rowOf(key);
            const newest = points.reduce((v, q) => q[k] ?? v, null);
            return { k, key, share, newest, twoLine,
                     label: labelOf(key), code: codeOf(key),
                     color: colourOf(key), drawn: drawn.includes(key),
                     // Below the Total: a row the table keeps in its
                     // footer — or, with no row, a coded part that takes
                     // no share (Raw Code on the Backlog, user decision
                     // 2026-11-20), outside the total as it is there.
                     foot: row ? !!row.closest('tfoot')
                       : coded && key !== '' && shareSet.size > 0
                         && !shareSet.has(key),
                     // A row that counts no change (data-series-still:
                     // Workshop Stats' Raw Code, user decision
                     // 2026-11-17) — a dash under 24h and today.
                     still: !!(row && row.hasAttribute('data-series-still')),
                     apart: isApart(key) };
          });
        }
        function setChosen(keys) {
          chosen = keys.filter(
            k => k === '' ? !noTotal : expanded[k] && listed(k));
          saveChoice();
          // Nothing ticked IS an empty chart (user decision 2026-10-24; until
          // then the totals came back, so unticking the last line looked like
          // a reset). The page still opens on the totals.
          const drawn = drawnKeys();
          emptyChart = !drawn.length;
          fillReadout(drawn);
          if (emptyChart) {
            clearOverlay();
            shown = '';
            points.forEach(p => { p.total = null; p.words = null; });
            scoped = true;
            measure();
            redraw(currentMode());
            applyVisibility();
            pinColumns();
            refreshCrosshair();
          } else if (drawn.length > 1 || shareOn()) {
            // Share is always the overlay, even for one part: its line
            // wears the part's colour and its readout the part's name.
            showOverlay(drawn);
          } else {
            clearOverlay();
            show(drawn[0]);
          }
          syncChoice();
        }
        // A page's own control changes what the lines say (Model Progress'
        // Good enough): `to` as data-chart-series gives them, for the same
        // snapshots. The ticks, the window and the pin stay.
        svg.chartApi.setSeries = to => {
          for (const [key, s] of Object.entries(to)) {
            if (expanded[key]) expanded[key].total = expand(s.lines);
          }
          setChosen(chosen);
        };
        function syncChoice() {
          const drawn = drawnKeys();
          rows.forEach(r => {
            const n = drawn.indexOf(r.dataset.series);
            // Every drawn line's row lights, the Total's alone too (user
            // decision 2026-11-08; dark while alone from 2026-10-18).
            const on = n >= 0;
            r.classList.toggle('series-selected', on);
            if (on) {
              r.setAttribute('aria-current', 'true');
              r.style.setProperty('--series-colour', colourOf(r.dataset.series));
            } else {
              r.removeAttribute('aria-current');
              r.style.removeProperty('--series-colour');
            }
          });
        }
        // Toggles against what is DRAWN: under Share the default chart shows
        // every part, so a click on one part takes it away rather than
        // narrowing the chart to it. A row with no share does nothing there.
        const toggle = key => {
          if (shareOn() && !shareSet.has(key)) return;
          const base = drawnKeys();
          const n = base.indexOf(key);
          setChosen(n >= 0 ? base.filter(k => k !== key) : [...base, key]);
        };

        // A row behind an off Settings switch (data-unlist — the site's
        // "Unlisted projects" fold) is not named in the table, so it is not
        // named in the picker either; and if the switch goes off under a
        // project being shown, it leaves the chart. Refilled on the events
        // the fold itself re-reads the switches on — its listeners are
        // registered ahead of this module's, so <html> is already re-stamped
        // by the time these run.
        const listed = key => {
          const r = rowOf(key);
          return !r || !r.dataset.unlist
            || document.documentElement.hasAttribute('data-show-' + r.dataset.unlist);
        };
        // All / None (user request 2026-10-24). All ticks every project —
        // not the totals, which would flatten them against the whole; tick
        // that row too to draw it. Where the chart names the parts that make
        // up its Total (data-chart-share), All is those, in Counts as in
        // Share: Workshop Stats' Raw Code, outside the Total, stays
        // unticked (user decision 2026-11-08). None empties the chart,
        // ready for the lines you tick next.
        const bulk = (label, onClick) => {
          const b = document.createElement('button');
          b.type = 'button';
          b.className = 'chart-bulk__btn';
          b.textContent = label;
          b.addEventListener('click', onClick);
          return b;
        };
        // Hide unticked (user decision 2026-11-17): the readout down to the
        // lines drawn, for the reader who has chosen. Kept per page in this
        // tab, as the choice is.
        const hideKey = `chart-hide-off:${location.pathname}`;
        try { roHideOff = sessionStorage.getItem(hideKey) === 'on'; }
        catch (e) { /* storage off */ }
        // Its words stay put and it lights while on, as Projection
        // does, and the page's other charts follow a press (user decision
        // 2026-12-23; until then the words turned to Show unticked).
        const hideBtn = bulk('Hide unticked', () => {
          setHide(!roHideOff);
          try { sessionStorage.setItem(hideKey, roHideOff ? 'on' : 'off'); }
          catch (e) { /* storage off: the switch just doesn't persist */ }
          document.dispatchEvent(
            new CustomEvent('chart-hide-off', { detail: roHideOff }));
        });
        const syncHide = () => {
          hideBtn.setAttribute('aria-pressed', String(roHideOff));
        };
        const setHide = on => {
          if (on === roHideOff) return;
          roHideOff = on;
          syncHide();
          refreshCrosshair();
        };
        document.addEventListener('chart-hide-off', e => setHide(e.detail));
        syncHide();
        // Largest first (user decision 2026-12-23): the readout's parts by
        // size, the Total and the footer's rows still last. Its mark is in
        // the readout's heading (renderReadout). A reading preference, so
        // unlike the two above it is ONE setting for every stats page,
        // kept in localStorage; the page's other charts and other open
        // tabs follow a press.
        const orderKey = 'chart-readout-largest';
        const setLargest = on => {
          if (on === roLargest) return;
          roLargest = on;
          refreshCrosshair();
        };
        readout.addEventListener('click', e => {
          if (!e.target.closest('.ch-sort')) return;
          setLargest(!roLargest);
          try { localStorage.setItem(orderKey, roLargest ? 'on' : 'off'); }
          catch (e) { /* storage off: the order just doesn't persist */ }
          document.dispatchEvent(
            new CustomEvent('chart-readout-order', { detail: roLargest }));
        });
        try { roLargest = localStorage.getItem(orderKey) === 'on'; }
        catch (e) { /* storage off */ }
        document.addEventListener('chart-readout-order',
          e => setLargest(e.detail));
        window.addEventListener('storage', e => {
          if (e.key === orderKey) setLargest(e.newValue === 'on');
        });
        picker.append(
          bulk('All', () => setChosen((shareSet.size ? sharedParts()
            : Object.keys(series).filter(listed)).filter(k => !isApart(k)))),
          bulk('None', () => setChosen([])),
          hideBtn);
        // A row that left (or came back with) its Settings switch: the
        // choice re-applied re-reads which lines there are.
        const relist = () => setChosen(chosen);
        window.addEventListener('storage', relist);
        window.addEventListener('pageshow', e => { if (e.persisted) relist(); });
        navRowEl().appendChild(picker);
        // A click on a readout row ticks its line, as the table's row does.
        // The end of a drag across its text is a selection, not a click.
        readout.addEventListener('click', e => {
          const f = e.target.closest('[data-ro]');
          if (!f || String(window.getSelection())) return;
          const r = roRows[+f.dataset.ro];
          if (r) toggle(r.key);
          // The toggle redrew the lines and the readout: light the row
          // now under the pointer, not the one the click left behind.
          const key = r && r.key;
          lightRow(readout.querySelector(`[data-ro="${roRows.findIndex(
            q => q.key === key)}"]`));
        });
        // HOVER A READOUT ROW AND ITS LINE GOES BOLD (user decision
        // 2026-11-19): thicker, and raised over the other lines so none
        // hides it; back on leaving. A row whose line is not drawn has
        // nothing to light. Touch has no hover, so a phone sees nothing.
        // The row itself is shaded grey (user decision the same day). A
        // readout row is `display: contents` — its cells are the grid's
        // items — so it has no box to shade: the shade is a box of its
        // own in the wrap, laid under the row's cells.
        let hotPath = null, hotNext = null;
        const rowShade = document.createElement('div');
        rowShade.className = 'ch-row-shade';
        rowShade.hidden = true;
        wrap.appendChild(rowShade);
        const shadeRow = f => {
          const cells = [...f.children];
          if (!cells.length) return;
          const at = wrap.getBoundingClientRect();
          const rs = cells.map(c => c.getBoundingClientRect());
          const l = Math.min(...rs.map(b => b.left));
          const t = Math.min(...rs.map(b => b.top));
          const rt = Math.max(...rs.map(b => b.right));
          const bt = Math.max(...rs.map(b => b.bottom));
          Object.assign(rowShade.style, {
            left: `${l - at.left}px`, top: `${t - at.top}px`,
            width: `${rt - l}px`, height: `${bt - t}px` });
          rowShade.hidden = false;
        };
        const pathOf = key => {
          const n = overlayInfo.findIndex(o => o.key === key);
          if (n >= 0) return overlayPaths[n];
          return !overlayInfo.length && drawnKeys().includes(key)
            ? linesPath : null;
        };
        const unlight = () => {
          rowShade.hidden = true;
          if (!hotPath) return;
          // A redraw may have thrown the lit line away (a click on a row
          // rebuilds them): then there is no place to put it back. Until
          // 2026-11-19 this threw, before forgetting it, so every hover
          // after a click threw again and nothing lit.
          const path = hotPath, next = hotNext, at = path.parentNode;
          hotPath = hotNext = null;
          path.classList.remove('series-hot');
          if (at && next && next.parentNode === at) at.insertBefore(path, next);
        };
        function lightRow(f) {
          const r = f && roRows[+f.dataset.ro];
          const path = r ? pathOf(r.key) : null;
          if (path === hotPath) return;
          unlight();
          if (!path || !path.isConnected) return;
          hotPath = path;
          hotNext = path.nextSibling;
          // Raised after the LAST line in the drawing — showOverlay puts
          // each new line straight after the base one, so the array's
          // order is not the paint order.
          const top = overlayPaths.reduce((a, b) =>
            a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING
              ? b : a, overlayPaths[0]);
          if (top && top !== path) top.after(path);
          path.classList.add('series-hot');
          shadeRow(f);
        }
        readout.addEventListener('pointerover', e => {
          if (e.pointerType === 'touch') return;
          lightRow(e.target.closest('[data-ro]'));
        });
        readout.addEventListener('pointerleave', unlight);

        const calm = window.matchMedia('(prefers-reduced-motion: reduce)');
        rows.forEach(r => {
          const key = r.dataset.series;
          r.classList.add('series-row');
          r.tabIndex = 0;
          // A row TOGGLES its line in the choice — click two rows and both
          // are drawn; click one again and it leaves. The Total row is the
          // totals' line, toggled the same way.
          const choose = () => {
            const adding = !drawnKeys().includes(key);
            toggle(key);
            if (!adding) return;
            // The chart sits below the table and may be folded: open it and
            // bring it into view, or the click appears to have done nothing.
            const fold = svg.closest('details');
            if (fold) fold.open = true;
            (fold || wrap).scrollIntoView({ block: 'nearest', behavior: calm.matches ? 'auto' : 'smooth' });
          };
          r.addEventListener('click', e => {
            if (e.target.closest('a, button, input, label, select')) return;
            // The end of a drag across the row's text is a selection, not a click.
            if (String(window.getSelection())) return;
            choose();
          });
          r.addEventListener('keydown', e => {
            if (e.target !== r || (e.key !== 'Enter' && e.key !== ' ')) return;
            e.preventDefault();
            choose();
          });
        });
        // A resolution change rebuilds `points` on the totals; re-apply the
        // choice so the view, not the selection, is what changed.
        reapply = () => setChosen(chosen);
        // The first draw: the choice this tab kept for the page, or the
        // totals — through setChosen either way, which fills the readout.
        // A choice carried from the graph that takes turns with this one is
        // left alone where it names none of this one's lines.
        const usable = keys => !!keys && (!keys.length
          || keys.some(k => k === '' ? !noTotal : expanded[k]));
        const saved = savedChoice();
        setChosen(usable(saved) ? saved : chosen);
        svg.chartApi.getChoice = () => chosen.slice();
        svg.chartApi.setChoice = keys => {
          if (usable(keys)) setChosen(keys);
        };
      }

      // Counts ⇄ Share: the same choice, redrawn in the other measure — the
      // axis, the readout, its 24h row and the ledger all follow reapply().
      // A browser restoring the radios on Back may open on Share, so the
      // first state is applied here too.
      if (shareKeys.length) {
        ctlGroup('chart-measure').forEach(radio => {
          radio.addEventListener('change', () => { syncScaleRadios(); reapply(); });
        });
        syncScaleRadios();
        if (shareOn()) reapply();
      }
      // Own ⇄ With libraries: the same choice again, each footprint part
      // redrawn as its footprint, in Counts or Share alike. Applied on
      // load too, for a Back that restores it.
      if (Object.keys(libsSteps).length) {
        ctlGroup('chart-libs').forEach(radio => {
          radio.addEventListener('change', () => reapply());
        });
        if (libsOn()) reapply();
      }

      // ── Year navigation: ‹ 2026 › ─────────────────────────────────────
      // Steps `years` half a year at a time; ‹ greys out at the first year
      // with no more than half a year before the first reading (firstIdx),
      // › half a year past the one that opens (lastIdx).
      if (yr) {
        // The server's whole-history date labels would mislabel a year.
        svg.querySelectorAll('.x-date-fallback').forEach(el => el.remove());
        const nav = yearWindow.yearSwitch(d => stepSpan(d),
                                          () => goHome());
        navRowEl().prepend(nav.el);

        function applyYear() {
          yr = years[yearIdx];
          setDomain();
          activeIdx = -1;
          reapply();
          refreshAxis();
          syncSpanNav();
        }
        // Zoomed, the arrows step the three-block window and the label
        // names it ("Blocks 21 to 23"); otherwise the year, by name, over
        // the span shown — wider than the year while a projection widens it.
        syncSpanNav = () => {
          const z = zoomOn();
          let name = yr.name;
          if (z) {
            const a = zoomBlocks[zoomPos];
            const b = zoomBlocks[Math.min(zoomPos + ZOOM_BLOCKS - 1,
                                          zoomBlocks.length - 1)];
            name = a && b && a !== b ? `Blocks ${a.label} to ${b.label}`
              : a ? `Block ${a.label}` : 'Zoom';
          }
          nav.set({
            name, startMs: domainMinMs, endMs: domainMaxMs,
            back: z ? canZoomBack() : yearIdx > firstIdx,
            on: z ? canZoomOn() : yearIdx < lastIdx,
            home: z ? !canZoomOn() : yearIdx === openIdx,
            unit: z ? ['Previous block', 'Next block'] : undefined,
          });
        };
        const stepYear = d => {
          const i = yearIdx + d;
          if (i >= firstIdx && i <= lastIdx) {
            yearIdx = i; applyYear(); keepWin();
          }
        };
        reopenYear = () => { yearIdx = openIdx; yr = years[yearIdx]; applyYear(); };
        const stepZoom = d => {
          if (d < 0 ? !canZoomBack() : !canZoomOn()) return;
          if (zoomBlocks.length) { zoomPos += d; setZoomPair(); }
          else zoomBack -= d;
          applySpan();
          keepWin();
        };
        const stepSpan = d => (zoomOn() ? stepZoom(d) : stepYear(d));
        // 📍: the year that opens; zoomed, the blocks Zoom opened on, which
        // are the furthest on it goes. The other keeps its place.
        const goHome = () => {
          if (!zoomOn()) { reopenYear(); keepWin(); return; }
          if (zoomBlocks.length) {
            zoomPos = Math.max(0, zoomBlocks.length - ZOOM_BLOCKS);
            setZoomPair();
          } else zoomBack = 0;
          applySpan();
          keepWin();
        };
        const kept = years.findIndex(y => y.name === keptWin.year);
        yearIdx = kept >= firstIdx && kept <= lastIdx ? kept : openIdx;
        applyYear();
        // Year ⇄ Zoom with the pin on screen: the window switched to moves
        // to hold it, Zoom with its block in the middle.
        bringPin = () => {
          if (zoomOn()) {
            if (!zoomBlocks.length) return;
            // Past the last block, the last ones: the nearest there are.
            let i = zoomBlocks.findIndex(b => pinMs < b.endMs);
            if (i < 0) i = zoomBlocks.length - 1;
            if (i >= zoomPos && i < zoomPos + ZOOM_BLOCKS) return;
            zoomPos = Math.max(0, Math.min(
              i - 1, zoomBlocks.length - ZOOM_BLOCKS));
            setZoomPair();
            return;
          }
          const holds = y => y.startMs <= pinMs && pinMs < y.endMs;
          if (holds(years[yearIdx])) return;
          let to = -1;
          for (let i = firstIdx; i <= lastIdx; i++) {
            if (holds(years[i]) && (to < 0
                || Math.abs(i - yearIdx) < Math.abs(to - yearIdx))) to = i;
          }
          if (to >= 0) { yearIdx = to; yr = years[to]; }
        };
        // Zoom's place, by its first block's start, for the same switch.
        svg.chartApi.getZoom = () =>
          (zoomBlocks[zoomPos] || { startMs: NaN }).startMs;
        svg.chartApi.setZoom = ms => {
          const i = zoomBlocks.findIndex(b => b.startMs === ms);
          if (i < 0 || i === zoomPos) return;
          zoomPos = i;
          setZoomPair();
          if (zoomOn()) applySpan();
          keepWin();
        };
        // The year on screen, by name, for the alternates switch: two
        // charts may not start in the same year, so the index won't do.
        svg.chartApi.getYear = () => yr && yr.name;
        svg.chartApi.setYear = name => {
          const i = years.findIndex(y => y.name === name);
          if (i >= firstIdx && i <= lastIdx && i !== yearIdx) {
            yearIdx = i; applyYear();
          }
          keepWin();
        };
      }

      // ── Year | Zoom ─────────────────────────────────────────────────────
      function applySpan() {
        setDomain();
        activeIdx = -1;
        reapply();
        refreshAxis();
        syncSpanNav();
      }
      ctlGroup('chart-span').forEach(radio => {
        radio.addEventListener('change', () => {
          if (pinned) bringPin();
          applySpan();
          keepWin();
        });
      });

      // ── Snapshots / Days ────────────────────────────────────────────────
      // Rebuild the view, then everything that was measured against it: the
      // paths and axes, the readout (its index space changed, so the hover
      // state is dropped), the ledger and the unit axis. Only where the
      // control bar offers the radio — a server-collapsed page has nothing to
      // switch (see collapseDaily above).
      ctlGroup('chart-res').forEach(radio => {
        radio.addEventListener('change', () => {
          loadPoints();
          activeIdx = -1;
          reapply();
          refreshAxis();
        });
      });
      // day_cut landed: the days and the changes can be placed now.
      if (dayCutLoad) dayCutLoad.then(m => {
        dayCut = m;
        loadPoints();
        activeIdx = -1;
        pinColumns();
        reapply();
        refreshAxis();
      }).catch(() => { /* no day_cut: the changes stay dashes */ });

      // Re-pin once webfonts land: widths first measured against the fallback
      // face would sit a few pixels off the text that finally renders.
      if (document.fonts && document.fonts.ready) {
        document.fonts.ready.then(() => { pinColumns(); refreshCrosshair(); });
      }
      // Same again when a collapsed chart section opens: inside a closed
      // <details> the probe has no layout, so every width above measured 0.
      const fold = svg.closest('details');
      if (fold) fold.addEventListener('toggle', () => {
        if (fold.open) { placeReadout(); pinColumns(); refreshCrosshair(); }
      });
      // The same re-measure for a chart shown by the alternates switch.
      svg.chartApi.relayout = () => {
        placeReadout(); pinColumns(); refreshCrosshair();
      };
    }
  });

  // ── Alternate charts: one place, a toggle between them ────────────────
  // A [data-chart-alts] block holds chart sections ([data-chart-alt=
  // "<label>"]) that take turns (user decision 2026-10-28: Workshop
  // Stats' Lines and Tracked size, "one graph with a toggle"). Each bar
  // is built with the same toggle, first; a switch hides the old section, carries
  // its choice of lines and its control settings to the new one, and
  // re-measures it. Which one is shown survives a reload, and an address
  // naming a section (#size) opens on it.
  document.querySelectorAll('[data-chart-alts]').forEach((group, g) => {
    const alts = Array.from(group.querySelectorAll('[data-chart-alt]'));
    if (alts.length < 2) return;
    const svgOf = sec => sec.querySelector('.line-history-svg');
    const barOf = sec => sec.querySelector('.chart-controls');
    const store = `chart-alt:${location.pathname}:${g}`;
    // A control's id without its bar's suffix: the same control in the
    // other bar is that base plus the other suffix.
    const base = (el, bar) => {
      const k = bar.dataset.key ? '-' + bar.dataset.key : '';
      return k && el.id.endsWith(k) ? el.id.slice(0, -k.length) : el.id;
    };
    const twin = (el, from, to) => {
      const id = base(el, from) + (to.dataset.key ? '-' + to.dataset.key : '');
      return to.querySelector(`#${CSS.escape(id)}`);
    };
    let shown = -1;
    function show(i, carry) {
      if (i === shown) return;
      const old = shown >= 0 ? alts[shown] : null;
      alts.forEach((sec, n) => { sec.hidden = n !== i; });
      shown = i;
      try { sessionStorage.setItem(store, String(i)); } catch (e) { /* */ }
      group.querySelectorAll('.chart-alt-toggle input').forEach(r => {
        r.checked = Number(r.dataset.alt) === i;
      });
      const sec = alts[i];
      const svg = svgOf(sec);
      const api = svg && svg.chartApi;
      if (carry && old && barOf(old) && barOf(sec)) {
        const from = barOf(old), to = barOf(sec);
        from.querySelectorAll('input').forEach(el => {
          if (el.closest('.chart-alt-toggle')) return;
          const t = twin(el, from, to);
          if (!t || t.checked === el.checked) return;
          if (t.type === 'radio' && !el.checked) return;
          t.checked = el.checked;
          t.dispatchEvent(new Event('change', { bubbles: true }));
        });
        const oldApi = svgOf(old) && svgOf(old).chartApi;
        const keys = oldApi && oldApi.getChoice && oldApi.getChoice();
        if (keys && api && api.setChoice) api.setChoice(keys);
        const year = oldApi && oldApi.getYear && oldApi.getYear();
        if (year && api && api.setYear) api.setYear(year);
        const zoom = oldApi && oldApi.getZoom && oldApi.getZoom();
        if (zoom && api && api.setZoom) api.setZoom(zoom);
        const pin = oldApi && oldApi.getPin ? oldApi.getPin() : NaN;
        if (api && api.setPin) api.setPin(pin);
      }
      if (api && api.relayout) api.relayout();
    }
    alts.forEach(sec => {
      const bar = barOf(sec);
      if (!bar) return;
      // The pill is in the built page (chart.render_controls `alts`), so it
      // shows at the first paint; only its behaviour is added here.
      bar.querySelectorAll('.chart-alt-toggle input').forEach(r => {
        const i = Number(r.dataset.alt);
        r.addEventListener('change', () => { if (r.checked) show(i, true); });
      });
    });
    const named = alts.findIndex(
      sec => sec.id && '#' + sec.id === location.hash);
    let saved = -1;
    try { saved = Number(sessionStorage.getItem(store) ?? -1); }
    catch (e) { /* storage off: open on the first */ }
    show(named >= 0 ? named : (saved >= 0 && saved < alts.length ? saved : 0),
         false);
    group.dataset.altsReady = '1';   // stats.css: the others held out of flow
  });
  };
  if (charts.length) {
    Promise.all([
      import('./series-colours.js')
        .then((m) => { assignSeriesColours = m.assignSeriesColours; })
        .catch(() => { /* not deployed: the accent for every line */ }),
      import('../../引擎 Engines/event-marks/marks.js')
        .then((m) => { yearMarks = m; })
        .catch(() => { /* unreachable: whole history, no years */ }),
      import('./year-window.js')
        .then((m) => { yearWindow = m; })
        .catch(() => { /* not deployed: whole history, no years */ }),
      import('./view-address.js')
        .then((m) => { viewAddress = m; })
        .catch(() => { /* not deployed: the pills stay out of it */ }),
    ]).then(drawCharts).then(() => { if (viewAddress) viewAddress.start(); });
  } else {
    drawCharts();
  }
});
