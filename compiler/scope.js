// Which declaration does an identifier refer to? A small resolver for the lint rules (compiler/lint.js), so
// that a shadowed name, a parameter or a reassigned variable is never mistaken for a known signal.
import { isFn, isNode } from './ast.js';

const BLOCKS = /^(BlockStatement|ForStatement|ForInStatement|ForOfStatement|SwitchStatement|CatchClause|StaticBlock|ClassExpression)$/;

/** Identifier nodes a pattern binds or assigns: `{ a, b: [c] = d, ...e }` -> a, c, e. */
export function patternIds(p, out = []) {
  if (!p) return out;
  if (p.type === 'Identifier') out.push(p);
  else if (p.type === 'ObjectPattern') for (const q of p.properties) patternIds(q.type === 'Property' ? q.value : q, out);
  else if (p.type === 'ArrayPattern') for (const q of p.elements) patternIds(q, out);
  else if (p.type === 'AssignmentPattern') patternIds(p.left, out);
  else if (p.type === 'RestElement') patternIds(p.argument, out);
  return out;
}

// an identifier in one of these positions is a name, not a reference
const isName = (parent, key) =>
  (parent.type === 'MemberExpression' && key === 'property' && !parent.computed) ||
  (/^(Property|MethodDefinition|PropertyDefinition)$/.test(parent.type) && key === 'key' && !parent.computed) ||
  /^(LabeledStatement|BreakStatement|ContinueStatement|MetaProperty|ImportSpecifier|ImportDefaultSpecifier|ImportNamespaceSpecifier)$/.test(parent.type) ||
  (parent.type === 'ExportSpecifier' && key === 'exported');

/**
 * binding: { name, decl: the declaring node, id: its identifier, init: the initial value's expression or null,
 *            simple: declared as a plain name (not destructured), refs: identifier nodes, writes: assignments }
 * @returns {{ bindingOf: (id: object) => object | undefined, parentOf: (n: object) => { node: object, key: string } | undefined, bindings: object[] }}
 */
export function resolveScopes(ast) {
  const parents = new Map(), found = new Map(), bindings = [], uses = [], declared = new Set(), written = new Set();
  const newScope = (up, isFunction) => ({ up, isFunction, names: new Map() });
  const declare = (scope, id, decl, init, simple) => {
    declared.add(id);
    const old = scope.names.get(id.name);
    if (old) return void old.writes++; // `var` twice, or a parameter re-declared: treat as reassigned
    const b = { name: id.name, id, decl, init: init || null, simple, refs: [], writes: 0 };
    scope.names.set(id.name, b);
    bindings.push(b);
  };

  const visit = (n, parent, key, scope) => {
    parents.set(n, { node: parent, key });
    if (n.type === 'Identifier') {
      if (!declared.has(n) && !isName(parent, key)) uses.push([n, scope]);
      return;
    }
    if (n.type === 'ImportDeclaration') for (const s of n.specifiers) declare(scope, s.local, s, null, true);
    else if (n.type === 'VariableDeclaration') {
      let target = scope;
      if (n.kind === 'var') while (!target.isFunction) target = target.up;
      for (const d of n.declarations) for (const id of patternIds(d.id)) declare(target, id, d, d.init, d.id === id);
    } else if ((n.type === 'FunctionDeclaration' || n.type === 'ClassDeclaration') && n.id) declare(scope, n.id, n, null, true);
    else if (n.type === 'AssignmentExpression') for (const id of patternIds(n.left)) written.add(id);
    else if (n.type === 'UpdateExpression') for (const id of patternIds(n.argument)) written.add(id);
    else if ((n.type === 'ForInStatement' || n.type === 'ForOfStatement') && n.left.type !== 'VariableDeclaration')
      for (const id of patternIds(n.left)) written.add(id);

    let inner = scope;
    if (isFn(n)) {
      inner = newScope(scope, true);
      if (n.type === 'FunctionExpression' && n.id) declare(inner, n.id, n, null, true);
      for (const p of n.params) for (const id of patternIds(p)) declare(inner, id, n, null, p === id);
    } else if (BLOCKS.test(n.type) && !(n.type === 'BlockStatement' && isFn(parent))) {
      inner = newScope(scope, false);
      if (n.type === 'CatchClause') for (const id of patternIds(n.param)) declare(inner, id, n, null, false);
      if (n.type === 'ClassExpression' && n.id) declare(inner, n.id, n, null, true);
    }
    for (const k in n) {
      const v = n[k];
      if (Array.isArray(v)) {
        for (const c of v) if (isNode(c)) visit(c, n, k, inner);
      } else if (isNode(v)) visit(v, n, k, inner);
    }
  };
  visit(ast, null, null, newScope(null, true));

  for (const [id, from] of uses) {
    for (let s = from; s; s = s.up) {
      const b = s.names.get(id.name);
      if (!b) continue;
      found.set(id, b);
      b.refs.push(id);
      if (written.has(id)) b.writes++;
      break;
    }
  }
  return { bindings, bindingOf: id => found.get(id), parentOf: n => parents.get(n) };
}
