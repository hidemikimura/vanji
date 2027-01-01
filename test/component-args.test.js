// What llms.txt promises about holes and about arguments of components: the ways to write a hole do not differ,
// the ways to pass a signal to a component do.
import test from 'node:test';
import assert from 'node:assert/strict';
import { load, host } from './helper.js';

const HEAD = "import { html, signal, mount, each } from '@hidemikimura/vanji'; export const n = signal(1); const f = () => n();\n";

/** Mount `App` of a module, call `check(el, module)`, clean up. */
const mounted = async (body, check) => {
  const m = await load(HEAD + body + '\nexport const start = el => mount(App, el);');
  const el = host();
  const stop = m.start(el);
  check(el, m);
  stop();
  el.remove();
};

for (const hole of ['n()', '() => n()', 'f', 'n', 'f()'])
  test(`a hole follows the signal when written \${${hole}}, as text and as an attribute`, () =>
    mounted(`const App = () => html\`<p title=\${${hole}} ?hidden=\${${hole}}>\${${hole}}</p>\`;`, (el, { n }) => {
      const p = el.querySelector('p');
      assert.deepEqual([p.textContent, p.title, p.hidden], ['1', '1', true]);
      n.set(0);
      assert.deepEqual([p.textContent, p.title, p.hidden], ['0', '0', false]);
    }));

test('.prop is the exception: a function becomes the value, by name or as an arrow', () =>
  mounted('const App = () => html`<p .a=${n()} .b=${n} .c=${() => n()}></p>`;', (el, { n }) => {
    const p = el.querySelector('p');
    n.set(2);
    assert.equal(p.a, 2);
    assert.equal(p.b, n);
    assert.equal(typeof p.c, 'function');
  }));

test('so is a hole of a list row: a function given by name is not followed', async () => {
  const row = hole => `const App = () => html\`<ul>\${each([1], r => html\`<li title=\${${hole}}>\${${hole}}</li>\`)}</ul>\`;`;
  for (const [hole, title, text] of [['n()', '2', '2'], ['() => n()', '2', '2'], ['f', '() => n()', '1']]) // the attribute gets its source
    await mounted(row(hole), (el, { n }) => {
      n.set(2);
      const li = el.querySelector('li');
      assert.deepEqual([li.title, li.textContent], [title, text], hole);
    });
});

// C counts how often it is created and has an input, whose text shows whether the component was kept
const C = 'export const made = { count: 0 }; const C = v => { made.count++; return html`<label><b>${v}</b><input></label>`; };\n';
const PASSED = [
  ['A. C(n()) in a hole: created again', 'const App = () => html`<p>${C(n())}</p>`;', { shown: '2', created: 2, typed: '' }],
  ['A. with a value made from n()', 'const App = () => html`<p>${C(String(n()))}</p>`;', { shown: '2', created: 2, typed: '' }],
  ['B. C(() => n()) in a hole: only the text changes', 'const App = () => html`<p>${C(() => n())}</p>`;', { shown: '2', created: 1, typed: 'x' }],
  ['B. C(n) in a hole: the same', 'const App = () => html`<p>${C(n)}</p>`;', { shown: '2', created: 1, typed: 'x' }],
  ['C. C(n()) before the template: never follows', 'const App = () => { const h = C(String(n())); return html`<p>${h}</p>`; };', { shown: '1', created: 1, typed: 'x' }],
  ['D. return C(n()): never follows', 'const App = () => C(String(n()));', { shown: '1', created: 1, typed: 'x' }],
  ['C with a getter follows', 'const App = () => { const h = C(() => n()); return html`<p>${h}</p>`; };', { shown: '2', created: 1, typed: 'x' }],
  ['D with a getter follows', 'const App = () => C(() => n());', { shown: '2', created: 1, typed: 'x' }],
];
for (const [title, app, expected] of PASSED)
  test(title, () =>
    mounted(C + app, (el, { n, made }) => {
      el.querySelector('input').value = 'x';
      n.set(2);
      assert.deepEqual({ shown: el.querySelector('b').textContent, created: made.count, typed: el.querySelector('input').value }, expected);
    }));

test('the first letter decides: a lower-case helper is tracked by its hole, a component is not', () => {
  const body = name => `export const made = { count: 0 }; const ${name} = () => { made.count++; const x = n.peek() + 0 * n(); return html\`<b>\${x}</b>\`; }; const App = () => html\`<p>\${${name}()}</p>\`;`;
  const run = (name, shown, created) =>
    mounted(body(name), (el, { n, made }) => {
      n.set(2);
      assert.deepEqual([el.textContent, made.count], [shown, created]);
    });
  return Promise.all([run('Card', '1', 1), run('card', '2', 2)]);
});

const STALE = [
  ['returned by a list row', 'const App = () => html`<p>${each([1], r => C(n()))}</p>`;', '1'],
  ['through a component argument', 'const Page = h => html`<section>${h}</section>`; const App = () => { const h = C(n()); return html`<p>${Page(h)}</p>`; };', '1'],
  ['returned by a tracked helper', 'const view = () => C(n()); const App = () => html`<p>${view()}</p>`;', '2'],
];
for (const [title, app, shown] of STALE)
  test(`C(n()) ${title} shows ${shown === '1' ? 'the old' : 'the new'} value`, () =>
    mounted(C + app, (el, { n }) => {
      n.set(2);
      assert.equal(el.querySelector('b').textContent, shown);
    }));
const APP = "import { errorBoundary, provide, context } from '@hidemikimura/vanji/app'; const X = context('X');\n";
for (const around of ["errorBoundary(() => C(n()), { fallback: () => '' })", 'provide(X, 1, () => C(n()))'])
  for (const [place, app, shown] of [['returned', around, '1'], ['in a hole', `html\`<p>\${${around}}</p>\``, '2']])
    test(`C(n()) in ${around.split('(')[0]}() ${place} shows ${shown === '1' ? 'the old' : 'the new'} value`, () =>
      mounted(`${APP}${C}const App = () => ${app};`, (el, { n }) => {
        n.set(2);
        assert.equal(el.querySelector('b').textContent, shown);
      }));
test('C(n() + 1) in a when() branch is not created again while the condition stays', () =>
  mounted("import { when } from '@hidemikimura/vanji';" + C + 'const App = () => html`<p>${when(n() > 0, C(n() + 1))}</p>`;', (el, { n, made }) => {
    n.set(2);
    assert.deepEqual([el.querySelector('b').textContent, made.count], ['2', 1]);
  }));
