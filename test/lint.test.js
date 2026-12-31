// Warnings: what is reported, and - as important - what is left alone.
// The basic wrong / right pair of each rule is in llms/*.md and checked by docs.test.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import { compile } from '../compiler/index.js';
import { lintModule } from '../compiler/lint.js';

const IMPORT = "import { html, signal, computed, effect, untrack, each, when, mount, onMount, onCleanup } from '@hidemikimura/vanji';\n";
const APP = "import { resource, resourceCache, context, provide, inject, errorBoundary, lazy } from '@hidemikimura/vanji/app';\n";
const STATE = 'const n = signal(0), open = signal(false), list = signal([{ id: 1, t: "a" }]), total = computed(() => n() + 1);\n';
const warnings = body => compile(`${IMPORT}${APP}${STATE}${body}\nhtml\`<i></i>\`;`).warnings;
const codes = body => warnings(body).map(w => w.code);
const cases = (title, expected, bodies) =>
  test(title, () => {
    for (const b of bodies) assert.deepEqual(codes(b), expected, b);
  });

test('a warning has a code, a position, the cause and a hint', () => {
  const [w] = warnings('list().push(1);');
  assert.equal(w.code, 'signal-mutated');
  assert.deepEqual([w.line, w.column], [4, 0]);
  assert.match(w.message, /`list` in place/);
  assert.match(w.hint, /list\.update\(/);
});

cases('signal-snapshot: reported', ['signal-snapshot'], [
  'const A = () => { const x = n(); return html`<p>${x}</p>`; };',
  'function A() { const { t } = list()[0]; return html`<p title=${t}></p>`; }',
  'const A = () => { const x = String(n()); return html`<p class="a ${x}"></p>`; };',
  'const A = () => { const x = list().filter(i => i.t); return html`<ul>${each(x, i => html`<li>${i.t}</li>`)}</ul>`; };',
  'const A = () => { const x = list(); return html`<ul>${x.map(i => html`<li>${i.t}</li>`)}</ul>`; };',
  'const A = () => { const x = total() > 1; return html`<p>${when(x, html`<b></b>`)}</p>`; };',
  'const x = n(); const A = () => html`<p>${x}</p>`;',
  'mount(() => { const x = n(); return html`<p>${x}</p>`; }, document.body);',
  'const A = () => html`<ul>${each(list(), r => { const on = open(); return html`<li ?hidden=${on}>${r.t}</li>`; }, { key: "id" })}</ul>`;',
]);

cases('signal-snapshot: left alone', [], [
  'const A = () => { const x = n.peek(); return html`<p>${x}</p>`; };', // says it is intended
  'const A = () => { const x = untrack(() => n()); return html`<p>${x}</p>`; };',
  'const view = () => { const x = n(); return html`<p>${x}</p>`; }; html`<p>${view()}</p>`;', // tracked helper
  'const v = computed(() => { const x = n(); return html`<p>${x}</p>`; });',
  'const A = () => { const x = n(); return html`<button @click=${() => alert(x)}></button>`; };', // not shown
  'const A = () => { const x = n(); console.log(x); return html`<p></p>`; };',
  'const A = () => { const draft = signal(n()); return html`<p>${draft()}</p>`; };', // seeds local state
  'const A = () => { const form = createForm(n()); return html`<p>${form.name()}</p>`; };',
  'const A = () => { const x = n(); return html`<p>${Editor(x)}</p>`; };', // an initial value for a child
  'const A = () => { const f = () => n(); return html`<p>${f()}</p>`; };',
  'const A = (n) => { const x = n(); return html`<p>${x}</p>`; };', // a parameter, not the signal
  'const A = () => { let x = n(); x = 2; return html`<p>${x}</p>`; };',
  'const A = () => html`<ul>${each(list(), r => { const id = r.id; return html`<li>${id}</li>`; }, { key: "id" })}</ul>`;', // the key cannot change
  'const A = () => html`<ul>${each(list(), r => { const id = r.id; return html`<li>${id}</li>`; }, { key: r => r.id })}</ul>`;',
  'const A = () => html`<ul>${each(list(), r => { const t = r.t; return html`<li>${t}</li>`; })}</ul>`;', // keyed by the item itself
  'const ROWS = [{ id: 1, t: "a" }]; const A = () => html`<ul>${each(ROWS, r => { const t = r.t; return html`<li>${t}</li>`; }, { key: "id" })}</ul>`;',
]);

cases('component-conditional-return', ['component-conditional-return'], [
  'const A = () => (open() ? html`<a></a>` : html`<b></b>`);',
  'const A = () => { switch (n()) { case 1: return html`<a></a>`; default: return html`<b></b>`; } };',
  'const A = () => open() && html`<a></a>`;',
]);
cases('component-conditional-return: left alone', [], [
  'const A = props => { if (!props.x) return null; return html`<a></a>`; };',
  'const A = () => { const f = () => { if (open()) return; n.set(1); }; return html`<a @click=${f}></a>`; };',
  'const A = () => { if (open()) console.log(1); return html`<a></a>`; };',
  'const view = () => (open() ? html`<a></a>` : html`<b></b>`);',
  'const Total = () => { if (open()) return 1; return 2; };', // not a component
]);

cases('signal-mutated: reported', ['signal-mutated'], [
  'list()[0].t = "b";', 'list().sort();', 'delete list()[0].t;', 'list().length = 0;', 'list.peek().pop();',
  'const l = list(); l.push(1);', 'list().find(i => i.id === 1).t = "b";', 'list().forEach(i => { i.t = "b"; });',
  'for (const i of list()) i.n++;', 'list.update(l => { l.push(1); return l; });', 'Object.assign(list()[0], {});',
  'const u = signal({ a: { b: 1 }, tags: [] }); u().a.b = 2;', 'const u = signal({ tags: [] }); u().tags.push(1);',
  'const m = signal(new Map()); m().set(1, 2);', 'const m = signal(new Set()); m.update(s => s.add(1));',
  'const saved = JSON.parse("[]") ?? []; const s = signal(saved); s().push(1);',
  'const v = computed(() => list().filter(i => i.t)); v().sort();',
]);
cases('signal-mutated: left alone', [], [
  '[...list()].sort();', 'list().slice().sort();', 'list().filter(Boolean).push(1);', 'list.update(l => [...l, 1]);',
  'list.update(l => { const c = [...l]; c.push(1); return c; });', 'list().map(i => ({ ...i, t: 1 }));',
  'const el = signal(null); el().value = "x";', // may hold a DOM element
  'const r = signal(createRouter()); r().push("/x"); r().path = 1;', 'const w = signal(new Widget()); w().size = 1;',
  'const row = signal({ label: signal("") }); row().label.set("x");', // a signal inside an object
  '{ const list = () => []; list().push(1); }', 'const f = list => { list().push(1); };', // other bindings of that name
  'const m = signal(new Map()); m.update(x => new Map(x).set(1, 2)); m().get(1);',
]);

cases('signal-not-called: reported', ['signal-not-called'], [
  'if (open) n.set(1);', 'const x = n + 1;', 'const x = !open;', 'const x = `n: ${n}`;', 'const x = list.length;', 'list.map(i => i);',
  'const x = n === 0;', 'html`<p ?hidden=${!open}></p>`;', 'html`<input .value=${n}>`;', 'html`<p>${open ? 1 : 2}</p>`;',
]);
cases('signal-not-called: left alone', [], [
  'html`<p title=${n}>${n}</p>`;', 'html`<x-chart .data=${list}></x-chart>`;', 'html`<p .onDone=${n}></p>`;', 'Card(n);',
  'const same = n === total;', 'const t = typeof n;', '{ const open = true; if (open) n.set(1); }', 'const s = { n, open };',
]);

cases('detached-signal-method', ['detached-signal-method'], ['fetch("/x").then(n.set);', 'const { a } = { a: total.peek };']);
cases('detached-signal-method: left alone', [], ['n.set(1);', 'n.set.call(n, 1);', '{ const n = new Map(); list2.forEach(n.set); }']);
cases('computed-not-writable', ['computed-not-writable'], ['total.set(1);', 'total.update(x => x);']);

cases('effect-derives-signal', ['effect-derives-signal'], [
  'const d = signal(0); effect(() => { d.set(n() * 2); }); html`<p>${d()}</p>`;',
]);
cases('effect-derives-signal: left alone', [], [
  'const d = signal(0); effect(() => d.set(n())); html`<input @input=${e => d.set(e.target.value)}>`;', // a draft reset from outside
  'export const d = signal(0); effect(() => d.set(n()));', // may be written elsewhere
  'const d = signal(0); effect(() => d.set(n())); Child(d);',
  'const d = signal(0); effect(() => d.set(performance.now()));',
]);

cases('async functions in effect / computed', ['async-reactive-function'], ['effect(async () => { await n(); });', 'const c = computed(async function () { return n(); });']);
cases('async elsewhere is fine', [], ['onMount(async () => { await 1; n.set(1); });', 'const load = async () => { await 1; }; effect(() => { load(); });']);
cases('cleanup-after-await', ['cleanup-after-await'], ['onMount(async () => { await 1; onCleanup(() => {}); });']);
cases('cleanup-after-await: left alone', [], ['onMount(async () => { onCleanup(() => {}); await 1; });', 'const f = async () => { await 1; }; onCleanup(() => {});']);

cases('each-row-snapshot: reported', ['each-row-snapshot'], [
  'html`<ul>${each(list(), (r, i) => Row(() => r, i), { key: "id" })}</ul>`;',
  'html`<ul>${each(list(), r => { return Row({ label: r.t }); }, { key: "id" })}</ul>`;',
  'html`<ul>${each(list(), r => (r.id ? Row(r) : html`<hr>`), { key: "id" })}</ul>`;',
]);
cases('each-row-snapshot: left alone', [], [
  'html`<ul>${each(list(), r => Row(() => r), { key: "id" })}</ul>`;',
  'html`<ul>${each(list(), r => Row(r.id), { key: "id" })}</ul>`;',
  'html`<ul>${each(list(), r => html`<li>${Row(r)}</li>`, { key: "id" })}</ul>`;', // in a hole: created again
  'html`<ul>${each(list(), r => Row(untrack(() => r)), { key: "id" })}</ul>`;',
  'html`<ul>${each(["a"], r => Row(r), { key: "id" })}</ul>`;',
]);
cases('each-row-recreated: reported', ['each-row-recreated'], [
  'html`<ul>${each(list(), ({ t }) => html`<li></li>${t}`, { key: "id" })}</ul>`;',
  'html`<ul>${each(list(), (r, i = 0) => html`<li>${r.t}</li>`, { key: "id" })}</ul>`;',
]);
cases('each-row-recreated: left alone', [], [
  'html`<ul>${each(list(), ({ t }) => html`<li>${t}</li>`, { key: "id" })}</ul>`;', // fast list: updated in place
  'html`<ul>${each(["a", "b"], Row)}</ul>`;',
  'html`<ul>${each(list(), Row)}</ul>`;',
]);

cases('rows whose items cannot be replaced under their key are left alone', [], [
  'html`<ul>${each(list(), r => Row(r), { key: r => r })}</ul>`;',
  'html`<ul>${each(list(), Row, { key: r => r })}</ul>`;',
  'const P = { a: 1 }; html`<ul>${each(Object.entries(P), ([k, v]) => Cell(k, v), { key: e => e[0] })}</ul>`;',
  'const L = [{ id: 1 }]; html`<ul>${each(L.slice(0, 3), r => Row(r), { key: "id" })}${each(L.filter(Boolean), Row, { key: "id" })}</ul>`;',
  'html`<ul>${each(Array.from({ length: 5 }), (_, i) => Star(i))}</ul>`;',
  'html`<ul>${each(list(), r => Row(r), { key: r => `${r.id}:${r.version}` })}</ul>`;', // a new row per version
  'html`<ul>${each(list(), r => Row(r.user.id), { key: r => r.user.id })}</ul>`;',
]);
cases('a nested key does not excuse its neighbours', ['each-row-snapshot'], ['html`<ul>${each(list(), r => Row(r.user.name), { key: r => r.user.id })}</ul>`;']);

cases('objects in a signal that are not plain data are left alone', [], [
  'const s = signal({ router: createRouter(), user: null }); s().router.push("/x"); s().user.name = 1;',
  'const f = canvas => { const s = signal({ ctx: canvas.getContext("2d") }); s().ctx.fillStyle = "red"; };',
  'const f = el => { const s = signal([el]); s().forEach(e => { e.hidden = true; }); };',
]);
cases('an effect that builds on the previous value is left alone', [], ['const h = signal([]); effect(() => h.set([...untrack(() => h()), n()]));']);
cases('a capitalised function that is also called outside templates is left alone', [], [
  'const Home = () => { if (open()) return html`<a></a>`; return html`<b></b>`; }; const page = computed(() => Home());',
]);
cases('.value after an earlier hole in the tag', ['signal-not-called'], ['html`<input class=${"a"} @input=${e => n.set(e)} .value=${n}>`;']);
cases('cleanup-after-await: an await in another branch', [], ['onMount(async () => { if (open()) { await 1; return; } onCleanup(() => {}); });']);
cases('an async function passed by name', ['async-reactive-function'], ['const load = async () => { await 1; }; effect(load);']);

test('namespace and renamed imports are understood', () => {
  const ns = "import * as V from '@hidemikimura/vanji'; const s = V.signal([]); s().push(1); V.html`<p></p>`;";
  const as = "import { html, signal as sig } from '@hidemikimura/vanji'; const s = sig([]); s().push(1); html`<p></p>`;";
  for (const code of [ns, as]) assert.deepEqual(compile(code).warnings.map(w => w.code), ['signal-mutated']);
});

test('modules without templates are checked, other modules are not', () => {
  assert.deepEqual(lintModule("import { signal } from '@hidemikimura/vanji'; const s = signal([]); s().push(1);").map(w => w.code), ['signal-mutated']);
  assert.deepEqual(lintModule("import { signal } from 'other'; const s = signal([]); s().push(1); '@hidemikimura/vanji';"), []);
  assert.deepEqual(lintModule('const x: number = 1; // @hidemikimura/vanji'), []);
});

const RES = 'const r = resource(() => n(), id => load(id)); ';
cases('resource values are signals: snapshots, branches, detached and unwritable use', ['signal-snapshot'], [
  `const A = () => { ${RES} const x = r.data() ?? []; return html\`<ul>\${each(x, i => html\`<li>\${i.t}</li>\`)}</ul>\`; };`.replace(' ?? []', ''),
  'const A = () => { const { data } = resource(() => 1, load); const x = data(); return html`<p>${x}</p>`; };',
]);
cases('resource: a component that returns by status', ['component-conditional-return'], [
  `const A = () => { ${RES} if (r.status() === 'loading') return html\`<p>…</p>\`; return html\`<b></b>\`; };`,
  'const A = () => { const { status } = resource(() => 1, load); return status() === "error" ? html`<i></i>` : html`<b></b>`; };',
]);
cases('resource: used as a value', ['signal-not-called'], ['const { data } = resource(() => 1, load); if (!data) stop();']);
cases('resource: correct use is left alone', [], [
  `const A = () => { ${RES} const list = () => (r.status() === 'ready' ? r.data().map(i => html\`<li>\${i.t}</li>\`) : ''); return html\`<ul>\${list()}</ul>\`; };`,
  'const { refetch, data: users } = resource(() => 1, load); html`<button @click=${refetch}>${users()}</button>`;',
  'const A = () => { const r = other(); const x = r.data(); return html`<p>${x}</p>`; };',
  'const A = () => { const s = resource(n, load); const x = s.data.peek(); return html`<p>${x}</p>`; };',
]);
cases('resource / inject after an await', ['cleanup-after-await'], ['const A = async () => { await 1; const r = resource(() => 1, load); };', 'const A = async () => { await 1; inject(C); };']);
const CACHE = 'const users = resourceCache(load, { maxAge: 1 }); ';
cases('a resource of a cache is checked like resource()', ['signal-snapshot'], [
  `const A = () => { ${CACHE} const r = users.resource(() => 1); const x = r.data(); return html\`<p>\${x}</p>\`; };`,
  `const A = () => { ${CACHE} const { data } = users.resource(() => 1); const x = data(); return html\`<p>\${x}</p>\`; };`,
]);
cases('resourceCache after an await', ['cleanup-after-await'], [`const A = async () => { await 1; ${CACHE} };`, `${CACHE} const A = async () => { await 1; const r = users.resource(() => 1); };`]);
cases('resourceCache: left alone', [], [
  `const main = async () => { const cfg = await fetch('/c'); ${CACHE} mount(() => A(users, cfg), document.body); };`,
  `const A = () => { ${CACHE} const { data } = users.resource(() => 1); const save = async () => { await 1; users.invalidate(k => k === 1); }; return html\`<p @click=\${save}>\${data()}</p>\`; };`,
  'const A = ({ users }) => { const r = users.resource(() => 1); const x = r.data(); return html`<p>${x}</p>`; };',
]);
cases('component-not-called', ['component-not-called'], ['html`<p>${provide(C, 1, Screen)}</p>`;', 'html`<p>${errorBoundary(Screen, { fallback })}</p>`;']);
cases('component-not-called: left alone', [], ['html`<p>${provide(C, 1, () => Screen())}</p>`;', 'const P = children => html`<p>${provide(C, 1, children)}</p>`;']);
cases('created-in-function', ['created-in-function'], ['const A = () => { const C = context("C"); return html`<p></p>`; };', 'const A = () => { const B = lazy(() => import("./b")); return html`<p>${B()}</p>`; };']);
cases('created at module level', [], ['const C = context("C"), B = lazy(() => import("./b"));']);

test('a module that only uses the helpers is checked', () => {
  assert.deepEqual(lintModule("import { context } from '@hidemikimura/vanji/app'; export const F = () => context('C');").map(w => w.code), ['created-in-function']);
});

cases('each-row-snapshot: looks through errorBoundary() and provide()', ['each-row-snapshot'], [
  'html`<ul>${each(list(), r => errorBoundary(() => Row(r), { fallback }), { key: "id" })}</ul>`;',
  'html`<ul>${each(list(), r => provide(C, 1, () => errorBoundary(() => Row(r.t), { fallback })), { key: "id" })}</ul>`;',
]);
cases('helpers in rows and factories that are correct', [], [
  'html`<ul>${each(list(), r => errorBoundary(() => Row(() => r), { fallback }), { key: "id" })}</ul>`;',
  'html`<ul>${each(list(), r => html`<li>${errorBoundary(() => Row(r), { fallback })}</li>`, { key: "id" })}</ul>`;',
  'const page = load => lazy(load, { loading: Spinner }); const createStore = name => { const C = context(name); return () => inject(C); };',
  'mount(() => provide(C, 1, App), document.body);',
]);
