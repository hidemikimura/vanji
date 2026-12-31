// Vite strips TypeScript before the plugin runs, so the compiler sees other line numbers than the author.
// This maps a position back to the original file through the source map of the earlier transforms.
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
