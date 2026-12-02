import { html, signal, each } from '@hidemikimura/vanji';

const A = ['pretty', 'large', 'big', 'small', 'tall', 'short', 'long', 'plain', 'quaint', 'clean', 'elegant', 'odd'];
const C = ['red', 'yellow', 'blue', 'green', 'pink', 'brown', 'purple', 'white', 'black', 'orange'];
const N = ['table', 'chair', 'house', 'desk', 'car', 'pony', 'cookie', 'sandwich', 'burger', 'pizza', 'mouse'];
const pick = list => list[Math.floor(Math.random() * list.length)];
let nextId = 1;
const build = n => Array.from({ length: n }, () => ({ id: nextId++, label: `${pick(A)} ${pick(C)} ${pick(N)}` }));

export const Table = () => {
  const rows = signal([]);
  const selected = signal(0);
  const took = signal('');

  // run an operation and show how long the JavaScript took (updates are synchronous)
  const time = (name, fn) => () => {
    const t0 = performance.now();
    fn();
    took.set(`${name}: ${(performance.now() - t0).toFixed(1)} ms`);
  };
  const ops = [
    ['Create 1,000', () => rows.set(build(1000))],
    ['Create 10,000', () => rows.set(build(10000))],
    ['Append 1,000', () => rows.update(l => l.concat(build(1000)))],
    ['Update every 10th', () => rows.update(l => { const c = l.slice(); for (let i = 0; i < c.length; i += 10) c[i] = { ...c[i], label: c[i].label + ' !!!' }; return c; })],
    ['Swap rows', () => rows.update(l => { if (l.length < 999) return l; const c = l.slice(); [c[1], c[998]] = [c[998], c[1]]; return c; })],
    ['Clear', () => rows.set([])],
  ];

  return html`<div class="table-demo">
    <p class="ops">${ops.map(([name, fn]) => html`<button @click=${time(name, fn)}>${name}</button>`)}</p>
    <p class="took" aria-live="polite"><span>${took() || 'Click a button.'}</span> <span>${rows().length.toLocaleString()} rows</span></p>
    <div class="table-scroll">
      <table><tbody>${each(rows(), r => html`
        <tr class=${selected() === r.id ? 'selected' : ''}>
          <td class="id">${r.id}</td>
          <td><a href="#" @click=${e => { e.preventDefault(); selected.set(r.id); }}>${r.label}</a></td>
          <td><button class="remove" @click=${() => rows.update(l => l.filter(x => x !== r))} aria-label="Remove">×</button></td>
        </tr>`, { key: 'id' })}</tbody></table>
    </div>
  </div>`;
};
