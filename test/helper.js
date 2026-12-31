import { JSDOM } from 'jsdom';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';
import { transformSync } from 'esbuild';
import { compile } from '../compiler/index.js';

const dom = new JSDOM('<!doctype html><body></body>');
for (const k of ['window', 'document', 'HTMLElement', 'customElements', 'Node', 'Event', 'SVGElement'])
  globalThis[k] = dom.window[k];

const tmp = join(dirname(fileURLToPath(import.meta.url)), '.tmp');
mkdirSync(tmp, { recursive: true });
let n = 0;

/** Compile a module source with the vanji compiler and import it. */
export async function load(source) {
  const out = compile(source, { id: 'test.js' });
  const file = join(tmp, `m${process.pid}_${n++}.mjs`);
  writeFileSync(file, out ? out.code : source);
  const mod = await import(pathToFileURL(file).href);
  return { ...mod, warnings: out ? out.warnings : [] };
}

export const host = () => {
  const el = document.createElement('div');
  document.body.append(el);
  return el;
};
export const tick = () => new Promise(r => setTimeout(r, 0));

/** Strip TypeScript the way Vite does before the vanji plugin runs. */
export const stripTypes = source => transformSync(source, { loader: 'ts', target: 'esnext' }).code;

/** Compile and import one of the example files in recipes/. */
export const loadRecipe = name => load(stripTypes(readFileSync(new URL(`../recipes/${name}.ts`, import.meta.url), 'utf8')));

/** A promise settled from outside, to control in which order responses arrive. */
export const deferred = () => {
  let resolve, reject;
  const promise = new Promise((res, rej) => ((resolve = res), (reject = rej)));
  return { promise, resolve, reject };
};

/** Errors thrown on their own (setTimeout) while `fn` runs. */
export const uncaught = async fn => {
  const seen = [], listeners = process.listeners('uncaughtException');
  process.removeAllListeners('uncaughtException');
  process.on('uncaughtException', e => seen.push(e.message));
  await fn();
  await new Promise(r => setTimeout(r, 5));
  process.removeAllListeners('uncaughtException');
  listeners.forEach(l => process.on('uncaughtException', l));
  return seen;
};
