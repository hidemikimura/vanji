// Hand-written DOM code: the practical lower bound for these operations.
// Uses one delegated click listener on <tbody> (the usual vanilla idiom) and keeps a row -> <tr> list.
import { label, newId, install } from './common.js';

document.getElementById('app').innerHTML = '<table><tbody></tbody></table>';
const tbody = document.querySelector('tbody');
const template = document.createElement('template');
template.innerHTML =
  '<tr><td class="col-md-1"></td><td class="col-md-4"><a data-a="select"></a></td><td class="col-md-1"><a data-a="remove">x</a></td><td class="col-md-6"></td></tr>';
const proto = template.content.firstChild;

let rows = [];        // { id, label, tr, text }
let selected = null;  // the selected row object

const create = () => {
  const tr = proto.cloneNode(true);
  const td = tr.firstChild;
  const id = newId(), l = label();
  td.textContent = id;
  const text = document.createTextNode(l);
  td.nextSibling.firstChild.appendChild(text);
  const row = { id, label: l, tr, text };
  tr.row = row;
  return row;
};
const append = n => {
  for (let i = 0; i < n; i++) {
    const row = create();
    rows.push(row);
    tbody.appendChild(row.tr);
  }
};
const select = row => {
  if (selected) selected.tr.className = '';
  selected = row;
  if (row) row.tr.className = 'danger';
};
const removeRow = row => {
  rows.splice(rows.indexOf(row), 1);
  row.tr.remove();
  if (selected === row) selected = null;
};

tbody.addEventListener('click', e => {
  const a = e.target.closest('a');
  if (!a) return;
  const row = a.closest('tr').row;
  if (a.dataset.a === 'select') select(row);
  else removeRow(row);
});

install({
  run: n => { tbody.textContent = ''; rows = []; selected = null; append(n); },
  add: n => append(n),
  update: () => { for (let i = 0; i < rows.length; i += 10) rows[i].text.data = rows[i].label += ' !!!'; },
  select: i => select(rows[i]),
  swap: () => {
    const a = rows[1], b = rows[998];
    rows[1] = b; rows[998] = a;
    const afterB = b.tr.nextSibling;
    tbody.insertBefore(b.tr, a.tr);
    tbody.insertBefore(a.tr, afterB);
  },
  remove: i => removeRow(rows[i]),
  clear: () => { tbody.textContent = ''; rows = []; selected = null; },
});
