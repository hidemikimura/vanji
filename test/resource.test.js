import test from 'node:test';
import assert from 'node:assert/strict';
import { deferred, tick } from './helper.js';
import { signal, batch, root, effect, computed } from '../src/index.js';
import { resource } from '../src/app.js';

/** A resource whose answers the test settles by hand. */
const setup = (key, options) => {
  const calls = [];
  let dispose;
  const r = root(d => {
    dispose = d;
    return resource(key, (k, abort) => {
      const call = { key: k, abort, ...deferred() };
      calls.push(call);
      return call.promise; // ignores the abort signal, like many APIs
    }, options);
  });
  const log = [];
  root(() => effect(() => { log.push([r.status(), r.data()]); }));
  return { r, calls, dispose, log, now: () => [r.status(), r.data(), r.error()] };
};

test('loads for the key: loading, then ready; an empty answer is ready', async () => {
  const { calls, now } = setup(() => 1);
  assert.deepEqual(now(), ['loading', undefined, undefined]);
  calls[0].resolve([]);
  await tick();
  assert.deepEqual(now(), ['ready', [], undefined]);
});

test('falsy keys load, null and undefined do not', () => {
  for (const [key, n] of [['', 1], [0, 1], [false, 1], [null, 0], [undefined, 0]]) {
    const { calls, now } = setup(() => key);
    assert.equal(calls.length, n);
    assert.equal(now()[0], n ? 'loading' : 'idle');
  }
});

test('late and out-of-order answers never win, although load ignores the abort signal', async () => {
  const id = signal(1), { calls, now } = setup(id);
  id.set(2);
  id.set(3);
  assert.deepEqual(calls.map(c => c.abort.aborted), [true, true, false]);
  calls[2].resolve('three');
  await tick();
  calls[1].resolve('two');
  calls[0].reject(new Error('one'));
  await tick();
  assert.deepEqual(now(), ['ready', 'three', undefined]);
});

test('a new key drops the data at once: nobody sees the new key with the old data', async () => {
  const tenant = signal('a'), seen = [];
  root(() => effect(() => { tenant(); })); // subscribed before the resource
  let r;
  const calls = [];
  root(() => {
    r = resource(tenant, k => (calls.push(deferred()), calls.at(-1).promise.then(() => `data of ${k}`)));
  });
  root(() => effect(() => { seen.push([tenant(), r.status(), r.data()]); }));
  calls[0].resolve();
  await tick();
  batch(() => {
    tenant.set('b');
    assert.equal(r.data(), undefined); // even before any effect ran
    assert.equal(r.status(), 'loading');
  });
  tenant.set('a'); // back again: loaded again, no flash of the first answer
  assert.deepEqual([r.status(), r.data()], ['loading', undefined]);
  assert.equal(calls.length, 3);
  for (const [t, , data] of seen) assert.ok(data === undefined || data === `data of ${t}`, JSON.stringify(seen));
});

test('refetch keeps the data while it runs, and when it fails; then a retry works', async () => {
  const { r, calls, now } = setup(() => 1);
  calls[0].resolve('old');
  await tick();
  r.refetch();
  assert.deepEqual(now(), ['refreshing', 'old', undefined]);
  const error = new Error('offline');
  calls[1].reject(error);
  await tick();
  assert.deepEqual(now(), ['error', 'old', error]);
  r.refetch();
  assert.deepEqual(now(), ['refreshing', 'old', undefined]);
  calls[2].resolve('new');
  await tick();
  assert.deepEqual(now(), ['ready', 'new', undefined]);
});

test('first load fails: no data, retry goes back to loading; no automatic retry', async () => {
  const { r, calls, now } = setup(() => 1);
  calls[0].reject('no');
  await tick();
  assert.deepEqual(now(), ['error', undefined, 'no']);
  assert.equal(calls.length, 1);
  r.refetch();
  assert.deepEqual(now(), ['loading', undefined, undefined]);
});

test('refetch while loading cancels the running one', async () => {
  const { r, calls, now } = setup(() => 1);
  r.refetch();
  calls[1].resolve('second');
  await tick();
  calls[0].resolve('first');
  await tick();
  assert.equal(calls[0].abort.aborted, true);
  assert.deepEqual(now(), ['ready', 'second', undefined]);
});

test('a load that throws synchronously is an error; an AbortError we did not cause is an error too', async () => {
  const r = root(() => resource(() => 1, () => { throw new Error('sync'); }));
  await tick();
  assert.equal(r.error().message, 'sync');
  const { calls, now } = setup(() => 1);
  calls[0].reject(new DOMException('timeout', 'AbortError'));
  await tick();
  assert.equal(now()[0], 'error');
});

test('keepData: keeps for the keys it allows, only while loading', async () => {
  const tenant = signal('a'), q = signal('');
  const { calls, now, log } = setup(() => ({ tenant: tenant(), q: q() }), { keepData: (next, prev) => next.tenant === prev.tenant });
  calls[0].resolve('a:');
  await tick();
  q.set('x');
  assert.deepEqual(now(), ['refreshing', 'a:', undefined]);
  q.set('xy'); // compared with the key the data belongs to
  assert.deepEqual(now(), ['refreshing', 'a:', undefined]);
  calls[2].reject('down'); // must not show the answer to another query next to the error
  await tick();
  assert.deepEqual(now(), ['error', undefined, 'down']);
  q.set('z');
  calls[3].resolve('a:z');
  await tick();
  log.length = 0;
  batch(() => { tenant.set('b'); q.set(''); });
  assert.deepEqual(log, [['loading', undefined]]);
});

test('an object key with equal fields is the same key; a nested object is not compared', () => {
  const t = signal('a'), other = signal(0), { calls } = setup(() => (other(), { t: t(), page: 1 }));
  other.set(1);
  assert.equal(calls.length, 1);
  t.set('b');
  assert.equal(calls.length, 2);
  const nested = setup(() => (other(), { f: { x: 1 } }));
  other.set(2);
  assert.equal(nested.calls.length, 2);
});

test('pause and resume: cancels, keeps data, loads only what is missing', async () => {
  const on = signal(false), id = signal(1), { r, calls, now } = setup(id, { enabled: on });
  assert.deepEqual([now()[0], calls.length], ['idle', 0]);
  on.set(true);
  on.set(false); // paused while loading
  assert.equal(calls[0].abort.aborted, true);
  assert.equal(now()[0], 'idle');
  on.set(true);
  calls[1].resolve('one');
  await tick();
  on.set(false);
  assert.deepEqual(now(), ['ready', 'one', undefined]);
  on.set(true);
  assert.equal(calls.length, 2); // nothing missing
  on.set(false);
  r.refetch();
  assert.equal(calls.length, 2);
  on.set(true);
  assert.equal(calls.length, 3); // the refetch asked for while paused
  on.set(false);
  id.set(2);
  assert.deepEqual(now(), ['idle', undefined, undefined]);
});

test('after dispose: cancelled, a late answer changes nothing, refetch does nothing', async () => {
  const { r, calls, dispose, log } = setup(() => 1);
  dispose();
  assert.equal(calls[0].abort.aborted, true);
  const before = log.length;
  calls[0].resolve('late');
  r.refetch();
  await tick();
  assert.equal(log.length, before);
  assert.equal(calls.length, 1);
});

test('dev: warns when load reads a signal that is not in the key, not for peek()', t => {
  const warn = t.mock.method(console, 'warn', () => {});
  const q = signal(''), c = computed(() => q());
  root(() => resource(() => 1, () => q.peek()));
  assert.equal(warn.mock.callCount(), 0);
  root(() => resource(() => 1, () => c()));
  assert.match(warn.mock.calls[0].arguments[0], /load\(\) read a signal/);
});

test('random keys, refetches, pauses and answers: data always belongs to the current key', async () => {
  const id = signal(0), on = signal(true), { r, calls, now } = setup(id, { enabled: on });
  for (let i = 0; i < 400; i++) {
    const p = Math.random(), c = calls[Math.floor(Math.random() * calls.length)];
    if (p < 0.3) id.set(Math.floor(Math.random() * 3));
    else if (p < 0.4) r.refetch();
    else if (p < 0.5) on.update(v => !v);
    else if (p < 0.9) c.resolve(`data ${c.key}`);
    else c.reject(`error ${c.key}`);
    if (Math.random() < 0.5) await null;
    const [status, data, error] = now();
    assert.ok(data === undefined || data === `data ${id()}`);
    assert.ok(error === undefined || error === `error ${id()}`);
    if (status === 'ready' || status === 'refreshing') assert.ok(data);
    assert.ok(calls.filter(x => !x.abort.aborted).length <= 1);
  }
});

test('load() that changes its own key or pauses itself: the change counts', async () => {
  const page = signal(5), on = signal(true), seen = [];
  const r = root(() => resource(page, async p => { seen.push(p); if (p > 3) page.set(3); if (p === 2) on.set(false); return `p${p}`; }, { enabled: on }));
  await tick();
  await tick();
  assert.deepEqual([r.status(), r.data(), seen], ['ready', 'p3', [5, 3]]);
  page.set(2);
  await tick();
  await tick();
  assert.deepEqual([r.status(), r.data()], ['idle', undefined]);
});
