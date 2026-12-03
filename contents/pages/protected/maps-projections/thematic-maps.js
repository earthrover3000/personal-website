/* thematic-maps.js — the Thematic Maps section of Maps & Projections.
 *
 * A thematic map is a finished picture of one dataset, not a tool: the user
 * picks a VIEW and a framing, and reads it. Each view is a data file (a page
 * sibling that sets window.THEMATIC_MAPS[id], loaded on first use) plus a
 * draw function below; the section owns everything the views share — the
 * view picker, the framing picker, the ocean lens, graticule, land and
 * coastline, the legend box, the credit line and Save SVG. Adding a view is
 * one VIEWS row and one data file.
 *
 * Equal Earth by default (user decision 2026-12-03): the views compare
 * extents — how far a species ranged, where cables run — and that wants
 * true area. A view may offer more (its `projections`): Submarine cables
 * alone also offers Spilhaus, whose point is joined-up oceans (user
 * decision the same day; offered first for every view, then for the cables
 * only, then as the square continued past its edges — the Great Circle
 * Mapper's stitching, MAPGEO.stitchTiles — instead of the round version). Spilhaus brings its
 * own framing, the engine's `aspect`, so the Framing picker steps aside
 * while it is chosen, as in the Great Circle Mapper; with one projection
 * the Projection picker is hidden. Projections and framings are the engine's own
 * (projection-config.js), labels included, so an edit there reaches here.
 *
 * Built on the shared projection engine (PROJ, MAPGEO, WORLD_COASTLINE), as
 * an SVG string: buildSvg() touches no DOM, so it also runs under Node.
 *
 * Light and dark: the base map (ocean, land, coast, graticule, lens edge,
 * label ink) is the Great Circle Mapper's own palette, WORLD_MAP_THEME from
 * world-map.js, so the two maps darken alike and a palette change there
 * reaches here. A view owns only its data layers' colours.
 */
(function () {
  'use strict';

  // The projection every view offers; a view's `projections` may add more,
  // the first being its default.
  var PROJECTIONS = ['equalearth'];
  function projectionsOf(view) { return view.projections || PROJECTIONS; }
  var STYLE_ID = 'thematic-maps-styles';
  var SEQ = 0;

  // ---- Views -------------------------------------------------------------
  // src is relative to the page. coordinate is the framing the view opens
  // on. draw(m, data) paints the view's layers between land and coastline;
  // labels(m, data) paints on top, outside the lens clip.
  var VIEWS = [
    {
      id: 'human-dispersal',
      label: 'Human dispersal (out of Africa)',
      src: 'human-dispersal-data.js',
      // Pacific-centred, seam in the Atlantic at 25°W: the one framing that
      // keeps every route whole, Africa to Beringia to Tierra del Fuego.
      coordinate: 'east',
      legend: function (d) { return d.legend; },
      note: 'Numbers are years ago.',
      credit: function (d) {
        var a = d.attribution;
        return 'Routes and ranges after <a href="' + a.source + '">' +
          '“' + a.title + '”</a> (' + a.author.replace(/ \/ /g, ', ') +
          ', ' + a.license + '), reprojected from plate carrée.';
      },
      draw: function (m, d) {
        var cs = d.colorScheme;
        // Ranges oldest first, so the later species sits on top.
        m.area(d.ranges.erectus, cs.rangeErectus);
        m.area(d.ranges.neanderthalensis, cs.rangeNeanderthal);
        m.area(d.ranges.sapiens, cs.rangeSapiens);
        m.coast();
        m.lines(d.routes.map(function (r) { return r.coords; }), cs.route, 3);
        m.fill(d.arrowheads, cs.routeArrow);
      },
      labels: function (m, d) {
        d.dateLabels.forEach(function (l) {
          m.text(l.lonlat[0], l.lonlat[1], l.text);
        });
      }
    },
    {
      id: 'language-families',
      label: 'Language families',
      src: 'language-families-data.js',
      // Europe- and Africa-centred, seam in the Bering Strait.
      coordinate: 'west',
      legend: function (d) {
        return d.drawn.map(function (f) {
          return { text: f.name, color: FAMILY_COLOURS[f.name] };
        });
      },
      italicLegend: false,
      note: 'Unshaded land: the families listed below.',
      credit: function (d) {
        var a = d.attribution;
        return 'Languages and families from <a href="' + a.source + '">' +
          a.title + '</a> (' + a.author + ', ' + a.license + '). Each ' +
          'language is given the land nearest its Glottolog point.';
      },
      draw: function (m, d) {
        m.landGrid(d.grid, d.drawn.map(function (f) {
          return { colour: FAMILY_COLOURS[f.name],
                   title: f.name + ' · ' + f.languages + ' languages' };
        }));
      },
      extra: function (d) {
        return familyLists(d);
      }
    },
    {
      id: 'submarine-cables',
      label: 'Submarine cables',
      src: 'submarine-cables-data.js',
      // Europe- and Africa-centred, seam in the Bering Strait: the
      // transatlantic cables run whole across the middle and North America
      // sits on the left; the transpacific ones meet the edge.
      coordinate: 'west',
      // Spilhaus as the square, continued past its edges, so the oceans
      // run on round the far side (user decision 2026-12-03).
      projections: ['equalearth', 'spilhaus'],
      legend: function () { return []; },
      note: null,
      credit: function (d) {
        var a = d.attribution;
        return d.cables.length + ' cables and ' + d.landings.length +
          ' landing points, in service and planned, from TeleGeography’s ' +
          '<a href="' + a.source + '">' + a.title + '</a> as of ' + a.taken +
          ', in its own cable colours. Hover a cable for its name.';
      },
      draw: function (m, d) {
        m.coast();
        d.cables.forEach(function (c) {
          m.line(c.lines, c.color, 1.1, c.name);
        });
        d.landings.forEach(function (p) { m.dot(p[0], p[1], 1.4); });
      }
    }
  ];

  // One colour per drawn family, chosen so that families sharing a border
  // differ in hue (Indo-European against Uralic, Turkic, Afro-Asiatic;
  // Sino-Tibetan against Austroasiatic, Mongolic, Turkic), no family that
  // meets Indo-European is another red, and none in the Americas is a green
  // that the light theme's pale green land would swallow. The dark theme
  // pulls them toward the ocean like any area fill.
  var FAMILY_COLOURS = {
    'Indo-European': '#d95f5f',
    'Afro-Asiatic': '#e8b04a',
    'Atlantic-Congo': '#6aa84f',
    'Turkic': '#2bb3a3',
    'Sino-Tibetan': '#c9a0dc',
    'Pama-Nyungan': '#e07b39',
    'Uralic': '#3f6fb5',
    'Algic': '#c47e3a',
    'Eskimo-Aleut': '#9fd3e6',
    'Athabaskan-Eyak-Tlingit': '#7b5ea7',
    'Tungusic': '#a3785a',
    'Austronesian': '#e377c2',
    'Mongolic-Khitan': '#f2d24b',
    'Tupian': '#3b9ab2',
    'Nuclear-Macro-Je': '#e3c16f',
    'Austroasiatic': '#8c6bb1',
    'Nuclear Trans New Guinea': '#4b9e6e',
    'Otomanguean': '#2f6f8f'
  };

  // The families not drawn, and every isolate, grouped by macroarea, each
  // linked to its Glottolog page. Starts collapsed: it is 400 names.
  function familyLists(d) {
    function link(x) {
      return '<a href="https://glottolog.org/resource/languoid/id/' +
        x.glottocode + '">' + esc(x.name) + '</a>';
    }
    function block(title, groups, withCount) {
      var total = 0, html = '';
      Object.keys(groups).forEach(function (area) {
        var list = groups[area];
        total += list.length;
        html += '<h4>' + esc(area) + ' <span class="thematic-dim">' +
          list.length + '</span></h4><p>' + list.map(function (x) {
            return link(x) + (withCount
              ? ' <span class="thematic-dim">' + x.languages + '</span>'
              : '');
          }).join(' · ') + '</p>';
      });
      return '<details class="thematic-list"><summary>' + title + ' (' +
        total + ')</summary>' + html + '</details>';
    }
    return block('Other language families', d.otherFamilies, true) +
      block('Isolates', d.isolateList, false);
  }

  // ---- SVG builder (no DOM) ----------------------------------------------
  function r1(v) { return Math.round(v * 10) / 10; }
  function lin(a, b, n) {
    for (var o = [], i = 0; i < n; i++) o.push(a + (b - a) * i / (n - 1));
    return o;
  }
  function fillv(v, n) { for (var o = [], i = 0; i < n; i++) o.push(v); return o; }
  // Blend a #rrggbb colour toward another by t (0 = unchanged).
  function mix(a, b, t) {
    var out = '#';
    for (var j = 1; j < 7; j += 2) {
      var x = parseInt(a.substr(j, 2), 16), y = parseInt(b.substr(j, 2), 16);
      var v = Math.round(x + (y - x) * t).toString(16);
      out += v.length < 2 ? '0' + v : v;
    }
    return out;
  }
  // How far an area fill is pulled toward the ocean on the dark theme —
  // the treatment world-map.js gives its own dark region colours, so a
  // range reads as a tint and not a glare. Lines and marks are not pulled.
  var DARK_AREA_PULL = 0.45;

  function esc(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  // pal is a WORLD_MAP_THEME palette (light or dark). projId defaults to
  // Equal Earth; a projection with its own aspect ignores coordId.
  function buildSvg(view, data, coordId, pal, projId) {
    var PROJ = window.PROJ, MAPGEO = window.MAPGEO;
    var COAST = window.WORLD_COASTLINE;
    var proj = projId || PROJECTIONS[0];
    var coord = PROJ.aspectCoord(proj) || PROJ.coordById(coordId);
    // Label ink and its halo: the palette's marker colour (dark on light,
    // light on dark) haloed in the ocean colour, so labels lift off land,
    // sea and the views' fills alike.
    var ink = pal.marker, halo = pal.ocean;
    var dark = pal === window.WORLD_MAP_THEME.dark;
    // Grid fills are strips; a hairline stroke in the fill colour closes
    // the anti-aliasing seams between them.
    function gridPath(polys, colour, attrs, title) {
      return '<path d="' + segsD(polys, true) + '" fill="' + colour +
        '" stroke="' + colour + '" stroke-width="0.6"' + attrs + '>' +
        (title ? '<title>' + esc(title) + '</title>' : '') + '</path>';
    }

    // Fit the lens into a fixed-width plate; height follows the framing.
    var b = MAPGEO.boundary(coord, proj);
    var minX = 1e9, maxX = -1e9, minY = 1e9, maxY = -1e9, i;
    for (i = 0; i < b.X.length; i++) {
      minX = Math.min(minX, b.X[i]); maxX = Math.max(maxX, b.X[i]);
      minY = Math.min(minY, b.Y[i]); maxY = Math.max(maxY, b.Y[i]);
    }
    var spanX = maxX - minX, spanY = maxY - minY;
    var cx = (minX + maxX) / 2, cy = (minY + maxY) / 2;
    // Spilhaus square continues past its edges (MAPGEO.stitchTiles): the
    // square takes the engine's STITCH_FIT share of the plate and copies of
    // it, turned about its corners, fill the band round it.
    var pdef = PROJ.projById(proj);
    var stitch = !!(pdef && pdef.kind === 'adams2' && PROJ.aspectCoord(proj));
    var fit = stitch ? MAPGEO.STITCH_FIT : 1;
    var pad = stitch ? 0 : 12, MW = 960, MH = Math.round(MW * spanY / spanX);
    var W = MW + 2 * pad, H = MH + 2 * pad;
    var k = Math.min(MW / spanX, MH / spanY) * fit;
    function px(x, y) { return [W / 2 + (x - cx) * k, H / 2 - (y - cy) * k]; }

    function segD(seg, close) {
      if (seg.X.length < 2) return '';
      var d = '';
      for (var j = 0; j < seg.X.length; j++) {
        var p = px(seg.X[j], seg.Y[j]);
        d += (j ? 'L' : 'M') + r1(p[0]) + ' ' + r1(p[1]) + ' ';
      }
      return d + (close ? 'Z' : '');
    }
    function segsD(segs, close) {
      var d = '';
      for (var j = 0; j < segs.length; j++) d += segD(segs[j], close);
      return d;
    }
    function split(cs) {
      var lon = [], lat = [];
      for (var j = 0; j < cs.length; j++) { lon.push(cs[j][0]); lat.push(cs[j][1]); }
      return { lon: lon, lat: lat };
    }

    var out = [], lens = segD(b, true);
    out.push('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + W +
      ' ' + H + '" width="' + W + '" height="' + H + '"' +
      ' font-family="-apple-system,Segoe UI,Helvetica,Arial,sans-serif">');
    out.push('<clipPath id="tm-lens"><path d="' + lens + '"/></clipPath>');
    // The map is one group, so a stitched plate can stamp it as copies.
    // Behind a stitched plate, ocean: it hides the hairlines where copies
    // abut.
    if (stitch) {
      out.push('<rect width="' + W + '" height="' + H + '" fill="' +
        pal.ocean + '"/>');
    }
    out.push(stitch ? '<defs><g id="tm-map">' : '<g>');
    out.push('<path d="' + lens + '" fill="' + pal.ocean + '"/>');
    out.push('<g clip-path="url(#tm-lens)">');

    // Graticule every 15°.
    var grat = [], g;
    for (g = -180; g <= 180; g += 15) {
      grat = grat.concat(MAPGEO.lineSegs(coord, proj, lin(-89, 89, 240),
                                         fillv(g, 240)));
    }
    for (g = -75; g <= 75; g += 15) {
      grat = grat.concat(MAPGEO.lineSegs(coord, proj, fillv(g, 240),
                                         lin(-180, 180, 240)));
    }
    out.push('<path d="' + segsD(grat, false) +
      '" fill="none" stroke="' + pal.graticule + '" stroke-width="0.5"/>');

    // Land, with lakes and other holes punched back to ocean.
    var land = '', holes = '', coast = '';
    COAST.fine.forEach(function (rg) {
      var s = split(rg.ring);
      var polys = MAPGEO.ringFillPolys(coord, proj, s.lon, s.lat);
      for (var j = 0; j < polys.length; j++) {
        if (rg.hole) holes += segD(polys[j], true);
        else land += segD(polys[j], true);
      }
      coast += segsD(MAPGEO.ringOutlineArcs(coord, proj, s.lon, s.lat), false);
    });
    out.push('<path d="' + land + '" fill="' + pal.land + '"/>');
    if (holes) out.push('<path d="' + holes + '" fill="' + pal.ocean + '"/>');
    // Land as a clip, holes punched out, for areas that are defined over
    // land and sea alike (landGrid): the coast they stop at is this one.
    out.push('<clipPath id="tm-land"><path clip-rule="evenodd" d="' + land +
      holes + '"/></clipPath>');

    var coastDrawn = false;
    var m = {
      fill: function (polys, colour) {
        var d = '';
        polys.forEach(function (poly) {
          var s = split(poly);
          d += segsD(MAPGEO.ringFillPolys(coord, proj, s.lon, s.lat), true);
        });
        if (d) out.push('<path d="' + d + '" fill="' + colour + '"/>');
      },
      // An area (a range, a zone): dimmed on the dark theme, unlike fill().
      area: function (polys, colour) {
        m.fill(polys, dark ? mix(colour, pal.ocean, DARK_AREA_PULL) : colour);
      },
      // A run-length grid (the engine's terrain layout) of areas defined
      // over land and sea alike, clipped to the land: code k+1 is keys[k],
      // { colour, title }, and the title becomes the hover tooltip. Drawn
      // through MAPGEO.gridFillPolys, which holds on every projection.
      landGrid: function (grid, keys) {
        var byCode = MAPGEO.gridFillPolys(coord, proj, grid);
        keys.forEach(function (key, k) {
          var polys = byCode[k + 1];
          if (!polys) return;
          var c = dark ? mix(key.colour, pal.ocean, DARK_AREA_PULL) : key.colour;
          out.push(gridPath(polys, c, ' clip-path="url(#tm-land)"',
                            key.title));
        });
      },
      lines: function (lines, colour, width) {
        var d = '';
        lines.forEach(function (line) {
          var s = split(line);
          d += segsD(MAPGEO.lineSegs(coord, proj, s.lat, s.lon), false);
        });
        if (d) {
          out.push('<path d="' + d + '" fill="none" stroke="' + colour +
            '" stroke-width="' + width + '" stroke-linecap="round"' +
            ' stroke-linejoin="round"/>');
        }
      },
      // The coastline normally goes on last; a view calls this to put it
      // under its own lines instead (over its fills, under its routes).
      coast: function () {
        out.push('<path d="' + coast + '" fill="none" stroke="' + pal.coast +
          '" stroke-width="0.6"/>');
        coastDrawn = true;
      },
      // One named line (all its pieces in one path), with a hover title.
      line: function (lines, colour, width, title) {
        var d = '';
        lines.forEach(function (line) {
          var s = split(line);
          d += segsD(MAPGEO.lineSegs(coord, proj, s.lat, s.lon), false);
        });
        if (!d) return;
        out.push('<path d="' + d + '" fill="none" stroke="' + colour +
          '" stroke-width="' + width + '" stroke-linecap="round"' +
          ' stroke-linejoin="round">' +
          (title ? '<title>' + esc(title) + '</title>' : '') + '</path>');
      },
      // A point mark in the label ink, haloed like the labels.
      dot: function (lon, lat, r) {
        var pr = PROJ.project(coord, proj, lat, lon), p = px(pr.x, pr.y);
        out.push('<circle cx="' + r1(p[0]) + '" cy="' + r1(p[1]) + '" r="' +
          r + '" fill="' + ink + '" stroke="' + halo + '" stroke-width="0.6"/>');
      },
      text: function (lon, lat, text) {
        var pr = PROJ.project(coord, proj, lat, lon), p = px(pr.x, pr.y);
        out.push('<text x="' + r1(p[0]) + '" y="' + r1(p[1]) +
          '" font-size="13" font-weight="700" text-anchor="middle"' +
          ' paint-order="stroke" stroke="' + halo + '" stroke-width="3"' +
          ' stroke-linejoin="round" fill="' + ink + '">' + esc(text) +
          '</text>');
      }
    };
    view.draw(m, data);
    if (!coastDrawn) m.coast();
    out.push('</g>');
    out.push(stitch ? '</g></defs>' : '</g>');
    if (stitch) {
      // Copies first, the map itself last; only the map carries an outline,
      // the one real edge. A tile's projected transform T becomes the plate
      // transform px∘T∘px⁻¹.
      var tiles = MAPGEO.stitchTiles(coord, proj,
        { px0: cx, py0: cy, spanX: spanX, spanY: spanY },
        { x0: cx - W / 2 / k, x1: cx + W / 2 / k,
          y0: cy - H / 2 / k, y1: cy + H / 2 / k });
      function inv(x, y) { return [cx + (x - W / 2) / k, cy - (y - H / 2) / k]; }
      tiles.slice(1).concat([tiles[0]]).forEach(function (T) {
        function P(x, y) {
          var q = inv(x, y), t = MAPGEO.affApply(T, q[0], q[1]);
          return px(t[0], t[1]);
        }
        var o = P(0, 0), u = P(1, 0), v = P(0, 1);
        out.push('<use href="#tm-map" transform="matrix(' +
          [u[0] - o[0], u[1] - o[1], v[0] - o[0], v[1] - o[1], o[0], o[1]]
            .map(function (n) { return Math.round(n * 1e4) / 1e4; })
            .join(' ') + ')"/>');
      });
    }
    out.push('<path d="' + lens + '" fill="none" stroke="' + pal.edge +
      '" stroke-width="1"/>');
    if (view.labels) view.labels(m, data);
    out.push('</svg>');
    return { svg: out.join('\n'), width: W, height: H };
  }

  // ---- Widget --------------------------------------------------------------
  function injectStyles() {
    if (document.getElementById(STYLE_ID)) return;
    var style = document.createElement('style');
    style.id = STYLE_ID;
    // Mirrors .division-controls (division-map.js) rather than borrowing its
    // class names, for the reason given there: that stylesheet is injected
    // by another widget, and borrowing it would depend on that one running.
    style.textContent =
      '.thematic-controls { display:flex; gap:0.8rem; align-items:center;' +
      '  flex-wrap:wrap; }' +
      '.thematic-controls label { display:inline-flex; align-items:center;' +
      '  gap:0.4rem; font-size:0.9rem; color:var(--text); }' +
      // inline-flex above would otherwise beat the hidden attribute.
      '.thematic-controls label[hidden] { display:none; }' +
      '.thematic-controls select {' +
      '  font:inherit; padding:0.4rem 0.6rem; background:var(--bg);' +
      '  color:var(--text); border:1px solid var(--border); border-radius:4px;' +
      '}' +
      '.thematic-plate { margin-top:0.8rem; }' +
      // Sized by its own aspect ratio, capped at the plate's width and the
      // screen's height (the north and south framings are portraits twice
      // as tall as wide), and centred. The box is then exactly the viewBox,
      // which overflow:hidden needs: a stitched plate's copies run past it,
      // and the page should show what Save SVG exports.
      '.thematic-plate svg { display:block; width:auto; height:auto;' +
      '  max-width:100%; max-height:85vh; margin:0 auto; overflow:hidden; }' +
      '.thematic-empty { aspect-ratio:2 / 1; display:flex; align-items:center;' +
      '  justify-content:center; color:var(--muted); font-size:0.9rem; }' +
      '.thematic-legend { display:flex; gap:1rem; flex-wrap:wrap;' +
      '  margin-top:0.5rem; font-size:0.85rem; color:var(--text); }' +
      '.thematic-legend span { display:inline-flex; align-items:center;' +
      '  gap:0.4rem; font-style:italic; }' +
      '.thematic-legend i { width:1.4rem; height:0.85rem;' +
      '  border:1px solid rgba(127,127,127,0.6); display:inline-block; }' +
      '.thematic-legend .thematic-note { font-style:normal;' +
      '  color:var(--muted); }' +
      '.thematic-credit { margin-top:0.4rem; font-size:0.8rem;' +
      '  color:var(--muted); }' +
      '.thematic-legend.thematic-plain span { font-style:normal; }' +
      '.thematic-plate svg path[clip-path]:hover { filter:brightness(1.12); }' +
      '.thematic-list { margin-top:0.8rem; font-size:0.85rem; }' +
      '.thematic-list summary { cursor:pointer; color:var(--text); }' +
      '.thematic-list h4 { margin:0.7rem 0 0.2rem; font-size:0.85rem; }' +
      '.thematic-list p { margin:0; line-height:1.6; color:var(--text); }' +
      '.thematic-dim { color:var(--muted); font-size:0.9em; }';
    document.head.appendChild(style);
  }

  var pending = {};
  function loadView(view) {
    var have = (window.THEMATIC_MAPS || {})[view.id];
    if (have) return Promise.resolve(have);
    if (pending[view.id]) return pending[view.id];
    pending[view.id] = new Promise(function (resolve, reject) {
      var s = document.createElement('script');
      s.src = view.src;
      s.onload = function () {
        var d = (window.THEMATIC_MAPS || {})[view.id];
        if (d) resolve(d);
        else reject(new Error('thematic-maps: ' + view.src + ' set no data'));
      };
      s.onerror = function () {
        reject(new Error('thematic-maps: failed to load ' + view.src));
      };
      document.head.appendChild(s);
    });
    return pending[view.id];
  }

  window.createThematicMaps = function (config) {
    var opts = config || {};
    var mount = typeof opts.mount === 'string'
      ? document.querySelector(opts.mount) : opts.mount;
    if (!mount) return null;
    injectStyles();

    var pfx = 'thematic-' + (++SEQ);
    var coords = window.PROJECTION_CONFIG.coordinates.filter(function (c) {
      return c.kind === 'vertical' || c.kind === 'horizontal';
    });
    mount.innerHTML =
      '<div class="thematic-controls">' +
        '<label>View <select id="' + pfx + '-view">' +
          VIEWS.map(function (v, i) {
            return '<option value="' + i + '">' + esc(v.label) + '</option>';
          }).join('') + '</select></label>' +
        '<label id="' + pfx + '-projlabel">Projection' +
          ' <select id="' + pfx + '-proj"></select></label>' +
        '<label>Framing <select id="' + pfx + '-coord">' +
          coords.map(function (c) {
            return '<option value="' + c.id + '">' + esc(c.label) + '</option>';
          }).join('') + '</select></label>' +
        '<button type="button" class="btn-primary" id="' + pfx + '-save"' +
          ' disabled>Save SVG</button>' +
      '</div>' +
      '<div class="thematic-plate" id="' + pfx + '-plate">' +
        '<div class="thematic-empty">Loading map…</div></div>' +
      '<div class="thematic-legend" id="' + pfx + '-legend"></div>' +
      '<div class="thematic-credit" id="' + pfx + '-credit"></div>' +
      '<div class="thematic-extra" id="' + pfx + '-extra"></div>';

    var viewSel = document.getElementById(pfx + '-view');
    var coordSel = document.getElementById(pfx + '-coord');
    var projSel = document.getElementById(pfx + '-proj');
    var projLabel = document.getElementById(pfx + '-projlabel');
    // The Projection picker offers what the view offers, keeps the current
    // choice where the view has it, and hides when there is nothing to pick.
    function syncProjections() {
      var ids = projectionsOf(VIEWS[+viewSel.value]);
      var keep = ids.indexOf(projSel.value) >= 0 ? projSel.value : ids[0];
      projSel.innerHTML = ids.map(function (id) {
        return '<option value="' + id + '">' +
          esc(window.PROJ.projById(id).label) + '</option>';
      }).join('');
      projSel.value = keep;
      projLabel.hidden = ids.length < 2;
      coordSel.disabled = !!window.PROJ.aspectCoord(projSel.value);
    }
    var saveBtn = document.getElementById(pfx + '-save');
    var plate = document.getElementById(pfx + '-plate');
    var legend = document.getElementById(pfx + '-legend');
    var credit = document.getElementById(pfx + '-credit');
    var extra = document.getElementById(pfx + '-extra');
    var current = null, ticket = 0;

    function render() {
      var view = VIEWS[+viewSel.value], mine = ++ticket;
      saveBtn.disabled = true;
      loadView(view).then(function (data) {
        if (mine !== ticket) return;       // a later pick overtook this one
        var T = window.WORLD_MAP_THEME, pal = T.palette();
        var res = buildSvg(view, data, coordSel.value, pal, projSel.value);
        plate.innerHTML = res.svg;
        // Legend entries are areas, so they take the same dark pull as
        // the map's area fills and the swatch matches what it keys.
        legend.innerHTML = view.legend(data).map(function (e) {
          var c = pal === T.dark
            ? mix(e.color, pal.ocean, DARK_AREA_PULL) : e.color;
          return '<span><i style="background:' + c + '"></i>' +
            esc(e.text) + '</span>';
        }).join('') + (view.note
          ? '<span class="thematic-note">' + esc(view.note) + '</span>' : '');
        credit.innerHTML = view.credit(data);
        extra.innerHTML = view.extra ? view.extra(data) : '';
        legend.classList.toggle('thematic-plain', view.italicLegend === false);
        current = { view: view, svg: res.svg,
                    shape: coordSel.disabled ? projSel.value : coordSel.value };
        saveBtn.disabled = false;
      }).catch(function (e) {
        console.error(e);
        plate.innerHTML =
          '<div class="thematic-empty">This map could not be loaded.</div>';
      });
    }

    viewSel.addEventListener('change', function () {
      coordSel.value = VIEWS[+viewSel.value].coordinate;
      syncProjections();
      render();
    });
    coordSel.addEventListener('change', render);
    projSel.addEventListener('change', function () {
      coordSel.disabled = !!window.PROJ.aspectCoord(projSel.value);
      render();
    });
    saveBtn.addEventListener('click', function () {
      if (!current) return;
      var blob = new Blob([current.svg], { type: 'image/svg+xml' });
      var a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = current.view.id + '-' + current.shape + '.svg';
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000);
    });
    coordSel.value = VIEWS[0].coordinate;
    syncProjections();
    // Repaint on a theme flip, the way world-map.js does: the OS setting
    // (auto mode) and the site's own toggle are two separate signals.
    function repaint() { if (current) render(); }
    if (typeof matchMedia === 'function') {
      try {
        matchMedia('(prefers-color-scheme: dark)')
          .addEventListener('change', repaint);
      } catch (e) { /* old Safari: no listener, the next pick repaints */ }
    }
    if (typeof window.onSiteThemeChange === 'function') {
      window.onSiteThemeChange(repaint);
    }

    // Lazy, on the same trigger as the Administrative Divisions widget:
    // page-nav's 'section-expanded' (see division-map.js for why an
    // IntersectionObserver cannot stand in), with a DOMContentLoaded
    // fallback. Not sooner: the coastline is `defer`red.
    var started = false;
    function startIfVisible() {
      if (started || mount.offsetHeight === 0) return;
      started = true;
      render();
    }
    document.addEventListener('section-expanded', startIfVisible);
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', startIfVisible);
    } else {
      startIfVisible();
    }
    return { render: render };
  };

  window.ThematicMaps = { views: VIEWS, buildSvg: buildSvg };
})();
