// The side-by-side table's folding rows (source_stats.compare): the arrow
// by a row's label opens or shuts the `row-more` rows right under it. And
// its dropdowns: one in a column's head fills the column with the cells of
// the option picked, from the JSON between the table and this script.
// Loaded right after them.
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
