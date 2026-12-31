// A list with a filter, saved in localStorage.
// Shows: immutable updates, computed for derived lists, an effect for a side effect, each().
import { html, signal, computed, effect, each, when } from '@hidemikimura/vanji';

type Todo = { id: number; title: string; done: boolean };
type Filter = 'all' | 'active' | 'done';

export const TodoApp = () => {
  const saved = JSON.parse(localStorage.getItem('todos') ?? '[]') as Todo[];
  const todos = signal<Todo[]>(saved);
  const filter = signal<Filter>('all');
  const text = signal('');
  let nextId = Math.max(0, ...saved.map(t => t.id)) + 1;

  const visible = computed(() => {
    const f = filter();
    return todos().filter(t => (f === 'all' ? true : f === 'done' ? t.done : !t.done));
  });
  const left = computed(() => todos().filter(t => !t.done).length);

  effect(() => localStorage.setItem('todos', JSON.stringify(todos())));

  const add = (e: Event) => {
    e.preventDefault();
    const title = text().trim();
    if (!title) return;
    todos.update(l => [...l, { id: nextId++, title, done: false }]);
    text.set('');
  };
  const toggle = (id: number) => todos.update(l => l.map(t => (t.id === id ? { ...t, done: !t.done } : t)));
  const remove = (id: number) => todos.update(l => l.filter(t => t.id !== id));

  const FilterButton = (f: Filter) =>
    html`<button aria-pressed=${String(filter() === f)} @click=${() => filter.set(f)}>${f}</button>`;

  return html`<section>
    <form @submit=${add}>
      <input aria-label="New todo" .value=${text()} @input=${(e: Event) => text.set((e.target as HTMLInputElement).value)} />
    </form>
    <ul>${each(visible(), t => html`
      <li class=${t.done ? 'done' : ''}>
        <input type="checkbox" .checked=${t.done} @change=${() => toggle(t.id)} />
        <span>${t.title}</span>
        <button @click=${() => remove(t.id)}>×</button>
      </li>`, { key: 'id' })}</ul>
    <footer>
      <span>${left()} left</span>
      ${FilterButton('all')} ${FilterButton('active')} ${FilterButton('done')}
      ${when(todos().length === 0, html`<p>Nothing to do.</p>`)}
    </footer>
  </section>`;
};
