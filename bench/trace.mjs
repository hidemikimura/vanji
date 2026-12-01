// What does the browser do in the forced layout? (style recalc element counts, layout object counts)
import { chromium } from 'playwright';
import { preview } from 'vite';
await preview({ preview: { port: 4200 }, logLevel: 'silent' });
const browser = await chromium.launch({ args: ['--no-sandbox'] });
const run = async (impl, prepCase, fnSrc) => {
  const page = await browser.newPage();
  await page.goto(`http://localhost:4200/${impl}.html`);
  await page.waitForFunction(() => window.prep);
  await page.evaluate(n => window.prep(n), prepCase);
  await browser.startTracing(page, { categories: ['devtools.timeline', 'disabled-by-default-devtools.timeline', 'blink'] });
  await page.evaluate(fnSrc);
  const ev = JSON.parse((await browser.stopTracing()).toString()).traceEvents;
  await page.close();
  const out = [];
  const begins = {};
  for (const e of ev) {
    if (!/^(UpdateLayoutTree|Layout|ScheduleStyleRecalculation|InvalidateLayout|StyleRecalcInvalidationTracking)$/.test(e.name)) continue;
    if (e.ph === 'X') out.push(`${e.name} ${(e.dur / 1000).toFixed(2)}ms ${JSON.stringify(e.args).slice(0, 160)}`);
    else if (e.ph === 'B') begins[e.name] = e;
    else if (e.ph === 'E' && begins[e.name]) { const b = begins[e.name]; out.push(`${e.name} ${((e.ts - b.ts) / 1000).toFixed(2)}ms ${JSON.stringify({ ...b.args, ...e.args }).slice(0, 200)}`); }
  }
  return out.filter(l => /^(UpdateLayoutTree|Layout) /.test(l));
};
const rawRemove = `(() => { document.querySelector('tbody').querySelectorAll('tr')[500].remove(); document.body.offsetHeight; })()`;
const create = `(() => { impl.run(1000); document.body.offsetHeight; })()`;
for (const impl of ['hayate', 'lit', 'solid', 'svelte']) {
  console.log(`\n== ${impl}: raw remove of row 500`);
  for (const l of await run(impl, 'remove 1 row', rawRemove)) console.log('  ', l);
  console.log(`== ${impl}: create 1,000 rows`);
  for (const l of await run(impl, 'create 1,000 rows', create)) console.log('  ', l);
}
process.exit(0);
