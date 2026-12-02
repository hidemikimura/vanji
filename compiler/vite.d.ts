/** Options of the vanji Vite / Rollup plugin. */
export interface VanjiPluginOptions {
  /** Files to compile. Default: /\.[cm]?[jt]sx?$/ */
  include?: RegExp;
  /** Files to skip. Default: /node_modules/ */
  exclude?: RegExp;
  /** The import name the compiler looks for. Default: '@hidemikimura/vanji' */
  moduleName?: string;
  /**
   * Keep the runtime's long error messages and dev-only checks.
   * Default: on, except in production builds (Vite: `vite build`; Rollup: NODE_ENV=production).
   */
  dev?: boolean;
}

/**
 * A Vite / Rollup plugin object. Typed loosely (the source map is `any`) so it is accepted by Vite's and
 * Rollup's plugin types without this package depending on either.
 */
export interface VanjiPlugin {
  name: string;
  configResolved(config: { isProduction?: boolean }): void;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- the source map type differs per bundler
  transform(code: string, id: string): { code: string; map: any } | null;
}

/** `import vanji from '@hidemikimura/vanji/vite'; export default { plugins: [vanji()] }` */
export default function vanji(options?: VanjiPluginOptions): VanjiPlugin;

/** Runtime source with the DEV flag replaced by `false` (what production builds get). */
export function withoutDev(code: string): string;
