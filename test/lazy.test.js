import test from 'node:test';
import assert from 'node:assert/strict';
import { load, host, tick, deferred } from './helper.js';
import { mount } from '../src/index.js';

const HEAD = `import { html, signal, when, onCleanup } from '@hidemikimura/vanji';
import { lazy, errorBoundary, context, provide, inject } from '@hidemikimura/vanji/app';
export const log = []; const N = context('N', 'none');
export const make = tag => (label, n) => { log.push('made ' + tag); onCleanup(() => log.push('gone ' + tag)); const c = signal(0); const ctx = inject(N); return html\`<button @click=\${() => c.update(x => x + 1)}>\${tag} \${label} \${ctx} \${c()}</button>\`; };
export let next; export const setNext = f => { next = f; };
`;
const show = async (source, first) => {
  const m = await load(HEAD + source), el = host();
  m.setNext(first);
  const unmount = mount(m.App, el);
  return { ...m, el, unmount, text: () => el.textContent.replace(/\s+/g, ' ').trim() };
};
const VIEW = `{ loading: () => html\`<i>loading</i>\`, failed: (e, retry) => html\`<em>\${e.message}<button @click=\${retry}>r</button></em>\` }`;

test('loading, then the component, with arguments, context, state and cleanup', async () => {
  const d = deferred();
  const p = await show(`const Chart = lazy(() => next(), ${VIEW});
    export const App = () => html\`<main>\${provide(N, 'ctx', () => Chart('x'))}</main>\`;`, () => d.promise);
  assert.equal(p.text(), 'loading');
  d.resolve(p.make('A'));
  await tick();
  assert.equal(p.text(), 'A x ctx 0');
  p.el.querySelector('button').click();
  assert.equal(p.text(), 'A x ctx 1');
  p.unmount();
  assert.deepEqual(p.log, ['made A', 'gone A']);
});

test('loaded once: later instances appear at once', async () => {
  let calls = 0, p;
  p = await show(`export const open = signal(true); const Chart = lazy(() => next(), ${VIEW});
    export const App = () => html\`<main>\${when(open(), Chart('x'))}</main>\`;`, async () => (calls++, await tick(), p.make('A')));
  await tick();
  await tick();
  p.open.set(false);
  p.open.set(true);
  assert.equal(p.text(), 'A x none 0');
  assert.equal(calls, 1);
});

test('fails, retry loads again', async () => {
  let n = 0, p;
  p = await show(`const Chart = lazy(() => next(), ${VIEW}); export const App = () => html\`<main>\${Chart('x')}</main>\`;`,
    async () => { if (!n++) throw new Error('offline'); return p.make('A'); });
  await tick();
  assert.equal(p.text(), 'offliner');
  p.el.querySelector('em button').click();
  assert.equal(p.text(), 'loading');
  await tick();
  assert.equal(p.text(), 'A x none 0');
});

test('without `failed` the error goes to the boundary, whose reset loads again; so does an error of the component', async () => {
  let n = 0, p;
  p = await show(`const Chart = lazy(() => next());
    export const App = () => html\`<main>\${errorBoundary(() => Chart('x'), { fallback: (e, reset) => html\`<em>\${e.message}<button @click=\${reset}>r</button></em>\`, onError() {} })}</main>\`;`,
    async () => { n++; if (n === 1) throw new Error('offline'); if (n === 2) return 'no component'; return () => { throw new Error('body'); }; });
  for (const [i, message] of [/^offline/, /must give the component/, /^body/].entries()) {
    assert.equal(p.text(), '');
    await tick();
    assert.match(p.text(), message);
    if (i < 2) p.el.querySelector('em button').click();
  }
});

test('switched or removed while loading: the old one is never created', async () => {
  const a = deferred(), b = deferred();
  const p = await show(`export const page = signal('a'); const view = ${VIEW};
    const A = lazy(() => next('a'), view), B = lazy(() => next('b'), view);
    export const App = () => html\`<main>\${page() === 'a' ? A(1) : page() === 'b' ? B(2) : 'none'}</main>\`;`, k => (k === 'a' ? a : b).promise);
  p.page.set('b');
  b.resolve(p.make('B'));
  await tick();
  a.resolve(p.make('A'));
  await tick();
  assert.equal(p.text(), 'B 2 none 0');
  assert.deepEqual(p.log, ['made B']);
  p.page.set('c');
  assert.deepEqual(p.log, ['made B', 'gone B']);
});

test('instances shown together share one load', async () => {
  let calls = 0;
  const d = deferred();
  const p = await show(`const Chart = lazy(() => next(), ${VIEW}); export const App = () => html\`<main>\${Chart(1)}\${Chart(2)}</main>\`;`, () => (calls++, d.promise));
  d.resolve(p.make('A'));
  await tick();
  assert.equal(p.text(), 'A 1 none 0A 2 none 0');
  assert.equal(calls, 1);
});
