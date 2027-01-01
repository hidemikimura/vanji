// Warnings about code that compiles but is probably wrong. Every rule only speaks when the module itself shows
// the mistake: it knows the signals declared here (`const n = signal(…)` / `computed(…)`), never guesses about
// imports or parameters, and offers a way to say "this is intended" in code (peek(), untrack(), a getter).
// The rules, with examples: llms/diagnostics.md
import { parse } from 'acorn';
import { walk, isFn } from './ast.js';
import { resolveScopes } from './scope.js';
import { createValues } from './lint-values.js';

const COMPONENT = /^[A-Z]/;
const SIGNAL_MEMBERS = /^(set|update|peek|call|apply|bind|toString|displayName)$/;
const ARITHMETIC = /^(\+|-|\*|\/|%|\*\*|<|>|<=|>=)$/;
const EQUALITY = /^[!=]==?$/;
const BRANCH = /^(IfStatement|SwitchStatement|ConditionalExpression|LogicalExpression|ForStatement|ForInStatement|ForOfStatement|WhileStatement|CatchClause)$/;
const FIRST_VALUE = /^(initial|default)/i; // props whose name says that only the first value counts
const MAX_VARIABLES = 8; // variables holding variables: far beyond real code, stops cycles
const EVENT_OR_REF = /\s(@[^\s=]+|ref)\s*=\s*$/;
// what goes wrong, and what to do, when called after an await
const AFTER_AWAIT = {
  onCleanup: ['does nothing', 'Call onCleanup() before the first await (create the AbortController there and abort it in the cleanup).'],
  resource: ['is never stopped', 'Create the resource at the top of the component; make its key null until it can load.'],
  resourceCache: ['is never dropped', 'Create the cache at the top of the component that owns the tenant or account.'],
  inject: ['throws', 'Call inject() at the top of the component and use the result after the await.'],
};

export const parseModule = code => parse(code, { ecmaVersion: 'latest', sourceType: 'module', locations: true });

/** The warnings of a module without templates (a store, an API client), for which compile() returns null. */
export function lintModule(code, { moduleName = '@hidemikimura/vanji' } = {}) {
  if (!code.includes(moduleName)) return [];
  let ast;
  try {
    ast = parseModule(code);
  } catch {
    return []; // not plain JavaScript: nothing here for vanji to compile, the bundler reports syntax errors
  }
  const imports = ast.body.some(n => n.type === 'ImportDeclaration' && (n.source.value === moduleName || n.source.value === `${moduleName}/app`));
  return imports ? lint(ast, { moduleName }) : [];
}

/**
 * @param {object} ast  acorn module AST (with locations)
 * @param {{ moduleName: string, recreated?: Map<object, boolean> }} options  what the template
 *   compiler found: each() calls whose rows are created again (-> with an index?)
 * @returns {Array<{ code: string, message: string, hint: string, line: number, column: number }>} in source order
 */
export function lint(ast, { moduleName, recreated = new Map() }) {
  const scopes = resolveScopes(ast);
  const { bindingOf, parentOf, bindings } = scopes;
  const values = createValues(scopes, moduleName);
  const { isApi, isAppApi, isResource, isHtmlTag, signalOf, readOf, directReads, valueOf } = values;
  const found = [];
  const report = (code, node, message, hint) =>
    found.push({ code, message, hint, line: node.loc.start.line, column: node.loc.start.column });

  /** `count` of `count()`, `users.data` of `users.data()`. */
  const nameOfRead = ({ callee }) => callee.name || `${callee.object.name}.${callee.property.name}`;

  // --- where code runs ---
  const enclosingFn = n => {
    for (let p = parentOf(n); p && p.node; p = parentOf(p.node)) if (isFn(p.node)) return p.node;
    return null;
  };
  const rowOf = fn => {
    const p = parentOf(fn);
    return p.node.type === 'CallExpression' && isApi(p.node.callee, 'each') && p.node.arguments[1] === fn ? p.node : null;
  };
  const inTemplate = n => {
    for (let p = parentOf(n); p && p.node; p = parentOf(p.node)) if (isHtmlTag(p.node)) return true;
    return false;
  };
  /** The variable that names function `fn`, if any. */
  const nameOf = fn => {
    if (fn.type === 'FunctionDeclaration') return bindings.find(b => b.id === fn.id);
    const { node: p } = parentOf(fn);
    return p.type === 'VariableDeclarator' && p.init === fn ? bindings.find(b => b.id === p.id) : undefined;
  };
  /**
   * Components and inline list rows: their body runs once per instance and tracks nothing. A capitalised
   * function this module also calls outside a template may be tracked by its caller: not counted.
   */
  const runsOnce = fn => {
    const name = nameOf(fn);
    if (name) return COMPONENT.test(name.name) && name.refs.every(r => parentOf(r).key !== 'callee' || inTemplate(r));
    if (fn.type === 'FunctionDeclaration') return false;
    const { node: p } = parentOf(fn);
    return !!rowOf(fn) || (p.type === 'CallExpression' && isApi(p.callee, 'mount') && p.arguments[0] === fn);
  };
  /**
   * Is the value of `ref` shown by a template hole? (not in a handler / ref / nested function, not
   * handed to a component or an unknown method, where a snapshot can be what is wanted)
   */
  const shownInHole = ref => {
    let n = ref;
    for (let p = parentOf(n); p && p.node; n = p.node, p = parentOf(n)) {
      const up = p.node;
      if (isFn(up)) return false;
      if (up.type === 'CallExpression' || up.type === 'NewExpression') {
        if (p.key === 'callee') {
          if (n === ref || !values.isPlainMethod(n)) return false;
        } else if (!(values.isPure(up.callee) || isApi(up.callee, 'each') || isApi(up.callee, 'when') || (up.callee.type === 'Identifier' && !COMPONENT.test(up.callee.name))))
          return false;
      }
      if (up.type === 'TemplateLiteral' && isHtmlTag(parentOf(up).node))
        return !EVENT_OR_REF.test(up.quasis[up.expressions.indexOf(n)].value.raw);
    }
    return false;
  };

  // --- list rows ---
  /** `row.user.id` -> { root: the identifier `row`, path: ['user', 'id'] } */
  const memberPath = n => {
    const path = [];
    for (; n.type === 'MemberExpression' && !n.computed; n = n.object) path.unshift(n.property.name);
    return { root: n, path };
  };
  /** The key as a path from the item ([] = the item itself), or null when it is something else. */
  const keyPath = call => {
    const opts = call.arguments[2];
    if (!opts) return [];
    const p = opts.type === 'ObjectExpression' && opts.properties.find(q => q.type === 'Property' && (q.key.name || q.key.value) === 'key');
    if (!p) return opts.properties && opts.properties.length ? null : [];
    if (p.value.type === 'Literal') return [p.value.value];
    if (p.value.type !== 'ArrowFunctionExpression' || p.value.body.type === 'BlockStatement') return null;
    const { root, path } = memberPath(p.value.body);
    return root.type === 'Identifier' && bindingOf(root) && bindingOf(root).id === p.value.params[0] ? path : null;
  };
  /** Can an item be replaced while its key stays? Not when it is its own key, and we cannot tell for a computed key. */
  const itemsReplaced = call => {
    const path = keyPath(call);
    return !!path && path.length > 0 && values.canChange(call.arguments[0]);
  };
  /** References to the row's item / index in `expr` that are evaluated once and can go out of date. */
  const rowSnapshots = (call, fn, expr) => {
    if (!values.canChange(call.arguments[0]) || fn.params.some(p => p.type !== 'Identifier')) return [];
    const key = itemsReplaced(call) ? keyPath(call) : null, out = [];
    walk(expr, n => {
      if (isFn(n) || isHtmlTag(n)) return false;
      const b = n.type === 'Identifier' && bindingOf(n);
      if (!b || b.decl !== fn || b.writes) return;
      if (b.id === fn.params[0]) {
        if (!key) return;
        let top = n;
        while (parentOf(top).node.type === 'MemberExpression' && parentOf(top).key === 'object') top = parentOf(top).node;
        if (key.every((k, i) => memberPath(top).path[i] === k)) return; // (part of) the key: it cannot change
      }
      out.push(n);
    });
    return out;
  };
  /** Correct, but the row's DOM (focus, typed text, widgets) is thrown away on every change of its item. */
  const checkRecreated = (call, row, withIndex) => {
    if (!(itemsReplaced(call) || (withIndex && values.canChange(call.arguments[0])))) return;
    const name = row.type === 'Identifier' ? row.name : null;
    const destructured = row.params && row.params.some(p => p.type !== 'Identifier');
    const why = name ? `the row function ${name} is passed by name` : destructured ? 'the row function destructures its parameters' : 'the compiler cannot follow the item through this row function';
    report(
      'each-row-recreated', row,
      `Rows are created again whenever their item is replaced${withIndex ? ' or their index changes' : ''} (focus and typed text are lost), because ${why}.`,
      name
        ? 'Write the row inline, item => html`<li>${item.title}</li>`, or pass a getter, ' + `item => ${name}(() => item), and read item() in the holes of ${name}.`
        : 'Take the item as one plain parameter and read its fields in the holes: item => html`<li>${item.title}</li>`.'
    );
  };
  /** What errorBoundary(() => x) / provide(C, v, () => x) shows: x. */
  const shownBy = e => {
    const child = e.type === 'CallExpression' && (isAppApi(e.callee, 'errorBoundary') ? e.arguments[0] : isAppApi(e.callee, 'provide') ? e.arguments[2] : null);
    return child && isFn(child) && child.body.type !== 'BlockStatement' ? shownBy(child.body) : e;
  };
  const checkRow = (call, fn) => {
    const returned = [];
    if (fn.body.type !== 'BlockStatement') returned.push(fn.body);
    else walk(fn.body, n => (isFn(n) ? false : void (n.type === 'ReturnStatement' && n.argument && returned.push(n.argument))));
    const branches = e => (e.type === 'ConditionalExpression' ? [...branches(e.consequent), ...branches(e.alternate)] : [e]);
    for (const e of returned.flatMap(branches).map(shownBy)) {
      if (e.type !== 'CallExpression' || isHtmlTag(e)) continue;
      const stale = e.arguments.flatMap(a => rowSnapshots(call, fn, a))[0];
      if (!stale) continue;
      const callee = e.callee.type === 'Identifier' ? e.callee.name : 'the function';
      report(
        'each-row-snapshot', stale,
        `\`${stale.name}\` is passed to ${callee} by value: the row is kept while its key stays, so it keeps showing the old ${stale.name} after an update.`,
        `Pass a getter and call it in the holes of ${callee}: ${callee}(() => ${stale.name}), with \${${stale.name}().title} inside.`
      );
    }
  };

  // --- values copied out of a signal ---
  for (const b of bindings) {
    if (!b.init || b.writes || b.decl.type !== 'VariableDeclarator') continue;
    const fn = enclosingFn(b.decl);
    if (fn && !runsOnce(fn)) continue;
    const read = directReads(b.init)[0];
    const row = !read && fn && rowOf(fn);
    const stale = read || (row && rowSnapshots(row, fn, b.init)[0]);
    if (!stale || !b.refs.some(shownInHole)) continue;
    const from = read ? `${nameOfRead(stale)}()` : stale.name;
    report(
      'signal-snapshot', stale,
      `\`${b.name}\` is read from ${from} once, outside the template, so the holes that show it do not follow it.`,
      read
        ? `Read it in the hole, or derive it: const ${b.name} = computed(() => …), then \${${b.name}()}. If a fixed initial value is intended, write ${nameOfRead(stale)}.peek().`
        : `Read ${from} directly in the hole. If a fixed initial value is intended, write untrack(() => …).`
    );
  }

  // --- values handed to a component ---
  /** `Card(…)`: by its name a component. Not a global (`String(…)`), nor something this module does not declare. */
  const isComponentCall = n => n.type === 'CallExpression' && n.callee.type === 'Identifier' && COMPONENT.test(n.callee.name) && !!bindingOf(n.callee);
  /** `() => Card(…)` given to provide() / errorBoundary(): it is tracked where they are, in a hole or not at all. */
  const isContent = fn => {
    const { node: call } = parentOf(fn);
    return fn.type === 'ArrowFunctionExpression' && fn.body.type !== 'BlockStatement' && call.type === 'CallExpression' &&
      ((isAppApi(call.callee, 'provide') && call.arguments[2] === fn) || (isAppApi(call.callee, 'errorBoundary') && call.arguments[0] === fn));
  };
  /**
   * Does what the component call `n` made end up on the screen from code that runs once: returned by `fn`, or shown
   * by a hole through a variable, maybe inside another component? (not when it is in a hole itself: that is tracked)
   */
  const isShownOnce = (n, fn, variables = 0) => {
    if (variables > MAX_VARIABLES) return false;
    for (let p = parentOf(n); p && p.node; n = p.node, p = parentOf(n)) {
      const up = p.node;
      if (up === fn) return p.key === 'body'; // () => Card(…)
      if (up.type === 'ReturnStatement') return enclosingFn(up) === fn;
      if (up.type === 'VariableDeclarator') {
        const b = p.key === 'init' && bindings.find(v => v.id === up.id);
        return !!b && !b.writes && b.refs.some(r => isShownOnce(r, fn, variables + 1));
      }
      if (up.type === 'TemplateLiteral' && isHtmlTag(parentOf(up).node))
        return variables > 0 && !EVENT_OR_REF.test(up.quasis[up.expressions.indexOf(n)].value.raw);
      const passesOn =
        /^(ArrayExpression|ObjectExpression|Property|SpreadElement|LogicalExpression)$/.test(up.type) ||
        (up.type === 'ConditionalExpression' && p.key !== 'test') ||
        (p.key === 'arguments' && (isComponentCall(up) || isApi(up.callee, 'when') || (isFn(n) && isContent(n)))) ||
        (isFn(up) && p.key === 'body' && isContent(up));
      if (!passesOn) return false;
    }
    return false;
  };
  /** The prop (`title: `) or nothing (a positional argument) that `read` is the value of, and whether it is all of it. */
  const argumentOf = (call, read) => {
    const holds = n => n.start <= read.start && n.end >= read.end;
    const arg = call.arguments.find(holds);
    const prop = arg.type === 'ObjectExpression' && arg.properties.find(holds);
    if (!prop || prop.type !== 'Property' || prop.computed) return { name: '', whole: arg === read };
    return { name: String(prop.key.name ?? prop.key.value), whole: prop.value === read };
  };
  /** The getter to write instead: `Card({ title: () => … name() … })`. */
  const getterFor = (call, read) => {
    const { name, whole } = argumentOf(call, read), value = `() => ${whole ? `${nameOfRead(read)}()` : `… ${nameOfRead(read)}() …`}`;
    return `${call.callee.name}(${name ? `{ ${name}: ${value} }` : value})`;
  };
  /** Is the component call evaluated by a hole, which creates it again when an argument changes? (when() creates its branches untracked) */
  const isInHole = n => {
    for (let p = parentOf(n); p && p.node; n = p.node, p = parentOf(n)) {
      const up = p.node;
      if (isFn(up) && !isContent(up)) return false;
      if (up.type === 'CallExpression' && (isApi(up.callee, 'when') || isApi(up.callee, 'each'))) return false;
      if (up.type === 'TemplateLiteral' && isHtmlTag(parentOf(up).node)) return true;
    }
    return false;
  };
  /** The values in the arguments of a call: `Card(a, { b, c: [d] })` -> a, b, d. */
  const argumentValues = n => {
    if (n.type === 'ObjectExpression') return n.properties.filter(p => p.type !== 'Property' || !FIRST_VALUE.test(p.key.name ?? p.key.value)).flatMap(p => argumentValues(p.type === 'Property' ? p.value : p));
    if (n.type === 'ArrayExpression') return n.elements.filter(Boolean).flatMap(argumentValues);
    return n.type === 'SpreadElement' ? argumentValues(n.argument) : [n];
  };
  /** `id()` or a field of it, `user().id`: passed on as it is, which is how a reset is written. */
  const isPlainRead = n => {
    while (n.type === 'MemberExpression' || n.type === 'ChainExpression') n = n.type === 'ChainExpression' ? n.expression : n.object;
    return !!readOf(n);
  };
  /**
   * `${Card({ title: String(n()) })}`: a value made from a signal is nearly always there to be shown, and creating
   * the component again for it loses what was typed. Silent for plain values: `${Screen(tenantId())}` is a reset.
   */
  const checkRecreatedComponent = call => {
    if (!isInHole(call)) return;
    const args = call.arguments.flatMap(argumentValues);
    const resets = new Set(args.filter(isPlainRead).flatMap(directReads).map(nameOfRead)); // created again for these anyway
    const read = args.filter(a => !isPlainRead(a)).flatMap(directReads).find(r => !resets.has(nameOfRead(r)));
    if (!read) return;
    const { name: callee } = call.callee, from = nameOfRead(read);
    report(
      'component-recreated', read,
      `The hole creates ${callee} again whenever ${from}() changes (focus, typed text and state are lost), because ${callee} gets a value made from it.`,
      `Pass a getter and call it in the holes of ${callee}: ${getterFor(call, read)}. If ${callee} is meant to start over, name the value, const key = computed(() => … ${from}() …), and pass key().`
    );
  };
  const checkComponentArguments = call => {
    let fn = enclosingFn(call);
    while (fn && isContent(fn)) fn = enclosingFn(fn);
    if ((fn && !runsOnce(fn)) || !isShownOnce(call, fn)) return;
    const read = call.arguments.flatMap(directReads).find(r => !FIRST_VALUE.test(argumentOf(call, r).name));
    if (!read) return;
    const { name: callee } = call.callee, from = nameOfRead(read);
    report(
      'component-argument-snapshot', read,
      `${callee} gets the value ${from}() has now: this code runs once, outside a hole, so ${callee} does not follow \`${from}\`.`,
      `Pass a getter and call it in the holes of ${callee}: ${getterFor(call, read)}. If a fixed initial value is intended, write ${from}.peek().`
    );
  };

  // --- a component that chooses what to return ---
  const hasTemplate = fn => {
    let yes = false;
    walk(fn.body, n => (yes ? false : void (yes = isHtmlTag(n))));
    return yes;
  };
  const checkReturns = fn => {
    const flag = test => {
      const read = directReads(test)[0];
      if (read)
        report(
          'component-conditional-return', read,
          `A component called in a hole or by mount() runs once: what it returns is chosen by the first value of ${nameOfRead(read)}().`,
          `Return one template and choose inside a hole: html\`<div>\${when(${nameOfRead(read)}(), html\`…\`, html\`…\`)}</div>\`.`
        );
    };
    const checkValue = e => {
      if (e.type === 'ConditionalExpression') flag(e.test);
      else if (e.type === 'LogicalExpression') flag(e.left);
    };
    if (fn.body.type !== 'BlockStatement') return checkValue(fn.body);
    const returns = n => {
      let yes = false;
      walk(n, m => (yes || isFn(m) ? false : void (yes = m.type === 'ReturnStatement')));
      return yes;
    };
    walk(fn.body, n => {
      if (isFn(n) || isHtmlTag(n)) return false;
      if (n.type === 'ReturnStatement' && n.argument) checkValue(n.argument);
      else if (n.type === 'IfStatement' && (returns(n.consequent) || (n.alternate && returns(n.alternate)))) flag(n.test);
      else if (n.type === 'SwitchStatement' && returns(n)) flag(n.discriminant);
    });
  };

  // --- effects ---
  const checkReactiveFn = (call, name) => {
    let fn = call.arguments[0];
    const named = fn && fn.type === 'Identifier' && bindingOf(fn);
    if (named && !named.writes) fn = named.decl.type === 'FunctionDeclaration' ? named.decl : named.simple && named.init;
    if (!fn || !isFn(fn)) return;
    if (fn.async)
      return report(
        'async-reactive-function', call.arguments[0],
        `${name}() got an async function: ` + (name === 'effect' ? 'signals read after an await are not tracked and a returned cleanup is lost.' : 'the value is a Promise, not its result.'),
        name === 'effect'
          ? 'To load data use resource() from "@hidemikimura/vanji/app" (llms/app.md). Otherwise keep the callback synchronous: read the signals, start an async function with an AbortController, return () => controller.abort().'
          : 'Load with resource() from "@hidemikimura/vanji/app" and read its data(). See llms/app.md.'
      );
    if (name !== 'effect') return;
    let e = fn.body;
    if (e.type === 'BlockStatement') e = e.body.length === 1 && e.body[0].type === 'ExpressionStatement' ? e.body[0].expression : null;
    if (!e || e.type !== 'CallExpression' || e.arguments.length !== 1 || e.callee.type !== 'MemberExpression' || e.callee.property.name !== 'set') return;
    const target = signalOf(e.callee.object), source = target && directReads(e.arguments[0])[0];
    if (!source || target.kind !== 'signal') return;
    let accumulates = false; // the new value builds on the old one: a computed cannot do that
    walk(e.arguments[0], n => void (accumulates ||= n.type === 'Identifier' && bindingOf(n) === target.binding));
    if (accumulates) return;
    // only when nothing else can write it: every other use is a plain read, and it is not exported
    const { binding } = target;
    const { node: declaration } = parentOf(binding.decl);
    if (parentOf(declaration).node.type === 'ExportNamedDeclaration') return;
    if (!binding.refs.every(r => r === e.callee.object || (parentOf(r).node.type === 'CallExpression' && parentOf(r).key === 'callee'))) return;
    report(
      'effect-derives-signal', call,
      `This effect only copies a value derived from ${nameOfRead(source)}() into \`${binding.name}\`, which nothing else writes.`,
      `Derive it: const ${binding.name} = computed(() => …).`
    );
  };
  const checkAfterAwait = (call, name) => {
    const fn = enclosingFn(call);
    if (!fn || !fn.async) return;
    // start-up code (`const main = async () => { …; mount(…) }`) may create a cache for the whole page
    if (name === 'resourceCache' && !hasTemplate(fn) && !COMPONENT.test(nameOf(fn)?.name ?? '')) return;
    // an await that certainly ran before the call: not one in a branch or loop the call is not in
    const contains = n => n.start <= call.start && n.end >= call.end;
    let after = false;
    walk(fn.body, n => {
      if (after || isFn(n) || (BRANCH.test(n.type) && !contains(n))) return false;
      after = n.type === 'AwaitExpression' && n.end <= call.start;
    });
    if (after)
      report(
        'cleanup-after-await', call,
        `${name}() after an await ${AFTER_AWAIT[name][0]}: the component is no longer the current owner.`,
        AFTER_AWAIT[name][1]
      );
  };

  // --- helpers of "/app" ---
  /** `provide(Api, api, Screen)`: vanji does not see a component call, so what its body reads is tracked by the hole. */
  const checkChildren = (call, name) => {
    const child = call.arguments[name === 'provide' ? 2 : 0];
    if (child && child.type === 'Identifier' && COMPONENT.test(child.name) && inTemplate(call))
      report(
        'component-not-called', child,
        `${name}() gets the component ${child.name} itself: signals its body reads make the hole create it again.`,
        `Write () => ${child.name}(…).`
      );
  };
  const checkModuleLevel = (call, name) => {
    // in a component; a factory (`createStore`) may well be called once
    let fn = enclosingFn(call);
    while (fn && !(nameOf(fn) && COMPONENT.test(nameOf(fn).name))) fn = enclosingFn(fn);
    if (fn)
      report(
        'created-in-function', call,
        name === 'context'
          ? 'context() in a component makes a different context for every instance: inject() elsewhere does not find what was provided for it.'
          : 'lazy() in a component makes a different component for every instance, which loads and shows its loading state again.',
        'Create it once at the top level of a module: export const … = ' + (name === 'context' ? "context('Name')." : "lazy(() => import('./x').then(m => m.X)).")
      );
  };

  // --- signals used as if they were their value ---
  const checkSignalUse = id => {
    const sig = signalOf(id);
    if (!sig) return;
    const { node: p, key } = parentOf(id), name = id.name;
    if (p.type === 'MemberExpression' && key === 'object' && !p.computed) {
      const member = p.property.name, up = parentOf(p);
      const called = up.node.type === 'CallExpression' && up.key === 'callee';
      if (sig.kind === 'computed' && (member === 'set' || member === 'update'))
        report('computed-not-writable', p, `\`${name}\` is a computed: it has no ${member}().`, 'Write the signals it is derived from.');
      else if (/^(set|update|peek)$/.test(member) && !called && up.node.type !== 'MemberExpression' && up.node.type !== 'UnaryExpression')
        report(
          'detached-signal-method', p,
          `\`${name}.${member}\` is passed without being called, which detaches it from its signal and throws at runtime.`,
          `Wrap it: v => ${name}.${member}(v).`
        );
      else if (!SIGNAL_MEMBERS.test(member))
        report('signal-not-called', p, `\`${name}.${member}\` reads a property of the signal function, not of its value.`, `Call it first: ${name}().${member}.`);
      return;
    }
    const other = p.type === 'BinaryExpression' && (key === 'left' ? p.right : p.left);
    const asValue =
      (p.type === 'BinaryExpression' && (ARITHMETIC.test(p.operator) || (EQUALITY.test(p.operator) && other.type === 'Literal' && other.value !== null))) ||
      (p.type === 'UnaryExpression' && /^[!+-]$/.test(p.operator)) ||
      (p.type === 'LogicalExpression' && key === 'left') ||
      (/^(IfStatement|ConditionalExpression|WhileStatement)$/.test(p.type) && key === 'test') ||
      (p.type === 'TemplateLiteral' && parentOf(p).node.type !== 'TaggedTemplateExpression');
    if (asValue)
      return report('signal-not-called', id, `\`${name}\` is the signal itself (a function), not its value.`, `Call it: ${name}().`);
    if (p.type === 'TemplateLiteral' && isHtmlTag(parentOf(p).node)) {
      const before = p.quasis.slice(0, p.expressions.indexOf(id) + 1).map(q => q.value.raw).join('0');
      const attr = /<([\w-]+)[^<>]*\s(\.[\w-]+)\s*=\s*$/.exec(before);
      // a custom element may take a function as a property, a built-in one does not
      if (attr && !attr[1].includes('-') && !attr[2].startsWith('.on'))
        report('signal-not-called', id, `${attr[2]} gets the signal \`${name}\` itself: a property is set to the function, not to its value.`, `Call it: ${attr[2]}=\${${name}()}.`);
    }
  };

  // --- values changed in place ---
  const checkMutation = n => {
    const m = values.mutationOf(n);
    const target = m && valueOf(m.target);
    if (!target || !m.allowed(target.kind)) return;
    const s = target.signal.binding.name;
    report(
      'signal-mutated', n,
      `${m.what} changes the value of \`${s}\` in place. A signal updates only when it gets a different object, and list rows only when their item is one.`,
      target.signal.kind === 'computed'
        ? `Copy it first, e.g. [...${s}()], or change the signals \`${s}\` is derived from.`
        : `Set a new value: ${s}.update(v => ${target.root === 'array' ? '[...v, item]' : target.root === 'map' ? 'new Map(v).set(key, value)' : target.root === 'set' ? 'new Set(v).add(item)' : '({ ...v, name: value })'})${target.root === 'array' ? '; for one item, map() and replace it: v.map(x => (x.id === id ? { ...x, done: true } : x)); to sort, [...v].sort()' : ''}.`
    );
  };

  walk(ast, n => {
    if (n.type === 'Identifier') checkSignalUse(n);
    else if (isFn(n)) {
      if (runsOnce(n) && !rowOf(n) && hasTemplate(n)) checkReturns(n);
    } else if (n.type === 'CallExpression') {
      if (isApi(n.callee, 'effect')) checkReactiveFn(n, 'effect');
      else if (isApi(n.callee, 'computed')) checkReactiveFn(n, 'computed');
      else if (isApi(n.callee, 'onCleanup')) checkAfterAwait(n, 'onCleanup');
      else if (isResource(n)) checkAfterAwait(n, 'resource');
      else if (isAppApi(n.callee, 'resourceCache')) checkAfterAwait(n, 'resourceCache');
      else if (isAppApi(n.callee, 'inject')) checkAfterAwait(n, 'inject');
      else if (isAppApi(n.callee, 'provide')) checkChildren(n, 'provide');
      else if (isAppApi(n.callee, 'errorBoundary')) checkChildren(n, 'errorBoundary');
      else if (isAppApi(n.callee, 'context')) checkModuleLevel(n, 'context');
      else if (isAppApi(n.callee, 'lazy')) checkModuleLevel(n, 'lazy');
      else if (recreated.has(n)) checkRecreated(n, n.arguments[1], recreated.get(n));
      else if (isApi(n.callee, 'each') && n.arguments[1] && isFn(n.arguments[1])) checkRow(n, n.arguments[1]);
      else if (isComponentCall(n)) {
        checkComponentArguments(n);
        checkRecreatedComponent(n);
      }
    }
    checkMutation(n);
  });
  return found.sort((a, b) => a.line - b.line || a.column - b.column);
}
