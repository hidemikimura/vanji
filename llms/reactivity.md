# Reactivity: signals, components, computed, effect

## Holes: reactive or set once

A hole is evaluated again when a signal it read changes. Dependencies are tracked while it runs, so signals read
inside helper functions count too. A hole that neither calls a function nor holds one is set once.

```ts
const count = signal(0);
const label = 'Total';
const text = () => `${count()} items`;
html`<p class=${count() > 2 ? 'big' : ''}>${label}: ${text()}</p>`;   // class and text() update, label is set once
```

Write `${count()}`, in every kind of hole. The other ways to write it, and where they differ:

| | text, attribute, `?bool` | `.prop` | in a row of each() |
| --- | --- | --- | --- |
| `${count()}` (use this) | updates | updates | updates |
| `${() => count()}` | updates | the function itself becomes the value | updates |
| `${count}`, `${getText}` (a function by name) | updates | the function itself becomes the value | may show the first value, or the function's source in an attribute |

Arguments of components are different: there a getter is the normal case, see "Passing a signal or its value".

Reading a signal outside a hole copies its value of that moment:

```ts bad=signal-snapshot
const count = signal(0);
const App = () => {
  const doubled = count() * 2;
  return html`<p>${doubled}</p>`;   // never updates
};
```

```ts
const count = signal(0);
const App = () => {
  const doubled = computed(() => count() * 2);
  const initial = count.peek();     // peek(): a fixed first value, on purpose
  return html`<p>${doubled()} (started at ${initial})</p>`;
};
```

## A component runs once

It must not decide what to return by reading a signal; the decision is never made again. Choose inside a hole.

```ts bad=component-conditional-return
const user = signal<{ name: string } | null>(null);
const App = () => {
  if (!user()) return html`<p>Signed out</p>`;
  return html`<p>${user()?.name}</p>`;
};
```

```ts
const user = signal<{ name: string } | null>(null);
const App = () => html`<main>${when(user(), html`<p>${user()?.name}</p>`, html`<p>Signed out</p>`)}</main>`;
```

A lower-case helper called in a hole is different: it is part of the hole, runs again when what it read changes,
and may return early. recipes/search.ts uses one for loading / error / success. What it returned before is
thrown away each time, so do not put inputs in it.

The compiler tells them apart by the name: `${Card(x)}` (capital) is a component, its body is not tracked;
`${card(x)}` is a helper, its body is tracked. Name them accordingly.

## Passing a signal or its value

| Call in a hole | When `name` changes | Use it when |
| --- | --- | --- |
| `${Greeting(name)}` and `${name()}` inside | only that text updates | the normal case |
| `${Greeting(() => user().name)}` and `${name()}` inside | same, for a part of a signal | the child needs one field |
| `${Greeting(name())}` | the whole component is created again, its state and focus are lost | you want a reset (recipes/tenant-switch.ts) |
| `${Greeting('Ann')}` | - | the value never changes |

```ts
const user = signal({ name: 'Ann' });
const Greeting = (name: () => string) => html`<h1>Hello ${name()}</h1>`;
const App = () => html`<main>${Greeting(() => user().name)}</main>`;
```

The compiler cannot know whether `${Greeting(name())}` is meant as a reset, so it stays silent. It warns when the value
is made from a signal, which is nearly always a text to show:

```ts bad=component-recreated
const count = signal(0);
const Box = (p: { title: string }) => html`<label>${p.title}<input></label>`;
html`<main>${Box({ title: `${count()} items` })}</main>`;   // what was typed is lost on every change
```

```ts
const count = signal(0), route = signal({ id: '1' });
const Box = (p: { title: () => string }) => html`<label>${p.title()}<input></label>`;
const Detail = (id: number) => html`<p>${id}</p>`;
const id = computed(() => Number(route().id));
html`<main>${Box({ title: () => `${count()} items` })}${Detail(id())}</main>`;   // Detail(id()): a reset, on purpose
```

That is for a call in a hole. Outside of one, before the template or as what a component returns, nothing is tracked:
a value passed there never changes. A getter works in both places.

```ts bad=component-argument-snapshot
const user = signal({ name: 'Ann' });
const Header = (p: { title: string }) => html`<h1>${p.title}</h1>`;
const App = () => {
  const header = Header({ title: user().name });
  return html`<main>${header}</main>`;
};
```

```ts bad=component-argument-snapshot
const user = signal({ name: 'Ann' });
const Header = (p: { title: string }) => html`<h1>${p.title}</h1>`;
const App = () => Header({ title: user().name });
```

```ts
const user = signal({ name: 'Ann' });
const Header = (p: { title: () => string }) => html`<h1>${p.title()}</h1>`;
const Editor = (p: { text: string }) => html`<input .value=${p.text} />`;
const App = () => {
  const header = Header({ title: () => user().name });
  const editor = Editor({ text: user.peek().name });   // peek(): a fixed first value, on purpose
  return html`<main>${header}${editor}</main>`;
};
```

Type a prop that can change as `() => T`: signals, computeds and getters all fit.

A function set as a DOM property stays a function, so call the signal:

```ts bad=signal-not-called
const text = signal('');
html`<input .value=${text} />`;
```

```ts
const text = signal('');
html`<input .value=${text()} @input=${(e: Event) => text.set((e.target as HTMLInputElement).value)} />`;
```

## computed or effect

- A value that follows from other signals: `computed`. It is cached, lazy and cannot get out of step.
- Something outside the signals (localStorage, document.title, a request, a widget): `effect`.
- Reaction to a user's action: neither, do it in the event handler.

```ts bad=effect-derives-signal
const price = signal(100);
const withTax = signal(0);
effect(() => withTax.set(price() * 1.1));
html`<p>${withTax()}</p>`;
```

```ts
const price = signal(100);
const withTax = computed(() => price() * 1.1);
effect(() => { document.title = `Total ${withTax()}`; });
html`<p>${withTax()}</p>`;
```

An effect runs immediately, then synchronously after each write to a signal it read (once per batch()). Read a
signal without subscribing with `s.peek()` or `untrack(() => …)`. Writing a signal in an effect is for data that
comes from outside, such as a response.

## Updating objects and arrays

A signal updates the screen when it gets a different value (Object.is). Changing the object it holds does nothing.

```ts bad=signal-mutated
const todos = signal([{ id: 1, title: 'a', done: false }]);
todos().push({ id: 2, title: 'b', done: false });
```

```ts bad=signal-mutated
const todos = signal([{ id: 1, title: 'a', done: false }]);
todos.update(l => { l[0].done = true; return [...l]; });   // new array, but the row's item is the same object
```

```ts
type Todo = { id: number; title: string; done: boolean };
const todos = signal<Todo[]>([]);
const add = (t: Todo) => todos.update(l => [...l, t]);
const remove = (id: number) => todos.update(l => l.filter(t => t.id !== id));
const toggle = (id: number) => todos.update(l => l.map(t => (t.id === id ? { ...t, done: !t.done } : t)));

const user = signal({ name: 'Ann', address: { city: 'Oslo' } });
user.update(u => ({ ...u, address: { ...u.address, city: 'Bergen' } }));   // copy every level you change

const tags = signal(new Set<string>());
tags.update(s => new Set(s).add('new'));

const sorted = computed(() => [...todos()].sort((a, b) => a.title.localeCompare(b.title)));   // sort() changes its array: copy
```

`set` / `update` / `peek` need their signal: `promise.then(v => user.set(v))`, not `promise.then(user.set)`.

## Where state lives

State of one component: signals inside it. State shared by several: signals in a module (recipes/shared-state.ts).
Module state lives as long as the page, so it is NOT reset when a component is removed or the tenant changes.
