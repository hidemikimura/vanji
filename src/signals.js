// vanji reactive core: signal / computed / effect
// 3-state (CLEAN / CHECK / DIRTY) push-pull graph. Computeds are lazy and cut off
// propagation when their value does not change. Effects run synchronously after a write
// (or at the end of the outermost batch).
//
// Memory layout notes (these matter with thousands of rows):
// - a signal is ONE function object that is also its own graph node (no per-signal closures)
// - observers / sources / owned / cleanups are stored as `null | item | collection`, so the
//   common "exactly one" case allocates nothing
// - template bindings store their target on the node (h/a/b) instead of in a closure

import { DEV } from './dev.js';

const CLEAN = 0, CHECK = 1, DIRTY = 2;
const LOOP_LIMIT = 1e5; // effects run by one flush before it is taken for a loop
const isArray = Array.isArray;

let observer = null; // computation currently collecting dependencies
let owner = null;    // computation / scope that owns whatever is created right now
let depth = 0;       // batch depth (a running computation counts as a batch)
let queue = [];      // effects waiting to run
let flushing = false;
let running = null;  // computation the flush is working on (whose error it is)
let catcher = null;  // set by errorBoundary() (src/error-boundary.js): (error, node) => true when a boundary took it

// Node fields: f=fn, v=value, s=state, src=sources, obs=observers,
// b on a computed: { e: error } when its function threw (readers throw it again), else null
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

/** Throw `e` on its own, where nothing is waiting for it: reported as an uncaught error, never swallowed. */
export const throwLater = e => {
  setTimeout(() => {
    throw e;
  });
};

// one failing cleanup must not keep the others from running
const cleanup = fn => {
  try {
    untrack(fn);
  } catch (e) {
    throwLater(e);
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
    if (isArray(list)) for (i = 0; i < list.length; i++) cleanup(list[i]);
    else cleanup(list);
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

const observersDirty = n => {
  const obs = n.obs;
  if (obs !== null) {
    if (obs instanceof Set) for (const o of obs) o.s = DIRTY;
    else obs.s = DIRTY;
  }
};

const update = n => {
  clean(n);
  const po = observer, pw = owner;
  observer = owner = n;
  depth++;
  let failed = false;
  try {
    const v = n.h !== null ? n.h(n) : n.f();
    if (n.e) {
      if (n.e === 2 && typeof v === 'function') n.c = push(n.c, v);
    } else if (n.b !== null || !Object.is(v, n.v)) {
      n.v = v;
      n.b = null;
      observersDirty(n);
    }
  } catch (e) {
    if (n.e) {
      failed = true;
      throw e;
    }
    // a computed keeps its error: everyone who reads it gets it, not just the first
    n.b = { e };
    observersDirty(n);
  } finally {
    observer = po;
    owner = pw;
    n.s = CLEAN;
    if (!--depth) failed ? flushAfterError() : flush();
  }
};

/** Internal: run computation `n` again now (a list row's effects after its item was replaced). */
export const rerun = n => {
  if (n.f) update(n);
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
  if (n.s !== CLEAN) {
    running = n;
    refresh(n);
  }
};

// Take an effect of a loop out of the queue without running it. Its computeds are brought up to date,
// because only a clean source reports the next change: the effect runs again on the next write.
const skip = n => {
  const src = n.src;
  if (isArray(src)) {
    for (let i = 0; i < src.length; i++) if (src[i].f) refresh(src[i]);
  } else if (src !== null && src.f) refresh(src);
  n.s = CLEAN;
};

// After LOOP_LIMIT effects the loop is reported and wound down: an effect that queued others since then
// is not run again, so the loop ends while all other effects still run and show the final values.
const flush = () => {
  if (flushing) return;
  flushing = true;
  let errors = null, limit = LOOP_LIMIT, writers = null, stop = false;
  try {
    for (let i = 0; i < queue.length; i++) {
      const n = queue[i];
      if (i === limit) {
        if (writers === null) {
          (errors ||= []).push(new Error(DEV ? '[vanji] effect loop: effects keep writing to signals that re-trigger each other' : 'vanji: effect loop'));
          writers = new Set();
          limit = queue.length + LOOP_LIMIT;
        } else stop = true; // every round creates new effects
      }
      if (writers !== null && (stop || writers.has(n))) {
        skip(n);
        continue;
      }
      const queued = queue.length;
      // an effect that fails does not keep the others from running; its error is thrown at the end
      try {
        run(n);
      } catch (e) {
        if ((catcher === null || !catcher(e, running)) && !(errors ||= []).includes(e)) errors.push(e);
      }
      if (writers !== null && queue.length > queued) writers.add(n);
    }
  } finally {
    queue = [];
    flushing = false;
    running = null;
  }
  if (errors !== null) {
    for (let i = 1; i < errors.length; i++) throwLater(errors[i]);
    throw errors[0];
  }
};

// flush() while an error is on its way to the caller: an error of an effect must not replace it
const flushAfterError = () => {
  try {
    flush();
  } catch (e) {
    throwLater(e);
  }
};

// dev only: explain a set/update/peek that lost its signal (production just uses `this`)
const self = s => {
  if (DEV && (!s || s.set !== set))
    throw new Error('[vanji] set/update/peek was called detached from its signal. Write `v => s.set(v)` instead of passing `s.set`.');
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

const result = n => {
  if (n.b !== null) throw n.b.e;
  return n.v;
};

function cpeek() {
  const n = this.n;
  if (n.s) refresh(n);
  return result(n);
}

/** Derived value. Lazy, cached, and only notifies when the result changes. */
export const computed = fn => {
  const n = node(fn, 0);
  const get = () => {
    if (n.s) refresh(n);
    if (observer !== null) track(n);
    return result(n);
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
  let v;
  try {
    v = fn();
  } catch (e) {
    if (!--depth) flushAfterError();
    throw e;
  }
  if (!--depth) flush();
  return v;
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

/** Internal: like runIn, but signals read by `fn` are tracked by whoever is running now. */
export const own = (n, fn) => {
  const pw = owner;
  owner = n;
  try {
    return fn();
  } finally {
    owner = pw;
  }
};

/** Internal: is a computation collecting dependencies right now? */
export const isTracking = () => observer !== null;

/** Internal: who owns what is created right now (null after an await, in an event handler, …). */
export const currentOwner = () => owner;

/** Internal: `fn(error, node)` is asked first when an effect or onMount callback fails. */
export const setCatcher = fn => {
  catcher = fn;
};

/** Create an ownership scope. `fn` receives `dispose`, which tears down everything created inside. */
export const root = fn => {
  const n = scope();
  try {
    return runIn(n, fn, () => dispose(n));
  } catch (e) {
    dispose(n); // the caller got no way to stop what was created before the failure
    throw e;
  }
};

/** Register `fn` to run when the current scope (component / effect / each row) is disposed or re-runs. */
export const onCleanup = fn => {
  if (owner !== null) owner.c = push(owner.c, fn);
};

/** Run `fn` once after the current synchronous render work, when the created DOM is in the document. */
export const onMount = fn => {
  const o = owner;
  queueMicrotask(() => {
    if (o !== null && o.x) return;
    try {
      runIn(o, fn);
    } catch (e) {
      if (catcher === null || !catcher(e, o)) throw e;
    }
  });
};
