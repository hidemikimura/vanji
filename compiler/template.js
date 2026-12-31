// Turns one html`` template into "clone the static HTML + walk to the dynamic nodes + bind".
import { parseHTML, serialize, isSvgOnly, TemplateError, HO, HC } from './parse-html.js';
import { walk, isFn, hasCall, hasFnOrTemplate, arrowBody, IDENT } from './ast.js';
import { emitList } from './list.js';

/**
 * @param {{ code: string, id: string, use: (name: string) => string, isHtmlTag: Function, isEach: Function,
 *           isWhen: Function, templates: Map<string, object>, handled: Set<object>, fail: Function, recreated: Map<object, boolean> }} ctx
 */
export function createTemplateCompiler(ctx) {
  const { code, use, isHtmlTag, isEach, isWhen, templates, handled, reads, recreated } = ctx;
  const calls = n => hasCall(n, isHtmlTag, reads);
  const generated = new Map();

  const isComponentCall = n =>
    n.type === 'CallExpression' && !n.optional && n.callee.type === 'Identifier' && /^[A-Z]/.test(n.callee.name);

  /**
   * Source of `node` with nested html`` compiled, component calls wrapped (`Card(x)` -> `_$c(Card, x)`)
   * and the item / index of a live each() row read through its getter (`r.n` -> `_$$it().n`).
   */
  const source = node => {
    const reps = [];
    walk(node, n => {
      if (isHtmlTag(n) || isComponentCall(n) || reads.has(n)) {
        reps.push(n);
        return false;
      }
    });
    reps.sort((a, b) => a.start - b.start);
    let out = '', pos = node.start;
    for (const r of reps) {
      out += code.slice(pos, r.start);
      if (isHtmlTag(r)) out += genTemplate(r);
      else if (reads.has(r)) out += reads.get(r);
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
    const err = (code, message, hint, node) =>
      ctx.fail(code, message, hint, node ? { line: node.loc.start.line, column: node.loc.start.column } : at);
    const quasis = tpl.quasi.quasis;
    const exprs = tpl.quasi.expressions;
    let src = '';
    quasis.forEach((q, i) => {
      if (q.value.cooked == null) err('invalid-escape', 'Invalid escape sequence in template');
      src += q.value.cooked;
      if (i < exprs.length) src += HO + i + HC;
    });
    let tree;
    try {
      tree = parseHTML(src);
    } catch (e) {
      if (e instanceof TemplateError) err('html-syntax', e.message, e.hint);
      throw e;
    }
    exprs.forEach(expr =>
      walk(expr, n => {
        if (isFn(n)) return false;
        if (n.type === 'AwaitExpression' || n.type === 'YieldExpression')
          err(
            'await-in-hole',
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
      err('svg-html-mixed', 'SVG and HTML elements cannot be mixed at the template root', 'Wrap SVG content in <svg>.');

    const markDynamic = el => {
      let dyn = false;
      for (const a of el.attrs) {
        const special = /^[@.?]/.test(a.name) || a.name === 'ref';
        const hasHole = a.parts && a.parts.some(p => typeof p !== 'string');
        if (special && !(a.parts && a.parts.length === 1 && hasHole))
          err('attribute-binding', `"${a.name}" must be bound to exactly one hole`, `Write ${a.name}=\${value} (no quotes mixing text and holes).`);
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
        if (holes) err('hole-in-template-element', 'Holes are not supported inside a nested <template> element');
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
    // <select .value> / .selectedIndex only take effect once the options exist: bind them after the children
    const late = (el, a) => el.tag.toLowerCase() === 'select' && (a.name === '.value' || a.name === '.selectedIndex');
    const visitEl = (el, v, path, safe) => {
      for (const a of el.attrs) if (a.dynamic && !late(el, a)) binds.push({ type: 'attr', el: v, a, path, safe });
      visitKids(el, v, path, safe);
      for (const a of el.attrs) if (a.dynamic && late(el, a)) binds.push({ type: 'attr', el: v, a, path, safe });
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

  const api = { source, parseTemplate, layout, register, use, isHtmlTag, isEach, isWhen, handled, reads, calls, recreated, liveDepth: 0 };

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
      return calls(exprs[i]) ? `(${src(i)})` : null;
    };
    const noDirective = (i, where) => {
      const e = exprs[i];
      if (isEach(e) || isWhen(e))
        err('directive-position', `${e.callee.name || e.callee.property.name}() can only be used as content, not in ${where}`, 'Write it between tags: html`<ul>${each(…)}</ul>`.', e);
    };

    // Holes of a live each() row that read only its item / index (no other call): one effect per template
    // re-evaluates them all and writes the ones that changed, instead of an effect per hole.
    const readsRow = e => {
      let found = false;
      walk(e, n => {
        if (found || isFn(n) || isHtmlTag(n)) return false;
        if (reads.has(n)) found = true;
      });
      return found;
    };
    const rowOnly = i => {
      const e = exprs[i];
      return readsRow(e) && !hasCall(e, isHtmlTag) && !hasFnOrTemplate(e, isHtmlTag) && !isEach(e) && !isWhen(e);
    };
    const group = [], groupVars = [];
    const memo = (value, write) => {
      const k = group.length, pv = `_$$g${k}`;
      groupVars.push(pv);
      group.push(`if (${pv} !== (_$$t = (${value}))) { ${pv} = _$$t; ${write} }`);
    };

    const parts = new Map(); // root hole index -> its part in the returned array
    for (const b of binds) {
      if (b.type === 'text' && t.rootHoles && b.parent === '_$$r') {
        // a root hole cannot insert into the fragment (it is emptied when inserted somewhere): it becomes
        // a part of the returned array, resolved by whoever renders the array (src/dom.js memo / nodes)
        const e = exprs[b.index];
        let part;
        if (isEach(e)) part = genericEach(e, api, err);
        else if (isWhen(e)) part = `${use('memo')}(${whenCall(e, api, err)})`; // memo: a sibling that changes must not build the branch again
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
        else if (rowOnly(b.index)) {
          if (b.marker === null) memo(src(b.index), `${use('text')}(${b.parent}, _$$t);`);
          else {
            const n = `_$$n${groupVars.length}`;
            groupVars.push(n);
            memo(src(b.index), `${n} = ${use('place')}(${b.parent}, _$$t, ${n}, ${b.marker});`);
          }
        } else {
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
          err('event-modifier', `Unknown modifier ".${mods[0]}" in "${name}"`, 'Event modifiers are not supported: call e.preventDefault() / e.stopPropagation() in the handler.');
        stmts.push(`${v}.addEventListener(${JSON.stringify(type)}, ${src(single)});`);
      } else if (name === 'ref') {
        stmts.push(`(${src(single)})(${v});`);
      } else if (name[0] === '.') {
        // a property gets the value as is (a function stays a function); it is reactive when it calls one
        const p = name.slice(1), target = IDENT.test(p) ? `${v}.${p}` : `${v}[${JSON.stringify(p)}]`;
        if (rowOnly(single)) memo(src(single), `${target} = _$$t;`);
        else if (calls(exprs[single])) stmts.push(`${use('effect')}(() => { ${target} = (${src(single)}); });`);
        else stmts.push(`${target} = ${src(single)};`);
      } else if (name[0] === '?') {
        const n = JSON.stringify(name.slice(1)), body = dynBody(single);
        if (rowOnly(single)) memo(src(single), `${v}.toggleAttribute(${n}, !!_$$t);`);
        else if (body) stmts.push(`${use('effect')}(() => { ${v}.toggleAttribute(${n}, !!${body}); });`);
        else stmts.push(`${use('bool')}(${v}, ${n}, ${src(single)});`);
      } else if (single >= 0) {
        const n = JSON.stringify(name), body = dynBody(single);
        if (rowOnly(single)) memo(src(single), `${use('setAttr')}(${v}, ${n}, _$$t);`);
        else if (body) stmts.push(`${use('effect')}(() => { ${use('setAttr')}(${v}, ${n}, ${body}); });`);
        else stmts.push(`${use('attr')}(${v}, ${n}, ${src(single)});`);
      } else {
        // class="a ${x} b"
        const holes = a.parts.filter(p => typeof p !== 'string').map(p => p.hole);
        if (holes.some(rowOnly) && holes.every(i => rowOnly(i) || !dynBody(i))) {
          const value = a.parts.map(p => (typeof p === 'string' ? JSON.stringify(p) : `${use('str')}(${src(p.hole)})`)).join(' + ');
          memo(value, `${use('setAttr')}(${v}, ${JSON.stringify(name)}, _$$t);`);
          continue;
        }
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

    if (group.length)
      stmts.push(`let ${groupVars.join(', ')}; ${use('effect')}(() => { let _$$t; ${group.join(' ')} });`);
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
  if (!items || !row) err('each-arguments', "each() needs items and a row function: each(items, row => html`…`, { key: 'id' })", undefined, e);
  if (extra || (opts && opts.type !== 'ObjectExpression'))
    err(
      'each-arguments',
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
  const inline = row.type === 'ArrowFunctionExpression' || row.type === 'FunctionExpression';
  // flags: 1 = an index parameter (row.length misses defaults and rest), 2 = live row (see liveRow)
  const ix = inline && (row.params.length > 1 || row.params.some(p => p.type === 'RestElement'));
  // a live row inside live rows gets getters of its own (`_$$it1`), so that it can still read those around it
  const level = api.liveDepth || '';
  const getters = [`_$$it${level}`, `_$$ix${level}`];
  const live = inline && liveRow(row, api.reads, getters);
  const flags = (ix ? 1 : 0) | (live ? 2 : 0);
  if (!live) api.recreated.set(e, !!ix); // compiler/lint.js decides whether that deserves a warning
  let rowSrc;
  if (live) {
    const params = getters.slice(0, row.params.length).join(', ');
    api.liveDepth++;
    const body = row.body.type === 'BlockStatement' ? source(row.body) : `(${source(row.body)})`;
    api.liveDepth--;
    rowSrc = row.type === 'ArrowFunctionExpression' ? `(${params}) => ${body}` : `function (${params}) ${body}`;
  } else rowSrc = source(row);
  return `${use('each')}(() => (${source(items)}), ${rowSrc}${opts || flags ? `, ${opts ? source(opts) : 'undefined'}` : ''}${flags ? `, ${flags}` : ''})`;
}

/**
 * A live row keeps its DOM while its key stays: its item / index parameters are read through
 * getters (`r.n` -> `_$$it().n`), so holes that use them update in place. Only for plain identifier
 * parameters that the row never re-declares or assigns; otherwise the row is created again instead.
 */
function liveRow(row, reads, [item, index]) {
  if (row.async || row.generator || row.params.length > 2 || row.params.some(p => p.type !== 'Identifier')) return false;
  const names = new Map(row.params.map((p, k) => [p.name, `${k ? index : item}()`]));
  let ok = true;
  const refs = [];
  const visit = (n, parent, key) => {
    if (!ok || !n || typeof n.type !== 'string') return;
    if (n.type === 'Identifier' && names.has(n.name)) {
      const declared =
        ((parent.type === 'VariableDeclarator' || parent.type === 'FunctionDeclaration' || parent.type === 'ClassDeclaration' || parent.type === 'FunctionExpression' || parent.type === 'ClassExpression') && key === 'id') ||
        key === 'params' || parent.type === 'CatchClause' || parent.type === 'AssignmentPattern' || parent.type === 'RestElement' || parent.type === 'ArrayPattern' ||
        (parent.type === 'Property' && key === 'value' && parent.__pattern);
      const assigned = (parent.type === 'AssignmentExpression' && key === 'left') || parent.type === 'UpdateExpression';
      if (declared || assigned) ok = false; // re-declared or assigned: keep the plain value (row is recreated)
      else if ((parent.type === 'MemberExpression' && key === 'property' && !parent.computed) || (parent.type === 'Property' && key === 'key' && !parent.computed) ||
        (parent.type === 'MethodDefinition' && key === 'key') || parent.type === 'LabeledStatement' || parent.type === 'BreakStatement' || parent.type === 'ContinueStatement') {
        // a property name or a label, not a reference
      } else refs.push([n, parent]);
      return;
    }
    if (n.type === 'ObjectPattern') for (const p of n.properties) p.__pattern = true;
    for (const k in n) {
      if (k === '__pattern') continue;
      const v = n[k];
      if (Array.isArray(v)) for (const c of v) visit(c, n, k);
      else if (v && typeof v.type === 'string') visit(v, n, k);
    }
  };
  visit(row.body, row, 'body');
  if (!ok) return false;
  for (const [n, parent] of refs)
    reads.set(n, parent.type === 'Property' && parent.shorthand ? `${n.name}: ${names.get(n.name)}` : names.get(n.name));
  return true;
}

/** `when(cond, yes, no)` with every argument as a function. */
function whenCall(e, api, err) {
  api.handled.add(e);
  if (!e.arguments.length) err('when-arguments', 'when() needs a condition: when(cond, yes, no?)', undefined, e);
  return `${api.use('when')}(${e.arguments.map(a => `() => (${api.source(a)})`).join(', ')})`;
}
