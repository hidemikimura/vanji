# Lists: each()

```ts
type Todo = { id: number; title: string; done: boolean };
const todos = signal<Todo[]>([]);
const selected = signal(0);
const toggle = (id: number) => todos.update(l => l.map(t => (t.id === id ? { ...t, done: !t.done } : t)));

html`<ul>${each(todos(), t => html`
  <li class=${selected() === t.id ? 'on' : ''}>
    <input type="checkbox" .checked=${t.done} @change=${() => toggle(t.id)} />
    ${t.title}
  </li>`, { key: 'id' })}</ul>`;
```

- `each(items, row, { key })` is written directly as the content of a hole. Items first, already read: `todos()`.
- `key` is a property name or a function of the item, unique in the list. Use it for objects. Without it the item
  itself is the key: right for strings and numbers, wrong for objects you replace (every change makes a new row).
  Never use the index as a key.
- `row` gets the item and, if it asks for it, the index (a plain number that stays correct when rows move).

## What happens to a row

A row is created once per key and KEPT while its key stays. When its item is replaced, only the holes that use the
item are written; focus, typed text and widgets in the row survive. Holes and handlers see the current item.
Code of the row that is not in a hole or handler ran once and keeps the first item.

| Row function | Item replaced | Cost |
| --- | --- | --- |
| `t => html`…`` with one root element, holes reading fields (`${t.title}`) | updates in place | lowest: no effect per row |
| the same, with a hole that calls a function (`${format(t.price)}`) | updates in place | + one effect per such hole |
| several roots, nested templates, a block body | updates in place | + a scope and an effect per row |
| `t => Row(() => t)`, Row reads `t()` in its holes | updates in place | + a component per row |
| `t => Row(t)` | **stale**: Row keeps the first item | a warning: each-row-snapshot |
| `Row` passed by name | row created again (focus and text lost) | a warning: each-row-recreated |
| `({ id, title }) => html`…``, one root, simple holes | updates in place | lowest |
| destructured parameters in any other shape | row created again | a warning: each-row-recreated |

So: write the row inline with a plain parameter; for a row component, pass a getter.

```ts bad=each-row-snapshot
const items = signal([{ id: 1, name: 'a' }]);
const Row = (item: { id: number; name: string }) => html`<li>${item.name}</li>`;
html`<ul>${each(items(), item => Row(item), { key: 'id' })}</ul>`;   // the name never changes on screen
```

```ts bad=each-row-recreated
const items = signal([{ id: 1, name: 'a' }]);
const Row = (item: { id: number; name: string }) => html`<li>${item.name}</li>`;
html`<ul>${each(items(), Row, { key: 'id' })}</ul>`;
```

```ts
const items = signal([{ id: 1, name: 'a' }]);
const Row = (item: () => { id: number; name: string }) => html`<li>${item().name}</li>`;
html`<ul>${each(items(), item => Row(() => item), { key: 'id' })}</ul>`;
```

A value copied at the top of a block body is a snapshot as well:

```ts bad=signal-snapshot
const items = signal([{ id: 1, name: 'a' }]);
html`<ul>${each(items(), item => {
  const name = item.name.toUpperCase();
  return html`<li>${name}</li>`;
}, { key: 'id' })}</ul>`;
```

```ts
const items = signal([{ id: 1, name: 'a' }]);
html`<ul>${each(items(), item => {
  const open = signal(false);                       // state of this row
  const name = () => item.name.toUpperCase();       // read again when the item is replaced
  return html`<li @click=${() => open.update(v => !v)}>${name()}${when(open(), html`<p>…</p>`)}</li>`;
}, { key: 'id' })}</ul>`;
```

## Also

- Selection: `selected() === t.id` (`===`, and the key property) touches only two rows, however long the list is.
- A signal inside an item must be called: `${t.label()}`. Usually plain, replaced items are simpler.
- Sorting or filtering: a computed that returns a new array. Rows are moved, not rebuilt.
- Moving an item to another each() creates a new row there.
- `.map()` in a hole works for lists that never change; for anything else it rebuilds every node.
- each() may stand next to other content, e.g. after a fixed `<option>` in a `<select>`.
