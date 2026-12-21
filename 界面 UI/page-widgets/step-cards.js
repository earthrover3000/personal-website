// step-cards.js — THE shelf's step cards: a list of steps walked one card
// at a time, large, the controls at its foot (user decision 2026-12-11:
// "SSOT the design" of the Setup Companion's Checklist cards, for 临终规划
// Death Plan's Rehearsal). First callers: 装机助手 Setup Companion's
// Checklist in its Cards layout, and Death Plan's Rehearsal page.
//
// WHAT THE USER SEES. One card fills the window's rest (`fit`): a head
// line (where the step sits, "3 / 9"), the step in large type, scrolling
// inside the card when long, and at the foot ◀ Back, the page's own
// button (✓ Done, Undo …) and Skip ▶. Swipe sideways or press ← / → to
// turn the cards.
//
// HOW TO USE IT. A classic script, so a plain page and a module page alike
// can load it (`<script src>`); it sets `window.StepCards`. Style:
// styles/step-cards.css.
//
//     const key = StepCards.render(host, {
//       items,          // [{key, head, num, uid?, added?, pending,
//                       //   done}] in order; `uid` shows beside `num`
//       at: lastKey,    // the card to show; else the first pending, else
//                       //   the last
//       body: (it) => html string or Node,   // the card's middle
//       primary: (it) => ({ label, primary, onClick }) or null,
//       go: (key) => { remember(key); redraw(); },   // Back, Skip, swipe
//       empty: 'No steps.',                  // shown when items is empty
//     });
//
// `render` returns the key it showed, for the page to keep. `go` is how a
// turn reaches the page: the page keeps the position and redraws, so the
// card shown is always the page's own state. Ticks are the page's: a step
// marked `done` reads "✓ Done" under its text.
(() => {
  let cur = null;           // the last render: { host, o, keys, at }

  const node = (tag, cls, text) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  };
  const button = (label, cls, onClick, disabled) => {
    const b = node('button', 'card-btn' + (cls ? ' ' + cls : ''), label);
    b.type = 'button';
    b.disabled = !!disabled;
    b.addEventListener('click', onClick);
    return b;
  };
  const live = () => cur && cur.host.isConnected
    && cur.host.querySelector('.step-card')
    && cur.host.offsetParent !== null;

  function turn(d) {
    if (!live()) return;
    const to = Math.min(cur.keys.length - 1, Math.max(0, cur.at + d));
    if (to !== cur.at) cur.o.go(cur.keys[to]);
  }

  // THE CARD IS THE WINDOW'S REST (user decision 2026-11-30, Setup
  // Companion: "the card should fit in the same page without scrolling …
  // if need to scroll, scroll inside the card"): from its top on the page
  // down to the window's bottom edge (the body's own bottom padding,
  // base.css --edge-y); a long step scrolls inside its middle, the head
  // and the buttons staying put.
  function fit() {
    const c = live() ? cur.host.querySelector('.step-card') : null;
    if (!c) return;
    const edge = parseFloat(getComputedStyle(document.body).paddingBottom)
      || 0;
    const top = c.getBoundingClientRect().top + window.scrollY;
    c.style.height = Math.max(280, window.innerHeight - top - edge) + 'px';
    // Whatever the page still adds below the card comes off it too: no
    // page scroll at all.
    const over = document.documentElement.scrollHeight - window.innerHeight;
    if (over > 0) {
      c.style.height = Math.max(280, c.offsetHeight - over) + 'px';
    }
  }

  function render(host, o) {
    const items = o.items || [];
    host.replaceChildren();
    if (!items.length) {
      host.appendChild(node('p', 'step-cards-empty', o.empty || 'No steps.'));
      cur = null;
      return null;
    }
    let at = items.findIndex((it) => it.key === o.at);
    if (at < 0) at = items.findIndex((it) => it.pending);
    if (at < 0) at = items.length - 1;
    const it = items[at];
    cur = { host, o, keys: items.map((x) => x.key), at };

    const card = node('div', 'step-card');
    const head = node('div', 'card-head');
    head.append(node('span', null, it.head || ''),
                node('span', null, (at + 1) + ' / ' + items.length));
    const main = node('div', 'card-main');
    if (it.num) {
      const num = main.appendChild(node('div', 'card-num', it.num));
      // An item's uuid, when it has one: its short form beside the
      // number, by the plan entries' label (entry-ids.js).
      if (it.uid && window.EntryIds) {
        num.appendChild(window.EntryIds.idLabel(it.uid, 'uid',
                                                it.added || ''));
      }
    }
    const body = o.body ? o.body(it) : null;
    if (typeof body === 'string') main.insertAdjacentHTML('beforeend', body);
    else if (body) main.appendChild(body);
    if (it.done) main.appendChild(node('div', 'card-done', '✓ Done'));
    const nav = node('div', 'card-nav');
    nav.appendChild(button('◀ Back', '', () => turn(-1), at === 0));
    const p = o.primary ? o.primary(it) : null;
    if (p) {
      nav.appendChild(button(p.label, p.primary ? 'primary' : '',
                             p.onClick));
    }
    nav.appendChild(button('Skip ▶', '', () => turn(1),
                           at === items.length - 1));
    card.append(head, main, nav);
    host.appendChild(card);
    window.scrollTo(0, 0);
    fit();
    return it.key;
  }

  // Swipe and the arrow keys turn the cards, whichever page drew them.
  let x0 = null;
  let y0 = null;
  document.addEventListener('touchstart', (e) => {
    if (!e.target.closest || !e.target.closest('.step-card')) {
      x0 = null;
      return;
    }
    x0 = e.touches[0].clientX;
    y0 = e.touches[0].clientY;
  }, { passive: true });
  document.addEventListener('touchend', (e) => {
    if (x0 === null) return;
    const dx = e.changedTouches[0].clientX - x0;
    const dy = e.changedTouches[0].clientY - y0;
    x0 = null;
    if (Math.abs(dx) > 60 && Math.abs(dx) > 2 * Math.abs(dy)) {
      turn(dx < 0 ? 1 : -1);
    }
  }, { passive: true });
  document.addEventListener('keydown', (e) => {
    if (!live()) return;
    if (e.target.closest
        && e.target.closest('input, textarea, select, [contenteditable]')) {
      return;
    }
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    if (e.key === 'ArrowRight') { turn(1); e.preventDefault(); }
    else if (e.key === 'ArrowLeft') { turn(-1); e.preventDefault(); }
  });
  window.addEventListener('resize', fit);

  window.StepCards = { render, fit };
})();
