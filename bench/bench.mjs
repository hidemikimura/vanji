// Speed: every sample is a fresh page (no state carried between samples). Prints medians.
//   node bench.mjs [samples=7] [caseFilter]      env: IMPLS=hayate,lit  CASES=0,1,2  CHROME_PATH  OUT
import { chromium } from 'playwright';
import { preview } from 'vite';
import { appendFileSync } from 'node:fs';
const N = +(process.argv[2] || 7), filter = process.argv[3] || '';
const impls = (process.env.IMPLS || 'vanilla,hayate,lit,solid,svelte').split(',');
const exe = process.env.CHROME_PATH;
const server = await preview({ preview: { port: 4195 }, logLevel: 'silent' });
const browser = await chromium.launch({ ...(exe ? { executablePath: exe } : {}), args: ['--no-sandbox'] });
const median = xs => xs.slice().sort((a, b) => a - b)[xs.length >> 1];
const sample = async (impl, name) => {
  const page = await browser.newPage();
  page.on('pageerror', e => console.error(impl, 'PAGE ERROR', e.message));
  await page.goto(`http://localhost:4195/${impl}.html`);
  await page.waitForFunction(() => window.sample, null, { timeout: 10000 });
  const r = await page.evaluate(n => window.sample(n), name);
  await page.close();
  return r;
};
const probe = await browser.newPage();
await probe.goto(`http://localhost:4195/${impls[0]}.html`);
await probe.waitForFunction(() => window.caseNames);
let names = (await probe.evaluate(() => window.caseNames)).filter(n => n.includes(filter));
if (process.env.CASES) names = process.env.CASES.split(',').map(i => names[+i]);
await probe.close();
for (const name of names) {
  const r = Object.fromEntries(impls.map(i => [i, []]));
  const n = name.includes('10,000') ? Math.min(N, 5) : N;
  // rotate the order each round so no implementation always runs first
  for (let k = 0; k < n; k++) for (let j = 0; j < impls.length; j++) { const impl = impls[(j + k) % impls.length]; r[impl].push(await sample(impl, name)); }
  const row = { case: name };
  for (const impl of impls) for (const m of ['script', 'total']) row[`${impl}_${m}`] = +median(r[impl].map(x => x[m])).toFixed(2);
  console.log(JSON.stringify(row));
  if (process.env.OUT) appendFileSync(process.env.OUT, JSON.stringify(row) + '\n');
}
process.exit(0);
