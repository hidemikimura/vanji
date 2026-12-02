// Benchmark results from the repository's bench/ (see README): Apple M5 (10 cores), Chromium 159 headless,
// median of 3 runs of `node bench.mjs 9`, script time in ms. 2026-12, vanji 0.1.0.
export const IMPLS = [
  ['vanilla', { en: 'Vanilla JS', ja: '素の JS' }],
  ['vanji', { en: 'vanji', ja: 'vanji' }],
  ['thane', { en: 'thane 0.2', ja: 'thane 0.2' }],
  ['solid', { en: 'Solid 1.9', ja: 'Solid 1.9' }],
  ['svelte', { en: 'Svelte 5', ja: 'Svelte 5' }],
  ['lit', { en: 'lit-html 3', ja: 'lit-html 3' }],
];

export const OPS = [
  { id: 'create', en: 'Create 1,000 rows', ja: '1,000 行作成', ms: { vanilla: 1.53, vanji: 1.5, lit: 4.25, solid: 2.54, svelte: 3.27, thane: 1.51 } },
  { id: 'replace', en: 'Replace 1,000 rows', ja: '1,000 行置換', ms: { vanilla: 2.85, vanji: 2.92, lit: 6.07, solid: 3.87, svelte: 5.08, thane: 2.88 } },
  { id: 'update', en: 'Update every 10th row', ja: '10 行おきに更新', ms: { vanilla: 0.04, vanji: 0.08, lit: 0.18, solid: 0.125, svelte: 0.2, thane: 0.065 } },
  { id: 'select', en: 'Select a row', ja: '行の選択', ms: { vanilla: 0.01, vanji: 0.025, lit: 0.14, solid: 0.05, svelte: 0.34, thane: 0.015 } },
  { id: 'swap', en: 'Swap 2 rows', ja: '2 行入れ替え', ms: { vanilla: 0.025, vanji: 0.055, lit: 0.185, solid: 0.175, svelte: 0.245, thane: 0.04 } },
  { id: 'remove', en: 'Remove a row', ja: '1 行削除', ms: { vanilla: 0.02, vanji: 0.055, lit: 0.16, solid: 0.08, svelte: 0.185, thane: 0.045 } },
  { id: 'append', en: 'Append 1,000 rows', ja: '1,000 行追加', ms: { vanilla: 1.49, vanji: 1.54, lit: 4.29, solid: 2.68, svelte: 3.52, thane: 1.5 } },
  { id: 'clear', en: 'Clear 1,000 rows', ja: '1,000 行クリア', ms: { vanilla: 1.41, vanji: 1.43, lit: 1.97, solid: 1.59, svelte: 1.76, thane: 1.46 } },
  { id: 'create10k', en: 'Create 10,000 rows', ja: '10,000 行作成', ms: { vanilla: 14.2, vanji: 15.8, lit: 34.3, solid: 21.1, svelte: 27.8, thane: 15.4 } },
];

/** JS heap + Blink heap growth after rendering 10,000 rows (KB). */
export const MEMORY = { vanilla: 72458, thane: 72559, vanji: 72709, solid: 81625, svelte: 84107, lit: 89406 };

/** Runtime size, production build, gzip (bytes). */
export const SIZE = { everything: 3794, typical: 3578, counter: 2000 };

export const ratio = (op, impl) => op.ms[impl] / op.ms.vanilla;
