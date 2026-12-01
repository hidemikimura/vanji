import { chromium } from 'playwright';
import { preview } from 'vite';
await preview({ preview: { port: 4197 }, logLevel: 'silent' });
const browser = await chromium.launch({ ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {}), args: ['--no-sandbox'] });
for (const impl of ['vanilla', 'hayate', 'lit', 'solid', 'svelte']) {
  const page = await browser.newPage();
  page.on('pageerror', e => console.log(impl, 'PAGE ERROR', e.message));
  await page.goto(`http://localhost:4197/${impl}.html`);
  await page.waitForFunction(() => window.impl, null, { timeout: 8000 });
  // verify every operation really changes the DOM the same way in each implementation
  const r = await page.evaluate(() => {
    const q = s => document.querySelectorAll(s), out = [];
    const ids = () => [...q('tbody tr')].map(tr => tr.firstElementChild.textContent);
    impl.run(1000); out.push(q('tbody tr').length);
    const before = ids();
    impl.update(); out.push([...q('tbody tr td:nth-child(2) a')].filter(a => a.textContent.endsWith(' !!!')).length);
    impl.select(500); out.push(q('tr.danger').length + ':' + (q('tbody tr')[500].className));
    impl.swap(); const a = ids(); out.push(a[1] === before[998] && a[998] === before[1]);
    impl.remove(500); out.push(q('tbody tr').length);
    impl.add(1000); out.push(q('tbody tr').length);
    q('tbody tr')[3].querySelector('a').click(); out.push('click:' + q('tr.danger').length + ':' + q('tbody tr')[3].className);
    impl.clear(); out.push(q('tbody tr').length);
    return out.join(' | ');
  });
  console.log(impl.padEnd(7), r);
  await page.close();
}
process.exit(0);
