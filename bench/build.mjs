// Build every implementation into dist/: Vite builds the five Vite-based pages, then thane's own CLI
// (it needs Bun; the `bun` devDependency provides it) builds thane/ and its page is copied to dist/thane.html.
import { build } from 'vite';
import { spawnSync } from 'node:child_process';
import { copyFileSync, readdirSync, rmSync } from 'node:fs';

await build({ logLevel: 'warn' });

const out = 'dist-thane';
const r = spawnSync('npx', ['bun', 'thane', 'build', '--prod', '--quiet', '--entry', './main.ts', '--out', `../${out}`, '--html', './index.html'], {
  cwd: 'thane',
  stdio: 'inherit',
});
if (r.status !== 0) {
  console.error(`thane build failed (exit ${r.status ?? r.signal}). Run \`npm install\` in bench/ first: it installs Bun.`);
  process.exit(1);
}
// thane writes index.html + main-<hash>.js; the page loads the script from the site root.
for (const f of readdirSync(out)) if (f.endsWith('.js')) copyFileSync(`${out}/${f}`, `dist/${f}`);
copyFileSync(`${out}/index.html`, 'dist/thane.html');
rmSync(out, { recursive: true });
console.log('built dist/ (vanilla, hayate, lit, solid, svelte, thane)');
