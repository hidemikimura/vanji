import test from 'node:test';
import assert from 'node:assert/strict';
import { load, host } from './helper.js';
import { mount } from '../src/index.js';

const H = `import { html, signal, each, when, onCleanup } from '@hidemikimura/vanji';\n`;

test('a template whose root has holes returns an array of nodes and parts', async () => {
  const m = await load(H + `
    export const t = signal('A');
    export const view = html\`\${t()}<p>body</p>x\${'!'}y\`;`);
  assert.ok(Array.isArray(m.view));
  const el = host();
  mount(() => m.view, el);
  assert.equal(el.innerHTML, 'A<p>body</p>x!y');
  m.t.set('B');
  assert.equal(el.innerHTML, 'B<p>body</p>x!y');
});

test('root holes inside a parent hole: growing, shrinking and removing leave no stray nodes', async () => {
  const m = await load(H + `
    export const items = signal(['a']), show = signal(true);
    const Part = () => html\`<i>[</i>\${items().map(x => html\`<b>\${x}</b>\`)}<i>]</i>\`;
    export const el = html\`<div><h1>t</h1>\${show() ? Part() : 'off'}<footer>f</footer></div>\`;`);
  assert.equal(m.el.textContent, 't[a]f');
  m.items.set(['a', 'b', 'c']);
  assert.equal(m.el.textContent, 't[abc]f');
  m.items.set([]);
  assert.equal(m.el.textContent, 't[]f');
  m.items.set(['z']);
  m.show.set(false);
  assert.equal(m.el.innerHTML, '<h1>t</h1>off<!----><footer>f</footer>');
});

test('a component at the root is built once; only the hole that changed is rebuilt', async () => {
  const m = await load(H + `
    export const log = [];
    export const n = signal(0);
    const Header = () => { log.push('Header'); return html\`<header>h</header>\`; };
    export const App = () => html\`\${Header()}<main>\${n()}</main>\${n() > 1 ? 'big' : 'small'}\`;`);
  const el = host();
  mount(m.App, el);
  const header = el.firstChild;
  m.n.set(1);
  m.n.set(2);
  assert.equal(el.textContent, 'h2big');
  assert.equal(el.firstChild, header);
  assert.deepEqual(m.log, ['Header']);
});

test('each() and when() directly at the root, and rows whose root has holes', async () => {
  const m = await load(H + `
    export const rows = signal([{ id: 1, n: 'a' }, { id: 2, n: 'b' }]);
    export const on = signal(true);
    export const log = [];
    export const list = html\`\${each(rows(), r => html\`<b>\${r.n}</b>\`, { key: 'id' })}<hr />\`;
    export const cond = html\`\${when(on(), html\`<p>yes</p>\`, 'no')}\`;
    export const rowsWithRootHoles = html\`<div>\${each(rows(), r => { onCleanup(() => log.push('bye ' + r.id)); return html\`\${r.n}:<i>\${r.id}</i>;\`; }, { key: 'id' })}</div>\`;`);
  const a = host(), b = host();
  mount(() => m.list, a);
  mount(() => m.cond, b);
  assert.equal(a.textContent, 'ab');
  assert.equal(m.rowsWithRootHoles.textContent, 'a:1;b:2;');
  m.rows.update(l => [l[1], { id: 3, n: 'c' }]);
  assert.equal(a.textContent, 'bc');
  assert.equal(a.lastChild.tagName, 'HR');
  assert.equal(m.rowsWithRootHoles.textContent, 'b:2;c:3;');
  assert.deepEqual(m.log, ['bye 1']);
  assert.equal(b.textContent, 'yes');
  m.on.set(false);
  assert.equal(b.textContent, 'no');
});
