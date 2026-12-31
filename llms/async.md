# Async work, lifecycle and cleanup

Copy from the recipes, they are tested with responses in the wrong order and after removal:
recipes/search.ts and recipes/admin-app.ts (load), recipes/save-form.ts (save), recipes/tenant-switch.ts (reset).

## Loading data

Use `resource()` from '@hidemikimura/vanji/app': it loads for a key, cancels, ignores late answers, and has the
states. See app.md, and recipes/search.ts for a complete example. Several components that need the same data, or data
to come back to: `resourceCache()`, recipes/shared-cache.ts.

By hand (a stream, a socket, an API that is not "one answer per key"): an effect that reads the parameters
synchronously, starts an async function, and returns the abort:

```ts
const userId = signal(1);
const name = signal('');
const load = async (id: number, abort: AbortSignal) => {
  try {
    const res = await fetch(`/api/users/${id}`, { signal: abort });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const user = await res.json();
    if (!abort.aborted) name.set(user.name);          // after every await, before every write
  } catch (e) {
    if (!abort.aborted) name.set('could not load');
  }
};
effect(() => {
  const controller = new AbortController();
  void load(userId(), controller.signal);
  return () => controller.abort();                     // before the next run, and when the component is removed
});
```

- The effect must not be async: reads after an await are not tracked, and the returned cleanup is lost.
- abort() alone is not enough. A response may already have arrived, and other APIs may ignore the signal. The
  `aborted` check is what keeps an old response from replacing a newer one, or arriving after removal.
- No race on the reads: everything the request depends on is read before the first await and passed as arguments.

```ts bad=async-reactive-function
const id = signal(1);
const data = signal(null);
effect(async () => { data.set(await fetch(`/api/${id()}`).then(r => r.json())); });
```

## Saving

In the submit handler: return if a save is running (a disabled button alone does not stop a second submit event),
set the status, await, check `aborted`, set the result. Keep what the user typed in its own signals and do not
write them when saving fails. Aborting a save does not undo it: the server may have finished it. If a write must
not happen twice, the server has to guarantee that. After it succeeded, `refetch()` the resource or `invalidate()`
the cache: a request that was already running may have read the state before the save, both drop its answer.
If you cannot know whether it succeeded (the connection broke, it was aborted), `invalidate()` too.

## Resetting a screen (tenant, account, record)

A resource drops its data by itself when its key changes. For everything else on the screen (selection, edits), pass the
VALUE of the id to a component: `${TenantScreen(tenantId())}`. The component is created again when the id
changes; its signals start fresh and its onCleanup aborts the old requests. Keep all per-tenant state inside it.
This resets the browser's screen only. Which data a user may see is decided by the server on every request.

## Lifecycle

| | Runs | For |
| --- | --- | --- |
| component body | once, before its DOM is in the document | create signals, templates, effects |
| `onMount(fn)` | once, in a microtask after insertion | focus, measuring, widgets |
| `onCleanup(fn)` | when the component, when() branch or list row is removed; in an effect also before each re-run | abort, clear timers, remove listeners you added |

Effects and computeds created in a component stop with it. What the browser keeps (timers, listeners on window,
observers, requests) you stop yourself, in onCleanup. Handlers bound with `@event` need no cleanup.

Call onCleanup synchronously. After an await there is no current component any more:

```ts bad=cleanup-after-await
const Clock = () => {
  onMount(async () => {
    await document.fonts.ready;
    const timer = setInterval(() => {}, 1000);
    onCleanup(() => clearInterval(timer));   // never called
  });
  return html`<p></p>`;
};
```

```ts
const Clock = () => {
  const now = signal(new Date());
  const timer = setInterval(() => now.set(new Date()), 1000);
  onCleanup(() => clearInterval(timer));
  return html`<time>${now().toLocaleTimeString()}</time>`;
};
```
