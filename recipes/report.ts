// The part of admin-app.ts that is loaded on demand. Imports of a heavy library (charts, an editor) go in a file
// like this one, never in the file that calls lazy(). How to wrap such a library: widget.ts.
import { html, signal, onCleanup } from '@hidemikimura/vanji';

export const Report = (title: string) => {
  const seconds = signal(0);
  const timer = setInterval(() => seconds.update(n => n + 1), 1000);
  onCleanup(() => clearInterval(timer)); // works as in every component
  return html`<section><h2>${title} report</h2><p>open for ${seconds()} s</p></section>`;
};
