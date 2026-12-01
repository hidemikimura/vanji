// Vite / Rollup plugin. Usage: import hayate from 'hayate/vite'; export default { plugins: [hayate()] }
import { compile } from './index.js';

/** @param {{ include?: RegExp, exclude?: RegExp, moduleName?: string }} [options] */
export default function hayate({ include = /\.[cm]?[jt]sx?$/, exclude = /node_modules/, moduleName = 'hayate' } = {}) {
  return {
    name: 'hayate',
    transform(code, id) {
      const file = id.split('?')[0];
      if (!include.test(file) || exclude.test(file)) return null;
      const out = compile(code, { id: file, moduleName });
      if (!out) return null;
      for (const w of out.warnings) this.warn(`[hayate] ${file}:${w.line}:${w.column} ${w.message}`);
      return { code: out.code, map: out.map };
    },
  };
}
