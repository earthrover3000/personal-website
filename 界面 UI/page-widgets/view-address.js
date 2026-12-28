// view-address — a graph page's pills in its address (user decision
// 2026-12-28: "each pill toggle position should join the URL"), so a link
// opens the page as it was: `?graph=days-to-go&unit=months#forecast`. The
// tab stays the `#` (tab-address.js). Loaded by stats-table.js, so every
// page with the shared graphs has it, and no page asks for it.
//
// THE ADDRESS IS WHAT IS ON SCREEN: the pills showing, by name, those at
// their built position left out. A pill in another tab, or greyed, is not
// in it. Replaced, never pushed, so Back leaves the page.
//
// ON OPEN an address that names a pill is the whole answer: the others
// showing go to their built position, whatever this browser kept. One
// that names none leaves the kept choices, and is then written from them.
//
// A NAME is the pill group's (`chart-span-lines` in the bar keyed `lines`
// is `span`), a value the pill's own id's end (`span-zoom` is `zoom`), a
// graph's its section's id. A second group of one name showing at once is
// `span-2`. A page's own control joins by `data-address`: on a <select>
// its name, with each option's value in the option's; on checkboxes that
// combine, each one's value, the name being the id of their role="group".

const NAMES = { alt: 'graph', xaxis: 'axis', res: 'points' };
const NONE = 'none';

// In the open tab and the graph on screen: the others are only `hidden`,
// and some keep their size.
const showing = (el) => {
  if (el.closest('[hidden]')) return false;
  const seen = el.labels && el.labels[0] ? el.labels[0] : el;
  return seen.getClientRects().length > 0;
};

// A chart's radio group is `chart-<what>-<its chart's key>`: [what, key].
function groupOf(el) {
  const m = /^chart-([a-z]+)(.*)$/.exec(el.name);
  return m ? [m[1], m[2]] : [el.name, ''];
}

// A control's id without its chart's key.
function bare(el) {
  const bar = el.closest('.chart-controls');
  const key = el.name ? groupOf(el)[1]
    : bar && bar.dataset.key ? `-${bar.dataset.key}` : '';
  return key && el.id.endsWith(key) ? el.id.slice(0, -key.length) : el.id;
}

function valueOf(el) {
  if (el.closest('.chart-alt-toggle')) {
    const alts = el.closest('[data-chart-alts]')
      ?.querySelectorAll('[data-chart-alt]');
    return alts?.[Number(el.dataset.alt)]?.id || String(el.dataset.alt);
  }
  const id = bare(el);
  return id.slice(id.indexOf('-') + 1);
}

function nameOf(el) {
  if (el.tagName === 'SELECT') return el.dataset.address;
  if (el.dataset.address) return el.closest('[role="group"]').id;
  if (el.type === 'checkbox') return bare(el).replace(/-on$/, '');
  const [group] = groupOf(el);
  return NAMES[group] || group;
}

// Every control on the page that has a place in the address.
const controls = () => [...document.querySelectorAll(
  '.view-toggle input[type="radio"], .view-toggle input[type="checkbox"], '
  + '.series-toggle input[type="checkbox"], select[data-address]')]
  .filter((el) => el.id);

// A change as the reader makes it: the page's own handlers do the rest.
function change(el, on) {
  if (el.tagName === 'SELECT') el.value = on;
  else el.checked = on;
  el.dispatchEvent(new Event('change', { bubbles: true }));
}

// The groups showing: [{key, now, built, set(value)}]. `set` moves one
// control and is asked again until `now` is right.
function groups() {
  const found = new Map();
  for (const el of controls()) {
    if (el.disabled || !showing(el)) continue;
    const id = el.type === 'radio' ? `r:${el.name}`
      : el.dataset.address ? `g:${nameOf(el)}` : `c:${el.id}`;
    if (!found.has(id)) found.set(id, []);
    found.get(id).push(el);
  }
  const used = {};
  const out = [];
  for (const els of found.values()) {
    const [el] = els;
    const name = nameOf(el);
    used[name] = (used[name] || 0) + 1;
    const key = used[name] > 1 ? `${name}-${used[name]}` : name;
    if (el.tagName === 'SELECT') {
      const said = (o) => o?.dataset.address;
      const options = [...el.options];
      out.push({ key, now: said(el.selectedOptions[0]),
        built: said(options.find((o) => o.defaultSelected) || options[0]),
        set: (v) => {
          const o = options.find((x) => said(x) === v);
          if (o) change(el, o.value);
          return !!o;
        } });
    } else if (el.type === 'radio') {
      const at = (test) => {
        const r = els.find(test);
        return r && valueOf(r);
      };
      out.push({ key, now: at((r) => r.checked),
        built: at((r) => r.defaultChecked),
        set: (v) => {
          const r = els.find((x) => valueOf(x) === v);
          if (r) change(r, true);
          return !!r;
        } });
    } else if (el.dataset.address) {
      const list = (test) => els.filter(test)
        .map((c) => c.dataset.address).join(',') || NONE;
      out.push({ key, now: list((c) => c.checked),
        built: list((c) => c.defaultChecked),
        set: (v) => {
          const want = v.split(',');
          const off = els.find(
            (c) => c.checked !== want.includes(c.dataset.address));
          if (off) change(off, !off.checked);
          return !!off;
        } });
    } else {
      const said = (on) => (on ? 'on' : 'off');
      out.push({ key, now: said(el.checked), built: said(el.defaultChecked),
        set: (v) => {
          if (v !== 'on' && v !== 'off') return false;
          change(el, v === 'on');
          return true;
        } });
    }
  }
  // The graph first: it decides which of the others are showing.
  return out.sort((a, b) => (b.key === 'graph') - (a.key === 'graph'));
}

// Every name this page's controls can have, showing or not.
function isOurs(key) {
  const names = new Set(controls().map(nameOf));
  return names.has(key) || names.has(key.replace(/-\d+$/, ''));
}

function write() {
  const query = new URLSearchParams(location.search);
  for (const key of [...query.keys()]) if (isOurs(key)) query.delete(key);
  for (const g of groups()) {
    if (g.now !== undefined && g.now !== g.built) query.set(g.key, g.now);
  }
  // Commas as they are: a list reads better, and an address may hold them.
  const said = query.toString().replace(/%2C/g, ',');
  const to = location.pathname + (said ? `?${said}` : '') + location.hash;
  if (to === location.pathname + location.search + location.hash) return;
  try { history.replaceState(history.state, '', to); }
  catch (e) { /* an address this page may not write */ }
}

function follow() {
  const query = new URLSearchParams(location.search);
  if (![...query.keys()].some(isOurs)) return;
  const refused = new Set();     // a value the page does not have
  for (let i = 0; i < 60; i += 1) {
    const g = groups().find((x) => !refused.has(x.key)
      && x.now !== (query.get(x.key) ?? x.built));
    if (!g) return;
    if (!g.set(query.get(g.key) ?? g.built)) refused.add(g.key);
  }
}

// Once the charts are drawn: the address is followed, then kept up.
export function start() {
  follow();
  write();
  // After the page's own handlers, which may move other pills.
  const later = () => setTimeout(write);
  document.addEventListener('change', later);
  document.addEventListener('tabshown', later);
}
