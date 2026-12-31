# Templates, conditionals, events, forms

## Holes

| Syntax | Meaning |
| --- | --- |
| `<p>${value}</p>` | text, node, array; null / undefined / true / false show nothing |
| `<a href=${url}>` | attribute; null or undefined removes it |
| `<p class="item ${extra}">` | attribute with text and holes |
| `<button ?disabled=${flag}>` | boolean attribute |
| `<input .value=${text()} />` | DOM property |
| `<button @click=${handler}>` | event listener, never reactive |
| `<div ref=${(el: HTMLElement) => { node = el; }}>` | the element, once, before it is in the document |

`@event`, `.prop`, `?bool` and `ref` take exactly one hole without quotes.

## Conditionals

```ts
const open = signal(false);
const user = signal<{ name: string } | null>(null);
html`<section>
  ${when(open(), html`<dialog open>…</dialog>`)}
  ${when(user(), html`<p>Hi ${user()?.name}</p>`, html`<p>Sign in</p>`)}
  ${user() ? html`<b>${user()?.name}</b>` : null}
</section>`;
```

| | `when(cond, yes, no)` | `cond ? yes : no` (or a helper function) |
| --- | --- | --- |
| Rebuilt | when cond flips between truthy and falsy | on every change of anything it reads |
| While it stays open | DOM, focus and typed text are kept | thrown away and created again |
| Content that changes | read signals in the branch's own holes | same, or let it rebuild |
| Use for | anything with inputs, state or many nodes | a few static nodes, more than two cases |

A branch is created when it becomes active and destroyed (onCleanup runs) when it stops being so. TypeScript does
not narrow inside a when() branch: write `user()?.name`.

## Events

```ts
const save = (e: Event) => { e.preventDefault(); };
html`<form @submit=${save}><button>Save</button></form>`;
```

- The handler is passed, not called: `@click=${save}` or `@click=${() => remove(id)}`. `@click=${save()}` calls
  it while the template is created, not on click.
- There are no modifiers (`@click.prevent`): call e.preventDefault() / e.stopPropagation() in the handler.
- A handler is set once, but reads signals when it runs, so it always sees current values.
- It is a plain addEventListener, except in the simplest list rows (one root element, no nested templates): there one
  capture listener per event type on the list's parent calls the handlers from the target outwards, with `this`,
  e.currentTarget and stopPropagation() working as usual. The only visible difference: these handlers run before
  listeners added by hand (or by a widget) inside the row and on the list's parent. Do not rely on that order.

## Forms

Two-way input is written out: `.value=${text()} @input=${e => text.set(e.target.value)}`; for a checkbox
`.checked=${on()} @change=${e => on.set(e.target.checked)}`. `.value` on a `<select>` is applied after its options
exist. A textarea takes `.value`, not content. See recipes/form-validation.ts and recipes/save-form.ts.

## What the compiler rejects

HTML the browser would silently rewrite, because the compiled code would then point at the wrong nodes.

```ts bad=html-syntax
html`<table><tr><td>x</td></tr></table>`;   // <tr> needs <tbody> / <thead> / <tfoot>
```

- Close every element (`<div />` is allowed; void elements like `<br>` need nothing).
- No block elements in `<p>`; no nested `<a>`, `<button>` or `<form>`.
- No dynamic tag names, no attribute spread, no holes in `<textarea>`, `<style>`, `<script>`, `<title>`.
- No await in a hole.

## Results

One root element: html returns that element (typed Renderable, so `as HTMLElement` when a library needs it).
Several roots: a DocumentFragment. A hole at the root, `${title()}<p>…</p>`: an array. All three work in a hole,
each(), when() and mount(); only the first with appendChild.

A component or branch with holes at its root behaves like any other: only the hole that changed updates.

Whitespace with a line break is removed next to a tag and becomes one space elsewhere; `<pre>` is untouched.
