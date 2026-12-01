import test from 'node:test';
import assert from 'node:assert/strict';
import { load, host, tick } from './helper.js';
import { mount } from '../src/index.js';

const H = `import { html, signal, computed, effect, batch, each, when, mount, define, onCleanup, onMount } from 'hayate';\n`;

test('text, attribute, boolean, property and event bindings', async () => {
  const m = await load(H + `
    export const count = signal(0);
    export const App = () => html\`
      <div class="box \${() => (count() % 2 ? 'odd' : 'even')}" data-n=\${count} title=\${'static'}>
        <button @click=\${() => count.update(n => n + 1)} ?disabled=\${() => count() >= 2}>
          Count: \${count}!
        </button>
        <input .value=\${() => 'v' + count()} />
        <span aria-hidden=\${() => (count() ? null : 'true')}>\${() => count() * 2}</span>
      </div>\`;`);
  const el = host();
  mount(m.App, el);
  const div = el.firstChild, btn = div.querySelector('button');
  assert.equal(div.className, 'box even');
  assert.equal(div.getAttribute('data-n'), '0');
  assert.equal(div.title, 'static');
  assert.equal(btn.textContent, 'Count: 0!');
  assert.equal(div.querySelector('span').getAttribute('aria-hidden'), 'true');
  btn.click();
  assert.equal(btn.textContent, 'Count: 1!');
  assert.equal(div.className, 'box odd');
  assert.equal(div.querySelector('input').value, 'v1');
  assert.equal(div.querySelector('span').textContent, '2');
  assert.equal(div.querySelector('span').hasAttribute('aria-hidden'), false);
  assert.equal(btn.disabled, false);
  btn.click();
  assert.equal(btn.disabled, true);
  assert.deepEqual(m.warnings, []);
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
    const A = () => { onCleanup(() => log.push('A gone')); return html\`<b>A\${n}</b>\`; };
    export const view = html\`<div>[\${() => (on() ? A() : html\`<i>B</i>\`)}]</div>\`;
    export const w = html\`<div>\${when(() => n() > 1, () => html\`<b>big</b>\`, () => 'small')}</div>\`;`);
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
    export const a = html\`<p>\${v}</p>\`;
    export const list = signal(['x', 'y']);
    export const b = html\`<ul>\${() => list().map(Item)}</ul>\`;
    const Two = () => html\`<dt>k</dt><dd>v</dd>\`;
    export const show = signal(true);
    export const c = html\`<dl>\${() => show() && Two()}</dl>\`;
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

test('each(): keyed rows are reused, moved, removed and disposed', async () => {
  const m = await load(H + `
    export const log = [];
    const mk = id => ({ id, label: signal('row' + id) });
    export const rows = signal([1, 2, 3, 4, 5].map(mk));
    export const add = id => rows.update(r => [...r, mk(id)]);
    export const ul = html\`<ul>\${each(rows, r => r.id, (r, i) => {
      onCleanup(() => log.push('dispose ' + r.id));
      return html\`<li data-id=\${r.id}>\${i}:\${r.label}</li>\`;
    })}</ul>\`;`);
  const ids = () => [...m.ul.children].map(li => li.dataset.id).join('');
  const text = () => m.ul.textContent;
  const nodes = [...m.ul.children];
  assert.equal(text(), '0:row11:row22:row33:row44:row5');
  // fine-grained update inside a row
  m.rows()[1].label.set('B');
  assert.equal(m.ul.children[1].textContent, '1:B');
  assert.equal(m.ul.children[1], nodes[1]);
  // swap ends
  let r = m.rows();
  m.rows.set([r[4], r[1], r[2], r[3], r[0]]);
  assert.equal(ids(), '52341');
  assert.equal(m.ul.children[0], nodes[4]);
  assert.equal(m.ul.children[0].textContent, '0:row5', 'index signal updates');
  // reverse
  m.rows.update(x => [...x].reverse());
  assert.equal(ids(), '14325');
  // remove middle, prepend, append
  m.rows.update(x => x.filter(y => y.id !== 3));
  assert.equal(ids(), '1425');
  assert.deepEqual(m.log, ['dispose 3']);
  m.add(9);
  assert.equal(ids(), '14259');
  m.rows.update(x => [x[4], ...x.slice(0, 4)]);
  assert.equal(ids(), '91425');
  // shuffle with insert + removal
  r = m.rows();
  m.rows.set([r[3], { id: 7, label: () => 'seven' }, r[0], r[2]]);
  assert.equal(ids(), '2794');
  assert.equal(m.ul.children[3], nodes[3]);
  // replacing the item object re-renders that row only
  const keep = m.ul.children[0];
  m.rows.update(x => x.map(y => (y.id === 9 ? { id: 9, label: () => 'new' } : y)));
  assert.equal(m.ul.children[0], keep);
  assert.equal(m.ul.children[2].textContent, '2:new');
  m.rows.set([]);
  assert.equal(m.ul.innerHTML, '');
  assert.equal(m.log.length, 8);
});

test('each() next to siblings keeps its place; duplicate keys throw', async () => {
  const m = await load(H + `
    export const rows = signal([1, 2]);
    export const el = html\`<div><h1>t</h1>\${each(rows, r => r, r => html\`<p>\${r}</p>\`)}<footer>f</footer></div>\`;`);
  m.rows.set([2, 3, 1]);
  assert.equal(m.el.textContent, 't231f');
  m.rows.set([]);
  assert.equal(m.el.textContent, 'tf');
  m.rows.set([4]);
  assert.equal(m.el.textContent, 't4f');
  assert.throws(() => m.rows.set([1, 1]), /duplicate key/);
});

test('mount / unmount and onMount', async () => {
  const m = await load(H + `
    export const s = signal(0);
    export const st = { runs: 0, connected: null };
    export const App = () => {
      effect(() => { s(); st.runs++; });
      let el;
      onMount(() => { st.connected = el.isConnected; });
      return html\`<main ref=\${e => (el = e)}>\${s}</main>\`;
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

test('define(): optional custom element wrapper', async () => {
  const m = await load(H + `
    export const log = [];
    define('x-hello', (props, host) => {
      onCleanup(() => log.push('bye'));
      return html\`<p>Hello \${() => props.name() ?? 'nobody'}</p>\`;
    }, { attrs: ['name'], shadow: true });
    export const page = html\`<section><x-hello name="A"></x-hello></section>\`;`);
  const el = host();
  el.append(m.page);
  const x = el.querySelector('x-hello');
  assert.equal(x.shadowRoot.textContent, 'Hello A');
  x.setAttribute('name', 'B');
  assert.equal(x.shadowRoot.textContent, 'Hello B');
  x.remove();
  assert.deepEqual(m.log, ['bye']);
});

test('static templates are shared and cloned', async () => {
  const m = await load(H + `
    export const make = () => html\`<p class="a">hi <b>there</b></p>\`;`);
  const a = m.make(), b = m.make();
  assert.notEqual(a, b);
  assert.equal(a.outerHTML, '<p class="a">hi <b>there</b></p>');
});

test('each(): head/tail fast paths, replaced items, and repeated identical updates', async () => {
  const m = await load(H + `
    export const log = [];
    export const rows = signal([]);
    export const ul = html\`<ul>\${each(rows, r => r.id, (r, i) => {
      onCleanup(() => log.push(r.id));
      return html\`<li>\${i}=\${r.id}\${r.t ?? ''}</li>\`;
    })}</ul>\`;`);
  const mk = id => ({ id });
  const t = () => m.ul.textContent;
  const all = Array.from({ length: 8 }, (_, i) => mk(i));
  m.rows.set(all);
  assert.equal(t(), '0=01=12=23=34=45=56=67=7');
  const nodes = [...m.ul.children];
  m.rows.set([...all]); // same items, new array: nothing changes
  assert.deepEqual([...m.ul.children], nodes);
  m.rows.set(all.filter(r => r.id !== 3)); // remove from the middle: tail indexes shift
  assert.equal(t(), '0=01=12=23=44=55=66=7');
  assert.equal(m.ul.children[3], nodes[4]);
  m.rows.set([mk(100), ...m.rows()]); // prepend
  assert.equal(t(), '0=1001=02=13=24=45=56=67=7');
  m.rows.update(l => l.slice(0, 3)); // truncate
  assert.equal(t(), '0=1001=02=1');
  m.rows.update(l => l.map(r => (r.id === 0 ? { id: 0, t: '!' } : r))); // same key, new object
  assert.equal(t(), '0=1001=0!2=1');
  assert.equal(m.ul.children[2], nodes[1]);
  m.rows.update(l => [l[2], l[1], l[0]]);
  assert.equal(t(), '0=11=0!2=100');
  assert.throws(() => m.rows.update(l => [...l, l[0]]), /duplicate key/);
  m.rows.set([]);
  assert.equal(m.ul.innerHTML, '');
  m.rows.set([mk(1), mk(2)]);
  assert.equal(t(), '0=11=2');
  assert.deepEqual(m.log.slice(0, 2), [3, 2]);
});

test('each(): randomised updates always match a fresh render (1-node and 2-node rows, with index)', async () => {
  const m = await load(H + `
    export const rows = signal([]);
    export const alive = new Set();
    export const one = html\`<ul>\${each(rows, r => r.id, (r, i) => {
      alive.add(r); onCleanup(() => alive.delete(r));
      return html\`<li>\${i}:\${r.id}</li>\`;
    })}</ul>\`;
    export const two = html\`<dl><dt>head</dt>\${each(rows, r => r.id, r => html\`<dt>\${r.id}</dt><dd>-</dd>\`)}<dd>tail</dd></dl>\`;
    export const cond = signal(true);
    const list = each(rows, r => r.id, r => html\`<b>\${r.id}</b>\`);
    export const wrapped = html\`<p>\${() => (cond() ? list() : 'off')}</p>\`;`);
  let seed = 7, next = 1;
  const rnd = n => (seed = (seed * 48271) % 2147483647) % n;
  let cur = [];
  for (let step = 0; step < 400; step++) {
    const c = cur.slice(), op = rnd(9);
    if (op === 0) c.push({ id: next++ }, { id: next++ });
    else if (op === 1) c.unshift({ id: next++ });
    else if (op === 2 && c.length) c.splice(rnd(c.length), 1);
    else if (op === 3 && c.length > 1) { const a = rnd(c.length), b = rnd(c.length); [c[a], c[b]] = [c[b], c[a]]; }
    else if (op === 4) c.reverse();
    else if (op === 5 && c.length) c.splice(rnd(c.length), 0, { id: next++ });
    else if (op === 6 && c.length) { const i = rnd(c.length); c[i] = { id: c[i].id }; } // same key, new object
    else if (op === 7 && c.length > 2) c.push(...c.splice(rnd(c.length - 1), 2));
    else if (op === 8 && rnd(6) === 0) c.length = 0;
    if (step % 37 === 0) m.cond.set(!m.cond.peek());
    cur = c;
    m.rows.set(cur);
    assert.equal(m.one.textContent, cur.map((r, i) => i + ':' + r.id).join(''), 'step ' + step);
    assert.equal(m.two.textContent, 'head' + cur.map(r => r.id + '-').join('') + 'tail', 'step ' + step);
    assert.equal(m.wrapped.textContent, m.cond.peek() ? cur.map(r => r.id).join('') : 'off', 'step ' + step);
    assert.equal(m.alive.size, cur.length, 'step ' + step);
    assert.ok(cur.every(r => m.alive.has(r)), 'step ' + step);
  }
});
