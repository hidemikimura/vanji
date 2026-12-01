// Turns one html`` template into "clone the static HTML + walk to the dynamic nodes + bind".
import { parseHTML, serialize, isSvgOnly, TemplateError, HO, HC } from './parse-html.js';
import { walk, isFn, hasCall, arrowBody, IDENT } from './ast.js';
import { emitList } from './list.js';

/**
 * @param {{ code: string, id: string, use: (name: string) => string, isHtmlTag: Function, isEach: Function,
 *           isWhen: Function, templates: Map<string, object>, handled: Set<object>, fail: Function }} ctx
 */
export function createTemplateCompiler(ctx) {
  const { code, use, isHtmlTag, isEach, isWhen, templates, handled } = ctx;
  const generated = new Map();

  const isComponentCall = n =>
    n.type === 'CallExpression' && !n.optional && n.callee.type === 'Identifier' && /^[A-Z]/.test(n.callee.name);

  /** Source of `node` with nested html`` compiled and component calls wrapped (`Card(x)` -> `_$c(Card, x)`). */
  const source = node => {
    const reps = [];
    walk(node, n => {
      if (isHtmlTag(n) || isComponentCall(n)) {
        reps.push(n);
        return false;
      }
    });
    reps.sort((a, b) => a.start - b.start);
    let out = '', pos = node.start;
    for (const r of reps) {
      out += code.slice(pos, r.start);
      if (isHtmlTag(r)) out += genTemplate(r);
      else {
        const args = r.arguments.map(a => (a.type === 'SpreadElement' ? `...${source(a.argument)}` : source(a)));
        out += `${use('c')}(${[r.callee.name, ...args].join(', ')})`;
      }
      pos = r.end;
    }
    out += code.slice(pos, node.end);
    return node.type === 'SequenceExpression' ? `(${out})` : out;
  };

  function genTemplate(tpl) {
    let out = generated.get(tpl);
    if (out === undefined) generated.set(tpl, (out = genTemplateUncached(tpl)));
    return out;
  }

  /** Parse and validate a template: { tree, roots, exprs, kind, err }. */
  function parseTemplate(tpl) {
    const at = { line: tpl.loc.start.line, column: tpl.loc.start.column };
    const err = (message, hint, node) =>
      ctx.fail(message, hint, node ? { line: node.loc.start.line, column: node.loc.start.column } : at);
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
    exprs.forEach(expr =>
      walk(expr, n => {
        if (isFn(n)) return false;
        if (n.type === 'AwaitExpression' || n.type === 'YieldExpression')
          err(
            `"${n.type === 'AwaitExpression' ? 'await' : 'yield'}" cannot be used directly inside a template hole`,
            'Assign the result to a variable before the template.',
            n
          );
      })
    );
    const roots = tree.children;
    // holes at the root: the template returns an array (nodes and the holes' parts), see genTemplateUncached
    const rootHoles = roots.some(n => n.type === 'hole');
    let kind = roots.length === 1 && !rootHoles ? 0 : 1;
    const rootEls = roots.filter(n => n.type === 'el');
    if (rootEls.length && rootEls.every(n => isSvgOnly(n.tag))) kind |= 2;
    else if (rootEls.some(n => isSvgOnly(n.tag)))
      err('SVG and HTML elements cannot be mixed at the template root', 'Wrap SVG content in <svg>.');

    const markDynamic = el => {
      let dyn = false;
      for (const a of el.attrs) {
        const special = /^[@.?]/.test(a.name) || a.name === 'ref';
        const hasHole = a.parts && a.parts.some(p => typeof p !== 'string');
        if (special && !(a.parts && a.parts.length === 1 && hasHole))
          err(`"${a.name}" must be bound to exactly one hole`, `Write ${a.name}=\${value} (no quotes mixing text and holes).`);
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
    return { tree, roots, exprs, kind, err, rootHoles };
  }

  /**
   * Where the dynamic parts are. `decls` reach them right after cloning (firstChild / nextSibling);
   * `path` is an element-only path from the root ("$"), still valid after holes were filled when
   * `safe` (no hole precedes it among its parent's children).
   */
  function layout(t, root) {
    const decls = [], binds = [];
    let uid = 0;
    const visitEl = (el, v, path, safe) => {
      for (const a of el.attrs) if (a.dynamic) binds.push({ type: 'attr', el: v, a, path, safe });
      visitKids(el, v, path, safe);
    };
    const visitKids = (parent, v, path, safe) => {
      const kids = parent.children;
      if (parent.type === 'el' && kids.length === 1 && kids[0].type === 'hole') {
        binds.push({ type: 'text', parent: v, marker: null, index: kids[0].index, path, safe });
        return;
      }
      let prev = '', prevEl = null, holeBefore = false;
      kids.forEach((c, k) => {
        const access = k === 0 ? `${v}.firstChild` : `${prev}.nextSibling`;
        const elPath = c.type === 'el' ? (prevEl === null ? `${path}.firstElementChild` : `${prevEl}.nextElementSibling`) : null;
        if (c.type === 'hole' || (c.type === 'el' && c.dyn)) {
          const name = `_$$e${uid++}`;
          decls.push(`${name} = ${access}`);
          prev = name;
          if (c.type === 'hole') {
            binds.push({ type: 'text', parent: v, marker: name, index: c.index, path, safe });
            holeBefore = true;
          } else visitEl(c, name, elPath, safe && !holeBefore);
        } else prev = access;
        if (elPath) prevEl = elPath;
      });
    };
    if (t.kind & 1) visitKids(t.tree, root, null, false);
    else if (t.roots[0].type === 'el' && t.roots[0].dyn) visitEl(t.roots[0], root, '$', true);
    return { decls, binds };
  }

  /** The `_tmpl$N` factory for a parsed template (identical templates share one). */
  function register(t) {
    const html = serialize(t.tree);
    const key = t.kind + html;
    let tmpl = templates.get(key);
    if (!tmpl) templates.set(key, (tmpl = { name: `_tmpl$${templates.size}`, html, kind: t.kind }));
    return tmpl.name;
  }

  const api = { source, parseTemplate, layout, register, use, isHtmlTag, isEach, isWhen, handled };

  function genTemplateUncached(tpl) {
    const t = parseTemplate(tpl);
    const { exprs, err } = t;
    const { decls, binds } = layout(t, '_$$r');
    const stmts = [];
    const src = i => source(exprs[i]);
    // reactive body of a hole, or null when the hole is static
    const dynBody = i => {
      const b = arrowBody(exprs[i]);
      if (b) return `(${source(b)})`;
      return hasCall(exprs[i], isHtmlTag) ? `(${src(i)})` : null;
    };
    const noDirective = (i, where) => {
      const e = exprs[i];
      if (isEach(e) || isWhen(e))
        err(`${e.callee.name || e.callee.property.name}() can only be used as content, not in ${where}`, 'Write it between tags: html`<ul>${each(…)}</ul>`.', e);
    };

    const parts = new Map(); // root hole index -> its part in the returned array
    for (const b of binds) {
      if (b.type === 'text' && t.rootHoles && b.parent === '_$$r') {
        // a root hole cannot insert into the fragment (it is emptied when inserted somewhere): it becomes
        // a part of the returned array, resolved by whoever renders the array (src/dom.js memo / nodes)
        const e = exprs[b.index];
        let part;
        if (isEach(e)) part = genericEach(e, api, err);
        else if (isWhen(e)) part = whenCall(e, api, err);
        else {
          const body = dynBody(b.index);
          part = body ? `${use('memo')}(() => ${body})` : `${use('nodes')}(${src(b.index)})`;
        }
        parts.set(b.index, part);
        continue;
      }
      if (b.type === 'text') {
        const e = exprs[b.index], at = b.marker ? `, ${b.marker}` : '';
        if (isEach(e)) stmts.push(emitEach(e, b.parent, b.marker, api, err));
        else if (isWhen(e)) stmts.push(`${use('insert')}(${b.parent}, ${whenCall(e, api, err)}${at});`);
        else {
          const body = dynBody(b.index);
          stmts.push(`${use('insert')}(${b.parent}, ${body ? `() => ${body}` : src(b.index)}${at});`);
        }
        continue;
      }
      const { el: v, a } = b, name = a.name;
      const single = a.parts.length === 1 ? a.parts[0].hole : -1;
      if (single >= 0) noDirective(single, `"${name}"`);
      if (name[0] === '@') {
        const [type, ...mods] = name.slice(1).split('.');
        if (mods.length)
          err(`Unknown modifier ".${mods[0]}" in "${name}"`, 'Event modifiers are not supported: call e.preventDefault() / e.stopPropagation() in the handler.');
        stmts.push(`${v}.addEventListener(${JSON.stringify(type)}, ${src(single)});`);
      } else if (name === 'ref') {
        stmts.push(`(${src(single)})(${v});`);
      } else if (name[0] === '.') {
        // a property gets the value as is (a function stays a function); it is reactive when it calls one
        const p = name.slice(1), target = IDENT.test(p) ? `${v}.${p}` : `${v}[${JSON.stringify(p)}]`;
        if (hasCall(exprs[single], isHtmlTag)) stmts.push(`${use('effect')}(() => { ${target} = (${src(single)}); });`);
        else stmts.push(`${target} = ${src(single)};`);
      } else if (name[0] === '?') {
        const n = JSON.stringify(name.slice(1)), body = dynBody(single);
        if (body) stmts.push(`${use('effect')}(() => { ${v}.toggleAttribute(${n}, !!${body}); });`);
        else stmts.push(`${use('bool')}(${v}, ${n}, ${src(single)});`);
      } else if (single >= 0) {
        const n = JSON.stringify(name), body = dynBody(single);
        if (body) stmts.push(`${use('effect')}(() => { ${use('setAttr')}(${v}, ${n}, ${body}); });`);
        else stmts.push(`${use('attr')}(${v}, ${n}, ${src(single)});`);
      } else {
        // class="a ${x} b"
        let dyn = false;
        const pieces = a.parts.map(p => {
          if (typeof p === 'string') return JSON.stringify(p);
          noDirective(p.hole, `"${name}"`);
          const body = dynBody(p.hole);
          if (body) dyn = true;
          return `${use('str')}(${body || src(p.hole)})`;
        });
        const set = `${use('setAttr')}(${v}, ${JSON.stringify(name)}, ${pieces.join(' + ')});`;
        stmts.push(dyn ? `${use('effect')}(() => { ${set} });` : set);
      }
    }

    const name = register(t);
    if (t.rootHoles) {
      const items = t.roots.map((n, k) => (n.type === 'hole' ? parts.get(n.index) : `_$$r.childNodes[${k}]`));
      return `(() => { const _$$r = ${name}()${decls.map(d => `, ${d}`).join('')}; ${stmts.join(' ')} return [${items.join(', ')}]; })()`;
    }
    if (!stmts.length) return `${name}()`;
    return `(() => { const _$$r = ${name}()${decls.map(d => `, ${d}`).join('')}; ${stmts.join(' ')} return _$$r; })()`;
  }

  return { genTemplate, source };
}

/** `${each(items, row, { key })}`: a fast list when the row can be compiled, else the generic each(). */
function emitEach(e, parent, marker, api, err) {
  checkEach(e, api, err);
  const fast = emitList(e, parent, marker, api, err);
  if (fast) return fast;
  return `${api.use('insert')}(${parent}, ${genericEach(e, api, err)}${marker ? `, ${marker}` : ''});`;
}

function checkEach(e, api, err) {
  api.handled.add(e);
  const [items, row, opts, extra] = e.arguments;
  if (!items || !row) err("each() needs items and a row function: each(items, row => html`…`, { key: 'id' })", undefined, e);
  if (extra || (opts && opts.type !== 'ObjectExpression'))
    err(
      'each() takes (items, row, { key }): the key moved into the options',
      "Write each(todos(), t => html`<li>…</li>`, { key: 'id' }) or { key: t => t.id }.",
      e
    );
}

/** The generic each() call (a scope per row, rows of any shape). */
function genericEach(e, api, err) {
  checkEach(e, api, err);
  const { source, use } = api;
  const [items, row, opts] = e.arguments;
  // tell the runtime about an index parameter (row.length misses defaults and rest)
  const ix = (row.type === 'ArrowFunctionExpression' || row.type === 'FunctionExpression') && (row.params.length > 1 || row.params.some(p => p.type === 'RestElement'));
  return `${use('each')}(() => (${source(items)}), ${source(row)}${opts || ix ? `, ${opts ? source(opts) : 'undefined'}` : ''}${ix ? ', 1' : ''})`;
}

/** `when(cond, yes, no)` with every argument as a function. */
function whenCall(e, api, err) {
  api.handled.add(e);
  if (!e.arguments.length) err('when() needs a condition: when(cond, yes, no?)', undefined, e);
  return `${api.use('when')}(${e.arguments.map(a => `() => (${api.source(a)})`).join(', ')})`;
}
