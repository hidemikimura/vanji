# Errors and warnings

    [vanji] /app/src/list.ts:12:4 `push()` changes the value of `todos` in place. … [signal-mutated]
      hint: Set a new value: todos.update(v => [...v, item]) …

File, line (from 1), column (from 0) in your source, the cause, the stable code, how to fix it. An error stops the
build. A warning does not, but the code most likely does not do what it says.

## Warnings

"Certain": the code cannot work as written. "Likely": it does what vanji defines, which is rarely what was meant;
the last column says how to express that it was.

| Code | Reports | | If it is intended |
| --- | --- | --- | --- |
| `signal-snapshot` | a value read from a signal (or list item) outside the template, shown in a hole | likely | `s.peek()` / `untrack(() => …)` |
| `component-argument-snapshot` | the value of a signal passed to a component outside a hole: `return Card(n())`, `const c = Card({ title: n() })` | likely | `s.peek()`, or a prop named `initial…` / `default…` |
| `component-recreated` | a component that a hole creates again because it gets a value made from a signal: `${Card({ title: String(n()) })}` | likely | name it: `const key = computed(() => …)`, `${Card(key())}` |
| `component-conditional-return` | a component that picks what to return by a signal | likely | `s.peek()` |
| `signal-mutated` | push / sort / assignment on the array, object, Map or Set in a signal | likely | copy it first |
| `signal-not-called` | a signal used where its value was meant: `!open`, `open ? a : b`, `todos.length`, `.value=${text}` | certain | - |
| `detached-signal-method` | `then(data.set)` | certain | - |
| `computed-not-writable` | `total.set(…)` on a computed | certain | - |
| `effect-derives-signal` | an effect that only writes a signal nothing else writes | likely | - |
| `async-reactive-function` | an async function given to effect() / computed() | likely | - |
| `cleanup-after-await` | onCleanup(), resource(), resourceCache() or inject() after an await | certain | - |
| `component-not-called` | `provide(C, value, Screen)`, `errorBoundary(Screen, …)` instead of `() => Screen()` | certain | - |
| `created-in-function` | context() or lazy() called inside a component | likely | - |
| `each-row-snapshot` | a row component that gets the item (or index) by value | likely | `Row(untrack(() => item))` when items are never replaced |
| `each-row-recreated` | rows that are created again when their item is replaced | likely | leave out the key: each new object is a new row, as intended |

Examples of each, wrong and right: reactivity.md, lists.md, async.md, app.md.

## What the warnings cannot see

The compiler looks at one module at a time, without types, and stays silent when it is not sure. Check these
yourself (and test the behaviour):

- Signals from another file, from props, or in an object (`store.todos().push(x)`, `props.user()`).
- Arguments that go stale in a when() branch: `when(open(), Card(id()))` is created only when `open()` flips. Pass a getter.
- A snapshot handed on in other ways: `Card(format(count()))` (an unknown function), `const x = count(); return Card(x)`.
- A component created again because a hole passes it a signal's value as it is: `${Card(count())}`, `${Card(user().id)}`.
  Right for a reset, otherwise pass a getter.
- Mutation in a function that gets the array as an argument, or of a value whose type is not visible.
- Whether an index, a key or a dependency is the right one; whether late responses are handled.
- Tracking that breaks at run time, e.g. a signal read only after an early return.

## Errors

| Code | Fix |
| --- | --- |
| `html-syntax` | templates.md, "What the compiler rejects" |
| `attribute-binding` | exactly one unquoted hole for `@event`, `.prop`, `?bool`, `ref` |
| `event-modifier` | call e.preventDefault() etc. in the handler |
| `directive-position` | write each() / when() directly in a hole, between tags |
| `each-arguments`, `when-arguments` | `each(items(), row, { key })`, `when(cond, yes, no?)` |
| `await-in-hole` | load with resource(): app.md |
| `svg-html-mixed`, `hole-in-template-element`, `invalid-escape` | see the message |
| `parse-error` | the plugin must see plain JavaScript; keep it after TypeScript / JSX transforms |

```ts bad=directive-position
const open = signal(true);
const panel = when(open(), html`<p>…</p>`);
html`<div>${panel}</div>`;
```

```ts bad=event-modifier
html`<form @submit.prevent=${() => {}}></form>`;
```

## Failing the build on warnings (recommended for AI-written code)

Warnings are ordinary Rollup logs. `pluginCode`, `loc` ({ file, line, column }), `hint` and `message` can be read as
data:

```ts config
import { defineConfig } from 'vite';
import vanji from '@hidemikimura/vanji/vite';

export default defineConfig({
  plugins: [vanji()],
  build: {
    rollupOptions: {
      onwarn(warning, defaultHandler) {
        if (warning.plugin === 'vanji') throw new Error(warning.message);
        defaultHandler(warning);
      },
    },
  },
});
```

## Tests

Vitest with `environment: 'jsdom'` and the same plugin in its config. Updates are synchronous, so assert right after
set() or a click; wait only for onMount and promises.

```ts
const count = signal(0);
const el = document.createElement('div');
mount(() => html`<button @click=${() => count.update(n => n + 1)}>${count()}</button>`, el);
el.querySelector('button')!.click();
console.assert(el.textContent === '1');
```
