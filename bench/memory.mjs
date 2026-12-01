// Memory after rendering N rows, measured from a fresh page after forced GC.
import { chromium } from 'playwright';
import { preview } from 'vite';
const exe = process.env.CHROME_PATH;
const server = await preview({ preview: { port: 4196 }, logLevel: 'silent' });
const browser = await chromium.launch({ ...(exe ? { executablePath: exe } : {}), args: ['--no-sandbox', '--enable-blink-features=ForceEagerMeasureMemory'] });
const gcMetrics = async cdp => {
  for (let i = 0; i < 3; i++) await cdp.send('HeapProfiler.collectGarbage');
  const m = Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map(x => [x.name, x.value]));
  return { heap: m.JSHeapUsedSize, nodes: m.Nodes };
};
const total = page => page.evaluate(() => Promise.race([
  performance.measureUserAgentSpecificMemory ? performance.measureUserAgentSpecificMemory().then(r => r.bytes) : null,
  new Promise(r => setTimeout(() => r(null), 8000)),
]).catch(() => null));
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
