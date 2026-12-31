// The examples in recipes/ ship with the package and are what the documentation points to: run them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { deferred, host, loadRecipe, tick } from './helper.js';
import { mount, signal } from '../src/index.js';

const type = (input, value) => {
  input.value = value;
  input.dispatchEvent(new Event('input', { bubbles: true }));
};
const submit = form => form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
/** A fake API method: records its calls, each answered by the test. */
const fakeApi = () => {
  const calls = [];
  const fn = (...args) => {
    const d = deferred();
    calls.push({ args, abort: args.at(-1), ...d });
    return d.promise;
  };
  return { fn, calls };
};

test('every recipe compiles without a warning', async () => {
  globalThis.localStorage = { getItem: () => null, setItem() {} };
  for (const f of readdirSync(new URL('../recipes/', import.meta.url)).filter(f => f.endsWith('.ts')))
    assert.deepEqual((await loadRecipe(f.slice(0, -3))).warnings, [], f);
});

const search = async () => {
  const { Search } = await loadRecipe('search');
  const api = fakeApi(), el = host();
  const unmount = mount(() => Search(api.fn), el);
  return { ...api, el, unmount, input: el.querySelector('input') };
};

test('search: loading, success, empty', async () => {
  const { calls, el, input } = await search();
  assert.match(el.textContent, /Loading/);
  calls[0].resolve([{ id: 1, title: 'one' }, { id: 2, title: 'two' }]);
  await tick();
  assert.deepEqual([...el.querySelectorAll('li')].map(n => n.textContent), ['one', 'two']);
  type(input, 'zzz');
  assert.match(el.textContent, /Loading/);
  assert.equal(calls[1].args[0], 'zzz');
  calls[1].resolve([]);
  await tick();
  assert.match(el.textContent, /No results/);
  assert.equal(el.querySelector('input'), input, 'the input survives (focus is kept)');
});

test('search: a new query aborts the old request, and a late response or error does not win', async () => {
  const { calls, el, input } = await search();
  type(input, 'a');
  type(input, 'ab');
  assert.deepEqual(calls.map(c => c.abort.aborted), [true, true, false]);
  calls[2].resolve([{ id: 2, title: 'new' }]);
  await tick();
  calls[1].resolve([{ id: 1, title: 'old' }]);
  calls[0].reject(new Error('old error'));
  await tick();
  assert.equal(el.querySelector('ul').textContent, 'new');
  assert.equal(el.querySelector('[role=alert]'), null);
});

test('search: an error can be retried', async () => {
  const { calls, el } = await search();
  calls[0].reject(new Error('offline'));
  await tick();
  assert.match(el.querySelector('[role=alert]').textContent, /offline/);
  el.querySelector('[role=alert] button').click();
  assert.match(el.textContent, /Loading/);
  calls[1].resolve([{ id: 1, title: 'ok' }]);
  await tick();
  assert.equal(el.querySelector('ul').textContent, 'ok');
});

test('search: removing it aborts the request; the late response changes nothing', async () => {
  const { calls, el, unmount } = await search();
  unmount();
  assert.equal(calls[0].abort.aborted, true);
  calls[0].resolve([{ id: 1, title: 'late' }]);
  await tick();
  assert.equal(el.innerHTML, '');
  assert.equal(calls.length, 1);
});

const form = async () => {
  const { ProfileForm } = await loadRecipe('save-form');
  const api = fakeApi(), el = host();
  const unmount = mount(() => ProfileForm({ name: 'Ann', email: 'a@x.y' }, api.fn), el);
  return { ...api, el, unmount, form: el.querySelector('form'), name: el.querySelector('[name=name]') };
};

test('save form: submitting twice saves once, then it can be saved again', async () => {
  const f = await form();
  submit(f.form);
  submit(f.form);
  assert.equal(f.calls.length, 1);
  assert.equal(f.el.querySelector('button').disabled, true);
  f.calls[0].resolve();
  await tick();
  assert.match(f.el.textContent, /Saved/);
  submit(f.form);
  assert.equal(f.calls.length, 2);
});

test('save form: an input event while saving does not open the way for a second save', async () => {
  const f = await form();
  submit(f.form);
  type(f.name, 'late'); // autofill or an extension: the field is read-only for the user
  submit(f.form);
  assert.equal(f.calls.length, 1);
});

test('save form: a failure keeps the input and allows another try', async () => {
  const f = await form();
  type(f.name, 'Bea');
  submit(f.form);
  assert.deepEqual(f.calls[0].args[0], { name: 'Bea', email: 'a@x.y' });
  f.calls[0].reject(new Error('server down'));
  await tick();
  assert.equal(f.name.value, 'Bea');
  assert.equal(f.el.querySelector('[role=alert]').textContent, 'server down');
  assert.equal(f.el.querySelector('button').disabled, false);
  submit(f.form);
  assert.equal(f.calls[1].args[0].name, 'Bea');
});

test('save form: a response after it was removed is ignored', async () => {
  for (const settle of ['resolve', 'reject']) {
    const f = await form();
    submit(f.form);
    f.unmount();
    assert.equal(f.calls[0].abort.aborted, true);
    f.calls[0][settle](new Error('late'));
    await tick();
    assert.equal(f.el.innerHTML, '');
    assert.equal(f.form.querySelector('[role]'), null, 'the detached form is not touched either');
  }
});

const tenants = async () => {
  const { TenantApp } = await loadRecipe('tenant-switch');
  const list = fakeApi(), rename = fakeApi(), el = host();
  const all = [{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }];
  mount(() => TenantApp(all, { listMembers: list.fn, renameMember: rename.fn }), el);
  const to = id => {
    const select = el.querySelector('select');
    select.value = id;
    select.dispatchEvent(new Event('change', { bubbles: true }));
  };
  const names = () => [...el.querySelectorAll('.select')].map(n => n.textContent);
  return { list: list.calls, rename: rename.calls, el, to, names };
};

test('tenant switch: data, selection and edits of the old tenant are gone at once', async () => {
  const t = await tenants();
  t.list[0].resolve([{ id: 1, name: 'Ann' }]);
  await tick();
  t.el.querySelector('.select').click();
  t.el.querySelector('.edit').click();
  type(t.el.querySelector('form input'), 'unsaved');
  assert.ok(t.el.querySelector('.selected'));

  t.to('b');
  assert.deepEqual(t.names(), []);
  assert.equal(t.el.querySelector('form'), null);
  assert.match(t.el.textContent, /Loading/);
  assert.equal(t.list[1].args[0], 'b');

  t.list[1].resolve([{ id: 1, name: 'Bob' }]); // the same id in the other tenant
  await tick();
  assert.deepEqual(t.names(), ['Bob']);
  assert.equal(t.el.querySelector('.selected'), null, 'the selection does not carry over to the same id');
  assert.equal(t.el.querySelector('form'), null);
});

test('tenant switch: late responses for the old tenant do not reach the new one', async () => {
  const t = await tenants();
  t.list[0].resolve([{ id: 1, name: 'Ann' }]);
  await tick();
  t.el.querySelector('.edit').click();
  type(t.el.querySelector('form input'), 'Renamed');
  submit(t.el.querySelector('form'));
  t.to('b');
  t.to('a');
  assert.deepEqual([t.rename[0].abort.aborted, t.list[1].abort.aborted, t.list[2].abort.aborted], [true, true, false]);
  t.list[2].resolve([{ id: 1, name: 'Ann (new)' }]);
  await tick();
  t.list[1].resolve([{ id: 9, name: 'from b' }]);
  t.rename[0].resolve();
  await tick();
  assert.deepEqual(t.names(), ['Ann (new)']);
});

test('tenant switch: a failed save keeps the edit, a successful one updates the row', async () => {
  const t = await tenants();
  t.list[0].resolve([{ id: 1, name: 'Ann' }]);
  await tick();
  t.el.querySelector('.edit').click();
  type(t.el.querySelector('form input'), 'Anna');
  submit(t.el.querySelector('form'));
  submit(t.el.querySelector('form'));
  assert.equal(t.rename.length, 1);
  assert.deepEqual(t.rename[0].args.slice(0, 3), ['a', 1, 'Anna']);
  t.rename[0].reject(new Error('x'));
  await tick();
  assert.equal(t.el.querySelector('form input').value, 'Anna');
  assert.match(t.el.textContent, /Could not save/);
  submit(t.el.querySelector('form'));
  t.rename[1].resolve();
  await tick();
  assert.deepEqual(t.names(), ['Anna']);
  assert.equal(t.el.querySelector('form'), null);
});

test('todo: add, filter, remove, persist', async () => {
  const store = {};
  globalThis.localStorage = { getItem: k => store[k] ?? null, setItem: (k, v) => (store[k] = v) };
  const { TodoApp } = await loadRecipe('todo');
  const el = host();
  mount(TodoApp, el);
  for (const title of ['one', 'two']) {
    type(el.querySelector('form input'), title);
    submit(el.querySelector('form'));
  }
  el.querySelector('li input').click();
  assert.match(el.textContent, /1 left/);
  const [, active] = el.querySelectorAll('footer button');
  active.click();
  assert.equal(active.getAttribute('aria-pressed'), 'true');
  assert.deepEqual([...el.querySelectorAll('li span')].map(n => n.textContent), ['two']);
  el.querySelector('li button').click();
  assert.deepEqual(JSON.parse(store.todos), [{ id: 1, title: 'one', done: true }]);
});

test('form validation: errors appear after the first submit', async () => {
  const { SignupForm } = await loadRecipe('form-validation');
  const sent = [], el = host();
  mount(() => SignupForm(v => sent.push(v)), el);
  const [email, password] = el.querySelectorAll('input');
  assert.equal(el.querySelectorAll('[role=alert]').length, 0);
  submit(el.querySelector('form'));
  assert.equal(el.querySelectorAll('[role=alert]').length, 2);
  type(email, 'a@b.cd');
  type(password, 'long enough');
  submit(el.querySelector('form'));
  assert.deepEqual(sent, [{ email: 'a@b.cd', password: 'long enough' }]);
});

test('shared state: every component that reads the store updates', async () => {
  const { Header, ProductCard } = await loadRecipe('shared-state');
  const title = signal('Shop'), el = host();
  mount(() => [Header(title), ProductCard({ id: 1, name: 'Pen' })], el);
  el.querySelector('button').click();
  el.querySelector('button').click();
  title.set('Store');
  assert.equal(el.querySelector('header').textContent, 'StoreCart: 2');
});

test('table: sorting moves the rows, the selection follows its row', async () => {
  const { ScoreTable } = await loadRecipe('table');
  const el = host();
  mount(() => ScoreTable(signal([{ id: 1, name: 'b', score: 1 }, { id: 2, name: 'a', score: 2 }])), el);
  const names = () => [...el.querySelectorAll('tbody tr')].map(r => r.firstElementChild.textContent).join('');
  assert.equal(names(), 'ab');
  const row = el.querySelector('tbody tr');
  row.click();
  el.querySelectorAll('th button')[1].click();
  assert.equal(names(), 'ba');
  assert.equal(el.querySelector('.selected'), row);
});

test('widget: created after mount, synchronised both ways, destroyed', async () => {
  const { Editor } = await loadRecipe('widget');
  const value = signal('x'), log = [], el = host();
  let change;
  const create = (root, v, onChange) => {
    change = c => onChange((v = c));
    log.push(`create ${v} ${root.isConnected}`);
    return { getValue: () => v, setValue: c => log.push(`set ${(v = c)}`), destroy: () => log.push('destroy') };
  };
  const unmount = mount(() => Editor(value, create), el);
  await tick();
  value.set('y');
  change('z');
  assert.equal(value(), 'z');
  unmount();
  assert.deepEqual(log, ['create x true', 'set y', 'destroy']);
});

const cached = async () => {
  const { MembersApp } = await loadRecipe('shared-cache');
  const list = fakeApi(), rename = fakeApi(), el = host();
  const unmount = mount(() => MembersApp(['a', 'b'], { listMembers: list.fn, renameMember: rename.fn }), el);
  const answer = async (i, names, total = 12) => {
    list.calls[i].resolve({ total, members: names.map((name, id) => ({ id, name })) });
    await tick();
  };
  const names = () => [...el.querySelectorAll('li input')].map(n => n.value);
  const change = (node, value) => { node.value = value; node.dispatchEvent(new Event('change', { bubbles: true })); };
  return { el, list, rename, unmount, answer, names, change, total: () => el.querySelector('.total').textContent, asked: () => list.calls.map(c => c.args.slice(0, 2).join('')) };
};

test('shared-cache: two components share a request, and a page seen before is there at once', async () => {
  const { el, answer, names, total, asked, unmount } = await cached();
  assert.deepEqual(asked(), ['a1']);
  await answer(0, ['Ann', 'Bob']);
  assert.deepEqual([total(), names()], ['12 members', ['Ann', 'Bob']]);
  el.querySelector('.next').click();
  assert.match(el.textContent, /Loading/);
  await answer(1, ['Cid']);
  el.querySelector('.previous').click();
  assert.deepEqual([names(), asked()], [['Ann', 'Bob'], ['a1', 'a2']]);
  unmount();
});

test('shared-cache: a save makes every page out of date; an answer from before it does not win', async () => {
  const { el, list, rename, answer, names, change, asked, unmount } = await cached();
  await answer(0, ['Ann']);
  el.querySelector('.next').click();
  await answer(1, ['Bob']);
  change(el.querySelector('li input'), 'Bea');
  assert.deepEqual(asked(), ['a1', 'a2']); // nothing before the server confirmed
  rename.calls[0].resolve();
  await tick();
  assert.deepEqual(asked(), ['a1', 'a2', 'a1', 'a2']); // both on screen: page 1 for the total, page 2 for the list
  change(el.querySelector('li input'), 'Bee');
  rename.calls[1].resolve();
  await tick();
  assert.deepEqual(list.calls.slice(2, 4).map(c => c.abort.aborted), [true, true]);
  await answer(5, ['Bee'].concat([]));
  await answer(3, ['Bea']);
  assert.ok(!names().includes('Bea'));
  unmount();
});

test('shared-cache: a failed save keeps the answers and says so', async () => {
  const { el, rename, answer, change, asked } = await cached();
  await answer(0, ['Ann']);
  change(el.querySelector('li input'), 'x');
  rename.calls[0].reject(new Error('down'));
  await tick();
  assert.match(el.textContent, /Could not save/);
  assert.deepEqual(asked(), ['a1']);
});

test('shared-cache: nothing of a tenant survives the switch, not even when switching back', async () => {
  const { el, list, answer, names, total, change, asked, unmount } = await cached();
  await answer(0, ['Ann of a']);
  el.querySelector('.next').click(); // a2 is still running
  change(el.querySelector('select'), 'b');
  assert.deepEqual([names(), total(), list.calls[1].abort.aborted, asked().at(-1)], [[], '', true, 'b1']);
  await answer(1, ['late, of a']);
  assert.deepEqual(names(), []);
  await answer(2, ['Bob of b'], 1);
  assert.deepEqual([names(), total()], [['Bob of b'], '1 members']);
  change(el.querySelector('select'), 'a');
  assert.deepEqual([names(), asked().length], [[], 4]);
  unmount();
  assert.equal(list.calls[3].abort.aborted, true);
});
