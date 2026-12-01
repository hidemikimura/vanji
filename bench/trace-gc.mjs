// What else runs on the main thread while "create 1,000 rows" is scripted and laid out? (GC, etc.)
import { chromium } from 'playwright';
import { preview } from 'vite';
await preview({ preview: { port: 4201 }, logLevel: 'silent' });
const exe = process.env.CHROME_PATH;
const browser = await chromium.launch({ ...(exe ? { executablePath: exe } : {}), args: ['--no-sandbox'] });
const cats = ['devtools.timeline', 'disabled-by-default-devtools.timeline', 'blink', 'blink_gc', 'disabled-by-default-blink_gc', 'v8', 'v8.gc', 'disabled-by-default-v8.gc', 'toplevel'];
for (const impl of (process.argv[2] || 'hayate,lit').split(',')) for (let rep = 0; rep < +(process.argv[3] || 2); rep++) {
  const page = await browser.newPage();
  await page.goto(`http://localhost:4201/${impl}.html`);
  await page.waitForFunction(() => window.prep);
  await page.evaluate(() => window.prep('create 1,000 rows'));
  await browser.startTracing(page, { categories: cats });
  const t = await page.evaluate(() => { performance.mark('op-start'); const r = window.runOp('create 1,000 rows'); performance.mark('op-end'); return r; });
  const ev = JSON.parse((await browser.stopTracing()).toString()).traceEvents;
  await page.close();
  const X = ev.filter(e => e.ph === 'X' && e.dur);
  const layout = X.filter(e => e.name === 'Layout').sort((a, b) => b.dur - a.dur)[0];
  const style = X.filter(e => e.name === 'UpdateLayoutTree').sort((a, b) => b.dur - a.dur)[0];
  const fn = X.filter(e => e.name === 'FunctionCall' || e.name === 'EvaluateScript' || e.name === 'v8.callFunction').sort((a, b) => b.dur - a.dur)[0];
  const lo = Math.min(layout.ts, style.ts, fn ? fn.ts : Infinity), hi = layout.ts + layout.dur;
  const inside = (e, a) => e.tid === layout.tid && e.pid === layout.pid && e.ts >= a.ts && e.ts + e.dur <= a.ts + a.dur && e !== a;
  const agg = host => { const m = new Map(); for (const e of X) if (inside(e, host)) m.set(e.name, (m.get(e.name) || 0) + e.dur / 1000); return [...m].filter(([, v]) => v >= 0.5).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([k, v]) => `${k} ${v.toFixed(1)}`).join(', '); };
  // GC events anywhere in the op window, any thread of the renderer
  const gc = new Map();
  for (const e of X) if (e.pid === layout.pid && e.ts >= lo && e.ts <= hi && /GC|Scaveng|MarkCompact|BlinkGC|Heap|Sweep|Mark/i.test(e.name)) { const k = (e.tid === layout.tid ? 'main:' : 'bg:') + e.name; gc.set(k, (gc.get(k) || 0) + e.dur / 1000); }
  console.log(`${impl.padEnd(7)} #${rep}: script ${t.script.toFixed(1).padStart(5)}ms | style wall ${(style.dur / 1000).toFixed(1).padStart(5)} cpu ${((style.tdur || 0) / 1000).toFixed(1).padStart(5)} | layout wall ${(layout.dur / 1000).toFixed(1).padStart(5)} cpu ${((layout.tdur || 0) / 1000).toFixed(1).padStart(5)}`); continue;
  console.log('  inside Layout :', agg(layout) || '(no nested events ≥0.5ms)');
  console.log('  inside Style  :', agg(style) || '(none)');
  console.log('  GC in window  :', [...gc].filter(([, v]) => v >= 0.3).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([k, v]) => `${k} ${v.toFixed(1)}`).join(', ') || '(none ≥0.3ms)');
}
process.exit(0);
