# Changelog

## 0.3.1 (2027-01-01)

No change to the public API, the runtime or the compiled code.

- New warning `component-argument-snapshot`: the value of a signal is passed to a component where nothing is tracked, `return Header({ title: name() })` or ``const h = Header(name()); html`<p>${h}</p>` ``, so the component keeps showing the old value. Pass a getter, `() => name()`, or write `name.peek()` when a fixed first value is meant. **Existing projects may see new warnings**; builds do not fail unless you configure it.
- New warning `component-recreated`: a hole passes a component a value made from a signal, `` ${Header({ title: String(n()) })} ``, and so creates it again on every change, which loses focus, typed text and state. Pass a getter. Values passed as they are, `${Screen(tenantId())}`, are not reported: that is how a reset is written.
- **Documentation fix:** the rule in `llms.txt` said that only holes that call a function update. A function (`${() => count()}`, `${count}`) is followed too, except in `.prop`, and by name in list rows. `llms.txt` now says so, recommends `${count()}` everywhere, and explains what was only in `llms/reactivity.md`: a capital first letter makes a component, and how passing a signal to a component differs from passing its value.

## 0.3.0 (2026-12-31)

No change to what is there. New in the optional entry point `@hidemikimura/vanji/app`:

- `resourceCache(load, { maxAge, keepUnused, maxEntries })`: components that ask for the same key share one request and its answer. `invalidate()` after a save drops answers and running requests from before it. The cache ends with the component that created it (one per tenant or account); nothing is stored outside of memory. `resource()` itself still shares nothing. See `llms/app.md`, `recipes/shared-cache.ts`.
- The warnings for `resource()` also cover the resources of a cache, and `cleanup-after-await` covers `resourceCache()`.
- Cost: nothing for apps that do not import `@hidemikimura/vanji/app` (the runtime is byte for byte the same). `resource()` grows by 29 bytes gzipped, `resourceCache()` adds 910 bytes where it is used.

## 0.2.2 (2026-12-31)

No change to the public API.

- **Fix:** in an `each()` inside an `each()`, a row that is not a plain `` html`…` `` (for example `` col => wide ? html`…` : html`…` ``) read its own item and index where it used those of the outer row, without a warning. Only the compiler changed: the runtime is the same, and so is the compiled code of lists that are not nested this way.
- **Fix:** `` class=${s() === col.id ? 'on' : ''} `` in a row of `each()` threw `s is not defined` when `s` was the item of the outer row, or the item of the row itself.

## 0.2.1 (2026-12-31)

No change to the public API.

- **Fix:** after an effect loop was reported, effects that were still waiting stayed dead: they never ran again, also for later writes. Now the loop is stopped, all other effects still run and show the final values, and the effects of the loop work again on the next write (the loop is reported again if its cause is still there). Cost: 77 bytes more runtime (4,259 bytes gzipped). Speed is unchanged within measurement noise.
- **Fix (Vite 8):** in builds without `build.sourcemap`, warnings and errors in TypeScript files had the line numbers of the compiled JavaScript. They point into the TypeScript file again.
- Checked with Vite 5, 6, 7 and 8. `vite` is now an optional peer dependency; Rollup users do not need it.
- Development dependencies updated (Vite 8, esbuild 0.28, jsdom 31), which clears the reported vulnerabilities. They were never installed by users of the package.

## 0.2.0 (2026-12-31)

The 12 functions of the public API are unchanged. New, optional entry point `@hidemikimura/vanji/app`:

- `resource(key, load, { enabled, keepData })`: data for a key, with status, error and refetch. The data of the old key is gone in the moment the key changes, requests are cancelled, late answers are ignored.
- `context` / `provide` / `inject`: values for everything created inside a part of the tree.
- `errorBoundary(children, { fallback, onError })`: replaces a part that fails, at creation or in a later update, and can create it again.
- `lazy(load, { loading, failed })`: a component whose code is loaded when it is first shown.
- Together 1.5 KB gzipped, only what is imported. See `llms/app.md`, `recipes/admin-app.ts`.
- New warnings `component-not-called` and `created-in-function`; `cleanup-after-await` also covers `resource()` and `inject()`; the signals of a resource are checked like others.

**Errors in effects and lists behave differently** (before, state was left half updated):

- An effect or hole that throws no longer keeps the other effects of the same write from running. The first error is still thrown by `set()`; further ones are reported as uncaught errors.
- A `computed` that throws throws to every reader until its inputs change. Before, the second read returned the old value.
- A cleanup that throws no longer stops the other cleanups; its error is reported as an uncaught error.
- When a row of `each()` throws, all rows are disposed and created again by the next update. Before, half-created rows stayed subscribed.
- `root()` and `mount()` dispose what they created when the component throws.
- Cost: 277 bytes more runtime for every app (4,182 bytes gzipped). Speed and memory are unchanged within measurement noise.

- **Fix:** a component, or a `when()` branch, whose template has a reactive hole at its root (`` html`<button>…</button>${n()}` ``) was created again on every change of that hole, losing its state, focus and typed text. Now only the hole updates. Cost: 78 bytes more runtime; in lists whose rows have holes at their root, updating or removing one of 1,000 rows takes about 0.05-0.07 ms longer. Other operations and memory are unchanged within measurement noise.

- **Documentation fix:** `each(items(), r => Row(r), { key })` was recommended, but such a row keeps showing the old item after an update, because `Row` runs once. Write the row inline or pass a getter, `r => Row(() => r)`. The compiler now warns.
- New warnings for code that compiles but is probably wrong: values read from a signal outside the template, components that choose what to return by a signal, arrays / objects changed in place, signals used without calling them, async effects, `onCleanup` after an `await`, list rows that go stale or are created again. **Existing projects may see new warnings**; builds do not fail unless you configure it.
- Every error and warning has a stable code and a hint, and is a structured Rollup log (`pluginCode`, `loc`, `hint`). See `llms/diagnostics.md`.
- Positions now point into the original TypeScript file instead of the JavaScript it was turned into.
- Modules without templates (stores) are checked too.
- `llms.txt` is a short start page; details are in `llms/`, and tested examples in `recipes/`. The skill points to them instead of repeating the API.
- New build-time dependency: `@jridgewell/sourcemap-codec` (already used by magic-string).

## 0.1.1 (2026-12)

No change to the public API.

- Faster updates of list rows: a text hole that is an element's only content keeps its text node on the row from the first update on, and later strings are written to it directly. Updating every 10th row of 1,000 went from about 1.4× to 1.2× the time of hand-written JavaScript (each operation repeated 400 times).
- A binding made only of `selected() === row.id ? 'a' : 'b'` is no longer re-evaluated when the item is replaced; it is written only when the selection changes.
- Fast lists no longer keep a copy of the previous items array.
- Cost: one more field per text hole per row (JS heap at 10,000 rows 1,951 KB → 1,996 KB) and 28 bytes more runtime (3,827 bytes gzipped).

## 0.1.0 (2026-12-02)

First release.
