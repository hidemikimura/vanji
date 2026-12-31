import test from 'node:test';
import assert from 'node:assert/strict';
import { load, host, tick, uncaught } from './helper.js';
import { mount } from '../src/index.js';

const HEAD = `import { html, signal, computed, effect, each, when, onMount, onCleanup, batch } from '@hidemikimura/vanji';
import { errorBoundary, context, provide, inject } from '@hidemikimura/vanji/app';
export const bad = signal(false), log = [], boom = m => { throw new Error(m || 'boom'); };
export const check = () => (bad() ? boom() : 'fine');
export const opts = name => ({ fallback: (e, reset) => html\`<em>\${name}:\${e.message}<button @click=\${reset}>r</button></em>\`, onError: e => log.push(name + ':' + e.message) });
`;
const show = async source => {
  const m = await load(HEAD + source), el = host();
  const unmount = mount(m.App, el);
  return { ...m, el, unmount, text: () => el.textContent.replace(/\s+/g, ' ').trim(), reset: () => el.querySelector('em button').click() };
};

test('fails while created: fallback there, the rest stays, reset works', async () => {
  const p = await show(`export const s = signal(true);
    const Child = () => { onCleanup(() => log.push('cleanup')); if (s.peek()) boom(); return html\`<b>ok</b>\`; };
    export const App = () => html\`<main>top \${errorBoundary(() => Child(), opts('A'))} end</main>\`;`);
  assert.equal(p.text(), 'top A:boomr end');
  assert.deepEqual(p.log, ['cleanup', 'A:boom']);
  p.reset();
  assert.equal(p.text(), 'top A:boomr end');
  p.s.set(false);
  p.reset();
  assert.equal(p.text(), 'top ok end');
});

for (const [where, body] of [
  ['a text hole', 'html`<b>${check()}</b>`'],
  ['a hole at the root', 'html`${check()}`'],
  ['an attribute', 'html`<b title=${check()}>fine</b>`'],
  ['an effect', '(effect(() => void check()), html`<b>fine</b>`)'],
  ['a computed', '(c => html`<b>${c()}</b>`)(computed(check))'],
  ['a when branch', 'html`<b>${when(bad(), html`<i>${boom()}</i>`, html`fine`)}</b>`'],
  ['a component created later', 'html`<b>${bad() ? Bad() : "fine"}</b>`'],
  ['a fast list row', 'html`<ul>${each(bad() ? [1, 2] : [1], i => html`<li>${i === 2 ? check() : "fine"}</li>`)}</ul>`'],
  ['a generic list row', 'html`<ul>${each(bad() ? [1, 2] : [1], i => html`<li>${html`<i>${i === 2 ? check() : "fine"}</i>`}</li>`)}</ul>`'],
  ['a returned function', '() => check()'],
])
  test(`fails in a later update of ${where}: content replaced and stopped, set() does not throw, reset works`, async () => {
    const p = await show(`export const other = signal(0);
      const Bad = () => boom();
      const Child = () => { effect(() => { log.push('run' + other()); }); onCleanup(() => log.push('cleanup')); return ${body}; };
      export const App = () => html\`<main>\${errorBoundary(() => Child(), opts('A'))}</main>\`;`);
    assert.equal(p.text(), 'fine');
    p.bad.set(true);
    assert.equal(p.text(), 'A:boomr');
    p.other.set(1); // the failed part is disposed: no 'run1'
    assert.deepEqual(p.log, ['run0', 'cleanup', 'A:boom']);
    p.bad.set(false);
    assert.equal(p.text(), 'A:boomr'); // only an explicit reset
    p.reset();
    assert.equal(p.text(), 'fine');
    p.bad.set(true);
    assert.equal(p.text(), 'A:boomr');
  });

test('onMount failures are caught', async () => {
  const p = await show(`const Child = () => { onMount(() => boom()); return html\`<b>x</b>\`; };
    export const App = () => html\`<main>\${errorBoundary(() => Child(), opts('A'))}</main>\`;`);
  await tick();
  assert.equal(p.text(), 'A:boomr');
});

test('nested: the inner boundary takes it; an error in its fallback goes to the outer one', async () => {
  const p = await show(`export const worse = signal(false);
    const Child = () => html\`<b>\${check()}</b>\`;
    const inner = { ...opts('in'), fallback: e => { if (worse.peek()) boom('worse'); return html\`<em>in</em>\`; } };
    export const App = () => html\`<main>\${errorBoundary(() => html\`<div>\${errorBoundary(() => Child(), inner)}</div>\`, opts('out'))}</main>\`;`);
  p.bad.set(true);
  assert.equal(p.text(), 'in');
  assert.deepEqual(p.log, ['in:boom']);
  p.unmount();
  p.bad.set(false);
  mount(p.App, p.el);
  p.worse.set(true);
  p.bad.set(true);
  assert.equal(p.text(), 'out:worser');
});

test('state outside the boundary and in its healthy content is kept; root holes update without creating again', async () => {
  const p = await show(`export const n = signal(0); export const made = { n: 0 };
    const Child = () => { made.n++; return html\`<input />\${n()}\`; };
    export const App = () => html\`<main>\${errorBoundary(() => Child(), opts('A'))}</main>\`;`);
  const input = p.el.querySelector('input');
  p.n.set(1);
  assert.equal(p.text(), '1');
  assert.equal(p.el.querySelector('input'), input);
  assert.equal(p.made.n, 1);
});

test('an argument that changes creates the content again, also out of a failure', async () => {
  const p = await show(`export const id = signal(1); const Child = i => (i === 2 ? boom() : html\`<b>\${i}\${check()}</b>\`);
    export const App = () => html\`<main>\${errorBoundary(() => Child(id()), opts('A'))}</main>\`;`);
  p.id.set(2);
  assert.equal(p.text(), 'A:boomr');
  p.id.set(3);
  assert.equal(p.text(), '3fine');
  p.bad.set(true); // now a later failure
  assert.equal(p.text(), 'A:boomr');
  p.bad.set(false);
  p.id.set(4);
  assert.equal(p.text(), '4fine');
});

test('directly in mount: a component body is not tracked', async () => {
  const p = await show(`export const n = signal(0); export const made = { n: 0 };
    const Child = () => { made.n++; n(); return html\`<b>\${check()}</b>\`; };
    export const App = () => errorBoundary(() => Child(), opts('A'));`);
  p.n.set(1);
  assert.equal(p.made.n, 1);
  p.bad.set(true);
  assert.equal(p.text(), 'A:boomr');
});

test('not caught, and not silent: events, promises, cleanups, effects without an owner', async () => {
  const p = await show(`export const late = signal(false);
    const Child = () => { onCleanup(() => boom('cleanup')); return html\`<button @click=\${() => boom('click')}>b</button>\`; };
    export const App = () => html\`<main>\${errorBoundary(() => Child(), opts('A'))}</main>\`;
    export const outside = () => { effect(() => { if (late()) boom('outside'); }); };`);
  const reported = [];
  window.addEventListener('error', e => { reported.push(e.error.message); e.preventDefault(); });
  p.el.querySelector('button').click();
  assert.deepEqual(reported, ['click']);
  p.outside();
  assert.throws(() => p.late.set(true), /outside/);
  assert.equal(p.text(), 'b');
  assert.deepEqual(await uncaught(() => p.unmount()), ['cleanup']);
  assert.deepEqual(p.log, []);
});

test('errors outside any boundary still reach the writer when a boundary exists elsewhere', async () => {
  const p = await show(`export const App = () => html\`<main>\${errorBoundary(() => html\`<b>x</b>\`, opts('A'))}<i>\${check()}</i></main>\`;`);
  assert.throws(() => p.bad.set(true), /boom/);
  assert.deepEqual(p.log, []);
});

test('onError: console.error by default; one that throws is reported; reset during the fallback is ignored', async t => {
  const error = t.mock.method(console, 'error', () => {});
  await show(`export const App = () => html\`<main>\${errorBoundary(() => boom(), { fallback: () => 'f' })}</main>\`;`);
  assert.equal(error.mock.calls[0].arguments[0].message, 'boom');
  const seen = await uncaught(async () => {
    const p = await show(`export const App = () => html\`<main>\${errorBoundary(() => boom(), { fallback: (e, reset) => (reset(), 'f'), onError: () => boom('handler') })}</main>\`;`);
    assert.equal(p.text(), 'f');
  });
  assert.deepEqual(seen, ['handler']);
});

test('a fallback has its own live state, and finds the context around the boundary', async () => {
  const p = await show(`const N = context('N'); export const n = signal(0); export const made = { n: 0 };
    const Fall = () => { made.n++; const v = inject(N); return html\`\${v}\${n()}\`; };
    export const App = () => html\`<main>\${provide(N, 'ctx', () => errorBoundary(() => boom(), { fallback: () => Fall(), onError() {} }))}</main>\`;`);
  p.n.set(5);
  assert.equal(p.text(), 'ctx5');
  assert.equal(p.made.n, 1);
});

test('in list rows: one row fails, the others stay, rows can still move and go', async () => {
  const p = await show(`export const list = signal([1, 2, 3]);
    const Row = n => html\`<b>\${n}\${n === 2 ? check() : ''}</b>\`;
    export const App = () => html\`<ul>\${each(list(), n => html\`<li>\${errorBoundary(() => Row(n), { fallback: () => html\`<b>x</b>\`, onError() {} })}</li>\`)}</ul>\`;`);
  p.bad.set(true);
  assert.equal(p.text(), '1x3');
  p.list.set([3, 2, 1]);
  assert.equal(p.text(), '3x1');
  p.list.set([3]);
  assert.equal(p.text(), '3');
});

test('the fallback is cleaned up as soon as it is replaced: by a reset, and by a changed argument', async () => {
  const p = await show(`export const id = signal(2);
    const Fall = reset => { onCleanup(() => log.push('fallback gone')); return html\`<em><button @click=\${reset}>r</button></em>\`; };
    const Child = i => (i === 2 ? boom() : html\`<b>\${check()}</b>\`);
    export const App = () => html\`<main>\${errorBoundary(() => Child(id()), { fallback: (e, r) => Fall(r), onError() {} })}</main>\`;`);
  p.id.set(3);
  assert.deepEqual([p.text(), p.log], ['fine', ['fallback gone']]);
  p.bad.set(true);
  p.bad.set(false);
  p.reset();
  assert.deepEqual([p.text(), p.log], ['fine', ['fallback gone', 'fallback gone']]);
});

test('the original error is reported when the fallback fails too', async () => {
  let p;
  const seen = await uncaught(async () => (p = await show(`export const App = () => html\`<main>\${errorBoundary(() => { onMount(() => boom('original')); return 'ok'; }, { fallback: () => boom('fallback'), onError: e => log.push(e.message) })}</main>\`;`)));
  assert.deepEqual([p.log, seen], [['original'], ['fallback']]);
});

test('what a cleanup reads does not belong to the boundary', async () => {
  const p = await show(`export const s = signal(0); export const made = { n: 0 };
    const Child = () => { made.n++; onCleanup(() => void s()); boom(); };
    export const App = () => html\`<main>\${errorBoundary(() => Child(), opts('A'))}</main>\`;`);
  p.s.set(1);
  assert.equal(p.made.n, 1);
});
