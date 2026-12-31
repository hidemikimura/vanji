// The plugin in a real Vite build: positions in the TypeScript source, structured warnings, failing the build,
// and a production bundle without development code.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';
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
