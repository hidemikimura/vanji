import { html } from '@hidemikimura/vanji';
import { t } from '../state.js';
import { Playground } from '../parts/playground.js';
import { Code } from '../parts/code.js';
import { Bars } from '../parts/bars.js';
import { OPS, SIZE } from '../bench-data.js';
import install from '../samples/install.txt?raw';
import config from '../samples/vite-config.txt?raw';
import counter from '../samples/counter.txt?raw';

export const Home = () => html`<article class="home">
  <section class="hero">
    <h1><span>${t({ en: 'Write html templates.', ja: 'テンプレートを書けば、' })}</span> <span>${t({ en: 'Ship plain DOM code.', ja: '素の DOM コードが届く。' })}</span></h1>
    <p class="lead">${t({
      en: `vanji compiles html\`\` templates and signals into direct DOM operations at build time. There is no virtual DOM and nothing re-renders, so apps run close to hand-written JavaScript in speed and memory, with a runtime of about ${(SIZE.everything / 1024).toFixed(1)} KB gzipped.`,
      ja: `vanji は html\`\` テンプレートとシグナルを、ビルド時に DOM を直接操作するコードへ変換します。仮想 DOM も再レンダリングもないので、手書きの JavaScript に近い速さと省メモリで動きます。ランタイムは gzip で約 ${(SIZE.everything / 1024).toFixed(1)} KB です。`,
    })}</p>
    ${Playground()}
    <p class="hint">${t({ en: 'Edit the template on the left: the compiler runs in your browser.', ja: '左のテンプレートを書き換えてみてください。コンパイラはブラウザの中で動いています。' })}</p>
    <p class="actions">
      <a class="button primary" href="#/guide">${t({ en: 'Read the guide', ja: 'ガイドを読む' })}</a>
      <a class="button" href="#/demos">${t({ en: 'Try the demos', ja: 'デモを試す' })}</a>
    </p>
  </section>

  <section>
    <h2>${t({ en: 'Start a project', ja: 'プロジェクトを始める' })}</h2>
    ${Code(install, 'Terminal')}
    ${Code(config, 'vite.config.js')}
    ${Code(counter, 'src/main.js')}
  </section>

  <section>
    <h2>${t({ en: 'What is different', ja: 'ほかと違うところ' })}</h2>
    <dl class="points">
      <dt>${t({ en: 'One rule for reactivity', ja: 'リアクティブのルールは 1 つ' })}</dt>
      <dd>${t({
        en: 'A template hole that calls a function updates when what it read changes; anything else is set once. Components are plain functions that run once.',
        ja: '関数を呼ぶ穴は、読んだものが変わると更新されます。それ以外は 1 回だけ設定されます。コンポーネントは 1 回だけ実行されるただの関数です。',
      })}</dd>
      <dt>${t({ en: 'Lists compiled per row', ja: 'リストは行ごとに専用のコードへ' })}</dt>
      <dd>${t({
        en: 'The compiler turns a list row into code that keeps only its last values. Rows need no effect or closure of their own, and selecting a row touches two rows, however long the list is.',
        ja: 'コンパイラはリストの行を、前回の値だけを覚えるコードに変換します。行ごとのエフェクトやクロージャは要らず、行の選択は何行あっても 2 行しか触りません。',
      })}</dd>
      <dt>${t({ en: 'Made to be written by AI', ja: 'AI が書きやすいように' })}</dt>
      <dd>${t({
        en: 'The whole API fits in one llms.txt, a Claude Code skill ships with the package, and compile errors point at the line with a hint on how to fix it.',
        ja: '全 API が 1 つの llms.txt に収まり、Claude Code 用の skill をパッケージに同梱しています。コンパイルエラーは行の位置と直し方のヒントを示します。',
      })}</dd>
    </dl>
  </section>

  <section>
    <h2>${t({ en: 'How fast', ja: 'どのくらい速いか' })}</h2>
    <p>${t({
      en: 'Script time relative to hand-written vanilla JS (1.00×). Shorter bars are faster.',
      ja: '手書きの素の JS を 1.00× としたスクリプト時間の比です。棒が短いほど速いです。',
    })}</p>
    ${Bars(OPS[0])}
    ${Bars(OPS[6])}
    ${Bars(OPS[8])}
    <p><a href="#/benchmarks">${t({ en: 'All results and how they were measured', ja: '全結果と計測方法' })}</a></p>
  </section>
</article>`;
