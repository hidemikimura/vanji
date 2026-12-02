// Benchmark results from the repository's bench/ (see README): Apple M5 (10 cores), Chromium 159 headless,
// median of 3 runs of `node bench.mjs 9`, script time in ms. 2026-12, vanji main (after 0.1.0).
export const IMPLS = [
  ['vanilla', { en: 'Vanilla JS', ja: '素の JS' }],
  ['vanji', { en: 'vanji', ja: 'vanji' }],
  ['thane', { en: 'thane 0.2', ja: 'thane 0.2' }],
  ['solid', { en: 'Solid 1.9', ja: 'Solid 1.9' }],
  ['svelte', { en: 'Svelte 5', ja: 'Svelte 5' }],
  ['lit', { en: 'lit-html 3', ja: 'lit-html 3' }],
];

export const OPS = [
  { id: 'create', en: 'Create 1,000 rows', ja: '1,000 行作成', ms: { vanilla: 1.59, vanji: 1.64, lit: 4.26, solid: 2.66, svelte: 3.26, thane: 1.63 } },
  { id: 'replace', en: 'Replace 1,000 rows', ja: '1,000 行置換', ms: { vanilla: 2.94, vanji: 3.13, lit: 6.36, solid: 4.04, svelte: 4.67, thane: 3.01 } },
  { id: 'update', en: 'Update every 10th row', ja: '10 行おきに更新', ms: { vanilla: 0.045, vanji: 0.06, lit: 0.18, solid: 0.13, svelte: 0.225, thane: 0.065 } },
  { id: 'select', en: 'Select a row', ja: '行の選択', ms: { vanilla: 0.01, vanji: 0.02, lit: 0.14, solid: 0.045, svelte: 0.355, thane: 0.015 } },
  { id: 'swap', en: 'Swap 2 rows', ja: '2 行入れ替え', ms: { vanilla: 0.02, vanji: 0.05, lit: 0.175, solid: 0.165, svelte: 0.255, thane: 0.045 } },
  { id: 'remove', en: 'Remove a row', ja: '1 行削除', ms: { vanilla: 0.02, vanji: 0.055, lit: 0.165, solid: 0.085, svelte: 0.195, thane: 0.045 } },
  { id: 'append', en: 'Append 1,000 rows', ja: '1,000 行追加', ms: { vanilla: 1.91, vanji: 1.99, lit: 4.36, solid: 2.72, svelte: 3.42, thane: 1.72 } },
  { id: 'clear', en: 'Clear 1,000 rows', ja: '1,000 行クリア', ms: { vanilla: 1.48, vanji: 1.83, lit: 2.16, solid: 1.69, svelte: 2.12, thane: 1.6 } },
  { id: 'create10k', en: 'Create 10,000 rows', ja: '10,000 行作成', ms: { vanilla: 15.1, vanji: 16.4, lit: 37, solid: 22.1, svelte: 29, thane: 15.9 } },
];

/**
 * Light operations repeated 400 times in one page (bench/micro.mjs), µs per operation, median of 7 pages.
 * The table above has only a few 5 µs timer steps for these, so read their ratios here.
 */
export const LIGHT = [
  { id: 'update', en: 'Update every 10th row', ja: '10 行おきに更新', us: { vanilla: 54.9, vanji: 67.9, lit: 157.4, solid: 108.2, svelte: 130.0, thane: 62.6 } },
  { id: 'select', en: 'Select a row', ja: '行の選択', us: { vanilla: 1.1, vanji: 1.9, lit: 78.6, solid: 8.1, svelte: 145.9, thane: 2.6 } },
  { id: 'swap', en: 'Swap 2 rows', ja: '2 行入れ替え', us: { vanilla: 19.2, vanji: 25.0, lit: 101.6, solid: 106.0, svelte: 87.0, thane: 24.6 } },
  { id: 'remove', en: 'Remove a row', ja: '1 行削除', us: { vanilla: 18.8, vanji: 31.3, lit: 122.2, solid: 58.4, svelte: 72.3, thane: 29.1 } },
];

/** JS heap + Blink heap growth after rendering 10,000 rows (KB). */
export const MEMORY = { vanilla: 72458, thane: 72559, vanji: 72757, solid: 81625, svelte: 84107, lit: 89406 };

/** Runtime size, production build, gzip (bytes). */
export const SIZE = { everything: 3827, typical: 3582, counter: 2003 };

export const ratio = (op, impl) => op.ms[impl] / op.ms.vanilla;
