// Report the minified + gzipped size of the runtime (what ships to the browser).
import { build } from 'esbuild';
import { gzipSync, brotliCompressSync } from 'node:zlib';

const measure = async (label, contents) => {
  const out = await build({
    stdin: { contents, resolveDir: new URL('..', import.meta.url).pathname },
    bundle: true, minify: true, format: 'esm', write: false, target: 'es2022',
  });
  const code = out.outputFiles[0].contents;
  console.log(`${label.padEnd(42)} ${String(code.length).padStart(5)} B min  ${String(gzipSync(code).length).padStart(5)} B gzip  ${String(brotliCompressSync(code).length).padStart(5)} B brotli`);
};

await measure('everything (public + internal)', `export * from './src/index.js'; export * from './src/internal.js';`);
await measure('typical app (signal, each, mount + tmpl)', `export { signal, computed, each, mount } from './src/index.js'; export { template, insert, attr, effect, setAttr, on } from './src/internal.js';`);
await measure('counter (signal, mount + tmpl)', `export { signal, mount } from './src/index.js'; export { template, insert, on } from './src/internal.js';`);
