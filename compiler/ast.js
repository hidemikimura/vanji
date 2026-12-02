// AST helpers shared by the compiler modules.

export const isNode = v => v && typeof v === 'object' && typeof v.type === 'string';

/** Pre-order walk; return false from `fn` to skip a subtree. */
export function walk(node, fn) {
  if (fn(node) === false) return;
  for (const key in node) {
    const v = node[key];
    if (Array.isArray(v)) {
      for (const c of v) if (isNode(c)) walk(c, fn);
    } else if (isNode(v)) walk(v, fn);
  }
}

export const isFn = n =>
  n.type === 'ArrowFunctionExpression' || n.type === 'FunctionExpression' || n.type === 'FunctionDeclaration';

/**
 * THE template rule: a hole whose expression calls a function is reactive. Calls inside nested
 * functions or nested html`` templates do not count (they do not run when the hole is evaluated).
 */
export const hasCall = (node, isHtmlTag, reads = NONE) => {
  let found = false;
  walk(node, n => {
    if (found || isFn(n) || isHtmlTag(n)) return false;
    // `reads`: identifiers the compiler turns into getter calls (the item / index of a live each() row)
    if (n.type === 'CallExpression' || n.type === 'TaggedTemplateExpression' || reads.has(n)) found = true;
  });
  return found;
};
const NONE = new Set();

/** Does the expression contain a function or a nested html`` template (anywhere)? */
export const hasFnOrTemplate = (node, isHtmlTag) => {
  let found = false;
  walk(node, n => {
    if (found) return false;
    if (isFn(n) || isHtmlTag(n)) found = true;
  });
  return found;
};

/** `() => expr` literal (old style): treated like `expr`, which is reactive when it calls a function. */
export const arrowBody = e =>
  e.type === 'ArrowFunctionExpression' && !e.async && !e.params.length && e.body.type !== 'BlockStatement' ? e.body : null;

export const IDENT = /^[A-Za-z_$][\w$]*$/;
