import { createSignal, createSelector, batch, For } from 'solid-js';
import { render } from 'solid-js/web';
import { label, newId, install } from './common.js';

const [rows, setRows] = createSignal([]);
const [selected, setSelected] = createSignal(0);
const isSelected = createSelector(selected);
const build = n =>
  Array.from({ length: n }, () => {
    const [text, setText] = createSignal(label());
    return { id: newId(), label: text, setLabel: setText };
  });

const App = () => (
  <table>
    <tbody>
      <For each={rows()}>
        {r => (
          <tr class={isSelected(r.id) ? 'danger' : ''}>
            <td class="col-md-1" textContent={r.id} />
            <td class="col-md-4">
              <a onClick={() => setSelected(r.id)} textContent={r.label()} />
            </td>
            <td class="col-md-1">
              <a onClick={() => setRows(l => l.filter(x => x !== r))}>x</a>
            </td>
            <td class="col-md-6" />
          </tr>
        )}
      </For>
    </tbody>
  </table>
);

render(App, document.getElementById('app'));

install({
  run: n => setRows(build(n)),
  add: n => setRows(l => l.concat(build(n))),
  update: () => batch(() => { const l = rows(); for (let i = 0; i < l.length; i += 10) l[i].setLabel(s => s + ' !!!'); }),
  select: i => setSelected(rows()[i].id),
  swap: () => setRows(l => { const c = l.slice(); [c[1], c[998]] = [c[998], c[1]]; return c; }),
  remove: i => setRows(l => l.filter((_, k) => k !== i)),
  clear: () => setRows([]),
});
