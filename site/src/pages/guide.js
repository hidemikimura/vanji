import { html } from '@hidemikimura/vanji';
import { t } from '../state.js';
import { Code } from '../parts/code.js';
import install from '../samples/install.txt?raw';
import config from '../samples/vite-config.txt?raw';
import counter from '../samples/counter.txt?raw';
import rule from '../samples/rule.txt?raw';
import components from '../samples/components.txt?raw';
import state from '../samples/state.txt?raw';
import lists from '../samples/lists.txt?raw';
import conditionals from '../samples/conditionals.txt?raw';
import forms from '../samples/forms.txt?raw';
import lifecycle from '../samples/lifecycle.txt?raw';
import app from '../samples/app.txt?raw';

const SECTIONS = [
  ['setup', { en: 'Setup', ja: '導入' }],
  ['rule', { en: 'The rule', ja: 'ルール' }],
  ['components', { en: 'Components', ja: 'コンポーネント' }],
  ['state', { en: 'State', ja: '状態' }],
  ['lists', { en: 'Lists', ja: 'リスト' }],
  ['conditionals', { en: 'Conditionals', ja: '条件分岐' }],
  ['forms', { en: 'Events and forms', ja: 'イベントとフォーム' }],
  ['lifecycle', { en: 'Lifecycle and other libraries', ja: 'ライフサイクルと外部ライブラリ' }],
  ['app', { en: 'Helpers for applications', ja: 'アプリ向けの補助機能' }],
  ['build', { en: 'Production builds', ja: '本番ビルド' }],
  ['limits', { en: 'Good to know', ja: '知っておくこと' }],
];

// In-page links keep the "#/guide" route: "#/guide#lists" scrolls to the section.
const jump = id => e => {
  e.preventDefault();
  document.getElementById(id)?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
};

export const Guide = () => html`<article class="guide">
  <h1>${t({ en: 'Guide', ja: 'ガイド' })}</h1>
  <nav class="toc" aria-label=${t({ en: 'On this page', ja: 'このページの内容' })}>
    <ol>${SECTIONS.map(([id, label]) => html`<li><a href=${'#/guide#' + id} @click=${jump(id)}>${t(label)}</a></li>`)}</ol>
  </nav>

  <section id="setup">
    <h2>${t(SECTIONS[0][1])}</h2>
    <p>${t({
      en: 'vanji needs a build step: its Vite plugin compiles the templates. Install the package and Vite, add the plugin, and mount a component.',
      ja: 'vanji にはビルドが必要です。Vite のプラグインがテンプレートをコンパイルします。パッケージと Vite を入れ、プラグインを足して、コンポーネントをマウントします。',
    })}</p>
    ${Code(install, 'Terminal')}
    ${Code(config, 'vite.config.js')}
    ${Code(counter, 'src/main.js')}
    <p>${t({
      en: 'TypeScript works as is: Vite strips the types before the plugin runs, and the package ships its type definitions.',
      ja: 'TypeScript もそのまま使えます。Vite がプラグインの前に型を取り除き、型定義はパッケージに同梱しています。',
    })}</p>
  </section>

  <section id="rule">
    <h2>${t(SECTIONS[1][1])}</h2>
    <p>${t({
      en: 'A hole (${…}) whose expression calls a function is reactive: it updates when a signal it read changes. A hole without a call is set once. So read signals by calling them, inside the hole.',
      ja: '関数を呼ぶ穴（${…}）はリアクティブで、読んだシグナルが変わると更新されます。呼ばない穴は 1 回だけ設定されます。シグナルは穴の中で、呼び出して読みます。',
    })}</p>
    ${Code(rule, 'rule.js')}
    <p>${t({
      en: 'Dependencies are tracked when the code runs, so helper functions work: a signal read inside total() is followed too. Reading a signal at the top of a component gives a snapshot that never changes.',
      ja: '依存は実行時に追跡するので、補助関数も使えます。total() の中で読んだシグナルも追跡されます。コンポーネントの先頭でシグナルを読むと、二度と変わらない値になります。',
    })}</p>
  </section>

  <section id="components">
    <h2>${t(SECTIONS[2][1])}</h2>
    <p>${t({
      en: 'A component is a plain function that returns DOM, and it runs once. Calling a capitalised function in a hole runs it once without tracking its body. Pass signals to children that must update; plain constants are fine as arguments.',
      ja: 'コンポーネントは DOM を返すただの関数で、1 回だけ実行されます。穴の中で大文字で始まる関数を呼ぶと、本体を追跡せずに 1 回だけ実行します。更新が必要な子にはシグナルを渡します。変わらない値はそのまま渡して構いません。',
    })}</p>
    ${Code(components, 'components.js')}
  </section>

  <section id="state">
    <h2>${t(SECTIONS[3][1])}</h2>
    <p>${t({
      en: 'Signals hold state; update it immutably with set() or update(). Pushing into an array or changing an object in place does not update the page, because the signal still holds the same object. Derive values with computed(); use effect() for side effects such as saving.',
      ja: '状態はシグナルに持たせ、set() や update() でイミュータブルに更新します。配列に push したりオブジェクトを書き換えたりしても、シグナルが同じオブジェクトのままなので画面は変わりません。派生する値は computed()、保存などの副作用は effect() で書きます。',
    })}</p>
    ${Code(state, 'state.js')}
  </section>

  <section id="lists">
    <h2>${t(SECTIONS[4][1])}</h2>
    <p>${t({
      en: 'Write each(items, row, { key }) directly in a hole. A row is kept while its key stays: replacing an item updates only the parts that changed, so DOM created in the row survives. The fastest rows have one root element and read item fields directly. Selection written as selected() === row.id touches only two rows.',
      ja: 'each(items, row, { key }) は穴の中に直接書きます。行はキーが同じ間は残り、アイテムを入れ替えると変わった部分だけが更新されるので、行の中で作った DOM も残ります。最も速いのは、ルート要素が 1 つで、アイテムのフィールドを直接読む行です。selected() === row.id の形の選択は 2 行しか触りません。',
    })}</p>
    ${Code(lists, 'lists.js')}
  </section>

  <section id="conditionals">
    <h2>${t(SECTIONS[5][1])}</h2>
    <p>${t({
      en: 'when(cond, yes, no) rebuilds only when the condition flips between truthy and falsy; content that must follow a signal while the branch is open reads it in its own holes. A ternary also works and rebuilds whenever anything it reads changes.',
      ja: 'when(cond, yes, no) は条件の真偽が切り替わったときだけ作り直します。開いている間も変化させたい中身は、その中の穴で自分でシグナルを読みます。三項演算子も使え、読んだものが変わるたびに作り直します。',
    })}</p>
    ${Code(conditionals, 'conditionals.js')}
  </section>

  <section id="forms">
    <h2>${t(SECTIONS[6][1])}</h2>
    <p>${t({
      en: '@event is a plain addEventListener, so ordering, stopPropagation and currentTarget behave as in the DOM. There are no modifiers: call e.preventDefault() yourself. Two-way input is explicit.',
      ja: '@event はそのまま addEventListener です。順序や stopPropagation、currentTarget は DOM と同じに動きます。修飾子はないので、e.preventDefault() は自分で呼びます。入力との双方向の結び付けは明示的に書きます。',
    })}</p>
    ${Code(forms, 'forms.js')}
    <p>${t({
      en: 'Inside list rows, handlers are delegated to one listener on the list, run before the list element’s own listeners, and always see the row’s current item.',
      ja: 'リストの行の中のハンドラは、リストの 1 つのリスナーにまとめて処理されます。リストの要素自身のリスナーより先に動き、常に行の最新のアイテムを見ます。',
    })}</p>
  </section>

  <section id="lifecycle">
    <h2>${t(SECTIONS[7][1])}</h2>
    <p>${t({
      en: 'vanji only touches the places where a template has holes, so libraries that manage their own DOM (editors, charts, maps) work: give them an empty element, create them in onMount, and destroy them in onCleanup.',
      ja: 'vanji が書き換えるのはテンプレートの穴の部分だけなので、自分で DOM を管理するライブラリ（エディタ、グラフ、地図など）も使えます。空の要素を渡し、onMount で作り、onCleanup で破棄します。',
    })}</p>
    ${Code(lifecycle, 'editor.js')}
  </section>

  <section id="app">
    <h2>${t(SECTIONS[8][1])}</h2>
    <p>${t({
      en: 'Optional, from @hidemikimura/vanji/app: load data for a key without races (resource), share and reuse it (resourceCache), pass values down the tree (context, provide, inject), contain a failure (errorBoundary), and load code on demand (lazy). What you do not import is not in your bundle. Access control stays on the server.',
      ja: '@hidemikimura/vanji/app から使う任意の機能です。応答の順序に左右されないデータ取得（resource）、その共有と再利用（resourceCache）、配下への値の受け渡し（context・provide・inject）、失敗した範囲だけの代替表示（errorBoundary）、必要になってからのコード読み込み（lazy）があります。import しないものはバンドルに入りません。アクセス制御はサーバー側で行ってください。',
    })}</p>
    ${Code(app, 'app.js')}
    <p>${t({ en: 'Details and rules: ', ja: '詳しい仕様: ' })}<a href="llms/app.md">llms/app.md</a></p>
  </section>

  <section id="build">
    <h2>${t(SECTIONS[9][1])}</h2>
    <p>${t({
      en: 'In a production build (vite build) the plugin removes the development-only code: the long error messages and some checks. The runtime is then about 4.3 KB gzipped (2.3 KB for a counter). Pass vanji({ dev: true }) or { dev: false } to choose explicitly.',
      ja: '本番ビルド（vite build）では、プラグインが開発時だけのコード（長いエラーメッセージと一部の検査）を取り除きます。ランタイムは gzip で約 4.3 KB（カウンターなら 2.3 KB）です。vanji({ dev: true }) / { dev: false } で明示もできます。',
    })}</p>
  </section>

  <section id="limits">
    <h2>${t(SECTIONS[10][1])}</h2>
    <ul>
      <li>${t({ en: 'A template whose root has a hole returns an array: use it in a hole, each, when or mount.', ja: '直下に穴があるテンプレートは配列を返します。穴・each・when・mount の中で使います。' })}</li>
      <li>${t({ en: 'No await inside a hole: load data with resource() and render its signals.', ja: '穴の中で await は使えません。データは resource() で読み込み、そのシグナルを描きます。' })}</li>
      <li>${t({ en: 'The compiler rejects HTML that browsers would rewrite: close every element and put <tr> inside <tbody>.', ja: 'ブラウザが書き換える HTML はコンパイルエラーになります。要素は必ず閉じ、<tr> は <tbody> の中に書きます。' })}</li>
      <li>${t({ en: 'Not included: JSX, a router, server rendering, custom elements.', ja: '含まれないもの: JSX、ルーター、サーバーレンダリング、カスタム要素。' })}</li>
    </ul>
    <p>${t({ en: 'The reference starts here: ', ja: '仕様の入口はこちらです: ' })}<a href="llms.txt">llms.txt</a></p>
  </section>
</article>`;
