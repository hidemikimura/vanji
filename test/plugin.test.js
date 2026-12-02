import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { readFileSync } from 'node:fs';
import hayate from '../compiler/vite.js';

const devFile = fileURLToPath(new URL('../src/signals.js', import.meta.url));
const devSource = readFileSync(devFile, 'utf8');

test('plugin: production builds turn the runtime DEV flag off; development keeps it', () => {
  const prod = hayate();
  prod.configResolved({ isProduction: true });
  const out = prod.transform(devSource, devFile).code;
  assert.doesNotMatch(out, /\bDEV\b|from '\.\/dev\.js'/);
  assert.match(out, /if \(false && /);

  const dev = hayate();
  dev.configResolved({ isProduction: false });
  assert.equal(dev.transform(devSource, devFile), null);

  const forced = hayate({ dev: false });
  forced.configResolved({ isProduction: false });
  assert.match(forced.transform(devSource, devFile + '?v=1').code, /false \? /, 'the option wins, query strings are ignored');
});

test('plugin: other files are compiled as before, node_modules are left alone', () => {
  const p = hayate();
  p.configResolved({ isProduction: true });
  const warnings = [];
  const out = p.transform.call({ warn: w => warnings.push(w) }, "import { html } from 'hayate'; export const a = html`<p>x</p>`;", '/app/a.js');
  assert.match(out.code, /_\$template\("<p>x<\/p>"\)/);
  assert.equal(p.transform("import { html } from 'hayate';", '/app/node_modules/x/index.js'), null);
});
