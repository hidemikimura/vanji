// A form that saves to a server.
// Shows: no double submit, the input kept when saving fails, and a response that arrives after the form
// was removed being ignored.
import { html, signal, onCleanup } from '@hidemikimura/vanji';

export type Profile = { name: string; email: string };
/** Your API call. Throw when the response is not ok. */
export type SaveProfile = (profile: Profile, abort: AbortSignal) => Promise<void>;

type Status = { kind: 'idle' | 'saving' | 'saved' } | { kind: 'failed'; message: string };

export const ProfileForm = (initial: Profile, save: SaveProfile) => {
  // The form owns a copy of what is typed. Nothing below writes it, so a failed save cannot lose it.
  const name = signal(initial.name);
  const email = signal(initial.email);
  const status = signal<Status>({ kind: 'idle' });

  const controller = new AbortController();
  // Aborting stops waiting; the server may still have saved. Check there if a write must happen only once.
  onCleanup(() => controller.abort());

  const submit = async (e: Event) => {
    e.preventDefault();
    if (status().kind === 'saving') return; // the disabled button alone does not stop a second submit event
    status.set({ kind: 'saving' });
    try {
      await save({ name: name(), email: email() }, controller.signal);
      if (!controller.signal.aborted) status.set({ kind: 'saved' });
    } catch (err) {
      if (!controller.signal.aborted) status.set({ kind: 'failed', message: err instanceof Error ? err.message : 'Could not save' });
    }
  };

  // The fields are locked while saving, so "Saved" always describes what is on screen.
  const saving = () => status().kind === 'saving';
  const edit = (field: typeof name) => (e: Event) => {
    field.set((e.target as HTMLInputElement).value);
    if (!saving()) status.set({ kind: 'idle' }); // clears "Saved" or the error, never the running save
  };
  const message = () => {
    const s = status();
    if (s.kind === 'failed') return html`<p role="alert">${s.message}</p>`;
    return s.kind === 'saved' ? html`<p role="status">Saved</p>` : null;
  };

  return html`<form @submit=${submit}>
    <label>Name <input name="name" .value=${name()} ?readonly=${saving()} @input=${edit(name)} /></label>
    <label>Email <input name="email" type="email" .value=${email()} ?readonly=${saving()} @input=${edit(email)} /></label>
    <button ?disabled=${saving()}>${saving() ? 'Saving…' : 'Save'}</button>
    ${message()}
  </form>`;
};
