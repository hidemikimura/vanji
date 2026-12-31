import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { deferred, tick } from './helper.js';
import { signal, batch, root, effect } from '../src/index.js';
import { resourceCache } from '../src/app.js';

const owners = [];
// the timers of unused answers would keep the process alive
afterEach(() => { for (const dispose of owners.splice(0)) dispose(); });

/** A cache whose answers the test settles by hand; `use` makes a resource in a scope of its own. */
const setup = (options = {}) => {
  const calls = [];
  let dispose;
  const cache = root(d => {
    dispose = d;
    owners.push(d);
    return resourceCache((key, abort) => {
      const call = { key, abort, ...deferred() };
      calls.push(call);
      return call.promise; // ignores the abort signal, like many APIs
    }, { maxAge: 1000, ...options });
  });
  const use = (key, opts) =>
    root(stop => {
      const r = cache.resource(key, opts), log = [];
      effect(() => { log.push([r.status(), r.data()]); });
      return { r, stop, log, now: () => [r.status(), r.data()] };
    });
  return { cache, calls, use, dispose };
};
const answer = async (call, data) => (call.resolve(data), tick());
/** Date.now() under control; timers stay real. */
const clock = t => {
  let now = 1e6;
  t.mock.method(Date, 'now', () => now);
  return ms => (now += ms);
};

test('one request for equal keys, whoever asks; other keys have their own', async () => {
  const { calls, use } = setup();
  const a = use(() => ({ q: 'x', sort: [{ key: 'name' }] })), b = use(() => ({ sort: [{ key: 'name' }], q: 'x' })), c = use(() => ({ q: 'y', sort: [] }));
  assert.equal(calls.length, 2);
  await answer(calls[0], 'X');
  assert.deepEqual([a.now(), b.now(), c.now()], [['ready', 'X'], ['ready', 'X'], ['loading', undefined]]);
});

test('an answer is there at once for the next component: no loading state, no request', async () => {
  const { calls, use } = setup();
  const a = use(() => 1);
  await answer(calls[0], 'one');
  a.stop();
  const b = use(() => 1);
  assert.deepEqual(b.log, [['ready', 'one']]);
  assert.equal(calls.length, 1);
});

test('switching the key back and forth uses the kept answers, and never shows one under another key', async () => {
  const { calls, use } = setup(), id = signal('a'), a = use(id), seen = [];
  root(() => effect(() => { seen.push([id(), a.r.data()]); }));
  await answer(calls[0], 'A');
  id.set('b');
  assert.deepEqual(a.now(), ['loading', undefined]);
  await answer(calls[1], 'B');
  id.set('a');
  assert.deepEqual(a.now(), ['ready', 'A']);
  assert.equal(calls.length, 2);
  for (const [k, data] of seen) assert.ok(data === undefined || data === k.toUpperCase(), JSON.stringify(seen));
});

test('removing one component does not cancel the request of another; the last one does', async () => {
  const { calls, use } = setup();
  const a = use(() => 1), b = use(() => 1);
  a.stop();
  assert.equal(calls[0].abort.aborted, false);
  await answer(calls[0], 'one');
  assert.deepEqual(b.now(), ['ready', 'one']);
  const c = use(() => 2), d = use(() => 2);
  c.stop();
  d.stop();
  assert.equal(calls[1].abort.aborted, true);
  await answer(calls[1], 'late');
  assert.deepEqual(use(() => 2).now(), ['loading', undefined]); // a cancelled answer is not kept
  assert.equal(calls.length, 3);
});

test('maxAge: an older answer is shown while it loads again, for everyone who shows it', async t => {
  const pass = clock(t), { calls, use } = setup();
  const a = use(() => 1);
  await answer(calls[0], 'old');
  pass(999);
  assert.deepEqual(use(() => 1).now(), ['ready', 'old']);
  pass(1);
  assert.equal(calls.length, 1); // time alone loads nothing
  const b = use(() => 1);
  assert.deepEqual([a.now(), b.now(), calls.length], [['refreshing', 'old'], ['refreshing', 'old'], 2]);
  await answer(calls[1], 'new');
  assert.deepEqual([a.now(), b.now()], [['ready', 'new'], ['ready', 'new']]);
});

test('maxAge 0 only shares running requests', async () => {
  const { calls, use } = setup({ maxAge: 0 });
  use(() => 1);
  use(() => 1);
  assert.equal(calls.length, 1);
  await answer(calls[0], 'one');
  assert.deepEqual(use(() => 1).now(), ['refreshing', 'one']);
  assert.equal(calls.length, 2);
});

test('invalidate: what is shown loads again once per key, the rest is dropped, other keys stay', async () => {
  const { cache, calls, use } = setup();
  const a = use(() => ({ type: 'list', page: 1 })), b = use(() => ({ type: 'list', page: 1 })), hidden = use(() => ({ type: 'list', page: 2 })), other = use(() => ({ type: 'count' }));
  for (const [i, data] of ['p1', 'p2', 'n'].entries()) await answer(calls[i], data);
  hidden.stop();
  cache.invalidate(key => key.type === 'list');
  assert.deepEqual([a.now(), b.now(), other.now(), calls.length], [['refreshing', 'p1'], ['refreshing', 'p1'], ['ready', 'n'], 4]);
  assert.deepEqual(use(() => ({ type: 'list', page: 2 })).now(), ['loading', undefined]);
  await answer(calls[3], 'p1 new');
  assert.deepEqual([a.now(), b.now()], [['ready', 'p1 new'], ['ready', 'p1 new']]);
});

test('an answer to a request from before the invalidation never wins, in any order', async () => {
  for (const order of [[0, 1], [1, 0]]) {
    const { cache, calls, use } = setup(), a = use(() => 1), b = use(() => 1);
    cache.invalidate();
    assert.deepEqual(calls.map(c => c.abort.aborted), [true, false]);
    for (const i of order) await answer(calls[i], ['before the save', 'after the save'][i]);
    assert.deepEqual([a.now(), b.now(), use(() => 1).now()], Array(3).fill(['ready', 'after the save']));
    assert.equal(calls.length, 2);
  }
});

test('refetch of one resource loads once and updates all of its key', async () => {
  const { calls, use } = setup(), a = use(() => 1), b = use(() => 1);
  await answer(calls[0], 'old');
  a.r.refetch();
  assert.deepEqual([b.now(), calls.length], [['refreshing', 'old'], 2]);
  await answer(calls[1], 'new');
  assert.deepEqual([a.now(), b.now()], [['ready', 'new'], ['ready', 'new']]);
});

test('a failure reaches everyone who waits, keeps their data, and is not kept', async () => {
  const { cache, calls, use } = setup(), a = use(() => 1), b = use(() => 1);
  calls[0].reject('down');
  await tick();
  assert.deepEqual([a.now(), a.r.error(), b.r.error()], [['error', undefined], 'down', 'down']);
  const c = use(() => 1); // asks again, and the others recover with it
  assert.deepEqual([a.now(), calls.length], [['loading', undefined], 2]);
  await answer(calls[1], 'one');
  assert.deepEqual([a.now(), b.now(), c.now()], Array(3).fill(['ready', 'one']));
  cache.invalidate();
  calls[2].reject('down again');
  await tick();
  assert.deepEqual([a.now(), a.r.error()], [['error', 'one'], 'down again']);
  for (const x of [a, b, c]) x.stop();
  assert.deepEqual(use(() => 1).now(), ['loading', undefined]); // the old answer was out of date: not shown again
});

test('a loader that throws at once is an error, not a crash', async () => {
  const cache = root(() => resourceCache(() => { throw new Error('sync'); }, { maxAge: 1 }));
  const r = root(() => cache.resource(() => 1));
  await tick();
  assert.equal(r.error().message, 'sync');
});

test('null keys, enabled and keepData work as in resource()', async () => {
  const { cache, calls, use } = setup(), id = signal(null), on = signal(true);
  const a = use(() => id() && { tenant: id()[0], page: id()[1] }, { enabled: on, keepData: (next, previous) => next.tenant === previous.tenant });
  assert.deepEqual([a.now(), calls.length], [['idle', undefined], 0]);
  id.set(['t', 1]);
  await answer(calls[0], 't1');
  id.set(['t', 2]);
  assert.deepEqual(a.now(), ['refreshing', 't1']);
  id.set(['u', 1]);
  assert.deepEqual(a.now(), ['loading', undefined]);
  on.set(false);
  assert.deepEqual([a.now()[0], calls[2].abort.aborted], ['idle', true]);
  id.set(['t', 1]);
  on.set(true);
  assert.deepEqual([a.now(), calls.length], [['ready', 't1'], 3]);
  on.set(false);
  cache.invalidate();
  assert.equal(calls.length, 3); // paused: loads when it goes on
  on.set(true);
  assert.deepEqual([a.now(), calls.length], [['refreshing', 't1'], 4]);
});

test('clear: nothing old stays, also on screen; running requests are cancelled', async () => {
  const { cache, calls, use } = setup(), a = use(() => 1, { keepData: () => true }), b = use(() => 2);
  await answer(calls[0], 'one');
  a.log.length = 0;
  cache.clear();
  assert.deepEqual(a.log, [['loading', undefined]]);
  assert.equal(calls[1].abort.aborted, true);
  await answer(calls[1], 'old two');
  assert.deepEqual(b.now(), ['loading', undefined]);
  await answer(calls[2], 'one again');
  assert.deepEqual(a.now(), ['ready', 'one again']);
});

test('removing the owner cancels, drops all answers, and refuses new work', async () => {
  const { calls, use, dispose } = setup(), a = use(() => 1), b = use(() => 2); // these live longer than the cache
  await answer(calls[0], 'secret of tenant a');
  dispose();
  assert.equal(calls[1].abort.aborted, true);
  assert.equal(a.r.data(), undefined);
  await answer(calls[1], 'late');
  assert.deepEqual([a.now(), b.now()], [['error', undefined], ['error', undefined]]);
  assert.match(a.r.error().message, /was removed/);
  assert.equal(calls.length, 2);
});

test('keepUnused: an answer nobody shows goes after that time, one on screen stays', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const flush = async () => { for (let i = 0; i < 5; i++) await null; };
  const { calls, use } = setup({ maxAge: Infinity, keepUnused: 50 }), a = use(() => 1), b = use(() => 2);
  calls[0].resolve('one');
  calls[1].resolve('two');
  await flush();
  a.stop();
  t.mock.timers.tick(49);
  const again = use(() => 1); // in time: stays, and the timer is off
  t.mock.timers.tick(100);
  assert.deepEqual([again.now(), use(() => 1).now(), b.now()], [['ready', 'one'], ['ready', 'one'], ['ready', 'two']]);
  b.stop();
  t.mock.timers.tick(50);
  assert.deepEqual(use(() => 2).now(), ['loading', undefined]);
});

test('keepUnused 0 and Infinity', async () => {
  for (const [keepUnused, state] of [[0, 'loading'], [Infinity, 'ready']]) {
    const { calls, use } = setup({ keepUnused }), a = use(() => 1);
    await answer(calls[0], 'one');
    a.stop();
    await new Promise(r => setTimeout(r, 5));
    assert.equal(use(() => 1).now()[0], state);
  }
});

test('maxEntries: the least recently used goes first, keys on screen never', async () => {
  const { calls, use } = setup({ maxEntries: 2 });
  const loads = () => calls.map(c => c.key).join('');
  const visit = async id => { const u = use(() => id); if (u.now()[0] === 'loading') await answer(calls.at(-1), id); u.stop(); };
  const shown = use(() => 's');
  await answer(calls[0], 's');
  await visit('a');
  await visit('b'); // a goes: s is on screen
  await visit('b');
  assert.equal(loads(), 'sab');
  await visit('a');
  assert.equal(loads(), 'saba');
  assert.deepEqual(shown.now(), ['ready', 's']);
  const many = ['1', '2', '3', '4'].map(id => use(() => id)); // more than fit, all on screen
  for (const c of calls.slice(-4)) await answer(c, c.key);
  assert.deepEqual(many.map(u => u.now()[1]), ['1', '2', '3', '4']);
  assert.deepEqual(use(() => '1').now(), ['ready', '1']);
});

test('two caches never share, whatever the key', async () => {
  const a = setup(), b = setup();
  a.use(() => 1);
  await answer(a.calls[0], 'tenant a');
  assert.deepEqual(b.use(() => 1).now(), ['loading', undefined]);
});

test('a key changed twice in a batch creates one request, for the last one', () => {
  const { calls, use } = setup(), id = signal(1), a = use(id);
  batch(() => { id.set(2); a.r.data(); id.set(3); });
  assert.deepEqual(calls.map(c => [c.key, c.abort.aborted]), [[1, true], [3, false]]);
});

test('a key that goes away and comes back before the effects run stays registered', async () => {
  const { cache, calls, use } = setup(), page = signal(1), a = use(page);
  await answer(calls[0], 'old');
  batch(() => { page.set(2); a.r.data(); page.set(1); });
  cache.invalidate();
  assert.equal(calls.filter(c => c.key === 1).length, 2);
  await answer(calls.at(-1), 'new');
  assert.deepEqual(a.now(), ['ready', 'new']);
});

test('the same while its request runs: the answer from before invalidate() does not win', async () => {
  const { cache, calls, use } = setup(), id = signal(1), a = use(id);
  batch(() => { id.set(2); a.r.status(); id.set(1); });
  const before = calls.at(-1);
  cache.invalidate();
  assert.notEqual(calls.at(-1), before);
  await answer(before, 'old');
  assert.equal(a.now()[1], undefined);
  await answer(calls.at(-1), 'new');
  assert.deepEqual(a.now(), ['ready', 'new']);
});

test('refetch() in the same batch as a key change loads the new key, and keeps the answer of the old one', async () => {
  const { calls, use } = setup(), id = signal(1), a = use(id);
  await answer(calls[0], 'one');
  id.set(2);
  await answer(calls[1], 'two');
  batch(() => { id.set(1); a.r.refetch(); });
  assert.deepEqual(calls.map(c => c.key), [1, 2, 1]);
  await answer(calls[2], 'one again');
  assert.deepEqual(a.now(), ['ready', 'one again']);
  id.set(2);
  assert.deepEqual([a.now(), calls.length], [['ready', 'two'], 3]);
  a.stop();
  a.r.refetch();
  assert.equal(calls.length, 3);
});

test('invalidate inside an effect subscribes to nothing', () => {
  const { cache, use } = setup(), s = signal(0);
  use(() => 1);
  let runs = 0;
  root(() => effect(() => { runs++; cache.invalidate(() => s() === 0); }));
  s.set(1);
  assert.equal(runs, 1);
});

test('dev: bad arguments, and keys that can never be shared, are reported', t => {
  assert.throws(() => resourceCache(async () => 1), /maxAge/);
  assert.throws(() => resourceCache({}, { maxAge: 1 }), /must be a function/);
  const warn = t.mock.method(console, 'warn', () => {}), { use } = setup();
  use(() => ({ from: '2026-01-01', tags: ['a'] }));
  assert.equal(warn.mock.callCount(), 0);
  use(() => ({ from: new Date(0) }));
  use(() => ({ from: new Date(1) }));
  assert.equal(warn.mock.callCount(), 1);
  assert.match(warn.mock.calls[0].arguments[0], /never shared/);
});

test('random use: data belongs to the key, one live request per key, every component agrees in the end', async () => {
  const { cache, calls, use } = setup({ maxEntries: 3 });
  const settled = new Set();
  let version = 0;
  const users = [0, 1, 2, 3].map(() => { const id = signal(0), on = signal(true); return { id, on, ...use(id, { enabled: on }) }; });
  for (let i = 0; i < 1500; i++) {
    const p = Math.random(), u = users[Math.floor(Math.random() * users.length)], c = calls[Math.floor(Math.random() * calls.length)];
    if (p < 0.25) u.id.set(Math.floor(Math.random() * 5));
    else if (p < 0.3) batch(() => { const old = u.id(); u.id.set(old + 1); u.r.data(); if (Math.random() < 0.5) u.r.refetch(); u.id.set(old); });
    else if (p < 0.35) u.r.refetch();
    else if (p < 0.4) (version++, cache.invalidate(k => k % 2 === 0));
    else if (p < 0.45) u.on.update(v => !v);
    else if (p < 0.47) cache.clear();
    else if (p < 0.95) (settled.add(c), c.resolve({ key: c.key, version }));
    else (settled.add(c), c.reject(`error ${c.key}`));
    if (Math.random() < 0.5) await null;
    const live = calls.filter(x => !x.abort.aborted && !settled.has(x)).map(x => x.key);
    for (const x of users) {
      const data = x.r.data();
      assert.ok(data === undefined || data.key === x.id(), `${i}`);
    }
    assert.equal(live.length, new Set(live).size, `two requests for one key: ${live}`);
  }
  for (const u of users) batch(() => { u.on.set(true); u.id.set(1); });
  cache.invalidate();
  const running = calls.filter(c => !c.abort.aborted && c.key === 1).at(-1);
  await answer(running, { key: 1, version: 'last' });
  for (const u of users) assert.deepEqual(u.now(), ['ready', { key: 1, version: 'last' }]);
});
