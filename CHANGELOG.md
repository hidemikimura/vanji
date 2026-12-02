# Changelog

## 0.1.1 (2026-12)

No change to the public API.

- Faster updates of list rows: a text hole that is an element's only content keeps its text node on the row from the first update on, and later strings are written to it directly. Updating every 10th row of 1,000 went from about 1.4× to 1.2× the time of hand-written JavaScript (each operation repeated 400 times).
- A binding made only of `selected() === row.id ? 'a' : 'b'` is no longer re-evaluated when the item is replaced; it is written only when the selection changes.
- Fast lists no longer keep a copy of the previous items array.
- Cost: one more field per text hole per row (JS heap at 10,000 rows 1,951 KB → 1,996 KB) and 28 bytes more runtime (3,827 bytes gzipped).

## 0.1.0 (2026-12-02)

First release.
