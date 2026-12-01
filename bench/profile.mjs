// CPU profile of one operation (unminified build), aggregated over several fresh pages.
//   node profile.mjs "remove 1 row" hayate,svelte [pages=6]
import { chromium } from 'playwright';
import { preview } from 'vite';
const [caseName, implList = 'hayate', pages = '6'] = process.argv.slice(2);
const exe = process.env.CHROME_PATH;
await preview({ build: { outDir: 'dist-prof' }, preview: { port: 4198 }, logLevel: 'silent' });
const browser = await chromium.launch({ ...(exe ? { executablePath: exe } : {}), args: ['--no-sandbox'] });
for (const impl of implList.split(',')) {
  const self = new Map(); let script = 0, total = 0;
  for (let k = 0; k < +pages; k++) {
    const page = await browser.newPage();
    const cdp = await page.context().newCDPSession(page);
    await page.goto(`http://localhost:4198/${impl}.html`);
    await page.waitForFunction(() => window.prep);
    await page.evaluate(n => window.prep(n), caseName);
    await cdp.send('Profiler.enable');
    await cdp.send('Profiler.setSamplingInterval', { interval: 40 });
    await cdp.send('Profiler.start');
    const t = await page.evaluate(n => window.runOp(n), caseName);
    const { profile } = await cdp.send('Profiler.stop');
    script += t.script; total += t.total;
    const byId = new Map(profile.nodes.map(x => [x.id, x]));
    profile.samples.forEach((id, i) => {
      const f = byId.get(id).callFrame;
      const key = `${f.functionName || '(anonymous)'}${f.url ? ' @' + f.url.split('/').pop().replace(/-[\w-]{8}\.js$/, '') + ':' + (f.lineNumber + 1) : ''}`;
      self.set(key, (self.get(key) || 0) + profile.timeDeltas[i] / 1000);
    });
    await page.close();
  }
  const n = +pages;
  console.log(`\n${impl}: "${caseName}"  script ${(script / n).toFixed(2)}ms  total ${(total / n).toFixed(2)}ms (mean of ${n}, profiler on)`);
  for (const [k, v] of [...self].filter(([k]) => !/^\((idle|program|root)\)/.test(k)).sort((a, b) => b[1] - a[1]).slice(0, 14))
    console.log(`  ${(v / n).toFixed(3)}ms  ${k}`);
}
process.exit(0);
