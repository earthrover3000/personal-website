// tab-address — a tab's address, `#<slug of its label>` (user decision
// 2026-12-04: "each tab should get its own url"): the ONE reading and
// writing of it. The built pages' tab switch has it inlined
// (index_page.tabs_script reads this file); a page that draws its tabs in
// JS (Healing Log's Therapy, the Spotify Analyser) imports it. The slug
// itself is 引擎 Engines/slug's rule: on a built page the build writes it
// (data-slug), and a JS page asks slug.js.
//
// Written without import/export so it runs both inlined and imported: it
// sets `globalThis.tabAddress`.
(function () {
  // The address's name, or '' when it has none.
  function read() {
    try { return decodeURIComponent(location.hash.slice(1)); }
    catch (e) { return ''; }
  }
  // Writes `#slug` in place: replaced, never pushed, so Back leaves the
  // page rather than stepping through its tabs.
  function write(slug) {
    if (!slug || location.hash === '#' + slug) return;
    try { history.replaceState(history.state, '', '#' + slug); }
    catch (e) { /* an address this page may not write */ }
  }
  // Which of `tabs` ([{slug, alias?, panel?}]) the address asks for:
  // {i} for a tab named by its slug (or its alias: a panel id older links
  // carry), {i, el} for one whose panel holds the element it names, or
  // null — a `#` that is none of these (field-cipher's unlock mark, a
  // heading outside every tab) is not the tabs' business.
  function asked(tabs) {
    const h = read();
    if (!h) return null;
    let i = tabs.findIndex((t) => t.slug === h || (t.alias && t.alias === h));
    if (i >= 0) return { i };
    const el = document.getElementById(h);
    if (!el) return null;
    i = tabs.findIndex((t) => t.panel && t.panel.contains(el));
    return i >= 0 ? { i, el } : null;
  }
  globalThis.tabAddress = { read, write, asked };
})();
