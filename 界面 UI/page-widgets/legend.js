// legend.js — THE LEGEND BUTTON, every page's (user decision 2026-12-27:
// "have the SSOT legend button to show these things"). "❖ Legend" in the
// controls line opens a panel from the right edge that says what the
// page's marks, letters or cells mean; a second press, its ✕ or Esc
// shuts it. The panel's look is styles/side-panel.css.
//
// The Setup Companion's, lifted out of it that day. What is IN the panel
// is the page's own:
//
//     const legend = Legend.mount(button, (el) => { el.append(…); });
//     Legend.words([['P', 'Portable'], …])   a table: a sign, its meaning
//     Legend.sub('Kinds')                    a heading over one
//
// `draw(el)` fills the panel afresh at each opening. A plain script, so
// classic pages can use it: it sets `window.Legend`.
(function () {
  function el(tag, cls, text) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }

  /** Give `button` its panel. Returns { toggle, isOpen, draw }. */
  function mount(button, draw) {
    const panel = el('div', 'side-panel legend-panel');
    const head = el('div', 'side-panel-header');
    const shut = el('button', 'side-panel-close', '✕');
    const body = el('div', 'side-panel-body');
    shut.type = 'button';
    shut.title = 'Close';
    head.append(el('span', 'side-panel-title', 'Legend'), shut);
    panel.append(head, body);
    document.body.append(panel);
    let open = false;
    const redraw = () => { body.replaceChildren(); draw(body); };
    function toggle(want = !open) {
      open = want;
      if (open) redraw();
      panel.classList.toggle('open', open);
      button.setAttribute('aria-expanded', String(open));
    }
    button.setAttribute('aria-expanded', 'false');
    button.addEventListener('click', () => toggle());
    shut.addEventListener('click', () => button.click());
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && open && !e.defaultPrevented) button.click();
    });
    button.hidden = false;
    return { toggle, isOpen: () => open, draw: redraw };
  }

  /** A table of `rows`, [sign, what it means]. */
  function words(rows) {
    const t = el('table', 'legend-words');
    for (const [sign, means] of rows) {
      const tr = el('tr');
      tr.append(el('td', 'legend-word', sign), el('td', null, means));
      t.append(tr);
    }
    return t;
  }

  window.Legend = { mount, words, sub: (t) => el('div', 'legend-sub', t) };
})();
