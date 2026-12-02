import { html } from '@hidemikimura/vanji';
import { t } from '../state.js';
import { Bars } from '../parts/bars.js';
import { IMPLS, OPS, LIGHT, MEMORY, SIZE, ratio } from '../bench-data.js';

const BENCH = 'https://github.com/hidemikimura/vanji/tree/main/bench';
const ms = v => (v >= 10 ? v.toFixed(1) : v >= 1 ? v.toFixed(2) : v.toFixed(3));
const mb = kb => `${(kb / 1024).toFixed(1)} MB`;
const lightRatio = (op, id) => {
  const r = op.us[id] / op.us.vanilla;
  return r >= 10 ? r.toFixed(0) : r.toFixed(2);
};

export const Benchmarks = () => html`<article class="bench">
  <h1>${t({ en: 'Benchmarks', ja: 'ベンチマーク' })}</h1>
  <p class="lead">${t({
    en: 'The same table app written idiomatically in each framework, measured in Chromium. vanji is close to hand-written JavaScript on the heavy operations and uses the least memory of the frameworks compared, together with thane.',
    ja: '同じ表のアプリを各フレームワークの定石で書き、Chromium で計測しました。vanji は重い操作で手書きの JavaScript に近く、メモリは比較したフレームワークの中で thane と並んで最小です。',
  })}</p>

  <section>
    <h2>${t({ en: 'Script time', ja: 'スクリプト時間' })}</h2>
    <p>${t({
      en: 'Milliseconds of JavaScript per operation (median of 3 runs of 9 samples), and the time relative to vanilla JS in brackets. Smaller is faster.',
      ja: '1 回の操作にかかる JavaScript の時間（ミリ秒。9 サンプルを 3 回計測した中央値）と、括弧内は素の JS との比です。小さいほど速いです。',
    })}</p>
    <div class="table-wrap">
      <table>
        <thead><tr><th scope="col">${t({ en: 'Operation', ja: '操作' })}</th>${IMPLS.map(([, name]) => html`<th scope="col">${t(name)}</th>`)}</tr></thead>
        <tbody>${OPS.map(op => html`<tr>
          <th scope="row">${t(op)}</th>
          ${IMPLS.map(([id]) => html`<td class=${id === 'vanji' ? 'us' : ''}>${ms(op.ms[id])}<small>${id === 'vanilla' ? '' : ` (${ratio(op, id).toFixed(2)}×)`}</small></td>`)}
        </tr>`)}</tbody>
      </table>
    </div>
    <div class="bars-grid">${OPS.map(op => Bars(op))}</div>
  </section>

  <section>
    <h2>${t({ en: 'Light operations, repeated', ja: '軽い操作を繰り返した時間' })}</h2>
    <p>${t({
      en: 'The operations under 0.1 ms above span only a few 5 µs timer steps, so their ratios are coarse. Here each one runs 400 times in a page (the table is rebuilt every 20 runs; layout is not timed): microseconds per operation, median of 7 pages, and the time relative to vanilla JS in brackets.',
      ja: '上の表の 0.1 ms 未満の操作は、タイマーの 5 µs 刻みで数刻みしかないので比が粗くなります。ここでは 1 ページで 400 回繰り返しました（20 回ごとに表を作り直し、レイアウトは測りません）。1 回あたりのマイクロ秒（7 ページの中央値）と、括弧内は素の JS との比です。',
    })}</p>
    <div class="table-wrap">
      <table>
        <thead><tr><th scope="col">${t({ en: 'Operation', ja: '操作' })}</th>${IMPLS.map(([, name]) => html`<th scope="col">${t(name)}</th>`)}</tr></thead>
        <tbody>${LIGHT.map(op => html`<tr>
          <th scope="row">${t(op)}</th>
          ${IMPLS.map(([id]) => html`<td class=${id === 'vanji' ? 'us' : ''}>${op.us[id].toFixed(1)}<small>${id === 'vanilla' ? '' : ` (${lightRatio(op, id)}×)`}</small></td>`)}
        </tr>`)}</tbody>
      </table>
    </div>
  </section>

  <section>
    <h2>${t({ en: 'Memory', ja: 'メモリ' })}</h2>
    <p>${t({
      en: 'Memory added by rendering 10,000 rows: the JavaScript heap plus the browser’s DOM heap (Blink), after a forced garbage collection. Most of it is the DOM itself.',
      ja: '10,000 行を描いたときに増えるメモリです。JavaScript のヒープとブラウザの DOM のヒープ（Blink）の合計で、強制的に GC してから測りました。大半は DOM そのものです。',
    })}</p>
    <div class="table-wrap">
      <table class="memory">
        <tbody>${IMPLS.map(([id, name]) => html`<tr class=${id === 'vanji' ? 'us' : ''}>
          <th scope="row">${t(name)}</th>
          <td>${mb(MEMORY[id])}</td>
          <td class="meter"><span style=${`width:${(MEMORY[id] / MEMORY.lit) * 100}%`}></span></td>
        </tr>`)}</tbody>
      </table>
    </div>
  </section>

  <section>
    <h2>${t({ en: 'Runtime size', ja: 'ランタイムのサイズ' })}</h2>
    <p>${t({
      en: `Production build, gzip: ${SIZE.everything.toLocaleString()} bytes for the whole runtime, ${SIZE.typical.toLocaleString()} bytes for a typical app with a list, ${SIZE.counter.toLocaleString()} bytes for a counter.`,
      ja: `本番ビルド、gzip: ランタイム全体で ${SIZE.everything.toLocaleString()} バイト、リストを使う典型的なアプリで ${SIZE.typical.toLocaleString()} バイト、カウンターで ${SIZE.counter.toLocaleString()} バイトです。`,
    })}</p>
  </section>

  <section>
    <h2>${t({ en: 'How it was measured', ja: '計測の条件' })}</h2>
    <ul>
      <li>${t({ en: 'Apple M5 (10 cores), Chromium 159 (Playwright, headless), December 2026. vanji main (after 0.1.0), lit-html 3.3, Solid 1.9, Svelte 5.59, thane 0.2.', ja: 'Apple M5（10 コア）、Chromium 159（Playwright、ヘッドレス）、2026 年 12 月。vanji main（0.1.0 の後）、lit-html 3.3、Solid 1.9、Svelte 5.59、thane 0.2。' })}</li>
      <li>${t({ en: 'Every sample uses a fresh page. Light operations are repeated 10 times inside the page and the median is taken; the timer resolution is 5 µs, so results under 0.1 ms are coarse.', ja: 'サンプルごとに新しいページを使います。軽い操作はページ内で 10 回繰り返した中央値です。タイマーの精度は 5 µs なので、0.1 ms 未満の結果は粗い値です。' })}</li>
      <li>${t({ en: 'Absolute times vary 10–28% between runs, but all implementations move together, so compare the ratios.', ja: '絶対値は実行ごとに 10〜28% ぶれますが、全実装が一緒に動くので、比で比べてください。' })}</li>
      <li>${t({ en: 'Each implementation follows its framework’s usual style: vanji and thane update plain row objects immutably, Solid keeps a signal per label; lit-html is the only one that adds a listener per row.', ja: '各実装はそれぞれの定石で書いています。vanji と thane は行のオブジェクトをイミュータブルに更新し、Solid はラベルごとにシグナルを持ちます。行ごとにリスナーを付けるのは lit-html だけです。' })}</li>
      <li>${t({ en: 'Repeated many times, vanji takes 1.2–1.7× the time of vanilla JS on the light operations (update every 10th row, select, swap, remove one row), close to thane; the difference is 1–13 µs per operation.', ja: '繰り返して測ると、軽い操作（10 行おきの更新、選択、入れ替え、1 行削除）で vanji は素の JS の 1.2〜1.7 倍で、thane とほぼ同じです。差は 1 回あたり 1〜13 µs です。' })}</li>
    </ul>
    <p>${t({ en: 'The benchmark code and the scripts are in the repository: ', ja: 'ベンチマークのコードとスクリプトはリポジトリにあります: ' })}<a href=${BENCH}>bench/</a></p>
  </section>
</article>`;
