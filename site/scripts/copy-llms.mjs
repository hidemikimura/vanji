// Serve the package's llms.txt and the files it links to (llms/, recipes/) from the site root
// (https://hidemikimura.github.io/vanji/llms.txt).
// public/ only holds generated files, so it may not exist in a fresh checkout.
import { cpSync, mkdirSync, rmSync } from 'node:fs';
const publicDir = new URL('../public/', import.meta.url);
mkdirSync(publicDir, { recursive: true });
for (const name of ['llms.txt', 'llms', 'recipes']) {
  rmSync(new URL(name, publicDir), { recursive: true, force: true });
  cpSync(new URL(`../../${name}`, import.meta.url), new URL(name, publicDir), { recursive: true });
}
