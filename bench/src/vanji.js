import { html, signal, each, mount } from '@hidemikimura/vanji';
import { label, newId, install } from './common.js';

// Rows are plain objects updated immutably (a replaced row object updates its <tr> in place).
const rows = signal([]);
const selected = signal(0);
const build = n => Array.from({ length: n }, () => ({ id: newId(), label: label() }));
const remove = row => rows.update(l => l.filter(x => x !== row));

mount(
  () => html`<table><tbody>${each(rows(), row => html`
    <tr class=${selected() === row.id ? 'danger' : ''}>
      <td class="col-md-1">${row.id}</td>
      <td class="col-md-4"><a @click=${() => selected.set(row.id)}>${row.label}</a></td>
      <td class="col-md-1"><a @click=${() => remove(row)}>x</a></td>
      <td class="col-md-6"></td>
    </tr>`, { key: 'id' })}</tbody></table>`,
  document.getElementById('app')
);

install({
  run: n => rows.set(build(n)),
  add: n => rows.update(l => l.concat(build(n))),
  update: () =>
    rows.update(l => {
      const c = l.slice();
      for (let i = 0; i < c.length; i += 10) c[i] = { ...c[i], label: c[i].label + ' !!!' };
      return c;
    }),
  select: i => selected.set(rows()[i].id),
  swap: () => rows.update(l => { const c = l.slice(); [c[1], c[998]] = [c[998], c[1]]; return c; }),
  remove: i => rows.update(l => l.filter((_, k) => k !== i)),
  clear: () => rows.set([]),
});
