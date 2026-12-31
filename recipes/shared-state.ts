// State used by several components. Shows: module-level signals, props that change passed as getters.
// (In an app the first part is its own file, src/cart.ts.)
import { html, signal, computed } from '@hidemikimura/vanji';

type CartItem = { id: number; name: string; quantity: number };
export const cart = signal<CartItem[]>([]);
export const cartCount = computed(() => cart().reduce((sum, item) => sum + item.quantity, 0));
export const addToCart = (id: number, name: string) =>
  cart.update(l =>
    l.some(i => i.id === id)
      ? l.map(i => (i.id === id ? { ...i, quantity: i.quantity + 1 } : i))
      : [...l, { id, name, quantity: 1 }]
  );

/** `title` can change, so it is a getter: pass a signal, a computed or () => value. */
export const Header = (title: () => string) => html`<header><h1>${title()}</h1><span>Cart: ${cartCount()}</span></header>`;

/** `product` never changes for this card, so a plain value is enough. */
export const ProductCard = (product: { id: number; name: string }) =>
  html`<article><h2>${product.name}</h2><button @click=${() => addToCart(product.id, product.name)}>Add</button></article>`;
