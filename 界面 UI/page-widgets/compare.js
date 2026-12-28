// The side-by-side table's folding rows (source_stats.compare): the arrow
// by a row's label opens or shuts the `row-more` rows right under it. Loaded
// right after the table.
(() => {
  const table = document.currentScript.previousElementSibling;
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
})();
