import { html, render } from 'lit-html';
import { repeat } from 'lit-html/directives/repeat.js';
import { label, newId, install } from './common.js';

let rows = [];
let selected = 0;
const build = n => Array.from({ length: n }, () => ({ id: newId(), label: label() }));
const app = document.getElementById('app');

const Row = r => html`
  <tr class=${selected === r.id ? 'danger' : ''}>
    <td class="col-md-1">${r.id}</td>
    <td class="col-md-4"><a @click=${() => { selected = r.id; update(); }}>${r.label}</a></td>
    <td class="col-md-1"><a @click=${() => { rows = rows.filter(x => x !== r); update(); }}>x</a></td>
    <td class="col-md-6"></td>
  </tr>`;

const update = () => render(html`<table><tbody>${repeat(rows, r => r.id, Row)}</tbody></table>`, app);
update();

install({
  run: n => { rows = build(n); update(); },
  add: n => { rows = rows.concat(build(n)); update(); },
  update: () => { rows = rows.slice(); for (let i = 0; i < rows.length; i += 10) rows[i] = { ...rows[i], label: rows[i].label + ' !!!' }; update(); },
  select: i => { selected = rows[i].id; update(); },
  swap: () => { const c = rows.slice(); [c[1], c[998]] = [c[998], c[1]]; rows = c; update(); },
  remove: i => { rows = rows.filter((_, k) => k !== i); update(); },
  clear: () => { rows = []; update(); },
});
