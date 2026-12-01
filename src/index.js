export { signal, computed, effect, batch, untrack, root, onCleanup, onMount, selector } from './signals.js';
export { each, when, mount, define } from './dom.js';

/** Template tag. Compiled away by the hayate build plugin; reaching this at runtime is a setup error. */
export const html = () => {
  throw new Error(
    '[hayate] html`...` was not compiled. Add the plugin to your build: import hayate from "hayate/vite" -> plugins: [hayate()]'
  );
};
