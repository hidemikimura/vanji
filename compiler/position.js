// Vite strips TypeScript before the plugin runs, so the compiler sees other line numbers than the author.
// This maps a position back to the original file through the source map of the earlier transforms.
import { readFile } from 'node:fs/promises';
import { decode } from '@jridgewell/sourcemap-codec';

/**
 * @param {{ mappings: string } | null | undefined} map  source map from the original file to the compiler's input
 * @param {{ line: number, column: number }} at  1-based line, 0-based column in the compiler's input
 * @returns {{ line: number, column: number }} the original position, or `at` when the map does not cover it
 */
export function originalPosition(map, at) {
  const unmapped = { line: at.line, column: at.column };
  if (!map || !map.mappings) return unmapped;
  const segments = decode(map.mappings)[at.line - 1] || [];
  let best = null;
  for (const s of segments) {
    if (s.length < 4) continue;
    if (best !== null && s[0] > at.column) break;
    best = s;
  }
  return best ? { line: best[2] + 1, column: best[3] } : unmapped;
}

/** The source map of the transforms before this plugin, or null when the bundler has none. */
export function combinedMap(context) {
  try {
    return context.getCombinedSourcemap();
  } catch {
    return null; // positions are then reported in the compiled JavaScript
  }
}

/**
 * Vite 8 makes no source map for TypeScript in a build without `build.sourcemap`. Only called when there is
 * something to report: repeat Vite's transform with a map. Null when that does not give the same `code`
 * (another plugin changed it too), because such a map would point to wrong places.
 */
export async function typeScriptMap(code, file, config) {
  try {
    const { transformWithOxc } = await import('vite');
    const { jsxInject, include, exclude, jsxRefreshInclude, jsxRefreshExclude, ...options } = (config && config.oxc) || {};
    const out = await transformWithOxc(await readFile(file, 'utf8'), file, { ...options, decorator: { lower: true, ...options.decorator }, sourceType: 'module', sourcemap: true }, undefined, config);
    return out.code === code ? out.map : null;
  } catch {
    return null; // not Vite 8, or a file that is not on disk
  }
}
