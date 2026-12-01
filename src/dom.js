// hayate DOM runtime. `template/insert/attr/...` are called by compiled templates
// (imported from "hayate/internal"); `each/when/mount/define` are public.
import { signal, computed, bind, root, untrack, onCleanup, scope, runIn, dispose } from './signals.js';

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

const flat = (arr, out) => {
  for (let i = 0; i < arr.length; i++) {
    const v = resolve(arr[i]);
    if (isArray(v)) flat(v, out);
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
const place = (parent, v, cur, marker) => {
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

const hInsert = n => {
  n.v = place(n.a, n.f, n.v, n.b);
};
const hAttr = n => setAttr(n.a, n.b, n.f());
const hBool = n => n.a.toggleAttribute(n.b, !!n.f());
const hProp = n => {
  n.a[n.b] = n.f();
};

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

export const prop = (el, name, v) => {
  if (typeof v === 'function') bind(hProp, v, el, name);
  else el[name] = v;
};

// --- event delegation ---
// `@click=${h}` stores `h` on the element (el.$$click) and relies on one listener per event type on
// `document`. The compiler only delegates bubbling, composed UI events, so they also reach `document`
// from inside open shadow roots. Handlers run in bubbling order, see their element as `this` /
// `currentTarget`, and stopPropagation() stops the outer ones. Unlike plain listeners, they run after
// every native listener on the way up (`@click.native` registers a plain listener instead), and handlers
// on disabled elements are skipped (as Solid does).
const delegated = new Set();

const dispatch = e => {
  const key = '$$' + e.type, path = e.composedPath();
  let node;
  Object.defineProperty(e, 'currentTarget', { configurable: true, get: () => node });
  try {
    for (let i = 0; i < path.length; i++) {
      node = path[i];
      if (node === document) break;
      const h = node[key];
      if (h != null && node.disabled !== true) {
        // like native listeners: one handler throwing must not stop the others; the error is still reported
        try {
          if (key + 'Data' in node) h.call(node, node[key + 'Data'], e); // @click=${[fn, data]}
          else typeof h === 'function' ? h.call(node, e) : h.handleEvent(e);
        } catch (x) {
          setTimeout(() => {
            throw x;
          });
        }
        if (e.cancelBubble) break;
      }
    }
  } finally {
    delete e.currentTarget;
  }
};

// on(el, type, h) or, for @type=${[fn, data]}, on(el, type, fn, data)
export function on(el, type, h, data) {
  el['$$' + type] = h;
  if (arguments.length > 3) el['$$' + type + 'Data'] = data;
  if (!delegated.has(type)) {
    delegated.add(type);
    document.addEventListener(type, dispatch);
  }
}

// @type.native=${[fn, data]} (and non-delegated events): a plain listener that calls fn(data, e)
export const bound = (fn, data) =>
  function (e) {
    return fn.call(this, data, e);
  };

// part of a multi-part attribute value: class="a ${x} b"
export const str = v => ((v = resolve(v)) == null ? '' : v);

/**
 * Keyed list. A row is created once per key and reused while `item` stays the same object;
 * rows are moved, not re-rendered, when the order changes.
 */
export const each = (list, key, row) => {
  const map = new Map(); // key -> row scope (v = item, a = DOM node(s), b = index signal, h = visit stamp)
  let prev = [], prevItems = [], prevNodes = [], stamp = 0, multi = 0;
  const withIndex = row.length > 1;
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
    while (end > start && pend > start && items[end - 1] === prevItems[pend - 1]) end--, pend--;
    const head = start, tail = n - end, shift = n - pn;
    const mid = new Array(end - start), midNodes = new Array(end - start);
    // 2. inside the changed window: rows that only swapped ends (a <-> b) need no lookup either
    let s = start, e2 = end, pe = pend;
    while (s < e2 && s < pe) {
      if (items[s] === prevItems[s]) {
        mid[s - start] = prev[s];
        midNodes[s - start] = prevNodes[s];
        s++;
      } else if (items[e2 - 1] === prevItems[pe - 1]) {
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
      if (e !== undefined && e.v === item && e.h !== stamp) {
        if (withIndex) e.b.set(i);
      } else {
        e = scope();
        e.v = item;
        if (withIndex) e.b = signal(i);
        const r = runIn(e, row, item, e.b);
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
        if (n && map.get((k = key(e.v, i))) === e) map.delete(k);
        if (!single(e.a)) multi--;
        dispose(e);
      }
    }
    if (map.size !== n) {
      const seen = new Set();
      for (i = 0; i < n; i++) {
        if (seen.has((k = key(items[i], i))))
          throw new Error(`[hayate] each(): duplicate key "${String(k)}". Keys must be unique.`);
        seen.add(k);
      }
    }
    if (withIndex && shift) for (i = pend; i < pn; i++) prev[i].b.set(i + shift);
    const from = prevNodes;
    // native copies for the untouched parts
    prev = prev.slice(0, head).concat(mid, prev.slice(pend));
    prevNodes = from.slice(0, head).concat(midNodes, from.slice(pend));
    prevItems = items.slice();
    return done(prevNodes, from, head, tail);
  };
  return () => untrack(diff, resolve(list) || []);
};

/** Conditional rendering. The branch is rebuilt only when the truthiness of `cond()` flips. */
export const when = (cond, yes, no) => {
  const c = computed(() => !!cond());
  return () => untrack(c() ? yes : no || (() => {}));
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

/**
 * Optional: expose a component function as a custom element.
 * `component(props, host)` receives one signal per observed attribute.
 */
export const define = (tag, component, { attrs = [], shadow = false } = {}) => {
  customElements.define(
    tag,
    class extends HTMLElement {
      static observedAttributes = attrs;
      constructor() {
        super();
        this._p = {};
        for (const a of attrs) this._p[a] = signal(null);
      }
      connectedCallback() {
        const target = shadow ? this.shadowRoot || this.attachShadow({ mode: 'open' }) : this;
        this._d = mount(() => component(this._p, this), target);
      }
      disconnectedCallback() {
        this._d && this._d();
      }
      attributeChangedCallback(name, _, value) {
        this._p[name].set(value);
      }
    }
  );
};
