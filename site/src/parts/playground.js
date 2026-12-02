import { html, signal, onMount } from '@hidemikimura/vanji';
import { t } from '../state.js';

const START = `import { html, signal } from '@hidemikimura/vanji';

const count = signal(0);

export const Counter = () => html\`
  <button @click=\${() => count.update(n => n + 1)}>
    Clicked \${count()} times
  </button>\`;`;

// Put one statement per line so the generated code can be read (a small scanner that skips strings).
const tidy = code => {
  let out = '', quote = null, depth = 0;
  for (let i = 0; i < code.length; i++) {
    const ch = code[i];
    out += ch;
    if (quote) {
      if (ch === '\\') out += code[++i] ?? '';
      else if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'" || ch === '`') quote = ch;
    else if (ch === '{') depth++;
    else if (ch === '}') depth--;
    else if (ch === ';' && code[i + 1] === ' ') {
      out += '\n' + '  '.repeat(Math.max(0, depth));
      i++;
    }
  }
  return out;
};

/** Type a template on the left, see the DOM code vanji generates on the right (compiled in the browser). */
export const Playground = () => {
  const source = signal(START);
  const output = signal('');
  const error = signal('');
  let compile = null;

  const run = () => {
    if (!compile) return;
    try {
      const out = compile(source(), { id: 'playground.js', sourceMap: false });
      output.set(out ? tidy(out.code) : '// no html`` template in this module');
      error.set('');
    } catch (e) {
      error.set(e instanceof Error ? e.message : String(e));
    }
  };
  let timer = 0;
  const edit = e => {
    source.set(e.target.value);
    clearTimeout(timer);
    timer = setTimeout(run, 150);
  };

  onMount(async () => {
    ({ compile } = await import('@hidemikimura/vanji/compiler'));
    run();
  });

  return html`<div class="playground">
    <label class="pane">
      <span class="pane-title">${t({ en: 'You write', ja: '書くコード' })}</span>
      <textarea spellcheck="false" .value=${source()} @input=${edit}></textarea>
    </label>
    <div class="pane">
      <span class="pane-title">${t({ en: 'vanji compiles it to', ja: 'vanji が生成するコード' })}</span>
      <pre class=${error() ? 'out error' : 'out'} aria-live="polite"><code>${error() || output() || '…'}</code></pre>
    </div>
  </div>`;
};
