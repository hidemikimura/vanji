// vanji DOM runtime. Everything here except `mount` is called by compiled templates
// (imported from "@hidemikimura/vanji/internal"); `each` / `when` in a template hole compile to these.
import { signal, computed, bind, root, untrack, onCleanup, scope, runIn, dispose } from './signals.js';
import { DEV } from './dev.js';

const isArray = Array.isArray;

const resolve = v => {
  while (typeof v === 'function') v = v();
  return v;
};

// kind bits: 1 = several root nodes (returns a DocumentFragment), 2 = SVG fragment,
// 4 = contains custom elements (importNode so they upgrade before properties are set)
export const template = (html, kind = 0) => {
  let proto;
  return () => {
    proto ||= make(html, kind);
    return kind & 4 ? document.importNode(proto, true) : proto.cloneNode(true);
  };
};

const make = (html, kind) => {
  const t = document.createElement('template');
  t.innerHTML = kind & 2 ? `<svg>${html}</svg>` : html;
  let c = t.content;
  if (kind & 2) {
    const svg = c.firstChild;
    c = document.createDocumentFragment();
    c.append(...svg.childNodes);
  }
  return kind & 1 ? c : c.firstChild;
};

// The nodes of an array. `live`: leave functions (live parts) in the list instead of calling them.
export const flat = (arr, out, live) => {
  for (let i = 0; i < arr.length; i++) {
    const v = live ? arr[i] : resolve(arr[i]);
    if (isArray(v)) flat(v, out, live);
    else if (typeof v === 'function') out.push(v);
    else if (v != null && typeof v !== 'boolean') {
      if (v.nodeType === 11) out.push(...v.childNodes);
      else out.push(v.nodeType ? v : document.createTextNode(v));
    }
  }
  return out;
};

// set by each(): a = its node list (known to be flat), p = the list it replaces, h/t = unchanged head/tail counts
const hint = { a: null, p: null, h: 0, t: 0 };

// true when `arr` already is a plain list of nodes (then it is used as-is, without a copy)
const isFlat = arr => {
  for (let i = 0; i < arr.length; i++) {
    const v = arr[i];
    if (v == null || typeof v !== 'object' || !v.nodeType || v.nodeType === 11) return false;
  }
  return true;
};

// Move the DOM from node list `a` to node list `b` (both live before `end`).
const reconcile = (parent, a, b, end, head, tail) => {
  let a0 = head, b0 = head, a1 = a.length - tail, b1 = b.length - tail, i;
  if (!b.length) {
    if (end) for (i = 0; i < a1; i++) a[i].remove();
    else parent.textContent = '';
    return;
  }
  while (a0 < a1 && b0 < b1) {
    if (a[a0] === b[b0]) a0++, b0++;
    else if (a[a1 - 1] === b[b1 - 1]) a1--, b1--;
    else if (a[a0] === b[b1 - 1] && a[a1 - 1] === b[b0]) {
      // the two ends swapped places
      const after = a[--a1].nextSibling;
      parent.insertBefore(a[a1], a[a0]);
      parent.insertBefore(a[a0++], after);
      b0++, b1--;
    } else break;
  }
  const next = b1 < b.length ? b[b1] : end;
  if (a0 === a1) {
    for (; b0 < b1; b0++) parent.insertBefore(b[b0], next);
  } else if (b0 === b1) {
    for (; a0 < a1; a0++) a[a0].remove();
  } else {
    const keep = new Set();
    for (i = b0; i < b1; i++) keep.add(b[i]);
    let kept = 0;
    for (i = a0; i < a1; i++) if (keep.has(a[i])) kept++;
    if (!kept && !end && a1 - a0 === a.length) parent.textContent = ''; // nothing survives: one DOM call
    else if (kept < a1 - a0) for (i = a0; i < a1; i++) if (!keep.has(a[i])) a[i].remove();
    let ref = next;
    for (i = b1 - 1; i >= b0; i--) {
      const n = b[i];
      if (n.parentNode !== parent || n.nextSibling !== ref) parent.insertBefore(n, ref);
      ref = n;
    }
  }
};

// Put `v` where `cur` was. Returns what is now in the DOM: undefined | Node | Node[]
export const place = (parent, v, cur, marker) => {
  v = resolve(v);
  const t = typeof v;
  if (t === 'string' || t === 'number' || t === 'bigint') {
    if (cur && cur.nodeType === 3) {
      cur.data = v;
      return cur;
    }
    v = document.createTextNode(v);
  } else if (v == null || t === 'boolean') v = undefined;
  else if (isArray(v)) {
    if (v !== hint.a && !isFlat(v)) v = flat(v, []);
  }
  else if (v.nodeType === 11) v = [...v.childNodes];
  else if (!v.nodeType) v = document.createTextNode(v);

  if (v === cur) return cur;
  if (isArray(cur) || isArray(v)) {
    // each() reports how many leading / trailing nodes are untouched (valid only against its own last output)
    const known = v === hint.a && cur === hint.p;
    reconcile(parent, isArray(cur) ? cur : cur ? [cur] : [], isArray(v) ? v : v ? [v] : [], marker, known ? hint.h : 0, known ? hint.t : 0);
  } else if (cur) {
    v ? parent.replaceChild(v, cur) : cur.remove();
  } else if (v) parent.insertBefore(v, marker);
  return v;
};

// Two steps: evaluate the hole, then place it. The live parts of an array (holes at a template's root) are read
// by a node of their own, so a part that changes does not evaluate the hole - and create its components - again.
const hInsert = n => {
  let v = resolve(n.f);
  if (isArray(v) && v !== hint.a && !isFlat(v)) {
    v = flat(v, [], true);
    if (v.some(p => typeof p === 'function')) return bind(hParts, v, n);
  }
  n.v = place(n.a, v, n.v, n.b);
};
// `n.a` is the hole's node: it keeps what is in the DOM, also after this node is gone
const hParts = n => {
  const hole = n.a;
  hole.v = place(hole.a, n.f, hole.v, hole.b);
};
const hAttr = n => setAttr(n.a, n.b, n.f());
const hBool = n => n.a.toggleAttribute(n.b, !!n.f());

/** Insert a value before `marker` (or as the only content of `parent`). Functions/arrays are reactive. */
export const insert = (parent, value, marker = null) => {
  const t = typeof value;
  if (t === 'function' || isArray(value)) bind(hInsert, value, parent, marker);
  else if (marker === null && (t === 'string' || t === 'number')) parent.textContent = value;
  else place(parent, value, undefined, marker);
};

export const setAttr = (el, name, v) => (v == null ? el.removeAttribute(name) : el.setAttribute(name, v));

export const attr = (el, name, v) => {
  typeof v === 'function' ? bind(hAttr, v, el, name) : setAttr(el, name, v);
};

export const bool = (el, name, v) => {
  typeof v === 'function' ? bind(hBool, v, el, name) : el.toggleAttribute(name, !!v);
};

// part of a multi-part attribute value: class="a ${x} b"
export const str = v => ((v = resolve(v)) == null ? '' : v);

// --- holes at a template's root: the template returns an array, these are its dynamic parts ---
// A fragment is emptied when inserted, so a root hole cannot keep inserting into it. Instead the part is
// resolved by whatever renders the array (hParts above), which re-flattens the array when a part changes,
// so nodes are never left behind.

/** A root hole that calls a function: its nodes and nested live parts, rebuilt only when what it read changes. */
export const memo = fn => computed(() => flat([resolve(fn)], [], true));

/** A root hole that does not: its nodes, made once (a function value stays reactive, as elsewhere). */
export const nodes = v => (typeof v === 'function' ? memo(v) : flat([v], [], true));

/** A component call in a template hole, `${Card(x)}`: arguments are tracked, the component body is not. */
export const c = (component, ...args) => untrack(() => component(...args));

/**
 * Keyed list, for rows the compiler cannot turn into a fast list (src/list.js): each row has its own
 * scope, and rows are moved, not re-rendered, when the order changes.
 * Compiled from `${each(items, row, { key })}`: `list` is `() => items`. `flags`: 1 = the row takes an
 * index, 2 = "live" rows: the compiler rewrote an inline row function to read its item and index
 * through getters, so a row is kept while its key stays (a replaced item / changed index only sets
 * the row's signals). Without 2 (a named row function, a destructured item), a row is created again
 * when its item object or its index changes.
 */
export const each = (list, row, opts, flags = 0) => {
  const k = opts && opts.key;
  const key = k == null ? v => v : typeof k === 'function' ? k : v => v[k];
  // key -> row scope: v = item (live: a signal of it), a = DOM node(s), b = index (live: a signal), h = visit stamp
  const map = new Map();
  let prev = [], prevItems = [], prevNodes = [], stamp = 0, multi = 0;
  let mid = null; // rows of an update that is not finished
  const live = flags & 2, withIndex = flags & 1 || row.length > 1; // (row.length misses defaults)
  const itemOf = live ? e => e.v.v : e => e.v;
  onCleanup(() => {
    for (let i = 0; i < prev.length; i++) dispose(prev[i]);
  });
  const single = a => a != null && a.nodeType > 0 && a.nodeType !== 11;
  // tell place()/reconcile() what is already known, so they do not rescan the whole list
  const done = (nodes, from, head, tail) => {
    hint.a = multi ? null : nodes;
    hint.p = from;
    hint.h = head;
    hint.t = tail;
    return nodes;
  };
  const diff = items => {
    const n = items.length, pn = prev.length;
    const min = n < pn ? n : pn;
    let start = 0, end = n, pend = pn, i, e, k;
    // 1. unchanged head and tail: plain array compares, no row object is touched
    while (start < min && items[start] === prevItems[start]) start++;
    if (start === n && n === pn) return done(prevNodes, prevNodes, 0, 0);
    // with an index, tail rows keep their index only when the length is unchanged
    while (end > start && pend > start && (!withIndex || live || n === pn) && items[end - 1] === prevItems[pend - 1]) end--, pend--;
    const head = start, tail = n - end;
    const midNodes = new Array(end - start);
    mid = new Array(end - start);
    // 2. inside the changed window: rows that only swapped ends (a <-> b) need no lookup either
    let s = start, e2 = end, pe = pend;
    while (s < e2 && s < pe) {
      if (items[s] === prevItems[s]) {
        mid[s - start] = prev[s];
        midNodes[s - start] = prevNodes[s];
        s++;
      } else if (withIndex && !live) break; // the moves below change indexes: rows are matched (and recreated) by key
      else if (items[e2 - 1] === prevItems[pe - 1]) {
        e = mid[--e2 - start] = prev[--pe];
        midNodes[e2 - start] = prevNodes[pe];
        if (withIndex) e.b.set(e2);
      } else if (items[s] === prevItems[pe - 1] && items[e2 - 1] === prevItems[s]) {
        e = mid[--e2 - start] = prev[s];
        midNodes[e2 - start] = prevNodes[s];
        if (withIndex) e.b.set(e2);
        e = mid[s - start] = prev[--pe];
        midNodes[s - start] = prevNodes[pe];
        if (withIndex) e.b.set(s);
        s++;
      } else break;
    }
    // 3. whatever is left is matched by key
    const fresh = map.size === 0;
    stamp++;
    for (i = s; i < e2; i++) {
      const item = items[i];
      k = key(item, i);
      e = fresh ? undefined : map.get(k);
      if (live && e !== undefined && e.h !== stamp) {
        if (e.v.v !== item) e.v.set(item);
        if (withIndex) e.b.set(i);
      } else if (live || e === undefined || e.v !== item || e.h === stamp || (withIndex && e.b !== i)) {
        e = scope();
        if (live) {
          e.v = signal(item);
          e.b = withIndex ? signal(i) : i;
        } else {
          e.v = item;
          e.b = i;
        }
        mid[i - start] = e;
        const r = runIn(e, row, e.v, e.b);
        if (!single((e.a = r && r.nodeType === 11 ? [...r.childNodes] : r))) multi++;
        map.set(k, e);
      }
      e.h = stamp;
      mid[i - start] = e;
      midNodes[i - start] = e.a;
    }
    // old rows of the window that were not visited are gone
    if (!n) map.clear();
    for (i = s; i < pe; i++) {
      e = prev[i];
      if (e.h !== stamp) {
        if (n && map.get((k = key(itemOf(e), i))) === e) map.delete(k);
        if (!single(e.a)) multi--;
        dispose(e);
      }
    }
    if (map.size !== n) {
      const seen = new Set();
      for (i = 0; i < n; i++) {
        if (seen.has((k = key(items[i], i))))
          throw new Error(DEV ? `[vanji] each(): duplicate key "${String(k)}". Keys must be unique.` : 'vanji: duplicate key');
        seen.add(k);
      }
    }
    // live rows after the window moved by the length change: their index signal follows
    if (live && withIndex && n !== pn) for (i = pend; i < pn; i++) prev[i].b.set(i + n - pn);
    const from = prevNodes;
    // native copies for the untouched parts
    prev = prev.slice(0, head).concat(mid, prev.slice(pend));
    prevNodes = from.slice(0, head).concat(midNodes, from.slice(pend));
    prevItems = items.slice();
    mid = null;
    return done(prevNodes, from, head, tail);
  };
  // a row that fails: dispose all rows, also those not in `prev` yet, and start from nothing at the next update
  const show = items => {
    try {
      return diff(items);
    } catch (e) {
      for (const r of prev.concat(mid || [])) if (r) dispose(r);
      map.clear();
      prev = [];
      prevItems = [];
      prevNodes = [];
      mid = null;
      multi = 0;
      throw e;
    }
  };
  return () => untrack(show, resolve(list) || []);
};

/**
 * Conditional rendering. The branch is rebuilt only when the truthiness of the condition flips.
 * Compiled from `${when(cond, yes, no)}`: every argument arrives as a function.
 */
export const when = (cond, yes, no) => {
  const c = computed(() => !!resolve(cond));
  return () => {
    const branch = c() ? yes : no;
    return branch ? untrack(() => resolve(branch)) : undefined;
  };
};

/** Render `component` into `target` (replacing its content). Returns an unmount function. */
export const mount = (component, target) =>
  root(dispose => {
    target.textContent = '';
    insert(target, typeof component === 'function' ? component() : component);
    return () => {
      dispose();
      target.textContent = '';
    };
  });
