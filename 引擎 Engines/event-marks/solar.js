// solar.js — astronomical equinox / solstice instants — the app's ONE dating rule for
// solar season events (user decision 2026-08-13: full Meeus, both
// hemispheres; replaces the old fixed "Dec 21 20:07 every year" anchor and
// its interval chain, which ignored the leap-year sawtooth and could name
// the wrong calendar day).
//
// Algorithm: Jean Meeus, *Astronomical Algorithms*, 2nd ed. (Willmann-Bell,
// 1998), ch. 27 "Equinoxes and Solstices" — mean-instant polynomials
// (Table 27.B, years 1000–3000) + 24 periodic perturbation terms
// (Table 27.C) + the Δλ eccentricity modulation. Result accuracy is ~30 s–1
// minute against true ephemeris values across 1000–3000, i.e. the correct
// calendar day essentially always (every consumer day-floors or tolerates
// sub-minute error). Coefficients transcribed from a vetted transcription
// and cross-checked at runtime against the baked Skyfield instants (see the
// dev-mode gate in lib/calendar/sunsetData).
//
// ⚠ MIRRORED: build_inputs.py `_solar_event_utc` and age_origin's
// `solar_event_utc` reimplement this in Python — the two can't share code
// across the language boundary, so this comment is the sync contract.
// Change coefficients or the ΔT rule here → update the Python mirrors too.
//
// HERE since 2026-12-15, moved from the atlas's lib/calendar/meeus.ts (now a
// wrapper over it) when the season calendar (marks.js) needed the real June
// solstice: the year-fraction half lands a day late in 43 of 50 years.

const MS_PER_DAY_TT = 24 * 60 * 60 * 1000;


// Table 27.B: JDE₀ = a₀ + a₁Y + a₂Y² + a₃Y³ + a₄Y⁴, Y = (year − 2000)/1000.
// Valid for years 1000–3000. The a₁ coefficients differ per event (365241.6…
// June vs 365242.7… December) — that spread IS the per-event tropical-year
// difference (~96 s/yr between the two solstices, perihelion asymmetry).
const JDE0_COEFFS = {
  marchEquinox: [2451623.80984, 365242.37404, 0.05169, -0.00411, -0.00057],
  juneSolstice: [2451716.56767, 365241.62603, 0.00325, 0.00888, -0.0003],
  septemberEquinox: [2451810.21715, 365242.01767, -0.11575, 0.00337, 0.00078],
  decemberSolstice: [2451900.05952, 365242.74049, -0.06223, -0.00823, 0.00032],
};

// Table 27.C: S = Σ A·cos(B + C·T), angles in degrees. The 485-amplitude
// leader rides the 18.6-year lunar-node cycle; together the 24 terms carry
// the ±20-something minutes the true event swings around the mean.
const PERIODIC_TERMS = [
  [485, 324.96, 1934.136],
  [203, 337.23, 32964.467],
  [199, 342.08, 20.186],
  [182, 27.85, 445267.112],
  [156, 73.14, 45036.886],
  [136, 171.52, 22518.443],
  [77, 222.54, 65928.934],
  [74, 296.72, 3034.906],
  [70, 243.58, 9037.513],
  [58, 119.81, 33718.147],
  [52, 297.17, 150.678],
  [50, 21.02, 2281.226],
  [45, 247.54, 29929.562],
  [44, 325.15, 31555.956],
  [29, 60.93, 4443.417],
  [18, 155.12, 67555.328],
  [17, 288.79, 4562.452],
  [16, 198.04, 62894.029],
  [14, 199.76, 31436.921],
  [12, 95.39, 14577.848],
  [12, 287.11, 31931.756],
  [12, 320.81, 34777.259],
  [9, 227.73, 1222.114],
  [8, 15.45, 16859.074],
];

const DEG = Math.PI / 180;
// J2000.0 epoch: JD 2451545.0 = 2000-01-01 12:00 TT (≈ UTC for our purposes;
// the ~64 s TT−UTC offset at that instant is folded into ΔT below).
const J2000_JDE = 2451545.0;
const J2000_MS = Date.UTC(2000, 0, 1, 12, 0, 0);

// TT − UT1 in seconds. Single Espenak–Meeus quadratic (their 2005–2050
// segment) applied across the whole range of interest: within 1989–2061 it
// stays ≲5 s of the piecewise fit — invisible under day-flooring and
// sub-pixel for ring phase. (Meeus's results are Terrestrial Time; skipping
// ΔT entirely would bias every instant ~70 s late in UTC.)
const deltaTSeconds = (year) => {
  const t = year - 2000;
  return 62.92 + 0.32217 * t + 0.005589 * t * t;
};

/** The UTC instant (ms) of a solar season event — "marchEquinox",
 *  "juneSolstice", "septemberEquinox" or "decemberSolstice" — in the given
 *  calendar year.
 *  Valid for years 1000–3000 (Table 27.B's fit range).
 *
 *  MEMOISED per (year, event), 2026-09-15. The answer is a pure function of
 *  its two arguments, and it is asked for the SAME few dozen years on every
 *  render of every surface that places a season-keyed epoch boundary
 *  (lib/subject/epochs getSliceStartAge → lib/calendar/seasons): profiled under ⏯️ play, the
 *  24-term periodic sum was the single hottest function in the app, a fifth
 *  of all CPU. A fresh Date is still returned each call, so no caller can
 *  mutate another's (the atlas wrapper makes the Date). */
const SOLAR_EVENT_MS = new Map();

export function solarEventMs(year, event) {
  const key = `${year}:${event}`;
  const hit = SOLAR_EVENT_MS.get(key);
  if (hit !== undefined) return hit;
  const ms = computeMs(year, event);
  SOLAR_EVENT_MS.set(key, ms);
  return ms;
}

function computeMs(year, event) {
  const [a0, a1, a2, a3, a4] = JDE0_COEFFS[event];
  const y = (year - 2000) / 1000;
  const jde0 = a0 + a1 * y + a2 * y * y + a3 * y * y * y + a4 * y * y * y * y;
  const t = (jde0 - J2000_JDE) / 36525;
  const w = (35999.373 * t - 2.47) * DEG;
  const dLambda = 1 + 0.0334 * Math.cos(w) + 0.0007 * Math.cos(2 * w);
  let s = 0;
  for (const [a, b, c] of PERIODIC_TERMS) s += a * Math.cos((b + c * t) * DEG);
  const jdeTt = jde0 + (0.00001 * s) / dLambda;
  return J2000_MS + (jdeTt - J2000_JDE) * MS_PER_DAY_TT - deltaTSeconds(year) * 1000;
}
