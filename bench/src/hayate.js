import { html, signal, selector, each, mount, batch } from 'hayate';
import { label, newId, install } from './common.js';

const rows = signal([]);
const selected = signal(0);
const isSelected = selector(selected);
const build = n => Array.from({ length: n }, () => ({ id: newId(), label: signal(label()) }));

const Row = r => html`
  <tr class=${() => (isSelected(r.id) ? 'danger' : null)}>
    <td class="col-md-1">${r.id}</td>
    <td class="col-md-4"><a @click=${() => selected.set(r.id)}>${r.label}</a></td>
    <td class="col-md-1"><a @click=${() => rows.update(l => l.filter(x => x !== r))}>x</a></td>
    <td class="col-md-6"></td>
  </tr>`;

mount(() => html`<table><tbody>${each(rows, r => r.id, Row)}</tbody></table>`, document.getElementById('app'));

install({
  run: n => rows.set(build(n)),
  add: n => rows.update(l => l.concat(build(n))),
  update: () => batch(() => { const l = rows(); for (let i = 0; i < l.length; i += 10) l[i].label.update(s => s + ' !!!'); }),
  select: i => selected.set(rows()[i].id),
  swap: () => rows.update(l => { const c = l.slice(); [c[1], c[998]] = [c[998], c[1]]; return c; }),
  remove: i => rows.update(l => l.filter((_, k) => k !== i)),
  clear: () => rows.set([]),
});
