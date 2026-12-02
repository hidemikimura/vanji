import { html, signal, computed } from '@hidemikimura/vanji';

export const Counter = () => {
  const count = signal(0);
  const double = computed(() => count() * 2);
  return html`<div class="counter">
    <button @click=${() => count.update(n => n - 1)} aria-label="Decrease">−</button>
    <output>${count()}</output>
    <button @click=${() => count.update(n => n + 1)} aria-label="Increase">+</button>
    <span>× 2 = ${double()}</span>
  </div>`;
};
