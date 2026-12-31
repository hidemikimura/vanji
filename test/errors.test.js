// How errors travel through the reactive core (without an errorBoundary).
import test from 'node:test';
import assert from 'node:assert/strict';
import { signal, computed, effect, root, onCleanup, batch } from '../src/index.js';
import { runIn, scope } from '../src/signals.js';
import { host, load, uncaught } from './helper.js';

const boom = () => {
  throw new Error('boom');
};

test('a failing effect throws to the writer, and the other effects still run, now and later', () => {
  const s = signal(0), log = [];
  effect(() => { if (s() === 1) boom(); });
  effect(() => { log.push(s()); });
  assert.throws(() => s.set(1), /boom/);
  s.set(2);
  assert.deepEqual(log, [0, 1, 2]);
});

test('the failing effect itself runs again on the next change', () => {
  const s = signal(0), log = [];
  effect(() => { if (s() === 1) boom(); log.push(s()); });
  assert.throws(() => batch(() => s.set(1)), /boom/);
  s.set(2);
  assert.deepEqual(log, [0, 2]);
});

test('several failures: the first is thrown to the writer, the others are reported as uncaught', async () => {
  const s = signal(0);
  for (const n of ['a', 'b', 'c']) effect(() => { if (s()) throw new Error(n); });
  const rest = await uncaught(() => assert.throws(() => s.set(1), /^Error: a$/));
  assert.deepEqual(rest, ['b', 'c']);
});

test('a failed computed throws to every reader, and recovers, also to the value it had before', () => {
  const s = signal(1), c = computed(() => (s() === 2 ? boom() : s())), seen = [];
  effect(() => {
    try { seen.push(c()); } catch (e) { seen.push(e.message); }
  });
  s.set(2);
  assert.throws(() => c(), /boom/);
  assert.throws(() => c(), /boom/);
  assert.throws(() => c.peek(), /boom/);
  s.set(1);
  assert.equal(c(), 1);
  assert.deepEqual(seen, [1, 'boom', 1]);
});

test('a failing cleanup does not stop the others, and is reported', async () => {
  const log = [], s = signal(0);
  const seen = await uncaught(() => root(dispose => {
    onCleanup(() => log.push('a'));
    onCleanup(boom);
    onCleanup(() => log.push('c'));
    effect(() => { log.push(s()); });
    dispose();
  }));
  s.set(1);
  assert.deepEqual(log, [0, 'a', 'c']);
  assert.deepEqual(seen, ['boom']);
});

for (const [kind, row] of [['fast', 'html`<li>${i.id}${fail(i)}</li>`'], ['generic', 'html`<li>${html`<i>${i.id}${fail(i)}</i>`}</li>`']])
  test(`${kind} list: a row that fails leaves no effects behind, and the next update is right`, async () => {
    const m = await load(`import { html, signal, each, mount } from '@hidemikimura/vanji';
      export { mount }; export const items = signal([]), bad = signal(0), runs = [];
      const fail = i => { runs.push(i.id); if (i.id === bad()) throw new Error('boom'); return ''; };
      export const App = () => html\`<ul>\${each(items(), i => ${row}, { key: 'id' })}</ul>\`;`);
    const el = host(), of = (...ids) => ids.map(id => ({ id }));
    m.mount(m.App, el);
    m.bad.set(3);
    for (const [before, after] of [[[], [1, 2, 3, 4]], [[1, 2], [1, 2, 5, 3]], [[1, 2, 4], [4, 3, 1, 5]], [[1, 2], [6, 3]]]) {
      m.items.set(of(...before));
      assert.throws(() => m.items.set(of(...after)), /boom/);
      m.runs.length = 0;
      m.bad.set(9); // only rows that are shown may react
      assert.deepEqual(m.runs, []);
      m.items.set(of(...after));
      assert.equal(el.textContent, after.join(''));
      m.runs.length = 0;
      m.bad.set(8);
      assert.deepEqual(m.runs.sort(), [...after].sort());
      m.items.set([]);
      m.bad.set(3);
    }
  });

test('mount() / root() that fail stop what they had created', () => {
  const s = signal(0), log = [];
  assert.throws(() => root(() => { effect(() => { log.push(s()); }); boom(); }), /boom/);
  s.set(1);
  assert.deepEqual(log, [0]);
});

test('an error of the caller is not replaced by an error of an effect it triggered', async () => {
  const s = signal(0), t = signal(0);
  effect(() => { if (s()) throw new Error('effect'); });
  const seen = await uncaught(() => {
    assert.throws(() => batch(() => { s.set(1); throw new Error('mine'); }), /mine/);
    assert.throws(() => effect(() => { s.set(2); throw new Error('own'); }), /own/);
  });
  assert.deepEqual(seen, ['effect', 'effect']);
  t.set(1);
});

test('one error read by several effects is reported once; errors before an effect loop are not lost', async () => {
  const s = signal(0), c = computed(() => (s() === 1 ? boom() : 0));
  for (let i = 0; i < 3; i++) effect(() => { c(); });
  assert.deepEqual(await uncaught(() => assert.throws(() => s.set(1), /boom/)), []);
  const a = signal(0), b = signal(0);
  effect(() => { if (a()) boom(); });
  effect(() => { if (a()) b.set(b.peek() + 1); });
  effect(() => { if (b()) a.set(a.peek() + 1); });
  const rest = await uncaught(() => assert.throws(() => a.set(1), /boom/));
  assert.ok(rest.some(m => /effect loop/.test(m)));
});

// ---- effect loops: the loop is stopped, everything else goes on ----

const loops = {
  'two effects': (a, on) => {
    const b = signal(0);
    effect(() => { if (on()) b.set(a() + 1); });
    effect(() => { a.set(b()); });
  },
  'through computeds': (a, on) => {
    const b = signal(0), next = computed(() => a() + 1), same = computed(() => b());
    effect(() => { if (on()) b.set(next()); });
    effect(() => { a.set(same()); });
  },
  'a parent and its child': (a, on) => {
    const b = signal(0);
    effect(() => {
      b();
      effect(() => { if (on()) b.set(a() + 1); });
    });
    effect(() => { a.set(b()); });
  },
};
for (const [name, loop] of Object.entries(loops))
  for (const first of [true, false])
    test(`effect loop (${name}, ${first ? 'before' : 'after'} the others): other effects run, now and later`, () => {
      const a = signal(0), on = signal(false), log = [], shown = [], chained = signal(0), end = [];
      const others = () => {
        const twice = computed(() => a() * 2);
        effect(() => { log.push(on()); });
        effect(() => { shown.push(twice()); }); // reads what the loop writes
        effect(() => { chained.set(on() ? 1 : 0); }); // writes, but is no loop
        effect(() => { end.push(chained()); });
      };
      if (first) loop(a, on);
      others();
      if (!first) loop(a, on);
      assert.throws(() => on.set(true), /effect loop/);
      assert.deepEqual(log, [false, true]);
      assert.deepEqual(end, [0, 1]);
      assert.equal(shown.at(-1), a() * 2);
      on.set(false);
      assert.deepEqual(log, [false, true, false]);
      assert.deepEqual(end, [0, 1, 0]);
      a.set(-5);
      assert.equal(shown.at(-1), a() * 2);
      assert.throws(() => on.set(true), /effect loop/); // the loop itself is not dead either: reported again
      assert.equal(log.at(-1), true);
    });

test('effect loop: the effects of the loop work normally once its cause is gone', () => {
  const a = signal(0), b = signal(0), max = signal(Infinity);
  effect(() => { if (a() > 0 && a() < max()) b.set(a() + 1); });
  effect(() => { a.set(b()); });
  assert.throws(() => a.set(1), /effect loop/);
  max.set(0);
  a.set(1);
  max.set(5);
  assert.equal(a(), 5);
});

test('effect loop in which every round creates new effects ends too', () => {
  const on = signal(false), log = [], owner = scope(); // one owner for all, as in a list
  let made = 0;
  const grow = () => {
    const s = signal(0);
    made++;
    effect(() => { if (s() && on()) runIn(owner, grow); });
    effect(() => { s.set(1); });
  };
  effect(() => { if (on()) runIn(owner, grow); });
  effect(() => { log.push(on()); });
  assert.throws(() => on.set(true), /effect loop/);
  assert.ok(made > 1e5, String(made));
  assert.deepEqual(log, [false, true]);
});

test('more waiting effects than the loop limit: every one runs', () => {
  const s = signal(0);
  let ran = 0;
  for (let i = 0; i < 100_010; i++) effect(() => { s(); ran++; });
  ran = 0;
  try { s.set(1); } catch (e) { assert.match(e.message, /effect loop/); }
  assert.equal(ran, 100_010);
});
