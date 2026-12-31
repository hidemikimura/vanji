// A small admin screen for several tenants, with everything from '@hidemikimura/vanji/app'.
// Shows: context for the API client, tenant and permissions; a tenant switch that drops all old state; a list with
// search that keeps its rows while the same tenant is searched; a part that may fail; a report loaded on demand.
//
// Hiding a button is NOT access control. `tenantId` and `permissions` here only decide what the browser shows and
// can be changed by whoever runs it: the server must check both on every request.
import { html, signal, each, when } from '@hidemikimura/vanji';
import { context, provide, inject, resource, errorBoundary, lazy } from '@hidemikimura/vanji/app';

export type Tenant = { id: string; name: string };
export type Member = { id: number; name: string };
export type Permission = 'members.remove' | 'report.view';
export type Api = {
  listMembers(tenantId: string, query: string, abort: AbortSignal): Promise<Member[]>;
  removeMember(tenantId: string, id: number): Promise<void>;
};
type Session = { api: Api; tenantId: string; can: (p: Permission) => boolean };

const SessionContext = context<Session>('Session');
// In a file of its own, so the build makes it a separate chunk that is loaded when it is first shown.
const Report = lazy(() => import('./report').then(m => m.Report), {
  loading: () => html`<p role="status">Loading report…</p>`,
  // no `failed`: the error goes to the errorBoundary below, whose reset loads again
});

export const AdminApp = (tenants: Tenant[], api: Api, permissions: (tenantId: string) => Permission[], report: (e: unknown) => void) => {
  const tenantId = signal(tenants[0].id);
  const session = (id: string): Session => ({ api, tenantId: id, can: p => permissions(id).includes(p) });
  // tenantId() is read in this hole: another tenant means a new session AND a new Screen, nothing is carried over.
  return html`<main>
    <select aria-label="Tenant" .value=${tenantId()} @change=${(e: Event) => tenantId.set((e.target as HTMLSelectElement).value)}>
      ${each(tenants, t => html`<option value=${t.id}>${t.name}</option>`, { key: 'id' })}
    </select>
    ${provide(SessionContext, session(tenantId()), () => Screen(report))}
  </main>`;
};

const Screen = (report: (e: unknown) => void) => {
  const { can } = inject(SessionContext); // at the top of the component; event handlers use the result
  const showReport = signal(false);
  const options = {
    onError: report,
    fallback: (_: unknown, reset: () => void) => html`<p role="alert">This part failed <button @click=${reset}>Try again</button></p>`,
  };
  return html`<div>
    ${errorBoundary(() => Members(), options)}
    ${when(can('report.view'), html`<button class="report" @click=${() => showReport.update(v => !v)}>Report</button>`)}
    ${when(showReport(), html`<aside>${errorBoundary(() => Report('Members'), options)}</aside>`)}
  </div>`;
};

const Members = () => {
  const { api, tenantId, can } = inject(SessionContext);
  const query = signal('');
  const problem = signal('');
  const removing = signal<number | null>(null);
  const members = resource(query, (q, abort) => api.listMembers(tenantId, q, abort), {
    keepData: () => true, // rows stay while another QUERY loads; a tenant switch creates a new resource
  });

  const remove = async (id: number) => {
    if (removing() !== null) return;
    removing.set(id);
    problem.set('');
    try {
      await api.removeMember(tenantId, id);
      members.refetch(); // after a tenant switch this does nothing: the resource is gone
    } catch {
      problem.set('Could not remove');
    } finally {
      removing.set(null);
    }
  };

  return html`<section aria-busy=${members.status() === 'loading' || members.status() === 'refreshing'}>
    <input type="search" aria-label="Search" .value=${query()} @input=${(e: Event) => query.set((e.target as HTMLInputElement).value)} />
    ${when(members.status() === 'loading', html`<p role="status">Loading…</p>`)}
    ${when(members.status() === 'error', html`<p role="alert">Could not load <button @click=${members.refetch}>Retry</button></p>`)}
    ${when(members.status() === 'ready' && !members.data()?.length, html`<p role="status">No members</p>`)}
    <ul>${each(members.data() ?? [], m => html`<li>${m.name}
      ${when(can('members.remove'), html`<button ?disabled=${removing() !== null} @click=${() => remove(m.id)}>Remove</button>`)}
    </li>`, { key: 'id' })}</ul>
    ${when(problem(), html`<p role="alert">${problem()}</p>`)}
  </section>`;
};
