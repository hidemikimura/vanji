// Light operations repeated many times in one page, µs per operation (median of 10 blocks, then of pages).
// The table is rebuilt every 20 operations so the labels stay short; layout runs after each operation
// but is not timed. Use it to compare changes to operations under 0.1 ms (the timer ticks in 5µs steps).
// node micro.mjs [reps=400] [pages=5]   env: IMPLS, OP=update|remove|swap|select
import { launch } from './browser.mjs';
import { preview } from 'vite';
const REPS = +(process.argv[2] || 400), PAGES = +(process.argv[3] || 5);
const impls = (process.env.IMPLS || 'vanilla,vanji,thane').split(',');
const OP = process.env.OP || 'update';
const server = await preview({ preview: { port: 4196 }, logLevel: 'silent' });
const browser = await launch();
const res = Object.fromEntries(impls.map(i => [i, []]));
for (let p = 0; p < PAGES; p++) for (const impl of impls) {
  const page = await browser.newPage();
  await page.goto(`http://localhost:4196/${impl}.html`);
  await page.waitForFunction(() => window.impl);
  const us = await page.evaluate(async ([reps, op]) => {
    const im = window.impl;
    let k = 0;
    const once = () => (op === 'update' ? im.update() : op === 'remove' ? im.remove(500) : op === 'swap' ? im.swap() : im.select(100 + (k++ * 37) % 800));
    for (let i = 0; i < 20; i++) { im.run(1000); for (let j = 0; j < 20; j++) once(); }
    im.run(1000); document.body.offsetHeight;
    await new Promise(r => setTimeout(r, 100));
    const xs = [];
    for (let b = 0; b < 10; b++) {
      let t = 0;
      for (let i = 0; i < reps / 10; i++) {
        if (i % 20 === 0) { im.run(1000); document.body.offsetHeight; }
        const t0 = performance.now();
        once();
        t += performance.now() - t0;
        document.body.offsetHeight;
      }
      xs.push(t * 1000 / (reps / 10));
    }
    xs.sort((a, b) => a - b);
    return xs[5];
  }, [REPS, OP]);
  res[impl].push(us);
  await page.close();
}
const med = xs => xs.slice().sort((a, b) => a - b)[xs.length >> 1];
for (const i of impls) console.log(i.padEnd(8), med(res[i]).toFixed(1), 'µs', ' ratio', (med(res[i]) / med(res.vanilla ?? res[impls[0]])).toFixed(2), ' all', res[i].map(x => x.toFixed(1)).join(' '));
await browser.close(); server.httpServer.close(); process.exit(0);
