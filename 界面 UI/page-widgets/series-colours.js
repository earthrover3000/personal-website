// series-colours — one colour per chart line: THE list and THE rule
// (user decisions 2026-12-04). source_stats/series_colours.py reads the
// list from this file and states the same rule in Python, for charts that
// choose on the server (Workshop Stats, the Noticeboard's card); the
// shared cases (source_stats/series_colours_cases.json) hold both halves
// to the same answers: `python -m source_stats.series_colours`.
//
// THE LIST IS A GLASBEY SEQUENCE (Glasbey, van der Heijden, Toh & Gray
// 2007, the standard palette that keeps going): each colour is the one
// farthest (OKLab) from every colour before it AND from the Total's blue
// in both themes (#3a5fd9, #7c9ef5 — the Total stays blue, user decision
// 2026-12-04), among those that CONTRAST WITH THE ONE JUST BEFORE IT:
// ΔE >= 25 and >= 90° apart in hue. That is the point of handing colours
// out by size (user, 2026-12-04: "I want consecutive projects to have a
// colour contrast") — parts next to each other in size are the lines that
// run close — so it is the first rule, and holds across all 64. Among
// those, the farthest from every earlier colour, with LIGHTNESS COUNTING
// 0.3 of a hue or chroma step: two shades of one hue read as one family
// on a thin line, so the list SCATTERS ACROSS THE HUES it has (user,
// 2026-12-04: "make sure the colour palette scatter across available
// colours") before it repeats one — no 45° hue band holds more than three
// of the first twelve. Lightness 0.48–0.70 and chroma >= 0.10
// (OKLCH): one colour reads on the light and the dark theme alike. Adding
// a colour never changes the ones before it. Past about 8 colours no list
// keeps every pair apart on colour alone — the readout keys and the hover
// carry it. Past 64 the list repeats.
//
// THE RULE IS SIZE (user decisions 2026-12-04): the line with the most
// lines of code, by its newest figure, takes colour 1, the next colour 2,
// and so on. A part overtaking another swaps their colours ("I don't
// mind if colours change when one project takes over another").

// BEGIN SERIES_PALETTE — read by series_colours.py; keep one hex per item
export const SERIES_PALETTE = [
  '#fb4c10', '#3ebc0f', '#a80391', '#7b5f02', '#e076a0', '#008d85',
  '#9e362e', '#81ad5c', '#b151e3', '#e48110', '#873b86', '#057918',
  '#d40c5b', '#b39f17', '#fc53ac', '#26b886', '#904865', '#7cb10b',
  '#f1706b', '#4d6923', '#a31d68', '#136f4a', '#ce8268', '#317433',
  '#e06cc7', '#12bc62', '#954d05', '#dd62e9', '#c29551', '#8d24a2',
  '#888c3e', '#ac173a', '#549e71', '#d8122c', '#5c8311', '#f05f83',
  '#50a33d', '#bd4c07', '#039256', '#b64b65', '#99a831', '#9d6395',
  '#04a322', '#c77786', '#298c01', '#ad4d83', '#c79511', '#c01085',
  '#9a7d0b', '#b959c2', '#648e50', '#d95497', '#019d7e', '#f6712f',
  '#59b56a', '#a15648', '#00ae67', '#b53e95', '#696711', '#e34cbb',
  '#a56d0f', '#ba37ba', '#d48a4a', '#902a8f',
];
// END SERIES_PALETTE

// A series' newest figure, or null when it has none.
const newest = (values) => {
  for (let i = values.length - 1; i >= 0; i--) {
    const v = values[i];
    if (typeof v === 'number' && Number.isFinite(v)) return v;
  }
  return null;
};

// {key: '#rrggbb'} for `series` ({key: [value or null per point]}),
// biggest newest figure first, ties in the given key order. A series with
// no figure gets no colour. `given` ({key: colour}) is kept as it is —
// a page's first chart, or the server's choice — and the rest take the
// free colours in order.
export function assignSeriesColours(series, given = {}) {
  const keys = Object.keys(series)
    .map((k, i) => ({ k, i, v: newest(series[k]) }))
    .filter((e) => e.v !== null)
    .sort((a, b) => b.v - a.v || a.i - b.i)
    .map((e) => e.k);
  const out = {};
  const taken = new Set();
  for (const k of keys) {
    if (given[k]) { out[k] = given[k]; taken.add(given[k]); }
  }
  let slot = 0;
  for (const k of keys) {
    if (out[k]) continue;
    while (slot < SERIES_PALETTE.length && taken.has(SERIES_PALETTE[slot])) {
      slot++;
    }
    out[k] = SERIES_PALETTE[slot % SERIES_PALETTE.length];
    taken.add(out[k]);
    slot++;
  }
  return out;
}
