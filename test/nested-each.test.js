// each() inside each(): a row reads its own item / index and those of every row around it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { load, host } from './helper.js';
import { mount } from '../src/index.js';

const H = `import { html, signal, each } from '@hidemikimura/vanji';
  export const wide = false;
  export const rows = signal([{ id: 1, n: 'A' }, { id: 2, n: 'B' }]);
  export const cols = signal([{ k: 1, v: 'x' }, { k: 2, v: 'y' }]);\n`;

const show = async (code, { mayRecreate = false } = {}) => {
  const m = await load(H + code);
  const el = host();
  mount(m.App, el);
  if (!mayRecreate) assert.deepEqual(m.warnings, []);
  const cells = () => [...el.querySelectorAll('td')].map(td => td.textContent);
  return { m, el, cells };
};

const CELL = "html`<td>${i}${row.n}/${j}${col.v}</td>`";
const INNER = {
  direct: `each(cols(), (col, j) => ${CELL}, { key: 'k' })`,
  ternary: `each(cols(), (col, j) => wide ? html\`<th>\${row.n}</th>\` : ${CELL}, { key: 'k' })`,
};
const OUTER = {
  direct: inner => `each(rows(), (row, i) => html\`<tr>\${${inner}}</tr>\`, { key: 'id' })`,
  ternary: inner => `each(rows(), (row, i) => wide ? html\`<tr></tr>\` : html\`<tr>\${${inner}}</tr>\`, { key: 'id' })`,
};

for (const outer of Object.keys(OUTER))
  for (const inner of Object.keys(INNER))
    test(`outer row ${outer}, inner row ${inner}: items and indexes of both rows, also after updates`, async () => {
      const { m, el, cells } = await show(
        `export const App = () => html\`<table><tbody>\${${OUTER[outer](INNER[inner])}}</tbody></table>\`;`
      );
      assert.deepEqual(cells(), ['0A/0x', '0A/1y', '1B/0x', '1B/1y']);
      const [trA, trB] = el.querySelectorAll('tr');
      const td = trA.firstElementChild;

      // only an outer item is replaced
      m.rows.update(l => l.map(r => (r.id === 1 ? { ...r, n: 'A2' } : r)));
      assert.deepEqual(cells(), ['0A2/0x', '0A2/1y', '1B/0x', '1B/1y']);
      // only an inner item is replaced
      m.cols.update(l => l.map(c => (c.k === 2 ? { ...c, v: 'y2' } : c)));
      assert.deepEqual(cells(), ['0A2/0x', '0A2/1y2', '1B/0x', '1B/1y2']);

      // both lists are reordered
      m.rows.update(l => [l[1], l[0]]);
      assert.deepEqual(cells(), ['0B/0x', '0B/1y2', '1A2/0x', '1A2/1y2']);
      m.cols.update(l => [l[1], l[0]]);
      assert.deepEqual(cells(), ['0B/0y2', '0B/1x', '1A2/0y2', '1A2/1x']);

      // an outer and an inner row in front
      m.rows.update(l => [{ id: 3, n: 'C' }, ...l]);
      m.cols.update(l => [{ k: 3, v: 'z' }, ...l]);
      assert.deepEqual(cells(), ['0C/0z', '0C/1y2', '0C/2x', '1B/0z', '1B/1y2', '1B/2x', '2A2/0z', '2A2/1y2', '2A2/2x']);

      // rows whose key stays keep their DOM
      assert.deepEqual([...el.querySelectorAll('tr')].slice(1), [trB, trA]);
      assert.equal(trA.lastElementChild, td);
    });

test('three levels: the innermost row reads all three items and indexes', async () => {
  const { m, cells } = await show(`
    export const subs = signal([{ s: 1, t: 'p' }, { s: 2, t: 'q' }]);
    export const App = () => html\`<table>\${each(rows(), (row, i) => wide ? html\`<tr></tr>\` : html\`<tbody>\${
      each(cols(), (col, j) => wide ? html\`<tr></tr>\` : html\`<tr>\${
        each(subs(), (sub, k) => wide ? html\`<th></th>\` : html\`<td>\${i}\${row.n}/\${j}\${col.v}/\${k}\${sub.t}</td>\`, { key: 's' })
      }</tr>\`, { key: 'k' })
    }</tbody>\`, { key: 'id' })}</table>\`;`);
  assert.deepEqual(cells(), ['0A/0x/0p', '0A/0x/1q', '0A/1y/0p', '0A/1y/1q', '1B/0x/0p', '1B/0x/1q', '1B/1y/0p', '1B/1y/1q']);
  m.rows.update(l => [l[1], { ...l[0], n: 'A2' }]);
  m.cols.update(l => [{ ...l[1], v: 'y2' }]);
  m.subs.update(l => [l[1], { ...l[0], t: 'p2' }]);
  assert.deepEqual(cells(), ['0B/0y2/0q', '0B/0y2/1p2', '1A2/0y2/0q', '1A2/0y2/1p2']);
});

test('sibling lists after an inner list, and the inner items taken from the outer row', async () => {
  const { m, cells } = await show(`
    export const groups = signal([{ id: 1, n: 'A', a: [{ k: 1, v: 'x' }], b: [{ k: 1, v: 'y' }] }]);
    export const App = () => html\`<table>\${each(groups(), row => html\`<tr>\${
      each(row.a, c => wide ? html\`<th></th>\` : html\`<td>\${row.n}\${c.v}</td>\`, { key: 'k' })}\${
      each(row.b, c => wide ? html\`<th></th>\` : html\`<td>\${row.n}\${c.v}</td>\`, { key: 'k' })}<td>\${row.n}</td></tr>\`, { key: 'id' })}</table>\`;`);
  assert.deepEqual(cells(), ['Ax', 'Ay', 'A']);
  m.groups.update(l => l.map(g => ({ ...g, n: 'B', b: [{ k: 1, v: 'z' }, { k: 2, v: 'w' }] })));
  assert.deepEqual(cells(), ['Bx', 'Bz', 'Bw', 'B']);
});

test('the same name in both rows is the inner row, as in JavaScript', async () => {
  const { m, cells } = await show(`
    export const App = () => html\`<table>\${each(rows(), (row, i) => html\`<tr>\${
      each(cols(), (row, i) => wide ? html\`<th></th>\` : html\`<td>\${i}\${row.v}</td>\`, { key: 'k' })}</tr>\`, { key: 'id' })}</table>\`;`,
    { mayRecreate: true });
  assert.deepEqual(cells(), ['0x', '1y', '0x', '1y']);
  m.cols.update(l => [{ ...l[1], v: 'y2' }, l[0]]);
  assert.deepEqual(cells(), ['0y2', '1x', '0y2', '1x']);
  m.rows.update(l => l.slice(1));
  assert.deepEqual(cells(), ['0y2', '1x']);
});

for (const [kind, open] of [['direct', ''], ['ternary', 'wide ? html`<th></th>` : ']])
  test(`event handlers of an inner row (${kind}) read the current rows`, async () => {
    const { m, el } = await show(`
      export const log = [];
      export const App = () => html\`<table>\${each(rows(), (row, i) => html\`<tr>\${
        each(cols(), (col, j) => ${open}html\`<td @click=\${() => log.push([i, row.n, j, col.v].join())}>\${col.v}</td>\`, { key: 'k' })}</tr>\`, { key: 'id' })}</table>\`;`);
    const click = n => el.querySelectorAll('td')[n].click();
    click(1);
    click(2);
    m.rows.update(l => [{ ...l[1], n: 'B2' }, l[0]]);
    m.cols.update(l => [l[1], { ...l[0], v: 'x2' }]);
    click(1);
    click(2);
    assert.deepEqual(m.log, ['0,A,1,y', '1,B,0,x', '0,B2,1,x2', '1,A,0,y']);
  });

for (const [kind, open] of [['live', ''], ['created again', 's = s; ']])
  test(`a selection in an inner row by a signal that is the outer row (${kind})`, async () => {
    const outer = open ? `s => { ${open}return LIST; }` : 's => LIST';
    const list = "html`<tr>${each(cols(), c => html`<td class=${s() === c.k ? 'on' : ''} ?hidden=${c.k === s()}>${c.v}</td>`, { key: 'k' })}</tr>`";
    const { m, el } = await show(`
      export const a = signal(1), b = signal(2), sigs = signal([a, b]);
      export const App = () => html\`<table>\${each(sigs(), ${outer.replace('LIST', () => list)})}</table>\`;`, { mayRecreate: true });
    const on = () => [...el.querySelectorAll('td')].map(td => +(td.className === 'on' && td.hidden)).join('');
    assert.equal(on(), '1001');
    m.a.set(2);
    assert.equal(on(), '0101');
    m.cols.update(l => [l[1], l[0]]);
    assert.equal(on(), '1010');
    m.b.set(1);
    assert.equal(on(), '1001');
    m.sigs.update(l => [l[1]]);
    assert.equal(on(), '01');
  });

test('a selection follows the outer row when its item is replaced', async () => {
  const { m, el } = await show(`
    export const a = signal(1), b = signal(2), pick = signal([a]);
    export const App = () => html\`<table>\${each(pick(), s => html\`<tr>\${
      each(cols(), c => html\`<td class=\${s() === c.k ? 'on' : ''}>\${c.v}</td>\`, { key: 'k' })}</tr>\`, { key: () => 0 })}</table>\`;`);
  const on = () => [...el.querySelectorAll('td')].map(td => +(td.className === 'on')).join('');
  const tr = el.querySelector('tr');
  assert.equal(on(), '10');
  m.pick.set([m.b]);
  assert.equal(on(), '01');
  assert.equal(el.querySelector('tr'), tr, 'the outer row is kept');
  m.a.set(2);
  m.b.set(1);
  assert.equal(on(), '10');
});

test('an item that is itself a signal with a key property is not taken for a selection signal', async () => {
  const { m, el } = await show(`
    export const item = Object.assign(signal(1), { k: 1 });
    export const App = () => html\`<table><tbody><tr>\${each([item], c => html\`<td>\${c() === c.k ? 'on' : 'off'}</td>\`, { key: 'k' })}</tr></tbody></table>\`;`);
  assert.equal(el.querySelector('td').textContent, 'on');
  m.item.set(2);
  assert.equal(el.querySelector('td').textContent, 'off');
});
