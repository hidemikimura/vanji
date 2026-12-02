// Vite / Rollup plugin. Usage: import vanji from '@hidemikimura/vanji/vite'; export default { plugins: [vanji()] }
import { fileURLToPath } from 'node:url';
import { compile } from './index.js';

// The runtime's DEV flag (src/dev.js). In production builds every runtime file gets the literal `false`
// in its place (and loses the import), so any bundler drops the dev-only code while parsing.
const SRC_DIR = fileURLToPath(new URL('../src/', import.meta.url));

/** Runtime source with DEV replaced by `false` (also used by scripts/size.js). */
export const withoutDev = code =>
  code.replace(/^import \{ DEV \} from '\.\/dev\.js';\n/m, '').replace(/\bDEV\b(?! = )/g, 'false');

/**
 * @param {{ include?: RegExp, exclude?: RegExp, moduleName?: string, dev?: boolean }} [options]
 *   dev: keep long error messages and dev-only checks. Default: on, except in production builds
 *   (Vite: config.isProduction; Rollup: NODE_ENV === 'production').
 */
export default function vanji({ include = /\.[cm]?[jt]sx?$/, exclude = /node_modules/, moduleName = '@hidemikimura/vanji', dev } = {}) {
  let production = dev === undefined ? process.env.NODE_ENV === 'production' : !dev;
  return {
    name: 'vanji',
    configResolved(config) {
      if (dev === undefined) production = !!config.isProduction;
    },
    transform(code, id) {
      const file = id.split('?')[0];
      if (file.startsWith(SRC_DIR) && file.endsWith('.js')) return production ? { code: withoutDev(code), map: null } : null;
      if (!include.test(file) || exclude.test(file)) return null;
      const out = compile(code, { id: file, moduleName });
      if (!out) return null;
      for (const w of out.warnings) this.warn(`[vanji] ${file}:${w.line}:${w.column} ${w.message}`);
      return { code: out.code, map: out.map };
    },
  };
}
