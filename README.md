# vanji

`html` テンプレート + シグナル + 事前コンパイルの、超軽量 UI フレームワーク。

- **AI が扱いやすい**: ルールは「シグナルを読む式（関数呼び出しを含む式）はリアクティブ」の 1 つだけ。公開 API は 12 個。誤りはコンパイル時に修正案つきで報告。全仕様は `llms.txt` 1 ファイル
- **ビルド必須**: `html` テンプレートはビルド時に「テンプレート複製 + ノード直接参照 + バインディング」へ変換される。実行時のテンプレート解析なし
- **リストはコンパイラが専用コードにする**: 行ごとのリアクティブなノードやクロージャを作らず、行ごとに前回値のメモだけを持つ（thane を参考にした方式）
- **軽量**: ランタイムは本番ビルドで gzip 約 3.8KB（リスト付きの典型的なアプリで約 3.6KB、カウンター程度なら約 2.0KB）。開発時だけの長いエラーメッセージと検査は、本番ビルドで自動的に取り除かれる（`npm run size` で計測）
- 対象外: Lit 互換、SSR / ハイドレーション、Custom Elements

> 名前は「vanilla JS」から（素の JS に近い速さと軽さを目指す）。旧名は hayate（仮称）。
>
> サイト（英語・日本語、ガイド・デモ・ベンチマーク）: https://hidemikimura.github.io/vanji/

## 使い方

```sh
npm install @hidemikimura/vanji
npm install -D vite
```

```js
// vite.config.js
import vanji from '@hidemikimura/vanji/vite';
export default { plugins: [vanji()] };
```

```js
import { html, signal, computed, mount } from '@hidemikimura/vanji';

const Counter = () => {
  const count = signal(0);
  const double = computed(() => count() * 2);
  return html`
    <button @click=${() => count.update(n => n + 1)}>
      ${count()} (x2 = ${double()})
    </button>`;
};

mount(Counter, document.getElementById('app'));
```

TypeScript は Vite が先に JS へ変換するので、そのまま `.ts` で書けます（`example/` 参照）。型定義は同梱しています。

AI に書かせるときは、パッケージに同梱の全仕様 `node_modules/@hidemikimura/vanji/llms.txt` を読ませてください。

Claude Code 向けの skill も同梱しています（導入手順、ルール、リスト・フォーム・データ読み込み・外部ライブラリの書き方、よくある誤り、確認の手順）。プロジェクトにコピーすると、vanji のコードを書くときに自動で使われます。

```sh
mkdir -p .claude/skills && cp -R node_modules/@hidemikimura/vanji/skills/vanji .claude/skills/
```

本番ビルド（Vite の `vite build`、Rollup では `NODE_ENV=production`）では、プラグインがランタイムの開発時だけのコード（長いエラーメッセージ、`s.set` の切り離しの検査）を取り除きます。明示したいときは `vanji({ dev: true })` / `vanji({ dev: false })` と書きます。

## たった 1 つのルール

**穴（`${}`）の式が関数を呼んでいればリアクティブ、呼んでいなければ 1 回だけ設定。** シグナルはふつうに呼んで読む。

```js
html`<p>${count()}</p>`                       // 更新される
html`<p class=${count() > 2 ? 'big' : ''}>`   // 更新される
html`<p>${total()}</p>`                       // 更新される（total() の中で読んだシグナルも追跡）
html`<p>${'固定'} ${variable}</p>`              // 1 回だけ
```

依存関係は実行時に追跡するので、関数の中で読んだシグナルも確実に反映されます。テンプレートの直下に穴を置くと（`html\`${title()}<p>…</p>\``）、戻り値は DOM ノードではなく配列になります。穴・`each`・`when`・`mount` の中で使ってください。穴の中で大文字で始まる関数を呼ぶと（`${Card(x)}`）コンポーネントとみなし、本体は 1 回だけ実行します。

## 記法

| 記法 | 意味 |
| --- | --- |
| `<p>${v}</p>` | テキスト / ノード / 配列 / `null`・`false` は何も出さない |
| `href=${v}` | 属性（`null` / `undefined` で削除） |
| `class="a ${v}"` | 固定文字列と混在した属性 |
| `?disabled=${v}` | 真偽値属性 |
| `.value=${v}` | DOM プロパティ（関数を呼ばずに渡すと、その関数自体が値になる） |
| `@click=${fn}` | イベント（素の `addEventListener`） |
| `ref=${el => …}` | 要素の参照（生成時に 1 回） |
| `${each(items(), row => html…, { key: 'id' })}` | キー付きリスト（穴の中に直接書く） |
| `${when(cond(), html…, html…)}` | 条件分岐。真偽が反転したときだけ作り直す（穴の中に直接書く） |

### リスト

```js
const todos = signal([{ id: 1, title: 'a', done: false }]);
const toggle = id => todos.update(l => l.map(t => (t.id === id ? { ...t, done: !t.done } : t)));

html`<ul>${each(todos(), t => html`
  <li class=${t.done ? 'done' : ''} @click=${() => toggle(t.id)}>${t.title}</li>`, { key: 'id' })}</ul>`
```

- アイテムはただのオブジェクトで、**イミュータブルに更新**します。同じキーで別のオブジェクトに入れ替えると、その行の DOM は残したまま、変わった部分だけを書き換えます
- 行のテンプレートが 1 つの要素で、穴がアイテムのフィールドを読むだけなら、行ごとにエフェクトもクロージャも作りません。`selected() === row.id ? 'on' : ''` はリスト全体で 1 つの購読になり、選択が変わると前後 2 行だけを書き換えます
- 行の中のイベントは、種類ごとにリストの親要素の 1 つのキャプチャリスナーで受けます。ハンドラは target から外側へ順に呼ばれ、`this` と `e.currentTarget` はその要素で、行の最新のアイテムを見ます。親要素自身のリスナーより先に動くので、行の `stopPropagation()` で止められます。バブリングしないイベント（focus など）は、対象の要素のハンドラだけが動きます
- 関数を呼ぶ穴は行ごとのエフェクトになります。入れ子のテンプレートやコンポーネント、ブロック本体の行関数、複数の要素からなる行も使えます（行ごとのスコープを持つ汎用の経路）。こちらも同じキーなら行を残し、アイテムや index を使う部分だけを更新するので、行の中で作ったもの（`onMount` / `ref` で作ったエディタなど）は残ります。ブロック本体の先頭でコピーした値（`const t = r.title`）は作ったときの値のままです
- 例外: 行関数を名前で渡す（`each(items(), Row, …)`）か、アイテムを分割代入で受け取る（`({ id }) => …`）と、アイテムが入れ替わったときに行を作り直します
- 2 番目の引数 `index` はただの数値で、行が動いても正しい値になります

## API

| 関数 | 説明 |
| --- | --- |
| `signal(v)` | `s()` 読み取り、`s.set(v)`、`s.update(fn)`、`s.peek()` |
| `computed(fn)` | 派生値。遅延評価・キャッシュ・結果が同じなら伝播しない |
| `effect(fn)` | 即実行し、依存が変わるたび同期的に再実行。停止関数を返す |
| `batch(fn)` / `untrack(fn)` | 更新の一括化 / 購読しない読み取り |
| `onCleanup(fn)` / `onMount(fn)` | 破棄時 / DOM 接続後 |
| `root(fn)` | 手動の所有スコープ |
| `html`, `each`, `when` | テンプレートと、その穴の中で使うリスト・条件分岐 |
| `mount(Component, el)` | 描画。アンマウント関数を返す |

状態はイミュータブルに更新します（`list.update(l => [...l, x])`）。

## コンパイル結果の例

```js
html`<button @click=${inc}>Count: ${count()}!</button>`
```
```js
const _tmpl$0 = _$template("<button>Count: <!>!</button>");
(() => {
  const _$$r = _tmpl$0(), _$$e0 = _$$r.firstChild.nextSibling;
  _$$r.addEventListener("click", inc);
  _$insert(_$$r, () => (count()), _$$e0);
  return _$$r;
})()
```

## 制約（コンパイルエラーになる）

- 非 void 要素は必ず閉じる（`<div />` は可）
- 動的タグ名・属性スプレッド不可、`<textarea>` 等の中の `${}` 不可
- `<tr>` は `<tbody>` 等の中、`<p>` の中にブロック要素不可
- 穴の中で直接 `await` 不可
- イベントの修飾子はない（`@click.once` などはエラー）
- `each()` と `when()` は穴の中に直接書く。`each` の引数は `(items, row, { key })`

## 開発

```sh
npm install
npm test        # シグナル / コンパイラ / jsdom 上の DOM 統合テスト
npm run size    # ランタイムの min / gzip / brotli サイズ（本番ビルドと開発ビルド）
cd example && npm install && npm run dev
cd bench && npm install && npx playwright install chromium && npm run build   # thane のビルド用に Bun も npm で入る
node check.mjs        # 5 実装が同じ DOM 結果になるか
node bench.mjs 9      # 速度（サンプルごとに新しいページ、中央値）。IMPLS=vanji,solid で対象を絞れる
node memory.mjs       # メモリ（強制 GC 後。V8 の JS ヒープ + Blink のヒープ）
```

## ベンチマーク（素の JS / lit-html / Solid / Svelte / thane と比較）

対象: 素の JavaScript（手書きの DOM 操作、下限の目安）、vanji、lit-html 3.3.3（`repeat`）、solid-js 1.9.20（`<For>` + `createSelector`）、svelte 5.59.2（runes、`flushSync` で同期化）、thane 0.2.0（`repeat` + キー、作者の js-framework-benchmark 実装と同じ書き方。thane 自身の CLI を Bun で動かしてビルド）。
環境: Apple M5（10 コア）、Chromium 159（Playwright のフル版をヘッドレスで起動）。ページ読み込み 1 回 = 1 サンプルで、9 サンプル（10,000 行作成は 5 サンプル）の中央値。`bench.mjs 9` を 3 回実行し、その 3 つの中央値の真ん中を載せている。
軽い操作（更新・選択・入れ替え・1 行削除）は、ページ内で 10 回繰り返した中央値を 1 サンプルとする。タイマーの精度は 5µs（cross-origin isolation が有効なため）。

スクリプト時間（フレームワーク自身の処理、ms）:

| 操作 | 素の JS | vanji | lit-html | Solid | Svelte | thane |
| --- | --- | --- | --- | --- | --- | --- |
| 1,000 行作成 | 1.53 | 1.50 | 4.25 | 2.54 | 3.27 | 1.51 |
| 1,000 行置換 | 2.85 | 2.92 | 6.07 | 3.87 | 5.08 | 2.88 |
| 10 行おきに更新 | 0.040 | 0.080 | 0.180 | 0.125 | 0.200 | 0.065 |
| 行の選択 | 0.010 | 0.025 | 0.140 | 0.050 | 0.340 | 0.015 |
| 2 行入れ替え | 0.025 | 0.055 | 0.185 | 0.175 | 0.245 | 0.040 |
| 1 行削除 | 0.020 | 0.055 | 0.160 | 0.080 | 0.185 | 0.045 |
| 1,000 行に 1,000 行追加 | 1.49 | 1.54 | 4.29 | 2.68 | 3.52 | 1.50 |
| 1,000 行クリア | 1.41 | 1.43 | 1.97 | 1.59 | 1.76 | 1.46 |
| 10,000 行作成 | 14.2 | 15.8 | 34.3 | 21.1 | 27.8 | 15.4 |

合計時間（スクリプト + スタイル計算 + レイアウト、ms）:

| 操作 | 素の JS | vanji | lit-html | Solid | Svelte | thane |
| --- | --- | --- | --- | --- | --- | --- |
| 1,000 行作成 | 15.1 | 15.3 | 17.9 | 16.1 | 17.5 | 15.0 |
| 1,000 行置換 | 12.5 | 12.5 | 15.8 | 13.4 | 14.5 | 12.7 |
| 10 行おきに更新 | 3.29 | 3.40 | 3.49 | 3.40 | 3.50 | 3.25 |
| 行の選択 | 0.055 | 0.065 | 0.245 | 0.085 | 0.385 | 0.055 |
| 2 行入れ替え | 1.14 | 1.12 | 1.36 | 1.28 | 1.34 | 1.19 |
| 1 行削除 | 1.06 | 1.08 | 1.22 | 1.08 | 1.23 | 1.04 |
| 1,000 行に 1,000 行追加 | 12.4 | 12.5 | 15.3 | 13.3 | 14.0 | 12.3 |
| 1,000 行クリア | 1.47 | 1.50 | 2.12 | 1.65 | 1.83 | 1.53 |
| 10,000 行作成 | 112.5 | 113.6 | 137.7 | 118.0 | 126.5 | 111.3 |

メモリ（描画・レイアウト後に強制 GC してからの増分。環境は上と同じ。`memory.mjs` を 3 回実行した中央値）。
「合計」は V8 の JS ヒープと Blink のヒープ（DOM ノード・イベントリスナーなど。CDP の `Runtime.getHeapUsage` の embedderHeapUsedSize）の和です。1,000 行の Blink ヒープと、10,000 行の vanji・thane・Solid は、3 回のうち 1 回が ±350〜600KB ずれることがあります（GC のタイミングと推測、未特定）:

| 指標 | 素の JS | vanji | lit-html | Solid | Svelte | thane |
| --- | --- | --- | --- | --- | --- | --- |
| 10,000 行: 合計（JS + Blink） | 72,458KB | 72,709KB | 89,406KB | 81,625KB | 84,107KB | 72,559KB |
| 10,000 行: うち JS ヒープ | 1,703KB | 1,951KB | 7,089KB | 9,620KB | 13,201KB | 1,788KB |
| 10,000 行: うち Blink ヒープ | 70,755KB | 70,757KB | 82,317KB | 72,005KB | 70,906KB | 70,772KB |
| 1,000 行: 合計（JS + Blink） | 7,606KB | 7,678KB | 9,081KB | 8,540KB | 8,891KB | 7,642KB |
| 1,000 行: うち JS ヒープ | 221KB | 293KB | 744KB | 1,057KB | 1,516KB | 243KB |
| 参考: `measureUserAgentSpecificMemory`（10,000 行） | 10,913KB | 11,168KB | 23,511KB | 19,008KB | 22,586KB | 11,017KB |

読み方の注意:

- **絶対値は 3 回の実行で 10〜28% ぶれます**（重い操作）。同じ回・同じ操作の中では実装がそろって動くので、実装どうしは素の JS との比で比べてください。ぶれの原因は未特定です（Headless Shell 版では 5% 以内でした）。
- 0.1ms 未満の値（更新・選択・入れ替え・1 行削除のスクリプト時間）は、タイマーの 5µs 刻みに対して数刻みしかなく、比は粗くなります。
- **vanji v2（2026-12、thane を参考にした作り直し）の前後**（スクリプト時間の素の JS 比、各 3 回）:

| 操作 | v1 | v2 | thane |
| --- | --- | --- | --- |
| 1,000 行作成 | 1.26〜1.32 | 0.97〜1.21 | 0.94〜1.08 |
| 1,000 行置換 | 1.42〜1.44 | 0.98〜1.04 | 0.98〜1.07 |
| 10 行おきに更新 | 1.67〜1.88 | 1.89〜2.00 | 1.44〜1.62 |
| 行の選択 | 1.50〜1.50 | 1.67〜2.50 | 0.67〜1.50 |
| 2 行入れ替え | 2.75〜3.25 | 2.00〜2.20 | 1.60〜1.80 |
| 1 行削除 | 2.33〜2.67 | 2.75〜3.33 | 2.25〜3.00 |
| 1,000 行に 1,000 行追加 | 1.82〜1.83 | 1.00〜1.05 | 0.91〜1.03 |
| 1,000 行クリア | 1.08〜1.10 | 1.00〜1.04 | 1.01〜1.06 |
| 10,000 行作成 | 1.43〜1.50 | 1.05〜1.15 | 1.03〜1.14 |

  重い操作は素の JS・thane とほぼ同じになりました。10 行おきの更新は v1 より遅いままです（0.075 → 0.080ms、thane 0.065ms）。1 行削除は差分処理の先頭・末尾の比較を軽くして v1 と thane の間まで戻りました（v1 0.040ms、v2 0.055ms、thane 0.045ms）。どちらも v2 のベンチマーク実装がイミュータブル更新（配列を作り直し、キーで比べる）になったことが主な理由です。JS ヒープは 10,000 行で 6,840KB → 1,951KB です。
- レイアウト時間はフレームワークの差ではありません。トレースで確認すると、4 実装ともブラウザが再計算する対象は同数です（1 行削除: 9,996 個中 6 個、1,000 行作成: 10,006 個）。
- 以前の 1 コア環境（Chromium 153）では、合計時間の「1,000 行作成」で lit-html が最速に見え、lit-html の置換・クリアが 100ms を超えていました。複数コアのこの環境ではどちらも再現しません。
- 素の JS・Solid・Svelte・thane・vanji はクリックイベントを委譲します（素の JS・thane・vanji は `<tbody>` に 1 つ、Solid・Svelte は `document`）。lit-html だけ行ごとに `addEventListener` しています。
- vanji と thane は行をただのオブジェクトにしてイミュータブルに更新し、Solid は行ごとにラベルのシグナルを持たせています（それぞれのフレームワークの定石）。
- メモリの大半（約 9 割）は Blink のヒープで、DOM ノードの数でほぼ決まります。`measureUserAgentSpecificMemory` は Blink のヒープを含まないので参考値です。
- ブラウザは `bench/browser.mjs` で起動し、全スクリプトで Playwright のフル版 Chromium を使います。別のバイナリは `CHROME_PATH` で指定できます。
- 調査用スクリプト: `profile.mjs`（操作単位の CPU プロファイル。`npx vite build --minify false --outDir dist-prof` が必要）、`trace.mjs`（レイアウト対象数）、`trace-gc.mjs`（経過時間と CPU 時間の比較）、`trace-threads.mjs`（他スレッドの稼働）、`layout-lab.mjs`（フレームワークなしの DOM 実験）。

## 構成

```
src/signals.js      リアクティブコア
src/dom.js          DOM ランタイム（template / insert / 汎用 each / when / mount）
src/list.js         リストの高速な経路（コンパイラが行テンプレートから作る仕様で動く）
src/internal.js     コンパイル済みコードが使うヘルパー（非公開 API）
src/dev.js          開発フラグ（本番ビルドではプラグインが false にする）
compiler/           コンパイラ（index / template / list / ast）と Vite / Rollup プラグイン
llms.txt            AI 向け全仕様
docs/design-v2.md   v2 の設計（thane を参考にした作り直し）
example/            Vite + TypeScript のサンプル
site/               GitHub Pages のサイト（vanji 製。`main` / `master` に push すると .github/workflows/pages.yml が公開）
bench/              素の JS / lit-html / Solid / Svelte / thane との比較ベンチマーク
```

## 未実装

HMR の状態保持、SSR。

## ライセンス

MIT
