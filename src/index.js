export { signal, computed, effect, batch, untrack, root, onCleanup, onMount } from './signals.js';
export { mount } from './dom.js';
import { DEV } from './dev.js';

const notCompiled = name => () => {
  throw new Error(
    !DEV ? 'vanji: not compiled' : `[vanji] ${name} was not compiled. Add the plugin to your build: import vanji from "@hidemikimura/vanji/vite" -> plugins: [vanji()]` +
      (name === 'html`...`' ? '' : `, and write ${name} directly in a template hole: html\`<ul>\${${name.slice(0, -2)}(…)}</ul>\``)
  );
};

/** Template tag. Compiled away by the vanji build plugin; reaching this at runtime is a setup error. */
export const html = notCompiled('html`...`');
/** Keyed list, written directly in a template hole. Compiled away by the build plugin. */
export const each = notCompiled('each()');
/** Conditional content, written directly in a template hole. Compiled away by the build plugin. */
export const when = notCompiled('when()');
