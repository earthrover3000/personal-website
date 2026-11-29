// label-lines.js — a Todoist description's lines as the Planning Room
// pages show them: a line shaped `目的地：London, GBR` / `Place: …` (a short
// label, then a colon) as a label beside its value, so the details line up
// in one grid; any other line as a plain line, in its own place.
//
// One reader for every page that shows a project's description details:
// Gatherings (地点, 时间 …) and Visits (目的地, user decision 2026-11-28).
// A URL's `https:` is not a label.
//
// The look is said here too, once, and put on the page on first use.
//
//   import { labelLines } from '…/page-widgets/label-lines.js';
//   box.append(...labelLines(lines));

export const LABEL_LINE = /^\s*([^:：]{1,12})[:：]\s*(.+)$/;

const CSS = `
dl.label-lines { display: grid; grid-template-columns: max-content 1fr;
  gap: 0.2rem 0.9rem; margin: 0.3rem 0 0.4rem; }
dl.label-lines dt { color: var(--muted); }
dl.label-lines dd { margin: 0; }
p.label-line { margin: 0.15rem 0; }
`;

let styled = false;
function style() {
  if (styled || typeof document === 'undefined') return;
  styled = true;
  const s = document.createElement('style');
  s.textContent = CSS;
  document.head.appendChild(s);
}

// [node] for `lines` (strings; blanks skipped): the label/value pairs in
// one <dl>, first, then the other lines as <p>s.
export function labelLines(lines) {
  style();
  const dl = document.createElement('dl');
  dl.className = 'label-lines';
  const plain = [];
  (lines || []).map((s) => String(s).trim()).filter(Boolean).forEach((line) => {
    const m = line.match(LABEL_LINE);
    if (m && !/^https?$/i.test(m[1])) {
      const dt = document.createElement('dt');
      dt.textContent = m[1].trim();
      const dd = document.createElement('dd');
      dd.textContent = m[2].trim();
      dl.append(dt, dd);
    } else {
      const p = document.createElement('p');
      p.className = 'label-line';
      p.textContent = line;
      plain.push(p);
    }
  });
  return (dl.children.length ? [dl] : []).concat(plain);
}
