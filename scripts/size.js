// Report the minified + gzipped size of the runtime (what ships to the browser), as a production build
// (src/dev.js turned off by the plugin, dev-only messages and checks removed) and as a development build.
import { build } from 'esbuild';
import { gzipSync, brotliCompressSync } from 'node:zlib';
import { readFile } from 'node:fs/promises';
import { withoutDev } from '../compiler/vite.js';

// what the hayate plugin does in production builds
const production = {
  name: 'hayate-production',
  setup(b) {
    b.onLoad({ filter: /[\\/]src[\\/][\w-]+\.js$/ }, async ({ path }) => ({ contents: withoutDev(await readFile(path, 'utf8')), loader: 'js' }));
  },
};

const size = async (contents, prod) => {
  const out = await build({
    stdin: { contents, resolveDir: new URL('..', import.meta.url).pathname },
    bundle: true, minify: true, format: 'esm', write: false, target: 'es2022', plugins: prod ? [production] : [],
  });
  const code = out.outputFiles[0].contents;
  return { min: code.length, gzip: gzipSync(code).length, brotli: brotliCompressSync(code).length };
};

const measure = async (label, contents) => {
  const p = await size(contents, true), d = await size(contents, false);
  const col = s => `${String(s.min).padStart(5)} B min  ${String(s.gzip).padStart(5)} B gzip  ${String(s.brotli).padStart(5)} B brotli`;
  console.log(`${label.padEnd(42)} production: ${col(p)}   development: ${String(d.gzip).padStart(5)} B gzip`);
};

await measure('everything (public + internal)', `export * from './src/index.js'; export * from './src/internal.js';`);
await measure('typical app (signal, list, mount + tmpl)', `export { signal, computed, mount } from './src/index.js'; export { template, insert, attr, effect, setAttr, list, text } from './src/internal.js';`);
await measure('counter (signal, mount + tmpl)', `export { signal, mount } from './src/index.js'; export { template, insert } from './src/internal.js';`);
