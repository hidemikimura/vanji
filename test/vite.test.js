// The plugin in a real Vite build: positions in the TypeScript source, structured warnings, failing the build,
// and a production bundle without development code.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'vite';
import { deferred, host, tick } from './helper.js';
import vanji from '../compiler/vite.js';

const project = (t, files) => {
  const dir = mkdtempSync(join(fileURLToPath(new URL('.', import.meta.url)), '.tmp-vite-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  for (const [name, code] of Object.entries(files)) writeFileSync(join(dir, name), code);
  return dir;
};
const run = async (root, onwarn, entry = 'main.ts') => {
  const out = await build({
    root, configFile: false, logLevel: 'silent', plugins: [vanji()],
    build: { write: false, rollupOptions: { input: join(root, entry), onwarn, preserveEntrySignatures: 'strict' } },
  });
  return out.output[0].code;
};

const TYPES = 'interface User {\n  name: string;\n}\n\n';
const STORE = `import { signal } from '@hidemikimura/vanji';\n${TYPES}export const users = signal<User[]>([]);\nexport const add = (u: User) => {\n  users().push(u);\n};\n`;

test('vite: warnings are data, with the position in the TypeScript file, also for modules without templates', async t => {
  const root = project(t, {
    'store.ts': STORE,
    'main.ts': `import { html, signal } from '@hidemikimura/vanji';\nimport { add } from './store';\n${TYPES}const n = signal<number>(0);\nadd({ name: 'x' });\nfetch('/x').then(n.set as never);\ndocument.body.append(html\`<p>\${n()}</p>\` as Node);\n`,
  });
  const seen = [];
  await run(root, w => seen.push(w));
  const found = seen.filter(w => w.plugin === 'vanji').map(w => [w.loc.file.split('/').at(-1), w.loc.line, w.loc.column, w.pluginCode]);
  assert.deepEqual(found.sort(), [['main.ts', 9, 17, 'detached-signal-method'], ['store.ts', 8, 2, 'signal-mutated']]);
  for (const w of seen) {
    assert.ok(w.message.includes(`${w.loc.file}:${w.loc.line}:${w.loc.column} `) && w.message.includes(`[${w.pluginCode}]`), w.message);
    assert.ok(w.hint);
  }
});

test('vite: the documented onwarn setting fails the build', async t => {
  const root = project(t, { 'main.ts': STORE });
  const [, body] = /onwarn\(warning, defaultHandler\) \{\n([\s\S]*?)\n {6}\},/.exec(readFileSync(new URL('../llms/diagnostics.md', import.meta.url), 'utf8'));
  await assert.rejects(run(root, new Function('warning', 'defaultHandler', body)), /\[signal-mutated\]/);
});

test('vite: compile errors point into the TypeScript file', async t => {
  const root = project(t, { 'main.ts': `import { html } from '@hidemikimura/vanji';\n${TYPES}export const a = html\`<div>\`;\n` });
  await assert.rejects(run(root), e => (assert.match(e.message, /main\.ts:6:17 <div> is not closed.*\[html-syntax\]/), true));
});

test('vite: a production bundle has no development code, compiler or unused helper', async t => {
  const recipe = readFileSync(new URL('../recipes/search.ts', import.meta.url), 'utf8');
  const root = project(t, { 'main.ts': recipe });
  const code = await run(root);
  assert.match(code, /Loading/);
  assert.doesNotMatch(code, /\[vanji\]|effect loop: an|detached|acorn|signal-mutated|hint:/);
});

const RECIPES = ['admin-app', 'report', 'search'].map(f => [`${f}.ts`, readFileSync(new URL(`../recipes/${f}.ts`, import.meta.url), 'utf8')]);

test('vite: lazy() makes a chunk of its own, and the production build of the admin recipe works', async t => {
  const root = project(t, {
    ...Object.fromEntries(RECIPES),
    'main.ts': `export { mount } from '@hidemikimura/vanji'; export { AdminApp } from './admin-app';`,
  });
  const warnings = [];
  const { output } = await build({
    root, configFile: false, logLevel: 'silent', plugins: [vanji()], base: './',
    build: { outDir: 'dist', modulePreload: false, rollupOptions: { input: join(root, 'main.ts'), preserveEntrySignatures: 'strict', onwarn: w => warnings.push(w.message) } },
  });
  assert.deepEqual(warnings, []);
  const entry = output.find(c => c.isEntry), report = output.find(c => c.isDynamicEntry);
  assert.match(report.code, /open for/);
  assert.doesNotMatch(entry.code, /open for/);
  assert.doesNotMatch(output.map(c => c.code).join(''), /\[vanji\]|load\(\) read a signal|must be functions/);

  const { AdminApp, mount } = await import(pathToFileURL(join(root, 'dist', entry.fileName)).href);
  const calls = [], reports = [], el = host();
  const api = {
    listMembers: (tenant, q, abort) => { const d = deferred(); calls.push({ tenant, q, abort, ...d }); return d.promise; },
    removeMember: async () => {},
  };
  const unmount = mount(() => AdminApp([{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }], api, id => (id === 'a' ? ['members.remove', 'report.view'] : []), e => reports.push(e)), el);
  const text = () => el.querySelector('div').textContent.replace(/\s+/g, ' ').trim();
  const change = (node, value, type) => { node.value = value; node.dispatchEvent(new Event(type, { bubbles: true })); };
  assert.match(text(), /Loading…/);
  calls[0].resolve([{ id: 1, name: 'Ann' }]);
  await tick();
  assert.match(text(), /Ann Remove Report/);
  change(el.querySelector('input'), 'x', 'input');
  assert.match(text(), /Ann/); // same tenant: rows stay while searching
  el.querySelector('.report').click();
  assert.match(text(), /Loading report…/);
  for (let i = 0; i < 50 && !/open for/.test(text()); i++) await tick();
  assert.match(text(), /Members report ?open for 0 s/);
  change(el.querySelector('select'), 'b', 'change');
  assert.doesNotMatch(text(), /Ann|report|Report|Remove/); // the other tenant: nothing left, not even for a moment
  assert.equal(calls[1].abort.aborted, true);
  calls[1].resolve([{ id: 2, name: 'Bob of A' }]);
  await tick();
  assert.doesNotMatch(text(), /Bob/);
  calls[2].resolve([null]); // a broken answer: this part fails, the rest of the screen stays
  await tick();
  assert.match(text(), /This part failed Try again/);
  assert.equal(reports.length, 1);
  [...el.querySelectorAll('button')].find(b => b.textContent === 'Try again').click();
  calls[3].resolve([]);
  await tick();
  assert.match(text(), /No members/);
  unmount();
});

test('vite: an app that does not use the helpers does not contain them, used ones come one by one', async t => {
  const size = async (name, code) => (await run(project(t, { 'main.ts': `import { mount, html, signal } from '@hidemikimura/vanji';\n${code}` }))).length;
  const app = 'const n = signal(0); mount(() => html`<p>${n()}</p>` as Node, document.body);';
  const [none, unused, ctx, res, cache, all] = [
    await size('none', app),
    await size('unused', `import { resource, resourceCache } from '@hidemikimura/vanji/app';\n${app}`),
    await size('ctx', `import { context, inject } from '@hidemikimura/vanji/app';\n${app} export const C = context('C'); export const f = () => inject(C);`),
    await size('res', `import { resource } from '@hidemikimura/vanji/app';\n${app} export const r = resource;`),
    await size('cache', `import { resourceCache } from '@hidemikimura/vanji/app';\n${app} export const r = resourceCache;`),
    await size('all', `import * as A from '@hidemikimura/vanji/app';\n${app} export const all = Object.values(A);`),
  ];
  assert.equal(unused, none);
  assert.ok(ctx - none < 600 && all - none > 1500, [none, ctx, all].join());
  assert.ok(cache - res > 800, [res, cache].join()); // resource() alone does not bring the cache
});
