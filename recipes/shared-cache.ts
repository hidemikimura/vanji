// Two parts of a screen that need the same data, going back to a page that was already loaded, and saving.
// Shows: one request shared by several components, kept answers, what to invalidate after a save, and the cache
// of a tenant ending with its screen - so nothing of one tenant can appear under another.
//
// The cache only saves requests. Who may see which tenant is decided by the server on every request.
import { html, signal, each, when, onCleanup } from '@hidemikimura/vanji';
import { resourceCache, context, provide, inject, type ResourceCache } from '@hidemikimura/vanji/app';

export type Member = { id: number; name: string };
export type Page = { total: number; members: Member[] };
/** Throw when the response is not ok; pass `abort` to fetch. */
export type Api = {
  listMembers(tenant: string, page: number, abort: AbortSignal): Promise<Page>;
  renameMember(tenant: string, id: number, name: string, abort: AbortSignal): Promise<void>;
};

type PageKey = { page: number };
type Session = { members: ResourceCache<PageKey, Page>; rename(id: number, name: string, abort: AbortSignal): Promise<void> };
const SessionContext = context<Session>('Session');

export const MembersApp = (tenants: string[], api: Api) => {
  const tenant = signal(tenants[0]);
  // TenantScreen gets the VALUE: another tenant is another component, with a cache of its own.
  return html`<main>
    <select aria-label="Tenant" .value=${tenant()} @change=${(e: Event) => tenant.set((e.target as HTMLSelectElement).value)}>
      ${each(tenants, t => html`<option value=${t}>${t}</option>`)}
    </select>
    ${TenantScreen(tenant(), api)}
  </main>`;
};

const TenantScreen = (tenant: string, api: Api) => {
  // Created here, not in a module: when this component goes, requests are cancelled and all answers are dropped.
  const members = resourceCache(({ page }: PageKey, abort) => api.listMembers(tenant, page, abort), { maxAge: 60_000 });
  const session: Session = {
    members,
    // The save and what it makes out of date, in one place. Only after it succeeded; a rename can move a member to
    // another page, so all pages. Change `members` nowhere else.
    rename: async (id, name, abort) => {
      await api.renameMember(tenant, id, name, abort);
      members.invalidate();
    },
  };
  return html`<section>${provide(SessionContext, session, () => html`<div>${Total()}${Members()}</div>`)}</section>`;
};

/** Asks for the first page as well: no second request, whichever of the two is created first. */
const Total = () => {
  const { members } = inject(SessionContext);
  const first = members.resource(() => ({ page: 1 }));
  return html`<p class="total">${first.data() ? `${first.data()!.total} members` : ''}</p>`;
};

const Members = () => {
  const { members, rename } = inject(SessionContext);
  const page = signal(1);
  const list = members.resource(() => ({ page: page() }));
  const failed = signal('');
  const saving = signal(false);
  const controller = new AbortController();
  onCleanup(() => controller.abort());

  const save = async (id: number, name: string) => {
    if (saving()) return;
    saving.set(true);
    failed.set('');
    try {
      await rename(id, name, controller.signal);
    } catch {
      if (!controller.signal.aborted) failed.set('Could not save');
    } finally {
      if (!controller.signal.aborted) saving.set(false);
    }
  };

  return html`<div>
    ${when(list.status() === 'loading', html`<p role="status">Loading…</p>`)}
    ${when(list.status() === 'error', html`<p role="alert">Could not load <button @click=${list.refetch}>Retry</button></p>`)}
    ${when(failed(), html`<p role="alert">${failed()}</p>`)}
    <ul aria-busy=${String(list.status() === 'refreshing')}>${each(list.data()?.members ?? [], m => html`
      <li><input aria-label="Name" .value=${m.name} ?disabled=${saving()} @change=${(e: Event) => save(m.id, (e.target as HTMLInputElement).value)} /></li>`, { key: 'id' })}</ul>
    <button class="previous" ?disabled=${page() === 1} @click=${() => page.update(p => p - 1)}>Previous</button>
    <button class="next" @click=${() => page.update(p => p + 1)}>Next</button>
  </div>`;
};
