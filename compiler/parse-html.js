// Strict, small HTML parser for html`` templates (build time only).
// Holes are encoded in the source string as \u0001<index>\u0002.

export const HO = '\u0001';
export const HC = '\u0002';
const HOLE_RE = /\u0001(\d+)\u0002/g;

const VOID = new Set('area base br col embed hr img input link meta source track wbr'.split(' '));
const RAW = new Set('script style textarea title'.split(' '));
const KEEP_WS = new Set('pre textarea'.split(' '));
const CLOSES_P = new Set(
  ('address article aside blockquote details div dl fieldset figcaption figure footer form h1 h2 h3 h4 h5 h6 ' +
    'header hgroup hr main menu nav ol p pre section table ul').split(' ')
);
const P_SCOPE = new Set('button td th caption table object svg foreignobject template'.split(' '));
const TABLE_KIDS = new Set('caption colgroup thead tbody tfoot script style template'.split(' '));
const SVG_ONLY = new Set(
  ('circle clipPath defs desc ellipse filter foreignObject g image line linearGradient marker mask metadata ' +
    'path pattern polygon polyline radialGradient rect stop symbol text textPath tspan use animate ' +
    'animateMotion animateTransform set').split(' ')
);

export const isSvgOnly = tag => SVG_ONLY.has(tag) || /^fe[A-Z]/.test(tag);

export class TemplateError extends Error {
  constructor(message, hint) {
    super(message);
    this.hint = hint;
  }
}

const fail = (message, hint) => {
  throw new TemplateError(message, hint);
};

// "a\u00010\u0002b" -> ['a', {hole: 0}, 'b']
const splitHoles = s => {
  const parts = [];
  let last = 0, m;
  HOLE_RE.lastIndex = 0;
  while ((m = HOLE_RE.exec(s))) {
    if (m.index > last) parts.push(s.slice(last, m.index));
    parts.push({ hole: +m[1] });
    last = m.index + m[0].length;
  }
  if (last < s.length) parts.push(s.slice(last));
  return parts;
};

const show = s => s.replace(HOLE_RE, '${…}');

export function parseHTML(src) {
  const rootNode = { type: 'root', tag: '#root', children: [] };
  const stack = [rootNode];
  let i = 0;
  const top = () => stack[stack.length - 1];
  const near = () => `near: ${JSON.stringify(show(src.slice(Math.max(0, i - 20), i + 40)).trim())}`;
  const error = (msg, hint) => fail(`${msg} (${near()})`, hint);

  const pushText = raw => {
    for (const part of splitHoles(raw)) {
      const kids = top().children;
      if (typeof part === 'string') {
        const last = kids[kids.length - 1];
        if (last && last.type === 'text') last.value += part;
        else kids.push({ type: 'text', value: part });
      } else kids.push({ type: 'hole', index: part.hole });
    }
  };

  const checkNesting = lower => {
    const ptag = top().tag.toLowerCase();
    if (lower === 'html' || lower === 'head' || lower === 'body')
      error(`<${lower}> cannot be used inside a template`, 'Render into document.body with mount() instead.');
    if (ptag === 'table' && !TABLE_KIDS.has(lower))
      error(
        `<${lower}> cannot be a direct child of <table>`,
        'Wrap rows in <tbody> (browsers insert it implicitly, which breaks compiled templates).'
      );
    if ((ptag === 'tbody' || ptag === 'thead' || ptag === 'tfoot') && !/^(tr|template|script)$/.test(lower))
      error(`<${lower}> cannot be a direct child of <${ptag}>`, 'Only <tr> is allowed here.');
    if (ptag === 'tr' && !/^(td|th|template|script)$/.test(lower))
      error(`<${lower}> cannot be a direct child of <tr>`, 'Only <td> / <th> are allowed here.');
    for (let s = stack.length - 1; s > 0; s--) {
      const t = stack[s].tag.toLowerCase();
      if (t === lower && (lower === 'a' || lower === 'button' || lower === 'form'))
        error(
          `<${lower}> cannot be nested inside another <${lower}>`,
          'Browsers re-parent this markup; restructure the template.'
        );
      if (t === 'p' && CLOSES_P.has(lower))
        error(
          `<${lower}> cannot be inside <p>`,
          'Browsers close the <p> automatically here. Use <div> instead of <p> as the container.'
        );
      if (P_SCOPE.has(t)) break;
    }
  };

  while (i < src.length) {
    if (src.startsWith('<!--', i)) {
      const end = src.indexOf('-->', i + 4);
      if (end < 0) error('Unclosed HTML comment');
      i = end + 3;
      continue;
    }
    if (src[i] === '<' && src[i + 1] === '/') {
      const m = /<\/([^\s>]*)\s*>/y;
      m.lastIndex = i;
      const r = m.exec(src);
      if (!r) error('Malformed closing tag');
      const name = r[1];
      const open = top();
      if (open.type === 'root') error(`Unexpected closing tag </${show(name)}>`);
      if (open.tag.toLowerCase() !== name.toLowerCase())
        error(
          `</${show(name)}> does not match <${open.tag}>`,
          `Close <${open.tag}> explicitly. Every non-void element needs a closing tag (or write <${open.tag} />).`
        );
      stack.pop();
      i += r[0].length;
      continue;
    }
    if (src[i] === '<' && src[i + 1] === HO)
      error(
        'Dynamic tag names are not supported',
        'Choose between templates in JS instead: ${cond ? html`<a>…</a>` : html`<b>…</b>`}'
      );
    if (src[i] === '<' && src[i + 1] === '!') error('<!…> declarations are not supported in templates');
    if (src[i] === '<' && /[a-zA-Z]/.test(src[i + 1] || '')) {
      const nameRe = /<([a-zA-Z][^\s/>\u0001]*)/y;
      nameRe.lastIndex = i;
      const tag = nameRe.exec(src)[1];
      const lower = tag.toLowerCase();
      checkNesting(lower);
      i += tag.length + 1;
      const el = { type: 'el', tag, attrs: [], children: [] };
      let selfClose = false;
      for (;;) {
        while (/\s/.test(src[i] || '')) i++;
        if (i >= src.length) error(`<${tag}> tag is not terminated`);
        if (src[i] === '>') {
          i++;
          break;
        }
        if (src[i] === '/') {
          if (src[i + 1] === '>') {
            selfClose = true;
            i += 2;
            break;
          }
          i++;
          continue;
        }
        if (src[i] === HO)
          error('A hole cannot be used as an attribute name or spread', 'Write each attribute explicitly: name=${value}');
        const attrRe = /[^\s=>/\u0001]+/y;
        attrRe.lastIndex = i;
        const am = attrRe.exec(src);
        if (!am) error('Malformed attribute');
        const name = am[0];
        i += name.length;
        if (src[i] === HO) error('A hole cannot be part of an attribute name');
        let j = i;
        while (/\s/.test(src[j] || '')) j++;
        let parts = null;
        if (src[j] === '=') {
          j++;
          while (/\s/.test(src[j] || '')) j++;
          let value;
          const q = src[j];
          if (q === '"' || q === "'") {
            const end = src.indexOf(q, j + 1);
            if (end < 0) error(`Unclosed quote in attribute "${name}"`);
            value = src.slice(j + 1, end);
            j = end + 1;
          } else {
            const vr = /[^\s>]+/y;
            vr.lastIndex = j;
            const vm = vr.exec(src);
            if (!vm) error(`Attribute "${name}" has no value`);
            value = vm[0];
            if (value.endsWith('/') && src[j + value.length] === '>') value = value.slice(0, -1);
            j += value.length;
          }
          parts = splitHoles(value);
          i = j;
        }
        el.attrs.push({ name, parts });
      }
      top().children.push(el);
      if (selfClose || VOID.has(lower)) continue;
      if (RAW.has(lower)) {
        const closeRe = new RegExp(`</${lower}\\s*>`, 'ig');
        closeRe.lastIndex = i;
        const cm = closeRe.exec(src);
        if (!cm) error(`<${tag}> is not closed`);
        const text = src.slice(i, cm.index);
        if (text.includes(HO))
          error(
            `Holes are not supported inside <${tag}>`,
            lower === 'textarea' ? 'Bind the property instead: <textarea .value=${text}></textarea>' : undefined
          );
        if (text) el.children.push({ type: 'text', value: text });
        i = cm.index + cm[0].length;
        continue;
      }
      stack.push(el);
      continue;
    }
    // text up to the next thing that starts a tag
    let end = i + 1;
    while (end < src.length && !(src[end] === '<' && /[a-zA-Z/!\u0001]/.test(src[end + 1] || ''))) end++;
    const text = src.slice(i, end);
    const ptag = top().tag.toLowerCase();
    if (/^(table|tbody|thead|tfoot|tr)$/.test(ptag) && text.replace(HOLE_RE, '').trim())
      error(`Text cannot be a direct child of <${ptag}>`, 'Put the text inside a <td>.');
    pushText(text);
    i = end;
  }
  if (stack.length > 1) {
    i = src.length;
    error(`<${top().tag}> is not closed`, `Add </${top().tag}>. Every non-void element needs a closing tag.`);
  }
  normalize(rootNode, false);
  return rootNode;
}

// Whitespace: a run containing a newline is removed next to a tag / template edge,
// and becomes a single space anywhere else. <pre> and <textarea> are left untouched.
function normalize(parent, keep) {
  const kids = parent.children;
  const raw = parent.type === 'el' && RAW.has(parent.tag.toLowerCase());
  const out = [];
  for (let k = 0; k < kids.length; k++) {
    const n = kids[k];
    if (n.type === 'text' && !keep && !raw) {
      const prevHole = kids[k - 1] && kids[k - 1].type === 'hole';
      const nextHole = kids[k + 1] && kids[k + 1].type === 'hole';
      let v = n.value;
      if (/^\s*$/.test(v)) {
        if (v.includes('\n')) v = prevHole && nextHole ? ' ' : '';
      } else {
        v = v
          .replace(/^\s*\n\s*/, prevHole ? ' ' : '')
          .replace(/\s*\n\s*$/, nextHole ? ' ' : '')
          .replace(/\s*\n\s*/g, ' ');
      }
      if (!v) continue;
      n.value = v;
    }
    if (n.type === 'el') normalize(n, keep || KEEP_WS.has(n.tag.toLowerCase()));
    out.push(n);
  }
  parent.children = out;
}

const escAttr = s => s.replace(/"/g, '&quot;');

/** Serialize the static part. Holes between siblings become `<!>` markers. */
export function serialize(node) {
  if (node.type === 'text') return node.value;
  if (node.type === 'hole') return '<!>';
  if (node.type === 'root') return node.children.map(serialize).join('');
  let s = `<${node.tag}`;
  for (const a of node.attrs) {
    if (a.dynamic) continue;
    s += ` ${a.name}`;
    if (a.parts) s += `="${escAttr(a.parts.join(''))}"`;
  }
  s += '>';
  const lower = node.tag.toLowerCase();
  if (VOID.has(lower)) return s;
  const kids = node.children;
  if (KEEP_WS.has(lower) && kids[0] && kids[0].type === 'text' && kids[0].value[0] === '\n') s += '\n';
  if (!(kids.length === 1 && kids[0].type === 'hole')) s += kids.map(serialize).join('');
  return `${s}</${node.tag}>`;
}
