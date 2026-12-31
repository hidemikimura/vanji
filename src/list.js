// Fast keyed list, used by the compiler for `each(items, row => html`<one element>`, { key })`
// when every hole of the row can be compiled (see compiler/list.js). A row is a plain record:
//   { el, v: item, i: index, s: scope | null, h: visit stamp, p0, p1, ...: last values, ... }
// - holes that only read the item are re-evaluated when the item object is replaced (same key)
// - `sig() === row.key ? a : b` is one subscription for the whole list (only 2 rows are touched)
// - holes that call functions get an effect in the row's scope (s), re-run when the item changes
// - events of the rows are handled by one capture listener per type on the list's parent element:
//   it runs before the parent's own listeners and sees events that do not bubble
import { render, scope, runIn, dispose, untrack, onCleanup, rerun } from './signals.js';
import { place } from './dom.js';
import { DEV } from './dev.js';

const isArray = Array.isArray;

/** Text of an element whose only content is one hole. */
export const text = (el, v) => {
  const t = typeof v;
  if (t === 'string' || t === 'number') {
    const f = el.firstChild;
    if (f !== null && f.nodeType === 3 && f.nextSibling === null) f.data = v;
    else el.textContent = v;
  } else {
    el.textContent = '';
    place(el, v, undefined, null);
  }
};

/**
 * text(), then the text node when the value is a string or number (else null). Rows keep it from
 * their first update on and write later strings to it directly; it is not taken when the row is
 * created, because a kept node costs a JS wrapper per row.
 */
export const textNode = (el, v) => {
  text(el, v);
  const t = typeof v;
  return t === 'string' || t === 'number' ? el.firstChild : null;
};

const rerunAll = s => {
  const o = s.o;
  if (o === null) return;
  if (isArray(o)) for (let i = 0; i < o.length; i++) rerun(o[i]);
  else rerun(o);
};

// like a native listener: a throwing handler does not stop the others; the error is still reported
const call = (h, node, e) => {
  try {
    typeof h === 'function' ? h.call(node, e) : h.handleEvent(e);
  } catch (x) {
    setTimeout(() => {
      throw x;
    });
  }
};

/**
 * @param {Element} parent  element the rows live in
 * @param {Node | null} marker  rows go before it (null: the rows are the parent's only content)
 * @param {() => any[]} items
 * @param {{ t: () => Element, k?: string | ((item: any) => any), c: Function, u: Function,
 *           s?: Function | null, x?: Array<() => any> | null, e?: Record<string, Array<[Function, Function]>> | null, ix?: boolean }} spec
 */
export const list = (parent, marker, items, spec) => {
  const make = spec.t, create = spec.c, patch = spec.u, ix = !!spec.ix, k = spec.k;
  const keyOf = k == null ? v => v : typeof k === 'function' ? k : v => v[k];
  const map = new Map(); // key -> row
  let recs = [], stamp = 0; // recs[i].v is the item the row shows (no copy of the previous array)
  let mid = null; // rows of an update that is not finished

  const fresh = (item, i) => create(make(), item, i);
  const refresh = (r, item, i) => {
    r.v = item;
    r.i = i;
    patch(r, item, i);
    if (r.s !== null) rerunAll(r.s);
  };
  const drop = r => {
    r.el.remove();
    if (r.s !== null) dispose(r.s);
  };
  const same = (a, b) => a === b || keyOf(a) === keyOf(b);

  const clearAll = () => {
    if (marker === null) parent.textContent = '';
    else for (let i = 0; i < recs.length; i++) recs[i].el.remove();
    for (let i = 0; i < recs.length; i++) if (recs[i].s !== null) dispose(recs[i].s);
    map.clear();
    recs = [];
  };

  const update = items => {
    const n = items.length, pn = recs.length;
    let i, r;
    if (!n) {
      if (pn) clearAll();
      return;
    }
    if (!pn) {
      recs = new Array(n);
      for (i = 0; i < n; i++) {
        recs[i] = r = fresh(items[i], i);
        map.set(keyOf(items[i]), r);
        parent.insertBefore(r.el, marker);
      }
      return;
    }
    // 1. unchanged (same key) head and tail; replaced items are patched in place
    // (identity is checked inline: most items are unchanged, so the key is rarely needed)
    let ns = 0, os = 0, ne = n, oe = pn, a, b;
    while (ns < ne && os < oe) {
      if ((a = items[ns]) !== (b = recs[os].v)) {
        if (keyOf(a) !== keyOf(b)) break;
        refresh(recs[os], a, ns);
      }
      ns++, os++;
    }
    while (ns < ne && os < oe) {
      if ((a = items[ne - 1]) !== (b = recs[oe - 1].v) && keyOf(a) !== keyOf(b)) break;
      ne--, oe--;
      if (a !== b || (ix && ne !== oe)) refresh(recs[oe], a, ne);
    }
    if (ns === ne && os === oe) return;
    mid = new Array(ne - ns);
    const after = oe < pn ? recs[oe].el : marker;
    if (os === oe) {
      // only insertions
      for (i = ns; i < ne; i++) {
        mid[i - ns] = r = fresh(items[i], i);
        map.set(keyOf(items[i]), r);
        parent.insertBefore(r.el, after);
      }
    } else if (ns === ne) {
      // only removals
      for (i = os; i < oe; i++) {
        map.delete(keyOf(recs[i].v));
        drop(recs[i]);
      }
    } else {
      // 2. rows that swapped ends need no lookup
      let s = ns, e = ne, ps = os, pe = oe;
      while (s < e && ps < pe) {
        if (same(items[s], recs[ps].v)) {
          r = mid[s - ns] = recs[ps];
          if (r.v !== items[s] || (ix && s !== ps)) refresh(r, items[s], s);
          s++, ps++;
        } else if (same(items[e - 1], recs[pe - 1].v)) {
          r = mid[e - 1 - ns] = recs[pe - 1];
          if (r.v !== items[e - 1] || (ix && e - 1 !== pe - 1)) refresh(r, items[e - 1], e - 1);
          e--, pe--;
        } else if (same(items[s], recs[pe - 1].v) && same(items[e - 1], recs[ps].v)) {
          const a = recs[ps], b = recs[pe - 1], next = b.el.nextSibling;
          parent.insertBefore(b.el, a.el);
          parent.insertBefore(a.el, next);
          mid[s - ns] = b;
          mid[e - 1 - ns] = a;
          if (b.v !== items[s] || ix) refresh(b, items[s], s);
          if (a.v !== items[e - 1] || ix) refresh(a, items[e - 1], e - 1);
          s++, e--, ps++, pe--;
        } else break;
      }
      // 3. the rest is matched by key
      if (s < e || ps < pe) {
        stamp++;
        let reused = 0;
        for (i = s; i < e; i++) {
          r = map.get(keyOf(items[i]));
          if (r !== undefined && r.h !== stamp) {
            r.h = stamp;
            reused++;
            if (r.v !== items[i] || (ix && r.i !== i)) refresh(r, items[i], i);
          } else r = fresh(items[i], i);
          mid[i - ns] = r;
        }
        if (!reused && marker === null && s === 0 && e === n && ps === 0 && pe === pn) {
          // nothing survives: clear in one DOM call, then append in order
          for (i = ps; i < pe; i++) if (recs[i].s !== null) dispose(recs[i].s);
          map.clear();
          parent.textContent = '';
          for (i = 0; i < n; i++) {
            map.set(keyOf(items[i]), mid[i]);
            parent.appendChild(mid[i].el);
          }
        } else {
          for (i = ps; i < pe; i++)
            if (recs[i].h !== stamp) {
              map.delete(keyOf(recs[i].v));
              drop(recs[i]);
            }
          let ref = e < ne ? mid[e - ns].el : after;
          for (i = e - 1; i >= s; i--) {
            r = mid[i - ns];
            if (r.el.parentNode !== parent) map.set(keyOf(items[i]), r);
            if (r.el.parentNode !== parent || r.el.nextSibling !== ref) parent.insertBefore(r.el, ref);
            ref = r.el;
          }
        }
      }
    }
    recs = recs.slice(0, ns).concat(mid, recs.slice(oe));
    mid = null;
  };

  // A row that fails leaves the list half changed: start from nothing at the next update, and let no row
  // that is not in `recs` yet stay subscribed.
  const abandon = () => {
    for (const r of recs.concat(mid || [])) if (r) drop(r);
    map.clear();
    recs = [];
    mid = null;
  };
  const show = items => {
    try {
      update(items);
    } catch (e) {
      abandon();
      throw e;
    }
    if (map.size !== items.length) duplicate(items);
  };

  const duplicate = items => {
    const seen = new Set();
    for (const item of items) {
      const key = keyOf(item);
      if (seen.has(key)) throw new Error(DEV ? `[vanji] each(): duplicate key "${String(key)}". Keys must be unique.` : 'vanji: duplicate key');
      seen.add(key);
    }
  };

  onCleanup(() => {
    for (let i = 0; i < recs.length; i++) if (recs[i].s !== null) dispose(recs[i].s);
  });

  render(() => {
    const v = items();
    untrack(show, isArray(v) ? v : v == null ? [] : [...v]);
  });

  // `sig() === row.key` holes: one subscription for the list, only the old and new rows are patched
  // spec.s patches only the bindings that read a selection signal (they are left out of spec.u
  // when the item cannot change them)
  const select = spec.s || (r => patch(r, r.v, r.i));
  if (spec.x)
    for (const sig of spec.x) {
      let cur = untrack(sig);
      render(() => {
        const v = sig();
        if (v === cur) return;
        const a = map.get(cur), b = map.get(v);
        cur = v;
        if (a !== undefined) untrack(select, a);
        if (b !== undefined) untrack(select, b);
      });
    }

  // events of the rows: one capture listener per type on the parent. Capture runs before the parent's
  // own (bubbling) listeners, so a row's stopPropagation() stops them, and it also sees events that
  // do not bubble (then only a handler on the target itself runs, as natively).
  if (spec.e)
    for (const type in spec.e) {
      const handlers = spec.e[type];
      parent.addEventListener(type, e => {
        let row = e.target;
        while (row !== null && row.parentNode !== parent) row = row.parentNode;
        if (row === null) return;
        let r;
        for (let i = 0; i < recs.length; i++)
          if (recs[i].el === row) {
            r = recs[i];
            break;
          }
        if (r === undefined) return;
        let node = e.target;
        Object.defineProperty(e, 'currentTarget', { configurable: true, get: () => node });
        try {
          for (;;) {
            for (let j = 0; j < handlers.length; j++) {
              if (handlers[j][0](r) !== node || node.disabled === true) continue;
              const h = handlers[j][1](r.v, r.i);
              if (h != null) call(h, node, e);
              if (e.cancelBubble) return;
            }
            if (node === row || !e.bubbles) return;
            node = node.parentNode;
          }
        } finally {
          delete e.currentTarget;
        }
      }, true);
    }
};

/** Run `fn` in a new scope stored on row `r` (holes of a row that call functions). */
export const rowScope = (r, fn) => {
  r.s = scope();
  try {
    runIn(r.s, fn);
  } catch (e) {
    dispose(r.s); // the row is not in the list yet: nobody else would
    throw e;
  }
};
