/** A readable reactive value. Call it to read (and subscribe when inside an effect/template). */
export interface ReadSignal<T> {
  (): T;
  /** Read without subscribing. */
  peek(): T;
}

/** A writable reactive value. */
export interface Signal<T> extends ReadSignal<T> {
  /** Replace the value. No-op when `Object.is(old, value)`. Always pass a NEW object/array. */
  set(value: T): void;
  /** Replace the value with `fn(current)`. */
  update(fn: (current: T) => T): void;
}

/** Anything a template hole accepts in a text position. */
export type Renderable =
  | Node
  | string
  | number
  | bigint
  | boolean
  | null
  | undefined
  | Renderable[]
  | (() => Renderable);

/** Create a writable signal. */
export function signal<T>(value: T): Signal<T>;
export function signal<T = undefined>(): Signal<T | undefined>;

/** Create a derived, cached, read-only signal. Dependents update only when the result changes. */
export function computed<T>(fn: () => T): ReadSignal<T>;

/**
 * Run `fn` now and again whenever a signal it read changes (synchronously after the write).
 * `fn` may return a cleanup function. Returns a function that stops the effect.
 */
export function effect(fn: () => void | (() => void)): () => void;

/** Group several writes so effects run once, after `fn` returns. */
export function batch<T>(fn: () => T): T;

/** Read signals inside `fn` without subscribing. */
export function untrack<T>(fn: () => T): T;

/** Create a scope that owns the effects created inside `fn`; call `dispose` to tear them down. */
export function root<T>(fn: (dispose: () => void) => T): T;

/** Run `fn` when the current scope (component, effect run, or list row) is torn down. */
export function onCleanup(fn: () => void): void;

/** Run `fn` once after the current render work, when the component's DOM is in the document. */
export function onMount(fn: () => void): void;

/**
 * Template tag (compiled at build time). Returns the element itself for a single root element, a
 * DocumentFragment for several root nodes, and an array (nodes and live parts) when a hole is at the
 * root: html`${title()}<p>…</p>`. Use the result in a hole, each(), when() or mount().
 */
export function html(strings: TemplateStringsArray, ...values: unknown[]): Renderable;

/** Options of each(). `key`: a property name of the items, or a function of the item. Default: the item itself. */
export interface EachOptions<T> {
  key?: (keyof T & string) | ((item: T) => unknown);
}

/**
 * Keyed list. Write it directly in a template hole: `${each(todos(), t => html`<li>…</li>`, { key: 'id' })}`.
 * Items are plain values updated immutably: a replaced item updates its row; `index` is a plain number.
 */
export function each<T>(
  items: readonly T[] | null | undefined,
  row: (item: T, index: number) => Renderable,
  options?: EachOptions<T>
): Renderable;

/**
 * Conditional content. Write it directly in a template hole: `${when(open(), html`<dialog>…</dialog>`)}`.
 * A branch is rebuilt only when the truthiness of `cond` flips.
 */
export function when(cond: unknown, yes: Renderable, no?: Renderable): Renderable;

/** Render a component into `target`, replacing its content. Returns an unmount function. */
export function mount(component: (() => Renderable) | Node, target: Element | ShadowRoot): () => void;
