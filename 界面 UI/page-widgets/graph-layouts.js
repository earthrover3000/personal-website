// graph-layouts — WHERE THE BOXES OF A CAUSAL GRAPH GO, in several forms
// (user decision 2026-12-27, Master Plan ▸ Goals: "offer me a toggle that
// lets me see different candidates"). Pure arithmetic: boxes and links in,
// positions out; the page draws them.
//
// The graph is `needs`: a node → the nodes it rests on, no loops (the
// caller's to keep). NOTHING HERE IS A TIMELINE: a node's level is how many
// links lie between it and the goal at the top, never a date.
//
//     tree     the parent on the left, what it rests on to its right
//     down     the same, the parent on top
//     basics   what rests on nothing on the left, the goals on it after
//     mind     every top node round one hub, half to each side
//     web      free-floating, each link a spring; what is not linked
//              floats apart, so no link runs behind a stranger
//
// A node several rest on is placed once. `tree`, `down` and `basics` take
// linked nodes only: the page lists the loose ones itself. Every form
// returns {at: Map(id → {x, y}), width, height}, x and y a box's top left.

const GX = 56, GY = 14, TREE_GAP = 26;

/** The nodes no other node rests on, in the order given. */
export function tops(ids, needs) {
  const under = new Set(ids.flatMap(needs));
  return ids.filter((id) => !under.has(id));
}

/** A node's level: the longest way down to it from a top. */
function levels(ids, needs) {
  const level = new Map(ids.map((id) => [id, 0]));
  const visit = (id, n) => {
    if (n && n <= level.get(id)) return;
    level.set(id, n);
    needs(id).forEach((c) => visit(c, n + 1));
  };
  tops(ids, needs).forEach((id) => visit(id, 0));
  return level;
}

/** The other way up: the longest way down from it to one at the bottom. */
function heights(ids, needs) {
  const at = new Map();
  const of = (id) => {
    if (!at.has(id)) {
      at.set(id, Math.max(0, ...needs(id).map((c) => of(c) + 1)));
    }
    return at.get(id);
  };
  ids.forEach(of);
  return at;
}

// One tree after another down the page. `along` runs with the levels,
// `across` over them; a parent sits at the middle of what it alone
// placed. `size(id)` is a box's {along, across}.
function hierarchy(roots, needs, size, level, step) {
  const at = new Map(), free = [];      // free[n]: level n's next free spot
  let next = 0;
  const place = (id) => {
    const n = level.get(id), own = size(id).across;
    const kids = needs(id).filter((c) => !at.has(c));
    at.set(id, null);                   // claimed, so a shared one stays put
    kids.forEach((c) => { if (!at.get(c)) place(c); });
    const mids = kids.map((c) => at.get(c).across + size(c).across / 2);
    let across = mids.length
      ? (Math.min(...mids) + Math.max(...mids)) / 2 - own / 2 : next;
    across = Math.max(across, free[n] || 0);
    at.set(id, { along: n * step, across });
    free[n] = across + own + GY;
    next = Math.max(next, free[n]);
  };
  roots.forEach((id) => {
    if (at.has(id)) return;
    if (at.size) next += TREE_GAP - GY;
    for (let n = 0; n < 50; n += 1) free[n] = Math.max(free[n] || 0, next);
    place(id);
  });
  return at;
}

function bounds(at, box) {
  let width = 0, height = 0;
  at.forEach((p, id) => {
    const b = box(id);
    width = Math.max(width, p.x + b.w);
    height = Math.max(height, p.y + b.h);
  });
  return { at, width, height };
}

function levelled(ids, needs, box, { down = false, mirror = false,
                                      level = levels(ids, needs) } = {}) {
  const size = (id) => (down ? { along: box(id).h, across: box(id).w }
    : { along: box(id).w, across: box(id).h });
  const step = Math.max(0, ...ids.map((id) => size(id).along)) + GX;
  const flat = hierarchy(tops(ids, needs), needs, size, level, step);
  const last = Math.max(0, ...level.values()) * step;
  const at = new Map();
  flat.forEach((p, id) => {
    const along = mirror ? last - p.along : p.along;
    at.set(id, down ? { x: p.across, y: along } : { x: along, y: p.across });
  });
  return bounds(at, box);
}

export const tree = (ids, needs, box) => levelled(ids, needs, box);
export const down = (ids, needs, box) =>
  levelled(ids, needs, box, { down: true });
export const basics = (ids, needs, box) =>
  levelled(ids, needs, box, { level: heights(ids, needs) });

/** `hub` is a node of its own, which rests on every top. */
export function mind(ids, needs, box, hub) {
  const roots = tops(ids, needs);
  const weight = (id, seen = new Set()) => {
    if (seen.has(id)) return 0;
    seen.add(id);
    return Math.max(1, needs(id).reduce((n, c) => n + weight(c, seen), 0));
  };
  const sides = [[], []], load = [0, 0];
  const taken = [new Set(), new Set()];
  const reach = (id, into) => {
    if (into.has(id)) return into;
    into.add(id);
    needs(id).forEach((c) => reach(c, into));
    return into;
  };
  // Heaviest first onto the lighter side, but trees that share a node
  // together, so no node is placed twice.
  [...roots].sort((a, b) => weight(b) - weight(a)).forEach((id) => {
    const own = [...reach(id, new Set())];
    const shares = [0, 1].find((s) => own.some((n) => taken[s].has(n)));
    const s = shares ?? (load[1] < load[0] ? 1 : 0);
    sides[s].push(id);
    load[s] += weight(id);
    own.forEach((n) => taken[s].add(n));
  });
  const h = box(hub);
  const halves = sides.map((r, s) =>
    levelled(ids.filter((id) => taken[s].has(id)), needs, box,
             { mirror: s === 1 }));
  const [right, left] = halves;
  const height = Math.max(right.height, left.height, h.h);
  const at = new Map();
  const hx = left.width ? left.width + GX : 0;
  at.set(hub, { x: hx, y: (height - h.h) / 2 });
  left.at.forEach((p, id) =>
    at.set(id, { x: p.x, y: p.y + (height - left.height) / 2 }));
  right.at.forEach((p, id) => at.set(id, {
    x: hx + h.w + GX + p.x, y: p.y + (height - right.height) / 2 }));
  return bounds(at, box);
}

/** The same picture every time: it starts from a fixed ring. Each linked
 *  group settles by itself, then the groups are set in rows, `avail` wide. */
export function web(ids, needs, box, avail = 900) {
  const group = new Map(ids.map((id) => [id, id]));
  const head = (id) => (group.get(id) === id ? id : head(group.get(id)));
  ids.forEach((id) => needs(id).forEach((c) => group.set(head(c), head(id))));
  const groups = new Map();
  ids.forEach((id) => {
    const h = head(id);
    groups.set(h, [...(groups.get(h) || []), id]);
  });
  const at = new Map();
  let x = 0, y = 0, tall = 0;
  [...groups.values()].sort((a, b) => b.length - a.length).forEach((own) => {
    const g = settle(own, needs, box);
    if (x && x + g.width > avail) { x = 0; y += tall + 40; tall = 0; }
    g.at.forEach((q, id) => at.set(id, { x: x + q.x, y: y + q.y }));
    x += g.width + 40;
    tall = Math.max(tall, g.height);
  });
  return bounds(at, box);
}

function settle(ids, needs, box) {
  const n = ids.length;
  const p = ids.map((id, i) => {
    const a = i * 2 * Math.PI / n, r = n > 1 ? 60 + 40 * n : 0;
    return { id, x: r * 1.5 * Math.cos(a), y: r * Math.sin(a), ...box(id) };
  });
  const byId = new Map(p.map((q) => [q.id, q]));
  const links = ids.flatMap((id) =>
    needs(id).map((c) => [byId.get(id), byId.get(c)]));
  const STEPS = 600;
  for (let t = 0; t < STEPS; t += 1) {
    const heat = 1 - t / STEPS;
    for (let i = 0; i < n; i += 1) {
      for (let j = i + 1; j < n; j += 1) {
        const a = p[i], b = p[j];
        const dx = b.x - a.x || 0.1, dy = b.y - a.y || 0.1;
        const d = Math.hypot(dx, dy), f = 500 * heat / (d * d);
        a.x -= dx * f; a.y -= dy * f; b.x += dx * f; b.y += dy * f;
        // Boxes that would touch are pushed apart the shorter way.
        const ox = (a.w + b.w) / 2 + 40 - Math.abs(dx);
        const oy = (a.h + b.h) / 2 + 36 - Math.abs(dy);
        if (ox <= 0 || oy <= 0) continue;
        if (oy < ox) {
          const s = (dy < 0 ? -1 : 1) * oy / 2;
          a.y -= s; b.y += s;
        } else {
          const s = (dx < 0 ? -1 : 1) * ox / 2;
          a.x -= s; b.x += s;
        }
      }
    }
    links.forEach(([a, b]) => {
      const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy) || 1;
      const f = 0.1 * heat * (d - 170) / d;
      a.x += dx * f; a.y += dy * f; b.x -= dx * f; b.y -= dy * f;
    });
  }
  const x0 = Math.min(...p.map((q) => q.x - q.w / 2));
  const y0 = Math.min(...p.map((q) => q.y - q.h / 2));
  return bounds(new Map(p.map((q) =>
    [q.id, { x: q.x - q.w / 2 - x0, y: q.y - q.h / 2 - y0 }])), box);
}
