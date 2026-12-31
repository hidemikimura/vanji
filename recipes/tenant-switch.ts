// Switching the tenant (or project, account, page) resets everything on the screen.
// Shows: old data, selection and unsaved edits dropped together, and responses for the old tenant ignored.
//
// This only resets what the browser shows. It is NOT access control: the server must check on every
// request that the signed-in user may use the tenant id it is given, and must keep tenants' data apart.
import { html, signal, each, when, onCleanup } from '@hidemikimura/vanji';

export type Tenant = { id: string; name: string };
export type Member = { id: number; name: string };
export type Api = {
  listMembers(tenantId: string, abort: AbortSignal): Promise<Member[]>;
  renameMember(tenantId: string, id: number, name: string, abort: AbortSignal): Promise<void>;
};

type Load = 'loading' | 'ready' | 'failed';
type Edit = { id: number; name: string };

export const TenantApp = (tenants: Tenant[], api: Api) => {
  const tenantId = signal(tenants[0].id);
  // The point of this example: TenantScreen gets tenantId() - the VALUE. The hole creates the component again
  // whenever the id changes and disposes the old one, so there is no list of signals to remember to reset.
  return html`<main>
    <select aria-label="Tenant" .value=${tenantId()} @change=${(e: Event) => tenantId.set((e.target as HTMLSelectElement).value)}>
      ${each(tenants, t => html`<option value=${t.id}>${t.name}</option>`, { key: 'id' })}
    </select>
    ${TenantScreen(tenantId(), api)}
  </main>`;
};

/** Everything that belongs to one tenant lives in here. State kept in a module would survive the switch. */
const TenantScreen = (tenantId: string, api: Api) => {
  const members = signal<Member[]>([]);
  const load = signal<Load>('loading');
  const selectedId = signal<number | null>(null);
  const edit = signal<Edit | null>(null);
  const saving = signal(false);
  const error = signal('');

  const controller = new AbortController();
  const gone = controller.signal;
  onCleanup(() => controller.abort());

  const fetchMembers = async () => {
    try {
      const list = await api.listMembers(tenantId, gone);
      if (gone.aborted) return;
      members.set(list);
      load.set('ready');
    } catch {
      if (!gone.aborted) load.set('failed');
    }
  };
  void fetchMembers();

  const startEdit = (m: Member) => {
    error.set('');
    edit.set({ id: m.id, name: m.name });
  };

  const save = async (e: Event) => {
    e.preventDefault();
    const current = edit();
    if (!current || saving()) return;
    saving.set(true);
    error.set('');
    try {
      await api.renameMember(tenantId, current.id, current.name, gone);
      if (gone.aborted) return;
      members.update(l => l.map(m => (m.id === current.id ? { ...m, name: current.name } : m)));
      edit.set(null);
    } catch {
      if (!gone.aborted) error.set('Could not save'); // `edit` still holds what was typed
    } finally {
      if (!gone.aborted) saving.set(false);
    }
  };

  return html`<section>
    ${when(load() === 'loading', html`<p role="status">Loading…</p>`)}
    ${when(load() === 'failed', html`<p role="alert">Could not load the members</p>`)}
    ${when(load() === 'ready' && !members().length, html`<p role="status">No members</p>`)}
    <ul>${each(members(), m => html`
      <li class=${selectedId() === m.id ? 'selected' : ''}>
        <button class="select" @click=${() => selectedId.set(m.id)}>${m.name}</button>
        <button class="edit" ?disabled=${saving()} @click=${() => startEdit(m)}>Edit</button>
      </li>`, { key: 'id' })}</ul>
    ${when(edit(), html`<form @submit=${save}>
      <input aria-label="Name" .value=${edit()?.name ?? ''} ?readonly=${saving()}
        @input=${(e: Event) => edit.update(v => v && { ...v, name: (e.target as HTMLInputElement).value })} />
      <button ?disabled=${saving()}>Save</button>
    </form>`)}
    ${when(error(), html`<p role="alert">${error()}</p>`)}
  </section>`;
};
