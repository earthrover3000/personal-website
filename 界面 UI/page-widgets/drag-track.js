// drag-track.js — what every drag-to-reorder shares: following the pointer
// and choosing where the item lands. It never touches the list itself. Two
// things draw with it (split out of drag-order.js on 2026-12-23):
//
//   drag-order.js              pages whose DOM is theirs to move
//   react-shell's dragRows     React apps, which redraw the list instead
//
// The look of both is styles/drag.css.

/** The grip's mark, and what it says of itself. */
export const GRIP_GLYPH = '⠇';
export const GRIP_LABEL = 'Drag to reorder (or focus and use ↑ ↓)';

/** Where an item lands among the others, given their boxes in order: before
 *  the first whose middle is below the pointer, else after the last. */
export function landingIndex(rects, y) {
  const i = rects.findIndex((r) => y < r.top + r.height / 2);
  return i < 0 ? rects.length : i;
}

/** Where ↑ or ↓ takes the item at `from` of `count`; null for another key,
 *  or past an end. */
export function keyStep(key, from, count) {
  const by = key === 'ArrowUp' ? -1 : key === 'ArrowDown' ? 1 : 0;
  const to = from + by;
  return by === 0 || to < 0 || to >= count ? null : to;
}

/** Puts the copy (`.drag-ghost`) beside the pointer. */
export function placeGhost(ghost, x, y) {
  ghost.style.left = (x + 14) + 'px';
  ghost.style.top = (y - 10) + 'px';
}

/** Follows a pointer that is down on a grip until it lets go. `lift` is
 *  called at its first move, so a mere click lifts nothing; `move(x, y)` at
 *  every one; `end(dropped)` once, if it lifted: false when the browser took
 *  the pointer away. Returns a function that calls the drag off. */
export function trackDrag({ lift, move, end }) {
  let lifted = false;
  const onMove = (e) => {
    if (!lifted) {
      lifted = true;
      document.body.style.userSelect = 'none';
      document.body.style.cursor = 'grabbing';
      lift(e.clientX, e.clientY);
    }
    move(e.clientX, e.clientY);
  };
  const finish = (dropped) => {
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('pointerup', onUp);
    window.removeEventListener('pointercancel', onCancel);
    if (!lifted) return;
    lifted = false;
    document.body.style.userSelect = '';
    document.body.style.cursor = '';
    end(dropped);
  };
  const onUp = () => finish(true);
  const onCancel = () => finish(false);
  window.addEventListener('pointermove', onMove);
  window.addEventListener('pointerup', onUp);
  window.addEventListener('pointercancel', onCancel);
  return onCancel;
}
