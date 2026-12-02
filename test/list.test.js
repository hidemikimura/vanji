import test from 'node:test';
import assert from 'node:assert/strict';
import { load, host } from './helper.js';
import { compile } from '../compiler/index.js';

const H = `import { html, signal, each, when, onCleanup } from '@hidemikimura/vanji';\n`;
const c = body => compile(H + body, { id: 'x.js' });

test('compiler: simple rows become a fast list, others use the generic each()', () => {
  const fast = c("const rows = signal([]); html`<ul>${each(rows(), r => html`<li class=${r.cls}>${r.name}</li>`, { key: 'id' })}</ul>`;");
  assert.match(fast.code, /_\$list\(_\$\$r, null, \(\) => \(rows\(\)\)/);
  assert.doesNotMatch(fast.code, /_\$each/);
  for (const body of [
    "html`<ul>${each(rows(), r => { onCleanup(() => {}); return html`<li>${r}</li>`; })}</ul>`;", // block body
    'html`<dl>${each(rows(), r => html`<dt>${r}</dt><dd>-</dd>`)}</dl>`;', // two root nodes
    'html`<ul>${each(rows(), r => html`<li>${html`<b>${r}</b>`}</li>`)}</ul>`;', // nested template
    'const Row = r => html`<li>${r}</li>`; html`<ul>${each(rows(), Row)}</ul>`;', // not an inline row
  ]) {
    const out = c('const rows = signal([]); ' + body);
    assert.match(out.code, /_\$each\(\(\) => \(rows\(\)\)/, body);
    assert.doesNotMatch(out.code, /_\$list\(/, body);
  }
});

test('compiler: each() / when() only in a hole; the old each(list, key, row) order is reported', () => {
  const fails = (body, re) => assert.throws(() => c(body), e => (assert.match(e.message, re), true));
  fails('const l = each(x(), r => html`<li></li>`);', /each\(\) must be written directly in a template hole[\s\S]*hint:/);
  fails('const w = () => when(x(), 1);', /when\(\) must be written directly in a template hole/);
  fails('html`<ul>${each(rows, r => r.id, r => html`<li></li>`)}</ul>`;', /each\(\) takes \(items, row, \{ key \}\)[\s\S]*hint:/);
  fails('html`<p class=${each(x(), r => r)}></p>`;', /can only be used as content/);
});

test('fast list: replaced items patch their row in place; same objects touch nothing', async () => {
  const m = await load(H + `
    export const rows = signal([{ id: 1, name: 'a', on: false }, { id: 2, name: 'b', on: true }]);
    export const ul = html\`<ul>\${each(rows(), r => html\`<li data-id=\${r.id} class="row \${r.on ? 'on' : ''}" ?hidden=\${r.hide} .title=\${r.name}>\${r.name}</li>\`, { key: 'id' })}</ul>\`;`);
  const [a, b] = m.ul.children;
  assert.equal(a.dataset.id, '1');
  assert.equal(a.className, 'row ');
  assert.equal(b.className, 'row on');
  assert.equal(b.title, 'b');
  assert.equal(a.hidden, false);
  m.rows.update(l => [{ ...l[0], name: 'A', on: true, hide: true }, l[1]]);
  assert.equal(m.ul.children[0], a, 'same key: the row element is kept');
  assert.equal(a.textContent, 'A');
  assert.equal(a.className, 'row on');
  assert.equal(a.hidden, true);
  assert.equal(a.title, 'A');
  m.rows.set([...m.rows()]); // same items, new array
  assert.equal(m.ul.children[1], b);
  m.rows.update(l => [l[1], l[0]]);
  assert.deepEqual([...m.ul.children], [b, a]);
});

test('fast list: `sel() === row.key` updates only the old and the new row', async () => {
  const m = await load(H + `
    export const rows = signal([1, 2, 3, 4].map(id => ({ id })));
    export const sel = signal(0);
    export const writes = [];
    export const ul = html\`<ul>\${each(rows(), r => html\`<li class=\${sel() === r.id ? 'on' : ''}>\${r.id}</li>\`, { key: 'id' })}</ul>\`;`);
  const cls = () => [...m.ul.children].map(li => li.className).join(',');
  const mo = new window.MutationObserver(() => {});
  mo.observe(m.ul, { attributes: true, subtree: true });
  m.sel.set(2);
  assert.equal(cls(), ',on,,');
  mo.takeRecords();
  m.sel.set(4);
  assert.equal(cls(), ',,,on');
  assert.equal(mo.takeRecords().length, 2, 'two rows changed');
  m.rows.update(l => [...l, { id: 5 }]);
  m.sel.set(5);
  assert.equal(cls(), ',,,,on');
});

test('fast list: holes that call functions get an effect per row, re-run when the item is replaced', async () => {
  const m = await load(H + `
    export const suffix = signal('!');
    export const rows = signal([{ id: 1, name: 'a' }, { id: 2, name: 'b' }]);
    const up = s => s.toUpperCase();
    export const ul = html\`<ul>\${each(rows(), r => html\`<li title=\${r.name + suffix()}>\${up(r.name)}\${suffix()}</li>\`, { key: 'id' })}</ul>\`;`);
  assert.equal(m.ul.textContent, 'A!B!');
  m.suffix.set('?');
  assert.equal(m.ul.textContent, 'A?B?');
  assert.equal(m.ul.children[1].title, 'b?');
  m.rows.update(l => [l[0], { id: 2, name: 'z' }]);
  assert.equal(m.ul.textContent, 'A?Z?');
  assert.equal(m.ul.children[1].title, 'z?');
});

test('fast list: the index is a number, re-evaluated when it changes', async () => {
  const m = await load(H + `
    export const rows = signal(['a', 'b', 'c']);
    export const ul = html\`<ul>\${each(rows(), (r, i) => html\`<li>\${i}:\${r}</li>\`)}</ul>\`;`);
  assert.equal(m.ul.textContent, '0:a1:b2:c');
  m.rows.set(['x', 'a', 'b', 'c']);
  assert.equal(m.ul.textContent, '0:x1:a2:b3:c');
  m.rows.set(['c', 'a', 'b']);
  assert.equal(m.ul.textContent, '0:c1:a2:b');
});

test('fast list next to siblings keeps its place; no key means the item itself; duplicate keys throw', async () => {
  const m = await load(H + `
    export const rows = signal([1, 2]);
    export const el = html\`<div><h1>t</h1>\${each(rows(), r => html\`<p>\${r}</p>\`)}<footer>f</footer></div>\`;`);
  m.rows.set([2, 3, 1]);
  assert.equal(m.el.textContent, 't231f');
  m.rows.set([]);
  assert.equal(m.el.textContent, 'tf');
  m.rows.set([4]);
  assert.equal(m.el.textContent, 't4f');
  assert.throws(() => m.rows.set([1, 1]), /duplicate key/);
});

test('fast list events: the current item, bubbling inside the row, stopPropagation, this, disabled', async () => {
  const m = await load(H + `
    export const log = [];
    export const rows = signal([{ id: 1, n: 'a' }, { id: 2, n: 'b' }]);
    export const stop = signal(false);
    export const App = () => html\`<ul>\${each(rows(), r => html\`
      <li @click=\${() => log.push('li ' + r.n)}>
        <button @click=\${function (e) { log.push('btn ' + r.n + ' ' + this.tagName + ' ' + e.currentTarget.tagName); if (stop()) e.stopPropagation(); }}><b>x</b></button>
        <button disabled @click=\${() => log.push('disabled')}><i>y</i></button>
        <input @focus=\${() => log.push('focus ' + r.n)} />
      </li>\`, { key: 'id' })}</ul>\`;`);
  const el = host();
  el.append(m.App());
  const row = i => el.querySelectorAll('li')[i];
  row(1).querySelector('b').click();
  assert.deepEqual(m.log.splice(0), ['btn b BUTTON BUTTON', 'li b']);
  m.rows.update(l => [l[0], { ...l[1], n: 'B' }]);
  row(1).querySelector('b').click();
  assert.deepEqual(m.log.splice(0), ['btn B BUTTON BUTTON', 'li B'], 'handlers see the current item');
  m.stop.set(true);
  row(0).querySelector('b').click();
  assert.deepEqual(m.log.splice(0), ['btn a BUTTON BUTTON']);
  row(0).querySelector('i').dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  assert.deepEqual(m.log.splice(0), ['li a'], 'disabled elements are skipped');
  row(1).querySelector('input').dispatchEvent(new window.FocusEvent('focus'));
  assert.deepEqual(m.log.splice(0), ['focus B'], 'non-bubbling events get a listener per row');
});

test('fast list events: a throwing handler does not stop the outer ones; elements after a hole are found', async () => {
  const m = await load(H + `
    export const log = [];
    export const rows = signal([{ id: 1, icon: null }]);
    export const ul = html\`<ul>\${each(rows(), r => html\`<li @click=\${() => log.push('li')}>\${r.icon}<a @click=\${() => { throw new Error('boom'); }}>x</a></li>\`, { key: 'id' })}</ul>\`;`);
  const el = host();
  el.append(m.ul);
  m.rows.set([{ id: 1, icon: document.createElement('span') }]); // an element before <a>
  const later = [], realSetTimeout = globalThis.setTimeout;
  globalThis.setTimeout = fn => later.push(fn);
  try {
    el.querySelector('a').click();
  } finally {
    globalThis.setTimeout = realSetTimeout;
  }
  assert.deepEqual(m.log, ['li']);
  assert.throws(later[0], /boom/);
});

test('generic each: a row is kept while its key stays; the item and index it reads update in place', async () => {
  const m = await load(H + `
    export const log = [];
    export const rows = signal([1, 2, 3].map(id => ({ id, n: 'r' + id })));
    export const ul = html\`<ul>\${each(rows(), (r, i) => {
      onCleanup(() => log.push('dispose ' + r.id));
      return html\`<li title=\${r.n}>\${i}:\${r.n}</li>\`;
    }, { key: 'id' })}</ul>\`;`);
  const [a, b, c] = m.ul.children;
  assert.equal(m.ul.textContent, '0:r11:r22:r3');
  m.rows.update(l => l.filter(r => r.id !== 2));
  assert.equal(m.ul.textContent, '0:r11:r3');
  assert.deepEqual(m.log.splice(0), ['dispose 2'], 'only the removed row is disposed');
  assert.deepEqual([...m.ul.children], [a, c], 'row 3 moved and kept its element; its index updated');
  m.rows.update(l => [{ id: 1, n: 'one' }, l[1]]);
  assert.equal(m.ul.textContent, '0:one1:r3');
  assert.equal(m.ul.children[0], a, 'a replaced item updates its row in place');
  assert.equal(a.title, 'one');
  assert.deepEqual(m.log, []);
  m.rows.update(l => [l[1], l[0]]);
  assert.equal(m.ul.textContent, '0:r31:one');
  assert.deepEqual([...m.ul.children], [c, a]);
  m.rows.set([]);
  assert.equal(m.ul.innerHTML, '');
  assert.deepEqual(m.log.sort(), ['dispose 1', 'dispose 3']);
});

test('generic each: what a row creates (an editor in onMount / ref) survives item replacement', async () => {
  const m = await load(H + `
    import { onMount } from '@hidemikimura/vanji';
    export const made = [], seen = [];
    export const rows = signal([{ id: 1, text: 'a' }]);
    export const ul = html\`<ul>\${each(rows(), d => {
      let box;
      onMount(() => made.push(box));
      return html\`<li><div ref=\${el => (box = el)}></div><button @click=\${() => seen.push(d.text)}>\${d.text}</button></li>\`;
    }, { key: 'id' })}</ul>\`;`);
  host().append(m.ul);
  await new Promise(r => setTimeout(r));
  const box = m.ul.querySelector('div');
  m.rows.set([{ id: 1, text: 'b' }]);
  await new Promise(r => setTimeout(r));
  assert.equal(m.ul.querySelector('div'), box);
  assert.equal(m.made.length, 1, 'created once');
  m.ul.querySelector('button').click();
  assert.deepEqual(m.seen, ['b'], 'handlers see the current item');
  assert.equal(m.ul.querySelector('button').textContent, 'b');
});

test('generic each: multi-node rows are kept too; a named row component or a destructured item still recreates', async () => {
  const m = await load(H + `
    export const rows = signal([{ id: 1, n: 'a' }]);
    export const two = html\`<dl>\${each(rows(), r => html\`<dt>\${r.n}</dt><dd>-</dd>\`, { key: 'id' })}</dl>\`;
    const Row = r => html\`<li>\${r.n}</li>\`;
    export const named = html\`<ul>\${each(rows(), Row, { key: 'id' })}</ul>\`;
    export const destructured = html\`<ul>\${each(rows(), ({ n }) => { return html\`<li>\${n}</li>\`; }, { key: 'id' })}</ul>\`;`);
  const dt = m.two.firstChild, li = m.named.firstChild, li2 = m.destructured.firstChild;
  m.rows.set([{ id: 1, n: 'b' }]);
  assert.equal(m.two.textContent, 'b-');
  assert.equal(m.two.firstChild, dt);
  assert.equal(m.named.textContent, 'b');
  assert.notEqual(m.named.firstChild, li);
  assert.equal(m.destructured.textContent, 'b');
  assert.notEqual(m.destructured.firstChild, li2);
});

test('compiler: an inline generic row reads its item and index through getters', () => {
  const out = c("const rows = signal([]); html`<ul>${each(rows(), (r, i) => { const label = r.n; return html`<li @click=${() => pick(r)}>${i}:${r.n}${label}</li>`; }, { key: 'id' })}</ul>`;");
  assert.match(out.code, /_\$each\(\(\) => \(rows\(\)\), \(_\$\$it, _\$\$ix\) => \{ const label = _\$\$it\(\)\.n;/);
  assert.match(out.code, /pick\(_\$\$it\(\)\)/);
  assert.match(out.code, /_\$effect\(\(\) => \{ let _\$\$t; if \(_\$\$g0 !== \(_\$\$t = \(_\$\$ix\(\)\)\)\)[^}]*\} if \(_\$\$g1 !== \(_\$\$t = \(_\$\$it\(\)\.n\)\)\)/, 'holes that read only the item / index share one effect');
  assert.match(out.code, /\{ key: 'id' \}, 3\)/, 'flags: index (1) + live item (2)');
});

test('each(): randomised updates always match a fresh render (fast and generic rows)', async () => {
  const m = await load(H + `
    export const rows = signal([]);
    export const sel = signal(0), suffix = signal('');
    export const alive = new Set();
    export const fast = html\`<ul>\${each(rows(), (r, i) => html\`<li class=\${sel() === r.id ? 'on' : ''}>\${i}:\${r.id}\${suffix()}</li>\`, { key: 'id' })}</ul>\`;
    export const generic = html\`<ul>\${each(rows(), (r, i) => {
      const token = { id: r.id }; alive.add(token); onCleanup(() => alive.delete(token));
      return html\`<li>\${i}:\${r.id}</li>\`;
    }, { key: 'id' })}</ul>\`;
    export const two = html\`<dl><dt>head</dt>\${each(rows(), r => html\`<dt>\${r.id}</dt><dd>-</dd>\`, { key: 'id' })}<dd>tail</dd></dl>\`;
    export const cond = signal(true);
    export const wrapped = html\`<div>\${when(cond(), html\`<p>\${each(rows(), r => html\`<b>\${r.id}</b>\`, { key: r => r.id })}</p>\`, 'off')}</div>\`;`);
  let seed = 7, next = 1;
  const rnd = n => (seed = (seed * 48271) % 2147483647) % n;
  let cur = [];
  for (let step = 0; step < 500; step++) {
    const c = cur.slice(), op = rnd(10);
    if (op === 0) c.push({ id: next++ }, { id: next++ });
    else if (op === 1) c.unshift({ id: next++ });
    else if (op === 2 && c.length) c.splice(rnd(c.length), 1);
    else if (op === 3 && c.length > 1) { const a = rnd(c.length), b = rnd(c.length); [c[a], c[b]] = [c[b], c[a]]; }
    else if (op === 4) c.reverse();
    else if (op === 5 && c.length) c.splice(rnd(c.length), 0, { id: next++ });
    else if (op === 6 && c.length) { const i = rnd(c.length); c[i] = { id: c[i].id }; } // same key, new object
    else if (op === 7 && c.length > 2) c.push(...c.splice(rnd(c.length - 1), 2));
    else if (op === 8 && rnd(6) === 0) c.length = 0;
    else if (op === 9 && c.length) m.sel.set(c[rnd(c.length)].id);
    if (step % 37 === 0) m.cond.set(!m.cond.peek());
    if (step % 53 === 0) m.suffix.set('+' + step);
    cur = c;
    m.rows.set(cur);
    const s = m.suffix.peek(), on = m.sel.peek();
    assert.equal(m.fast.textContent, cur.map((r, i) => i + ':' + r.id + s).join(''), 'step ' + step);
    assert.deepEqual([...m.fast.children].map(li => li.className), cur.map(r => (r.id === on ? 'on' : '')), 'step ' + step);
    assert.equal(m.generic.textContent, cur.map((r, i) => i + ':' + r.id).join(''), 'step ' + step);
    assert.equal(m.two.textContent, 'head' + cur.map(r => r.id + '-').join('') + 'tail', 'step ' + step);
    assert.equal(m.wrapped.textContent, m.cond.peek() ? cur.map(r => r.id).join('') : 'off', 'step ' + step);
    assert.equal(m.alive.size, cur.length, 'step ' + step);
    assert.deepEqual([...m.alive].map(t => t.id).sort(), cur.map(r => r.id).sort(), 'step ' + step);
  }
});

test('review: row handlers run before the parent\'s own listeners; stopPropagation stops them', async () => {
  const m = await load(H + `
    export const log = [];
    export const rows = signal([{ id: 1 }]);
    export const ul = html\`<ul @click=\${() => log.push('ul')}>\${each(rows(), r => html\`<li @click=\${e => { log.push('li'); e.stopPropagation(); }}>x</li>\`, { key: 'id' })}</ul>\`;`);
  const el = host();
  el.append(m.ul);
  m.ul.querySelector('li').click();
  assert.deepEqual(m.log, ['li']);
});

test('review: events dispatched without bubbles still reach row handlers (and only their own element)', async () => {
  const m = await load(H + `
    export const log = [];
    export const rows = signal([{ id: 1 }]);
    export const ul = html\`<ul>\${each(rows(), r => html\`<li @input=\${() => log.push('li')}><input @input=\${() => log.push('input ' + r.id)} /></li>\`, { key: 'id' })}</ul>\`;`);
  host().append(m.ul);
  m.ul.querySelector('input').dispatchEvent(new window.Event('input'));
  assert.deepEqual(m.log, ['input 1']);
});

test('review: ref in a fast row belongs to the row (cleanups and effects survive other rows changing)', async () => {
  const m = await load(H + `
    import { effect } from '@hidemikimura/vanji';
    export const log = [];
    export const s = signal(0);
    export const rows = signal([{ id: 1 }]);
    export const ul = html\`<ul>\${each(rows(), r => html\`<li ref=\${el => { onCleanup(() => log.push('cleanup ' + r.id)); effect(() => { el.title = s(); }); }}>x</li>\`, { key: 'id' })}</ul>\`;`);
  m.rows.update(l => [...l, { id: 2 }]);
  assert.deepEqual(m.log, []);
  m.s.set(5);
  assert.equal(m.ul.children[0].title, '5');
  m.rows.update(l => l.slice(1));
  assert.deepEqual(m.log, ['cleanup 1']);
});

test('review: class on SVG rows, generated names do not collide, index defaults, == is not a selector', async () => {
  const m = await load(H + `
    const _t = '!', _i = 'I', _v = 'V';
    export const rows = signal([{ id: 1, c: 'a', n: 'x' }]);
    export const sel = signal('0');
    export const svg = html\`<svg>\${each(rows(), r => html\`<circle class=\${r.c} r="1" />\`, { key: 'id' })}</svg>\`;
    export const names = html\`<ul>\${each(rows(), _r => html\`<li>\${_r.n + _t + _i + _v}</li>\`, { key: 'id' })}</ul>\`;
    export const dflt = html\`<ul>\${each(rows(), (r, i = 0) => html\`<li>\${i}\${r.n}</li>\`, { key: 'id' })}</ul>\`;
    export const generic = html\`<ul>\${each(rows(), (r, i = 0) => { return html\`<li>\${i}\${r.n}</li>\`; }, { key: 'id' })}</ul>\`;
    export const loose = html\`<ul>\${each(rows(), r => html\`<li class=\${sel() == r.id ? 'on' : ''}>x</li>\`, { key: 'id' })}</ul>\`;`);
  assert.equal(m.svg.firstChild.getAttribute('class'), 'a');
  assert.equal(m.names.textContent, 'x!IV');
  m.rows.update(l => [{ ...l[0], n: 'y' }]);
  assert.equal(m.names.textContent, 'y!IV');
  m.rows.update(l => [{ id: 0, n: 'z' }, ...l]);
  assert.equal(m.dflt.textContent, '0z1y');
  assert.equal(m.generic.textContent, '0z1y');
  m.sel.set('1');
  assert.equal(m.loose.children[1].className, 'on');
});

test('review: when() with a component function builds it once', async () => {
  const m = await load(H + `
    export const s = signal(0), on = signal(true);
    export let built = 0;
    const Comp = () => { built++; const v = s(); return html\`<b>\${v}</b>\`; };
    export const el = html\`<div>\${when(on(), Comp)}</div>\`;
    export const count = () => built;`);
  m.s.set(1);
  m.s.set(2);
  assert.equal(m.el.textContent, '0', 'the component body ran once, untracked');
  assert.equal(m.count(), 1);
});

test('fast list: a text hole keeps working when its value switches between strings, nodes and empty', async () => {
  const m = await load(H + `
    export const rows = signal([{ id: 1, v: 'a' }]);
    export const ul = html\`<ul>\${each(rows(), r => html\`<li>\${r.v}</li>\`, { key: 'id' })}</ul>\`;`);
  const li = m.ul.firstElementChild;
  const set = v => m.rows.set([{ id: 1, v }]);
  set('b');
  assert.equal(li.innerHTML, 'b');
  const b = document.createElement('b');
  b.textContent = 'node';
  set(b);
  assert.equal(li.innerHTML, '<b>node</b>');
  set('c');
  assert.equal(li.innerHTML, 'c');
  set('');
  assert.equal(li.innerHTML, '');
  set('d');
  assert.equal(li.innerHTML, 'd');
  set(7);
  assert.equal(li.innerHTML, '7');
  set(['x', 'y']);
  assert.equal(li.innerHTML, 'xy');
  set('e');
  assert.equal(li.innerHTML, 'e');
  assert.equal(li.childNodes.length, 1);
  assert.equal(m.ul.firstElementChild, li, 'the row is kept');
});

test('fast list: a selection binding is not re-evaluated when an item is replaced, unless it reads the row', async () => {
  const m = await load(H + `
    export const rows = signal([{ id: 1, cls: 'x' }, { id: 2, cls: 'y' }]);
    export const sel = signal(1);
    export let reads = 0;
    const s = () => (reads++, sel());
    export const plain = html\`<ul>\${each(rows(), r => html\`<li class=\${s() === r.id ? 'on' : ''}>\${r.cls}</li>\`, { key: 'id' })}</ul>\`;
    export const mixed = html\`<ul>\${each(rows(), r => html\`<li class=\${sel() === r.id ? r.cls : ''} ?hidden=\${sel() === r.id}></li>\`, { key: 'id' })}</ul>\`;`);
  assert.equal(m.plain.children[0].className, 'on');
  const before = m.reads;
  m.rows.update(l => [{ ...l[0], cls: 'z' }, l[1]]);
  assert.equal(m.plain.children[0].textContent, 'z');
  assert.equal(m.reads, before, 'replacing an item does not read the selection again');
  assert.equal(m.plain.children[0].className, 'on');
  assert.equal(m.mixed.children[0].className, 'z', 'a branch that reads the row follows the item');
  m.sel.set(2);
  assert.equal(m.plain.children[0].className, '');
  assert.equal(m.plain.children[1].className, 'on');
  assert.equal(m.mixed.children[0].className, '');
  assert.equal(m.mixed.children[1].className, 'y');
  assert.deepEqual([...m.mixed.children].map(li => li.hidden), [false, true]);
});
