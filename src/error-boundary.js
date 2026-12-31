// Shows a fallback when what it contains fails: while it is created, in a later update of a hole or an effect, or in
// onMount. Events, promises and cleanups do not run on behalf of the boundary and are reported by the browser.
import { signal, computed, scope, own, runIn, dispose, untrack, onCleanup, isTracking, setCatcher, throwLater } from './signals.js';
import { flat } from './dom.js';
import { parts } from './parts.js';
import { DEV } from './dev.js';

const NOTHING = [];
const BOUNDARY = {}; // marks the scope of a boundary's content; its `b` is the handler

/** Asked by the core when an effect or onMount fails: hand the error to the nearest boundary around `n`. */
const toBoundary = (error, n) => {
  for (; n !== null; n = n.p)
    if (n.a === BOUNDARY) {
      n.b(error);
      return true;
    }
  return false;
};

export const errorBoundary = (fn, { fallback, onError = e => console.error(e) } = {}) => {
  if (typeof fn !== 'function' || typeof fallback !== 'function')
    throw new Error(DEV ? '[vanji] errorBoundary(() => Child(), { fallback: (error, reset) => html`…` }): the content and the fallback must be functions.' : 'vanji: errorBoundary arguments');
  setCatcher(toBoundary);
  const tracked = isTracking(); // in a hole, `() => Chart(id())` follows id() like `${Chart(id())}` does
  const attempt = signal(0);

  const fail = (c, error) => {
    dispose(c.scope); // stop what is left of the content
    // reported first: showing the fallback may fail as well
    try {
      runIn(null, onError, error);
    } catch (e) {
      throwLater(e);
    }
    c.failure.set({ error });
  };

  // Three nodes, so that each is only run again for its own reasons: the content, the fallback, and what is shown.
  const content = computed(() => {
    attempt();
    const c = { scope: scope(), list: null, failure: signal(null) };
    c.scope.a = BOUNDARY;
    c.scope.b = error => fail(c, error);
    onCleanup(() => dispose(c.scope));
    try {
      c.list = (tracked ? own : runIn)(c.scope, () => parts(fn));
    } catch (e) {
      fail(c, e);
    }
    return c;
  });
  const instead = computed(() => {
    const c = content(), f = c.failure();
    if (f === null) return NOTHING;
    let ready = false; // a reset() while the fallback is created would never end
    const reset = () => {
      if (ready && content.peek() === c) attempt.set(attempt.peek() + 1);
    };
    const list = untrack(() => parts(() => fallback(f.error, reset)));
    ready = true;
    return list;
  });
  const shown = computed(() => {
    const c = content();
    instead(); // also while all is well: this is what removes a fallback that is no longer shown
    if (c.failure() === null)
      try {
        return flat(c.list, []); // reads the live parts here, inside the boundary
      } catch (e) {
        fail(c, e);
      }
    return flat(instead(), []);
  });
  return [shown];
};
