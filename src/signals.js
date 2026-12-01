// hayate reactive core: signal / computed / effect
// 3-state (CLEAN / CHECK / DIRTY) push-pull graph. Computeds are lazy and cut off
// propagation when their value does not change. Effects run synchronously after a write
// (or at the end of the outermost batch).
//
// Memory layout notes (these matter with thousands of rows):
// - a signal is ONE function object that is also its own graph node (no per-signal closures)
// - observers / sources / owned / cleanups are stored as `null | item | collection`, so the
//   common "exactly one" case allocates nothing
// - template bindings store their target on the node (h/a/b) instead of in a closure

const CLEAN = 0, CHECK = 1, DIRTY = 2;
const isArray = Array.isArray;

let observer = null; // computation currently collecting dependencies
let owner = null;    // computation / scope that owns whatever is created right now
let depth = 0;       // batch depth (a running computation counts as a batch)
let queue = [];      // effects waiting to run
let flushing = false;

// Node fields: f=fn, v=value, s=state, src=sources, obs=observers,
// e=kind (0 computed/scope, 1 internal effect, 2 user effect),
// o=owned nodes, c=cleanups, p=parent owner, x=disposed, h/a/b=binding handler + args
const make = (f, e, s) => ({ f, v: undefined, s, src: null, obs: null, e, o: null, c: null, p: owner, x: false, h: null, a: null, b: null });

const push = (list, item) => (list === null ? item : isArray(list) ? (list.push(item), list) : [list, item]);

const node = (f, e) => {
  const n = make(f, e, DIRTY);
  if (owner !== null) owner.o = push(owner.o, n);
  return n;
};

const track = n => {
  const o = observer, obs = n.obs;
  if (obs === o) return;
  if (obs === null) n.obs = o;
  else if (obs instanceof Set) {
    if (obs.has(o)) return;
    obs.add(o);
  } else (n.obs = new Set()).add(obs).add(o);
  o.src = push(o.src, n);
};

const unsub = (s, n) => {
  const obs = s.obs;
  if (obs === n) s.obs = null;
  else if (obs !== null && obs instanceof Set && obs.delete(n) && !obs.size) s.obs = null;
};

const mark1 = (o, state) => {
  const was = o.s;
  if (was < state) {
    o.s = state;
    if (was === CLEAN) o.e ? queue.push(o) : mark(o, CHECK);
  }
};

const mark = (n, state) => {
  const obs = n.obs;
  if (obs !== null) {
    if (obs instanceof Set) for (const o of obs) mark1(o, state);
    else mark1(obs, state);
  }
};

const clean = n => {
  let list = n.o, i;
  if (list !== null) {
    n.o = null;
    if (isArray(list)) for (i = 0; i < list.length; i++) dispose(list[i]);
    else dispose(list);
  }
  if ((list = n.c) !== null) {
    n.c = null;
    if (isArray(list)) for (i = 0; i < list.length; i++) list[i]();
    else list();
  }
  if ((list = n.src) !== null) {
    n.src = null;
    if (isArray(list)) for (i = 0; i < list.length; i++) unsub(list[i], n);
    else unsub(list, n);
  }
};

export const dispose = n => {
  clean(n);
  n.f = n.a = n.b = null;
  n.v = undefined;
  n.s = CLEAN;
  n.x = true;
};

const update = n => {
  clean(n);
  const po = observer, pw = owner;
  observer = owner = n;
  depth++;
  try {
    const v = n.h !== null ? n.h(n) : n.f();
    if (n.e) {
      if (n.e === 2 && typeof v === 'function') n.c = push(n.c, v);
    } else if (!Object.is(v, n.v)) {
      n.v = v;
      const obs = n.obs;
      if (obs !== null) {
        if (obs instanceof Set) for (const o of obs) o.s = DIRTY;
        else obs.s = DIRTY;
      }
    }
  } finally {
    observer = po;
    owner = pw;
    n.s = CLEAN;
    if (!--depth) flush();
  }
};

// Bring a computation up to date (only recomputes when a source really changed).
const refresh = n => {
  if (n.s === CHECK) {
    const src = n.src;
    if (isArray(src)) {
      for (let i = 0; i < src.length && n.s === CHECK; i++) if (src[i].f) refresh(src[i]);
    } else if (src !== null && src.f) refresh(src);
  }
  if (n.s === DIRTY && n.f) update(n);
  else n.s = CLEAN;
};

// Ancestors first: a parent that re-runs disposes its children, so they never run stale.
const run = n => {
  if (n.p !== null) run(n.p);
  if (n.s !== CLEAN) refresh(n);
};

const flush = () => {
  if (flushing) return;
  flushing = true;
  try {
    for (let i = 0; i < queue.length; i++) {
      if (i > 1e5) throw new Error('[hayate] effect loop: an effect keeps writing to a signal that re-triggers it');
      run(queue[i]);
    }
  } finally {
    queue = [];
    flushing = false;
  }
};

const self = s => {
  if (!s || s.set !== set)
    throw new Error('[hayate] set/update/peek was called detached from its signal. Write `v => s.set(v)` instead of passing `s.set`.');
  return s;
};
function peek() {
  return self(this).v;
}
function set(v) {
  const s = self(this);
  if (!Object.is(s.v, v)) {
    s.v = v;
    mark(s, DIRTY);
    if (!depth) flush();
  }
}
function update_(fn) {
  self(this).set(fn(this.v));
}

/** Reactive value. Read: `s()`. Write: `s.set(v)` / `s.update(fn)`. Untracked read: `s.peek()`. */
export const signal = value => {
  const s = () => {
    if (observer !== null) track(s);
    return s.v;
  };
  s.v = value;
  s.obs = null;
  s.peek = peek;
  s.set = set;
  s.update = update_;
  return s;
};

function cpeek() {
  const n = this.n;
  if (n.s) refresh(n);
  return n.v;
}

/** Derived value. Lazy, cached, and only notifies when the result changes. */
export const computed = fn => {
  const n = node(fn, 0);
  const get = () => {
    if (n.s) refresh(n);
    if (observer !== null) track(n);
    return n.v;
  };
  get.n = n;
  get.peek = cpeek;
  return get;
};

/** Run `fn` now and again whenever a signal it read changes. Returns a dispose function. */
export const effect = fn => {
  const n = node(fn, 2);
  update(n);
  return () => dispose(n);
};

/** Internal effect used by compiled templates (return value is ignored). */
export const render = fn => {
  update(node(fn, 1));
};

/** Internal: effect whose work is `h(node)`; `f`, `a`, `b` live on the node (no closure). */
export const bind = (h, f, a, b) => {
  const n = node(f, 1);
  n.h = h;
  n.a = a;
  n.b = b;
  update(n);
};

/** Group several writes; effects run once at the end. */
export const batch = fn => {
  depth++;
  try {
    return fn();
  } finally {
    if (!--depth) flush();
  }
};

/** Read signals inside `fn` without subscribing to them. */
export const untrack = (fn, arg) => {
  const po = observer;
  observer = null;
  try {
    return fn(arg);
  } finally {
    observer = po;
  }
};

/** Internal: a detached ownership scope (not owned by the current owner). */
export const scope = () => make(null, 0, CLEAN);

/** Internal: run `fn(a, b)` with `n` as owner and no observer. */
export const runIn = (n, fn, a, b) => {
  const po = observer, pw = owner;
  observer = null;
  owner = n;
  try {
    return fn(a, b);
  } finally {
    observer = po;
    owner = pw;
  }
};

/** Create an ownership scope. `fn` receives `dispose`, which tears down everything created inside. */
export const root = fn => {
  const n = scope();
  return runIn(n, fn, () => dispose(n));
};

/** Register `fn` to run when the current scope (component / effect / each row) is disposed or re-runs. */
export const onCleanup = fn => {
  if (owner !== null) owner.c = push(owner.c, fn);
};

/** Run `fn` once after the current synchronous render work, when the created DOM is in the document. */
export const onMount = fn => {
  const o = owner;
  queueMicrotask(() => {
    if (o === null || !o.x) runIn(o, fn);
  });
};

/**
 * O(1) selection. `const isSelected = selector(selectedId)`; then `isSelected(id)` inside a
 * template hole re-runs only for the id that was selected and the id that is selected now.
 */
export const selector = source => {
  const subs = new Map();
  let cur, limit = 64;
  render(() => {
    const v = source();
    if (v !== cur) {
      const a = subs.get(cur), b = subs.get(v);
      cur = v;
      if (a !== undefined) mark(a, DIRTY);
      if (b !== undefined) mark(b, DIRTY);
    }
  });
  return key => {
    if (observer !== null) {
      let n = subs.get(key);
      if (n === undefined) {
        if (subs.size >= limit) {
          for (const [k, m] of subs) if (m.obs === null) subs.delete(k);
          limit = subs.size * 2 + 64;
        }
        subs.set(key, (n = { obs: null }));
      }
      track(n);
    }
    return key === cur;
  };
};
