import { defineConfig } from 'vite';
import vanji from '@hidemikimura/vanji/vite';
import solid from 'vite-plugin-solid';
import { svelte } from '@sveltejs/vite-plugin-svelte';

export default defineConfig({
  plugins: [vanji({ include: /vanji\.js$/ }), solid({ include: /solid\.jsx$/ }), svelte()],
  build: {
    rollupOptions: { input: { vanji: 'vanji.html', lit: 'lit.html', solid: 'solid.html', svelte: 'svelte.html', vanilla: 'vanilla.html' } },
    modulePreload: false,
  },
  preview: { headers: { 'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Embedder-Policy': 'require-corp' } },
});
