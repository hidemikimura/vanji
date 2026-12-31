// Data that is loaded for a key. What the caller sees is DERIVED from the current key, so data of another key is
// gone the moment the key changes, not when some effect gets to run.
import { signal, computed, effect, untrack } from './signals.js';
import { DEV } from './dev.js';

const EMPTY = { cell: null, run: 0, has: false, data: undefined, failed: false, error: undefined };

export const plain = v => {
  const p = v !== null && typeof v === 'object' ? Object.getPrototypeOf(v) : undefined;
  return p === Object.prototype || p === Array.prototype;
};
/** Same key? Compared one level deep, so `() => ({ tenant: t(), q: q() })` is no new key when nothing changed. */
const same = (a, b) => {
  if (Object.is(a, b)) return true;
  if (!plain(a) || !plain(b) || Array.isArray(a) !== Array.isArray(b)) return false;
  const ka = Object.keys(a);
  return ka.length === Object.keys(b).length && ka.every(k => k in b && Object.is(a[k], b[k]));
};

/** dev only: a signal read by `load` is not part of the key, so a change of it does not load again. */
const checkedLoad = load => {
  let warned = false;
  return (key, abort) => {
    const probe = computed(() => ({ result: load(key, abort) }));
    const { result } = probe.peek();
    if (probe.n.src !== null && !warned) {
      warned = true;
      console.warn('[vanji] resource(): load() read a signal. Only the key makes it load again: put the value in the key, or read it with peek() if a change must not load again.');
    }
    return result;
  };
};

/** `lookup(key)` is internal, for resourceCache(): an answer that is already there, { data, fresh }. */
export const resource = (key, load, { enabled, keepData } = {}, lookup) => {
  if (typeof key !== 'function' || typeof load !== 'function')
    throw new Error(DEV ? '[vanji] resource(key, load): both must be functions, e.g. resource(() => userId(), (id, abort) => api.user(id, abort)).' : 'vanji: resource arguments');
  if (DEV) load = checkedLoad(load);

  // one object per key change: going A -> B -> A is a new load, not the old answer
  let last = null;
  const cell = computed(() => {
    const v = key();
    return last !== null && same(last.v, v) ? last : (last = { v });
  });
  const run = signal(1); // raised by refetch()
  const on = computed(() => cell().v != null && (!enabled || !!enabled()));
  const again = signal(0); // see the end of the effect
  const settled = signal(EMPTY); // the last answer, with the cell and run it belongs to

  const answered = (c, s) => s.cell === c && s.run === run();
  const usable = (c, s, busy) =>
    s.has && (s.cell === c || (busy && !!keepData && !!untrack(() => keepData(c.v, s.cell.v))));

  const view = computed(() => {
    const c = cell(), s = settled(), mine = s.cell === c;
    const busy = on() && !answered(c, s);
    const has = usable(c, s, busy), failed = !busy && mine && s.failed;
    return {
      status: busy ? (has ? 'refreshing' : 'loading') : failed ? 'error' : has ? 'ready' : 'idle',
      data: has ? s.data : undefined,
      error: failed ? s.error : undefined,
    };
  });

  effect(() => {
    again();
    const c = cell(), current = run(), active = on();
    const s = settled.peek(), busy = active && !answered(c, s);
    if (s.cell !== c && !untrack(() => usable(c, s, busy))) settled.set(EMPTY); // let go of the old data
    if (!busy) return;
    const known = lookup && lookup(c.v);
    // shown at once; run 0 = not the answer to this run, so an old one is `refreshing`
    if (known) settled.set({ cell: c, run: known.fresh ? current : 0, has: true, data: known.data, failed: false, error: undefined });
    if (known && known.fresh) return;
    const controller = new AbortController(), abort = controller.signal;
    // `aborted` also drops the late answer of a load() that ignores the signal
    const done = data => {
      if (!abort.aborted) settled.set({ cell: c, run: current, has: true, data, failed: false, error: undefined });
    };
    const fail = error => {
      if (abort.aborted) return;
      const old = settled.peek(), has = old.has && old.cell === c; // a failed refresh keeps the data of the same key
      settled.set({ cell: c, run: current, has, data: has ? old.data : undefined, failed: true, error });
    };
    let result;
    try {
      result = untrack(() => load(c.v, abort));
    } catch (e) {
      result = Promise.reject(e);
    }
    Promise.resolve(result).then(done, fail);
    // an effect does not see what it writes itself: load() may have changed the key, paused or refetched
    if (cell.peek() !== c || run.peek() !== current || on.peek() !== active) {
      controller.abort();
      setTimeout(() => again.set(again.peek() + 1));
    }
    return () => controller.abort();
  });

  return {
    data: computed(() => view().data),
    status: computed(() => view().status),
    error: computed(() => view().error),
    refetch: () => run.set(run.peek() + 1),
  };
};
