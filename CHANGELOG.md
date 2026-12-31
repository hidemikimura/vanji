# Changelog

## Unreleased

No change to the public API.

- **Fix:** a component, or a `when()` branch, whose template has a reactive hole at its root (`` html`<button>…</button>${n()}` ``) was created again on every change of that hole, losing its state, focus and typed text. Now only the hole updates. Cost: 78 bytes more runtime (3,905 bytes gzipped); in lists whose rows have holes at their root, updating or removing one of 1,000 rows takes about 0.05-0.07 ms longer. Other operations and memory are unchanged within measurement noise.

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
