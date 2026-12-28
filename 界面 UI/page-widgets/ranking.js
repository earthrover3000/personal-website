// ranking — the scope pills over a ranked table (source_stats.ranking): the
// rows of the scopes picked, numbered among themselves, and the hint when
// none is. A classic script placed right after its table, so the picks kept
// from before are on it before it is first seen.
(() => {
  const root = document.currentScript.previousElementSibling;
  const group = root.querySelector('[role="group"]');
  const hint = root.querySelector('.empty-hint');
  const KEY = `ranking:${location.pathname}:${group.id}`;
  const pills = [...group.querySelectorAll('input')];
  // In rank order, as built, whatever the table is sorted by later.
  const rows = [...root.querySelectorAll('tbody tr')]
    .map((row) => ({ row, on: row.dataset.scopes.split(' ') }));
  const picked = () => pills.filter((p) => p.checked).map((p) => p.value);
  const show = () => {
    const scopes = picked();
    let place = 0;
    for (const { row, on } of rows) {
      row.hidden = !scopes.some((s) => on.includes(s));
      row.cells[0].textContent = row.hidden ? '' : ++place;
    }
    hint.hidden = scopes.length > 0;
  };
  let kept = null;
  try { kept = JSON.parse(sessionStorage.getItem(KEY)); }
  catch (e) { /* storage off, or nothing kept */ }
  // None picked is a choice too: the headings, and the hint.
  if (Array.isArray(kept)) {
    pills.forEach((p) => { p.checked = kept.includes(p.value); });
    show();
  }
  const whole = (p) => p.dataset.whole !== undefined;
  group.addEventListener('change', (ev) => {
    // The scope of every row holds the others, so they turn each other off.
    if (ev.target.checked) {
      pills.forEach((p) => {
        if (whole(p) !== whole(ev.target)) p.checked = false;
      });
    }
    try { sessionStorage.setItem(KEY, JSON.stringify(picked())); }
    catch (e) { /* storage off: not kept */ }
    show();
  });
})();
