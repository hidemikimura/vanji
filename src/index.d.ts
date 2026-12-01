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

/** A value, or a function/signal returning it. Functions make the binding reactive. */
export type MaybeReactive<T> = T | (() => T);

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

/**
 * O(1) selection for lists. `const isSelected = selector(selectedId)`; calling `isSelected(id)`
 * in a template hole re-runs only for the previously selected id and the newly selected id.
 */
export function selector<T>(source: () => T): (key: T) => boolean;

/** Group several writes so effects run once, after `fn` returns. */
export function batch<T>(fn: () => T): T;

/** Read signals inside `fn` without subscribing. */
export function untrack<T>(fn: () => T): T;

/** Create a scope that owns the effects created inside `fn`; call `dispose` to tear them down. */
export function root<T>(fn: (dispose: () => void) => T): T;

/** Run `fn` when the current scope (component, effect run, or each() row) is torn down. */
export function onCleanup(fn: () => void): void;

/** Run `fn` once after the current render work, when the component's DOM is in the document. */
export function onMount(fn: () => void): void;

/**
 * Template tag (compiled at build time). Returns a real DOM node:
 * the element itself for a single root element, otherwise a DocumentFragment.
 */
export function html(strings: TemplateStringsArray, ...values: unknown[]): Node;

/**
 * Keyed list rendering. `row` runs once per key; rows are moved (not re-rendered) on reorder,
 * and re-rendered only when the item for a key is a different object.
 * `index` is a signal and is only maintained when `row` declares the second parameter.
 */
export function each<T>(
  list: MaybeReactive<readonly T[] | null | undefined>,
  key: (item: T, index: number) => unknown,
  row: (item: T, index: ReadSignal<number>) => Renderable
): () => Node[];

/** Conditional rendering. A branch is rebuilt only when the truthiness of `cond()` flips. */
export function when(cond: () => unknown, yes: () => Renderable, no?: () => Renderable): () => Renderable;

/** Render a component into `target`, replacing its content. Returns an unmount function. */
export function mount(component: (() => Renderable) | Node, target: Element | ShadowRoot): () => void;

/**
 * Optional: register a component as a custom element.
 * `props` holds one signal per name in `attrs` (attribute values are `string | null`).
 */
export function define<A extends string = never>(
  tag: string,
  component: (props: Record<A, ReadSignal<string | null>>, host: HTMLElement) => Renderable,
  options?: { attrs?: readonly A[]; shadow?: boolean }
): void;
