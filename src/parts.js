import { memo, flat } from './dom.js';

/**
 * What `fn` returns, as a list for a template hole: nodes and live parts. Function parts become computeds of the
 * current owner, so they still find its context (and stop with it) when the hole reads them later.
 */
export const parts = fn => flat([fn()], [], true).map(p => (typeof p === 'function' ? memo(p) : p));
