// hayate compiler: rewrites html`...` tagged templates into direct DOM code.
//
//   html`<button @click=${inc}>Count: ${count}</button>`
// becomes
//   const _tmpl$0 = template("<button>Count: <!></button>");
//   (() => { const _r = _tmpl$0(), _e0 = _r.firstChild.nextSibling;
//            on(_r, "click", inc); insert(_r, count, _e0); return _r; })()
//
// Input must be plain JavaScript (run after TypeScript has been stripped).
import { parse } from 'acorn';
import MagicString from 'magic-string';
import { parseHTML, serialize, isSvgOnly, TemplateError, HO, HC } from './parse-html.js';

export class CompileError extends Error {
  constructor(message, { id, line, column, hint }) {
    super(`[hayate] ${id}:${line}:${column} ${message}${hint ? `\n  hint: ${hint}` : ''}`);
    this.name = 'HayateCompileError';
    this.id = id;
    this.loc = { line, column };
    this.hint = hint;
  }
}

const isNode = v => v && typeof v === 'object' && typeof v.type === 'string';

// pre-order walk; return false from `fn` to skip a subtree
function walk(node, fn) {
  if (fn(node) === false) return;
  for (const key in node) {
    const v = node[key];
    if (Array.isArray(v)) {
      for (const c of v) if (isNode(c)) walk(c, fn);
    } else if (isNode(v)) walk(v, fn);
  }
}

const isFn = n =>
  n.type === 'ArrowFunctionExpression' || n.type === 'FunctionExpression' || n.type === 'FunctionDeclaration';

const IDENT = /^[A-Za-z_$][\w$]*$/;

// `@type=${h}` for these is delegated to one listener on `document` (see `on` in src/dom.js).
// Only events that bubble and are composed (they cross shadow roots) qualify. Left out on purpose:
// change / submit / reset (not composed), touch* / wheel (document-level listeners are made passive),
// focus / blur / mouseenter / mouseleave / scroll / load (do not bubble).
const DELEGATED = new Set([
  'click', 'dblclick', 'auxclick', 'contextmenu',
  'input', 'beforeinput', 'keydown', 'keyup',
  'pointerdown', 'pointerup', 'pointermove', 'pointerover', 'pointerout',
  'mousedown', 'mouseup', 'mousemove', 'mouseover', 'mouseout',
  'focusin', 'focusout',
]);

/**
 * @param {string} code  JavaScript module source
 * @param {{ id?: string, moduleName?: string, sourceMap?: boolean }} [options]
 * @returns {{ code: string, map: object | null, warnings: Array<{message: string, line: number, column: number}> } | null}
 *          null when the file has no html`` templates
 */
export function compile(code, { id = 'unknown', moduleName = 'hayate', sourceMap = true } = {}) {
  if (!code.includes(moduleName)) return null;

  let ast;
  try {
    ast = parse(code, { ecmaVersion: 'latest', sourceType: 'module', locations: true });
  } catch (e) {
    throw new CompileError(`Cannot parse module: ${e.message}`, {
      id,
      line: e.loc ? e.loc.line : 0,
      column: e.loc ? e.loc.column : 0,
      hint: 'The hayate compiler expects plain JavaScript. Run it after TypeScript/JSX transforms.',
    });
  }

  // --- which local names refer to hayate's html / signal / computed ---
  let htmlName = null, nsName = null;
  const signalFns = new Set();
  for (const n of ast.body) {
    if (n.type !== 'ImportDeclaration' || n.source.value !== moduleName) continue;
    for (const s of n.specifiers) {
      if (s.type === 'ImportNamespaceSpecifier') nsName = s.local.name;
      else if (s.type === 'ImportSpecifier') {
        if (s.imported.name === 'html') htmlName = s.local.name;
        if (s.imported.name === 'signal' || s.imported.name === 'computed') signalFns.add(s.local.name);
      }
    }
  }
  if (!htmlName && !nsName) return null;

  const isHtmlTag = n =>
    n.type === 'TaggedTemplateExpression' &&
    ((n.tag.type === 'Identifier' && n.tag.name === htmlName) ||
      (n.tag.type === 'MemberExpression' &&
        !n.tag.computed &&
        n.tag.object.type === 'Identifier' &&
        n.tag.object.name === nsName &&
        n.tag.property.name === 'html'));

  // variables that hold a signal/computed (for the "static read" lint)
  const signalVars = new Set();
  walk(ast, n => {
    if (
      n.type === 'VariableDeclarator' &&
      n.id.type === 'Identifier' &&
      n.init &&
      n.init.type === 'CallExpression' &&
      n.init.callee.type === 'Identifier' &&
      signalFns.has(n.init.callee.name)
    )
      signalVars.add(n.id.name);
  });

  const outermost = node => {
    const found = [];
    walk(node, n => {
      if (isHtmlTag(n)) {
        found.push(n);
        return false;
      }
    });
    return found;
  };

  const templates = new Map(); // html+kind -> variable name
  const helpers = new Set();
  const warnings = [];
  const use = name => (helpers.add(name), `_$${name}`);

  // lint: `s.set` / `s.update` passed around without its signal loses `this`
  const callees = new Set();
  walk(ast, n => {
    if (n.type === 'CallExpression') callees.add(n.callee);
    else if (
      n.type === 'MemberExpression' &&
      !n.computed &&
      !callees.has(n) &&
      n.object.type === 'Identifier' &&
      signalVars.has(n.object.name) &&
      /^(set|update|peek)$/.test(n.property.name)
    )
      warnings.push({
        message:
          `\`${n.object.name}.${n.property.name}\` is passed without being called, which detaches it from its signal and throws at runtime. ` +
          `Wrap it: v => ${n.object.name}.${n.property.name}(v).`,
        line: n.loc.start.line,
        column: n.loc.start.column,
      });
  });

  // source text of `node` with nested html`` templates already compiled
  const source = (node, nested) => {
    let out = '', pos = node.start;
    for (const t of outermost(node)) {
      out += code.slice(pos, t.start) + genTemplate(t, nested);
      pos = t.end;
    }
    out += code.slice(pos, node.end);
    return node.type === 'SequenceExpression' ? `(${out})` : out;
  };

  const generated = new Map();
  function genTemplate(tpl, nested) {
    let out = generated.get(tpl);
    if (out === undefined) generated.set(tpl, (out = genTemplateUncached(tpl, nested)));
    return out;
  }

  function genTemplateUncached(tpl, nested) {
    const at = { id, line: tpl.loc.start.line, column: tpl.loc.start.column };
    const err = (message, hint) => {
      throw new CompileError(message, { ...at, hint });
    };
    const quasis = tpl.quasi.quasis;
    const exprs = tpl.quasi.expressions;

    let src = '';
    quasis.forEach((q, i) => {
      if (q.value.cooked == null) err('Invalid escape sequence in template');
      src += q.value.cooked;
      if (i < exprs.length) src += HO + i + HC;
    });

    let tree;
    try {
      tree = parseHTML(src);
    } catch (e) {
      if (e instanceof TemplateError) err(e.message, e.hint);
      throw e;
    }

    // --- per-hole checks ---
    exprs.forEach(expr => {
      walk(expr, n => {
        if (isFn(n)) return false;
        if (n.type === 'AwaitExpression' || n.type === 'YieldExpression')
          err(
            `"${n.type === 'AwaitExpression' ? 'await' : 'yield'}" cannot be used directly inside a template hole`,
            'Assign the result to a variable before the template.'
          );
      });
    });

    const exprSrc = exprs.map(e => source(e, true));
    // `() => expr` literals can be inlined into the generated effect
    const inlineBody = i => {
      const e = exprs[i];
      if (e.type === 'ArrowFunctionExpression' && !e.async && !e.params.length && e.body.type !== 'BlockStatement')
        return `(${source(e.body, true)})`;
      return null;
    };
    const lintStatic = (i, where) => {
      if (nested) return;
      walk(exprs[i], n => {
        if (isFn(n) || isHtmlTag(n)) return false;
        if (n.type === 'CallExpression' && !n.arguments.length && n.callee.type === 'Identifier' && signalVars.has(n.callee.name))
          warnings.push({
            message:
              `\`${n.callee.name}()\` in ${where} is read once and will not update. ` +
              `Pass the signal itself (\${${n.callee.name}}) or a function (\${() => ${n.callee.name}()}). ` +
              `Use ${n.callee.name}.peek() if a one-time read is intended.`,
            line: n.loc.start.line,
            column: n.loc.start.column,
          });
      });
    };

    // --- classify ---
    const roots = tree.children;
    for (const n of roots)
      if (n.type === 'hole')
        err(
          'A hole cannot be a direct child of the template root',
          'Wrap it in an element, e.g. html`<div>${value}</div>`.'
        );
    let kind = roots.length === 1 ? 0 : 1;
    const rootEls = roots.filter(n => n.type === 'el');
    if (rootEls.length && rootEls.every(n => isSvgOnly(n.tag))) kind |= 2;
    else if (rootEls.some(n => isSvgOnly(n.tag)))
      err('SVG and HTML elements cannot be mixed at the template root', 'Wrap SVG content in <svg>.');

    const decls = [];
    const stmts = [];
    let uid = 0;

    const markDynamic = el => {
      let dyn = false;
      for (const a of el.attrs) {
        const special = /^[@.?]/.test(a.name) || a.name === 'ref';
        const hasHole = a.parts && a.parts.some(p => typeof p !== 'string');
        if (special && !(a.parts && a.parts.length === 1 && hasHole))
          err(
            `"${a.name}" must be bound to exactly one hole`,
            `Write ${a.name}=\${value} (no quotes mixing text and holes).`
          );
        a.dynamic = !!hasHole;
        dyn ||= a.dynamic;
      }
      if (el.tag.includes('-')) kind |= 4;
      if (el.tag.toLowerCase() === 'template' && el.children.length) {
        let holes = false;
        walk({ type: 'x', c: el.children }, n => {
          if (n.type === 'hole' || (n.type === 'el' && n.attrs.some(a => a.parts && a.parts.some(p => typeof p !== 'string'))))
            holes = true;
        });
        if (holes) err('Holes are not supported inside a nested <template> element');
      }
      for (const c of el.children) {
        if (c.type === 'hole') dyn = true;
        else if (c.type === 'el') dyn = markDynamic(c) || dyn;
      }
      return (el.dyn = dyn);
    };
    for (const n of roots) if (n.type === 'el') markDynamic(n);

    const emitAttrs = (el, v) => {
      for (const a of el.attrs) {
        if (!a.dynamic) continue;
        const name = a.name;
        const single = a.parts.length === 1 ? a.parts[0].hole : -1;
        if (name[0] === '@') {
          const [type, ...mods] = name.slice(1).split('.');
          for (const m of mods)
            if (m !== 'native')
              err(`Unknown modifier ".${m}" in "${name}"`, `The only modifier is .native (a plain addEventListener), e.g. @${type}.native=\${handler}.`);
          // @click=${[fn, data]} calls fn(data, e): no closure per element (the array is never built)
          const e = exprs[single];
          let args = exprSrc[single], pair = null;
          if (e.type === 'ArrayExpression') {
            if (e.elements.length !== 2 || e.elements.some(x => !x || x.type === 'SpreadElement'))
              err(`An array in "${name}" must have exactly two items: [handler, data]`, `Write ${name}=\${[handler, data]}; the handler is called as handler(data, event).`);
            pair = e.elements.map(x => source(x, true));
            args = pair.join(', ');
          }
          const t = JSON.stringify(type);
          if (!mods.length && DELEGATED.has(type)) stmts.push(`${use('on')}(${v}, ${t}, ${args});`);
          else stmts.push(`${v}.addEventListener(${t}, ${pair ? `${use('bound')}(${args})` : args});`);
        } else if (name === 'ref') {
          stmts.push(`(${exprSrc[single]})(${v});`);
        } else if (name[0] === '.') {
          lintStatic(single, `.${name.slice(1)}`);
          const p = name.slice(1);
          const body = inlineBody(single);
          const target = IDENT.test(p) ? `${v}.${p}` : `${v}[${JSON.stringify(p)}]`;
          if (body) stmts.push(`${use('effect')}(() => { ${target} = ${body}; });`);
          else stmts.push(`${use('prop')}(${v}, ${JSON.stringify(p)}, ${exprSrc[single]});`);
        } else if (name[0] === '?') {
          lintStatic(single, name);
          const n = JSON.stringify(name.slice(1));
          const body = inlineBody(single);
          if (body) stmts.push(`${use('effect')}(() => { ${v}.toggleAttribute(${n}, !!${body}); });`);
          else stmts.push(`${use('bool')}(${v}, ${n}, ${exprSrc[single]});`);
        } else if (single >= 0) {
          lintStatic(single, `attribute "${name}"`);
          const body = inlineBody(single);
          if (body) stmts.push(`${use('effect')}(() => { ${use('setAttr')}(${v}, ${JSON.stringify(name)}, ${body}); });`);
          else stmts.push(`${use('attr')}(${v}, ${JSON.stringify(name)}, ${exprSrc[single]});`);
        } else {
          // class="a ${x} b"
          const pieces = a.parts.map(p => {
            if (typeof p === 'string') return JSON.stringify(p);
            lintStatic(p.hole, `attribute "${name}"`);
            return `${use('str')}(${inlineBody(p.hole) || exprSrc[p.hole]})`;
          });
          stmts.push(
            `${use('effect')}(() => { ${use('setAttr')}(${v}, ${JSON.stringify(name)}, ${pieces.join(' + ')}); });`
          );
        }
      }
    };

    const emitChildren = (parent, v) => {
      const kids = parent.children;
      if (parent.type === 'el' && kids.length === 1 && kids[0].type === 'hole') {
        lintStatic(kids[0].index, 'a text position');
        stmts.push(`${use('insert')}(${v}, ${exprSrc[kids[0].index]});`);
        return;
      }
      let prev = '';
      kids.forEach((c, k) => {
        const access = k === 0 ? `${v}.firstChild` : `${prev}.nextSibling`;
        if (c.type === 'hole' || (c.type === 'el' && c.dyn)) {
          const name = `_e${uid++}`;
          decls.push(`${name} = ${access}`);
          prev = name;
          if (c.type === 'hole') {
            lintStatic(c.index, 'a text position');
            stmts.push(`${use('insert')}(${v}, ${exprSrc[c.index]}, ${name});`);
          } else emitEl(c, name);
        } else prev = access;
      });
    };

    const emitEl = (el, v) => {
      emitAttrs(el, v);
      emitChildren(el, v);
    };

    if (kind & 1) emitChildren(tree, '_r');
    else if (roots[0].type === 'el' && roots[0].dyn) emitEl(roots[0], '_r');

    const htmlStr = serialize(tree);
    const key = kind + htmlStr;
    let tmpl = templates.get(key);
    if (!tmpl) templates.set(key, (tmpl = { name: `_tmpl$${templates.size}`, html: htmlStr, kind }));

    if (!stmts.length) return `${tmpl.name}()`;
    return `(() => { const _r = ${tmpl.name}()${decls.map(d => `, ${d}`).join('')}; ${stmts.join(' ')} return _r; })()`;
  }

  const ms = new MagicString(code);
  for (const t of outermost(ast)) ms.overwrite(t.start, t.end, genTemplate(t, false));
  if (!templates.size) return null;

  use('template');
  const imports = [...helpers].map(h => `${h} as _$${h}`).join(', ');
  const decl = [...templates.values()]
    .map(t => `const ${t.name} = /*#__PURE__*/ _$template(${JSON.stringify(t.html)}${t.kind ? `, ${t.kind}` : ''});`)
    .join(' ');
  ms.prepend(`import { ${imports} } from "${moduleName}/internal"; ${decl} `);

  return {
    code: ms.toString(),
    map: sourceMap ? ms.generateMap({ source: id, hires: true, includeContent: true }) : null,
    warnings,
  };
}
