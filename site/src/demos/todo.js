import { html, signal, computed, each, when } from '@hidemikimura/vanji';

export const Todo = () => {
  let nextId = 3;
  const todos = signal([
    { id: 1, title: 'Read the guide', done: true },
    { id: 2, title: 'Build something small', done: false },
  ]);
  const text = signal('');
  const left = computed(() => todos().filter(t => !t.done).length);

  const add = e => {
    e.preventDefault();
    const title = text().trim();
    if (!title) return;
    todos.update(l => [...l, { id: nextId++, title, done: false }]);
    text.set('');
  };
  const toggle = id => todos.update(l => l.map(t => (t.id === id ? { ...t, done: !t.done } : t)));
  const remove = id => todos.update(l => l.filter(t => t.id !== id));

  return html`<div class="todo">
    <form @submit=${add}>
      <input placeholder="What needs doing?" .value=${text()} @input=${e => text.set(e.target.value)} />
      <button ?disabled=${!text().trim()}>Add</button>
    </form>
    <ul>${each(todos(), t => html`
      <li class=${t.done ? 'done' : ''}>
        <label><input type="checkbox" .checked=${t.done} @change=${() => toggle(t.id)} /> ${t.title}</label>
        <button class="remove" @click=${() => remove(t.id)} aria-label="Remove">×</button>
      </li>`, { key: 'id' })}</ul>
    <p>${when(todos().length > 0, html`<span>${left()} left</span>`, 'Nothing to do.')}</p>
  </div>`;
};
