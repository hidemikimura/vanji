// What npm would publish, unpacked into a project of its own: the recipes type-check and build with it, and the
// files the documentation points to are in it. The other tests run against the working tree.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'vite';

const repo = fileURLToPath(new URL('../', import.meta.url));
const app = mkdtempSync(join(repo, 'test/.tmp-pack-')); // below the repository: vite, typescript and acorn resolve
const pkg = join(app, 'node_modules/@hidemikimura/vanji');
after(() => rmSync(app, { recursive: true, force: true }));
before(() => {
  const [{ filename }] = JSON.parse(execFileSync('npm', ['pack', '--ignore-scripts', '--json', '--pack-destination', app], { cwd: repo, encoding: 'utf8' }));
  mkdirSync(pkg, { recursive: true });
  execFileSync('tar', ['-xzf', join(app, filename), '-C', pkg, '--strip-components=1']);
  cpSync(join(pkg, 'recipes'), join(app, 'src'), { recursive: true });
  // without it the imports would resolve to this repository itself, which has the same name
  writeFileSync(join(app, 'package.json'), JSON.stringify({ name: 'consumer', private: true, type: 'module' }));
  writeFileSync(join(app, 'tsconfig.json'), JSON.stringify({
    compilerOptions: { strict: true, noEmit: true, target: 'es2022', module: 'esnext', moduleResolution: 'bundler', lib: ['es2023', 'dom', 'dom.iterable'], types: [] },
    include: ['src'],
  }));
});

test('package: the recipes type-check against the published types', () => {
  const tsc = join(repo, 'node_modules/typescript/bin/tsc');
  assert.doesNotThrow(() => execFileSync(process.execPath, [tsc, '-p', app], { encoding: 'utf8' }), e => assert.fail(e.stdout));
});

test('package: every recipe builds with the published plugin, without a warning or development code', async () => {
  const { default: vanji } = await import(pathToFileURL(join(pkg, 'compiler/vite.js')).href);
  const names = readdirSync(join(app, 'src')), warnings = [];
  writeFileSync(join(app, 'main.ts'), names.map((f, i) => `export * as r${i} from './src/${f.replace('.ts', '')}';`).join('\n'));
  const { output } = await build({
    root: app, configFile: false, logLevel: 'silent', plugins: [vanji()],
    build: { write: false, rollupOptions: { input: join(app, 'main.ts'), preserveEntrySignatures: 'strict', onwarn: w => warnings.push(w.message) } },
  });
  // report.ts is also imported statically here, which Vite mentions; only vanji's own findings count
  assert.deepEqual(warnings.filter(w => w.includes('[vanji]')), []);
  const modules = output.flatMap(c => Object.keys(c.modules ?? {})).filter(f => f.includes('/src/signals.js'));
  assert.ok(modules.length && modules.every(f => f.startsWith(pkg)), modules.join()); // the published files, not the repository's
  const code = output.map(c => c.code ?? '').join('');
  assert.match(code, /Loading/);
  assert.doesNotMatch(code, /\[vanji\]|acorn/);
});

test('package: the files the documentation names are in it', () => {
  const docs = ['llms.txt', 'skills/vanji/SKILL.md', ...readdirSync(join(pkg, 'llms')).map(f => `llms/${f}`)];
  const named = docs.flatMap(d => readFileSync(join(pkg, d), 'utf8').match(/\b(?:llms|recipes)\/[\w-]+\.(?:md|ts)\b/g) ?? []);
  assert.ok(named.length > 10);
  assert.deepEqual([...new Set(named)].filter(f => !existsSync(join(pkg, f))), []);
});
