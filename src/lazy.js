// A component whose code is loaded when it is first shown.
import { untrack } from './signals.js';
import { memo } from './dom.js';
import { parts } from './parts.js';
import { resource } from './resource.js';
import { DEV } from './dev.js';

export const lazy = (load, { loading, failed } = {}) => {
  let loaded = null; // shared by all instances: once it is there, it is an ordinary component
  let pending = null;
  const start = async () => {
    const component = await load();
    if (typeof component !== 'function')
      throw new Error(DEV ? "[vanji] lazy(): load() must give the component: lazy(() => import('./chart').then(m => m.Chart))." : 'vanji: lazy component');
    return (loaded = component);
  };
  const get = () => {
    const settle = () => {
      pending = null; // a retry loads again
    };
    if (pending === null) (pending = start()).then(settle, settle);
    return pending;
  };
  return (...args) => {
    if (loaded !== null) return loaded(...args);
    const code = resource(() => true, get);
    return [
      memo(() => {
        const status = code.status(), error = code.error();
        if (status === 'error' && !failed) throw error; // to the nearest errorBoundary
        return untrack(() =>
          parts(() => (status === 'ready' ? loaded(...args) : status === 'error' ? failed(error, code.refetch) : loading && loading()))
        );
      }),
    ];
  };
};
