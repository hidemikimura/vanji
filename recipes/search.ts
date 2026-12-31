// Search that fetches again when the query changes.
// Shows: loading / success / empty / error and retry. resource() cancels the previous request, ignores late
// answers and stops everything when the component is removed.
import { html, signal, each } from '@hidemikimura/vanji';
import { resource } from '@hidemikimura/vanji/app';

export type Item = { id: number; title: string };
/** Your API call. Pass `abort` on to fetch(url, { signal: abort }) and throw when the response is not ok. */
export type SearchItems = (query: string, abort: AbortSignal) => Promise<Item[]>;

export const Search = (searchItems: SearchItems) => {
  const query = signal('');
  // Everything the request depends on is in the key (first function). The second one only uses the key.
  const items = resource(() => query().trim(), (q, abort) => searchItems(q, abort));

  // A lower-case helper called in a hole is tracked: it runs again when the resource changes.
  const results = () => {
    const found = items.data();
    if (items.status() === 'error') {
      const e = items.error();
      return html`<p role="alert">${e instanceof Error ? e.message : 'Search failed'} <button @click=${items.refetch}>Retry</button></p>`;
    }
    if (!found) return html`<p role="status">Loading…</p>`;
    if (!found.length) return html`<p role="status">No results</p>`;
    return html`<ul>${each(found, item => html`<li>${item.title}</li>`, { key: 'id' })}</ul>`;
  };

  return html`<section>
    <input type="search" aria-label="Search" .value=${query()}
      @input=${(e: Event) => query.set((e.target as HTMLInputElement).value)} />
    ${results()}
  </section>`;
};
