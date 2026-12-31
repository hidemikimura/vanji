// Answers of one loader, shared by the resources that ask for the same key. resource() still owns the states a
// component sees; this only decides whether a load needs a request, joins a running one, or has the answer already.
import { signal, computed, effect, batch, untrack, onCleanup } from './signals.js';
import { resource, plain } from './resource.js';
import { DEV } from './dev.js';

const KEEP_UNUSED = 300_000;
const MAX_ENTRIES = 100;
const MAX_TIMEOUT = 2 ** 31 - 1; // a longer setTimeout fires at once

/** Same key? Plain objects and arrays by content, at every level; everything else by identity. */
const sameKey = (a, b) => {
  if (Object.is(a, b)) return true;
  if (!plain(a) || !plain(b) || Array.isArray(a) !== Array.isArray(b)) return false;
  const ka = Object.keys(a);
  return ka.length === Object.keys(b).length && ka.every(k => k in b && sameKey(a[k], b[k]));
};
/** dev only: something in the key that is never the same as an equal one, e.g. a Date. */
const oddPart = v =>
  typeof v === 'function' || (v !== null && typeof v === 'object') ? (plain(v) ? Object.values(v).some(oddPart) : true) : false;

export const resourceCache = (load, { maxAge, keepUnused = KEEP_UNUSED, maxEntries = MAX_ENTRIES } = {}) => {
  if (typeof load !== 'function' || !(maxAge >= 0))
    throw new Error(DEV ? '[vanji] resourceCache(load, { maxAge }): load must be a function and maxAge a number of milliseconds, e.g. resourceCache((id, abort) => api.user(id, abort), { maxAge: 60_000 }).' : 'vanji: resourceCache arguments');

  // { k: key, users, req: running request | null, has, data, at, stale, timer }, least recently used first
  const entries = new Set();
  const epoch = signal(0); // raised by clear(): every resource starts over with a key object of its own
  let closed = false, warned = false;

  const drop = e => {
    clearTimeout(e.timer);
    entries.delete(e);
  };
  const stop = e => {
    const { req } = e;
    e.req = null; // first: the abort must not find it
    if (req) req.abort.abort();
  };
  const trim = () => {
    for (const e of entries) {
      if (entries.size <= maxEntries) return;
      if (!e.users.size && !e.req) drop(e);
    }
  };
  /** After somebody left: is there still a reason to keep the entry? */
  const tidy = e => {
    if (e.users.size || e.req || !entries.has(e)) return;
    drop(e);
    if (closed || !e.has || e.stale || !(keepUnused > 0)) return;
    entries.add(e); // now the most recently used
    if (keepUnused <= MAX_TIMEOUT) e.timer = setTimeout(drop, keepUnused, e);
    trim();
  };
  const find = k => {
    for (const e of entries) if (sameKey(e.k, k)) return e;
    if (DEV && !warned && oddPart(k)) {
      warned = true;
      console.warn('[vanji] resourceCache(): the key contains an object that is only equal to itself (a Date, a class instance, a function, …), so its answer is never shared. Use strings, numbers, plain objects and arrays.');
    }
    const e = { k, users: new Set(), req: null, has: false, data: undefined, at: 0, stale: false, timer: undefined };
    entries.add(e);
    return e;
  };
  /** The answer is no longer good: a running request is dropped too, everyone who shows it asks again (once). */
  const renew = e => {
    stop(e);
    e.stale = true;
    if (e.users.size) for (const u of e.users) u.refetch?.(); // not there yet: `load` itself called invalidate()
    else drop(e);
  };
  const begin = (e, starter) => {
    const abort = new AbortController(), req = { abort, waiting: 0, answer: null };
    e.req = req;
    e.stale = true;
    for (const u of e.users) if (u !== starter) u.refetch(); // they join
    req.answer = new Promise(r => r(load(e.k, abort.signal))).then(
      data => {
        if (e.req === req) {
          Object.assign(e, { req: null, has: true, data, at: Date.now(), stale: false });
          tidy(e);
        }
        return data;
      },
      error => {
        if (e.req === req) {
          e.req = null; // a failure is not kept: whoever asks next loads again
          tidy(e);
        }
        throw error;
      }
    );
    return req;
  };

  const use = (key, { enabled, keepData } = {}) => {
    let last = null;
    const cell = computed(() => {
      const n = epoch(), k = key();
      if (k == null) return (last = null);
      return last !== null && last.n === n && sameKey(last.k, k) ? last : (last = { k, n });
    });
    let mine = null, entry = null;
    const user = { refetch: null };
    /** The entry of the resource's current key; whichever effect runs first moves it. */
    const enter = c => {
      if (mine === c) return entry;
      const old = entry;
      mine = c;
      entry = c === null || closed ? null : find(c.k);
      if (entry) {
        clearTimeout(entry.timer);
        entry.users.add(user);
      }
      if (old && old !== entry) { // the same one: the key went away and came back before the effects ran
        old.users.delete(user);
        tidy(old);
      }
      trim();
      return entry;
    };
    effect(() => {
      const c = cell();
      untrack(() => enter(c));
    });
    let gone = false;
    onCleanup(() => {
      gone = true;
      enter(null);
    });

    const shared = (c, abort) => {
      const e = enter(c);
      if (!e) throw new Error(DEV ? '[vanji] resourceCache(): the component that created this cache was removed. Create the cache in the outermost component that uses it.' : 'vanji: resourceCache is gone');
      const req = e.req || begin(e, user);
      req.waiting++;
      abort.addEventListener('abort', () => {
        if (--req.waiting || e.req !== req) return; // others wait for it, or it is over
        stop(e);
        tidy(e);
      }, { once: true });
      return req.answer;
    };
    const r = resource(
      cell,
      shared,
      { enabled, keepData: keepData && ((next, previous) => next.n === previous.n && keepData(next.k, previous.k)) },
      c => {
        const e = enter(c);
        return e && e.has ? { data: e.data, fresh: !e.stale && Date.now() - e.at < maxAge } : undefined;
      }
    );
    user.refetch = r.refetch;
    return { ...r, refetch: () =>
        batch(() => {
          const e = gone ? null : untrack(() => enter(cell())); // the key may have changed in this batch
          if (e) renew(e);
          else r.refetch();
        }) };
  };

  const clear = () => {
    for (const e of entries) {
      stop(e);
      drop(e);
    }
    epoch.set(epoch.peek() + 1);
  };
  onCleanup(() => {
    closed = true;
    clear(); // also for a resource that was given to something that lives longer: it must not keep the data
  });

  return {
    resource: use,
    invalidate: match =>
      untrack(() =>
        batch(() => {
          for (const e of [...entries]) if (!match || match(e.k)) renew(e);
        })
      ),
    clear,
  };
};
