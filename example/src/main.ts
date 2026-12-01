import { html, signal, computed, each, when, mount } from 'hayate';

// ---- Counter: a component is a plain function that returns DOM ----
const Counter = (start = 0) => {
  const count = signal(start);
  const double = computed(() => count() * 2);
  return html`
    <section>
      <h2>Counter</h2>
      <button @click=${() => count.update(n => n - 1)}>-</button>
      <output>${count}</output>
      <button @click=${() => count.update(n => n + 1)}>+</button>
      <p>double: ${double}</p>
    </section>
  `;
};

// ---- Todo: keyed list with each(), per-row signals for fine-grained updates ----
interface Todo {
  id: number;
  title: string;
  done: ReturnType<typeof signal<boolean>>;
}

const Todos = () => {
  let nextId = 1;
  const todos = signal<Todo[]>([]);
  const text = signal('');
  const remaining = computed(() => todos().filter(t => !t.done()).length);

  const add = (e: Event) => {
    e.preventDefault();
    const title = text().trim();
    if (!title) return;
    todos.update(list => [...list, { id: nextId++, title, done: signal(false) }]);
    text.set('');
  };
  const remove = (id: number) => todos.update(list => list.filter(t => t.id !== id));

  return html`
    <section>
      <h2>Todos</h2>
      <form @submit=${add}>
        <input
          placeholder="What needs doing?"
          .value=${text}
          @input=${(e: Event) => text.set((e.target as HTMLInputElement).value)}
        />
        <button ?disabled=${() => !text().trim()}>Add</button>
      </form>
      <ul>
        ${each(todos, t => t.id, t => html`
          <li class=${() => (t.done() ? 'done' : null)}>
            <label>
              <input type="checkbox" .checked=${t.done} @change=${() => t.done.update(d => !d)} />
              ${t.title}
            </label>
            <button @click=${() => remove(t.id)} aria-label="Remove">x</button>
          </li>
        `)}
      </ul>
      ${when(
        () => todos().length > 0,
        () => html`<p>${remaining} remaining</p>`,
        () => html`<p>Nothing to do.</p>`
      )}
    </section>
  `;
};

const App = () => html`
  <main>
    <h1>hayate</h1>
    <div>${Counter(1)}</div>
    <div>${Todos()}</div>
  </main>
`;

mount(App, document.getElementById('app')!);
