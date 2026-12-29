// arrow-route — WHICH GAP AN ARROW TAKES through the columns it skips, on
// a page of boxes in columns (user decisions 2026-12-03, Master Plan ▸
// Dependencies: "can it go through column 3 in the gap … adopt a uniform
// rule … so it doesn't cut tiles", and 2026-12-29, the Interface Map: one
// rule for both).
//
// THE RULE: the gap that adds the least detour; among equals, the one
// nearest the source. It says only the height; each page draws the line
// in its own style. No DOM here: Dependencies runs it in the browser, the
// Interface Map's build runs it in Node.
//
//     nearestLane(from, to, lanes)   the lane's y, or null without any
//     gapLanes(lines, { room, most, step })   a y or null for each line

/** How much further than straight a line from `from` to `to` goes by `y`. */
export const detour = (from, to, y) =>
  Math.abs(y - from) + Math.abs(to - y) - Math.abs(to - from);

/** Of `lanes` (heights), the one a line leaving at `from` takes to `to`. */
export function nearestLane(from, to, lanes) {
  const cost = (y) => [detour(from, to, y), Math.abs(y - from)];
  return lanes.reduce((best, y) => {
    if (best === null) return y;
    const [d, n] = cost(y), [bd, bn] = cost(best);
    return d < bd || (d === bd && n < bn) ? y : best;
  }, null);
}

/** The gaps BETWEEN boxes at least `room` tall, as [top, bottom], given
 *  every skipped column's boxes ([top, bottom] each) in one list. */
export function gapsBetween(boxes, room) {
  const gaps = [];
  let low = null;
  [...boxes].sort((a, b) => a[0] - b[0]).forEach(([top, bottom]) => {
    if (low !== null && top - low >= room) gaps.push([low, top]);
    low = low === null ? bottom : Math.max(low, bottom);
  });
  return gaps;
}

/** For columns whose gaps differ. Each line is { from, to, cols, boxes,
 *  under }: its ends' heights, the columns it skips, their boxes, and the
 *  height it would take under them all. At most `most` lines share a gap,
 *  `step` apart. null: go under, for want of a gap or because that is the
 *  shorter way. */
export function gapLanes(lines, { room, most, step }) {
  const taken = [];                // { top, bottom, cols, lines: [index] }
  const out = lines.map(() => null);
  lines.forEach(({ from, to, cols, boxes, under }, i) => {
    const open = new Map();        // a gap's middle -> [the gap, its slot]
    gapsBetween(boxes, room).forEach(([top, bottom]) => {
      const met = taken.filter((t) => t.top < bottom && t.bottom > top
        && t.cols.some((c) => cols.includes(c)));
      if (!met.length) {
        open.set((top + bottom) / 2, { top, bottom, cols, lines: [] });
        return;
      }
      // Shared: only what is open to every line in it.
      const t = Math.max(top, met[0].top);
      const b = Math.min(bottom, met[0].bottom);
      if (met.length > 1 || met[0].lines.length >= most || b - t < room) {
        return;
      }
      open.set((t + b) / 2, { ...met[0], top: t, bottom: b, was: met[0] });
    });
    const y = nearestLane(from, to, [...open.keys()]);
    if (y === null || detour(from, to, under) < detour(from, to, y)) return;
    const { was, ...gap } = open.get(y);
    if (was) taken.splice(taken.indexOf(was), 1);
    gap.cols = [...new Set([...gap.cols, ...cols])];
    gap.lines = [...gap.lines, i];
    taken.push(gap);
    gap.lines.forEach((n, k) => {
      out[n] = y + step * (k - (gap.lines.length - 1) / 2);
    });
  });
  return out;
}
