// Search that fetches again when the query changes.
// Shows: loading / success / empty / error, cancelling the previous request, ignoring late responses,
// retry, and stopping everything when the component is removed.
import { html, signal, effect, each } from '@hidemikimura/vanji';

export type Item = { id: number; title: string };
/** Your API call. Pass `abort` on to fetch(url, { signal: abort }) and throw when the response is not ok. */
export type SearchItems = (query: string, abort: AbortSignal) => Promise<Item[]>;

type State =
  | { status: 'loading' }
  | { status: 'success'; items: Item[] }
  | { status: 'error'; message: string };

export const Search = (searchItems: SearchItems) => {
  const query = signal('');
  const attempt = signal(0); // changed by "Retry": the effect below reads it, so it runs again
  const state = signal<State>({ status: 'loading' });

  const load = async (q: string, abort: AbortSignal) => {
    state.set({ status: 'loading' });
    try {
      const items = await searchItems(q, abort);
      // Check after EVERY await: not all APIs stop when aborted, and a late answer must not win.
      if (!abort.aborted) state.set({ status: 'success', items });
    } catch (e) {
      if (!abort.aborted) state.set({ status: 'error', message: e instanceof Error ? e.message : 'Search failed' });
    }
  };

  // The effect itself is synchronous. It reads what the request depends on, starts it, and returns the
  // cleanup, which runs before the next run and when the component is removed.
  effect(() => {
    attempt();
    const controller = new AbortController();
    void load(query().trim(), controller.signal);
    return () => controller.abort();
  });

  // A lower-case helper called in a hole is tracked: it runs again when state changes.
  const results = () => {
    const s = state();
    if (s.status === 'loading') return html`<p role="status">Loading…</p>`;
    if (s.status === 'error')
      return html`<p role="alert">${s.message} <button @click=${() => attempt.update(n => n + 1)}>Retry</button></p>`;
    if (!s.items.length) return html`<p role="status">No results</p>`;
    return html`<ul>${each(s.items, item => html`<li>${item.title}</li>`, { key: 'id' })}</ul>`;
  };

  return html`<section>
    <input type="search" aria-label="Search" .value=${query()}
      @input=${(e: Event) => query.set((e.target as HTMLInputElement).value)} />
    ${results()}
  </section>`;
};
