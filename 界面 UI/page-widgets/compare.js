// The side-by-side table's folding rows (source_stats.compare): the arrow
// by a row's label opens or shuts the `row-more` rows right under it. And
// its dropdowns: one in a column's head fills the column with the cells of
// the option picked, from the JSON between the table and this script.
// Loaded right after them. And the ‹ › over a table that shows only so many
// columns at a time, which moves along them by one.
(() => {
  const before = document.currentScript.previousElementSibling;
  const table = before.closest('table') || before.previousElementSibling;
  const picks = before === table ? {} : JSON.parse(before.textContent);
  table.addEventListener('click', (e) => {
    const button = e.target.closest('.row-fold');
    if (!button) return;
    const open = button.getAttribute('aria-expanded') !== 'true';
    button.setAttribute('aria-expanded', open);
    let row = button.closest('tr').nextElementSibling;
    for (; row?.classList.contains('row-more'); row = row.nextElementSibling) {
      row.hidden = !open;
    }
  });
  const nav = table.previousElementSibling;
  if (nav?.classList.contains('compare-nav')) {
    const phone = matchMedia('(max-width: 640px)');
    const count = table.tHead.rows[0].cells.length - 1;
    const [back, on] = nav.querySelectorAll('.year-step');
    let first = 0;
    const move = (step) => {
      const { wide, phone: few } = nav.dataset;
      const shown = Math.min(count, Number(phone.matches ? few : wide));
      first = Math.min(count - shown, Math.max(0, first + step));
      for (const row of table.rows) {
        // The first cell is the row's label.
        [...row.cells].slice(1).forEach((cell, i) => {
          cell.hidden = i < first || i >= first + shown;
        });
      }
      back.disabled = first === 0;
      on.disabled = first === count - shown;
      nav.querySelector('.year-name').textContent =
        `${first + 1}–${first + shown} of ${count}`;
    };
    nav.addEventListener('click', (e) => {
      const step = Number(e.target.closest('.year-step')?.dataset.step);
      if (step) move(step);
    });
    phone.addEventListener('change', () => move(0));
    move(0);
  }
  // What else a page writes into a cell it does on `document`, after this.
  table.addEventListener('change', (e) => {
    const at = e.target.dataset.column;
    const cells = picks[at]?.[e.target.value];
    cells?.forEach((html, i) => {
      const cell = table.tBodies[0].rows[i].cells[Number(at) + 1];
      cell.className = html === null ? 'cell-before' : '';
      cell.innerHTML = html ?? '';
    });
  });
})();
