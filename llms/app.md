# Application helpers: '@hidemikimura/vanji/app'

    import { resource, context, provide, inject, errorBoundary, lazy } from '@hidemikimura/vanji/app';

Optional. What you do not import is not in the bundle. All four together in one screen: recipes/admin-app.ts.
None of them is access control: which tenant a user may see and what they may do is decided by the server on every
request. A tenant id or permission in the browser only decides what is shown.

## resource(key, load, options?): load data

```ts
type User = { id: number; name: string };
const userId = signal<number | null>(null);
const Profile = () => {
  const user = resource(() => userId(), async (id, abort): Promise<User> => {
    const res = await fetch(`/api/users/${id}`, { signal: abort });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);        // fetch does not throw for 404 / 500
    return res.json();
  });
  return html`<section>
    ${when(user.status() === 'loading', html`<p role="status">Loading…</p>`)}
    ${when(user.status() === 'error', html`<p role="alert">Failed <button @click=${user.refetch}>Retry</button></p>`)}
    <h1>${user.data()?.name}</h1>
  </section>`;
};
```

- `key` reads every signal the request depends on. It loads now and whenever the key is a different one. Several
  values: return an array or object, `() => ({ tenant: tenantId(), page: page() })`; it is compared field by field,
  one level deep. `null` / `undefined` = nothing to load. `''`, `0` and `false` are keys.
- `load(key, abort)` uses the key it is given, not the signals. Reading a signal in it does not make it load again
  (a console warning in development says so). Throw when it fails.
- `data()`, `status()`, `error()` are signals: read them in holes. `refetch()` can be passed as a handler.

| status() | data() | Meaning |
| --- | --- | --- |
| `idle` | undefined | nothing to load: key is null / undefined, or not enabled |
| `loading` | undefined | first load for this key |
| `refreshing` | there | loading again, old data still usable |
| `ready` | there | loaded. EMPTY is `ready` with no items: give it its own text |
| `error` | undefined, or the last data of this key | the last load failed, see error() |

| What happens | Data | Request |
| --- | --- | --- |
| the key changes | dropped in the same moment, before any effect or hole can see it with the new key | old one cancelled, new one started |
| the key changes, `keepData(next, previous)` returns true | kept (`refreshing`) until the new load answers; dropped if it fails or is paused | same |
| `refetch()` | kept | a running one is cancelled, a new one started |
| a refetch fails | kept, with `error` | not repeated: there is no automatic retry, call refetch() |
| `enabled` turns false | kept if it belongs to the current key | running one cancelled |
| `enabled` turns true again | kept | started only if there is no answer for this key yet, or refetch() was called meanwhile |
| the component is removed | dropped | cancelled |

A cancelled load changes nothing and is not an error, even when `load` ignores `abort` and answers later. An abort
or timeout you cause yourself inside `load` is an ordinary error.

Tenants and accounts: leave out `keepData`, or compare what must not mix. `() => true` is right only when all keys
belong to the same tenant.

```ts
const tenantId = signal('a');
const query = signal('');
const listMembers = async (tenant: string, q: string, abort: AbortSignal) =>
  (await fetch(`/api/tenants/${tenant}/members?q=${encodeURIComponent(q)}`, { signal: abort })).json();
const Members = () => {
  const members = resource(
    () => ({ tenant: tenantId(), q: query() }),
    (key, abort) => listMembers(key.tenant, key.q, abort),
    { keepData: (next, previous) => next.tenant === previous.tenant }
  );
  return html`<p>${members.data()?.length ?? '…'}</p>`;
};
```

After saving, call `refetch()`. There is no cache, polling, retry, or optimistic update; two resources with the same
key load twice (create one and pass it down, or provide it).

```ts bad=signal-snapshot
const Names = () => {
  const names = resource(() => 1, async () => ['Ann']);
  const list = names.data();                             // read once: stays undefined
  return html`<p>${list}</p>`;
};
```

```ts bad=component-conditional-return
const Names = () => {
  const names = resource(() => 1, async () => ['Ann']);
  if (names.status() === 'loading') return html`<p>Loading…</p>`;   // the component never runs again
  return html`<p>${names.data()?.join()}</p>`;
};
```

Create it at the top of a component. Created in a module it lives as long as the page. Created after an await or in
an event handler it is never stopped.

## context / provide / inject: values for a part of the tree

```ts
type Api = { save(name: string): Promise<void> };
const ApiContext = context<Api>('Api');                       // once, in a module
const Theme = context<() => string>('Theme', () => 'light');  // with a default

const SaveButton = () => {
  const api = inject(ApiContext);                             // at the top of the component
  const theme = inject(Theme);
  return html`<button class=${theme()} @click=${() => api.save('x')}>Save</button>`;
};
const theme = signal('dark');
const App = (api: Api) => html`<main>
  ${provide(ApiContext, api, () => html`<div>${provide(Theme, theme, () => SaveButton())}</div>`)}
</main>`;
```

- The value reaches everything created inside the function, however deep and whenever: components, each() rows,
  when() branches, lazy() components, fallbacks. Siblings and other instances do not see it. The inner provider wins.
- The third argument is a FUNCTION. `provide(C, v, Child())` would create Child before the value is there (it throws).
- Values that change: provide a signal or getter (as `theme` above) and call it in holes. Reading a signal in the
  hole, `provide(C, tenantId(), …)`, creates everything inside again when it changes: right for a tenant switch.
- No provider: inject() returns the default, or throws an error with the context's name if there is none.
- inject() works only while a component (or effect, computed) runs. After an await, in an event handler or in a
  module it throws, also when there is a default. Take the value at the top and use the variable later.
- At the top: `mount(() => provide(ApiContext, api, () => App()), el)`.

```ts bad=cleanup-after-await
const User = context<{ name: string }>('User');
const load = async () => {
  await fetch('/x');
  return inject(User).name;                             // throws: no component is being created any more
};
```

```ts bad=component-not-called
const C = context<number>('C');
const Screen = () => html`<p></p>`;
html`<main>${provide(C, 1, Screen)}</main>`;            // write () => Screen()
```

```ts bad=created-in-function
const Page = () => {
  const C = context<number>('C');                       // a new context every time: move it out of the function
  return html`<p>${provide(C, 1, () => 'x')}</p>`;
};
```

## errorBoundary(children, { fallback, onError? }): contain a failure

```ts
const Chart = (points: number[]) => html`<p>${points.length} points</p>`;
const points = signal<number[]>([]);
html`<main>${errorBoundary(() => Chart(points()), {
  fallback: (error, reset) => html`<p role="alert">Chart failed <button @click=${reset}>Try again</button></p>`,
  onError: e => navigator.sendBeacon('/errors', String(e)),
})}</main>`;
```

| Error thrown in | Goes to |
| --- | --- |
| a component body, a hole, an effect, a computed they read, onMount; at creation or in any later update | the nearest errorBoundary around it. Without one: the code that called set() / mount() (onMount: the browser). Of several failing effects the first goes there, the others are reported as uncaught errors |
| an event handler | the browser (window `error` event). Catch it in the handler |
| a promise, an async function, a timer | the browser (`unhandledrejection` / `error`). resource() turns it into `error()` |
| a cleanup | the browser. The other cleanups still run |
| `fallback` | the next boundary further out |
| an effect created outside of any component | the code that called set() |
| an effect loop (effects that keep writing to signals that re-trigger each other) | the code that called set(). The loop is stopped; all other effects still run |

- On failure the content is disposed (effects stop, cleanups run, requests of its resources are cancelled) and
  replaced as a whole. Everything outside keeps its state.
- `reset()` creates the content from scratch; it fails again if the cause is still there. Call it from an event
  handler: during the creation of the fallback it is ignored.
- Written directly in a hole, a signal read in the function, `Chart(points())`, also creates the content again when
  it changes, like `${Chart(points())}`. Inside when(), as a row of each(), or stored in a variable first, it is read
  once, as everywhere in vanji: pass a getter there, `Chart(points)`. The same holds for provide().
- set() throws to its caller. If that caller is an onMount or effect inside a boundary, the boundary takes the error,
  although the failing effect is elsewhere.
- `onError` gets each error once. Without it, errors are written with console.error. They are never dropped.
- Put boundaries around parts that can fail on their own (a widget, a report), not around every component. An
  expected failure, such as a request, is a state to show: use resource's status().
- To send an async failure to the boundary, store it in a signal and throw it in a hole:

```ts
const failure = signal<unknown>(null);
const Editor = () => {
  const start = async () => { try { await fetch('/x'); } catch (e) { failure.set(e); } };
  const check = () => { if (failure()) throw failure(); return ''; };
  onMount(() => void start());
  return html`<div>${check()}</div>`;
};
```

## lazy(load, { loading?, failed? }): code that is loaded when shown

```ts
const About = lazy(async () => (await import('./about')).About, {       // once, in a module
  loading: () => html`<p role="status">Loading…</p>`,
  failed: (error, retry) => html`<p role="alert">Could not load <button @click=${retry}>Retry</button></p>`,
});
html`<main>${About('vanji')}</main>`;                                    // used like any component
```

- Vite makes the imported file a chunk of its own, unless some file also imports it statically.
- Same arguments, types, context, ownership and cleanup as the component itself. Loaded once for all instances;
  after that it appears without the loading state.
- Removed or replaced while loading: the component is never created, whatever arrives later.
- Without `failed` a failed load goes to the nearest errorBoundary, whose reset() loads again. Errors of the
  component itself always go there.
- Retry calls import() again. Some browsers remember a failed import, and after a deployment the old file may be
  gone for good: offer a page reload as well.
- Load early: call the same `import('./about')` somewhere, e.g. on pointerenter.
