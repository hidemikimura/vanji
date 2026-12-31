// What the lint rules know about values: which names are signals, where a signal is read, and which
// expressions are (part of) the object a signal holds.
import { walk, isFn } from './ast.js';

const PURE_GLOBAL = /^(String|Number|Boolean|parseInt|parseFloat)$/;
const PURE_OBJECT = /^(Math|JSON|Object|Array|Number)$/;
// methods of strings / arrays / numbers / dates that return a plain value
const PLAIN_METHOD =
  /^(map|filter|slice|concat|flat|flatMap|join|find|findLast|findIndex|indexOf|lastIndexOf|includes|some|every|reduce|at|toSorted|toReversed|toSpliced|with|toFixed|toPrecision|toString|toLocaleString|toLocaleDateString|toLocaleTimeString|toISOString|toUpperCase|toLowerCase|trim|padStart|padEnd|split|replace|replaceAll|startsWith|endsWith|charAt|substring|repeat|localeCompare)$/;
const RETURNS_ARRAY = /^(map|filter|slice|concat|flat|flatMap|toSorted|toReversed|toSpliced|with)$/;
const MUTATES_ARRAY = /^(push|pop|shift|unshift|splice|sort|reverse|fill|copyWithin)$/;
const MUTATES_COLLECTION = /^(set|add|delete|clear)$/;
const RETURNS_ITEM = /^(find|findLast|at)$/;
const VISITS_ITEMS = /^(forEach|map|filter|find|findLast|findIndex|some|every|flatMap)$/;
const RESOURCE_SIGNAL = /^(data|status|error)$/;
const MAX_DEPTH = 8; // aliases of aliases: far beyond real code, stops cycles

const isMethodCall = n => n.type === 'CallExpression' && n.callee.type === 'MemberExpression' && !n.callee.computed;
const unwrap = n => (n.type === 'ChainExpression' ? n.expression : n);

/** kinds: 'array' | 'object' | 'map' | 'set' | 'item' (something inside one of these) | null (unknown: stay silent) */
export function createValues({ bindingOf, parentOf }, moduleName) {
  const isImport = (b, type, from) => b && b.decl.type === type && parentOf(b.decl).node.source.value === from;
  const isApi = (n, name, from = moduleName) => {
    if (n.type === 'Identifier') {
      const b = bindingOf(n);
      return !!isImport(b, 'ImportSpecifier', from) && (b.decl.imported.name || b.decl.imported.value) === name;
    }
    return n.type === 'MemberExpression' && !n.computed && n.property.name === name && n.object.type === 'Identifier' && !!isImport(bindingOf(n.object), 'ImportNamespaceSpecifier', from);
  };
  /** The same for "@hidemikimura/vanji/app". */
  const isAppApi = (n, name) => isApi(n, name, `${moduleName}/app`);
  const isHtmlTag = n => !!n && n.type === 'TaggedTemplateExpression' && isApi(n.tag, 'html');

  /** `resource(…)`, or `cache.resource(…)` of a `const cache = resourceCache(…)`. */
  const isResource = n => {
    if (n.type !== 'CallExpression') return false;
    const { callee } = n;
    if (isAppApi(callee, 'resource')) return true;
    if (callee.type !== 'MemberExpression' || callee.computed || callee.property.name !== 'resource' || callee.object.type !== 'Identifier') return false;
    const b = bindingOf(callee.object);
    return !!b && b.simple && !b.writes && !!b.init && b.init.type === 'CallExpression' && isAppApi(b.init.callee, 'resourceCache');
  };

  /** `n` names a signal / computed declared in this module (and never reassigned). */
  const signalOf = n => {
    const b = n.type === 'Identifier' && bindingOf(n);
    if (!b || b.writes || !b.init || b.init.type !== 'CallExpression') return null;
    if (!b.simple) {
      // const { data, status } = resource(…)
      const { node: p } = parentOf(b.id);
      const known = isResource(b.init) && p.type === 'Property' && RESOURCE_SIGNAL.test(p.key.name);
      return known ? { binding: b, kind: 'computed', value: null } : null;
    }
    for (const kind of ['signal', 'computed']) if (isApi(b.init.callee, kind)) return { binding: b, kind, value: b.init.arguments[0] };
    return null;
  };
  /** `users.data` of `const users = resource(…)`. */
  const resourceSignalOf = n => {
    if (n.type !== 'MemberExpression' || n.computed || n.object.type !== 'Identifier' || !RESOURCE_SIGNAL.test(n.property.name)) return null;
    const b = bindingOf(n.object);
    const known = b && b.simple && !b.writes && b.init && isResource(b.init);
    return known ? { binding: b, kind: 'computed', value: null } : null;
  };
  /** `count()` of a known signal. */
  const readOf = n => (n.type === 'CallExpression' && !n.arguments.length ? signalOf(n.callee) || resourceSignalOf(n.callee) : null);

  const isPure = callee =>
    (callee.type === 'Identifier' && PURE_GLOBAL.test(callee.name) && !bindingOf(callee)) ||
    (callee.type === 'MemberExpression' && callee.object.type === 'Identifier' && PURE_OBJECT.test(callee.object.name) && !bindingOf(callee.object));
  const isPlainMethod = callee => callee.type === 'MemberExpression' && !callee.computed && PLAIN_METHOD.test(callee.property.name);

  /**
   * Reads of known signals whose value becomes (part of) the value of `expr`. Not those in nested functions or
   * templates, nor in arguments of unknown functions (`createForm(user())` may want the first value).
   */
  const directReads = expr => {
    const out = [];
    const visit = n =>
      walk(n, m => {
        if (isFn(m) || isHtmlTag(m) || m.type === 'NewExpression') return false;
        if (m.type !== 'CallExpression') return;
        if (readOf(m)) out.push(m);
        else if (isPure(m.callee)) m.arguments.forEach(visit);
        else if (isPlainMethod(m.callee)) visit(m.callee.object);
        return false;
      });
    visit(expr);
    return out;
  };

  /**
   * Can the value of an each() items expression change? Only when it reads something: a signal, or a function we
   * do not know. `ROWS.slice(0, 3)` and `Object.entries(PRICES)` are fixed.
   */
  const canChange = expr => {
    let yes = false;
    walk(expr, n => {
      if (yes || isFn(n)) return false;
      if (n.type === 'Identifier') yes = !!signalOf(n);
      else if (n.type === 'CallExpression') yes = !isPure(n.callee) && !isPlainMethod(n.callee);
    });
    return yes;
  };

  /** The array / object literal an expression stands for, through constants and `a ?? []`; null when not visible. */
  const literalOf = (n, depth = 0) => {
    if (!n || depth > MAX_DEPTH) return null;
    n = unwrap(n);
    if (n.type === 'ArrayExpression' || n.type === 'ObjectExpression') return n;
    if (n.type !== 'Identifier') return null;
    const b = bindingOf(n);
    return b && b.simple && !b.writes ? literalOf(b.init, depth + 1) : null;
  };
  /** Clearly not data we understand: null, a parameter, a call result, `new X()`: may be a router, a DOM node, … */
  const isOpaque = n => !!n && !(n.type === 'Literal' && n.value !== null) && n.type !== 'TemplateLiteral' && !kindOf(n);

  /** The kind of object an expression creates; null when it is not clearly plain data. */
  const kindOf = (n, depth = 0) => {
    if (!n || depth > MAX_DEPTH) return null;
    n = unwrap(n);
    if (n.type === 'ArrayExpression') return 'array';
    if (n.type === 'ObjectExpression') return 'object';
    if (n.type === 'NewExpression' && n.callee.type === 'Identifier' && !bindingOf(n.callee))
      return { Map: 'map', Set: 'set', Array: 'array' }[n.callee.name] || null;
    if (n.type === 'LogicalExpression') return kindOf(n.left, depth + 1) || kindOf(n.right, depth + 1);
    if (n.type === 'ConditionalExpression') return kindOf(n.consequent, depth + 1) || kindOf(n.alternate, depth + 1);
    if (n.type === 'Identifier') {
      const b = bindingOf(n);
      return b && b.simple && !b.writes && b.init ? kindOf(b.init, depth + 1) : null;
    }
    const value = valueOf(n, depth + 1);
    if (value) return value.kind;
    if (isMethodCall(n)) {
      if (isPure(n.callee) && n.callee.object.name === 'Array') return 'array';
      if (RETURNS_ARRAY.test(n.callee.property.name) && kindOf(n.callee.object, depth + 1) === 'array') return 'array';
    }
    return null;
  };
  const signalKind = (s, depth) => {
    if (s.kind === 'signal') return kindOf(s.value, depth + 1);
    const fn = s.value;
    if (!fn || !isFn(fn)) return null;
    if (fn.body.type !== 'BlockStatement') return kindOf(fn.body, depth + 1);
    const last = fn.body.body[fn.body.body.length - 1];
    return last && last.type === 'ReturnStatement' ? kindOf(last.argument, depth + 1) : null;
  };

  /** `expr` is (part of) the object a signal holds: { signal, root: kind of the signal's value, kind: of this part }. */
  const valueOf = (n, depth = 0) => {
    if (depth > MAX_DEPTH) return null;
    n = unwrap(n);
    const whole = signal => {
      const kind = signalKind(signal, depth);
      return kind ? { signal, root: kind, kind, literal: signal.kind === 'signal' ? literalOf(signal.value) : null } : null;
    };
    // a member (`name`) or an element of `v`; when the literal shows what it starts as, that decides
    const part = (v, name) => {
      if (!v || !/^(array|object|item)$/.test(v.kind)) return null;
      const item = { ...v, kind: 'item', literal: null };
      if (!v.literal) return item;
      const isList = v.literal.type === 'ArrayExpression';
      const starts = isList
        ? v.literal.elements.filter(e => e && e.type !== 'SpreadElement')
        : v.literal.properties.filter(p => p.type === 'Property' && !p.computed && (p.key.name || p.key.value) === name).map(p => p.value);
      if (starts.some(isOpaque)) return null;
      const kind = starts.length ? kindOf(starts[0], depth + 1) : null;
      return kind ? { ...item, kind, literal: literalOf(starts[0]) } : item;
    };
    const read = readOf(n);
    if (read) return whole(read);
    if (n.type === 'MemberExpression') return part(valueOf(n.object, depth + 1), n.computed ? null : n.property.name);
    if (isMethodCall(n)) {
      const { object, property } = n.callee, signal = signalOf(object);
      if (signal) return property.name === 'peek' ? whole(signal) : null;
      return RETURNS_ITEM.test(property.name) ? part(valueOf(object, depth + 1)) : null;
    }
    const b = n.type === 'Identifier' && bindingOf(n);
    if (!b || b.writes) return null;
    if (b.decl.type === 'VariableDeclarator') {
      if (b.init) return b.simple ? valueOf(b.init, depth + 1) : part(valueOf(b.init, depth + 1));
      const { node: loop, key } = parentOf(parentOf(b.decl).node);
      return loop.type === 'ForOfStatement' && key === 'left' ? part(valueOf(loop.right, depth + 1)) : null;
    }
    // the parameter of s.update(v => …), or of s().forEach(item => …)
    if (!isFn(b.decl) || b.decl.params[0] !== b.id) return null;
    const { node: call, key } = parentOf(b.decl);
    if (key !== 'arguments' || call.arguments[0] !== b.decl || !isMethodCall(call)) return null;
    const { object, property } = call.callee, signal = signalOf(object);
    if (signal) return property.name === 'update' ? whole(signal) : null;
    return VISITS_ITEMS.test(property.name) ? part(valueOf(object, depth + 1)) : null;
  };

  /** Does `n` change an object in place? { target, what, allowed(kind) } */
  const mutationOf = n => {
    const data = kind => /^(array|object|item)$/.test(kind);
    if (n.type === 'AssignmentExpression' && n.left.type === 'MemberExpression') return { target: n.left.object, what: 'This assignment', allowed: data };
    if (n.type === 'UpdateExpression' && n.argument.type === 'MemberExpression') return { target: n.argument.object, what: `This ${n.operator}`, allowed: data };
    if (n.type === 'UnaryExpression' && n.operator === 'delete' && unwrap(n.argument).type === 'MemberExpression')
      return { target: unwrap(n.argument).object, what: 'This delete', allowed: data };
    if (!isMethodCall(n)) return null;
    const { object, property } = n.callee;
    if (property.name === 'assign' && isPure(n.callee) && n.arguments[0]) return { target: n.arguments[0], what: 'Object.assign()', allowed: data };
    if (MUTATES_ARRAY.test(property.name)) return { target: object, what: `${property.name}()`, allowed: kind => kind === 'array' || kind === 'item' };
    if (MUTATES_COLLECTION.test(property.name)) return { target: object, what: `${property.name}()`, allowed: kind => kind === 'map' || kind === 'set' };
    return null;
  };

  return { isApi, isAppApi, isResource, isHtmlTag, signalOf, readOf, isPure, isPlainMethod, canChange, directReads, valueOf, mutationOf };
}
