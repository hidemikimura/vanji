# hayate（仮称）

Lit 風の `html` 記法 + シグナル + 事前コンパイルの、超軽量 UI フレームワーク。

- **ビルド必須**: `html` テンプレートはビルド時に「テンプレート複製 + ノード直接参照 + エフェクト」へ変換される。実行時のテンプレート解析・差分比較なし
- **軽量**: ランタイム全体で gzip 約 3.6KB（リスト付きの典型的なアプリで約 3.0KB、カウンター程度なら約 2.1KB）。`npm run size` で計測
- **省メモリ**: 1,000 行の表の合計メモリは、比較した 4 つ（lit-html / Solid / Svelte）の中で最小（下記ベンチマーク）
- **WebComponents は任意**: コンポーネントは DOM を返すただの関数。必要なら `define()` で Custom Element 化
- **AI が扱いやすい**: 公開 API は 14 関数、ルールは 1 つ、誤りはコンパイル時に修正案つきで報告。全仕様は `llms.txt` 1 ファイル
- 対象外: Lit 互換、SSR / ハイドレーション

> 名前は仮です（npm の `hayate` は使用済み）。変更時は package.json の `name` と、プラグインの `moduleName` オプションを合わせてください。

## 使い方

```js
// vite.config.js
import hayate from 'hayate/vite';
export default { plugins: [hayate()] };
```

```js
import { html, signal, computed, each, mount } from 'hayate';

const Counter = () => {
  const count = signal(0);
  const double = computed(() => count() * 2);
  return html`
    <button @click=${() => count.update(n => n + 1)}>
      ${count} (x2 = ${double})
    </button>`;
};

mount(Counter, document.getElementById('app'));
```

TypeScript は Vite が先に JS へ変換するので、そのまま `.ts` で書けます（`example/` 参照）。

## たった 1 つのルール

**穴（`${}`）に関数を渡せばリアクティブ、値を渡せば静的。** シグナルは関数なので、そのまま渡す。

```js
html`<p>${count}</p>`              // 更新される
html`<p>${() => count() * 2}</p>`  // 更新される
html`<p>${count()}</p>`            // 1 回読むだけ（コンパイラが警告）
```

## 記法

| 記法 | 意味 |
| --- | --- |
| `<p>${v}</p>` | テキスト / ノード / 配列 / `null`・`false` は何も出さない |
| `href=${v}` | 属性（`null` / `undefined` で削除） |
| `class="a ${v}"` | 固定文字列と混在した属性 |
| `?disabled=${v}` | 真偽値属性 |
| `.value=${v}` | DOM プロパティ |
| `@click=${fn}` | イベント（素の `addEventListener`） |
| `ref=${el => …}` | 要素の参照（生成時に 1 回） |

## API

| 関数 | 説明 |
| --- | --- |
| `signal(v)` | `s()` 読み取り、`s.set(v)`、`s.update(fn)`、`s.peek()` |
| `computed(fn)` | 派生値。遅延評価・キャッシュ・結果が同じなら伝播しない |
| `effect(fn)` | 即実行し、依存が変わるたび同期的に再実行。停止関数を返す |
| `batch(fn)` / `untrack(fn)` | 更新の一括化 / 購読しない読み取り |
| `onCleanup(fn)` / `onMount(fn)` | 破棄時 / DOM 接続後 |
| `root(fn)` | 手動の所有スコープ |
| `selector(source)` | 選択状態の O(1) 判定。変わる前後の 2 行だけ更新 |
| `each(list, key, row)` | キー付きリスト。並べ替えは DOM 移動のみ |
| `when(cond, yes, no?)` | 条件分岐。真偽が反転したときだけ作り直す |
| `mount(Component, el)` | 描画。アンマウント関数を返す |
| `define(tag, Component, { attrs, shadow })` | 任意: Custom Element 化 |

状態はイミュータブルに更新します（`list.update(l => [...l, x])`）。行内の細かい更新は、アイテムにシグナルを持たせます。

## コンパイル結果の例

```js
html`<button @click=${inc}>Count: ${count}!</button>`
```
```js
const _tmpl$0 = _$template("<button>Count: <!>!</button>");
(() => {
  const _r = _tmpl$0(), _e0 = _r.firstChild.nextSibling;
  _r.addEventListener("click", inc);
  _$insert(_r, count, _e0);
  return _r;
})()
```

## 制約（コンパイルエラーになる）

- 非 void 要素は必ず閉じる（`<div />` は可）
- テンプレート直下に `${}` を置けない（要素で包む）
- 動的タグ名・属性スプレッド不可、`<textarea>` 等の中の `${}` 不可
- `<tr>` は `<tbody>` 等の中、`<p>` の中にブロック要素不可
- 穴の中で直接 `await` 不可

## 開発

```sh
npm install
npm test        # シグナル / コンパイラ / jsdom 上の DOM 統合テスト
npm run size    # ランタイムの min / gzip / brotli サイズ
cd example && npm install && npm run dev
cd bench && npm install && npx playwright install chromium && npx vite build
node bench.mjs 5      # 速度（サンプルごとに新しいページ、中央値）。IMPLS=hayate,solid で対象を絞れる
node memory.mjs       # メモリ（強制 GC 後）。合計の計測にフル版 Chromium を使う
```

## ベンチマーク（素の JS / lit-html / Solid / Svelte と比較）

対象: 素の JavaScript（手書きの DOM 操作、下限の目安）、hayate、lit-html 3.3.3（`repeat`）、solid-js 1.9.20（`<For>` + `createSelector`）、svelte 5.59.2（runes、`flushSync` で同期化）。
環境: Chromium 153（ヘッドレス、サンドボックス、1 コア）。ページ読み込み 1 回 = 1 サンプルで、5 サンプルの中央値。
軽い操作（更新・選択・入れ替え・1 行削除）は、ページ内で 10 回繰り返した中央値を 1 サンプルとする。

スクリプト時間（フレームワーク自身の処理、ms）:

| 操作 | 素の JS | hayate | lit-html | Solid | Svelte |
| --- | --- | --- | --- | --- | --- |
| 1,000 行作成 | 10.5 | 14.4 | 16.7 | 28.2 | 25.3 |
| 1,000 行置換 | 10.8 | 19.6 | 130.1 | 16.6 | 18.1 |
| 10 行おきに更新 | 0.17 | 0.39 | 0.61 | 0.47 | 0.81 |
| 行の選択 | 0.03 | 0.04 | 0.28 | 0.12 | 1.12 |
| 2 行入れ替え | 0.07 | 0.25 | 0.60 | 0.54 | 0.48 |
| 1 行削除 | 0.06 | 0.15 | 0.57 | 0.19 | 0.37 |
| 1,000 行に 1,000 行追加 | 7.9 | 14.1 | 29.2 | 14.1 | 13.1 |
| 1,000 行クリア | 6.1 | 8.9 | 111.8 | 9.6 | 5.3 |
| 10,000 行作成 | 102.3 | 159.5 | 185.8 | 139.2 | 208.6 |

合計時間（スクリプト + スタイル計算 + レイアウト、ms。1 コア環境のため待ち時間を含み、ぶれが大きい）:

| 操作 | 素の JS | hayate | lit-html | Solid | Svelte |
| --- | --- | --- | --- | --- | --- |
| 1,000 行作成 | 85.5 | 73.5 | 59.9 | 87.9 | 81.3 |
| 1,000 行置換 | 49.0 | 58.4 | 176.9 | 54.7 | 60.0 |
| 10 行おきに更新 | 14.4 | 14.1 | 16.5 | 15.6 | 17.0 |
| 行の選択 | 0.14 | 0.17 | 0.94 | 0.21 | 1.27 |
| 2 行入れ替え | 2.8 | 3.8 | 4.8 | 3.8 | 3.8 |
| 1 行削除 | 2.6 | 3.1 | 3.9 | 2.8 | 3.2 |
| 1,000 行に 1,000 行追加 | 64.2 | 68.9 | 93.4 | 68.4 | 72.1 |
| 1,000 行クリア | 6.2 | 9.0 | 113.2 | 9.6 | 5.4 |
| 10,000 行作成 | 608.0 | 672.3 | 660.5 | 664.4 | 742.2 |

メモリ（描画・レイアウト後に強制 GC してからの増分）:

環境: Apple M5（10 コア）、Chromium 159（Playwright のフル版をヘッドレスで起動）。`memory.mjs` を 3 回実行した中央値で、ばらつきは ±10KB 以内。

| 指標 | 素の JS | hayate | lit-html | Solid | Svelte |
| --- | --- | --- | --- | --- | --- |
| 1,000 行: 合計（JS + DOM） | 1,135KB | 1,649KB | 2,362KB | 1,974KB | 2,429KB |
| 1,000 行: JS ヒープ | 221KB | 743KB | 746KB | 1,057KB | 1,513KB |
| 1,000 行: DOM ノード数 | 10,000 | 9,900 | 20,000 | 10,000 | 10,000 |
| 10,000 行: 合計（JS + DOM） | 10,913KB | 15,782KB | 23,510KB | 19,009KB | 22,581KB |

読み方の注意:

- 重い操作（作成・置換・追加・クリア）は 1 回実行の値で、実行ごとに数 ms〜10ms 程度ぶれます。hayate・Solid・Svelte の差はほぼ誤差の範囲です。
- レイアウト時間はフレームワークの差ではありません。トレースで確認すると、4 実装ともブラウザが再計算する対象は同数です（1 行削除: 9,996 個中 6 個、1,000 行作成: 10,006 個）。
- 「1,000 行作成」の合計で lit-html が速く見えるのは、計測環境が 1 コアだったためです。スタイル計算 + レイアウトでメインスレッドが実際に使った CPU 時間は 4 実装とも約 29〜31ms で同じでした。差は「他のスレッド・プロセスに CPU を譲って待っていた時間」（lit-html 約 17ms、他は約 33〜37ms）です。DOM の作り方（空白ノード、コメントマーカー、`importNode`、`textContent` など）を 1 つずつ変えた実験（`layout-lab.mjs`）でも、レイアウト時間は変わりませんでした。複数コアのマシンではこの差は縮むはずですが、未確認です。
- 素の JS・Solid・Svelte はクリックイベントを委譲します（素の JS は `<tbody>` に 1 つ）。hayate と lit-html は行ごとに `addEventListener` しています。
- 素の JS は行ごとのリアクティブな仕組みを持たないため、JS ヒープの差（約 0.5KB/行）がフレームワークを使う対価の目安です。
- lit-html の置換・クリアは、公開されている他のベンチマークより大幅に遅く、この環境固有の可能性があります。
- 調査用スクリプト: `profile.mjs`（操作単位の CPU プロファイル。`npx vite build --minify false --outDir dist-prof` が必要）、`trace.mjs`（レイアウト対象数）、`trace-gc.mjs`（経過時間と CPU 時間の比較）、`trace-threads.mjs`（他スレッドの稼働）、`layout-lab.mjs`（フレームワークなしの DOM 実験）。

## 構成

```
src/signals.js      リアクティブコア
src/dom.js          DOM ランタイム（template / insert / each / when / mount / define）
src/internal.js     コンパイル済みコードが使うヘルパー（非公開 API）
compiler/           コンパイラと Vite / Rollup プラグイン
llms.txt            AI 向け全仕様
example/            Vite + TypeScript のサンプル
bench/              素の JS / lit-html / Solid / Svelte との比較ベンチマーク
```

## 未実装

イベント委譲、ルート直下の穴、HMR の状態保持、SSR。
