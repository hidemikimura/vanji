import test from 'node:test';
import assert from 'node:assert/strict';
import { load, host, tick } from './helper.js';

const HEAD = `import { html, signal, computed, effect, each, when, mount, onMount } from '@hidemikimura/vanji';
import { context, provide, inject } from '@hidemikimura/vanji/app';
export const Name = context('Name');
export const Show = () => { const n = inject(Name); return html\`<i>\${typeof n === 'function' ? n() : n}</i>\`; };
`;
const text = el => el.textContent.replace(/\s+/g, ' ').trim();

test('siblings do not see each other, inner providers win, two mounts are apart', async () => {
  const { App, mount } = await load(HEAD + `export { mount };
    export const App = name => () => html\`<main>\${provide(Name, name, () => html\`<div>\${Show()}\${provide(Name, 'inner', () => Show())}\${Show()}</div>\`)}\${provide(Name, 'other', () => Show())}</main>\`;`);
  const a = host(), b = host();
  mount(App('A'), a);
  mount(App('B'), b);
  assert.equal(text(a), 'AinnerAother');
  assert.equal(text(b), 'BinnerBother');
});

test('reaches children created later: when, each (fast and generic), computed, root holes, returned functions', async () => {
  const m = await load(HEAD + `
    export const open = signal(false), items = signal([1]);
    const Row = n => html\`<b>\${n}\${Show()}</b>\`;
    const Root = () => html\`\${Show()}\${when(open(), Show())}\`;
    const Fn = () => () => (open() ? Show() : 'closed');
    const Derived = () => { const c = computed(() => open() && inject(Name)); return html\`<u>\${c()}</u>\`; };
    const Body = () => html\`<div>\${when(open(), Show())}<p>\${each(items(), i => html\`<b>\${i}\${Show()}</b>\`)}</p><p>\${each(items(), Row)}</p>\${Root()}\${Fn()}\${Derived()}</div>\`;
    export const App = () => html\`<main>\${provide(Name, 'N', () => Body())}</main>\`;`);
  const el = host();
  (await import('../src/index.js')).mount(m.App, el);
  assert.equal(text(el), '1N1NNclosed');
  m.open.set(true);
  m.items.set([1, 2]);
  assert.equal(text(el), 'N1N2N1N2NNNNN');
});

test('a provided signal updates in place; a value read in the hole creates the children again', async () => {
  const m = await load(HEAD + `
    export const s = signal('a'); export const made = { n: 0 };
    const Child = () => { made.n++; return Show(); };
    export const Live = () => html\`<main>\${provide(Name, s, () => Child())}</main>\`;
    export const Reset = () => html\`<main>\${provide(Name, s(), () => Child())}</main>\`;`);
  const { mount } = await import('../src/index.js');
  const el = host(), un = mount(m.Live, el);
  m.s.set('b');
  assert.deepEqual([text(el), m.made.n], ['b', 1]);
  un();
  mount(m.Reset, el);
  m.s.set('c');
  assert.deepEqual([text(el), m.made.n], ['c', 3]);
});

test('an argument read inside the children function follows, like in a plain hole', async () => {
  const m = await load(HEAD + `
    export const id = signal(1), inside = signal(0); export const made = { n: 0 };
    const Child = n => { made.n++; inside(); return html\`<i>\${n}</i>\`; };
    export const App = () => html\`<main>\${provide(Name, 'x', () => Child(id()))}</main>\`;`);
  const el = host();
  (await import('../src/index.js')).mount(m.App, el);
  m.id.set(2);
  assert.deepEqual([text(el), m.made.n], ['2', 2]);
  m.inside.set(1); // the component body is not tracked
  assert.equal(m.made.n, 2);
});

test('missing provider: an error with the name, or the default (also undefined)', async () => {
  const { context, provide, inject } = await import('../src/app.js');
  const { root } = await import('../src/index.js');
  assert.throws(() => root(() => inject(context('Tenant'))), /no provide\(Tenant/);
  assert.equal(root(() => inject(context('Theme', 'light'))), 'light');
  assert.equal(root(() => inject(context('Opt', undefined))), undefined);
  const C = context('C', 1);
  assert.equal(root(() => provide(C, undefined, () => (assert.equal(inject(C), undefined), 'x')))[0].data, 'x');
});

test('outside of creation it throws instead of using someone else\'s value', async () => {
  const { context, provide, inject } = await import('../src/app.js');
  const { root } = await import('../src/index.js');
  const C = context('C', 'default');
  assert.throws(() => inject(C), /after an await, in an event handler/);
  assert.throws(() => provide(C, 1, () => ''), /mount\(\(\) => provide/);
  assert.throws(() => root(() => provide(C, 1, 'x')), /pass a function/);
  const later = await root(() => provide(C, 1, () => {
    const early = inject(C);
    const p = (async () => { await null; return [early, (() => { try { return inject(C); } catch { return 'threw'; } })()]; })();
    p.nodeType = 1; // carried through as if it were a node
    return p;
  }))[0];
  assert.deepEqual(later, [1, 'threw']);
});

test('the value is let go when the provider is removed', async () => {
  const { context, provide } = await import('../src/app.js');
  const { root } = await import('../src/index.js');
  const { currentOwner } = await import('../src/signals.js');
  const C = context('C');
  let dispose, n;
  root(d => { dispose = d; provide(C, { big: 1 }, () => ((n = currentOwner()), '')); });
  assert.ok(n.b);
  dispose();
  assert.deepEqual([n.a, n.b, n.x], [null, null, true]);
});
