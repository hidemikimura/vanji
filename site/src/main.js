import { html, mount } from '@hidemikimura/vanji';
import { lang, page, t } from './state.js';
import { Home } from './pages/home.js';
import { Guide } from './pages/guide.js';
import { Benchmarks } from './pages/benchmarks.js';
import { Demos } from './pages/demos.js';
import { Ai } from './pages/ai.js';
import './style.css';

const REPO = 'https://github.com/hidemikimura/vanji';
const NPM = 'https://www.npmjs.com/package/@hidemikimura/vanji';

const NAV = [
  ['guide', { en: 'Guide', ja: 'ガイド' }],
  ['demos', { en: 'Demos', ja: 'デモ' }],
  ['benchmarks', { en: 'Benchmarks', ja: 'ベンチマーク' }],
  ['ai', { en: 'For AI', ja: 'AI 向け' }],
];

const Link = (id, label) =>
  html`<a href=${'#/' + id} class=${page() === id ? 'current' : ''} aria-current=${page() === id ? 'page' : null}>${t(label)}</a>`;

// A page is built when it is opened; switching language only rewrites the text holes (t() calls).
const PAGES = { home: Home, guide: Guide, benchmarks: Benchmarks, demos: Demos, ai: Ai };
const Page = id => PAGES[id]();

const App = () => html`
  <header class="top">
    <a class="mark" href="#/">vanji</a>
    <nav aria-label=${t({ en: 'Site', ja: 'サイト' })}>
      ${NAV.map(([id, label]) => Link(id, label))}
    </nav>
    <div class="lang" role="group" aria-label="Language">
      <button class=${lang() === 'en' ? 'on' : ''} aria-pressed=${lang() === 'en' ? 'true' : 'false'} @click=${() => lang.set('en')}>EN</button>
      <button class=${lang() === 'ja' ? 'on' : ''} aria-pressed=${lang() === 'ja' ? 'true' : 'false'} @click=${() => lang.set('ja')}>日本語</button>
    </div>
  </header>
  <main>${Page(page())}</main>
  <footer class="bottom">
    <p>
      ${t({ en: 'MIT licensed. This site is built with vanji.', ja: 'MIT ライセンス。このサイトは vanji で作っています。' })}
      <a href=${REPO}>GitHub</a> <a href=${NPM}>npm</a>
    </p>
  </footer>`;

mount(App, document.getElementById('app'));
