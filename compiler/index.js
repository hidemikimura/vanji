// vanji compiler: rewrites html`...` tagged templates into direct DOM code.
//
//   html`<button @click=${inc}>Count: ${count()}</button>`
// becomes
//   const _tmpl$0 = template("<button>Count: <!></button>");
//   (() => { const _r = _tmpl$0(), _e0 = _r.firstChild.nextSibling;
//            _r.addEventListener("click", inc); insert(_r, () => (count()), _e0); return _r; })()
//
// THE rule: a hole whose expression calls a function is reactive; anything else is set once.
// Input must be plain JavaScript (run after TypeScript has been stripped).
import { parse } from 'acorn';
import MagicString from 'magic-string';
import { walk } from './ast.js';
import { createTemplateCompiler } from './template.js';

export class CompileError extends Error {
  constructor(message, { id, line, column, hint }) {
    super(`[vanji] ${id}:${line}:${column} ${message}${hint ? `\n  hint: ${hint}` : ''}`);
    this.name = 'VanjiCompileError';
    this.id = id;
    this.loc = { line, column };
    this.hint = hint;
  }
}

/**
 * @param {string} code  JavaScript module source
 * @param {{ id?: string, moduleName?: string, sourceMap?: boolean }} [options]
 * @returns {{ code: string, map: object | null, warnings: Array<{message: string, line: number, column: number}> } | null}
 *          null when the file has no html`` templates
 */
export function compile(code, { id = 'unknown', moduleName = '@hidemikimura/vanji', sourceMap = true } = {}) {
  if (!code.includes(moduleName)) return null;

  let ast;
  try {
    ast = parse(code, { ecmaVersion: 'latest', sourceType: 'module', locations: true });
  } catch (e) {
    throw new CompileError(`Cannot parse module: ${e.message}`, {
      id,
      line: e.loc ? e.loc.line : 0,
      column: e.loc ? e.loc.column : 0,
      hint: 'The vanji compiler expects plain JavaScript. Run it after TypeScript/JSX transforms.',
    });
  }

  // --- local names of vanji's html / each / when / signal / computed ---
  const names = { html: null, each: null, when: null }, signalFns = new Set();
  let nsName = null;
  for (const n of ast.body) {
    if (n.type !== 'ImportDeclaration' || n.source.value !== moduleName) continue;
    for (const s of n.specifiers) {
      if (s.type === 'ImportNamespaceSpecifier') nsName = s.local.name;
      else if (s.type === 'ImportSpecifier') {
        if (s.imported.name in names) names[s.imported.name] = s.local.name;
        if (s.imported.name === 'signal' || s.imported.name === 'computed') signalFns.add(s.local.name);
      }
    }
  }
  if (!names.html && !nsName) return null;

  const refersTo = (n, name) =>
    (n.type === 'Identifier' && n.name === names[name]) ||
    (n.type === 'MemberExpression' && !n.computed && n.object.type === 'Identifier' && n.object.name === nsName && n.property.name === name);
  const isHtmlTag = n => n.type === 'TaggedTemplateExpression' && refersTo(n.tag, 'html');
  const isEach = n => n.type === 'CallExpression' && refersTo(n.callee, 'each');
  const isWhen = n => n.type === 'CallExpression' && refersTo(n.callee, 'when');

  const fail = (message, hint, { line, column }) => {
    throw new CompileError(message, { id, line, column, hint });
  };

  const warnings = [];
  lintDetachedMethods(ast, signalFns, warnings);

  const templates = new Map(); // kind + html -> { name, html, kind }
  const helpers = new Set();
  const handled = new Set(); // each() / when() calls compiled in place
  const reads = new Map(); // identifier node -> getter call replacing it (the item / index of a live each() row)
  const use = name => (helpers.add(name), `_$${name}`);
  const { genTemplate } = createTemplateCompiler({ code, use, isHtmlTag, isEach, isWhen, templates, handled, reads, fail });

  const ms = new MagicString(code);
  const outermost = [];
  walk(ast, n => {
    if (isHtmlTag(n)) {
      outermost.push(n);
      return false;
    }
  });
  for (const t of outermost) ms.overwrite(t.start, t.end, genTemplate(t));

  // each() / when() only work directly in a template hole
  walk(ast, n => {
    if ((isEach(n) || isWhen(n)) && !handled.has(n)) {
      const name = isEach(n) ? 'each' : 'when';
      fail(
        `${name}() must be written directly in a template hole`,
        name === 'each'
          ? "Write html`<ul>${each(todos(), t => html`<li>${t.title}</li>`, { key: 'id' })}</ul>`."
          : 'Write html`<div>${when(user(), html`<p>Hi</p>`, html`<p>Sign in</p>`)}</div>`.',
        n.loc.start
      );
    }
  });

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

// lint: `s.set` / `s.update` passed around without its signal loses `this`
function lintDetachedMethods(ast, signalFns, warnings) {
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
}
