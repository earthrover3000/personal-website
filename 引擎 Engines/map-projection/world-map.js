// world-map.js — reusable client-side world-map widget. Renders coastlines,
// graticule, optional country boundaries, and great-circle flight paths on a
// chosen projection + coordinate framing, all client-side on a Canvas. Built on
// PROJECTION_CONFIG + PROJ + MAPGEO + the WORLD_COASTLINE/BOUNDARIES/AIRPORTS
// data globals (all from 引擎 Engines/map-projection/).
//
// Usage (maps-projections "Great Circle Mapper" — full interactive controls):
//   createWorldMap({ mount: '#great-circle-mapper', controls: true });
// Usage (embed, e.g. travel-calendar — fixed framing + own routes, no UI):
//   createWorldMap({ mount: el, controls: false, coordinate: 'north',
//                    projection: 'equalearth', routes: [['LHR','HND'], ...] });

(function (root) {
  'use strict';
  var PROJ = root.PROJ, MAPGEO = root.MAPGEO;

  // Canvas palette, theme-aware (the site is dark by default, light only under prefers-color-scheme: light).
  // bathyColors / landColors are the terrain ramps, each keyed by the band's bound (ocean depth m / land
  // lower-elevation m). Values are sampled from GMT's classic `geo.cpt` hypsometric scheme (Wessel & Smith):
  // ocean pale→navy, land green→yellow→brown→grey. The LIGHT set is geo.cpt verbatim; the DARK set blends
  // each toward a dark anchor (geo.cpt assumes a paper background, so dark mode needs a parallel ramp).
  var LIGHT_PAL = {
    ocean: '#b7d2ea', land: '#cde0a8', coast: '#5f7d43',
    graticule: '#9bb6d0', edge: '#4f7193', border: '#9a7b5a', border1: '#a98d6e', marker: '#15202b', mercVoid: '#707a85', city: '#0e7490',   // border1 = admin-1 (province) lines, a step lighter than `border` so the hierarchy reads country > province
    bathyColors: { 0: '#f5ffff', 200: '#e4f8fc', 1000: '#a2dbf2', 2000: '#6ec3eb', 3000: '#53abe0', 4000: '#448dc9', 5000: '#3563a0', 6000: '#2f548a', 7000: '#294475', 8000: '#1f3055' },
    landColors: { 0: '#33893c', 500: '#a8bc66', 1000: '#d0a553', 2000: '#9e4201', 3000: '#64331a', 4000: '#694d3f', 5000: '#7f7e7d' },
    // UN-subregion shading: four distinct hues (coral / green / blue / sand), indexed by the colour
    // baked into WORLD_UN_REGIONS so no two land-adjacent subregions share one. Pastel so coastlines,
    // borders and route arcs stay legible on top; LIGHT set tuned for the paper background.
    regionColors: ['#e79a8e', '#9ecb92', '#9bb6e2', '#e7cd8a']
  };
  var DARK_PAL = {
    ocean: '#172430', land: '#36422f', coast: '#76926a',
    graticule: '#314a5e', edge: '#5e83a3', border: '#8f7458', border1: '#7c644b', marker: '#e9eef2', mercVoid: '#525c67', city: '#22d3ee',   // border1 = admin-1 (province) lines, dimmed toward the dark land so country strokes stay dominant
    bathyColors: { 0: '#4f5966', 200: '#4b5765', 1000: '#384f62', 2000: '#2a4960', 3000: '#22425d', 4000: '#1e3957', 5000: '#1a2e4b', 6000: '#182a45', 7000: '#16253f', 8000: '#131f36' },
    landColors: { 0: '#234925', 500: '#525d36', 1000: '#62542e', 2000: '#4e2c0e', 3000: '#362618', 4000: '#383126', 5000: '#41443f' },
    // Parallel four-colour subregion ramp for the dark theme: same hue order (coral/green/blue/sand),
    // darkened toward the dark ocean so the tint reads without glowing.
    regionColors: ['#7d4a42', '#42603c', '#3c4d70', '#6a5a33']
  };
  // Effective theme: the manual site toggle (<html data-theme>, set by
  // 界面 UI/page-widgets/theme-init.js) wins; in 'auto' (no attribute) fall
  // back to the OS via prefers-color-scheme.
  function darkMode() {
    var t = (typeof document !== 'undefined' && document.documentElement)
      ? document.documentElement.getAttribute('data-theme') : null;
    if (t === 'dark') return true;
    if (t === 'light') return false;
    return typeof matchMedia === 'function' && matchMedia('(prefers-color-scheme: dark)').matches;
  }
  function palette() { return darkMode() ? DARK_PAL : LIGHT_PAL; }
  var ROUTE_COLORS = ['#c0392b', '#1f6f3d', '#6c3483', '#b9770e', '#1a5276', '#7b241c'];
  var REGION_COLOR = '#e91e63';   // region-disc outline — vivid pink, distinct from the route palette + seam belts, legible on land/ocean in both themes
  // Mercator-limit overlay — marks Web Mercator's ±PROJ.MERCATOR_MAXLAT (85.05°) coverage limit. On
  // Hǎo/Equal Earth the two geographic polar caps are CUT OUT (punched transparent, crimson-ringed) so the
  // bit Mercator can't show reads as a literal hole. On the Mercator projection itself the caps are
  // already off-map, so instead a translucent crimson belt shades its own ±85.05° top/bottom clamp edge.
  var MERC_BAND = 3;                          // band width, degrees of latitude (the shaded belt on Mercator's own clamp edge)
  var MERC_FILL = 'rgba(192,57,43,0.22)';     // the shaded belt — translucent crimson (drawn on the Mercator projection's own top/bottom clamp)
  var MERC_EDGE = '#c0392b';                  // crimson ring on ±MERCATOR_MAXLAT — the cut-out cap boundary on Hǎo/Equal Earth
  var GRAT = 15;            // graticule spacing, degrees
  var NSAMP = 500;          // samples per graticule line / arc
  // Terrain-grid bin lower bounds — MUST match scripts/make_terrain_grid.py.
  // Ocean codes 0..11 map to DEPTH_BOUNDS (the historical NE bathymetry band
  // set, so PAL.bathyColors lookups keep identical visuals); land codes
  // TERRAIN_LAND_BASE.. map to LAND_BOUNDS (make_topography.py's LEVELS).
  var DEPTH_BOUNDS = [0, 200, 1000, 2000, 3000, 4000, 5000, 6000, 7000, 8000, 9000, 10000];
  var LAND_BOUNDS = [0, 500, 1000, 2000, 3000, 4000, 5000];
  var TERRAIN_LAND_BASE = 16;
  var DEFAULT_SIZE = 360;   // box px — matches the Region Map Explorer default
  var CROP_FILL = 0.94;     // crop framing (opts.crop): the region disc's diameter as a fraction of the square canvas edge — a small breathing margin around the full disc; per-crop opts.crop.fill overrides (1 = disc exactly inscribed, for circle-clipped hosts)
  var ZOOM_LEVELS = [1, 2, 4, 8, 16, 32];   // each step doubles: 100, 200, 400, 800, 1600, 3200 %
  // Quick-orient presets: which region sits at the top, as a fixed-dial angle (°, multiple of 15),
  // per vertical framing. Only the vertical (Northern/Southern) framings have these; the horizontal
  // (Eastern/Western) framings get an empty list.
  var ORIENT_PRESETS = {
    north: [['East Asia', 135], ['Europe', 30], ['North America', 285]],
    south: [['South America', 120], ['Oceania', 315], ['Africa', 15]]
  };
  var WORLDMAP_UID = 0;

  var STYLE_ID = '__world-map-styles';
  function injectStyles() {
    if (document.getElementById(STYLE_ID)) return;
    var s = document.createElement('style'); s.id = STYLE_ID;
    s.textContent =
      // Controls live in a floating ⚙ panel overlaying a full-bleed map; the map gets the
      // whole widget area. A small always-visible rail (compass + zoom + reset/save) stays out.
      '.gcm-controls{display:flex;flex-direction:column;gap:1rem;margin:0;}' +
      '.gcm-group{border:none;padding:0;margin:0;display:flex;flex-direction:column;gap:0.3rem;}' +
      '.gcm-group .gcm-legend{font-size:0.72rem;letter-spacing:0.04em;text-transform:uppercase;color:var(--muted);}' +
      '.gcm-opts{display:flex;flex-wrap:wrap;gap:0.35rem 0.8rem;align-items:center;}' +
      '.gcm-controls label{display:inline-flex;align-items:center;gap:0.35rem;font-size:0.9rem;color:var(--text);cursor:pointer;}' +
      '.gcm-controls input[type=radio],.gcm-controls input[type=checkbox]{accent-color:var(--accent);}' +
      '.gcm-controls label:has(input:disabled){color:var(--muted);opacity:0.55;cursor:default;}' +   // grey the WHOLE label of a disabled toggle (Provinces while Countries is off), not just the box
      // A group may stack several rows (Boundaries = countries + cities);
      // gcm-sublabel names a row, gcm-sep sets off a second control sharing it.
      '.gcm-sublabel{font-size:0.78rem;color:var(--muted);flex:0 0 auto;}' +
      '.gcm-sep{color:var(--border);user-select:none;}' +

      '.gcm-controls input[type=number]{font:inherit;width:5rem;padding:0.3rem 0.5rem;background:var(--bg);color:var(--text);border:1px solid var(--border);border-radius:4px;}' +
      '.gcm-controls select{font:inherit;padding:0.4rem 0.6rem;max-width:100%;background:var(--bg);color:var(--text);border:1px solid var(--border);border-radius:4px;}' +
      '.gcm-routesel{display:inline-flex;align-items:center;gap:0.35rem;}' +
      // Routes is one row: preset, typed routes + Add + Centre on it,
      // arrows. It wraps on a narrow panel; an error takes its own line.
      '.gcm-routesel select{max-width:11rem;}' +
      '.gcm-routefree{display:flex;align-items:center;gap:0.4rem;}' +
      '.gcm-errline{flex-basis:100%;}.gcm-errline:empty{display:none;}' +
      '.gcm-routefree input[type=text]{flex:1 1 8rem;width:8rem;min-width:8rem;font:inherit;padding:0.4rem 0.6rem;background:var(--bg);color:var(--text);border:1px solid var(--border);border-radius:4px;}' +
      '.gcm-btn{font:inherit;padding:0.35rem 0.7rem;background:var(--surface);color:var(--text);' +
      'border:1px solid var(--border);border-radius:4px;cursor:pointer;}' +
      '.gcm-btn:hover{border-color:var(--accent);}' +
      // full-bleed map stage (interactive only); embeds keep a plain block canvas sized by state.size
      '.gcm-wrap{display:flex;flex-direction:column;gap:0.5rem;width:100%;max-width:min(100%,82vh);}' +   // vertical stack: toolbar, the square map, then the ⚙ settings block — all the SAME (map) width
      '.gcm-stage{position:relative;}' +
      '.gcm-stage.gcm-interactive{width:100%;aspect-ratio:1/1;}' +   // full-width square (the wrap caps the width); the toolbar sits above it
      '.gcm-canvas{display:block;background:transparent;border:1px solid var(--border);border-radius:6px;touch-action:none;cursor:grab;}' +
      '.gcm-canvas:active{cursor:grabbing;}' +
      '.gcm-interactive .gcm-canvas{position:absolute;inset:0;width:100%;height:100%;}' +
      // ⚙ settings live BELOW the map as a collapsible block (the toggle bar + the panel), NOT as an
      // overlay — so opening them never covers the canvas you're adjusting, and never blanks a phone-sized map.
      '.gcm-gear{display:inline-flex;align-items:center;gap:0.4rem;margin-top:0.6rem;font-size:0.95rem;}' +
      '.gcm-panel{width:100%;margin-top:0.5rem;' +
      'background:var(--surface);border:1px solid var(--border);border-radius:8px;padding:0.8rem 0.95rem;}' +
      '.gcm-panel.gcm-hidden{display:none;}' +
      '.gcm-panelhead{display:flex;justify-content:space-between;align-items:center;gap:1rem;margin-bottom:0.6rem;}' +
      '.gcm-paneltitle{font-size:0.74rem;letter-spacing:0.06em;text-transform:uppercase;color:var(--muted);font-weight:600;}' +
      '.gcm-panelclose{padding:0.15rem 0.5rem;line-height:1;}' +
      '.gcm-toolbar{display:flex;flex-direction:column;gap:0.4rem;width:100%;}' +   // two stacked rows ABOVE the map: selectors, then view controls
      '.gcm-toolrow{display:flex;align-items:center;flex-wrap:wrap;gap:0.4rem 0.9rem;width:100%;}' +
      '.gcm-toolfield{display:inline-flex;align-items:center;gap:0.3rem;font-size:0.85rem;color:var(--muted);}' +   // "Projection:" / "Hemisphere:" labelled select
      '.gcm-toolgroup{display:flex;align-items:center;gap:0.35rem;}' +
      '.gcm-toolright{margin-left:auto;}' +   // actions pinned right; the flex gap between the groups absorbs the live-checkbox show/hide so nothing else shifts
      '.gcm-compass svg{display:block;}' +
      '.gcm-toolbar select{font:inherit;padding:0.3rem 0.45rem;max-width:11rem;background:var(--bg);color:var(--text);border:1px solid var(--border);border-radius:4px;cursor:pointer;}' +
      '.gcm-toolbar select:disabled{opacity:0.45;cursor:default;}' +   // Hemisphere while Spilhaus (which brings its own framing) is chosen
      '.gcm-zbtns{display:flex;align-items:center;gap:0.3rem;}' +
      '.gcm-zbtns .gcm-zoombtn{width:2.4rem;}' +
      '.gcm-railbtn{white-space:nowrap;}' +
      '.gcm-compass{display:flex;cursor:pointer;}' +
      '.gcm-compass:hover{opacity:0.82;}' +
      '.gcm-zoombtn{height:2.2rem;text-align:center;padding:0;font-size:1.2rem;line-height:1;}' +
      '.gcm-zoom-readout{text-align:center;font-size:0.8rem;color:var(--muted);font-variant-numeric:tabular-nums;background:var(--surface);border-radius:4px;padding:0 0.3rem;}' +
      '.gcm-dial .gcm-zoombtn{min-width:2.2rem;padding:0 0.35rem;}' +
      '.gcm-orient-readout{min-width:3.6rem;white-space:nowrap;text-align:center;font-size:0.85rem;color:var(--muted);font-variant-numeric:tabular-nums;}' +
      '.gcm-northup,.gcm-northlive{display:inline-flex;align-items:center;gap:0.15rem;font-size:0.78rem;color:var(--muted);}' +
      '.gcm-northlive{background:var(--surface);border-radius:4px;padding:0 0.25rem;}' +
      '.gcm-zoombtn:disabled{opacity:0.4;cursor:default;}' +
      '.gcm-err{color:#d9534f;font-size:0.85rem;}';
    document.head.appendChild(s);
  }

  function el(tag, cls, html) { var e = document.createElement(tag); if (cls) e.className = cls; if (html != null) e.innerHTML = html; return e; }

  function createWorldMap(opts) {
    opts = opts || {};
    var instanceId = ++WORLDMAP_UID;
    var cfg = root.PROJECTION_CONFIG;
    // PAGE policy (preset route groups + initial control state) is NOT in the shared engine config —
    // the consumer passes it in: maps-projections supplies opts.presets / opts.uiDefaults from its
    // own great-circle.js. (cfg.routes / cfg.defaults are accepted as a legacy fallback only.)
    var presets = opts.presets || cfg.routes || {};
    var uiDefaults = opts.uiDefaults || cfg.defaults || {};
    // Static region-disc overlays: each {lat, lon, radiusKm|defaultRadiusKm} is drawn as the image,
    // on THIS framing, of the exact Web-Mercator crop the Region Map Explorer shows (PROJ.mercatorDisc).
    // Outline only. The {defaultRadiusKm} alias lets the Region Explorer's region list pass straight through.
    var regions = opts.regions || [];
    // Optional lazy data sources: {terrain:url, regions:url}. When given, the heavy data globals
    // are NOT shipped up-front — they're fetched on first toggle-on so the UI/basemap load fast. Absent →
    // the layer just no-ops until its global is present (e.g. eager <script>, or never).
    // `terrain` serves BOTH the Ocean-depth and Land-elevation toggles (one combined
    // WORLD_TERRAIN_GRID file — see scripts/make_terrain_grid.py).
    var lazyLayers = opts.lazyLayers || {};
    var onRegionClick = typeof opts.onRegionClick === 'function' ? opts.onRegionClick : null;   // click a disc's area → callback(region)
    var disablePan = !!opts.disablePan;                                                          // skip drag-to-pan (used by the static Region overview)
    var lastRegionPolys = [];                                                                    // each region's px-space outline from the last draw(), for click hit-testing
    var cities = opts.cities && opts.cities.world ? opts.cities : null;                            // world/lived city-dot lists (Great Circle Mapper only)
    var lastCityDots = [];                                                                         // each drawn city dot's px {x,y,label}, for hover hit-testing
    var mount = typeof opts.mount === 'string' ? document.querySelector(opts.mount) : opts.mount;
    if (!mount) throw new Error('createWorldMap: mount not found');
    injectStyles();
    var showControls = opts.controls !== false;
    var state = {
      coordinate: opts.coordinate || cfg.default_coordinate,
      projection: opts.projection || cfg.default_projection,
      boundaries: opts.boundaries != null ? opts.boundaries : !!uiDefaults.boundaries,
      admin1: opts.admin1 != null ? opts.admin1 : !!uiDefaults.admin1,   // first-order (state/province) borders, seven largest countries (WORLD_ADMIN1, lazy); drawn only while `boundaries` is on
      bathymetry: opts.bathymetry != null ? opts.bathymetry : !!uiDefaults.bathymetry,   // ocean-depth tint bands (WORLD_TERRAIN_GRID codes 0..11)
      topography: opts.topography != null ? opts.topography : !!uiDefaults.topography,    // land elevation shade bands (WORLD_TERRAIN_GRID codes 16..)
      regions: opts.regions != null ? opts.regions : !!uiDefaults.regions,                // UN-subregion 4-colour shading (WORLD_UN_REGIONS); mutually exclusive with topography (both shade land)
      mercatorEdge: opts.mercatorEdge != null ? opts.mercatorEdge : !!uiDefaults.mercator_edge,   // STANDARD Web Mercator's ±85.05° limit: cut the GEOGRAPHIC polar caps out of Hǎo/Equal Earth; band the equatorial-Mercator clamp
      mercatorEdgeGen: opts.mercatorEdgeGen != null ? opts.mercatorEdgeGen : !!uiDefaults.mercator_edge_gen,   // the OBLIQUE Mercator's own ±85.05° limit (GENERALIZED poles) — separate toggle; band on the Mercator projection's clamp, cut out on Hǎo/Equal Earth
      edges: !!opts.edges,                                // overlay the Hǎo Northern & Southern map edges (seam half-meridians) as geographic curves
      middleLine: !!opts.middleLine,                      // draw the central meridian (the straight middle axis a centred route lies on) at graticule weight
      flightMode: opts.flightMode || uiDefaults.flight_paths || 'selected',
      routeArrows: opts.routeArrows != null ? !!opts.routeArrows : !!uiDefaults.flight_arrows,   // draw a direction arrowhead at each route arc's midpoint (origin → destination); embeds force it on via opts.routeArrows
      routeGroup: presets.default_group || '',            // '' → dropdown rests on "(none)" = no flights
      freeRoutes: opts.routes || [], freePoints: [],
      size: opts.size || DEFAULT_SIZE,
      detail: opts.detail || uiDefaults.detail || 'fine',   // fine (50m) | coarse (110m)
      orientation: normalizeOrient(opts.orientation),   // fixed-dial rotation in degrees, multiple of 15 (pure rotation, never a flip)
      orientMode: opts.northUp ? 'north' : 'fixed',      // fixed (manual dial) | north (dynamic: keep local north at the view centre up)
      northLive: !!opts.northLive,                       // north mode: re-orient live during drag (default off → settle on release)
      _theta: -normalizeOrient(opts.orientation) * Math.PI / 180,  // applied rotation (radians); recomputed each render in north mode
      zoom: 1, cx: null, cy: null,   // projected coords shown at the canvas centre (null → init to the projection centre); rotation/zoom pivot here
      centreOverride: null,          // {lat,lon}: a custom vertical-framing centre (from "Centre on it" or typed lat/lon); overrides the preset hemisphere
      centreArc: null,               // [codeA, codeB]: the arc we re-centred on, drawn straight down the middle
      stitch: opts.stitch != null ? !!opts.stitch : !!uiDefaults.stitch_edges   // Spilhaus square only: continue the map past its edges (see stitchTiles)
    };
    state.cityLayer = cities ? (opts.cityLayer || uiDefaults.city_layer || 'none') : 'none';   // 'none' | 'world' | 'lived' (mutually-exclusive city-dot layers)
    state.hoverCity = null;                                                                    // label of the hovered city dot (shown as a tooltip)
    var DEFAULT_ORIENT = state.orientation, DEFAULT_MODE = state.orientMode;   // page-load orientation, restored by Reset
    if (opts.centreArc && opts.centreArc.length === 2) {                 // embed/init: centre on an arc so it runs straight down the middle
      var _a = root.WORLD_AIRPORTS[opts.centreArc[0].toUpperCase()], _b = root.WORLD_AIRPORTS[opts.centreArc[1].toUpperCase()];
      if (_a && _b) { var _c = PROJ.centreForStraightLine([_a[0], _a[1]], [_b[0], _b[1]]); if (_c) { state.centreOverride = _c; state.centreArc = [opts.centreArc[0].toUpperCase(), opts.centreArc[1].toUpperCase()]; } }
    } else if (opts.centre) { state.centreOverride = opts.centre; }       // or a direct {lat,lon} centre

    var canvas = el('canvas', 'gcm-canvas');
    var ctx = canvas.getContext('2d');
    var freeWrap, errSpan, zoomReadout, orientReadout, selectedWrap, syncOrientUI = function () {}, syncOrientPresets = function () {}, orientSel, lastScale = 1, compassEl, compassNeedle, compassCircle, liveLab, liveChk, latBox, lonBox, centreChk;
    var framingInputs = [];   // the framing controls a self-framed projection (Spilhaus) greys out — see syncFramingUI
    var squareOnlyInputs = [];   // ...and the reverse: controls that exist only for the Spilhaus square

    if (showControls) {
      var controls = el('div', 'gcm-controls');
      // PROJECTION + HEMISPHERE are promoted to the TOOLBAR (built below as compact dropdowns) — they're
      // the headline "what map am I looking at" controls, so they're not buried in this panel.
      //
      // Panel order runs most-reached-for first: Routes (the page's whole point) → Framing (where the
      // map points, after the routes whose "Centre on it" sets it) → the two
      // geography groups → the projection guides. Each group is built by one of the builders
      // further down; none of them is a catch-all.
      //
      // ROUTES — a preset group AND your own additive paths
      var flightGroup = el('fieldset', 'gcm-group gcm-flightgroup');     // a preset group AND custom routes can be shown together (custom is additive)
      flightGroup.appendChild(el('span', 'gcm-legend', 'Routes'));
      var flightOpts = el('div', 'gcm-opts');

      selectedWrap = el('span', 'gcm-routesel');                         // preset route-group dropdown
      var groupSel = el('select');
      var noneOpt = document.createElement('option'); noneOpt.value = ''; noneOpt.textContent = 'Preset routes…';   // resting state = no preset (custom can still add)
      if (!state.routeGroup) noneOpt.selected = true; groupSel.appendChild(noneOpt);
      var optgroups = {}, catOrder = [];                                 // group options under <optgroup> headers by `category`
      ((presets && presets.groups) || []).forEach(function (g) {
        var cat = g.category || 'Other';
        if (!optgroups[cat]) { optgroups[cat] = document.createElement('optgroup'); optgroups[cat].label = cat; catOrder.push(cat); }
        var o = document.createElement('option'); o.value = g.id; o.textContent = g.label;
        if (g.id === state.routeGroup) o.selected = true; optgroups[cat].appendChild(o);
      });
      catOrder.forEach(function (cat) { groupSel.appendChild(optgroups[cat]); });
      groupSel.addEventListener('change', function () { state.routeGroup = groupSel.value; render(); });
      selectedWrap.appendChild(groupSel);

      freeWrap = el('span', 'gcm-routefree'); freeWrap.style.flex = '1 1 18rem';   // custom routes ADDED on top of the selected preset; grows to fill the row
      var input = el('input'); input.type = 'text'; input.placeholder = '+ add your own: NRT, PEK-JFK, LHR-HND-SIN';
      var drawBtn = el('button', 'gcm-btn', 'Add'); errSpan = el('span', 'gcm-err gcm-errline');
      function applyFree() {
        var r = parseRoutes(input.value);
        state.freeRoutes = r.routes; state.freePoints = r.points;
        errSpan.textContent = r.errors.length
          ? 'Unknown: ' + r.errors.join(', ') : '';
        if (centreChk.checked) centreOnFirstLeg(); else render();
      }
      // "Centre on it": the FIRST leg typed becomes the straight middle
      // line. Typed routes only — a preset group has no obvious first
      // route. A first leg that will not resolve (unknown code, or no leg
      // yet) leaves the centre where it was; "Unknown:" already says why.
      function centreOnFirstLeg() {
        var AIR = root.WORLD_AIRPORTS, leg = firstLeg(input.value);
        var A = leg && AIR[leg[0]], B = leg && AIR[leg[1]];
        var c = A && B &&
          PROJ.centreForStraightLine([A[0], A[1]], [B[0], B[1]]);
        if (A && B && !c) errSpan.textContent = leg.join('–') +
          ': no unique great circle (identical or antipodal).';
        var arc = state.centreArc;
        var same = c && arc && arc[0] === leg[0] && arc[1] === leg[1];
        if (c && !same) {
          state.centreOverride = c; state.centreArc = leg;
          updateCentreBoxes(); resetView();
        }
        render();
      }
      function uncentre() {           // back to the hemisphere's own centre
        if (!state.centreArc) return;
        state.centreOverride = null; state.centreArc = null;
        updateCentreBoxes(); resetView(); render();
      }
      drawBtn.addEventListener('click', applyFree);
      input.addEventListener('keydown', function (e) {
        if (e.key === 'Enter') applyFree();
      });
      if (state.centreArc && !input.value) {  // an init centreArc: typed leg
        input.value = state.centreArc.join('-');
        state.freeRoutes = [state.centreArc.slice()];
      }
      freeWrap.appendChild(input); freeWrap.appendChild(drawBtn);
      centreChk = check(freeWrap, 'Centre on it', !!state.centreArc,
        function (v) { if (v) centreOnFirstLeg(); else uncentre(); });
      centreChk.parentNode.style.whiteSpace = 'nowrap';
      centreChk.parentNode.title = 'Turn the globe so the first route ' +
        'you typed runs straight across the middle';
      framingInputs.push(centreChk);

      // One row: preset, typed routes, then Direction arrows, which
      // DECORATES the arcs and so lives here rather than in the basemap
      // layers. The error line drops below the row when it has text.
      flightOpts.appendChild(selectedWrap); flightOpts.appendChild(freeWrap);
      var arrowChk = check(flightOpts, 'Direction arrows', state.routeArrows,
        function (v) { state.routeArrows = v; render(); });
      arrowChk.parentNode.style.whiteSpace = 'nowrap';
      arrowChk.parentNode.title = 'An arrowhead mid-arc, origin → destination';
      flightOpts.appendChild(errSpan);
      flightGroup.appendChild(flightOpts);
      controls.appendChild(flightGroup);

      // FRAMING — where the map is pointed: the rotation dial with its
      // "put a region up" presets (the north-up lock lives on the compass
      // in the toolbar), and the projection centre as lat/lon. Centring on
      // a flight arc is the Routes box's "Centre on it"; these boxes show
      // the result.
      var framingGroup = groupEl('Framing');
      // Rotation and Centre share a row; the lat/lon boxes carry their
      // names as placeholders (seen when blank: the Eastern/Western framings).
      var centreOpts = orientationRow();
      var centreErr = el('span', 'gcm-err gcm-errline');
      centreOpts.appendChild(el('span', 'gcm-sep', '|'));
      centreOpts.appendChild(el('span', 'gcm-sublabel', 'Centre'));
      var numStyle = 'font:inherit;width:4rem;padding:0.35rem 0.4rem;background:var(--bg);color:var(--text);border:1px solid var(--border);border-radius:4px;';
      latBox = el('input'); lonBox = el('input'); latBox.type = lonBox.type = 'text';
      latBox.placeholder = 'lat'; lonBox.placeholder = 'lon';
      latBox.style.cssText = lonBox.style.cssText = numStyle; latBox.title = 'centre latitude °  (+ = N)'; lonBox.title = 'centre longitude °  (+ = E)';
      // Typed lat/lon → custom centre; drops any arc (unticks "Centre on it").
      function applyManualCentre() {
        var la = parseFloat(latBox.value), lo = parseFloat(lonBox.value);
        if (isNaN(la) || isNaN(lo) || la < -90 || la > 90 || lo < -180 || lo > 180) { centreErr.textContent = 'centre needs lat ∈ [−90,90], lon ∈ [−180,180]'; return; }
        centreErr.textContent = '';
        state.centreOverride = { lat: la, lon: lo }; state.centreArc = null;
        updateCentreBoxes(); render();   // keep the current zoom/pan — nudging the centre shouldn't reset the view
      }
      latBox.addEventListener('change', applyManualCentre); lonBox.addEventListener('change', applyManualCentre);
      latBox.addEventListener('keydown', function (e) { if (e.key === 'Enter') applyManualCentre(); });
      lonBox.addEventListener('keydown', function (e) { if (e.key === 'Enter') applyManualCentre(); });
      centreOpts.appendChild(latBox);
      centreOpts.appendChild(lonBox);
      centreOpts.appendChild(centreErr);
      framingInputs.push(latBox, lonBox);
      framingGroup.appendChild(centreOpts);
      var stitchRow = optRow();                                           // the one framing control that is ONLY for Spilhaus (the square)
      stitchRow.appendChild(el('span', 'gcm-sublabel', 'Edges'));
      squareOnlyInputs.push(check(stitchRow, 'Continue past the edges (Spilhaus square)', state.stitch, function (v) { state.stitch = v; render(); }));
      framingGroup.appendChild(stitchRow); controls.appendChild(framingGroup);
      updateCentreBoxes();                                               // show the starting framing's centre immediately

      // GEOGRAPHY — the basemap itself, then the human geography drawn on it, then the overlays that
      // describe the projection rather than the world. These three replace the old single "Layers"
      // fieldset, which had grown to 14 unrelated controls in one flat row.
      controls.appendChild(baseMapGroup());
      controls.appendChild(placesGroup());
      controls.appendChild(guidesGroup());


    }

    var stage = el('div', 'gcm-stage' + (showControls ? ' gcm-interactive' : ''));
    stage.appendChild(canvas);
    if (showControls) {
      // ⚙ settings: a collapsible block stacked BELOW the map (appended to the mount after the wrap,
      // not inside the stage), so opening it never covers the canvas. The toggle bar stays visible and
      // its caret reflects open/closed; the choice is remembered across visits.
      var gearBtn = el('button', 'gcm-btn gcm-gear'); gearBtn.title = 'Show/hide map settings';
      var panel = el('div', 'gcm-panel');
      var phead = el('div', 'gcm-panelhead');
      phead.appendChild(el('span', 'gcm-paneltitle', 'Map settings'));
      var pclose = el('button', 'gcm-btn gcm-panelclose', '✕'); pclose.title = 'Close settings';
      phead.appendChild(pclose); panel.appendChild(phead); panel.appendChild(controls);
      function setPanel(open) { panel.classList.toggle('gcm-hidden', !open); gearBtn.innerHTML = '⚙ Map settings ' + (open ? '▾' : '▸'); try { localStorage.setItem('gcmPanelOpen', open ? '1' : '0'); } catch (e) {} }
      gearBtn.addEventListener('click', function () { setPanel(panel.classList.contains('gcm-hidden')); });   // toggle open ↔ closed
      pclose.addEventListener('click', function () { setPanel(false); });
      var open0 = true; try { if (localStorage.getItem('gcmPanelOpen') === '0') open0 = false; } catch (e) {}
      setPanel(open0);

      // always-visible toolbar ABOVE the map: zoom (− / readout / +) + compass (north-up) + live on the
      // LEFT (the "view tools"), Reset / Save PNG pinned RIGHT (the "actions"). `live` is the LAST item of
      // the left group — at the inner edge by the flex gap — so toggling it only resizes the gap; the
      // compass and zoom never move.
      var toolbar = el('div', 'gcm-toolbar');
      compassEl = el('div', 'gcm-compass');
      compassEl.innerHTML = '<svg width="48" height="48" viewBox="-28 -28 56 56" aria-label="compass: needle points to north">'
        + '<circle r="18" fill="#fff" stroke="#bbb" stroke-width="1"/>'
        + '<g class="gcm-needle">'
        + '<polygon points="0,-14 4,1 -4,1" fill="#c0392b"/>'           // north half (red), tip up by default
        + '<polygon points="0,14 4,-1 -4,-1" fill="#9aa0a6"/>'          // south half (grey)
        + '<text x="0" y="-20" text-anchor="middle" font-size="8.5" font-weight="bold" fill="#c0392b">N</text>'  // just outside the bezel at the north tip (viewBox padded so it never clips)
        + '</g></svg>';
      compassNeedle = compassEl.querySelector('.gcm-needle');
      compassCircle = compassEl.querySelector('circle');
      compassEl.title = 'Click to lock north up';
      compassEl.addEventListener('click', function () {                  // compass IS the north-up toggle: click to lock, click again to unlock
        state.orientMode = state.orientMode === 'north' ? 'fixed' : 'north';
        if (orientSel) orientSel.value = '';                             // north-up isn't a region preset → clear the dropdown
        syncOrientUI(); render();
      });
      liveLab = el('label', 'gcm-northlive');                            // shown only when locked: live re-orient during drag vs settle on release
      liveChk = el('input'); liveChk.type = 'checkbox'; liveChk.checked = state.northLive;
      liveChk.addEventListener('change', function () { state.northLive = liveChk.checked; render(); });
      liveLab.appendChild(liveChk); liveLab.appendChild(document.createTextNode('live'));
      liveLab.title = 'Re-orient north live while dragging (off = settle on release)';
      var zbtns = el('div', 'gcm-zbtns');
      var zin = el('button', 'gcm-btn gcm-zoombtn', '+'); zin.title = 'Zoom in';
      var zout = el('button', 'gcm-btn gcm-zoombtn', '−'); zout.title = 'Zoom out';
      zoomReadout = el('span', 'gcm-zoom-readout', '100%');
      zin.addEventListener('click', function () { stepZoom(1); });
      zout.addEventListener('click', function () { stepZoom(-1); });
      zbtns.appendChild(zout); zbtns.appendChild(zoomReadout); zbtns.appendChild(zin);   // − 100% + (readout flanked by the buttons)
      var reset = el('button', 'gcm-btn gcm-railbtn', 'Reset'); reset.title = 'Back to 100%, preset centre & original orientation';
      reset.addEventListener('click', function () {
        state.centreOverride = null; state.centreArc = null;
        state.orientation = DEFAULT_ORIENT; state.orientMode = DEFAULT_MODE; state._theta = -DEFAULT_ORIENT * Math.PI / 180;   // restore the page-load orientation
        if (orientSel) orientSel.value = '';
        updateCentreBoxes(); syncOrientPresets(); syncOrientUI(); resetView(); render();
      });
      // Headline "what map" controls, promoted from the panel to the toolbar as compact dropdowns.
      function toolSelect(items, sel, title, onchange) {
        var s = el('select'); s.title = title;
        items.forEach(function (it) { var o = document.createElement('option'); o.value = it.id; o.textContent = it.label; if (it.id === sel) o.selected = true; s.appendChild(o); });
        s.addEventListener('change', function () { onchange(s.value); });
        return s;
      }
      var offered = cfg.projections.filter(function (p) { return !p.retired; });   // retired rows: kept for scripts, not offered
      var projSel = toolSelect(offered.map(idLabel), state.projection, 'Projection', function (v) { state.projection = v; updateCentreBoxes(); syncFramingUI(); resetView(); render(); });
      var hemiSel = toolSelect(cfg.coordinates.map(idLabel), state.coordinate, 'Which hemisphere the map is framed on', function (v) { state.coordinate = v; state.centreOverride = null; state.centreArc = null; updateCentreBoxes(); syncOrientPresets(); resetView(); render(); });
      framingInputs.push(hemiSel);
      function toolField(text, sel) { var f = el('label', 'gcm-toolfield'); f.appendChild(document.createTextNode(text)); f.appendChild(sel); return f; }
      // ROW 1 — "what map am I looking at": labelled Projection + Hemisphere selectors.
      var selRow = el('div', 'gcm-toolrow');
      selRow.appendChild(toolField('Projection:', projSel)); selRow.appendChild(toolField('Hemisphere:', hemiSel));
      // ROW 2 — "adjust the view": zoom + compass on the LEFT (live LAST = inner edge, so toggling it shifts
      // nothing), Save PNG and Reset pinned RIGHT.
      var ctrlRow = el('div', 'gcm-toolrow');
      var toolLeft = el('div', 'gcm-toolgroup'); toolLeft.appendChild(zbtns); toolLeft.appendChild(compassEl); toolLeft.appendChild(liveLab);
      var save = el('button', 'gcm-btn gcm-railbtn', 'Save PNG');
      save.title = 'Download the current map as a lossless 2× PNG';
      save.addEventListener('click', savePng);
      var toolRight = el('div', 'gcm-toolgroup gcm-toolright');
      toolRight.appendChild(save); toolRight.appendChild(reset);
      ctrlRow.appendChild(toolLeft); ctrlRow.appendChild(toolRight);
      toolbar.appendChild(selRow); toolbar.appendChild(ctrlRow);
      syncFramingUI();                                                    // a page that opens on Spilhaus starts with the framing controls greyed
      syncOrientUI();                                                    // set the "live" checkbox's initial visibility now that it exists
    }
    if (showControls) {                                                  // vertical stack: toolbar, the square map, then the ⚙ settings block — all the map's width, nothing overlaps
      var wrap = el('div', 'gcm-wrap');
      wrap.appendChild(toolbar); wrap.appendChild(stage); wrap.appendChild(gearBtn); wrap.appendChild(panel);
      mount.appendChild(wrap);
    } else {
      mount.appendChild(stage);                                          // embed: just the square canvas, no rail
      // Reserve the box at the default size NOW (before the deferred first render) so the page
      // doesn't reflow when the map later fills in. render() recomputes the exact size; on a
      // container at least this wide that's identical, so there's no shift. (The interactive
      // stage reserves itself via its aspect-ratio CSS, so this is only needed for embeds.)
      canvas.style.width = canvas.style.height = state.size + 'px';
      canvas.style.maxWidth = '100%';
    }

    function idLabel(o) { return { id: o.id, label: o.label }; }
    function syncFlightUI() { }   // preset dropdown and custom box are both always visible now (custom is additive)

    // ---- panel control primitives ----------------------------------------
    // Shared by every group builder below, so a control looks and behaves the
    // same wherever it lands.
    function groupEl(legend) {
      var g = el('fieldset', 'gcm-group'); g.appendChild(el('span', 'gcm-legend', legend)); return g;
    }
    function optRow(cls) { return el('div', 'gcm-opts' + (cls ? ' ' + cls : '')); }
    function check(into, text, on, fn) {
      var lab = el('label'); var c = el('input'); c.type = 'checkbox'; c.checked = on;
      c.addEventListener('change', function () { fn(c.checked); });
      lab.appendChild(c); lab.appendChild(document.createTextNode(text)); into.appendChild(lab);
      return c;
    }
    // A mutually-exclusive set, rendered as what it actually IS. These choices
    // used to be checkboxes that silently unticked each other, so the exclusion
    // was only discoverable by tripping over it; radios state the rule up front.
    // items = [[value, label], …]; onpick(value) fires on selection.
    function radioSet(into, name, items, current, onpick) {
      items.forEach(function (it) {
        var lab = el('label'); var r = el('input');
        r.type = 'radio'; r.name = name + '-' + instanceId; r.value = it[0]; r.checked = (current === it[0]);
        r.addEventListener('change', function () { if (r.checked) onpick(it[0]); });
        lab.appendChild(r); lab.appendChild(document.createTextNode(it[1])); into.appendChild(lab);
      });
    }

    // ---- panel groups -----------------------------------------------------
    // BASE MAP — the earth itself: how much detail is drawn, and how the surface
    // is coloured.
    function landShade() { return state.topography ? 'topography' : (state.regions ? 'regions' : 'none'); }
    function baseMapGroup() {
      var g = groupEl('Base map');
      var r1 = optRow();
      r1.appendChild(el('span', 'gcm-sublabel', 'Resolution'));
      radioSet(r1, 'detail', [['coarse', 'Coarse'], ['fine', 'Fine']], state.detail,
        function (v) { state.detail = v; render(); });
      g.appendChild(r1);
      // Land elevation and UN regions both PAINT THE LAND, so at most one applies.
      // One radio set with an explicit "None" replaces the pair of checkboxes that
      // used to untick each other behind the user's back.
      var r2 = optRow();
      r2.appendChild(el('span', 'gcm-sublabel', 'Land & ocean shading'));
      radioSet(r2, 'landshade', [['none', 'None'], ['topography', 'Land elevation'], ['regions', 'World regions']], landShade(),
        function (v) {
          state.topography = (v === 'topography');
          state.regions = (v === 'regions');
          // WORLD_UN_REGIONS is lazy: fetch on first pick, and let its arrival
          // invalidate the geom cache. The terrain grid behind Land elevation
          // lazy-loads from the draw path instead, so it needs nothing here.
          if (v === 'regions') ensureLayer('WORLD_UN_REGIONS', lazyLayers.regions, function (fresh) { if (fresh) geomKey = ''; render(); });
          else render();
        });
      // Ocean depth shades WATER, so it is independent of the land choice;
      // it shares the row, set off by a rule.
      r2.appendChild(el('span', 'gcm-sep', '|'));
      check(r2, 'Ocean depth', state.bathymetry,
        function (v) { state.bathymetry = v; render(); });
      g.appendChild(r2);
      return g;
    }
    // BOUNDARIES & PLACES — the human geography drawn on top of the basemap.
    function placesGroup() {
      var g = groupEl('Boundaries & places');
      var adm1Chk;
      var r1 = optRow();
      check(r1, 'Countries', state.boundaries, function (v) {
        state.boundaries = v;
        if (adm1Chk) adm1Chk.disabled = !v;               // Provinces subdivide the country layer — meaningless (and greyed) without it
        render();
      });
      // Admin-1 (state/province) borders for the seven largest countries, lazy
      // like the UN regions. Provinces is a CHILD of Countries: it follows it on
      // the same row behind a › and greys out while Countries is off.
      r1.appendChild(el('span', 'gcm-sep', '›'));
      adm1Chk = check(r1, 'Provinces', state.admin1, function (v) {
        state.admin1 = v;
        if (v) ensureLayer('WORLD_ADMIN1', lazyLayers.admin1, function (fresh) { if (fresh) geomKey = ''; render(); });
        else render();
      });
      adm1Chk.disabled = !state.boundaries;
      g.appendChild(r1);
      if (cities) {                                       // city-dot layers: World (49 GaWC) or Lived-in (4); name on hover
        var r3 = optRow();
        r3.appendChild(el('span', 'gcm-sublabel', 'Cities'));
        radioSet(r3, 'citylayer', [['none', 'None'], ['world', 'World cities'], ['lived', 'Lived-in cities']], state.cityLayer,
          function (v) { state.cityLayer = v; render(); });
        g.appendChild(r3);
      }
      return g;
    }
    // PROJECTION GUIDES — overlays that describe the PROJECTION rather than the
    // world: where this framing's seams fall, what Web Mercator cannot reach, and
    // the straight central axis. Kept apart from the geography groups because on
    // a page about projections these are the subject, not map furniture.
    function guidesGroup() {
      var g = groupEl('Projection guides');
      var opts = optRow();
      check(opts, 'N/S seam belts', state.edges, function (v) { state.edges = v; render(); });
      check(opts, 'Mercator limit (poles)', state.mercatorEdge, function (v) { state.mercatorEdge = v; render(); });
      // The generalized poles are THIS framing's own; Spilhaus brings a framing no Mercator shares, so
      // there the toggle would only paint two meaningless discs over the square's corners.
      framingInputs.push(check(opts, 'Mercator limit (gen. poles)', state.mercatorEdgeGen, function (v) { state.mercatorEdgeGen = v; render(); }));
      check(opts, 'Central axis', state.middleLine, function (v) { state.middleLine = v; render(); });
      g.appendChild(opts); return g;
    }
    function normalizeOrient(o) {                                     // -> degrees, multiple of 15, in [0,360)
      if (o == null || o === 'top') return 0;
      if (o === 'bottom') return 180;
      var n = parseFloat(o); if (!isFinite(n)) return 0;
      return ((Math.round(n / 15) * 15) % 360 + 360) % 360;
    }
    function updateOrientReadout() {
      if (!orientReadout) return;
      if (state.orientMode === 'north') { orientReadout.textContent = 'north up'; return; }
      var d = state.orientation;
      orientReadout.textContent = d + '°';                  // 0° = top, 180° = bottom
      orientReadout.title = 'map rotation, clockwise from the top';
    }
    // Fixed dial (15° steps; 0°=top, 180°=bottom) OR dynamic North up. Returns a
    // ROW, not a whole group: it shares the "Framing" fieldset with the centre
    // controls, since both answer "where is the map pointed".
    function orientationRow() {
      var opts = el('div', 'gcm-opts gcm-dial');
      opts.appendChild(el('span', 'gcm-sublabel', 'Rotation'));
      var dec = el('button', 'gcm-btn gcm-zoombtn', '↺'); dec.title = 'Rotate counter-clockwise 15°';
      orientReadout = el('span', 'gcm-orient-readout');
      var inc = el('button', 'gcm-btn gcm-zoombtn', '↻'); inc.title = 'Rotate clockwise 15°';
      var flip = el('button', 'gcm-btn gcm-zoombtn', '180°'); flip.title = 'Rotate 180°';
      function step(deg) { if (state.orientMode === 'north') return; state.orientation = ((state.orientation + deg) % 360 + 360) % 360; if (orientSel) orientSel.value = ''; updateOrientReadout(); render(); }   // manual rotate ≠ a region preset → clear the dropdown
      dec.addEventListener('click', function () { step(-15); });      // ↺ counts the readout down (345…); ↻ counts up (15…)
      inc.addEventListener('click', function () { step(15); });
      flip.addEventListener('click', function () { step(180); });
      opts.appendChild(dec); opts.appendChild(orientReadout); opts.appendChild(inc); opts.appendChild(flip);
      orientSel = el('select'); orientSel.title = 'Snap the rotation so a region sits at the top';   // quick-orient: pick a region to put at the top
      syncOrientPresets = function () {                                  // populate per focused hemisphere (empty for Eastern/Western)
        orientSel.innerHTML = ''; var def = document.createElement('option'); def.value = ''; def.textContent = 'Put region up…'; orientSel.appendChild(def);
        var presets = pinnedCoord() ? [] : (ORIENT_PRESETS[state.coordinate] || []);   // presets are per hemisphere; a self-framed projection has none
        presets.forEach(function (r) { var o = document.createElement('option'); o.value = r[1]; o.textContent = r[0]; orientSel.appendChild(o); });
        orientSel.disabled = presets.length === 0;
      };
      orientSel.addEventListener('change', function () {
        if (orientSel.value === '') return;
        state.orientMode = 'fixed'; state.orientation = normalizeOrient(parseFloat(orientSel.value));   // a region preset is a fixed angle → leave north-lock
        syncOrientUI(); render();                                        // keep the chosen region showing in the dropdown
      });
      syncOrientPresets(); opts.appendChild(orientSel);
      // North up (and its "live" toggle) live in the right rail beside the compass, not here.
      syncOrientUI = function () {
        var on = state.orientMode === 'north';
        dec.disabled = on; inc.disabled = on; flip.disabled = on;
        if (liveLab) { liveLab.style.display = on ? '' : 'none'; if (liveChk) liveChk.checked = state.northLive; }   // display:none (not visibility) — live is at the left group's inner edge, so hiding it just shrinks the gap; nothing else shifts
        updateOrientReadout(); updateCompass();
      };
      syncOrientUI(); return opts;
    }
    function stepZoom(dir) {                                          // move to the next/prev round stop
      var idx = 0, best = Infinity;
      for (var i = 0; i < ZOOM_LEVELS.length; i++) { var d = Math.abs(ZOOM_LEVELS[i] - state.zoom); if (d < best) { best = d; idx = i; } }
      setZoom(ZOOM_LEVELS[Math.max(0, Math.min(ZOOM_LEVELS.length - 1, idx + dir))]);
    }
    function setZoom(z) {
      if (z < 1) z = 1;
      state.zoom = z; updateZoomReadout(); render();                  // zoom pivots on the centre point automatically
    }
    function resetView() { state.zoom = 1; state.cx = null; state.cy = null; updateZoomReadout(); }   // size + centre only — orientation mode/angle are left as the user set them
    // ---- close-up CROP framing (embed only) -------------------------------
    // opts.crop = {lat, lon, radiusKm|defaultRadiusKm, fill?} frames the view on that region's canonical
    // Web-Mercator disc — the SAME circle the Region Explorer shows and mercatorDisc() outlines —
    // so the full disc fills the square canvas (diameter = CROP_FILL of the edge). Meaningful only
    // with projection 'mercator' on a horizontal (equatorial) framing, where the disc is a true
    // CIRCLE in projected space; the engine picks that framing itself (cropCoordinate), so callers
    // pass no `coordinate`. Like opts.routes, opts.crop is re-read every render — an embed swaps
    // regions by mutating opts.crop + render() (no state poking; _cropKey makes repeats free).
    var _cropKey = '';
    function cropCoordinate(cr) {
      // The horizontal framing whose seam meridian lies FARTHEST (in wrapped longitude) from the
      // crop centre, so the projection seam can never cut through the disc: a crop disc spans well
      // under 90° of longitude, and with the config's two complementary framings the winner's seam
      // is ≥ 90° away. Data-driven off cfg.coordinates — no framing ids hardcoded.
      var best = null, bestD = -1;
      (cfg.coordinates || []).forEach(function (c) {
        if (c.kind !== 'horizontal') return;
        var seam = c.seam != null ? c.seam : PROJ.wrap180(PROJ.centralOf(c) + 180);
        var d = Math.abs(PROJ.wrap180(cr.lon - seam));
        if (d > bestD) { bestD = d; best = c.id; }
      });
      return best || state.coordinate;                                 // no horizontal framing configured → leave the framing alone
    }
    function applyCrop(cr) {
      var rk = cr.radiusKm != null ? cr.radiusKm : cr.defaultRadiusKm;   // accept the region-list {defaultRadiusKm} shape directly
      if (!(isFinite(cr.lat) && isFinite(cr.lon) && rk > 0)) return;
      // Per-crop fill override: hosts that clip the square canvas to its inscribed CIRCLE
      // (the Region Explorer's vector basemap) pass fill:1 so the disc boundary lands exactly
      // on the clip circle — the same geometry as the Leaflet crop. Default keeps the square
      // embeds' breathing margin.
      var fill = (cr.fill > 0 && cr.fill <= 1) ? cr.fill : CROP_FILL;
      var key = cr.lat + '|' + cr.lon + '|' + rk + '|' + fill;
      if (key === _cropKey) return;                                    // same crop → keep the computed view (re-renders are free)
      _cropKey = key;
      state.coordinate = cropCoordinate(cr);
      // Pin the disc centre (projected through the chosen framing) to the canvas centre…
      var p = PROJ.project(activeCoord(), state.projection, cr.lat, cr.lon);
      state.cx = p.x; state.cy = p.y;
      // …and zoom so the disc DIAMETER spans CROP_FILL of the canvas edge. draw() maps projected
      // units → px at scale = (edge/maxSpan)·0.98·zoom (square embed canvas, θ=0), and the disc's
      // projected radius r comes from PROJ.mercatorDiscGeom — the exact mercatorDisc math, shared,
      // never re-derived here. Solving scale·2r = CROP_FILL·edge, the edge cancels:
      //   zoom = fill·maxSpan / (0.98·2r)  — canvas-size-independent.
      var g = geom(), r = PROJ.mercatorDiscGeom({ lat: cr.lat, lon: cr.lon }, rk).r;
      state.zoom = fill * Math.max(g.spanX, g.spanY) / (0.98 * 2 * r);
    }
    // The framing in effect: the projection's OWN framing if it carries one (Spilhaus — config
    // `aspect`), else a custom vertical centre (from "Centre on arc") if set, else the preset hemisphere.
    var _customCoord = null;
    function pinnedCoord() { return PROJ.aspectCoord(state.projection); }
    function activeCoord() {
      var pin = pinnedCoord();
      if (pin) return pin;
      if (state.centreOverride) {
        if (!_customCoord || _customCoord.centre !== state.centreOverride) _customCoord = { id: 'custom', kind: 'vertical', centre: state.centreOverride };
        return _customCoord;
      }
      return PROJ.coordById(state.coordinate);
    }
    // Everything a worker needs to rebuild the framing (it gets a copy, not this object).
    function coordWire(c) {
      return { kind: c.kind, centre: c.centre ? { lat: c.centre.lat, lon: c.centre.lon } : undefined, seam: c.seam, central: c.central,
               azimuth: c.azimuth, rot: c.rot };
    }
    // Framing controls that a projection with its own framing makes moot: grey them out, so the
    // toolbar says plainly that Spilhaus decides where it points.
    function syncFramingUI() {
      var pinned = !!pinnedCoord();
      framingInputs.forEach(function (inp) { inp.disabled = pinned; });
      var p = PROJ.projById(state.projection), square = pinned && p && p.kind === 'adams2';
      squareOnlyInputs.forEach(function (inp) { inp.disabled = !square; });
      syncOrientPresets();
    }
    function coordKey() { if (pinnedCoord()) return 'A:' + state.projection; return state.centreOverride ? ('C' + state.centreOverride.lat.toFixed(3) + ',' + state.centreOverride.lon.toFixed(3)) : state.coordinate; }
    function updateCentreBoxes() {                                        // mirror the active framing's centre into the editable lat/lon boxes (blank for seam-based horizontal framings)
      // Every centre change passes here, so the tick follows it.
      if (centreChk) centreChk.checked = !!state.centreArc;
      if (!latBox || !lonBox) return;
      var c = activeCoord();
      if (c.kind === 'vertical' && c.centre) { latBox.value = (+c.centre.lat).toFixed(1); lonBox.value = (+c.centre.lon).toFixed(1); }
      else { latBox.value = ''; lonBox.value = ''; }
    }
    function updateZoomReadout() { if (zoomReadout) zoomReadout.textContent = Math.round(state.zoom * 100) + '%'; }

    function parseRoutes(text) {
      var routes = [], points = [], errors = [];
      (text || '').split(',').forEach(function (seg) {
        var parts = seg.trim().split(/[\s>\-]+/).filter(Boolean).map(function (s) { return s.toUpperCase(); });
        parts.forEach(function (code) { if (!(code.length === 3 && root.WORLD_AIRPORTS[code]) && errors.indexOf(code) < 0) errors.push(code); });
        if (parts.length === 1) {                                        // a lone code (no dash) → just label that airport, no arc
          if (root.WORLD_AIRPORTS[parts[0]] && points.indexOf(parts[0]) < 0) points.push(parts[0]);
        } else {
          for (var i = 0; i + 1 < parts.length; i++) { if (root.WORLD_AIRPORTS[parts[i]] && root.WORLD_AIRPORTS[parts[i + 1]]) routes.push([parts[i], parts[i + 1]]); }
        }
      });
      return { routes: routes, points: points, errors: errors };
    }
    // The first A-B pair typed, as written (unknown codes included).
    function firstLeg(text) {
      var segs = (text || '').split(',');
      for (var i = 0; i < segs.length; i++) {
        var parts = segs[i].trim().split(/[\s>\-]+/).filter(Boolean)
          .map(function (s) { return s.toUpperCase(); });
        if (parts.length >= 2) return [parts[0], parts[1]];
      }
      return null;
    }
    function groupById(id) { return ((presets && presets.groups) || []).filter(function (x) { return x.id === id; })[0]; }
    function groupSpec(g) {                                              // a group's routes/points; `routes` may be a text-box-grammar STRING or a legacy [[a,b],…] array
      if (!g) return { routes: [], points: [] };
      if (typeof g.routes === 'string') { var p = parseRoutes(g.routes); return { routes: p.routes, points: p.points }; }
      return { routes: g.routes || [], points: g.points || [] };
    }
    function activeRoutes() {                                            // selected preset group AND custom routes together (custom is additive, not a replacement)
      if (!showControls) return opts.routes || [];
      return groupSpec(groupById(state.routeGroup)).routes.concat(state.freeRoutes || []);   // "(none)"/no match → []
    }
    function activePoints() {                                            // lone airports to mark (no arc) — preset group + custom, combined
      if (!showControls) return opts.points || [];
      return groupSpec(groupById(state.routeGroup)).points.concat(state.freePoints || []);
    }
    function endpoint(code) { if (Array.isArray(code)) return code; var a = root.WORLD_AIRPORTS[code]; return a ? [a[0], a[1]] : null; }

    // ---- fit + draw -------------------------------------------------------
    function orientationAngle() {                                         // map-space rotation (radians); a pure rotation, never a flip
      return state.orientMode === 'north' ? state._theta : -state.orientation * Math.PI / 180;   // negate so ↻ (readout counts up) turns the map clockwise on screen
    }
    // Dynamic "North up": rotate so the LOCAL north at the point under the canvas centre points up.
    // Local north varies across an oblique map, so this re-rotates as you pan. We precompute a
    // per-coordinate/projection field of (projected x, y, north-screen-angle) sampled on a grid,
    // then look up the nearest sample to the centre point each render.
    var northFields = {};
    function northField() {
      var key = coordKey() + '|' + state.projection;
      if (northFields[key]) return northFields[key];
      var coord = activeCoord(), proj = state.projection, pts = [], lat, lon, p0, p1, a, eps = 0.5;
      for (lat = -88; lat <= 88; lat += 3) {
        for (lon = -180; lon < 180; lon += 3) {
          p0 = PROJ.project(coord, proj, lat, lon); p1 = PROJ.project(coord, proj, lat + eps, lon);
          a = Math.atan2(p1.y - p0.y, p1.x - p0.x); pts.push([p0.x, p0.y, Math.cos(a), Math.sin(a)]);   // store the direction as a unit vector (so it averages without angle-wrap issues)
        }
      }
      northFields[key] = pts; return pts;
    }
    function northAngleAt(field, x, y) {                                  // inverse-distance-weighted mean of the local-north direction — smooth, and exactly 90° at the framing centre (no grid-snap rotation)
      var C = 0, S = 0, i, dx, dy, w;
      for (i = 0; i < field.length; i++) { dx = field[i][0] - x; dy = field[i][1] - y; w = 1 / (dx * dx + dy * dy + 1e-3); C += w * field[i][2]; S += w * field[i][3]; }
      return Math.atan2(S, C);
    }
    function northTargetTheta() { return Math.PI / 2 - northAngleAt(northField(), state.cx, state.cy); }  // θ that puts local north at the centre up
    function updateNorthTheta() {                                         // the centre point is tracked directly (state.cx/cy), so no inverse/iteration needed
      if (state.cx == null) return;
      state._theta = northTargetTheta();
    }
    function animateNorthTo() {                                           // ease _theta to north-up over ~300 ms (used on drag release in locked mode)
      if (state.cx == null) return;
      var start = state._theta, target = northTargetTheta(), d = target - start;
      while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI;   // shortest way round
      cancelAnimationFrame(animRaf);
      if (Math.abs(d) < 0.002 || typeof requestAnimationFrame !== 'function') { state._theta = target; animating = false; render(); return; }
      var now = function () { return (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now(); };
      var t0 = now(), dur = 300; animating = true;
      (function frame() {
        var k = Math.min(1, (now() - t0) / dur);
        state._theta = start + d * (1 - Math.pow(1 - k, 3));              // ease-out cubic
        render();
        if (k < 1) animRaf = requestAnimationFrame(frame);
        else { state._theta = target; animating = false; render(); }
      })();
    }
    function updateCompass() {                                            // needle points to geographic north at the view centre; click toggles north-up lock
      if (!compassEl || state.cx == null) return;
      var north = state.orientMode === 'north';
      var aDeg = north ? 0                                                // locked: needle pinned up, even while north is momentarily off during a drag
        : 90 - (northAngleAt(northField(), state.cx, state.cy) + orientationAngle()) * 180 / Math.PI;  // fixed: CSS clockwise rotation toward north
      if (compassNeedle) compassNeedle.setAttribute('transform', 'rotate(' + aDeg.toFixed(1) + ')');
      if (compassCircle) { compassCircle.setAttribute('stroke', north ? '#c0392b' : '#bbb'); compassCircle.setAttribute('stroke-width', north ? '2.5' : '1'); }
      compassEl.title = north ? 'North up locked — click to unlock' : 'Click to lock north up';
    }
    // Geographic curves for the Hǎo Northern & Southern map EDGES (the seam = generalized λ=±180,
    // an open great-circle arc from one pole-point through the apex to the other). Fixed per framing.
    var _seams = null;
    function seams() {
      if (_seams) return _seams;
      function seamGeo(centre) {
        var M = PROJ.rotFromCentre(centre), vc = M[0], vp = M[2], D = Math.PI / 180, lat = [], lon = [], phi, c, s, x, y, z;
        for (phi = -90; phi <= 90; phi += 1) {                           // pole→pole (incl. ±90) so the line meets the generalized-pole dots; geo = −cosφ·vc + sinφ·vp
          c = Math.cos(phi * D); s = Math.sin(phi * D);
          x = -c * vc[0] + s * vp[0]; y = -c * vc[1] + s * vp[1]; z = -c * vc[2] + s * vp[2];
          z = z < -1 ? -1 : (z > 1 ? 1 : z);
          lat.push(Math.asin(z) / D); lon.push(Math.atan2(y, x) / D);
        }
        return { lat: lat, lon: lon };
      }
      var by = {}; ((cfg.coordinates) || []).forEach(function (c) { if (c.kind === 'vertical') by[c.id] = c; });
      _seams = { north: by.north && seamGeo(by.north.centre), south: by.south && seamGeo(by.south.centre) };
      return _seams;
    }
    // A constant-width BELT around each seam centre line (a "conveyor belt"): every point within
    // BELT_HALF degrees of GREAT-CIRCLE distance from the seam, on EACH side (total width 2·BELT_HALF).
    // Because the offset is a true arc distance (measured perpendicular to the seam, along the gen-y
    // axis), the belt never tapers — unlike a fixed gen-longitude band, which narrows toward the poles
    // where meridians converge. Built from two long sides + two rounded pole-end caps (radius BELT_HALF,
    // so the cap reaches gen φ = 90−BELT_HALF); MAPGEO.bandFillPolys ladders each into quads (no boundary
    // closure, so it can never fill the map; the draw step also clips it to the lens).
    var BELT_HALF = 3, _bands = null;                                    // half-width: degrees of ARC on EACH side of the seam — the single tunable knob
    function bands() {
      if (_bands) return _bands;
      var D = Math.PI / 180, half = BELT_HALF, EPS = 0.001;             // sub-pixel inset off the exact seam: avoids the atan2 flip there without a visible centre gap
      function geoOf(M, gx, gy, gz) {                                    // generalized unit vector -> geographic [lat,lon] (geo = M^T · gen)
        var vc = M[0], vy = M[1], vp = M[2];
        var x = gx * vc[0] + gy * vy[0] + gz * vp[0], y = gx * vc[1] + gy * vy[1] + gz * vp[1], z = gx * vc[2] + gy * vy[2] + gz * vp[2];
        z = z < -1 ? -1 : (z > 1 ? 1 : z); return [Math.asin(z) / D, Math.atan2(y, x) / D];
      }
      // Belt point at along-seam position θ∈[−90,90]° and perpendicular arc offset ψ°. The seam
      // meridian (gen λ=180) is ψ=0; the perpendicular runs along the gen-y axis, so ψ is a genuine
      // arc distance for every θ → the width stays constant from pole to pole.
      function beltPt(M, th, psi) {
        var t = th * D, p = psi * D, cp = Math.cos(p), sp = Math.sin(p), ct = Math.cos(t), st = Math.sin(t);
        return geoOf(M, -cp * ct, sp, cp * st);
      }
      function side(M, psiA, psiB) {                                     // one long side of the belt, swept pole→pole at constant offset
        var lonA = [], latA = [], lonB = [], latB = [], th, p;
        for (th = -90; th <= 90; th++) { p = beltPt(M, th, psiA); latA.push(p[0]); lonA.push(p[1]); p = beltPt(M, th, psiB); latB.push(p[0]); lonB.push(p[1]); }
        return { lonA: lonA, latA: latA, lonB: lonB, latB: latB };
      }
      function cap(M, phiA, phiB, lamA, lamB) {                          // rounded pole-end ring (gen parallels phiA→phiB) over the gen-longitude range [lamA,lamB]
        var lonA = [], latA = [], lonB = [], latB = [], lam, lc, p;
        for (lam = lamA; lam <= lamB; lam += 2) {
          lc = lam < -180 + EPS ? -180 + EPS : (lam > 180 - EPS ? 180 - EPS : lam);
          p = geoOf(M, Math.cos(phiA * D) * Math.cos(lc * D), Math.cos(phiA * D) * Math.sin(lc * D), Math.sin(phiA * D)); latA.push(p[0]); lonA.push(p[1]);
          p = geoOf(M, Math.cos(phiB * D) * Math.cos(lc * D), Math.cos(phiB * D) * Math.sin(lc * D), Math.sin(phiB * D)); latB.push(p[0]); lonB.push(p[1]);
        }
        return { lonA: lonA, latA: latA, lonB: lonB, latB: latB };
      }
      // The belt = two long sides + two rounded caps. caps = whole disc (gen λ all); capsOuter = the
      // TIP half only (gen λ∈[−90,90], the side away from the seam). Kept separate so the draw step
      // can layer opacity: strip → +caps (inner half) → +capsOuter (outer half), stepping darker to the tips.
      function frame(centre) {
        var M = PROJ.rotFromCentre(centre), step = Math.max(0.5, half / 4), sides = [side(M, EPS, half), side(M, -half, -EPS)], caps = [], capsOuter = [], t, hi;
        for (t = 90 - half; t < 90 - 1e-9; t += step) { hi = Math.min(t + step, 90); caps.push(cap(M, t, hi, -180, 180)); capsOuter.push(cap(M, t, hi, -90, 90)); }
        for (t = -90; t < -90 + half - 1e-9; t += step) { hi = Math.min(t + step, -90 + half); caps.push(cap(M, t, hi, -180, 180)); capsOuter.push(cap(M, t, hi, -90, 90)); }
        return { sides: sides, caps: caps, capsOuter: capsOuter };
      }
      var by = {}; ((cfg.coordinates) || []).forEach(function (c) { if (c.kind === 'vertical') by[c.id] = c; });
      _bands = { north: by.north && frame(by.north.centre), south: by.south && frame(by.south.centre) };
      return _bands;
    }
    // The framing's central meridian as a geographic curve — the straight MIDDLE axis of the lens
    // (where a centred route lies). Vertical framing: gen-λ=0, the great circle through centre & poles
    // (geo = cosφ·vc + sinφ·vp). Horizontal framing: the meridian at the central longitude.
    function midMeridian(coord) {
      var lat = [], lon = [], a, D = Math.PI / 180, g;
      if (coord.kind === 'oblique') {                                     // the domain's λ=0 meridian, mapped back to the globe
        for (a = -90; a <= 90; a += 1) { g = PROJ.fromDomain(coord, a, 0); lat.push(g[0]); lon.push(g[1]); }
      } else if (coord.kind === 'vertical') {
        var M = PROJ.rotFromCentre(coord.centre), vc = M[0], vp = M[2], c, s, x, y, z;
        for (a = -90; a <= 90; a += 1) { c = Math.cos(a * D); s = Math.sin(a * D);
          x = c * vc[0] + s * vp[0]; y = c * vc[1] + s * vp[1]; z = c * vc[2] + s * vp[2];
          z = z < -1 ? -1 : (z > 1 ? 1 : z); lat.push(Math.asin(z) / D); lon.push(Math.atan2(y, x) / D); }
      } else {
        var cm = PROJ.centralOf(coord);
        for (a = -90; a <= 90; a += 1) { lat.push(a); lon.push(cm); }
      }
      return { lat: lat, lon: lon };
    }
    // Web-Mercator coverage cutoff as geographic polylines — framing-independent in geo space (fixed
    // parallels), projected per framing inside geom(). Per hemisphere: the cutoff parallel at
    // ±MERCATOR_MAXLAT (outer, where the line is drawn) and a parallel MERC_BAND° toward the equator
    // (inner) — so the band sits on the COVERED side and its outer edge IS the coverage limit.
    var _mercGeo = null;
    function mercatorGeo() {
      if (_mercGeo) return _mercGeo;
      var maxlat = PROJ.MERCATOR_MAXLAT, lon = lin(-180, 180, 361), n = lon.length, i;
      function hemi(sign) {
        var oLat = [], iLat = [];
        for (i = 0; i < n; i++) { oLat.push(sign * maxlat); iLat.push(sign * (maxlat - MERC_BAND)); }
        return { outerLon: lon, outerLat: oLat, innerLon: lon, innerLat: iLat };
      }
      _mercGeo = { north: hemi(1), south: hemi(-1) };
      return _mercGeo;
    }
    // The clamp band for the MERCATOR projection ITSELF: what THAT Mercator can't show, i.e. the caps
    // around its GENERALIZED poles (the map's own ±MERCATOR_MAXLAT top/bottom edge). For horizontal
    // framings the generalized latitude == geographic latitude, so it's just mercatorGeo(); for the
    // vertical (oblique) framings the cutoff parallels are generalized small-circles, generated here in
    // generalized space and rotated back to geographic coords (geo = Mᵀ·gen) so the shared band
    // machinery can seam-cut + project them like any other ring.
    function mercatorClampGeo(coord) {
      var maxlat = PROJ.MERCATOR_MAXLAT, D = Math.PI / 180, n = 361;
      if (coord.kind === 'oblique') {                                     // domain parallels, mapped back to the globe
        var ob = function (C) { var lon = [], lat = [], i, g; for (i = 0; i < n; i++) { g = PROJ.fromDomain(coord, C, -180 + 360 * i / (n - 1)); lat.push(g[0]); lon.push(g[1]); } return { lon: lon, lat: lat }; };
        var obHemi = function (sign) { var o = ob(sign * maxlat), inr = ob(sign * (maxlat - MERC_BAND)); return { outerLon: o.lon, outerLat: o.lat, innerLon: inr.lon, innerLat: inr.lat }; };
        return { north: obHemi(1), south: obHemi(-1) };
      }
      if (coord.kind !== 'vertical') {
        // Horizontal framings: the perpendicular ("vertical") Mercator's generalized poles are two
        // EQUATORIAL points at (0, central±90); its caps are geodesic small circles around them
        // (radius = 90 − cutoff). On an equatorial E/W map these render as two circles ON THE EQUATOR.
        var central = PROJ.centralOf(coord);
        function smallCircle(lon0, rho) {                              // geodesic circle of angular radius rho° around the equatorial point (0, lon0)
          var lon = [], lat = [], i, az, sR = Math.sin(rho * D), cR = Math.cos(rho * D);
          for (i = 0; i < n; i++) { az = (-180 + 360 * i / (n - 1)) * D; lat.push(Math.asin(sR * Math.cos(az)) / D); lon.push(((lon0 + Math.atan2(Math.sin(az) * sR, cR) / D + 540) % 360) - 180); }
          return { lon: lon, lat: lat };
        }
        function hemiH(lon0) {
          var o = smallCircle(lon0, 90 - maxlat), inr = smallCircle(lon0, 90 - (maxlat - MERC_BAND));
          return { outerLon: o.lon, outerLat: o.lat, innerLon: inr.lon, innerLat: inr.lat };
        }
        return { north: hemiH(central - 90), south: hemiH(central + 90) };
      }
      var M = PROJ.rotFromCentre(coord.centre), vc = M[0], vy = M[1], vp = M[2];
      function geoOf(gx, gy, gz) {                                       // generalized unit vector -> geographic [lat,lon]
        var x = gx * vc[0] + gy * vy[0] + gz * vp[0], y = gx * vc[1] + gy * vy[1] + gz * vp[1], z = gx * vc[2] + gy * vy[2] + gz * vp[2];
        z = z < -1 ? -1 : (z > 1 ? 1 : z); return [Math.asin(z) / D, Math.atan2(y, x) / D];
      }
      function parallel(C) {                                            // a generalized parallel (gen-lat C, swept over gen-lon) as geographic lon[]/lat[]
        var lon = [], lat = [], c = Math.cos(C * D), s = Math.sin(C * D), i, lam, p;
        for (i = 0; i < n; i++) { lam = (-180 + 360 * i / (n - 1)) * D; p = geoOf(c * Math.cos(lam), c * Math.sin(lam), s); lat.push(p[0]); lon.push(p[1]); }
        return { lon: lon, lat: lat };
      }
      function hemi(sign) {
        var o = parallel(sign * maxlat), inr = parallel(sign * (maxlat - MERC_BAND));
        return { outerLon: o.lon, outerLat: o.lat, innerLon: inr.lon, innerLat: inr.lat };
      }
      return { north: hemi(1), south: hemi(-1) };
    }
    // Project + seam-cut the whole basemap ONCE per coordinate/projection/detail and cache the
    // resulting projected segments. Pan, zoom and rotation are applied later in px() (a cheap
    // affine), so a drag re-uses this cache and only re-runs px() — no per-frame re-projection of
    // the 50m geometry. Rebuilds only when coordinate/projection/detail changes.
    var geomCache = null, geomKey = '';
    function geom() {
      var key = coordKey() + '|' + state.projection + '|' + state.detail;
      if (geomCache && geomKey === key) return geomCache;
      var coord = activeCoord(), proj = state.projection, b = MAPGEO.boundary(coord, proj), i, x, y, lon, lat;
      var uMinX = Infinity, uMaxX = -Infinity, uMinY = Infinity, uMaxY = -Infinity;
      for (i = 0; i < b.X.length; i++) { x = b.X[i]; y = b.Y[i]; if (x < uMinX) uMinX = x; if (x > uMaxX) uMaxX = x; if (y < uMinY) uMinY = y; if (y > uMaxY) uMaxY = y; }
      var grat = [];
      // Meridians run the FULL ±90: with the domain-space pole cut they terminate
      // exactly on the pole arcs (the old ±89.5 clamp only existed to keep lines
      // out of spikeBreak's blast radius). Parallels: ±90 are degenerate points,
      // so −75…75 at 15° spacing is simply every interior parallel.
      for (lon = -180; lon <= 180; lon += GRAT) push(grat, MAPGEO.lineSegs(coord, proj, lin(-90, 90, NSAMP), fillArr(lon, NSAMP)));
      for (lat = -75; lat <= 75; lat += GRAT) push(grat, MAPGEO.lineSegs(coord, proj, fillArr(lat, NSAMP), lin(-180, 180, NSAMP)));
      // Keep each ring's seam-cut fill pieces GROUPED so they can be filled as one even-odd path:
      // a ring that encircles a pole (Antarctica) cuts into nested pieces whose crude seam-edge
      // closures overlap, and even-odd makes the overlap cancel — re-opening bays at the seam that
      // a per-piece nonzero fill would bury (the Ross Sea drawn green). A normal ring is one piece,
      // where even-odd == nonzero, so nothing else changes.
      var coastFill = [], coastLine = [];
      layer(root.WORLD_COASTLINE).forEach(function (rg) {
        var ln = [], lt = [], r = rg.ring, k; for (k = 0; k < r.length; k++) { ln.push(r[k][0]); lt.push(r[k][1]); }
        coastFill.push({ polys: MAPGEO.ringFillPolys(coord, proj, ln, lt), hole: rg.hole });
        push(coastLine, MAPGEO.ringOutlineArcs(coord, proj, ln, lt));
      });
      var lakesFill = [], lakesLine = [], LK = layer(root.WORLD_LAKES);
      if (LK) LK.forEach(function (ring) {
        var ln = [], lt = [], k; for (k = 0; k < ring.length; k++) { ln.push(ring[k][0]); lt.push(ring[k][1]); }
        lakesFill.push(MAPGEO.ringFillPolys(coord, proj, ln, lt));
        push(lakesLine, MAPGEO.ringOutlineArcs(coord, proj, ln, lt));
      });
      var bndLine = [], BN = layer(root.WORLD_BOUNDARIES);
      if (BN) BN.forEach(function (ring) {
        var ln = [], lt = [], k; for (k = 0; k < ring.length; k++) { ln.push(ring[k][0]); lt.push(ring[k][1]); }
        push(bndLine, MAPGEO.ringOutlineArcs(coord, proj, ln, lt));
      });
      // Admin-1 (province) borders — OPEN polylines (NE's lines file ships internal borders only,
      // coastal edges pre-excluded), so lineSegs, not the ring machinery. Empty until the lazy
      // WORLD_ADMIN1 arrives (its load blanks geomKey, so this rebuilds with the data in place).
      var adm1Line = [], A1 = layer(root.WORLD_ADMIN1);
      if (A1) A1.forEach(function (line) {
        var ln = [], lt = [], k; for (k = 0; k < line.length; k++) { ln.push(line[k][0]); lt.push(line[k][1]); }
        push(adm1Line, MAPGEO.lineSegs(coord, proj, lt, ln));
      });
      // Terrain (ocean depth + land elevation) is NOT built here: it lives in
      // the async texture bake (bakeTerrainPair below), so framing switches and
      // the initial basemap render never pay the grid-warp cost.
      // UN-subregion shading — each subregion = many country rings (outer + holes); collect all their
      // seam-cut pieces for one even-odd fill (enclaves punch out, then re-fill if same subregion).
      // `color` is the baked 4-colour index → PAL.regionColors[color] at draw time.
      var regionFill = [], UR = layer(root.WORLD_UN_REGIONS);
      if (UR) UR.forEach(function (grp) {
        var pieces = [], r, k, ln, lt, ri;
        for (ri = 0; ri < grp.rings.length; ri++) {
          r = grp.rings[ri]; ln = []; lt = []; for (k = 0; k < r.length; k++) { ln.push(r[k][0]); lt.push(r[k][1]); }
          push(pieces, MAPGEO.ringFillPolys(coord, proj, ln, lt));
        }
        regionFill.push({ color: grp.color, polys: pieces });
      });
      var sm = seams(), bd = bands();                                      // Hǎo N/S seam belts, projected through the current framing
      // The belt is always drawn; the centre LINE is skipped on its own framing (it would just retrace
      // the lens boundary). Sides and caps fill separately so the pole-end caps can render darker.
      var maxJump = 0.7 * Math.max(uMaxX - uMinX, uMaxY - uMinY);          // a cell larger than this has wrapped the seam (corners land on opposite map edges ≈ full span); smaller cells near projection-stretched poles are kept
      function fillStrips(strips) {
        var out = []; (strips || []).forEach(function (s) { MAPGEO.bandFillPolys(coord, proj, s.lonA, s.latA, s.lonB, s.latB, maxJump).forEach(function (p) { out.push(p); }); });
        return out;
      }
      function fillBelt(b) {                                                // all = sides+caps (one uniform base layer); caps and capsOuter are extra layers stacked on top
        if (!b) return { all: [], caps: [], capsOuter: [] };
        var s = fillStrips(b.sides), c = fillStrips(b.caps);
        return { all: s.concat(c), caps: c, capsOuter: fillStrips(b.capsOuter) };
      }
      var bandN = fillBelt(bd.north), bandS = fillBelt(bd.south);
      var own = state.centreOverride ? '' : state.coordinate;             // on a custom centre, neither N nor S is the "own" framing → draw both seam lines
      var edgeN = (own !== 'north' && sm.north) ? MAPGEO.lineSegs(coord, proj, sm.north.lat, sm.north.lon) : [];
      var edgeS = (own !== 'south' && sm.south) ? MAPGEO.lineSegs(coord, proj, sm.south.lat, sm.south.lon) : [];
      var mm = midMeridian(coord), midLine = MAPGEO.lineSegs(coord, proj, mm.lat, mm.lon);   // central axis (always built; drawn only when toggled)
      // Two Mercator coverage limits, each its own toggle. Each is built as {band, line, cap} from a pair
      // of ±MERCATOR_MAXLAT cutoff parallels (outer = cutoff, inner = MERC_BAND° toward the equator):
      //  · GEOGRAPHIC caps  = what STANDARD (equatorial) Web Mercator omits — the real ±85.05° poles.
      //  · GENERALIZED caps = what the OBLIQUE Mercator of THIS framing omits — its own ±85.05° clamp
      //    (for horizontal framings the two coincide). draw() cuts each cap OUT where it falls in the map
      //    interior (+ a crimson ring), and shades the band as an edge belt where the cap IS the map's clamp.
      function mercBand(h) { return MAPGEO.bandFillPolys(coord, proj, h.outerLon, h.outerLat, h.innerLon, h.innerLat, maxJump); }
      function mercSet(g, domainCaps) {
        // Caps that encircle a DOMAIN pole (generalized clamp always; geographic
        // caps too on horizontal framings, where geo pole = domain pole) are
        // built exactly in domain space — ringFillPolys' seam closure mis-fills
        // pole-encircling rings. Other caps are ordinary rings and stay on
        // ringFillPolys.
        var cap = domainCaps
          ? { north: MAPGEO.domainCapPolys(coord, proj, PROJ.MERCATOR_MAXLAT, 1),
              south: MAPGEO.domainCapPolys(coord, proj, PROJ.MERCATOR_MAXLAT, -1) }
          : { north: MAPGEO.ringFillPolys(coord, proj, g.north.outerLon, g.north.outerLat),
              south: MAPGEO.ringFillPolys(coord, proj, g.south.outerLon, g.south.outerLat) };
        return { band: { north: mercBand(g.north), south: mercBand(g.south) },
                 line: { north: MAPGEO.lineSegs(coord, proj, g.north.outerLat, g.north.outerLon), south: MAPGEO.lineSegs(coord, proj, g.south.outerLat, g.south.outerLon) },
                 cap: cap };
      }
      var mercGeoSet = mercSet(mercatorGeo(), coord.kind === 'horizontal'), mercGenSet = mercSet(mercatorClampGeo(coord), true);
      geomCache = { b: b, px0: (uMinX + uMaxX) / 2, py0: (uMinY + uMaxY) / 2, spanX: uMaxX - uMinX, spanY: uMaxY - uMinY,
                    grat: grat, coastFill: coastFill, coastLine: coastLine, lakesFill: lakesFill, lakesLine: lakesLine, bndLine: bndLine, adm1Line: adm1Line,
                    regionFill: regionFill,
                    bandN: bandN, bandS: bandS, edgeN: edgeN, edgeS: edgeS, midLine: midLine,
                    mercGeoSet: mercGeoSet, mercGenSet: mercGenSet };
      geomKey = key; return geomCache;
    }
    function computeFit() {                                               // cheap: cached geometry metrics + the current rotation
      var g = geom(), theta = orientationAngle();
      return { b: g.b, px0: g.px0, py0: g.py0, c: Math.cos(theta), s: Math.sin(theta), spanX: g.spanX, spanY: g.spanY };
    }

    // ---- terrain texture (async bake, per-frame blit) ------------------------
    // The terrain bands are rasterized ONCE into offscreen bitmaps in PROJECTED
    // space — bathy (lens clip baked in) and topo (land-mask clip baked in) —
    // and every frame draws each enabled layer with a single GPU drawImage
    // under the pan/zoom affine. Rasterizing the ~125k warped cells per frame
    // cost ~1s per drag frame; a blit is instant.
    // The bake itself is kept OFF the interaction path: scheduled as a
    // macrotask, COARSE grid first (fast preview, ~quarter the work), then
    // upgraded to FINE during browser idle time. Keyed by framing+projection+
    // theme; quality tracked separately so the upgrade can be detected.
    // Texture resolution: 2048px across the lens ≈ 2× supersampled at the
    // default view — terrain softens slightly under deep zoom-in, while the
    // vector coastline/graticule/routes on top stay crisp at every zoom.
    var terrainTex = null;        // { key, quality, bathy: {canvas,bx0,by1,ts}, topo: {...} }
    var terrainBakePending = '';  // "<key>|<quality>" scheduled or running
    function texKey() { return coordKey() + '|' + state.projection + '|' + (darkMode() ? 'dark' : 'light'); }
    function bakeTerrainPair(key, quality) {
      var TGall = root.WORLD_TERRAIN_GRID;
      if (!TGall || !TGall[quality]) return;
      var G = geom(), PAL = palette();
      var byCode = MAPGEO.gridFillPolys(activeCoord(), state.projection, TGall[quality]);
      var codes = [], gc;
      for (gc in byCode) codes.push(+gc);
      codes.sort(function (x, y) { return x - y; });                        // ascending = shallow→deep, then low→high land
      var K = 2048;
      var m = 0.01 * Math.max(G.spanX, G.spanY);                            // margin so edge strokes aren't clipped
      var bx0 = G.px0 - G.spanX / 2 - m, by1 = G.py0 + G.spanY / 2 + m;
      var sx = G.spanX + 2 * m, sy = G.spanY + 2 * m;
      var ts = K / Math.max(sx, sy);
      function makeLayer(kind) {
        var cnv = document.createElement('canvas');
        cnv.width = Math.ceil(sx * ts); cnv.height = Math.ceil(sy * ts);
        var tc = cnv.getContext('2d');
        tc.setTransform(ts, 0, 0, -ts, -bx0 * ts, by1 * ts);                // projected coords → texture px (y up → v down)
        function tracePolys(polys) { for (var si = 0; si < polys.length; si++) { var sg = polys[si]; tc.moveTo(sg.X[0], sg.Y[0]); for (var k = 1; k < sg.X.length; k++) tc.lineTo(sg.X[k], sg.Y[k]); tc.closePath(); } }
        tc.save();
        if (kind === 'bathy') {                                             // lens clip baked in: no band (or its AA edge) escapes the map
          tc.beginPath();
          for (var bk = 0; bk < G.b.X.length; bk++) { if (bk === 0) tc.moveTo(G.b.X[bk], G.b.Y[bk]); else tc.lineTo(G.b.X[bk], G.b.Y[bk]); }
          tc.closePath(); tc.clip();
        } else {                                                            // land-mask clip baked in: bands never spill past the NE coastline
          tc.beginPath();
          for (var ci = 0; ci < G.coastFill.length; ci++) tracePolys(G.coastFill[ci].polys);
          tc.clip('evenodd');
        }
        tc.lineJoin = 'miter'; tc.miterLimit = 2; tc.lineWidth = 1 / ts;    // 1 texture px, same-color crack cover between adjacent cells
        for (var i = 0; i < codes.length; i++) {
          var code = codes[i], isLand = code >= TERRAIN_LAND_BASE;
          if ((kind === 'bathy') === isLand) continue;
          var col = isLand ? (PAL.landColors[LAND_BOUNDS[code - TERRAIN_LAND_BASE]] || PAL.land)
                           : (PAL.bathyColors[DEPTH_BOUNDS[code]] || PAL.ocean);
          tc.fillStyle = col; tc.strokeStyle = col;
          tc.beginPath(); tracePolys(byCode[code]);
          tc.fill(); tc.stroke();
        }
        tc.restore();
        return { canvas: cnv, bx0: bx0, by1: by1, ts: ts };
      }
      terrainTex = { key: key, quality: quality, bathy: makeLayer('bathy'), topo: makeLayer('topo') };
    }
    // Worker-first: terrain-worker.js (sibling of the lazy terrain data file)
    // does the warp + rasterization off the main thread and transfers back
    // ImageBitmaps. The synchronous bakeTerrainPair above remains as the
    // fallback when Workers are unavailable or the worker errors out.
    var terrainWorker = null, terrainWorkerBroken = false;
    function ensureTerrainWorker() {
      if (terrainWorker || terrainWorkerBroken) return terrainWorker;
      if (typeof Worker === 'undefined' || !lazyLayers.terrain) { terrainWorkerBroken = true; return null; }
      try {
        terrainWorker = new Worker(lazyLayers.terrain.replace(/terrain-grid\.js.*$/, 'terrain-worker.js'));
      } catch (e) { terrainWorkerBroken = true; return null; }
      terrainWorker.onerror = function () {                                 // e.g. file:// (workers blocked) or a missing sibling file
        terrainWorkerBroken = true;
        try { terrainWorker.terminate(); } catch (e) {}
        terrainWorker = null; terrainBakePending = '';
        if (state.bathymetry || state.topography) scheduleTerrainBake();    // retry on the sync path
      };
      terrainWorker.onmessage = function (ev) {
        var d = ev.data;
        if (d.slot === 'zoom') {                                            // crisp zoom-window overlay
          terrainZoomPending = '';
          if (d.key !== texKey()) return;                                   // framing/theme moved on — the next draw re-requests
          terrainZoom = { key: d.key, bx0: d.bx0, by1: d.by1, sx: d.sx, sy: d.sy, ts: d.ts,
                          bathy: { canvas: d.bathy, bx0: d.bx0, by1: d.by1, ts: d.ts },
                          topo: { canvas: d.topo, bx0: d.bx0, by1: d.by1, ts: d.ts } };
          if (state.bathymetry || state.topography) render();
          return;
        }
        terrainBakePending = '';
        if (d.key !== texKey()) { if (state.bathymetry || state.topography) scheduleTerrainBake(); return; }   // framing/theme moved on — bake again
        terrainTex = { key: d.key, quality: d.quality,
                       bathy: { canvas: d.bathy, bx0: d.bx0, by1: d.by1, ts: d.ts },
                       topo: { canvas: d.topo, bx0: d.bx0, by1: d.by1, ts: d.ts } };
        if (state.bathymetry || state.topography) render();
        scheduleTerrainBake(true);                                          // no-op unless a fine upgrade is still due
      };
      return terrainWorker;
    }
    function scheduleTerrainBake(prewarm) {
      var key = texKey();
      var target = state.detail === 'coarse' ? 'coarse' : 'fine';
      if (terrainTex && terrainTex.key === key && terrainTex.quality === target) return;
      var quality = (terrainTex && terrainTex.key === key) ? target : 'coarse';   // fresh framing → coarse preview first
      var tag = key + '|' + quality;
      if (terrainBakePending === tag) return;
      var w = ensureTerrainWorker();
      if (w) {
        terrainBakePending = tag;
        var c = activeCoord();
        w.postMessage({ key: key, quality: quality, projId: state.projection, detail: state.detail,
                        coord: coordWire(c),
                        pal: { bathyColors: palette().bathyColors, landColors: palette().landColors, ocean: palette().ocean, land: palette().land } });
        return;
      }
      if (prewarm) return;                                                  // sync fallback only bakes on real demand
      if (!root.WORLD_TERRAIN_GRID) { ensureLayer('WORLD_TERRAIN_GRID', lazyLayers.terrain, function () { render(); }); return; }
      terrainBakePending = tag;
      var run = function () {
        if (terrainBakePending !== tag) return;
        terrainBakePending = '';
        if (texKey() !== key || !(state.bathymetry || state.topography)) return;   // stale by the time we ran
        bakeTerrainPair(key, quality);
        render();
        if (quality !== target) scheduleTerrainBake();                      // coarse preview shown — queue the fine upgrade
      };
      if (quality === 'coarse') setTimeout(run, 0);                         // preview ASAP (still off the click's own frame)
      else if (typeof requestIdleCallback === 'function') requestIdleCallback(run, { timeout: 1500 });
      else setTimeout(run, 150);
    }
    // Zoom-window overlay: when the view outresolves the 2048px base texture,
    // the worker re-bakes JUST the visible projected window at screen
    // resolution (fine grid, debounced so wheel-zoom doesn't spam). The base
    // texture keeps covering the whole lens underneath, so panning past the
    // window edge degrades to base resolution instead of blank.
    var terrainZoom = null, terrainZoomPending = '', terrainZoomTimer = 0;
    function scheduleZoomBake(win, key) {
      var tag = key + '|' + Math.round(win.bx0 * 32) + ',' + Math.round(win.by1 * 32) + ',' + Math.round(win.ts);
      if (terrainZoomPending === tag) return;
      clearTimeout(terrainZoomTimer);
      terrainZoomTimer = setTimeout(function () {
        var w = ensureTerrainWorker();
        if (!w || texKey() !== key) return;                                 // no worker → live with base resolution (sync zoom bakes would jank)
        terrainZoomPending = tag;
        var c = activeCoord();
        w.postMessage({ key: key, quality: 'fine', slot: 'zoom', window: win, projId: state.projection, detail: state.detail,
                        coord: coordWire(c),
                        pal: { bathyColors: palette().bathyColors, landColors: palette().landColors, ocean: palette().ocean, land: palette().land } });
      }, 150);
    }

    // Pre-warm IMMEDIATELY at widget init (not on idle): the worker fetches and
    // parses its ~2 MB of data and bakes the current framing's textures on its
    // OWN thread, in parallel with the main thread's basemap render — so the
    // page text/UI cost nothing, and by the time the user reaches the
    // Ocean-depth / Land-elevation toggles the blit is usually already ready.
    // (Instances without lazyLayers.terrain — e.g. the region-overview embed —
    // never boot a worker: ensureTerrainWorker no-ops.)
    var terrainPrewarmed = false;
    function prewarmTerrain() {
      if (terrainPrewarmed) return;
      terrainPrewarmed = true;
      setTimeout(function () { scheduleTerrainBake(true); }, 0);
    }

    function draw(ctx2, W, H, f) {
      var PAL = palette();                                                  // light or dark cartographic palette, per the OS theme
      var G = geom();                                                       // cached projected + seam-cut geometry
      if (state.bathymetry || state.topography) scheduleTerrainBake();      // async: no-op once the texture for this framing+theme is ready
      prewarmTerrain();                                                     // safety net — normally already kicked at init
      var stitching = stitchOn();
      var scale = Math.min(W / f.spanX, H / f.spanY) * 0.98 * state.zoom * (stitching ? STITCH_FIT : 1);   // stitched: shrink the square so a band of its continuation shows round it
      lastScale = scale;
      var cx = state.cx == null ? f.px0 : state.cx, cy = state.cy == null ? f.py0 : state.cy;   // projected point pinned to the canvas centre
      function px(x, y) { var dx = x - cx, dy = y - cy, rx = dx * f.c - dy * f.s, ry = dx * f.s + dy * f.c; return [W / 2 + rx * scale, H / 2 - ry * scale]; }

      ctx2.clearRect(0, 0, W, H); ctx2.lineJoin = 'round'; ctx2.lineCap = 'round';
      function poly(seg) { ctx2.beginPath(); for (var k = 0; k < seg.X.length; k++) { var p = px(seg.X[k], seg.Y[k]); if (k === 0) ctx2.moveTo(p[0], p[1]); else ctx2.lineTo(p[0], p[1]); } }
      function fill(seg, color) { poly(seg); ctx2.fillStyle = color; ctx2.fill(); }
      function fillAll(segs, color) {                                       // many polys, ONE fill op → translucent overlaps don't compound
        ctx2.beginPath();
        for (var s = 0; s < segs.length; s++) { var sg = segs[s]; for (var k = 0; k < sg.X.length; k++) { var p = px(sg.X[k], sg.Y[k]); if (k === 0) ctx2.moveTo(p[0], p[1]); else ctx2.lineTo(p[0], p[1]); } ctx2.closePath(); }
        ctx2.fillStyle = color; ctx2.fill();
      }
      function fillRing(polys, color) {                                     // one ring's seam-pieces as a single even-odd path (overlapping seam closures cancel → bays stay open)
        ctx2.beginPath();
        for (var s = 0; s < polys.length; s++) { var sg = polys[s]; for (var k = 0; k < sg.X.length; k++) { var p = px(sg.X[k], sg.Y[k]); if (k === 0) ctx2.moveTo(p[0], p[1]); else ctx2.lineTo(p[0], p[1]); } ctx2.closePath(); }
        ctx2.fillStyle = color; ctx2.fill('evenodd');
      }
      function blitOne(t) {                                                 // one drawImage of a baked texture under the composed pan/zoom affine
        var A = f.c * scale, B = -f.s * scale, C = -f.s * scale, D = -f.c * scale;
        var E = W / 2 - scale * (f.c * cx - f.s * cy), F = H / 2 + scale * (f.s * cx + f.c * cy);
        ctx2.save();
        ctx2.transform(A / t.ts, B / t.ts, -C / t.ts, -D / t.ts,
                       A * t.bx0 + C * t.by1 + E, B * t.bx0 + D * t.by1 + F);
        ctx2.drawImage(t.canvas, 0, 0);
        ctx2.restore();
      }
      function viewWindow(margin) {                                         // visible projected rect (+margin fraction per side), from the inverse of px()
        var xs = [], ys = [], corners = [[0, 0], [W, 0], [0, H], [W, H]], i;
        for (i = 0; i < 4; i++) {
          var rx = (corners[i][0] - W / 2) / scale, ry = -(corners[i][1] - H / 2) / scale;
          xs.push(cx + rx * f.c + ry * f.s); ys.push(cy - rx * f.s + ry * f.c);
        }
        var x0 = Math.min.apply(null, xs), x1 = Math.max.apply(null, xs);
        var y0 = Math.min.apply(null, ys), y1 = Math.max.apply(null, ys);
        var mx = (x1 - x0) * margin, my = (y1 - y0) * margin;
        return { bx0: x0 - mx, by1: y1 + my, sx: (x1 - x0) + 2 * mx, sy: (y1 - y0) + 2 * my };
      }
      function zoomOverlayFresh(need) {                                     // overlay usable: right framing, resolution ≥ need, view inside its window
        if (!terrainZoom || terrainZoom.key !== texKey() || terrainZoom.ts < need * 0.8) return false;
        var v = viewWindow(0);
        return v.bx0 >= terrainZoom.bx0 && v.by1 <= terrainZoom.by1 &&
               v.bx0 + v.sx <= terrainZoom.bx0 + terrainZoom.sx && v.by1 - v.sy >= terrainZoom.by1 - terrainZoom.sy;
      }
      var terrainNeedTs = scale * (root.devicePixelRatio || 1);             // texture px per projected unit needed for 1:1 screen sampling
      function blitTerrain(kind) {
        if (!terrainTex || terrainTex.key !== texKey() || !terrainTex[kind]) return;   // not baked yet — appears on the render the bake triggers
        blitOne(terrainTex[kind]);
        if (terrainNeedTs > terrainTex[kind].ts * 1.3) {                    // view outresolves the base texture
          if (zoomOverlayFresh(terrainNeedTs)) blitOne(terrainZoom[kind]);  // crisp window on top
          else {                                                            // request one (debounced); base keeps showing meanwhile
            var win = viewWindow(0.3);
            win.ts = terrainNeedTs * 1.25;                                  // headroom so slight further zoom stays crisp
            scheduleZoomBake(win, texKey());
          }
        }
      }
      function stroke(segs, color, w) { ctx2.strokeStyle = color; ctx2.lineWidth = w; for (var s = 0; s < segs.length; s++) { if (segs[s].X.length < 2) continue; poly(segs[s]); ctx2.stroke(); } }
      function clipToLand() {                                               // clip subsequent fills to the LAND mask (all coast rings, even-odd → holes/ocean punched) so a land tint never spills past the NE coastline
        ctx2.beginPath();
        for (var tc = 0; tc < G.coastFill.length; tc++) { var cps = G.coastFill[tc].polys; for (var cp = 0; cp < cps.length; cp++) { var cs = cps[cp]; for (var ck = 0; ck < cs.X.length; ck++) { var cq = px(cs.X[ck], cs.Y[ck]); if (ck === 0) ctx2.moveTo(cq[0], cq[1]); else ctx2.lineTo(cq[0], cq[1]); } ctx2.closePath(); } }
        ctx2.clip('evenodd');
      }

      // Every layer, painted once for the map itself and once per stitched copy (copy = true). A copy
      // paints exactly the same geometry under a rotated canvas, so it draws no text (it would come
      // out sideways), no lens outline, and touches none of the hit-test caches.
      function paint(copy) {
      fill(G.b, PAL.ocean);                                                 // ocean lens base
      if (state.bathymetry) blitTerrain('bathy');                          // graded depth bands (lens clip baked into the texture)
      if (!copy) { poly(G.b); ctx2.strokeStyle = PAL.edge; ctx2.lineWidth = 1.1; ctx2.stroke(); }   // lens outline (drawn over the depth bands)
      stroke(G.grat, PAL.graticule, 0.6);                                   // graticule
      for (var ci = 0; ci < G.coastFill.length; ci++) fillRing(G.coastFill[ci].polys, G.coastFill[ci].hole ? PAL.ocean : PAL.land);  // land + holes
      if (state.topography) {                                              // land elevation shade bands (land-mask clip baked into the texture)
        blitTerrain('topo');
      } else if (state.regions && G.regionFill.length) {                   // UN-subregion 4-colour shading (mutually exclusive with topography above)
        ctx2.save(); clipToLand();                                          // clip to land so a subregion's admin-0 fill never spills past the coastline
        for (var rgi = 0; rgi < G.regionFill.length; rgi++) fillRing(G.regionFill[rgi].polys, PAL.regionColors[G.regionFill[rgi].color] || PAL.land);
        ctx2.restore();
      }
      for (var li = 0; li < G.lakesFill.length; li++) fillRing(G.lakesFill[li], PAL.ocean);   // inland water painted over land (and over the shade bands)
      stroke(G.coastLine, PAL.coast, 0.6);                                  // coastline outline
      stroke(G.lakesLine, PAL.coast, 0.4);                                  // lake shores
      if (state.boundaries && state.admin1) stroke(G.adm1Line, PAL.border1, 0.3);   // province borders (under the heavier country strokes; never without them)
      if (state.boundaries) stroke(G.bndLine, PAL.border, 0.45);            // country borders
      if (state.edges) {                                                    // Hǎo Northern (purple) & Southern (orange) edge bands + seam centre lines
        ctx2.save(); poly(G.b); ctx2.clip();                                // clip belt fills to the lens so no shading (or its anti-aliased edge) escapes the boundary
        // Three superposed layers at the same 0.22 → a staircase darkening toward the tips:
        // strip 0.22, cap inner half 0.39 (all+caps), cap outer half 0.52 (all+caps+capsOuter).
        fillAll(G.bandN.all, 'rgba(142,36,170,0.22)'); fillAll(G.bandN.caps, 'rgba(142,36,170,0.22)'); fillAll(G.bandN.capsOuter, 'rgba(142,36,170,0.22)');
        fillAll(G.bandS.all, 'rgba(239,108,0,0.22)'); fillAll(G.bandS.caps, 'rgba(239,108,0,0.22)'); fillAll(G.bandS.capsOuter, 'rgba(239,108,0,0.22)');
        ctx2.restore();
        stroke(G.edgeN, '#8e24aa', 0.6); stroke(G.edgeS, '#ef6c00', 0.6);   // solid seam centre line, as thin as a graticule line (empty on its own framing)
      }
      if (state.mercatorEdge || state.mercatorEdgeGen) {                   // the 3°-wide band on the COVERED side of each enabled cutoff: frames the cut-out cap (Hǎo/Equal Earth) or shades the clamp belt (Mercator)
        ctx2.save(); poly(G.b); ctx2.clip();                               // clip to the lens so no fill (or its anti-aliased edge) escapes the boundary
        if (state.mercatorEdge)    { fillAll(G.mercGeoSet.band.north, MERC_FILL); fillAll(G.mercGeoSet.band.south, MERC_FILL); }
        if (state.mercatorEdgeGen && !pinnedCoord()) { fillAll(G.mercGenSet.band.north, MERC_FILL); fillAll(G.mercGenSet.band.south, MERC_FILL); }
        ctx2.restore();
      }
      // The cap(s) are CUT OUT (punched transparent) at the very end of draw() — after every layer — wherever they fall in the map interior. See below.
      if (state.middleLine) stroke(G.midLine, PAL.edge, 0.6);              // the central axis (straight middle line a centred route lies on), graticule weight

      var coord = activeCoord(), proj = state.projection;  // flight arcs + markers (dynamic, few points → projected per frame)
      var routes = activeRoutes(), seen = {};
      routes.forEach(function (rt, ri) {
        var A = endpoint(rt[0]), B = endpoint(rt[1]); if (!A || !B) return;
        var gc = PROJ.greatCircle(A, B, NSAMP);
        stroke(MAPGEO.lineSegs(coord, proj, gc.lat, gc.lon), ROUTE_COLORS[ri % ROUTE_COLORS.length], 1.6);
        if (state.routeArrows) routeArrow(gc, ROUTE_COLORS[ri % ROUTE_COLORS.length]);
        mark(rt[0], A); mark(rt[1], B);
      });
      activePoints().forEach(function (code) { var A = endpoint(code); if (A) mark(code, A); });   // lone airports: label, no arc
      if (state.centreArc) {                                              // the arc we re-centred on — drawn bold; runs straight down the middle
        var ca = endpoint(state.centreArc[0]), cb = endpoint(state.centreArc[1]);
        if (ca && cb) {
          var cgc = PROJ.greatCircle(ca, cb, NSAMP);
          stroke(MAPGEO.lineSegs(coord, proj, cgc.lat, cgc.lon), PAL.marker, 2.2);   // theme-aware (dark on light, light on dark)
          mark(state.centreArc[0], ca); mark(state.centreArc[1], cb);
        }
      }
      // Region discs: the exact Web-Mercator crop circle, warped onto this framing. Drawn as a thin
      // ring (graticule weight) sitting ENTIRELY OUTSIDE the disc, so the enclosed area stays clear of
      // red: clip to the disc's EXTERIOR, then stroke at 2× so only the outer half survives — the ring's
      // inner edge lands exactly on the disc boundary. The px-space outline is cached for click hit-testing.
      if (!copy) lastRegionPolys = [];
      regions.forEach(function (rg) {
        var rk = rg && (rg.radiusKm != null ? rg.radiusKm : rg.defaultRadiusKm);   // accept the Region Explorer's {defaultRadiusKm} shape directly
        if (!(rg && isFinite(rg.lat) && isFinite(rg.lon) && rk > 0)) return;
        var loop = PROJ.mercatorDisc({ lat: rg.lat, lon: rg.lon }, rk, 256);
        var outline = MAPGEO.lineSegs(coord, proj, loop.lat, loop.lon);   // seam-safe outline arcs (no artificial seam closure)
        var fillPolys = MAPGEO.ringFillPolys(coord, proj, loop.lon, loop.lat);     // seam-safe interior, to clip the ring to the disc's exterior
        ctx2.save();
        ctx2.beginPath(); ctx2.rect(0, 0, W, H);                                   // whole canvas …
        for (var fp = 0; fp < fillPolys.length; fp++) { var sg = fillPolys[fp]; for (var fk = 0; fk < sg.X.length; fk++) { var fpx = px(sg.X[fk], sg.Y[fk]); if (fk === 0) ctx2.moveTo(fpx[0], fpx[1]); else ctx2.lineTo(fpx[0], fpx[1]); } ctx2.closePath(); }
        ctx2.clip('evenodd');                                                      // … minus the disc interior = its exterior; even-odd cancels seam-piece overlaps
        stroke(outline, REGION_COLOR, 2.0);                                        // 2.0 centred on the boundary; outer 1.0 survives the clip → a 1.0-wide ring, inner edge on the boundary
        ctx2.restore();
        if (onRegionClick && !copy) {                                              // cache the px-space outline (full loop, pre-seam-cut) for point-in-area hit-testing
          var poly = []; for (var qi = 0; qi < loop.lat.length; qi++) { var qp = PROJ.project(coord, proj, loop.lat[qi], loop.lon[qi]); poly.push(px(qp.x, qp.y)); }
          lastRegionPolys.push({ rg: rg, poly: poly });
        }
      });
      function mark(code, AB) {
        if (seen[code]) return; seen[code] = 1;
        var pr = PROJ.project(coord, proj, AB[0], AB[1]); var p = px(pr.x, pr.y);
        ctx2.beginPath(); ctx2.arc(p[0], p[1], 2.6, 0, 2 * Math.PI); ctx2.fillStyle = PAL.marker; ctx2.fill();
        if (!copy && typeof code === 'string') { ctx2.fillStyle = PAL.marker; ctx2.font = '11px -apple-system,Segoe UI,sans-serif'; ctx2.fillText(code, p[0] + 4, p[1] - 4); }
      }
      // Direction arrowhead at a route arc's MIDPOINT, pointing origin → dest.
      // gc.lat/lon run A→B, so the tangent from the two samples straddling the
      // midpoint gives the travel direction. Skipped when that span jumps across
      // a seam cut (a huge px gap = a wrapped segment whose tangent is bogus).
      function routeArrow(gc, color) {
        var n = gc.lat.length; if (n < 3) return;
        var m = n >> 1;
        function P(i) { var pr = PROJ.project(coord, proj, gc.lat[i], gc.lon[i]); return px(pr.x, pr.y); }
        var pm = P(m), pa = P(m - 1), pb = P(m + 1);
        var dx = pb[0] - pa[0], dy = pb[1] - pa[1], len = Math.sqrt(dx * dx + dy * dy);
        if (!len || len > Math.max(W, H) * 0.5) return;          // seam wrap → no arrow
        dx /= len; dy /= len;
        var head = 8, half = 4.5, nx = -dy, ny = dx;             // px: arrowhead length + half-width
        var tx = pm[0] + dx * head * 0.5, ty = pm[1] + dy * head * 0.5;   // tip ahead of the midpoint
        var bx = pm[0] - dx * head * 0.5, by = pm[1] - dy * head * 0.5;   // base behind it
        ctx2.beginPath();
        ctx2.moveTo(tx, ty);
        ctx2.lineTo(bx + nx * half, by + ny * half);
        ctx2.lineTo(bx - nx * half, by - ny * half);
        ctx2.closePath();
        ctx2.fillStyle = color; ctx2.fill();
      }
      if (!copy && dragging && state.orientMode === 'north') {                     // north-locked drag: mark the canvas centre — the point north-up is computed from (hidden on release)
        ctx2.beginPath(); ctx2.arc(W / 2, H / 2, 5, 0, 2 * Math.PI); ctx2.fillStyle = '#c0392b'; ctx2.fill();
        ctx2.beginPath(); ctx2.arc(W / 2, H / 2, 5, 0, 2 * Math.PI); ctx2.strokeStyle = '#fff'; ctx2.lineWidth = 1.4; ctx2.stroke();
      }
      // MASK each enabled cap where it falls in the map INTERIOR — fill it with a theme-aware "void" grey so
      // the area Mercator can't show reads as a clear hole. NOT transparent: on the light theme a transparent
      // hole blends into the white page, and on the dark theme it blends into the dark ocean — a neutral grey
      // (PAL.mercVoid: medium-slate on light, lighter-slate on dark) contrasts with both. Drawn LAST (over
      // every layer) so it's opaque over arcs/coast/etc.; a crimson ring marks it. A cap that IS the Mercator's
      // own clamp edge has no interior to mask (off-map) → it stays a band only (drawn above), no fill, no ring.
      function maskMercLimit(set) {
        fillAll(set.cap.north, PAL.mercVoid); fillAll(set.cap.south, PAL.mercVoid);
        stroke(set.line.north, MERC_EDGE, 1.1); stroke(set.line.south, MERC_EDGE, 1.1);   // crimson ring on the exact ±MERCATOR_MAXLAT cutoff, crisp over the void edge
      }
      var _isMerc = proj === 'mercator', _vert = coord.kind === 'vertical';
      if (state.mercatorEdge && !(_isMerc && !_vert) && G.mercGeoSet) maskMercLimit(G.mercGeoSet);   // geographic caps are interior everywhere except equatorial Mercator (there they're the clamp → band only)
      if (state.mercatorEdgeGen && !pinnedCoord() && !(_isMerc && _vert) && G.mercGenSet) maskMercLimit(G.mercGenSet);   // generalized caps are off-map only on the VERTICAL Mercator (its own clamp → band only); on equatorial Mercator + non-Mercator they're interior → cut as holes
      // City dots - the active layer (World cities / Lived-in). Dots only; the name shows on hover.
      // Drawn last so they sit on top of every layer; cached to lastCityDots for hover hit-testing.
      if (!copy) lastCityDots = [];
      if (cities && state.cityLayer !== 'none') {
        var clist = state.cityLayer === 'lived' ? cities.lived : cities.world;
        var cStroke = darkMode() ? '#0b1620' : '#ffffff';
        for (var cyi = 0; cyi < clist.length; cyi++) {
          var cyc = clist[cyi], cyp = PROJ.project(coord, proj, cyc.lat, cyc.lon), cypx = px(cyp.x, cyp.y);
          ctx2.beginPath(); ctx2.arc(cypx[0], cypx[1], 2.7, 0, 2 * Math.PI); ctx2.fillStyle = PAL.city; ctx2.fill();
          ctx2.lineWidth = 0.9; ctx2.strokeStyle = cStroke; ctx2.stroke();
          if (!copy) lastCityDots.push({ x: cypx[0], y: cypx[1], label: cyc.label });
        }
        for (var hci = 0; !copy && state.hoverCity && hci < lastCityDots.length; hci++) {
          var hcd = lastCityDots[hci]; if (hcd.label !== state.hoverCity) continue;
          ctx2.font = '11px -apple-system,Segoe UI,sans-serif';
          var ctw = ctx2.measureText(hcd.label).width, clx = hcd.x + 7, cly = hcd.y - 7;
          ctx2.fillStyle = darkMode() ? 'rgba(15,23,32,0.9)' : 'rgba(255,255,255,0.92)'; ctx2.fillRect(clx - 3, cly - 11, ctw + 6, 15);
          ctx2.fillStyle = PAL.marker; ctx2.fillText(hcd.label, clx, cly); break;
        }
      }
      }   // end paint

      // Stitched copies first (each clipped to its own tile, so they can never overlap the map or
      // each other), then the map itself on top, then its outline — the one real edge.
      if (stitching) {
        var tiles = stitchTiles(viewWindow(0.05));
        // Paint the square ONCE into an offscreen bitmap and stamp it into every tile: the copies are
        // then a drawImage each instead of a full repaint each (54 ms → ~15 ms a frame at 100%, eight
        // copies). Only when zoomed so far in that the bitmap would be huge does it fall back to
        // repainting per tile — and there only a tile or two is in view anyway.
        var bx = Infinity, by = Infinity, bX = -Infinity, bY = -Infinity, bi, bp;
        for (bi = 0; bi < G.b.X.length; bi++) { bp = px(G.b.X[bi], G.b.Y[bi]); bx = Math.min(bx, bp[0]); by = Math.min(by, bp[1]); bX = Math.max(bX, bp[0]); bY = Math.max(bY, bp[1]); }
        bx -= 2; by -= 2; bX += 2; bY += 2;                                 // room for the edge strokes
        var res = ctx2.getTransform ? ctx2.getTransform().a : 1;            // device px per CSS px (dpr, or the PNG export's 2×)
        var stamp = null;
        // Panning only slides the square (px is a similarity), so the stamp survives a drag: it is
        // rebuilt only when what it SHOWS changes — scale, turn, resolution, layers, routes, terrain.
        var sKey = [scale, f.c, f.s, res, texKey(), geomKey, terrainTex ? terrainTex.quality : '', terrainZoom ? terrainZoom.ts : '',
                    state.bathymetry, state.topography, state.regions, state.boundaries, state.admin1, state.edges, state.mercatorEdge,
                    state.middleLine, state.cityLayer, state.routeArrows, JSON.stringify([activeRoutes(), activePoints(), state.centreArc])].join('|');
        if (stampCache.key === sKey && stampCache.canvas) stamp = stampCache.canvas;
        else if ((bX - bx) * res <= 4096 && (bY - by) * res <= 4096) {
          stamp = document.createElement('canvas');
          stamp.width = Math.ceil((bX - bx) * res); stamp.height = Math.ceil((bY - by) * res);
          var sctx = stamp.getContext('2d'), mainCtx = ctx2;
          sctx.setTransform(res, 0, 0, res, -bx * res, -by * res);
          sctx.lineJoin = 'round'; sctx.lineCap = 'round';
          ctx2 = sctx; paint(true); ctx2 = mainCtx;                          // the helpers all draw on ctx2, so point it at the stamp for one pass
          // Grow the stamp ~2 px past its edge by repeating its own edge pixels (shifted copies drawn
          // BEHIND it), and let neighbouring tiles overlap by that much (bExp below). Without this
          // the anti-aliased clip edges of two abutting copies leave a hairline of page showing.
          var tmp = document.createElement('canvas'); tmp.width = stamp.width; tmp.height = stamp.height;
          var tctx = tmp.getContext('2d'), gi, gd = Math.max(1, Math.round(res)), SH = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]];
          sctx.setTransform(1, 0, 0, 1, 0, 0); sctx.globalCompositeOperation = 'destination-over';
          for (var pass = 0; pass < 2; pass++) {
            tctx.clearRect(0, 0, tmp.width, tmp.height); tctx.drawImage(stamp, 0, 0);
            for (gi = 0; gi < SH.length; gi++) sctx.drawImage(tmp, SH[gi][0] * gd, SH[gi][1] * gd);
          }
          sctx.globalCompositeOperation = 'source-over';
          stampCache = { key: sKey, canvas: stamp };
        }
        // The tile clip, grown ~1.5 px about the square's centre so neighbours overlap into the grown stamp.
        var grow = 1 + 1.5 / (Math.min(G.spanX, G.spanY) * scale / 2), bExp = { X: [], Y: [] };
        for (bi = 0; bi < G.b.X.length; bi++) { bExp.X.push(G.px0 + (G.b.X[bi] - G.px0) * grow); bExp.Y.push(G.py0 + (G.b.Y[bi] - G.py0) * grow); }
        for (var ti = 1; ti < tiles.length; ti++) {                         // tiles[0] is the map itself
          var S = screenOf(tiles[ti]);
          ctx2.save();
          ctx2.transform(S[0], S[1], S[2], S[3], S[4], S[5]);
          poly(stamp ? bExp : G.b); ctx2.clip();
          if (stamp) ctx2.drawImage(stamp, bx, by, bX - bx, bY - by); else paint(true);
          ctx2.restore();
        }
        ctx2.save(); ctx2.fillStyle = darkMode() ? 'rgba(0,0,0,0.18)' : 'rgba(255,255,255,0.28)';   // a light veil over the copies so the real square reads first
        ctx2.beginPath(); ctx2.rect(0, 0, W, H); poly(G.b); ctx2.fill('evenodd'); ctx2.restore();
      }
      paint(false);
      if (stitching) { poly(G.b); ctx2.strokeStyle = PAL.edge; ctx2.lineWidth = 1.6; ctx2.stroke(); }

      // Screen-space canvas matrix [a,b,c,d,e,f] of a projected-plane motion T: px ∘ T ∘ px⁻¹, read
      // off three points. px is a similarity, so a rigid motion stays rigid on screen.
      function pxInv(X, Y) {
        var rx = (X - W / 2) / scale, ry = -(Y - H / 2) / scale;
        return [cx + rx * f.c + ry * f.s, cy - rx * f.s + ry * f.c];
      }
      function screenOf(T) {
        function S(X, Y) { var p = pxInv(X, Y), q = affApply(T, p[0], p[1]); return px(q[0], q[1]); }
        var o = S(0, 0), u = S(1, 0), v = S(0, 1);
        return [u[0] - o[0], u[1] - o[1], v[0] - o[0], v[1] - o[1], o[0], o[1]];
      }
    }

    // ---- Spilhaus square: stitching past the edges -----------------------------
    // Adams II's edges are glued in pairs at its two POLE corners (the singular points, inland in
    // Argentina and in China): the two edges meeting at such a corner are the two sides of one
    // cut, and the map continues across either one as the whole square turned 90° about that
    // corner (checked numerically against the kernel). Applying those four turns over and over
    // tiles the plane, so the cut-off ocean carries on round the far side as it does on the globe.
    var stampCache = { key: '', canvas: null };                        // the square, pre-painted for the copies (see draw)
    var STITCH_FIT = 0.8;                                               // the square's share of the canvas while stitched (zoom 100%)
    function stitchOn() {
      var p = PROJ.projById(state.projection);
      return !!(state.stitch && p && p.kind === 'adams2' && pinnedCoord());
    }
    function affMul(A, B) {                                             // (A∘B)(p) = A(B(p)); [a,b,c,d,e,f] as canvas: x' = a x + c y + e, y' = b x + d y + f
      return [A[0] * B[0] + A[2] * B[1], A[1] * B[0] + A[3] * B[1], A[0] * B[2] + A[2] * B[3], A[1] * B[2] + A[3] * B[3],
              A[0] * B[4] + A[2] * B[5] + A[4], A[1] * B[4] + A[3] * B[5] + A[5]];
    }
    function affApply(T, x, y) { return [T[0] * x + T[2] * y + T[4], T[1] * x + T[3] * y + T[5]]; }
    function turnAbout(k, deg) {                                        // rotate by deg about point k
      var t = deg * Math.PI / 180, c = Math.round(Math.cos(t)), s = Math.round(Math.sin(t));   // quarter turns only: exact
      return [c, s, -s, c, k[0] - c * k[0] + s * k[1], k[1] - s * k[0] - c * k[1]];
    }
    // Every tile whose square meets the view `win` (projected rect), breadth-first from the map itself.
    function stitchTiles(win) {
      var coord = activeCoord(), proj = state.projection, G = geom();
      var kN = PROJ.projectDomain(coord, proj, 90, 0), kS = PROJ.projectDomain(coord, proj, -90, 0);
      var gens = [turnAbout(kN, 90), turnAbout(kN, -90), turnAbout(kS, 90), turnAbout(kS, -90)];
      var hx = G.spanX / 2, hy = G.spanY / 2, corners = [[G.px0 - hx, G.py0 - hy], [G.px0 + hx, G.py0 - hy], [G.px0 + hx, G.py0 + hy], [G.px0 - hx, G.py0 + hy]];
      var x0 = win.bx0, x1 = win.bx0 + win.sx, y1 = win.by1, y0 = win.by1 - win.sy;
      function meets(T) {
        var a = Infinity, b = -Infinity, c = Infinity, d = -Infinity, i, q;
        for (i = 0; i < 4; i++) { q = affApply(T, corners[i][0], corners[i][1]); a = Math.min(a, q[0]); b = Math.max(b, q[0]); c = Math.min(c, q[1]); d = Math.max(d, q[1]); }
        return b > x0 && a < x1 && d > y0 && c < y1;
      }
      function key(T) { var q = affApply(T, G.px0, G.py0); return Math.round(q[0] * 1e4) + ',' + Math.round(q[1] * 1e4); }   // one tile per position (the tiling never stacks two)
      var I = [1, 0, 0, 1, 0, 0], tiles = [I], seen = {}, queue = [I], i, n;
      seen[key(I)] = 1;
      while (queue.length && tiles.length < 64) {
        var T = queue.shift();
        for (i = 0; i < gens.length; i++) {
          n = affMul(T, gens[i]);
          var k = key(n);
          if (seen[k] || !meets(n)) continue;
          seen[k] = 1; tiles.push(n); queue.push(n);
        }
      }
      return tiles;
    }

    function lin(a, b, n) { var o = []; for (var i = 0; i < n; i++) o.push(a + (b - a) * i / (n - 1)); return o; }
    function fillArr(v, n) { var o = []; for (var i = 0; i < n; i++) o.push(v); return o; }
    function push(dst, segs) { for (var i = 0; i < segs.length; i++) dst.push(segs[i]); }
    function layer(g) { return g ? (Array.isArray(g) ? g : g[state.detail]) : null; }   // pick fine/coarse (or accept a flat array)

    // Lazy-load a heavy data global on demand (first toggle-on). cb(fresh) — fresh=true only when the
    // script was just fetched now (so the caller can invalidate the geom cache); false when already present.
    var lazyPending = {};   // url -> [callbacks awaiting this load]
    function ensureLayer(globalName, url, cb) {
      if (root[globalName] || !url) { cb(false); return; }                  // already loaded, or no lazy source → proceed (toggle no-ops if truly absent)
      if (lazyPending[url]) { lazyPending[url].push(cb); return; }          // a load is in flight → queue
      lazyPending[url] = [cb];
      var s = document.createElement('script'); s.src = url;
      s.onload = function () { var cbs = lazyPending[url]; delete lazyPending[url]; for (var i = 0; i < cbs.length; i++) cbs[i](true); };
      s.onerror = function () { delete lazyPending[url]; cb(false); };      // fail quietly — the layer just stays empty
      document.head.appendChild(s);
    }

    // ---- sizing + render --------------------------------------------------
    function render() {
      var cssW, cssH;
      if (showControls) {                                                  // full-bleed: the canvas fills the stage (CSS sets its display size); controls float on top
        cssW = stage.clientWidth || mount.clientWidth || DEFAULT_SIZE;
        cssH = stage.clientHeight || cssW;
      } else {                                                             // embed (no controls): keep the legacy square box sized by state.size
        cssW = cssH = Math.max(50, Math.min(state.size, (mount.clientWidth || 9999)));
        canvas.style.width = cssW + 'px'; canvas.style.height = cssH + 'px';
      }
      if (!showControls && opts.crop) applyCrop(opts.crop);                 // close-up crop framing (re-read each render, like opts.routes)
      var f = computeFit();
      if (state.cx == null) { state.cx = f.px0; state.cy = f.py0; }         // first render: centre on the projection centre
      if (state.orientMode === 'north' && !animating && (!dragging || state.northLive)) { updateNorthTheta(); f = computeFit(); }  // north-up: live while dragging if northLive, else only when not dragging; never mid-tween
      var dpr = window.devicePixelRatio || 1;
      canvas.width = Math.round(cssW * dpr); canvas.height = Math.round(cssH * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      draw(ctx, cssW, cssH, f);
      updateCompass();
    }

    function savePng() {
      var k = 2, cssW = canvas.clientWidth, cssH = canvas.clientHeight;
      var off = document.createElement('canvas'); off.width = cssW * k; off.height = cssH * k;
      var octx = off.getContext('2d'); octx.setTransform(k, 0, 0, k, 0, 0);
      octx.fillStyle = (getComputedStyle(document.body).backgroundColor) || '#fff'; octx.fillRect(0, 0, cssW, cssH);
      draw(octx, cssW, cssH, computeFit());
      off.toBlob(function (blob) {
        var a = document.createElement('a'); a.href = URL.createObjectURL(blob);
        a.download = 'great-circle-' + (pinnedCoord() ? '' : state.coordinate + '-') + state.projection + '.png';
        document.body.appendChild(a); a.click(); a.remove(); setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
      }, 'image/png');
    }

    // ---- drag to pan (moves the projected centre point; works at any rotation) ----
    var dragging = false, lastX = 0, lastY = 0, animating = false, animRaf = 0, rafPending = false;
    var raf = window.requestAnimationFrame || function (cb) { return setTimeout(cb, 16); };
    function scheduleRender() { if (rafPending) return; rafPending = true; raf(function () { rafPending = false; render(); }); }  // coalesce drag moves to one render/frame
    if (!disablePan) {                                                     // static overviews opt out of panning (but can still take region clicks below)
      canvas.addEventListener('pointerdown', function (e) { cancelAnimationFrame(animRaf); animating = false; dragging = true; lastX = e.clientX; lastY = e.clientY; try { canvas.setPointerCapture(e.pointerId); } catch (x) {} render(); });   // render now so the centre dot appears on grab
      canvas.addEventListener('pointermove', function (e) {
        if (!dragging) return;
        var mx = e.clientX - lastX, my = e.clientY - lastY; lastX = e.clientX; lastY = e.clientY;
        var th = orientationAngle(), c = Math.cos(th), s = Math.sin(th);     // shift the centre opposite the drag, un-rotated into projected space
        state.cx += (-mx * c + my * s) / lastScale;
        state.cy += (mx * s + my * c) / lastScale;
        scheduleRender();
      });
      function endDrag() { dragging = false; if (state.orientMode === 'north') { if (state.northLive) render(); else animateNorthTo(); } else render(); }   // re-render to drop the centre dot; north mode: live already oriented, else ease to north
      canvas.addEventListener('pointerup', endDrag);
      canvas.addEventListener('pointercancel', endDrag);
    }

    // ---- hover a city dot to show its name (World cities / Lived-in layer) ----
    if (cities) {
      canvas.addEventListener('mousemove', function (e) {
        if (state.cityLayer === 'none' || dragging) return;
        var mx = e.offsetX, my = e.offsetY, hit = null, bestD = 64;       // 8px pick radius (squared)
        for (var i = 0; i < lastCityDots.length; i++) { var d = lastCityDots[i], dx = d.x - mx, dy = d.y - my, dd = dx * dx + dy * dy; if (dd < bestD) { bestD = dd; hit = d.label; } }
        if (hit !== state.hoverCity) { state.hoverCity = hit; canvas.style.cursor = hit ? 'pointer' : ''; scheduleRender(); }
      });
      canvas.addEventListener('mouseleave', function () { if (state.hoverCity) { state.hoverCity = null; scheduleRender(); } });
    }

    // ---- click a region's area to select it (overview only) ----
    if (onRegionClick) {
      function pointInPoly(poly, x, y) {                                  // ray-casting, px space
        var inside = false, n = poly.length, j = n - 1;
        for (var i = 0; i < n; i++) {
          var xi = poly[i][0], yi = poly[i][1], xj = poly[j][0], yj = poly[j][1];
          if (((yi > y) !== (yj > y)) && (x < (xj - xi) * (y - yi) / (yj - yi) + xi)) inside = !inside;
          j = i;
        }
        return inside;
      }
      function regionAt(mx, my) {                                         // topmost (last-drawn) disc whose area contains the point
        for (var k = lastRegionPolys.length - 1; k >= 0; k--) if (pointInPoly(lastRegionPolys[k].poly, mx, my)) return lastRegionPolys[k].rg;
        return null;
      }
      canvas.addEventListener('click', function (e) { var rg = regionAt(e.offsetX, e.offsetY); if (rg) onRegionClick(rg); });
      canvas.addEventListener('mousemove', function (e) { canvas.style.cursor = regionAt(e.offsetX, e.offsetY) ? 'pointer' : 'default'; });
    }

    var rt; window.addEventListener('resize', function () { clearTimeout(rt); rt = setTimeout(render, 150); });
    if (typeof matchMedia === 'function') { try { matchMedia('(prefers-color-scheme: dark)').addEventListener('change', render); } catch (e) {} }   // repaint when the OS light/dark theme flips
    if (typeof window !== 'undefined' && typeof window.onSiteThemeChange === 'function') window.onSiteThemeChange(render);   // repaint when the manual site theme toggle flips
    // Defer the heavy first projection+draw. The DOM/box above is built synchronously (so the page
    // reserves space and won't reflow), but the projection of the ~3 MB basemap is expensive: during
    // initial load the geo-data globals arrive `defer` (after first paint), so we render on
    // DOMContentLoaded (by which point those have run); a widget created later renders next frame.
    prewarmTerrain();                                                        // start the terrain worker prefetch NOW — it loads + bakes on its own thread while the basemap renders
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function () { render(); }, { once: true });
    else if (typeof requestAnimationFrame === 'function') requestAnimationFrame(function () { render(); });
    else render();
    return { render: render, state: state };
  }

  root.createWorldMap = createWorldMap;
  // The cartographic palettes and the theme test, for other maps on the
  // engine that draw their own (the Thematic Maps section): one palette
  // per theme, said here once, so every map on a page darkens alike.
  root.WORLD_MAP_THEME = { light: LIGHT_PAL, dark: DARK_PAL, isDark: darkMode,
                          palette: palette };
})(typeof self !== 'undefined' ? self : (typeof globalThis !== 'undefined' ? globalThis : this));
