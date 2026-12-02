import test from 'node:test';
import assert from 'node:assert/strict';
import { load, host, tick } from './helper.js';
import { mount } from '../src/index.js';

const H = `import { html, signal, computed, effect, batch, each, when, mount, onCleanup, onMount } from '@hidemikimura/vanji';\n`;

test('the rule: a hole that calls a function is reactive, anything else is set once', async () => {
  const m = await load(H + `
    export const count = signal(0);
    const fixed = 'fixed';
    export const cb = () => 'cb';
    export const App = () => html\`
      <div class="box \${count() % 2 ? 'odd' : 'even'}" data-n=\${count()} title=\${fixed}>
        <button @click=\${() => count.update(n => n + 1)} ?disabled=\${count() >= 2}>Count: \${count()}!</button>
        <input .value=\${'v' + count()} .handler=\${cb} />
        <span aria-hidden=\${count() ? null : 'true'}>\${count() * 2}</span>
        <i>\${fixed}</i>
      </div>\`;`);
  const el = host();
  mount(m.App, el);
  const div = el.firstChild, btn = div.querySelector('button'), input = div.querySelector('input');
  assert.equal(div.className, 'box even');
  assert.equal(div.getAttribute('data-n'), '0');
  assert.equal(div.title, 'fixed');
  assert.equal(btn.textContent, 'Count: 0!');
  assert.equal(div.querySelector('span').getAttribute('aria-hidden'), 'true');
  assert.equal(input.handler, m.cb, 'a property without a call gets the function itself');
  btn.click();
  assert.equal(btn.textContent, 'Count: 1!');
  assert.equal(div.className, 'box odd');
  assert.equal(div.getAttribute('data-n'), '1');
  assert.equal(input.value, 'v1');
  assert.equal(div.querySelector('span').textContent, '2');
  assert.equal(div.querySelector('span').hasAttribute('aria-hidden'), false);
  assert.equal(btn.disabled, false);
  btn.click();
  assert.equal(btn.disabled, true);
  assert.equal(div.querySelector('i').textContent, 'fixed');
  assert.deepEqual(m.warnings, []);
});

test('older forms still work: a signal or an arrow function passed to a hole is reactive', async () => {
  const m = await load(H + `
    export const s = signal('a');
    export const el = html\`<p class=\${s} ?hidden=\${() => s() === 'h'}>\${s}|\${() => s().toUpperCase()}</p>\`;`);
  assert.equal(m.el.textContent, 'a|A');
  m.s.set('h');
  assert.equal(m.el.textContent, 'h|H');
  assert.equal(m.el.className, 'h');
  assert.equal(m.el.hidden, true);
});

test('functions called inside helpers are tracked too (runtime tracking)', async () => {
  const m = await load(H + `
    export const price = signal(2), qty = signal(3);
    const total = () => price() * qty();
    const fmt = n => '$' + n;
    export const el = html\`<p>\${fmt(total())}</p>\`;`);
  assert.equal(m.el.textContent, '$6');
  m.qty.set(4);
  assert.equal(m.el.textContent, '$8');
});

test('component calls run once, untracked: reading a signal in setup does not rebuild them', async () => {
  const m = await load(H + `
    export const n = signal(1);
    export const log = [];
    const Card = label => { log.push('Card ' + label); const start = n(); return html\`<b>\${label}:\${start}/\${n()}</b>\`; };
    export const el = html\`<div>\${Card('a')}</div>\`;`);
  assert.equal(m.el.textContent, 'a:1/1');
  m.n.set(2);
  assert.equal(m.el.textContent, 'a:1/2');
  assert.deepEqual(m.log, ['Card a']);
});

test('whitespace rules', async () => {
  const m = await load(H + `
    const name = 'World';
    export const a = html\`
      <p>
        Hello \${name}
        and
        welcome
      </p>\`;
    export const b = html\`<p>\${'a'} \${'b'}</p>\`;
    export const c = html\`<pre>
  keep
</pre>\`;
    export const d = html\`<ul>
      <li>1</li>
      <li>2</li>
    </ul>\`;`);
  assert.equal(m.a.textContent, 'Hello World and welcome');
  assert.equal(m.b.textContent, 'a b');
  assert.equal(m.c.textContent, '\n  keep\n');
  assert.equal(m.d.childNodes.length, 2);
});

test('conditional content swaps nodes and disposes the old branch', async () => {
  const m = await load(H + `
    export const on = signal(true), n = signal(0);
    export const log = [];
    const A = () => { onCleanup(() => log.push('A gone')); return html\`<b>A\${n()}</b>\`; };
    export const view = html\`<div>[\${on() ? A() : html\`<i>B</i>\`}]</div>\`;
    export const w = html\`<div>\${when(n() > 1, html\`<b>big</b>\`, 'small')}</div>\`;`);
  assert.equal(m.view.innerHTML, '[<b>A0<!----></b><!---->]');
  const first = m.w.firstChild;
  m.n.set(1);
  assert.equal(m.view.textContent, '[A1]');
  assert.equal(m.w.firstChild, first, 'when() keeps the branch while truthiness is unchanged');
  m.on.set(false);
  assert.equal(m.view.innerHTML, '[<i>B</i><!---->]');
  assert.deepEqual(m.log, ['A gone']);
  m.n.set(5);
  assert.equal(m.w.innerHTML, '<b>big</b>');
  m.on.set(true);
  assert.equal(m.view.textContent, '[A5]');
});

test('values: null/false render nothing, arrays, nested components, fragments', async () => {
  const m = await load(H + `
    const Item = (label) => html\`<li>\${label}</li>\`;
    export const v = signal(null);
    export const a = html\`<p>\${v()}</p>\`;
    export const list = signal(['x', 'y']);
    export const b = html\`<ul>\${list().map(Item)}</ul>\`;
    const Two = () => html\`<dt>k</dt><dd>v</dd>\`;
    export const show = signal(true);
    export const c = html\`<dl>\${show() && Two()}</dl>\`;
    export const d = html\`<p>a\${[1, 'b', null, [html\`<i>c</i>\`]]}z</p>\`;`);
  assert.equal(m.a.innerHTML, '');
  m.v.set(0);
  assert.equal(m.a.innerHTML, '0');
  m.v.set(false);
  assert.equal(m.a.innerHTML, '');
  m.v.set('s');
  m.v.set('t');
  assert.equal(m.a.innerHTML, 't');
  assert.equal(m.b.innerHTML, '<li>x</li><li>y</li>');
  m.list.set(['z']);
  assert.equal(m.b.innerHTML, '<li>z</li>');
  m.list.set([]);
  assert.equal(m.b.innerHTML, '');
  assert.equal(m.c.innerHTML, '<dt>k</dt><dd>v</dd>');
  m.show.set(false);
  assert.equal(m.c.innerHTML, '');
  m.show.set(true);
  assert.equal(m.c.innerHTML, '<dt>k</dt><dd>v</dd>');
  assert.equal(m.d.textContent, 'a1bcz');
});

test('mount / unmount and onMount', async () => {
  const m = await load(H + `
    export const s = signal(0);
    export const st = { runs: 0, connected: null };
    export const App = () => {
      effect(() => { s(); st.runs++; });
      let el;
      onMount(() => { st.connected = el.isConnected; });
      return html\`<main ref=\${e => (el = e)}>\${s()}</main>\`;
    };`);
  const el = host();
  el.innerHTML = 'old';
  const unmount = mount(m.App, el);
  assert.equal(el.innerHTML, '<main>0</main>');
  await tick();
  assert.equal(m.st.connected, true);
  unmount();
  assert.equal(el.innerHTML, '');
  m.s.set(1);
  assert.equal(m.st.runs, 1);
});

test('tables and SVG fragments', async () => {
  const m = await load(H + `
    const Row = n => html\`<tr><td>\${n}</td></tr>\`;
    export const t = html\`<table><tbody>\${[1, 2].map(Row)}</tbody></table>\`;
    const Dot = x => html\`<circle cx=\${x} r="2" />\`;
    export const svg = html\`<svg viewBox="0 0 10 10">\${[1, 2].map(Dot)}</svg>\`;
    export const multi = html\`<rect width="1" /><path d="M0 0" />\`;`);
  assert.equal(m.t.querySelectorAll('tr').length, 2);
  assert.equal(m.t.rows[1].cells[0].textContent, '2');
  const c = m.svg.firstChild;
  assert.equal(c.namespaceURI, 'http://www.w3.org/2000/svg');
  assert.equal(c.getAttribute('cx'), '1');
  assert.equal(m.multi.childNodes.length, 2);
  assert.equal(m.multi.firstChild.namespaceURI, 'http://www.w3.org/2000/svg');
});

test('static templates are shared and cloned', async () => {
  const m = await load(H + `
    export const make = () => html\`<p class="a">hi <b>there</b></p>\`;`);
  const a = m.make(), b = m.make();
  assert.notEqual(a, b);
  assert.equal(a.outerHTML, '<p class="a">hi <b>there</b></p>');
});

test('plain addEventListener: native order, stopPropagation and currentTarget behave as in the DOM', async () => {
  const m = await load(H + `
    export const log = [];
    export const App = () => html\`<div @click=\${() => log.push('outer')}><button @click=\${e => { log.push('inner:' + e.currentTarget.tagName); e.stopPropagation(); }}>x</button></div>\`;`);
  const el = host();
  mount(m.App, el);
  el.addEventListener('click', () => m.log.push('host'));
  el.querySelector('button').click();
  assert.deepEqual(m.log, ['inner:BUTTON']);
});

test('<select .value> applies after its options are created (options from each())', async () => {
  const m = await load(H + `
    export const cats = signal(['a', 'b', 'c']), cur = signal('b');
    export const el = html\`<select .value=\${cur()}><option value="">all</option>\${each(cats(), c => html\`<option value=\${c}>\${c}</option>\`)}</select>\`;
    export const fixed = html\`<select .value=\${'y'}>\${['x', 'y'].map(v => html\`<option>\${v}</option>\`)}</select>\`;`);
  assert.equal(m.el.value, 'b');
  m.cur.set('c');
  assert.equal(m.el.value, 'c');
  assert.equal(m.fixed.value, 'y');
});
