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
  { id: 'create', en: 'Create 1,000 rows', ja: '1,000 行作成', ms: { vanilla: 1.59, vanji: 1.67, lit: 4.36, solid: 2.62, svelte: 3.28, thane: 1.63 } },
  { id: 'replace', en: 'Replace 1,000 rows', ja: '1,000 行置換', ms: { vanilla: 2.93, vanji: 2.97, lit: 6.17, solid: 4.05, svelte: 5.26, thane: 3.04 } },
  { id: 'update', en: 'Update every 10th row', ja: '10 行おきに更新', ms: { vanilla: 0.045, vanji: 0.065, lit: 0.18, solid: 0.14, svelte: 0.215, thane: 0.07 } },
  { id: 'select', en: 'Select a row', ja: '行の選択', ms: { vanilla: 0.01, vanji: 0.02, lit: 0.155, solid: 0.05, svelte: 0.35, thane: 0.015 } },
  { id: 'swap', en: 'Swap 2 rows', ja: '2 行入れ替え', ms: { vanilla: 0.02, vanji: 0.05, lit: 0.18, solid: 0.18, svelte: 0.255, thane: 0.04 } },
  { id: 'remove', en: 'Remove a row', ja: '1 行削除', ms: { vanilla: 0.015, vanji: 0.05, lit: 0.17, solid: 0.08, svelte: 0.18, thane: 0.045 } },
  { id: 'append', en: 'Append 1,000 rows', ja: '1,000 行追加', ms: { vanilla: 1.53, vanji: 1.56, lit: 4.37, solid: 2.72, svelte: 3.53, thane: 1.55 } },
  { id: 'clear', en: 'Clear 1,000 rows', ja: '1,000 行クリア', ms: { vanilla: 1.45, vanji: 1.47, lit: 2.04, solid: 1.62, svelte: 1.79, thane: 1.49 } },
  { id: 'create10k', en: 'Create 10,000 rows', ja: '10,000 行作成', ms: { vanilla: 15.2, vanji: 16.2, lit: 40.5, solid: 23.5, svelte: 30.6, thane: 17.1 } },
];

/** JS heap + Blink heap growth after rendering 10,000 rows (KB). */
export const MEMORY = { vanilla: 72458, thane: 72559, vanji: 72757, solid: 81625, svelte: 84107, lit: 89406 };

/** Runtime size, production build, gzip (bytes). */
export const SIZE = { everything: 3827, typical: 3582, counter: 2003 };

export const ratio = (op, impl) => op.ms[impl] / op.ms.vanilla;
