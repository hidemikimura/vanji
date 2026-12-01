// On a 1-core machine: which OTHER threads are busy while the main thread scripts + lays out "create 1,000 rows"?
import { chromium } from 'playwright';
import { preview } from 'vite';
await preview({ preview: { port: 4202 }, logLevel: 'silent' });
const exe = process.env.CHROME_PATH;
const browser = await chromium.launch({ ...(exe ? { executablePath: exe } : {}), args: ['--no-sandbox'] });
const cats = ['devtools.timeline', 'disabled-by-default-devtools.timeline', 'blink', 'v8', 'disabled-by-default-v8.compile', 'disabled-by-default-v8.gc', 'toplevel', 'cc', 'gpu', 'viz', 'disabled-by-default-v8.turbofan', 'disabled-by-default-v8.maglev'];
const totals = {};
for (const impl of (process.argv[2] || 'hayate,lit').split(',')) for (let rep = 0; rep < +(process.argv[3] || 4); rep++) {
  const page = await browser.newPage();
  await page.goto(`http://localhost:4202/${impl}.html`);
  await page.waitForFunction(() => window.prep);
  await page.evaluate(() => window.prep('create 1,000 rows'));
  await browser.startTracing(page, { categories: cats });
  await page.evaluate(() => window.runOp('create 1,000 rows'));
  const ev = JSON.parse((await browser.stopTracing()).toString()).traceEvents;
  await page.close();
  const names = new Map(ev.filter(e => e.ph === 'M' && e.name === 'thread_name').map(e => [e.pid + ':' + e.tid, e.args.name]));
  const X = ev.filter(e => e.ph === 'X' && e.dur);
  const layout = X.filter(e => e.name === 'Layout').sort((a, b) => b.dur - a.dur)[0];
  const style = X.filter(e => e.name === 'UpdateLayoutTree').sort((a, b) => b.dur - a.dur)[0];
  const lo = style.ts, hi = layout.ts + layout.dur; // the forced style + layout window
  const byThread = new Map();
  for (const e of X) {
    if (e.pid === layout.pid && e.tid === layout.tid) continue;
    const a = Math.max(e.ts, lo), b = Math.min(e.ts + e.dur, hi);
    if (b <= a) continue;
    const k = (e.pid === layout.pid ? 'renderer/' : 'other process/') + (names.get(e.pid + ':' + e.tid) || 'thread').replace(/\d+$/, '').replace(/\/$/, '');
    (byThread.get(k) || byThread.set(k, []).get(k)).push([a, b, e.name]);
  }
  const t = (totals[impl] ||= { wall: 0, cpu: 0, n: 0, threads: {}, events: {} });
  t.wall += (hi - lo) / 1000; t.cpu += ((style.tdur || 0) + (layout.tdur || 0)) / 1000; t.n++;
  for (const [k, iv] of byThread) {
    iv.sort((x, y) => x[0] - y[0]);
    let busy = 0, end = 0;
    for (const [a, b, name] of iv) { if (b > end) { busy += b - Math.max(a, end); end = b; } t.events[k + ' › ' + name] = (t.events[k + ' › ' + name] || 0) + (b - a) / 1000; }
    t.threads[k] = (t.threads[k] || 0) + busy / 1000;
  }
}
for (const [impl, t] of Object.entries(totals)) {
  console.log(`\n${impl}: style+layout wall ${(t.wall / t.n).toFixed(1)}ms, main-thread CPU ${(t.cpu / t.n).toFixed(1)}ms  → ${((t.wall - t.cpu) / t.n).toFixed(1)}ms spent waiting (mean of ${t.n})`);
  console.log('  other threads busy in that window:', Object.entries(t.threads).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([k, v]) => `${k} ${(v / t.n).toFixed(1)}ms`).join(' | ') || '(no traced activity)');
  console.log('  top events:', Object.entries(t.events).sort((a, b) => b[1] - a[1]).slice(0, 6).map(([k, v]) => `${k} ${(v / t.n).toFixed(1)}ms`).join(' | '));
}
process.exit(0);
