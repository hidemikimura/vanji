// Fast lists: `${each(items, row => html`<one element>…`, { key })}` compiled into a row record
// factory for src/list.js. Returns null when the row cannot be compiled this way; the generic each()
// then handles it (same behaviour, a scope per row).
import { hasFnOrTemplate, walk, IDENT } from './ast.js';

const prop = p => (IDENT.test(p) ? `.${p}` : `[${JSON.stringify(p)}]`);

/** `sel() === row.key` (either side), optionally as the test of `? a : b` with plain branches: the signal's node.
 *  A signal that is the row's own item is none: the list subscribes outside its rows. */
function selectorOf(e, rowName, idxName, keyProp, isHtmlTag, calls) {
  if (!rowName || !keyProp) return null;
  let test = e;
  if (e.type === 'ConditionalExpression') {
    for (const b of [e.consequent, e.alternate]) if (calls(b) || hasFnOrTemplate(b, isHtmlTag)) return null;
    test = e.test;
  }
  // only ===: the list finds rows with Map lookups, which compare strictly
  if (test.type !== 'BinaryExpression' || test.operator !== '===') return null;
  const sig = n => (n.type === 'CallExpression' && !n.arguments.length && n.callee.type === 'Identifier' && n.callee.name !== rowName && n.callee.name !== idxName ? n.callee : null);
  const isKey = n =>
    n.type === 'MemberExpression' && !n.computed && n.object.type === 'Identifier' && n.object.name === rowName && n.property.name === keyProp;
  if (sig(test.left) && isKey(test.right)) return sig(test.left);
  if (sig(test.right) && isKey(test.left)) return sig(test.right);
  return null;
}

export function emitList(call, parent, marker, api, err) {
  const { source, parseTemplate, layout, register, use, isHtmlTag, isEach, isWhen, calls } = api;
  const [items, row, opts] = call.arguments;
  if (row.type !== 'ArrowFunctionExpression' || row.async || !row.params.length || row.params.length > 2) return null;
  // (item) or (item, index): no defaults or rest (the generic each() handles those)
  if (/^(AssignmentPattern|RestElement)$/.test(row.params[0].type) || (row.params[1] && row.params[1].type !== 'Identifier')) return null;
  if (!isHtmlTag(row.body)) return null;

  // { key: 'id' } or { key: item => … }
  let key = 'undefined', keyProp = null;
  if (opts) {
    for (const p of opts.properties) {
      if (p.type !== 'Property' || p.computed || (p.key.name || p.key.value) !== 'key') return null;
      if (p.value.type === 'Literal' && typeof p.value.value === 'string') keyProp = p.value.value;
      key = source(p.value);
    }
  }

  const t = parseTemplate(row.body);
  if (t.kind & 1 || t.roots[0].type !== 'el') return null;
  const { decls, binds } = layout(t, '_$$el');
  // holes with nested templates, functions or directives need a scope per row: generic each()
  for (const b of binds) {
    if (b.type === 'attr' && (b.a.name[0] === '@' || b.a.name === 'ref')) continue;
    const holes = b.type === 'text' ? [b.index] : b.a.parts.filter(p => typeof p !== 'string').map(p => p.hole);
    for (const i of holes) if (isEach(t.exprs[i]) || isWhen(t.exprs[i]) || hasFnOrTemplate(t.exprs[i], isHtmlTag)) return null;
  }
  const rowParam = source(row.params[0]);
  const rowName = row.params[0].type === 'Identifier' ? row.params[0].name : null;
  const idxParam = row.params[1] ? source(row.params[1]) : null;
  const params = `(${rowParam}${idxParam ? `, ${idxParam}` : ''})`;
  const bindRow = `const ${rowParam} = _$$v${idxParam ? `, ${idxParam} = _$$i` : ''};`;

  const hoisted = [], fields = [], initial = [], patches = [], selPatches = [], dyn = [], sigs = new Set(), events = {};
  // do the branches of a selection (`sel() === row.key ? a : b`) mention the row or the index?
  // (conservative: any identifier of that name; the test itself reads only the key)
  const names = new Set([rowName, row.params[1] && row.params[1].name].filter(Boolean));
  const readsRow = e => {
    if (e.type !== 'ConditionalExpression') return false;
    let found = false;
    for (const branch of [e.consequent, e.alternate])
      walk(branch, n => {
        if (found) return false;
        if (n.type === 'Identifier' && names.has(n.name)) found = true;
      });
    return found;
  };
  let uid = 0;
  const fn = body => {
    const name = `_$$f${uid++}`;
    hoisted.push(`const ${name} = ${params} => (${body});`);
    return name;
  };
  // an element reachable at any time: its element path, or a reference kept on the row
  const keep = (v, path, safe) => {
    if (safe) return path.replace(/^\$/, () => '_$$r.el');
    const q = `q${uid++}`;
    fields.push(`${q}: ${v}`);
    return `_$$r.${q}`;
  };

  for (const b of binds) {
    const exprs = t.exprs;
    if (b.type === 'attr' && b.a.name[0] === '@') {
      const name = b.a.name, [type, ...mods] = name.slice(1).split('.');
      if (mods.length)
        err('event-modifier', `Unknown modifier ".${mods[0]}" in "${name}"`, 'Event modifiers are not supported: call e.preventDefault() / e.stopPropagation() in the handler.');
      // every event type: one capture listener on the list's parent (src/list.js)
      const h = fn(source(exprs[b.a.parts[0].hole]));
      (events[type] ||= []).push(`[_$$r => ${keep(b.el, b.path, b.safe)}, ${h}]`);
      continue;
    }
    if (b.type === 'attr' && b.a.name === 'ref') {
      // in the row's scope, so what it creates (effects, cleanups) lives as long as the row
      dyn.push(`(${source(exprs[b.a.parts[0].hole])})(${b.el});`);
      continue;
    }
    // the value of this binding as an expression of the row, and how it behaves
    const holes = b.type === 'text' ? [b.index] : b.a.parts.filter(p => typeof p !== 'string').map(p => p.hole);
    let mode = 'memo', selects = false, onlySelect = true;
    for (const i of holes) {
      const e = exprs[i];
      const s = selectorOf(e, rowName, idxParam, keyProp, isHtmlTag, calls);
      if (s) {
        sigs.add(source(s)); // the signal may be the item of a live row around this list
        selects = true;
        if (readsRow(e)) onlySelect = false;
      } else {
        onlySelect = false;
        if (calls(e)) mode = 'dyn';
      }
    }
    // where the patch goes: u (the item or index changed) and/or s (a selection signal changed).
    // A binding made only of `sig() === row.key ? a : b` with branches that do not read the row
    // cannot change with the item (same key), so it is left out of u.
    const patchTo = code => {
      if (selects) selPatches.push(code);
      if (!(selects && onlySelect)) patches.push(code);
    };
    let value;
    if (b.type === 'attr' && !(b.a.parts.length === 1 && typeof b.a.parts[0] !== 'string'))
      value = b.a.parts.map(p => (typeof p === 'string' ? JSON.stringify(p) : `${use('str')}(${source(exprs[p.hole])})`)).join(' + ');
    else value = source(exprs[holes[0]]);

    if (mode === 'dyn') {
      // re-evaluated by an effect of the row (and when the item is replaced)
      const f = `${fn(value)}(_$$r.v, _$$r.i)`;
      if (b.type === 'text') dyn.push(`${use('insert')}(${b.parent}, () => ${f}${b.marker ? `, ${b.marker}` : ''});`);
      else {
        const name = b.a.name;
        let set;
        if (name[0] === '.') set = `${b.el}${prop(name.slice(1))} = ${f};`;
        else if (name[0] === '?') set = `${b.el}.toggleAttribute(${JSON.stringify(name.slice(1))}, !!${f});`;
        else set = `${use('setAttr')}(${b.el}, ${JSON.stringify(name)}, ${f});`;
        dyn.push(`${use('effect')}(() => { ${set} });`);
      }
      continue;
    }

    // memo: the last value is kept on the row; written now, and again when it changes
    const p = `p${uid++}`;
    fields.push(`${p}: (${value})`);
    if (b.type === 'text' && b.marker === null) {
      // from its first update on, the row keeps the text node and writes new strings to it directly
      const at = keep(b.parent, b.path, b.safe), x = `x${uid++}`;
      fields.push(`${x}: null`);
      initial.push(`${use('text')}(${b.parent}, _$$r.${p});`);
      patchTo(
        `if (_$$r.${p} !== (_$$t = (${value}))) { _$$r.${p} = _$$t; ` +
          `if (_$$r.${x} !== null && typeof _$$t === 'string') _$$r.${x}.data = _$$t; else _$$r.${x} = ${use('textNode')}(${at}, _$$t); }`
      );
    } else if (b.type === 'text') {
      const n = `n${uid++}`, m = `m${uid++}`;
      fields.push(`${n}: undefined`, `${m}: ${b.marker}`);
      initial.push(`_$$r.${n} = ${use('place')}(${b.parent}, _$$r.${p}, undefined, ${b.marker});`);
      patchTo(`if (_$$r.${p} !== (_$$t = (${value}))) { _$$r.${p} = _$$t; _$$r.${n} = ${use('place')}(_$$r.${m}.parentNode, _$$t, _$$r.${n}, _$$r.${m}); }`);
    } else {
      const at = keep(b.el, b.path, b.safe), name = b.a.name;
      let now, later;
      if (name[0] === '.') {
        now = `${b.el}${prop(name.slice(1))} = _$$r.${p};`;
        later = `${at}${prop(name.slice(1))} = _$$t;`;
      } else if (name[0] === '?') {
        const n = JSON.stringify(name.slice(1));
        now = `if (_$$r.${p}) ${b.el}.toggleAttribute(${n}, true);`;
        later = `${at}.toggleAttribute(${n}, !!_$$t);`;
      } else if (name === 'class') {
        now = `if (_$$r.${p} != null && _$$r.${p} !== '') ${b.el}.setAttribute("class", _$$r.${p});`;
        later = `${use('setAttr')}(${at}, "class", _$$t);`;
      } else {
        now = `${use('setAttr')}(${b.el}, ${JSON.stringify(name)}, _$$r.${p});`;
        later = `${use('setAttr')}(${at}, ${JSON.stringify(name)}, _$$t);`;
      }
      initial.push(now);
      patchTo(`if (_$$r.${p} !== (_$$t = (${value}))) { _$$r.${p} = _$$t; ${later} }`);
    }
  }

  const create =
    `(_$$el, _$$v, _$$i) => { ${bindRow} ${decls.length ? `const ${decls.join(', ')};` : ''} ` +
    `const _$$r = { el: _$$el, v: _$$v, i: _$$i, s: null, h: 0${fields.map(f => `, ${f}`).join('')} }; ` +
    `${initial.join(' ')} ${dyn.length ? `${use('rowScope')}(_$$r, () => { ${dyn.join(' ')} });` : ''} return _$$r; }`;
  const patch = patches.length ? `(_$$r, _$$v, _$$i) => { ${bindRow} let _$$t; ${patches.join(' ')} }` : '() => {}';
  const x = sigs.size ? `[${[...sigs].map(s => `() => ${s}()`).join(', ')}]` : 'null';
  const sel = selPatches.length ? `(_$$r) => { const ${rowParam} = _$$r.v${idxParam ? `, ${idxParam} = _$$r.i` : ''}; let _$$t; ${selPatches.join(' ')} }` : 'null';
  const ev = Object.keys(events).length ? `{ ${Object.entries(events).map(([k, v]) => `${JSON.stringify(k)}: [${v.join(', ')}]`).join(', ')} }` : 'null';
  const spec = `{ t: ${register(t)}, k: ${key}, c: ${create}, u: ${patch}, s: ${sel}, x: ${x}, e: ${ev}, ix: ${!!idxParam} }`;
  const specCode = hoisted.length ? `(() => { ${hoisted.join(' ')} return ${spec}; })()` : spec;
  return `${use('list')}(${parent}, ${marker || 'null'}, () => (${source(items)}), ${specCode});`;
}
