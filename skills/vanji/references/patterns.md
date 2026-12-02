# vanji patterns

Complete, working examples. Each one follows the rule: a hole that calls a function is reactive.

## Contents

1. Todo app with filters and localStorage
2. Loading data (fetch) with loading / error states
3. Forms and validation
4. Child components and shared state
5. Third-party widgets (editor, chart) in onMount
6. Tables with selection and sorting
7. Testing with Vitest

## 1. Todo app with filters and localStorage

```ts
import { html, signal, computed, effect, each, when, mount } from '@hidemikimura/vanji';

type Todo = { id: number; title: string; done: boolean };
type Filter = 'all' | 'active' | 'done';

const saved = JSON.parse(localStorage.getItem('todos') ?? '[]') as Todo[];
const todos = signal<Todo[]>(saved);
const filter = signal<Filter>('all');
const text = signal('');
let nextId = Math.max(0, ...saved.map(t => t.id)) + 1;

const visible = computed(() => {
  const f = filter();
  return todos().filter(t => (f === 'all' ? true : f === 'done' ? t.done : !t.done));
});
const left = computed(() => todos().filter(t => !t.done).length);

effect(() => localStorage.setItem('todos', JSON.stringify(todos())));   // side effect: persist

const add = (e: Event) => {
  e.preventDefault();
  const title = text().trim();
  if (!title) return;
  todos.update(l => [...l, { id: nextId++, title, done: false }]);
  text.set('');
};
const toggle = (id: number) => todos.update(l => l.map(t => (t.id === id ? { ...t, done: !t.done } : t)));
const remove = (id: number) => todos.update(l => l.filter(t => t.id !== id));

const FilterButton = (f: Filter) =>
  html`<button class=${filter() === f ? 'active' : ''} @click=${() => filter.set(f)}>${f}</button>`;

const App = () => html`
  <section>
    <form @submit=${add}>
      <input placeholder="What needs doing?" .value=${text()}
        @input=${(e: Event) => text.set((e.target as HTMLInputElement).value)} />
    </form>
    <ul>${each(visible(), t => html`
      <li class=${t.done ? 'done' : ''}>
        <input type="checkbox" .checked=${t.done} @change=${() => toggle(t.id)} />
        <span>${t.title}</span>
        <button @click=${() => remove(t.id)}>×</button>
      </li>`, { key: 'id' })}</ul>
    <footer>
      <span>${left()} left</span>
      ${FilterButton('all')} ${FilterButton('active')} ${FilterButton('done')}
      ${when(todos().length === 0, html`<p>Nothing to do.</p>`)}
    </footer>
  </section>`;

mount(App, document.getElementById('app')!);
```

Notes: `FilterButton` is called once per button; its `class` hole reads `filter()`, so it updates by
itself. `visible()` is a computed, so the list only diffs when the todos or the filter change.

## 2. Loading data with loading / error states

```ts
type User = { id: number; name: string; email: string };

const UserList = () => {
  const users = signal<User[]>([]);
  const loading = signal(true);
  const error = signal<string | null>(null);

  onMount(async () => {
    try {
      const res = await fetch('/api/users');
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      users.set(await res.json());
    } catch (e) {
      error.set(e instanceof Error ? e.message : 'Failed to load');
    } finally {
      loading.set(false);
    }
  });

  return html`<div>
    ${loading() ? html`<p>Loading…</p>` : ''}
    ${error() ? html`<p class="error">${error()}</p>` : ''}
    <ul>${each(users(), u => html`<li>${u.name} <small>${u.email}</small></li>`, { key: 'id' })}</ul>
  </div>`;
};
```

`await` is not allowed inside a hole; do the async work in `onMount` (or an event handler) and set
signals. To reload when a parameter changes, use an `effect` that reads the parameter signal and starts
the request; ignore responses that arrive after a newer request started.

## 3. Forms and validation

```ts
const SignupForm = () => {
  const email = signal('');
  const password = signal('');
  const touched = signal(false);
  const emailError = computed(() => (/^\S+@\S+\.\S+$/.test(email()) ? '' : 'Enter a valid email'));
  const passwordError = computed(() => (password().length >= 8 ? '' : 'At least 8 characters'));
  const valid = computed(() => !emailError() && !passwordError());
  const value = (e: Event) => (e.target as HTMLInputElement).value;

  const submit = (e: Event) => {
    e.preventDefault();
    touched.set(true);
    if (valid()) console.info('submit', { email: email() });
  };

  return html`<form @submit=${submit} novalidate>
    <label>Email <input type="email" .value=${email()} @input=${(e: Event) => email.set(value(e))} /></label>
    ${touched() && emailError() ? html`<p class="error">${emailError()}</p>` : ''}
    <label>Password <input type="password" .value=${password()} @input=${(e: Event) => password.set(value(e))} /></label>
    ${touched() && passwordError() ? html`<p class="error">${passwordError()}</p>` : ''}
    <button ?disabled=${touched() && !valid()}>Sign up</button>
  </form>`;
};
```

## 4. Child components and shared state

```ts
// src/store.ts — shared state lives in modules
import { signal, computed } from '@hidemikimura/vanji';
export const cart = signal<{ id: number; name: string; qty: number }[]>([]);
export const cartCount = computed(() => cart().reduce((n, i) => n + i.qty, 0));
export const addToCart = (id: number, name: string) =>
  cart.update(l => (l.some(i => i.id === id) ? l.map(i => (i.id === id ? { ...i, qty: i.qty + 1 } : i)) : [...l, { id, name, qty: 1 }]));

// src/Header.ts — a child reads shared signals itself
import { html } from '@hidemikimura/vanji';
import { cartCount } from './store';
export const Header = (title: string) => html`<header><h1>${title}</h1><span>Cart: ${cartCount()}</span></header>`;

// src/ProductCard.ts — props that change are passed as signals / getters
export const ProductCard = (p: { id: number; name: string }, onAdd: (id: number, name: string) => void) =>
  html`<article><h2>${p.name}</h2><button @click=${() => onAdd(p.id, p.name)}>Add</button></article>`;
```

A component runs once. If a prop changes over time, pass the signal (`Header(titleSignal)` and read
`title()` inside), or a getter (`() => x()`).

## 5. Third-party widgets in onMount

```ts
import { html, effect, onMount, onCleanup } from '@hidemikimura/vanji';
import { EditorView, basicSetup } from 'codemirror';

export const Editor = (doc: { (): string; set(v: string): void }) => {
  const host = html`<div class="editor"></div>` as HTMLElement;   // one root: this is the element; empty: the library owns its children
  let view: EditorView | undefined;
  onMount(() => {
    view = new EditorView({
      doc: doc(),
      parent: host,
      extensions: [basicSetup, EditorView.updateListener.of(u => {
        if (u.docChanged) doc.set(u.state.doc.toString());          // editor -> signal
      })],
    });
  });
  effect(() => {                                                    // signal -> editor
    const v = doc();
    if (view && v !== view.state.doc.toString())
      view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: v } });
  });
  onCleanup(() => view?.destroy());
  return host;
};
```

The same pattern fits charts and maps: create in `onMount`, sync with an `effect`, destroy in
`onCleanup`. Inside list rows the widget survives item updates (rows are kept while their key stays).

## 6. Tables with selection and sorting

```ts
type Row = { id: number; name: string; score: number };
const rows = signal<Row[]>([]);
const selected = signal(0);
const sortKey = signal<keyof Row>('name');
const sorted = computed(() => {
  const k = sortKey();
  return rows().slice().sort((a, b) => (a[k] < b[k] ? -1 : a[k] > b[k] ? 1 : 0));
});

const Table = () => html`<table>
  <thead><tr>
    <th @click=${() => sortKey.set('name')}>Name</th>
    <th @click=${() => sortKey.set('score')}>Score</th>
  </tr></thead>
  <tbody>${each(sorted(), r => html`
    <tr class=${selected() === r.id ? 'selected' : ''} @click=${() => selected.set(r.id)}>
      <td>${r.name}</td><td>${r.score}</td>
    </tr>`, { key: 'id' })}</tbody>
</table>`;
```

`<tr>` must be inside `<tbody>` / `<thead>`. Sorting creates a new array; rows are moved, not rebuilt.
The `selected() === r.id` form is optimised to touch only the two affected rows.

## 7. Testing with Vitest

```ts
// vitest.config.ts
import { defineConfig } from 'vitest/config';
import vanji from '@hidemikimura/vanji/vite';
export default defineConfig({ plugins: [vanji()], test: { environment: 'jsdom' } });
```

```ts
// src/counter.test.ts
import { test, expect } from 'vitest';
import { html, signal, mount } from '@hidemikimura/vanji';

test('counter increments', () => {
  const count = signal(0);
  const el = document.createElement('div');
  mount(() => html`<button @click=${() => count.update(n => n + 1)}>${count()}</button>`, el);
  el.querySelector('button')!.click();
  expect(el.textContent).toBe('1');          // updates are synchronous
});
```

Updates are synchronous, so assertions can run right after `set` / a click without waiting.
