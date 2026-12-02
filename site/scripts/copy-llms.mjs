// Serve the package's llms.txt from the site root (https://hidemikimura.github.io/vanji/llms.txt).
// public/ only holds generated files, so it may not exist in a fresh checkout.
import { copyFileSync, mkdirSync } from 'node:fs';
const publicDir = new URL('../public/', import.meta.url);
mkdirSync(publicDir, { recursive: true });
copyFileSync(new URL('../../llms.txt', import.meta.url), new URL('llms.txt', publicDir));
