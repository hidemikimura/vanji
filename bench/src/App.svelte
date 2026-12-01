<script>
  import { flushSync } from 'svelte';
  import { label, newId, install } from './common.js';

  let rows = $state.raw([]);
  let selected = $state.raw(0);

  class Item {
    id = newId();
    label = $state.raw(label());
  }
  const build = n => Array.from({ length: n }, () => new Item());

  // Svelte batches updates in a microtask; flushSync makes each operation synchronous like the others.
  install({
    run: n => flushSync(() => { rows = build(n); }),
    add: n => flushSync(() => { rows = rows.concat(build(n)); }),
    update: () => flushSync(() => { for (let i = 0; i < rows.length; i += 10) rows[i].label += ' !!!'; }),
    select: i => flushSync(() => { selected = rows[i].id; }),
    swap: () => flushSync(() => { const c = rows.slice(); [c[1], c[998]] = [c[998], c[1]]; rows = c; }),
    remove: i => flushSync(() => { rows = rows.filter((_, k) => k !== i); }),
    clear: () => flushSync(() => { rows = []; }),
  });
</script>

<table>
  <tbody>
    {#each rows as r (r.id)}
      <tr class={selected === r.id ? 'danger' : ''}>
        <td class="col-md-1">{r.id}</td>
        <td class="col-md-4"><a onclick={() => (selected = r.id)}>{r.label}</a></td>
        <td class="col-md-1"><a onclick={() => (rows = rows.filter(x => x !== r))}>x</a></td>
        <td class="col-md-6"></td>
      </tr>
    {/each}
  </tbody>
</table>
