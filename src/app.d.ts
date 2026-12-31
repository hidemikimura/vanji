import type { ReadSignal, Renderable } from './index.js';

export type ResourceStatus = 'idle' | 'loading' | 'refreshing' | 'ready' | 'error';

export interface Resource<T> {
  /** The data of the current key, else undefined. Kept while refreshing and when a refresh fails. */
  data: ReadSignal<T | undefined>;
  /**
   * `idle`: nothing to load (key null / undefined, or not enabled) · `loading`: no data yet ·
   * `refreshing`: loading, `data()` is there · `ready` · `error`: the last load failed.
   */
  status: ReadSignal<ResourceStatus>;
  /** What load() threw or rejected with, while the status is `error`. Cancelled loads are not errors. */
  error: ReadSignal<unknown>;
  /** Load again now, also after an error. While not enabled: as soon as it is enabled again. */
  refetch: () => void;
}

export interface ResourceOptions<K> {
  /** false pauses: a running load is cancelled, data stays. When true again, only what is missing is loaded. */
  enabled?: () => unknown;
  /**
   * May the data of key `previous` stay on screen while `next` loads? Default: never. Answer by comparing what
   * must not mix: `(next, previous) => next.tenantId === previous.tenantId`.
   */
  keepData?: (next: NonNullable<K>, previous: NonNullable<K>) => boolean;
}

/**
 * Load data for a key, again whenever the key changes. `key` reads the signals the request depends on; null or
 * undefined means there is nothing to load. `load` gets the key and an AbortSignal, and must throw on failure.
 * Call it while a component is created: the load is cancelled when that component is removed.
 */
export function resource<K, T>(
  key: () => K,
  load: (key: NonNullable<K>, abort: AbortSignal) => Promise<T> | T,
  options?: ResourceOptions<K>
): Resource<T>;

export interface ResourceCacheOptions {
  /** How long an answer is used without asking again, in ms. Older: shown as `refreshing` while it loads again. 0: only share running requests. */
  maxAge: number;
  /** How long an answer nobody shows any more is kept, in ms. Default 5 minutes. 0: not at all. */
  keepUnused?: number;
  /** At most this many keys are kept (default 100); the least recently used go first. Keys on screen always stay. */
  maxEntries?: number;
}

export interface ResourceCache<K, T> {
  /** Like resource(key, load), with the loader and the answers of this cache. Call it while a component is created. */
  resource(key: () => K | null | undefined, options?: ResourceOptions<K>): Resource<T>;
  /**
   * After a save: the answers for the matching keys (default: all) are out of date. Running requests for them are
   * cancelled, what is on screen loads again (once per key), the rest is dropped.
   */
  invalidate(match?: (key: K) => boolean): void;
  /** Drop everything, also what is on screen (it goes back to `loading`). For signing out or another account. */
  clear(): void;
}

/**
 * Share the answers of one loader between components: one request per key, reused for `maxAge`. Keys are equal when
 * their content is (plain objects and arrays at every level). Create it in the component that owns the tenant or
 * account, and provide() it: when that component is removed, requests are cancelled and all answers are dropped.
 */
export function resourceCache<K, T>(
  load: (key: K, abort: AbortSignal) => Promise<T> | T,
  options: ResourceCacheOptions
): ResourceCache<K, T>;

declare const type: unique symbol;
/** Identifies a value that provide() gives and inject() takes. Create it once, in a module. */
export interface Context<T> {
  readonly name: string;
  readonly [type]?: (value: T) => T;
}

/** `name` is used in error messages. With a default value, inject() works without a provider. */
export function context<T>(name: string, ...defaultValue: [] | [value: T]): Context<T>;

/**
 * Give `value` to everything created by `children`, now or later. Pass a signal or getter in the value for things
 * that change. `children` must be a function: `${provide(Api, api, () => Screen())}`.
 */
export function provide<T, V extends T>(context: Context<T>, value: V, children: () => Renderable): Renderable;

/** The value of the nearest provide() around the component being created. Throws when there is none and no default. */
export function inject<T>(context: Context<T>): T;

export interface ErrorBoundaryOptions {
  /** Shown instead of the content. `reset` creates the content again; call it from an event handler. */
  fallback: (error: unknown, reset: () => void) => Renderable;
  /** Called once per error the boundary took. Default: console.error. */
  onError?: (error: unknown) => void;
}

/**
 * Show a fallback when `children` fails while it is created, in a later update of a hole or effect, or in onMount.
 * Errors in event handlers, promises and cleanups are not caught.
 */
export function errorBoundary(children: () => Renderable, options: ErrorBoundaryOptions): Renderable;

export interface LazyOptions {
  /** Shown while the code is loading. Default: nothing. */
  loading?: () => Renderable;
  /** Shown when loading the code failed. Default: the error goes to the nearest errorBoundary. */
  failed?: (error: unknown, retry: () => void) => Renderable;
}

/**
 * A component whose code is loaded when it is first shown. Create it once, in a module:
 * `const Chart = lazy(() => import('./chart').then(m => m.Chart))`, then `${Chart(data)}`.
 */
export function lazy<C extends (...args: any[]) => Renderable>(load: () => Promise<C>, options?: LazyOptions): C;
