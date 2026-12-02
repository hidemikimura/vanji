import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { readFileSync } from 'node:fs';
import vanji from '../compiler/vite.js';

const devFile = fileURLToPath(new URL('../src/signals.js', import.meta.url));
const devSource = readFileSync(devFile, 'utf8');

test('plugin: production builds turn the runtime DEV flag off; development keeps it', () => {
  const prod = vanji();
  prod.configResolved({ isProduction: true });
  const out = prod.transform(devSource, devFile).code;
  assert.doesNotMatch(out, /\bDEV\b|from '\.\/dev\.js'/);
  assert.match(out, /if \(false && /);

  const dev = vanji();
  dev.configResolved({ isProduction: false });
  assert.equal(dev.transform(devSource, devFile), null);

  const forced = vanji({ dev: false });
  forced.configResolved({ isProduction: false });
  assert.match(forced.transform(devSource, devFile + '?v=1').code, /false \? /, 'the option wins, query strings are ignored');
});

test('plugin: other files are compiled as before, node_modules are left alone', () => {
  const p = vanji();
  p.configResolved({ isProduction: true });
  const warnings = [];
  const out = p.transform.call({ warn: w => warnings.push(w) }, "import { html } from '@hidemikimura/vanji'; export const a = html`<p>x</p>`;", '/app/a.js');
  assert.match(out.code, /_\$template\("<p>x<\/p>"\)/);
  assert.equal(p.transform("import { html } from '@hidemikimura/vanji';", '/app/node_modules/x/index.js'), null);
});
