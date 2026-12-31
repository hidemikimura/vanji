// Values for a part of the component tree. A provided value lives on an ownership scope; inject() walks up from the
// scope that is being created, so there is no global state, and the value goes when the scope is disposed.
import { scope, own, dispose, onCleanup, currentOwner } from './signals.js';
import { parts } from './parts.js';
import { DEV } from './dev.js';

export const context = (name, ...rest) => ({ name, optional: rest.length > 0, value: rest[0] });

export const provide = (ctx, value, fn) => {
  if (currentOwner() === null)
    throw new Error(DEV ? `[vanji] provide(${ctx.name}) must run while a component is created. At the top write mount(() => provide(ctx, value, () => App()), el).` : 'vanji: provide outside a component');
  if (typeof fn !== 'function')
    throw new Error(DEV ? `[vanji] provide(${ctx.name}, value, children): pass a function, () => Child(). Child() alone runs before the value is there.` : 'vanji: provide needs a function');
  const n = scope();
  n.a = ctx;
  n.b = value;
  onCleanup(() => dispose(n));
  return own(n, () => parts(fn));
};

export const inject = ctx => {
  let n = currentOwner();
  if (n === null)
    throw new Error(DEV ? `[vanji] inject(${ctx.name}) was called where no component is being created: after an await, in an event handler or at module level. Call it at the top of the component and use the result there.` : `vanji: inject(${ctx.name}) outside a component`);
  for (; n !== null; n = n.p) if (n.a === ctx) return n.b;
  if (ctx.optional) return ctx.value;
  throw new Error(DEV ? `[vanji] inject(${ctx.name}): no provide(${ctx.name}, …) around this component. Add one, or give the context a default: context('${ctx.name}', value).` : `vanji: no provider for ${ctx.name}`);
};
