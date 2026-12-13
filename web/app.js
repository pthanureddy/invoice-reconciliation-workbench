const find = selector => document.querySelector(selector);
const statusLine = find('[role=status]');
function table(target, headings, rows) {
  const grid = document.createElement('table');
  for (const [index, fields] of [headings, ...rows].entries()) {
    const tr = grid.insertRow();
    for (const field of fields) {
      const cell = document.createElement(index ? 'td' : 'th');
      cell.textContent = field;
      tr.append(cell);
    }
  }
  find(target).replaceChildren(grid);
}
async function request(path, options) {
  const response = await fetch(path, options);
  const data = await response.json();
  if (!response.ok) throw new Error(data.error);
  return data;
}
async function refresh() {
  const rows = await request('/report');
  if (!rows.length) return find('#totals').textContent = 'No invoices saved yet.';
  table('#totals', ['Market','Invoices','Flagged','Expected','Declared','Absolute difference'],
    rows.map(r => [r.market,r.invoices,r.exceptions,r.expected,r.declared,r.discrepancy]));
}
find('button').onclick = async () => {
  find('#results').replaceChildren();
  find('button').disabled = true;
  try {
    const rows = await request('/import', {method:'POST', headers:{'Content-Type':'application/json'}, body:find('#batch').value});
    table('#results', ['Supplier / invoice','Expected','Difference','Import','Review'],
      rows.map(r => [r.supplier + ' / ' + r.number,r.expected,r.delta,r.replay ? 'Replay' : 'New',r.issues.join(', ') || 'OK']));
    statusLine.textContent = 'Processed ' + rows.length + ' invoices.';
    await refresh();
  } catch (error) {
    statusLine.textContent = error.message;
  } finally {
    find('button').disabled = false;
  }
};
refresh().catch(error => statusLine.textContent = error.message);
