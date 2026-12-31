// The documentation for AI assistants is code too. Every ```ts block of llms.txt and llms/*.md is compiled here:
//   ```ts               must compile without a warning, and type-check
//   ```ts bad=<code>    must be reported with exactly that code
//   ```ts config        a config file: type-checked only
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { compile, CompileError } from '../compiler/index.js';
import { lintModule } from '../compiler/lint.js';
import { stripTypes } from './helper.js';

const root = new URL('../', import.meta.url);
const read = path => readFileSync(new URL(path, root), 'utf8');
const DETAILS = readdirSync(new URL('llms/', root)).map(f => `llms/${f}`);
const DOCS = ['llms.txt', 'skills/vanji/SKILL.md', ...DETAILS];
const API = Object.keys(await import('../src/index.js'));
const APP_API = Object.keys(await import('../src/app.js'));
const PRELUDE = `import { ${API.join(', ')} } from '@hidemikimura/vanji'; import { ${APP_API.join(', ')} } from '@hidemikimura/vanji/app';`;

const blocks = DOCS.flatMap(file =>
  [...read(file).matchAll(/^```ts *(.*)\n([\s\S]*?)^```/gm)].map(m => ({
    name: `${file}:${read(file).slice(0, m.index).split('\n').length}`,
    config: m[1] === 'config' || m[2].includes('defineConfig'),
    bad: /^bad=([\w-]+)$/.exec(m[1])?.[1],
    source: m[2].includes("from '@hidemikimura/vanji") ? m[2] : `${PRELUDE} ${m[2]}`,
  }))
);

const codesOf = source => {
  try {
    const js = stripTypes(source);
    return (compile(js)?.warnings ?? lintModule(js)).map(w => w.code);
  } catch (e) {
    if (e instanceof CompileError) return [e.code];
    throw e;
  }
};

/** Type errors of virtual files next to the package's own source (so its name resolves through "exports"). */
const typeErrors = (files, options = {}) => {
  const settings = {
    strict: true, noEmit: true, skipLibCheck: true, target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler, moduleDetection: ts.ModuleDetectionKind.Force,
    lib: ['lib.es2023.d.ts', 'lib.dom.d.ts', 'lib.dom.iterable.d.ts'], types: [], ...options,
  };
  const compilerHost = ts.createCompilerHost(settings);
  const { getSourceFile, fileExists, readFile } = compilerHost;
  compilerHost.fileExists = f => files.has(f) || fileExists(f);
  compilerHost.readFile = f => files.get(f) ?? readFile(f);
  compilerHost.getSourceFile = (f, ...rest) =>
    files.has(f) ? ts.createSourceFile(f, files.get(f), settings.target, true) : getSourceFile(f, ...rest);
  const program = ts.createProgram([...files.keys()], settings, compilerHost);
  return ts.getPreEmitDiagnostics(program).map(d => `${d.file?.fileName}:${d.file ? d.file.getLineAndCharacterOfPosition(d.start).line + 1 : ''} TS${d.code} ${ts.flattenDiagnosticMessageText(d.messageText, ' ')}`);
};

test('the documentation has examples to check', () => {
  assert.ok(blocks.length > 20, `${blocks.length} blocks`);
});

for (const b of blocks.filter(b => !b.config))
  test(`${b.name} ${b.bad ? `is reported as ${b.bad}` : 'compiles without a warning'}`, () => {
    const codes = codesOf(b.source);
    b.bad ? assert.deepEqual([...new Set(codes)], [b.bad]) : assert.deepEqual(codes, []);
  });

test('the correct examples and the recipes type-check in strict mode', () => {
  const dir = fileURLToPath(new URL('test/', root));
  const files = new Map(blocks.filter(b => !b.bad).map(b => [`${dir}${b.name.replace(/\W/g, '_')}.ts`, b.source]));
  for (const f of readdirSync(new URL('recipes/', root))) files.set(fileURLToPath(new URL(`recipes/${f}`, root)), read(`recipes/${f}`));
  files.set(`${dir}about.ts`, 'export const About = (name: string) => name;'); // what the lazy() example imports
  assert.deepEqual(typeErrors(files), []);
});

test('every diagnostic code is documented, and every documented code exists', () => {
  const source = ['index', 'lint', 'template', 'list'].map(f => read(`compiler/${f}.js`)).join('\n');
  const used = new Set([...source.matchAll(/(?:\b(?:err|fail|warn|report)\(\s*|code: )'([a-z]+(?:-[a-z]+)+)'/g)].map(m => m[1]));
  const documented = new Set([...read('llms/diagnostics.md').matchAll(/^\| (`[^|]*`) \|/gm)].flatMap(m => m[1].match(/[a-z]+(?:-[a-z]+)+/g)));
  assert.ok(used.size > 15);
  assert.deepEqual([...documented].sort(), [...used].sort());
});

test('the API list in llms.txt is the real one', () => {
  for (const [title, api] of [['Public API', API], ['Application helpers', APP_API]]) {
    const list = new RegExp(`## ${title} \\((\\d+) exports[^\\n]*\\n([\\s\\S]*?)\\n## `).exec(read('llms.txt'));
    assert.equal(Number(list[1]), api.length);
    assert.deepEqual([...list[2].matchAll(/^ {4}(\w+)/gm)].map(m => m[1]).sort(), [...api].sort());
  }
});

test('files named in the documentation exist and are published', () => {
  const packed = new Set(JSON.parse(execFileSync('npm', ['pack', '--dry-run', '--json', '--ignore-scripts'], { cwd: fileURLToPath(root), encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }))[0].files.map(f => f.path));
  for (const doc of [...DOCS, 'README.md'])
    for (const [path] of read(doc).matchAll(/\b(?:llms|recipes)\/[\w-]+\.(?:md|ts)\b/g)) {
      assert.ok(existsSync(new URL(path, root)), `${doc}: ${path}`);
      assert.ok(packed.has(path), `${path} is not in the package`);
    }
  for (const f of [...DOCS, 'src/index.d.ts', 'src/app.js', 'src/app.d.ts', 'compiler/lint.js']) assert.ok(packed.has(f), `${f} is not in the package`);
  // and every detail file and recipe can be found from the start page
  for (const f of [...DETAILS, ...readdirSync(new URL('recipes/', root)).map(f => `recipes/${f}`)]) assert.ok(read('llms.txt').includes(f), `llms.txt does not mention ${f}`);
});

test('the types of the helpers reject the usual mistakes', () => {
  const dir = fileURLToPath(new URL('test/', root));
  const line = {
    'resource(1, async () => 1);': 1, // a value instead of a function
    'resource(() => id(), async (k: string) => k);': 1, // wrong key type
    'resource(() => id(), async k => k.toFixed()).data().length;': 1, // may be undefined
    'provide(Num, "x", () => null);': 1, // wrong value
    'provide(Num, 1, "child");': 1, // not a function
    'const s: string = inject(Num);': 1,
    'errorBoundary(() => null, {});': 1, // no fallback
    'Lazy(1);': 1, // the component takes a string
    'resource(() => id(), async k => k.toFixed()).data()?.length;': 0, // null is taken out of the key
    'provide(Num, 1, () => Lazy("x"));': 0,
    'provide(Get, id, () => null);': 0, // a signal for a getter
  };
  const head = "import { signal } from '@hidemikimura/vanji'; import { resource, context, provide, inject, errorBoundary, lazy } from '@hidemikimura/vanji/app'; const id = signal<number | null>(1); const Num = context<number>('Num'); const Get = context<() => number | null>('Get'); const Lazy = lazy(async () => (s: string) => s); ";
  const files = new Map(Object.keys(line).map((code, i) => [`${dir}case${i}.ts`, head + code]));
  const errors = typeErrors(files);
  Object.entries(line).forEach(([code, n], i) => assert.equal(errors.some(e => e.includes(`case${i}.ts`)), !!n, `${code} ${errors.filter(e => e.includes(`case${i}.ts`))}`));
});
