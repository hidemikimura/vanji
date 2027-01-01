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

cases('component-argument-snapshot: reported', ['component-argument-snapshot'], [
  'const A = () => { const h = Card({ title: String(n()) }); return html`<p>${h}</p>`; };',
  'const A = () => Card({ title: String(n()) });',
  'const A = () => { console.log(1); return Card(n()); };',
  'function A() { return Card(`n: ${n()}`, "x"); }',
  'import { Header } from "./header"; const A = () => Header({ title: n() });',
  'const Header = p => html`<h1>${p.title}</h1>`; const A = () => { const h = Header({ title: n() }); return html`<p>${h}</p>`; };',
  'const A = () => Page({ header: Header({ title: n() }) }, [Body()]);', // inside another component
  'const A = () => { const h = Header(n()); return Page([h]); };',
  'const A = () => { const h = Header(n()); return html`<p>${Page(h)}${when(open(), h)}</p>`; };',
  'const A = p => (p.small ? Small(n()) : Big(1));',
  'const A = () => Card({ ...list()[0] });',
  'const h = Card(n()); const A = () => html`<p>${h}</p>`;',
  'mount(() => Card(n()), document.body);',
  'const A = () => html`<ul>${each(list(), r => Row(r.id, n()), { key: "id" })}</ul>`;',
  'const A = () => { const r = resource(() => 1, load); return Card({ rows: r.data() }); };',
  'const A = () => errorBoundary(() => Card(n()), { fallback });', // not in a hole: not tracked either
  'const A = () => provide(C, 1, () => errorBoundary(() => Card(n()), { fallback }));',
].map(b => `import { Card, Page, Body, Small, Big, Row, ${b.includes('Header }') || b.includes('const Header') ? '' : 'Header'} } from "./ui"; ${b}`));

cases('component-argument-snapshot: left alone', [], [
  'const A = () => Card({ title: () => String(n()) });', // a getter
  'const A = () => Card({ get title() { return n(); } });',
  'const A = () => Card({ title: n, total });', // the signal
  'const A = () => Card(n.peek());', // says it is intended
  'const A = () => Card(untrack(() => n()));',
  'const A = () => untrack(() => Card(n()));',
  'const A = () => Card({ initialValue: n(), defaultOpen: open() });', // the name says it
  'const A = () => html`<button @click=${() => { const c = Card(n()); dialog(c); }}></button>`;',
  'const A = () => Card({ onSave: () => save(n()) });',
  'const A = () => html`<p>${Card(n())}</p>`;', // in a hole: created again, see llms/reactivity.md
  'const A = () => html`<p>${Card(Body(n()))}</p>`;',
  'const view = () => Card(n()); html`<p>${view()}</p>`;', // a helper is tracked by its hole
  'const v = computed(() => Card(n()));',
  'effect(() => { const c = Card(n()); host.replaceChildren(c); });',
  'const Page2 = () => Card(n()); const v = computed(() => Page2());', // tracked by its caller
  'const A = () => html`<p>${errorBoundary(() => Card(n()), { fallback })}${provide(C, 1, () => Card(n()))}</p>`;', // tracked by the hole
  'const A = () => errorBoundary(() => Card(1), { fallback: () => Card(n()) });',
  'const A = () => { const x = n(); return Card(x); };', // named first: may be meant as the first value
  'const A = () => Card(createForm(n()));', // an unknown function may want the first value
  'const A = () => { const c = Card(n()); host.append(c); return html`<p></p>`; };', // not clear where it goes
  'const A = () => { let c = Card(n()); c = null; return html`<p>${c}</p>`; };',
  'const A = (n) => Card(n());', // a parameter, not the signal
  'const A = () => { const s = String(n.peek()); return html`<p>${s}</p>`; };',
  'const A = () => { const a = Card(b, n()), b = Card(a); return html`<p>${1}</p>`; };', // a cycle
].map(b => `import { Card, Body } from "./ui"; ${b}`));

test('component-argument-snapshot: position and the getter to write', () => {
  const at = body => warnings(body).map(w => [w.line, w.column, w.hint]);
  const [[line, column, hint]] = at('import { Card } from "./ui";\nconst A = () => Card({ title: String(n()) });');
  assert.deepEqual([line, column], [5, 37]);
  assert.match(hint, /Card\(\{ title: \(\) => … n\(\) … \}\).*n\.peek\(\)/);
  assert.match(at('import { Card } from "./ui"; const A = () => Card(n());')[0][2], /Card\(\(\) => n\(\)\)/);
});

const UI = 'import { Card, Body, Detail } from "./ui"; ';
cases('component-recreated: reported', ['component-recreated'], [
  'html`<p>${Card({ title: String(n()) })}</p>`;',
  'html`<p>${Card(`n: ${n()}`)}</p>`;',
  'html`<p>${Card({ rows: list().filter(r => r.t) })}</p>`;',
  'html`<p>${Card({ open: n() > 1 })}</p>`;',
  'html`<p>${Card({ texts: [n() + 1] })}</p>`;',
  'html`<p>${Card(Body(n() * 2))}</p>`;', // Body, and Card with it
  'html`<p>${open() ? Card(n() + 1) : ""}</p>`;',
  'html`<p>${provide(C, 1, () => Card(n() + 1))}</p>`;', // tracked by the hole
  'html`<p>${Detail(n(), total() + 1)}</p>`;', // n resets it, total should not
  'const Box = p => html`<b>${p.x}</b>`; html`<p>${Box({ x: n() + 1 })}</p>`;',
  'html`<ul>${each(list(), r => html`<li>${Card(r.t, n() + 1)}</li>`, { key: "id" })}</ul>`;',
].map(b => UI + b));
cases('component-recreated: left alone', [], [
  'html`<p>${Detail(n())}</p>`;', // a reset: recipes/tenant-switch.ts
  'html`<p>${Detail({ id: n() })}${Detail({ ...list() })}${Detail(list()[0].id)}${Detail(list()?.[0]?.id)}</p>`;',
  'const key = computed(() => Number(n())); html`<p>${Detail(key())}</p>`;', // a reset by a value made from a signal
  'html`<p>${Detail(n(), `no. ${n()}`)}</p>`;', // created again for n() anyway
  'html`<p>${Card({ title: () => String(n()) })}</p>`;',
  'html`<p>${Card({ get title() { return String(n()); } })}</p>`;',
  'html`<p>${Card(String(n.peek()))}${Card(untrack(() => n() + 1))}</p>`;',
  'html`<p>${Card({ initialText: String(n()) })}</p>`;',
  'html`<p>${card(n() + 1)}${String(n() + 1)}</p>`;', // helpers, not components
  'html`<p>${when(open(), Card(n() + 1))}</p>`;', // not created again: see "What the warnings cannot see"
  'html`<button @click=${() => show(Card(n() + 1))}></button>`;',
  'const A = n => html`<p>${Card(n() + 1)}</p>`;', // a parameter, not the signal
  'html`<p>${Card(format(n()))}</p>`;', // an unknown function
].map(b => UI + b));
test('component-recreated: the getter to write, and how to say that it is a reset', () => {
  const [w] = warnings(`${UI}html\`<p>\${Card({ title: String(n()) })}</p>\`;`);
  assert.match(w.message, /creates Card again whenever n\(\) changes/);
  assert.match(w.hint, /Card\(\{ title: \(\) => … n\(\) … \}\).*computed\(/);
});
