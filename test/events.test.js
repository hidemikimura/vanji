import test from 'node:test';
import assert from 'node:assert/strict';
import { load, host } from './helper.js';
import { compile } from '../compiler/index.js';
import { mount } from '../src/index.js';

const H = `import { html, signal, each, mount, define } from 'hayate';\n`;
const c = body => compile(`import { html } from 'hayate';\n${body}`, { id: 'x.js' });

test('compiler: bubbling UI events are delegated, others and .native use addEventListener', () => {
  const out = c('const f = () => {}; html`<div @click=${f} @focus=${f} @my-event=${f} @change=${f}><a @click.native=${f}></a></div>`;');
  assert.match(out.code, /_\$on\(_r, "click", f\)/);
  assert.match(out.code, /_r\.addEventListener\("focus", f\)/);
  assert.match(out.code, /_r\.addEventListener\("my-event", f\)/);
  assert.match(out.code, /_r\.addEventListener\("change", f\)/);
  assert.match(out.code, /\.addEventListener\("click", f\)/);
  assert.doesNotMatch(out.code, /addEventListener\("click\.native"/);
});

test('compiler: an unknown event modifier is an error with a hint', () => {
  assert.throws(
    () => c('html`<a @click.once=${() => {}}></a>`;'),
    e => (assert.match(e.message, /Unknown modifier "\.once" in "@click\.once"[\s\S]*hint:.*\.native/), true)
  );
});

test('delegated handler: called with its element as this and currentTarget, target is the clicked node', async () => {
  const m = await load(H + `
    export const seen = [];
    export const App = () => html\`<p><button @click=\${function (e) { seen.push([this, e.currentTarget, e.target]); }}><b>x</b></button></p>\`;`);
  const el = host();
  mount(m.App, el);
  const btn = el.querySelector('button'), b = el.querySelector('b');
  b.click();
  assert.equal(m.seen.length, 1);
  assert.deepEqual(m.seen[0], [btn, btn, b]);
});

test('delegated handlers bubble inner to outer; stopPropagation stops the outer ones', async () => {
  const m = await load(H + `
    export const log = [];
    export const stop = signal(false);
    export const App = () => html\`
      <div @click=\${() => log.push('outer')}>
        <span @click=\${e => { log.push('inner'); if (stop()) e.stopPropagation(); }}><i>x</i></span>
      </div>\`;`);
  const el = host();
  mount(m.App, el);
  const i = el.querySelector('i');
  i.click();
  assert.deepEqual(m.log, ['inner', 'outer']);
  m.log.length = 0;
  m.stop.set(true);
  i.click();
  assert.deepEqual(m.log, ['inner']);
});

test('documented difference: a native listener on an ancestor runs before delegated handlers', async () => {
  const m = await load(H + `
    export const log = [];
    export const App = () => html\`<div><button @click=\${() => log.push('delegated')}>x</button></div>\`;`);
  const el = host();
  mount(m.App, el);
  el.addEventListener('click', () => m.log.push('native ancestor'));
  el.querySelector('button').click();
  assert.deepEqual(m.log, ['native ancestor', 'delegated']);
});

test('.native handlers run in the normal DOM order', async () => {
  const m = await load(H + `
    export const log = [];
    export const App = () => html\`<div><button @click.native=\${() => log.push('native')}>x</button></div>\`;`);
  const el = host();
  mount(m.App, el);
  el.addEventListener('click', () => m.log.push('ancestor'));
  el.querySelector('button').click();
  assert.deepEqual(m.log, ['native', 'ancestor']);
});

test('currentTarget is restored after delegated dispatch; listener objects with handleEvent work', async () => {
  const m = await load(H + `
    export const got = [];
    export const obj = { handleEvent(e) { got.push(e.type); } };
    export const App = () => html\`<p><button @click=\${obj} @keydown=\${null}>x</button></p>\`;`);
  const el = host();
  mount(m.App, el);
  const ev = new window.MouseEvent('click', { bubbles: true, composed: true });
  el.querySelector('button').dispatchEvent(ev);
  assert.deepEqual(m.got, ['click']);
  assert.equal(ev.currentTarget, null);
  el.querySelector('button').dispatchEvent(new window.KeyboardEvent('keydown', { bubbles: true, composed: true }));
});

test('each(): delegated row handlers see their own row after reorders; removed rows are gone', async () => {
  const m = await load(H + `
    export const rows = signal([{ id: 1 }, { id: 2 }, { id: 3 }]);
    export const picked = [];
    export const App = () => html\`<ul>\${each(rows, r => r.id, r => html\`<li @click=\${() => picked.push(r.id)}>\${r.id}</li>\`)}</ul>\`;`);
  const el = host();
  mount(m.App, el);
  m.rows.update(l => [l[2], l[0]]);
  const lis = el.querySelectorAll('li');
  assert.equal(lis.length, 2);
  lis[0].click();
  lis[1].click();
  assert.deepEqual(m.picked, [3, 1]);
});

test('delegation reaches handlers inside an open shadow root (define with shadow: true)', async () => {
  const m = await load(H + `
    export const seen = [];
    define('x-clicker', () => html\`<button @click=\${e => seen.push(e.currentTarget.tagName)}>x</button>\`, { shadow: true });
    export const page = html\`<section><x-clicker></x-clicker></section>\`;`);
  const el = host();
  el.append(m.page);
  el.querySelector('x-clicker').shadowRoot.querySelector('button').click();
  assert.deepEqual(m.seen, ['BUTTON']);
});

test('a throwing delegated handler does not stop the outer ones; the error is still reported', async () => {
  const m = await load(H + `
    export const log = [];
    export const App = () => html\`<div @click=\${() => log.push('outer')}><button @click=\${() => { throw new Error('boom'); }}>x</button></div>\`;`);
  const el = host();
  mount(m.App, el);
  const later = [], realSetTimeout = globalThis.setTimeout;
  globalThis.setTimeout = fn => later.push(fn); // the error is rethrown from a timer, like a native listener's
  try {
    el.querySelector('button').click();
  } finally {
    globalThis.setTimeout = realSetTimeout;
  }
  assert.deepEqual(m.log, ['outer']);
  assert.equal(later.length, 1);
  assert.throws(later[0], /boom/);
});

test('handlers on disabled elements are skipped (clicking inside a disabled button)', async () => {
  const m = await load(H + `
    export const log = [];
    export const App = () => html\`<div @click=\${() => log.push('outer')}><button disabled @click=\${() => log.push('button')}><span>x</span></button></div>\`;`);
  const el = host();
  mount(m.App, el);
  el.querySelector('span').dispatchEvent(new window.MouseEvent('click', { bubbles: true, composed: true }));
  assert.deepEqual(m.log, ['outer']);
});
