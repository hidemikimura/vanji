import { html, signal } from '@hidemikimura/vanji';
import { t } from '../state.js';

/** A code block with a copy button. `code` is plain text (shown as text, never parsed as HTML). */
export const Code = (code, label = '') => {
  const copied = signal(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code.trim());
      copied.set(true);
      setTimeout(() => copied.set(false), 1500);
    } catch {
      // clipboard blocked: nothing to do, the text can still be selected
    }
  };
  return html`<figure class="code">
    <figcaption>
      <span>${label}</span>
      <button class="copy" @click=${copy}>${copied() ? t({ en: 'Copied', ja: 'コピーしました' }) : t({ en: 'Copy', ja: 'コピー' })}</button>
    </figcaption>
    <pre><code>${code.trim()}</code></pre>
  </figure>`;
};
