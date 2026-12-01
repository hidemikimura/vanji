# hayate（仮称）

Lit 風の `html` 記法 + シグナル + 事前コンパイルの、超軽量 UI フレームワーク。

- **ビルド必須**: `html` テンプレートはビルド時に「テンプレート複製 + ノード直接参照 + エフェクト」へ変換される。実行時のテンプレート解析・差分比較なし
- **軽量**: ランタイム全体で gzip 約 3.8KB（リスト付きの典型的なアプリで約 3.1KB、カウンター程度なら約 2.2KB）。`npm run size` で計測
- **省メモリ**: 10,000 行の表の合計メモリ（JS + Blink のヒープ）は、lit-html / Solid / Svelte より少ない。thane はさらに少ない（下記ベンチマーク）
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
| `@click=${fn}` | イベント（バブリングする UI イベントは `document` への委譲。それ以外は素の `addEventListener`） |
| `@click.native=${fn}` | 要素への素の `addEventListener` |
| `@click=${[fn, data]}` | `fn(data, e)` を呼ぶ（行ごとにクロージャを作らない） |
| `ref=${el => …}` | 要素の参照（生成時に 1 回） |

### イベント

click・input・keydown・pointer 系・mouse 系など、バブリングして Shadow DOM の境界も越える UI イベントは、種類ごとに `document` に置いた 1 つのリスナーへ委譲します（要素ごとの `addEventListener` をしません）。ハンドラは target から外側へ順に呼ばれ、`this` と `e.currentTarget` はそのハンドラの要素になり、`e.stopPropagation()` で外側の hayate のハンドラは止まります。無効（disabled）な要素のハンドラは呼ばれず、1 つのハンドラが例外を投げても他のハンドラは呼ばれます（例外は報告されます）。それ以外のイベント（focus・blur・change・submit・scroll・独自イベントなど）と `.native` を付けたものは、要素に素の `addEventListener` をします。

素のリスナーとの違い（問題になるときは `@click.native` を使う）:

- 委譲されたハンドラは、祖先に素で付けたリスナーより後に呼ばれます。祖先の素のリスナーが `stopPropagation()` すると呼ばれません。
- 要素が `document` の中にあるときだけ呼ばれます（切り離された要素や closed な Shadow DOM の中では呼ばれません）。

ハンドラはクロージャでも、`[fn, data]` の組でも書けます。組の場合は `fn(data, e)` が呼ばれ（`this` は要素）、行ごとにクロージャを作りません。長いリストでは、共有の `fn` と組にするとメモリが減ります（ハンドラ 2 つの行で 1 行あたり約 54B）。組は要素がちょうど 2 つの配列リテラルで書きます。

```js
const select = id => selected.set(id); // 行の外で 1 回だけ定義する
const Row = r => html`<tr><td><a @click=${[select, r.id]}>${r.label}</a></td></tr>`;
```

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
  _$on(_r, "click", inc);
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
- イベントの修飾子は `.native` だけ（`@click.once` などはエラー）
- `@event` に配列を渡すときは、要素がちょうど 2 つの配列リテラル `[fn, data]`

## 開発

```sh
npm install
npm test        # シグナル / コンパイラ / jsdom 上の DOM 統合テスト
npm run size    # ランタイムの min / gzip / brotli サイズ
cd example && npm install && npm run dev
cd bench && npm install && npx playwright install chromium && npm run build   # thane のビルド用に Bun も npm で入る
node check.mjs        # 5 実装が同じ DOM 結果になるか
node bench.mjs 9      # 速度（サンプルごとに新しいページ、中央値）。IMPLS=hayate,solid で対象を絞れる
node memory.mjs       # メモリ（強制 GC 後。V8 の JS ヒープ + Blink のヒープ）
```

## ベンチマーク（素の JS / lit-html / Solid / Svelte と比較）

対象: 素の JavaScript（手書きの DOM 操作、下限の目安）、hayate、lit-html 3.3.3（`repeat`）、solid-js 1.9.20（`<For>` + `createSelector`）、svelte 5.59.2（runes、`flushSync` で同期化）、thane 0.2.0（`repeat` + キー、作者の js-framework-benchmark 実装と同じ書き方。thane 自身の CLI を Bun で動かしてビルド）。
環境: Apple M5（10 コア）、Chromium 159（Playwright のフル版をヘッドレスで起動）。ページ読み込み 1 回 = 1 サンプルで、9 サンプル（10,000 行作成は 5 サンプル）の中央値。`bench.mjs 9` を 3 回実行し、その 3 つの中央値の真ん中を載せている。
軽い操作（更新・選択・入れ替え・1 行削除）は、ページ内で 10 回繰り返した中央値を 1 サンプルとする。タイマーの精度は 5µs（cross-origin isolation が有効なため）。

スクリプト時間（フレームワーク自身の処理、ms）:

| 操作 | 素の JS | hayate | lit-html | Solid | Svelte | thane |
| --- | --- | --- | --- | --- | --- | --- |
| 1,000 行作成 | 1.54 | 2.02 | 4.08 | 2.60 | 3.09 | 1.58 |
| 1,000 行置換 | 2.86 | 4.09 | 6.09 | 4.05 | 4.61 | 2.96 |
| 10 行おきに更新 | 0.040 | 0.075 | 0.180 | 0.125 | 0.205 | 0.065 |
| 行の選択 | 0.010 | 0.015 | 0.160 | 0.050 | 0.355 | 0.015 |
| 2 行入れ替え | 0.020 | 0.060 | 0.180 | 0.170 | 0.250 | 0.040 |
| 1 行削除 | 0.015 | 0.040 | 0.160 | 0.080 | 0.175 | 0.045 |
| 1,000 行に 1,000 行追加 | 1.48 | 2.69 | 4.30 | 2.65 | 3.43 | 1.50 |
| 1,000 行クリア | 1.42 | 1.54 | 1.97 | 1.60 | 1.75 | 1.45 |
| 10,000 行作成 | 14.3 | 21.3 | 34.2 | 21.3 | 28.0 | 15.3 |

合計時間（スクリプト + スタイル計算 + レイアウト、ms）:

| 操作 | 素の JS | hayate | lit-html | Solid | Svelte | thane |
| --- | --- | --- | --- | --- | --- | --- |
| 1,000 行作成 | 15.4 | 15.6 | 17.9 | 16.2 | 16.6 | 15.2 |
| 1,000 行置換 | 12.6 | 13.7 | 15.9 | 13.6 | 14.1 | 12.6 |
| 10 行おきに更新 | 3.33 | 3.43 | 3.53 | 3.42 | 3.48 | 3.31 |
| 行の選択 | 0.050 | 0.055 | 0.245 | 0.090 | 0.400 | 0.055 |
| 2 行入れ替え | 1.15 | 1.23 | 1.36 | 1.32 | 1.41 | 1.23 |
| 1 行削除 | 1.05 | 1.07 | 1.23 | 1.10 | 1.16 | 1.07 |
| 1,000 行に 1,000 行追加 | 12.4 | 13.3 | 15.2 | 13.3 | 14.2 | 12.4 |
| 1,000 行クリア | 1.48 | 1.60 | 2.12 | 1.66 | 1.81 | 1.52 |
| 10,000 行作成 | 106.8 | 112.8 | 129.6 | 112.4 | 119.6 | 105.2 |

メモリ（描画・レイアウト後に強制 GC してからの増分。環境は上と同じ。`memory.mjs` を 3 回実行した中央値）。
「合計」は V8 の JS ヒープと Blink のヒープ（DOM ノード・イベントリスナーなど。CDP の `Runtime.getHeapUsage` の embedderHeapUsedSize）の和です。10,000 行は 3 回の差が ±16KB 以内で安定していますが、1,000 行の Blink ヒープは実行によって ±350KB ぶれるので、1,000 行の合計は目安です:

| 指標 | 素の JS | hayate | lit-html | Solid | Svelte | thane |
| --- | --- | --- | --- | --- | --- | --- |
| 10,000 行: 合計（JS + Blink） | 72,458KB | 77,741KB | 89,404KB | 81,626KB | 84,108KB | 72,558KB |
| 10,000 行: うち JS ヒープ | 1,703KB | 6,840KB | 7,087KB | 9,621KB | 13,202KB | 1,788KB |
| 10,000 行: うち Blink ヒープ | 70,755KB | 70,901KB | 82,317KB | 72,005KB | 70,906KB | 70,770KB |
| 10,000 行: DOM ノード数 | 100,000 | 99,900 | 200,000 | 100,000 | 100,000 | 100,129 |
| 1,000 行: 合計（JS + Blink） | 7,606KB | 7,763KB | 9,431KB | 8,551KB | 8,888KB | 7,642KB |
| 1,000 行: うち JS ヒープ | 221KB | 743KB | 744KB | 1,057KB | 1,513KB | 243KB |
| 参考: `measureUserAgentSpecificMemory`（10,000 行） | 10,919KB | 16,225KB | 23,508KB | 19,015KB | 22,582KB | 11,020KB |

読み方の注意:

- **絶対値は 3 回の実行で 10〜28% ぶれます**（重い操作）。ただし同じ回・同じ操作の中では 5 実装がそろって動くので、素の JS との比はほぼ安定しています（例: 1,000 行作成のスクリプト時間で hayate は 1.39〜1.45 倍、lit-html は 2.75〜2.87 倍）。実装どうしは比で比べてください。ぶれの原因は未特定です（同じマシンで Headless Shell 版を使ったときは 5% 以内でした）。
- 0.1ms 未満の値（更新・選択・入れ替え・1 行削除のスクリプト時間）は、タイマーの 5µs 刻みに対して数刻みしかなく、比は粗くなります。
- 素の JS との差が大きいのは、hayate では追加（スクリプト時間で約 1.8〜1.9 倍、Solid と同程度）と 10,000 行作成・置換（約 1.4〜1.5 倍）です。置換は Solid と同程度です。
- レイアウト時間はフレームワークの差ではありません。トレースで確認すると、4 実装ともブラウザが再計算する対象は同数です（1 行削除: 9,996 個中 6 個、1,000 行作成: 10,006 個）。
- 以前の 1 コア環境（Chromium 153）では、合計時間の「1,000 行作成」で lit-html が最速に見え、lit-html の置換・クリアが 100ms を超えていました。複数コアのこの環境ではどちらも再現せず、lit-html は全操作で最下位か、それに近い位置です。1 コア環境では、他のスレッド・プロセスに CPU を譲って待つ時間が実装ごとに違っていたためと考えています（`trace-threads.mjs`）。
- 素の JS・hayate・Solid・Svelte・thane はクリックイベントを委譲します（素の JS と thane は `<tbody>` に 1 つ、hayate と Solid は `document` に 1 つ）。lit-html だけ行ごとに `addEventListener` しています。
- **thane は、重い操作（作成・置換・追加・クリア）で素の JS の 0.8〜1.1 倍、メモリも素の JS とほぼ同じ**です（スクリプト時間の素の JS 比: 1,000 行作成 0.81〜1.04、追加 1.02、10,000 行作成 1.06〜1.08、置換 1.03〜1.05）。コンパイラが行のテンプレートをまるごと解析して、リスト専用のコードを生成するためです。行ごとのリアクティブなノードを作らず（行ごとに前回の値を覚えるオブジェクト 1 つだけ）、`selected() === row.id ? 'danger' : ''` のような選択の判定はリスト全体で 1 つの購読にまとめ、クリックは `<tbody>` で受けて、セルの位置でハンドラを選びます。行の中身は、アイテムのオブジェクトが入れ替わったときにフィールドを比べて更新するので、イミュータブルな更新が前提です。
- hayate がイベント委譲を既定にしたとき（2026-12）の前後比較（スクリプト時間の素の JS 比、各 3 回）: 10,000 行作成 1.59〜1.82 → 1.43〜1.48 倍、追加 1.89〜2.03 → 1.81〜1.86 倍。他の操作は変化がぶれの範囲内でした。メモリは、V8 の JS ヒープが 10,000 行で約 430KB 増えました（6,405 → 6,838KB）。原因は `<a>` 2 万個の JS ラッパーに `$$click` を置くための `PropertyArray`（1 個約 20B）です（ヒープスナップショットで確認）。一方、リスナーの管理オブジェクトがなくなったため、Blink のヒープは 10,000 行で約 3.3MB、1,000 行で約 0.7MB 減りました（CDP の `Runtime.getHeapUsage` の embedderHeapUsedSize）。差し引きでは減っています。
- メモリの大半（約 9 割）は Blink のヒープで、DOM ノードの数でほぼ決まります。以前の表の「合計（JS + DOM）」（`measureUserAgentSpecificMemory`）は Blink のヒープを含まず、要素やリスナーの数の違いが表れなかったため、参考値に下げました。
- 1,000 行の Blink のヒープは実行ごとに ±350KB ぶれることがあり、実装間の順位もそれで入れ替わります。理由は未特定です。
- 表の hayate はハンドラをクロージャで書いています（Solid も同じ）。`[fn, data]` 形式で書いた版と同じ実行の中で比べると（各 3 回）、JS ヒープは 1,000 行で 743 → 690KB（約 −53KB）、10,000 行で 6,843 → 6,300KB（約 −543KB）でした（Blink のヒープは計測していません）。速度の差はぶれの範囲内でした。
- 素の JS は行ごとのリアクティブな仕組みを持たないため、JS ヒープの差（約 0.5KB/行）がフレームワークを使う対価の目安です。
- ブラウザは `bench/browser.mjs` で起動し、全スクリプトで Playwright のフル版 Chromium を使います（Headless Shell 版は合計メモリを測れないため）。別のバイナリは `CHROME_PATH` で指定できます。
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

ルート直下の穴、HMR の状態保持、SSR。
