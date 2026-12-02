---
name: vanji
description: Build and edit web UIs with vanji (@hidemikimura/vanji), a compile-time html`` + signals framework for Vite. Use this skill whenever a project depends on @hidemikimura/vanji or imports from it, whenever you write or fix html`...` templates, signal(), computed(), each() or when() in such a project, or when the user asks to start a new app "with vanji" / "vanjiで" (vanji でアプリを作って、vanji のコンポーネントを書いて、など). Also use it to debug vanji compile errors ("[vanji] x.js:3:5 …") or UI that does not update.
---

# Building UIs with vanji

vanji compiles `html` tagged templates into direct DOM code at build time. There is no virtual DOM and
no re-render: a component is a plain function that runs **once** and returns real DOM nodes; signals
update exactly the parts of the DOM that read them. Almost everything that goes wrong comes from
expecting React-style re-renders, so keep that model in mind.

## First: read the spec of the installed version

The complete, version-matched API is shipped with the package. Read it before writing code, because it
is short (about 150 lines) and it is the source of truth when this skill and the package disagree:

    node_modules/@hidemikimura/vanji/llms.txt

If the package is not installed yet, set up the project first (below), then read it.

## Setting up a project

```sh
npm install @hidemikimura/vanji
npm install -D vite typescript        # TypeScript is optional
```

```js
// vite.config.ts (or .js) — the plugin is required: templates are compiled at build time
import { defineConfig } from 'vite';
import vanji from '@hidemikimura/vanji/vite';
export default defineConfig({ plugins: [vanji()] });
```

```html
<!-- index.html -->
<div id="app"></div>
<script type="module" src="/src/main.ts"></script>
```

```ts
// src/main.ts
import { html, signal, mount } from '@hidemikimura/vanji';

const App = () => {
  const count = signal(0);
  return html`<button @click=${() => count.update(n => n + 1)}>Clicked ${count()} times</button>`;
};
mount(App, document.getElementById('app')!);
```

Without the plugin, `html` throws "was not compiled" at runtime. In package.json use `"type": "module"`.

## The one rule

**A hole (`${…}`) whose expression calls a function is reactive. A hole without a call is set once.**

```ts
html`<p>${count()}</p>`                        // updates when count changes
html`<p class=${done() ? 'done' : ''}>…</p>`   // updates
html`<p>${total()}</p>`                        // updates, also for signals read inside total()
html`<p>${title}</p>`                          // set once (no call)
html`<input .value=${text()} />`               // property, updates
html`<button ?disabled=${!valid()}>Save</button>`  // boolean attribute, updates
html`<button @click=${save}>Save</button>`     // event listener (never reactive)
```

So: read signals by calling them, inside the hole. Reading a signal *outside* the template
(`const n = count();` at the top of the component) gives a snapshot that never changes.

Dependencies are tracked at runtime, so helper functions are fine: `${format(price())}` or `${label()}`
where `label = () => user().name.toUpperCase()`.

## Components

A component is a function returning `html`. Call it inside a hole. A call to a capitalised function in a
hole (`${Card(x)}`) runs the component **once**; signals it reads in its body do not rebuild it.

```ts
const Greeting = (name: () => string) => html`<h1>Hello ${name()}</h1>`;
const App = () => html`<main>${Greeting(userName)}</main>`;   // pass the signal, not userName()
```

Pass signals (or getter functions) to children that must update. Plain constants are fine as arguments
(`Column('todo', 'To do')`). Passing a changing value (`Greeting(userName())`) works too, but then the
whole child is created again whenever the value changes.

Derived state: use `computed(() => …)`, not an `effect` that writes another signal. A `computed` created
inside a component lives as long as the component, so "derive once, read in several holes" is simply:

```ts
const Column = (id: string) => {
  const mine = computed(() => cards().filter(c => c.column === id));   // filtered once per change
  return html`<section><h2>${mine().length}</h2><ul>${each(mine(), c => html`<li>${c.title}</li>`, { key: 'id' })}</ul></section>`;
};
```

`effect` is for side effects (localStorage, document.title, logging); it may return a cleanup function.
An `effect` at module level (outside any component) is fine and lives for the whole page.

State placement: keep state that several components share in module-level signals (`src/store.ts`);
keep state only one component uses inside that component.

`html` is typed as `Renderable` (it can be a node, a fragment or an array). When you need the element
itself (to hand it to a library), the single-root template returns that element: `html\`<div></div>\` as HTMLElement`.

## State is updated immutably

```ts
todos.update(list => [...list, newTodo]);                                // add
todos.update(list => list.filter(t => t.id !== id));                      // remove
todos.update(list => list.map(t => (t.id === id ? { ...t, done: !t.done } : t)));  // change one
```

`todos().push(x)` or `t.done = true` changes nothing on screen: the signal still holds the same object.
Keep shared state in module-level signals (for example `src/store.ts`) and import them where needed.

## Lists

```ts
html`<ul>${each(todos(), t => html`
  <li class=${t.done ? 'done' : ''}>
    <input type="checkbox" .checked=${t.done} @change=${() => toggle(t.id)} />
    ${t.title}
    <button @click=${() => remove(t.id)}>×</button>
  </li>`, { key: 'id' })}</ul>`
```

- `each(items, row, { key })` must be written **directly** as the content of a hole. The items are any
  expression that calls a function: `todos()`, a computed (`visible()`), or a helper (`byColumn(id)`).
- The key is a property name or a function (`t => t.id`). It is optional: without it the item itself is
  the key, which is right for lists of strings or numbers (`each(categories(), c => html\`<option>${c}</option>\`)`).
- A row is kept while its key stays; replacing the item object updates only the parts that changed.
  So DOM created in a row (an editor, a chart) survives updates.
- Fastest rows: an inline arrow `t => html\`<li>…</li>\`` with **one root element** whose holes read item
  fields directly (`${t.title}`, `class=${t.done ? 'done' : ''}`, `?disabled=${t.column === 'done'}`).
  A hole that calls a function inside a row (`${format(t.price)}`) works but costs one effect per row;
  for long lists prefer reading fields inline. Other shapes (block body, several roots, nested
  templates) also work.
- Moving an item from one `each` list to another (kanban columns) removes its row from the first list
  and creates a new one in the second; DOM created inside the old row is not carried over.
- `each` can sit next to static content, for example inside a `<select>` after a fixed
  `<option value="">All</option>`; `.value` on that `<select>` is applied after its options exist.
- Selection: `class=${selected() === row.id ? 'on' : ''}` touches only two rows when `selected` changes.
- The second row parameter is the index, a plain number.
- Write `r => Row(r)`, not `each(items(), Row, …)`, and do not destructure the item (`({ id }) =>`):
  those forms recreate the row whenever its item is replaced.

## Conditionals

```ts
${when(loggedIn(), html`<p>Welcome</p>`, html`<button @click=${login}>Sign in</button>`)}
${error() ? html`<p class="error">${error()}</p>` : ''}
```

`when` rebuilds only when the condition flips between truthy and falsy (it must be directly in a hole).
Its branches are created lazily: a branch is built when it becomes active, and built again after each
flip. While a branch stays open it is **not** rebuilt, so content that must follow a signal reads it in
its own holes:

```ts
// a detail panel that stays open while the selection changes
${when(selected(), html`<aside>
  <h2>${selected()?.name}</h2>
  <p>${selected()?.description}</p>
  <button @click=${() => selectedId.set(null)}>×</button>
</aside>`)}
```

There is no TypeScript narrowing inside a branch (it is a separate expression), so use `?.` as above, or
move the content into a component that takes the signal. A ternary rebuilds whenever anything it reads
changes; both are fine for small content.

## Events and forms

`@event=${handler}` is a plain `addEventListener`. There are no modifiers: call `e.preventDefault()`
yourself. Two-way input is explicit:

```ts
html`<form @submit=${(e: Event) => { e.preventDefault(); add(); }}>
  <input .value=${text()} @input=${(e: Event) => text.set((e.target as HTMLInputElement).value)} />
  <button ?disabled=${!text().trim()}>Add</button>
</form>`
```

Inside list rows, handlers are delegated to the list's parent (capture phase): they run before the
parent's own listeners, and see the row's current item.

## DOM access, lifecycle, other libraries

- `ref=${el => …}` gets the element at creation (before it is in the document).
- `onMount(fn)` runs after the component's DOM is in the document: create editors, charts, maps there.
- `onCleanup(fn)` runs when the component / list row / `when` branch is removed: destroy them there.
- Give a library an empty element and never put template holes inside it; it owns its children.
- Inside a list row, a row `@keydown` on an ancestor of a third-party widget runs before the widget's
  own handlers (capture). Prefer putting such widgets outside rows, or avoid row events around them.

See `references/patterns.md` for full examples (todo app, fetching data, forms, child components,
third-party editors, testing).

## Other things to know

- A template whose root has a hole (`html\`${Header()}<main>…</main>\``) returns an **array**, not a Node.
  Use it in a hole, `each`, `when` or `mount` — not with `appendChild`.
- No `await` inside a hole: load data in `onMount` / an `effect`, store it in a signal, render the signal.
- The compiler rejects HTML the browser would rewrite: close every element (`<div />` is allowed), put
  `<tr>` inside `<tbody>`, no block elements inside `<p>`.
- `s.set` must be called on the signal: `promise.then(v => data.set(v))`, not `.then(data.set)`.
- There is no JSX, router, context or store library. Use plain modules and signals.

## Common mistakes

| Wrong | Right | Why |
| --- | --- | --- |
| `const n = count(); html\`${n}\`` | `html\`${count()}\`` | read inside the hole, or it is a snapshot |
| `todos().push(x)` / `t.done = true` | `todos.update(l => [...l, x])` / replace the item | the signal must get a new object |
| `each(todos, t => t.id, Row)` | `each(todos(), t => Row(t), { key: 'id' })` | items first, key in options |
| `const list = each(…)` | write `each(…)` in the hole | it is compiled in place |
| `effect(() => b.set(a() * 2))` | `const b = computed(() => a() * 2)` | derive instead of syncing |
| expecting a component to run again | put changing parts in holes that call signals | components run once |
| `@click.prevent=${f}` | call `e.preventDefault()` in the handler | no modifiers |
| `${row.label}` with `label` a signal | `${row.label()}` | call it to make it reactive |

## Checking your work

1. `npx vite build` compiles every template. A mistake is reported as
   `[vanji] src/file.ts:12:4 <message>` followed by a `hint:` line; apply the hint.
2. Check the behaviour in a browser (`npx vite` / `npx vite preview`), clicking through the flows you
   changed. A part that does not update almost always reads a signal outside a hole, or mutates state.
3. For automated tests, Vitest with `environment: 'jsdom'` works with the same plugin in its config.
