// Click-to-sort for every `.tbl` table. Sorting only reorders the rendered rows;
// portfolio state is never touched and the choice is not persisted.

// "12", "€12.50 (max)", "~0.1234", "+2.3%", "98.10 EUR"
const NUMBER = /^[~€+]*(-?\d+(?:\.\d+)?)\s*(?:%|[A-Z]{3})?(?:\s*\((?:max|min)\))?$/;

function cellValue(cell) {
  const input = cell.querySelector('input');
  if (input?.type === 'checkbox') return input.checked ? 1 : 0;

  // the drift bar has no text; its width stands for the size of the drift
  const bar = cell.querySelector('.bf');
  if (bar) return parseFloat(bar.style.width);

  // first element only, so the category under an asset name is ignored
  const text = (input ? input.value : (cell.firstElementChild ?? cell).textContent).trim();
  if (text === '' || text === '—') return null;
  const match = text.match(NUMBER);
  return match ? Number(match[1]) : text;
}

function compare(a, b) {
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  return String(a).localeCompare(String(b), 'de', { numeric: true });
}

function makeSortable(table) {
  const body = table.tBodies[0];
  const headers = [...table.tHead.rows[0].cells];
  let column = null;
  let direction = null; // 'ascending' | 'descending' | null (original order)
  let original = [];

  function apply() {
    const rows = [...original];
    if (direction) {
      const sign = direction === 'ascending' ? 1 : -1;
      const keys = new Map(rows.map(row => [row, cellValue(row.cells[column])]));
      rows.sort((x, y) => {
        const a = keys.get(x);
        const b = keys.get(y);
        // empty cells stay at the bottom in both directions
        if (a === null || b === null) return (a === null) - (b === null);
        return sign * compare(a, b);
      });
    }
    body.append(...rows);
    observer.takeRecords(); // our own reordering is not a re-render
    headers.forEach((th, i) => {
      if (i === column && direction) th.setAttribute('aria-sort', direction);
      else th.removeAttribute('aria-sort');
    });
  }

  // the pages rebuild their rows via innerHTML; re-apply the sort afterwards
  const observer = new MutationObserver(() => {
    original = [...body.rows];
    apply();
  });
  observer.observe(body, { childList: true });
  original = [...body.rows];

  headers.forEach((th, i) => {
    if (!th.textContent.trim()) return;
    th.classList.add('sortable');
    th.tabIndex = 0;

    const toggle = () => {
      if (column !== i || !direction) direction = 'ascending';
      else direction = direction === 'ascending' ? 'descending' : null;
      column = i;
      apply();
    };
    th.addEventListener('click', toggle);
    th.addEventListener('keydown', ev => {
      if (ev.key !== 'Enter' && ev.key !== ' ') return;
      ev.preventDefault();
      toggle();
    });
  });
}

export function initTableSort() {
  document.querySelectorAll('table.tbl').forEach(makeSortable);
}
