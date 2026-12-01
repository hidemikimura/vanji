// Memory after rendering N rows, measured from a fresh page after forced GC.
import { chromium } from 'playwright';
import { preview } from 'vite';
const exe = process.env.CHROME_PATH;
const server = await preview({ preview: { port: 4196 }, logLevel: 'silent' });
// The default headless binary (chrome-headless-shell) rejects measureUserAgentSpecificMemory, so use
// the full Chromium build in headless mode. It needs `npx playwright install chromium`.
const browser = await chromium.launch({ ...(exe ? { executablePath: exe } : { channel: 'chromium' }), args: ['--no-sandbox', '--enable-blink-features=ForceEagerMeasureMemory'] });
console.error('browser', browser.version());
const gcMetrics = async cdp => {
  for (let i = 0; i < 3; i++) await cdp.send('HeapProfiler.collectGarbage');
  const m = Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map(x => [x.name, x.value]));
  return { heap: m.JSHeapUsedSize, nodes: m.Nodes };
};
// Resolves to bytes, or null after printing why the total could not be measured.
const total = async page => {
  const r = await page.evaluate(() => Promise.race([
    performance.measureUserAgentSpecificMemory
      ? performance.measureUserAgentSpecificMemory().then(m => ({ bytes: m.bytes }))
      : { error: 'measureUserAgentSpecificMemory is missing' },
    new Promise(res => setTimeout(() => res({ error: 'measureUserAgentSpecificMemory timed out (8s)' }), 8000)),
  ]).catch(e => ({ error: e.message })));
  if (r.error) console.error('totalKB unavailable:', r.error);
  return r.bytes ?? null;
};
for (const n of [1000, 10000]) for (const name of (process.env.IMPLS || 'vanilla,hayate,lit,solid,svelte').split(',')) {
  const page = await browser.newPage();
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Performance.enable');
  await page.goto(`http://localhost:4196/${name}.html`);
  await page.waitForFunction(() => window.impl);
  await page.evaluate(() => { impl.run(10); impl.clear(); });
  const a = await gcMetrics(cdp), ta = await total(page);
  await page.evaluate(n => { impl.run(n); document.body.offsetHeight; }, n);
  const b = await gcMetrics(cdp), tb = await total(page);
  console.log(JSON.stringify({ impl: name, rows: n, jsHeapKB: Math.round((b.heap - a.heap) / 1024), domNodes: b.nodes - a.nodes, totalKB: ta && tb ? Math.round((tb - ta) / 1024) : null }));
  await page.close();
}
process.exit(0);
