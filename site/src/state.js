import { signal, effect } from '@hidemikimura/vanji';

// --- language: English by default, Japanese when the browser prefers it; remembered per visitor ---
const stored = (() => {
  try {
    return localStorage.getItem('vanji-lang');
  } catch {
    return null;
  }
})();
export const lang = signal(stored === 'ja' || stored === 'en' ? stored : navigator.language.startsWith('ja') ? 'ja' : 'en');
effect(() => {
  const l = lang();
  document.documentElement.lang = l;
  try {
    localStorage.setItem('vanji-lang', l);
  } catch {
    // private mode: the choice just is not remembered
  }
});

/** Pick the text for the current language: t({ en: '…', ja: '…' }). Call it inside a hole. */
export const t = s => s[lang()];

// --- page: the part of the hash after "#/" (#/guide, #/demos …) ---
export const PAGES = ['home', 'guide', 'benchmarks', 'demos', 'ai'];
const fromHash = () => {
  const p = location.hash.replace(/^#\/?/, '').split('#')[0];
  return PAGES.includes(p) ? p : 'home';
};
export const page = signal(fromHash());
addEventListener('hashchange', () => {
  page.set(fromHash());
  scrollTo(0, 0);
});
