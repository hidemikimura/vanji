import test from 'node:test';
import assert from 'node:assert/strict';
import { signal, computed, effect, batch, untrack, root, onCleanup, selector } from '../src/index.js';

test('signal read / write / update / peek', () => {
  const s = signal(1);
  assert.equal(s(), 1);
  s.set(2);
  s.update(n => n + 1);
  assert.equal(s.peek(), 3);
});

test('effect re-runs synchronously and can be disposed', () => {
  const s = signal(0);
  const seen = [];
  const stop = effect(() => seen.push(s()));
  s.set(1);
  s.set(1); // same value: no run
  stop();
  s.set(2);
  assert.deepEqual(seen, [0, 1]);
});

test('computed is lazy, cached, and cuts off unchanged results', () => {
  const s = signal(1);
  let computes = 0, runs = 0;
  const big = computed(() => (computes++, s() > 5));
  assert.equal(computes, 0);
  effect(() => (big(), runs++));
  s.set(2);
  s.set(3);
  assert.equal(computes, 3);
  assert.equal(runs, 1); // result stayed false
  s.set(10);
  assert.equal(runs, 2);
});

test('diamond dependency runs the effect once with consistent values', () => {
  const s = signal(1);
  const a = computed(() => s() * 2);
  const b = computed(() => s() + 1);
  const seen = [];
  effect(() => seen.push(a() + b()));
  s.set(2);
  assert.deepEqual(seen, [4, 7]);
});

test('chained computeds propagate', () => {
  const s = signal(1);
  const a = computed(() => s() + 1);
  const b = computed(() => a() * 10);
  const seen = [];
  effect(() => seen.push(b()));
  s.set(2);
  assert.deepEqual(seen, [20, 30]);
  assert.equal(b(), 30);
});

test('batch groups writes', () => {
  const a = signal(1), b = signal(1);
  let runs = 0;
  effect(() => (a(), b(), runs++));
  batch(() => {
    a.set(2);
    b.set(2);
  });
  assert.equal(runs, 2);
});

test('untrack does not subscribe', () => {
  const a = signal(1);
  let runs = 0;
  effect(() => (untrack(a), runs++));
  a.set(2);
  assert.equal(runs, 1);
});

test('cleanup: onCleanup and returned function run before re-run and on dispose', () => {
  const s = signal(0);
  const log = [];
  const stop = effect(() => {
    const v = s();
    onCleanup(() => log.push(`a${v}`));
    return () => log.push(`b${v}`);
  });
  s.set(1);
  stop();
  assert.deepEqual(log, ['a0', 'b0', 'a1', 'b1']);
});

test('nested effects are disposed when the parent re-runs', () => {
  const outer = signal(0), inner = signal(0);
  let innerRuns = 0;
  effect(() => {
    outer();
    effect(() => (inner(), innerRuns++));
  });
  inner.set(1);
  assert.equal(innerRuns, 2);
  outer.set(1); // re-creates the inner effect
  assert.equal(innerRuns, 3);
  inner.set(2); // only the live inner effect runs
  assert.equal(innerRuns, 4);
});

test('parent effect runs before a stale child', () => {
  const show = signal(true), data = signal({ v: 1 });
  const log = [];
  effect(() => {
    if (show()) effect(() => log.push(data().v));
  });
  batch(() => {
    data.set(null); // child would throw if it ran first
    show.set(false);
  });
  assert.deepEqual(log, [1]);
});

test('root disposes everything created inside', () => {
  const s = signal(0);
  let runs = 0;
  const dispose = root(d => (effect(() => (s(), runs++)), d));
  s.set(1);
  dispose();
  s.set(2);
  assert.equal(runs, 2);
});

test('writes inside an effect are applied after it finishes', () => {
  const a = signal(1), b = signal(0);
  const seen = [];
  effect(() => b.set(a() * 2));
  effect(() => seen.push(b()));
  a.set(5);
  assert.deepEqual(seen, [2, 10]);
});

test('effect loop is reported instead of hanging', () => {
  const a = signal(0), b = signal(0);
  effect(() => b.set(a() + 1));
  assert.throws(() => effect(() => a.set(b() + 1)), /effect loop/);
});

test('selector notifies only the previous and the new key', () => {
  const selected = signal(1);
  const is = selector(selected);
  const runs = [0, 0, 0, 0];
  const seen = [];
  for (const id of [1, 2, 3]) effect(() => { seen[id] = is(id); runs[id]++; });
  assert.deepEqual(seen.slice(1), [true, false, false]);
  selected.set(3);
  assert.deepEqual(seen.slice(1), [false, false, true]);
  assert.deepEqual(runs.slice(1), [2, 1, 2]);
  selected.set(99);
  assert.deepEqual(runs.slice(1), [2, 1, 3]);
});

test('selector forgets keys whose observers are gone', () => {
  const selected = signal(-1);
  const is = selector(selected);
  let live = 0;
  for (let round = 0; round < 50; round++) {
    const stops = [];
    for (let i = 0; i < 100; i++) stops.push(effect(() => { is(round * 100 + i); live++; }));
    stops.forEach(s => s());
  }
  selected.set(4999); // must not run disposed effects
  assert.equal(live, 5000);
});

test('many observers on one signal, added and removed', () => {
  const s = signal(0);
  let runs = 0;
  const stops = Array.from({ length: 5 }, () => effect(() => (s(), runs++)));
  s.set(1);
  assert.equal(runs, 10);
  stops.slice(0, 4).forEach(f => f());
  s.set(2);
  assert.equal(runs, 11);
  stops[4]();
  s.set(3);
  assert.equal(runs, 11);
  effect(() => (s(), s(), runs++)); // reading twice subscribes once
  s.set(4);
  assert.equal(runs, 13);
});

test('a detached set/update explains itself', () => {
  const s = signal(0);
  const { set } = s;
  assert.throws(() => set(1), /detached from its signal/);
  assert.throws(() => [1].map(s.update), /detached from its signal/);
});
