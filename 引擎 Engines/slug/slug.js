// slug — a name as it reads in an address: the browser's half of the one
// rule (slug/__init__.py says it, and why). Lowercase; every run of
// anything but a–z and 0–9 becomes one '-'; none at either end. A name
// with nothing left throws: every name has an English half.
// cases.json holds both halves to the same answers (check.mjs).
//
// One file for every kind of reader (user, 2026-12-04: "make it SSOT
// whenever reasonable"): a classic <script> (page-nav, plan-order and
// plan-chrome are classic, and some pages inline page-nav) gets
// `globalThis.Slug`; a module imports it for that side effect and reads
// the same global; Node require()s it (plan-order's cli.js).
(function (root, api) {
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.Slug = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, (function () {
  function slug(name) {
    var out = String(name).toLowerCase()
      .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
    if (!out) {
      throw new Error('slug: ' + JSON.stringify(name) + ' has no letters '
        + 'or digits to address it by — give it an English name');
    }
    return out;
  }

  // The same rule, quiet: '' for a name with nothing left. For anchors a
  // page makes from whatever headings it is given (page-nav, the plan
  // trees), where a Chinese-only heading simply gets no anchor instead of
  // stopping the page — the one place an empty slug is not an error.
  function address(name) {
    try { return slug(name); } catch (e) { return ''; }
  }

  // slug of each name, a repeat taking -2, -3, … in order.
  function unique(names) {
    var seen = new Set();
    return names.map(function (name) {
      var base = slug(name), s = base;
      for (var k = 2; seen.has(s); k++) s = base + '-' + k;
      seen.add(s);
      return s;
    });
  }

  return { slug: slug, address: address, unique: unique };
})());
