import { defineConfig } from 'vite';
import vanji from '@hidemikimura/vanji/vite';

// GitHub Pages serves the site from https://hidemikimura.github.io/vanji/
export default defineConfig({
  base: '/vanji/',
  plugins: [vanji()],
});
