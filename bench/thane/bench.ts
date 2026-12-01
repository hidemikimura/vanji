// thane 0.2.0 implementation, written like thane's own js-framework-benchmark app at that release
// (github.com/timlouw/thane, example-apps/benchmark at commit a117046): plain row objects, repeat()
// keyed by id, immutable updates, closures for the handlers. State lives in module-level signals so the
// harness can drive it from outside the component; signal writes notify synchronously.
import { defineComponent, signal } from 'thane'; // html and repeat are globals in 0.2.0
import { label, newId, install } from '../src/common.js';

interface Row {
  id: number;
  label: string;
}

const rows = signal<Row[]>([]);
const selected = signal<number>(0);
const build = (n: number): Row[] => Array.from({ length: n }, () => ({ id: newId(), label: label() }));
const remove = (id: number) => rows(rows().filter(r => r.id !== id));

export const BenchApp = defineComponent('bench-app', () => {
  return {
    template: html`
    <table>
      <tbody>
        ${repeat(
          rows(),
          row => html`
            <tr class=${selected() === row.id ? 'danger' : ''}>
              <td class="col-md-1">${row.id}</td>
              <td class="col-md-4"><a @click=${() => selected(row.id)}>${row.label}</a></td>
              <td class="col-md-1"><a @click=${() => remove(row.id)}>x</a></td>
              <td class="col-md-6"></td>
            </tr>
          `,
          null,
          row => row.id,
        )}
      </tbody>
    </table>
  `,
  };
});

install({
  run: (n: number) => rows(build(n)),
  add: (n: number) => rows([...rows(), ...build(n)]),
  update: () => {
    const next = rows().slice();
    for (let i = 0; i < next.length; i += 10) next[i] = { ...next[i]!, label: next[i]!.label + ' !!!' };
    rows(next);
  },
  select: (i: number) => selected(rows()[i]!.id),
  swap: () => {
    const next = rows().slice();
    const a = next[1]!;
    next[1] = next[998]!;
    next[998] = a;
    rows(next);
  },
  remove: (i: number) => rows(rows().filter((_, k) => k !== i)),
  clear: () => rows([]),
});
