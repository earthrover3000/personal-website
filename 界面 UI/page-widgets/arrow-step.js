// arrow-step — ARROW KEYS MOVE THE SELECTION on a page of boxes in columns
// (user decisions 2026-11-28, Master Plan ▸ Dependencies, and 2026-12-28,
// the Interface Map: one rule for both). With a box chosen, ↑ and ↓ step
// through its column and ← and → go to the next column that has a box. A
// key typed into a field, or with a modifier, is not ours; with nothing
// chosen the page scrolls as ever.
//
//     arrowSteps({ columns, current, go, nearest })
//
//     columns()   the boxes as [[id, …], …], columns left to right, each
//                 top to bottom
//     current()   the chosen box's id, or null
//     go(id)      choose it and bring it into sight
//     nearest(id, column)   the box in `column` level with `id`; without
//                 it, the one at the same place in the order

/** The box `key` leads to from `id`, or null at an edge. */
export function stepFrom(key, id, columns, nearest) {
  const ci = columns.findIndex((c) => c.includes(id));
  if (ci < 0) return null;
  const i = columns[ci].indexOf(id);
  if (key === 'ArrowUp') return columns[ci][i - 1] ?? null;
  if (key === 'ArrowDown') return columns[ci][i + 1] ?? null;
  const by = key === 'ArrowLeft' ? -1 : 1;
  for (let c = ci + by; c >= 0 && c < columns.length; c += by) {
    const col = columns[c];
    if (col.length) {
      return nearest ? nearest(id, col) : col[Math.min(i, col.length - 1)];
    }
  }
  return null;
}

const KEYS = ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'];

export function arrowSteps({ columns, current, go, nearest }) {
  document.addEventListener('keydown', (ev) => {
    if (!KEYS.includes(ev.key)) return;
    if (ev.ctrlKey || ev.metaKey || ev.altKey || ev.shiftKey) return;
    if (ev.target?.closest?.('input, textarea, select, [contenteditable]')) {
      return;
    }
    const id = current();
    const cols = id ? columns() : [];
    if (!cols.some((c) => c.includes(id))) return;
    ev.preventDefault();          // the page does not scroll instead
    const next = stepFrom(ev.key, id, cols, nearest);
    if (next) go(next);
  });
}
