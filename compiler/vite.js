// Vite / Rollup plugin. Usage: import vanji from '@hidemikimura/vanji/vite'; export default { plugins: [vanji()] }
import { fileURLToPath } from 'node:url';
import { compile, CompileError } from './index.js';
import { formatDiagnostic } from './diagnostics.js';
import { lintModule } from './lint.js';
import { combinedMap, originalPosition, typeScriptMap } from './position.js';

// The runtime's DEV flag (src/dev.js). In production builds every runtime file gets the literal `false`
// in its place (and loses the import), so any bundler drops the dev-only code while parsing.
const SRC_DIR = fileURLToPath(new URL('../src/', import.meta.url));

const TYPED = /\.([cm]?ts|tsx|jsx)$/; // files Vite turns into JavaScript before this plugin sees them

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
  let config = null;
  return {
    name: 'vanji',
    configResolved(resolved) {
      config = resolved;
      if (dev === undefined) production = !!resolved.isProduction;
    },
    transform(code, id) {
      const file = id.split('?')[0];
      if (file.startsWith(SRC_DIR) && file.endsWith('.js')) return production ? { code: withoutDev(code), map: null } : null;
      if (!include.test(file) || exclude.test(file)) return null;
      let out = null, error = null;
      try {
        out = compile(code, { id: file, moduleName });
      } catch (e) {
        if (!(e instanceof CompileError)) throw e;
        error = e;
      }
      const warnings = error ? [] : out ? out.warnings : lintModule(code, { moduleName });
      const finish = map => {
        if (error) throw new CompileError(error.reason, { id: file, ...originalPosition(map, error.loc), hint: error.hint, code: error.code });
        for (const w of warnings) {
          const at = originalPosition(map, w);
          // a Rollup log object: `pluginCode`, `loc` and `hint` can be read in build.rollupOptions.onwarn
          this.warn({ message: formatDiagnostic(w, { id: file, ...at }), pluginCode: w.code, id: file, loc: { file, ...at }, hint: w.hint });
        }
        return out && { code: out.code, map: out.map };
      };
      if (!error && !warnings.length) return finish(null);
      // positions in the author's file, not in the JavaScript that TypeScript was turned into
      const map = combinedMap(this);
      return (map && map.mappings) || !TYPED.test(file) ? finish(map) : typeScriptMap(code, file, config).then(finish);
    },
  };
}
