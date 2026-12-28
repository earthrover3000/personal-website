// year-window — a chart shown one year at a time: which years there are,
// and the 📍 ‹ 2026 › switch that steps them. Read by stats-table.js, every
// stats chart; its look is stats.css's (`.chart-nav-row`, `.year-nav`).
// Taken out of stats-table.js on 2026-12-28, for a chart outside it.
//
// THE YEARS (user decision 2026-12-18) are the event-marks engine's
// Half-year rule, which the atlas's Sunset and Temperature charts run: a
// year from a solstice, December or June, chosen by the season — from 🌱
// to 🍂 the year from the December solstice before, from 🍂 to 🌱 the one
// from the June solstice before — so the chart moves on at the clock
// changes and today is never near an edge. Solstice-back (ending at the
// next solstice) from 2026-12-15 to 2026-12-18. The window is always one
// year long. The arrows step half a year, solstice to solstice. The
// solstices are the engine's too (the atlas's December ones, the real June
// ones, UTC days), placed from the origin the page hands over
// (age_origin). A December year is named by its last day's year ("2026"),
// a June one by its two halves ("2026 H2 & 2027 H1").

const DAY_MS = 864e5;

/** The reader's local date as UTC-midnight ms, the engine's convention. */
export const localDayMs = (ms) => {
  const d = new Date(ms);
  return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
};
export const isoOf = (ms) => new Date(ms).toISOString().slice(0, 10);

const nameOf = (startMs, endMs) => {
  const last = new Date(endMs - DAY_MS);
  const y = last.getUTCFullYear();
  return last.getUTCMonth() === 11 ? `${y}`
    : `${new Date(startMs).getUTCFullYear()} H2 & ${y} H1`;
};

/** The years a chart can show: `{ years: [{startMs, endMs, name}], open,
 *  first, last }`, the last three indexes into `years`.
 *    marks     the event-marks engine (marks.js), loaded by the caller
 *    firstDay  the first reading's day, `today` today's (localDayMs)
 *    originMs  the origin the solstices are placed from
 *  OPEN is the engine's Half-year for today. How far the arrows go (user
 *  decisions 2026-12-15): back (`first`), never to a year with more than
 *  half a year of it before the first reading (a chart under half a year
 *  old starts at the year that opens); on (`last`), ONE half-year past the
 *  year that opens, deliberately — mostly future, the fullest view of what
 *  is ahead. */
export function yearWindows(marks, { firstDay, today, originMs }) {
  // Every year from a solstice, from the second before the first reading
  // through two years past today — the stretch a projection may run into.
  const yearMs = marks.DAYS_PER_YEAR * DAY_MS;
  const sol = marks.solsticeDaysInRange(
    Math.min(firstDay, today) - 2 * yearMs, today + 3 * yearMs, originMs)
    .map((e) => e.dayMs);
  const years = [];
  for (let i = 2; i < sol.length; i++) {
    const startMs = sol[i - 2], endMs = sol[i];
    if (endMs <= firstDay) continue;
    years.push({ startMs, endMs, name: nameOf(startMs, endMs) });
  }
  const start = marks.halfYear(today, originMs).startMs;
  const at = years.findIndex((y) => y.startMs === start);
  const open = at < 0 ? years.length - 1 : at;
  const HALF_YEAR_MS = 182.62 * DAY_MS;
  const from = years.findIndex((y) => firstDay - y.startMs <= HALF_YEAR_MS);
  return { years, open, first: from < 0 ? open : Math.min(from, open),
           last: Math.min(open + 1, years.length - 1) };
}

/** The 📍 ‹ 2026 › switch: `{ el, set }`. `onStep(-1 | 1)` on an arrow,
 *  `onHome()` on 📍, back to the window with today in it;
 *  `set({ name, startMs, endMs, back, on, home, unit })` says what is
 *  shown, whether each arrow has anywhere to go, whether this is today's
 *  window already (`home`), and what the arrows are called (`unit`,
 *  [back, on]; half a year by default). 📍 is the atlas's own button for
 *  this (its ActionZone): square, ahead of the arrows, greyed out when
 *  there (user decision 2026-12-28). */
export function yearSwitch(onStep, onHome) {
  const el = document.createElement('div');
  el.className = 'year-nav';
  el.setAttribute('role', 'group');
  el.setAttribute('aria-label', 'Year shown');
  const HALF = ['Half a year back', 'Half a year on'];
  const [prev, next] = ['‹', '›'].map((txt, i) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'year-step';
    b.textContent = txt;
    b.setAttribute('aria-label', HALF[i]);
    b.addEventListener('click', () => onStep(i ? 1 : -1));
    return b;
  });
  const pin = document.createElement('button');
  pin.type = 'button';
  pin.className = 'year-step year-home';
  pin.textContent = '📍';
  pin.title = 'Back to today';
  pin.setAttribute('aria-label', pin.title);
  pin.addEventListener('click', () => onHome());
  const label = document.createElement('span');
  label.className = 'year-label';
  label.setAttribute('aria-live', 'polite');
  el.append(pin, prev, label, next);
  const set = ({ name, startMs, endMs, back, on, home, unit = HALF }) => {
    pin.disabled = !!home;
    prev.disabled = !back;
    next.disabled = !on;
    prev.setAttribute('aria-label', unit[0]);
    next.setAttribute('aria-label', unit[1]);
    label.innerHTML = `<span class="year-name">${name}</span>`
      + `<span class="year-span">${isoOf(startMs)} – `
      + `${isoOf(endMs - DAY_MS)}</span>`;
  };
  return { el, set };
}
