// CPU profile of a light operation repeated many times (unminified build): the profiler runs only
// while the operation runs; the table is rebuilt between rounds so the labels do not keep growing.
//   node profile-rep.mjs update vanji,thane [rounds=15] [reps=20]      (op: update | remove | select | swap)
import { launch } from './browser.mjs';
import { preview } from 'vite';
const [op = 'update', implList = 'vanji', rounds = '15', reps = '20'] = process.argv.slice(2);
await preview({ build: { outDir: 'dist-prof' }, preview: { port: 4199 }, logLevel: 'silent' });
const browser = await launch();
const call = { update: 'impl.update()', remove: 'impl.remove(500)', select: 'impl.select(100 + (r * 37) % 800)', swap: 'impl.swap()' }[op];
for (const impl of implList.split(',')) {
  const self = new Map();
  let total = 0, count = 0;
  const page = await browser.newPage();
  const cdp = await page.context().newCDPSession(page);
  await page.goto(`http://localhost:4199/${impl}.html`);
  await page.waitForFunction(() => window.impl);
  await page.evaluate(() => { for (let i = 0; i < 30; i++) { impl.run(1000); for (let j = 0; j < 10; j++) { impl.update(); impl.select(j); } impl.swap(); impl.remove(500); } });
  await cdp.send('Profiler.enable');
  await cdp.send('Profiler.setSamplingInterval', { interval: 10 });
  for (let k = 0; k < +rounds; k++) {
    await page.evaluate(() => { impl.run(1000); document.body.offsetHeight; });
    await cdp.send('Profiler.start');
    const t = await page.evaluate(new Function('n', `let s = 0; for (let r = 0; r < n; r++) { const t0 = performance.now(); ${call}; s += performance.now() - t0; document.body.offsetHeight; } return s;`), +reps);
    const { profile } = await cdp.send('Profiler.stop');
    total += t; count += +reps;
    const byId = new Map(profile.nodes.map(x => [x.id, x]));
    profile.samples.forEach((id, i) => {
      const f = byId.get(id).callFrame;
      const key = `${f.functionName || '(anonymous)'}${f.url ? ' @' + f.url.split('/').pop().replace(/-[\w-]{8}\.js$/, '') + ':' + (f.lineNumber + 1) : ''}`;
      self.set(key, (self.get(key) || 0) + profile.timeDeltas[i]);
    });
  }
  await page.close();
  console.log(`\n${impl}: ${op}  script ${((total / count) * 1000).toFixed(1)}µs per op (profiler on), self time per op:`);
  for (const [k, v] of [...self].filter(([k]) => !/^\((idle|program|root)\)/.test(k)).sort((a, b) => b[1] - a[1]).slice(0, 16))
    console.log(`  ${(v / count).toFixed(2).padStart(7)}µs  ${k}`);
}
process.exit(0);
