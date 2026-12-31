// A template with holes at its root returns an array of nodes and live parts. A part that changes must update only
// itself: the component or when() branch around it keeps its state, DOM and cleanups.
import test from 'node:test';
import assert from 'node:assert/strict';
import { host, load } from './helper.js';
import { mount } from '../src/index.js';

const H = `import { html, signal, computed, each, when, onCleanup } from '@hidemikimura/vanji';
  export const log = [];
  export const Counter = name => {
    const n = signal(0);
    log.push('new ' + name);
    onCleanup(() => log.push('gone ' + name));
    return html\`<button @click=\${() => n.update(v => v + 1)}>+</button>\${n()}\`;
  };\n`;
const click = (el, i = 0) => el.querySelectorAll('button')[i].click();

test('a component with a reactive root hole keeps its state, in every place it can be used', async () => {
  const m = await load(H + `
    export const places = {
      hole: () => html\`<div>\${Counter('a')}</div>\`,
      beside: () => html\`<div>x\${Counter('a')}y</div>\`,
      root: () => html\`\${Counter('a')}<hr />\`,
      nested: () => { const Outer = () => html\`\${Counter('a')}<i></i>\`; return html\`<div>\${Outer()}</div>\`; },
      branch: () => html\`<div>\${when(1 < 2, Counter('a'))}</div>\`,
      array: () => html\`<div>\${[Counter('a'), 'z']}</div>\`,
      value: () => { const c = Counter('a'); return html\`<div>\${c}</div>\`; },
      rootValue: () => { const c = Counter('a'); return html\`\${c}<hr />\`; },
      row: () => html\`<div>\${each([1], () => Counter('a'))}</div>\`,
    };`);
  for (const [place, view] of Object.entries(m.places)) {
    m.log.length = 0;
    const el = host(), unmount = mount(view, el), button = el.querySelector('button');
    click(el);
    click(el);
    assert.match(el.textContent, /\+2/, place);
    assert.equal(el.querySelector('button'), button, place);
    assert.deepEqual(m.log, ['new a'], place);
    unmount();
    assert.deepEqual(m.log, ['new a', 'gone a'], place);
    assert.equal(el.innerHTML, '', place);
  }
});

test('siblings at a root do not disturb each other; arguments still create the component again', async () => {
  const m = await load(H + `
    export const id = signal('a'), other = signal(0), on = signal(true);
    export const view = () => html\`<div>\${html\`\${Counter(id())}\${other()}\${when(on(), Counter('w'), 'off')}\`}</div>\`;`);
  const el = host();
  mount(m.view, el);
  click(el);
  click(el, 1);
  m.other.set(5);
  assert.equal(el.textContent, '+15+1');
  assert.deepEqual(m.log, ['new a', 'new w']);
  m.id.set('b');
  assert.equal(el.textContent, '+05+1');
  m.on.set(false);
  assert.equal(el.textContent, '+05off');
  assert.deepEqual(m.log, ['new a', 'new w', 'gone a', 'new b', 'gone w']);
});

test('an open when() branch with a root hole keeps its input', async () => {
  const m = await load(H + `
    export const on = signal(true), n = signal(0);
    export const view = () => html\`<div>\${when(on(), html\`<input>\${n()}\`, 'off')}!</div>\`;`);
  const el = host();
  mount(m.view, el);
  const input = el.querySelector('input');
  input.value = 'typed';
  m.n.set(1);
  assert.equal(el.querySelector('input'), input);
  assert.equal(el.textContent, '1!');
  m.on.set(false);
  m.n.set(2);
  assert.equal(el.textContent, 'off!');
  m.on.set(true);
  assert.equal(el.textContent, '2!');
});

test('fragments and text next to a part that changes stay in place', async () => {
  const m = await load(H + `
    export const n = signal(0);
    export const view = () => html\`<div>\${[html\`<a></a><b></b>\`, 'text', n, null]}<hr /></div>\`;`);
  const el = host();
  mount(m.view, el);
  const before = [...el.firstChild.childNodes].slice(0, 3);
  m.n.set(1);
  assert.equal(el.firstChild.innerHTML, '<a></a><b></b>text1<!----><hr>');
  assert.deepEqual([...el.firstChild.childNodes].slice(0, 3).map((x, i) => x === before[i]), [true, true, true]);
});

test('random operations on nested root holes give the same DOM as building it anew', async () => {
  const m = await load(H + `
    export const a = signal(0), b = signal(true), list = signal([1, 2, 3]);
    const Leaf = k => html\`<i>\${k}</i>\${a()}\`;
    const Mid = () => html\`\${when(b(), Leaf('w'), html\`\${a()}-\`)}\${each(list(), k => html\`\${k}<u>\${a()}</u>\`)}\${a() % 2 ? Leaf('odd') : null}\`;
    export const view = () => html\`<div>[\${Mid()}]\${b() ? Mid() : 'none'}</div>\`;`);
  const el = host();
  mount(m.view, el);
  let seed = 7;
  const rnd = k => (seed = (seed * 48271) % 2147483647) % k;
  for (let i = 0; i < 300; i++) {
    const op = rnd(3);
    if (op === 0) m.a.update(v => v + 1);
    else if (op === 1) m.b.update(v => !v);
    else m.list.set([1, 2, 3, 4, 5].filter(() => rnd(2)).sort(() => rnd(3) - 1));
    const fresh = host(), stop = mount(m.view, fresh);
    assert.equal(el.innerHTML, fresh.innerHTML, 'step ' + i);
    stop();
    fresh.remove();
  }
});
