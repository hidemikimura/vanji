// A table with sorting and a selected row.
// Shows: sorting a copy, and `selected() === row.id`, which touches only the old and the new row.
import { html, signal, computed, each } from '@hidemikimura/vanji';

export type Score = { id: number; name: string; score: number };

export const ScoreTable = (rows: () => Score[]) => {
  const selected = signal<number | null>(null);
  const sortKey = signal<'name' | 'score'>('name');
  const sorted = computed(() => {
    const k = sortKey();
    return [...rows()].sort((a, b) => (a[k] < b[k] ? -1 : a[k] > b[k] ? 1 : 0));
  });
  return html`<table>
    <thead><tr>
      <th><button @click=${() => sortKey.set('name')}>Name</button></th>
      <th><button @click=${() => sortKey.set('score')}>Score</button></th>
    </tr></thead>
    <tbody>${each(sorted(), r => html`
      <tr class=${selected() === r.id ? 'selected' : ''} @click=${() => selected.set(r.id)}>
        <td>${r.name}</td><td>${r.score}</td>
      </tr>`, { key: 'id' })}</tbody>
  </table>`;
};
