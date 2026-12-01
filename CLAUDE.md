# hayate（仮称）— プロジェクト引き継ぎ

Lit 風の `html` 記法 + シグナル + 事前コンパイルの、超軽量 UI フレームワーク。
このファイルは、これまでの経緯・設計判断・既知の問題・次の作業をまとめたもの。作業前に必ず読むこと。

## 目標（優先順）

1. **速い**: lit-html より明確に速く、Solid / Svelte と同等以上。素の JS にできるだけ近づける
2. **省メモリ**: 比較対象のフレームワークの中で最小を維持する
3. **軽量**: ランタイムは gzip 数 KB
4. **AI が扱いやすい**: API が小さく、ルールが 1 つで、誤りはコンパイル時に修正案つきで報告される

## 確定している設計判断（変更する場合は必ず相談）

- ビルド必須（Vite / Rollup プラグイン）。実行時のテンプレート解析はしない
- Lit 互換は不要。SSR / ハイドレーションは対象外
- WebComponents は任意（`define()` でラップできるだけ）
- コンポーネントは DOM を返すただの関数で、1 回だけ実行される
- **唯一のルール**: テンプレートの穴（`${}`）に関数を渡せばリアクティブ、値なら静的。シグナルは関数
- コンパイラは最適化だけを行い、JavaScript の意味を変えない（`${count()}` を勝手にリアクティブにしない）
- エフェクトは書き込み直後に同期実行（`batch()` でまとめられる）
- **イベントは既定で委譲する**（2026-12 に決定）。バブリングして composed な UI イベント（click・input・keydown・pointer / mouse 系・focusin / focusout）の `@event` は `document` の 1 リスナーへ委譲。それ以外のイベントと `@event.native` は要素への素の `addEventListener`。修飾子は `.native` だけ
- **ハンドラはクロージャと `[fn, data]` の両方を書ける**（2026-12 に決定）。`@click=${[fn, data]}` は `fn(data, e)` を呼び、行ごとのクロージャを作らない。配列リテラルで要素ちょうど 2 つに限る。ベンチマークの hayate は Solid と同じくクロージャで書く（`[fn, data]` 版は合計メモリ 1,000 行で約 −61KB、10,000 行で約 −545KB、速度はぶれの範囲内）
- 状態更新はイミュータブル（`list.update(l => [...l, x])`）
- 名前 `hayate` は仮（npm で使用済み）。改名時は package.json と、プラグインの `moduleName` を合わせる

## 構成

```
src/signals.js      リアクティブコア（signal / computed / effect / selector / 所有権）
src/dom.js          DOM ランタイム（template / insert / reconcile / each / when / mount / define）
src/internal.js     コンパイル済みコードが import するヘルパー（非公開 API）
src/index.js        公開 API（14 関数）
src/index.d.ts      型定義
compiler/index.js   コンパイラ本体（acorn + magic-string）
compiler/parse-html.js  テンプレート用の厳格な HTML パーサ
compiler/vite.js    Vite / Rollup プラグイン
llms.txt            AI 向けの全仕様（API を変えたら必ず更新）
test/               node:test + jsdom（52 件）
example/            Vite + TypeScript のサンプル
bench/              素の JS / lit-html / Solid / Svelte との比較ベンチマークと調査スクリプト
```

## コマンド

```sh
npm install
npm test              # 全テスト。変更後は必ず通すこと
npm run size          # ランタイムの min / gzip / brotli

cd bench
npm install
npx playwright install chromium     # 初回のみ
npx vite build
node check.mjs        # 5 実装が同じ DOM 結果になるか（実装を変えたら必ず実行）
node bench.mjs 9      # 速度。IMPLS=hayate,solid や CASES=4,5 で絞れる
node memory.mjs       # メモリ（jsBlinkKB = JS ヒープ + Blink ヒープで比べる）
```

- `bench/` は `hayate` を `file:..` で参照している（シンボリックリンク）。ランタイムを変えたら `npx vite build` し直すだけでよい
- ブラウザは全スクリプトとも `bench/browser.mjs` の `launch()` で起動する。既定は Playwright のフル版 Chromium をヘッドレスで（`channel: 'chromium'`）。Playwright 既定の Headless Shell 版は `measureUserAgentSpecificMemory` が使えず、合計メモリを測れないため。別のバイナリを使う場合だけ `CHROME_PATH` 環境変数で指定する

## 内部実装の要点（読まないとはまる箇所）

### signals.js

- グラフのノードは 13 フィールドの同一形状オブジェクト: `f` 関数、`v` 値、`s` 状態（0 CLEAN / 1 CHECK / 2 DIRTY）、`src` 依存先、`obs` 購読者、`e` 種別（0 computed・スコープ / 1 内部エフェクト / 2 ユーザーエフェクト）、`o` 所有ノード、`c` クリーンアップ、`p` 親オーナー、`x` 破棄済み、`h` `a` `b` バインディング用
- **形状を揃えるため、ノードは必ず `make()` で作る**。プロパティの後付けは禁止（隠しクラスが分かれて遅くなる）
- **シグナルは関数オブジェクト 1 個で、それ自体がノード**（`s.v` `s.obs` を関数に持たせる）。`set` / `update` / `peek` は共有関数で `this` を使う。そのため `promise.then(s.set)` のように切り離すと実行時エラーになる（コンパイラが警告を出す）
- `src` / `obs` / `o` / `c` は **`null | 単体 | 配列（obs は Set）`** の 3 形態。「ちょうど 1 個」の場合に何も確保しないための省メモリ策。触るときは必ず 3 形態を扱う
- テンプレートのバインディングは `bind(h, f, a, b)` で作る。対象要素などをノードの `a` `b` に持たせ、共有ハンドラ `h(node)` が処理する（バインディングごとのクロージャを作らないため）
- `run()` は親オーナーを先に更新する。親が再実行されると子は破棄されるので、古い子が走らない
- 実行中の computation は暗黙の batch として扱う（`depth++`）。エフェクト内の書き込みは、そのエフェクトの終了後に反映される
- `selector(source)` はキーごとの小さなノードを `Map` に持ち、変化前後の 2 キーだけ通知する。購読者のいなくなったキーは、サイズが閾値を超えたときにまとめて掃除する

### dom.js

- `insert(parent, value, marker)`: `marker` が `null` なら「その要素の唯一の子」を意味する（コンパイラが保証）。この場合、空にするとき `textContent = ''` を使う
- `place()` が返す「現在 DOM にあるもの」は `undefined | Node | Node[]`。エフェクトノードの `v` に保持する
- `reconcile(parent, a, b, end, head, tail)`: 先頭一致・末尾一致・両端入れ替えを処理し、残りは Set + 後ろからの挿入。**残る行が 1 つも無く、範囲が全体なら `textContent = ''` で一括削除**
- **`each()` の差分は 3 段階**: (1) 先頭・末尾の不変部分は `items` と `prevItems` の配列比較だけで飛ばす（行オブジェクトにも Map にも触らない）、(2) 変化した窓の中で両端入れ替えを検出、(3) 残りだけ Map でキー照合。不変部分は `slice` / `concat` のネイティブコピーで引き継ぐ
- `each()` の行は「スコープノード 1 個」: `v` = アイテム、`a` = DOM ノード（複数なら配列）、`b` = index シグナル（`row` が第 2 引数を宣言したときだけ）、`h` = 訪問スタンプ
- 重複キーは `map.size !== n` で検出する（行ごとの `has()` を避けるため）
- **`hint`（モジュール変数）**: `each()` が「返した配列はフラットなノード列である」「前回の出力に対して先頭 h 個・末尾 t 個は不変」を `place()` / `reconcile()` に伝える。`cur === hint.p` のときだけ `h` / `t` を使う（`each` の結果を別の関数で包んでいる場合の安全策）。ネストした `each` では内側が先に上書きするが、外側の `done()` が最後に呼ばれるので整合する
- 行が複数ノード（フラグメント）の場合は `multi` カウンタで追跡し、`hint.a` を無効にして `flat()` 経由にする
- **イベント委譲**: `on(el, type, h)` は `el.$$type = h` を置き、種類ごとに初回だけ `document` にリスナーを登録する。`dispatch` は `composedPath()` を `document` の手前までたどり、ハンドラを持つ要素ごとに `currentTarget` を差し替えて呼ぶ（`Object.defineProperty`、終わったら `delete`）。`e.cancelBubble` で止まる。`[fn, data]` は `on(el, type, fn, data)` で `el.$$typeData` に data を置き、`$$typeData` があれば `fn.call(el, data, e)` で呼ぶ（引数が 4 つかどうかで判定するので、data が undefined でもよい）。委譲しない場合は `bound(fn, data)` で包む。`disabled` な要素のハンドラは飛ばす（Solid と同じ）。ハンドラの例外は捕まえて `setTimeout` で投げ直し、他のハンドラを止めない（素のリスナーと同じ）。どのイベントを委譲するかはコンパイラの `DELEGATED`（compiler/index.js）で決まる。change / submit は composed でないため、touch* / wheel は document のリスナーが passive 扱いになるため対象外
- `template(html, kind)` の `kind`: 1 = ルートが複数（DocumentFragment を返す）、2 = SVG 断片、4 = カスタム要素を含む（`importNode` を使う）

### compiler

- `html` テンプレートを「テンプレート複製 + `firstChild` / `nextSibling` での直接参照 + バインディング呼び出し」の IIFE に変換する
- 兄弟のある穴は `<!>`（空コメント）をマーカーにする。要素の唯一の子である穴はマーカーなし
- 引数なし・式本体のアロー関数リテラル（`() => expr`）は、エフェクトにインライン展開する
- **ブラウザが HTML を自動補正する書き方はコンパイルエラーにする**（`<table>` 直下の `<tr>`、`<p>` 内のブロック要素、閉じ忘れなど）。静的 HTML はパーサの AST から再生成しており、補正が入るとノード参照のパスがずれるため
- テンプレート直下（ルート）の穴は禁止（フラグメントの追跡が複雑になるため。要素で包ませる）
- `@type=${h}` は `DELEGATED` に入っていれば `_$on(el, type, h)`、それ以外と `.native` は `el.addEventListener(type, h)`。穴が配列リテラルなら、コンパイル時に分解して `_$on(el, type, fn, data)` / `addEventListener(type, _$bound(fn, data))` にする（実行時に配列を作らない）。要素数が 2 でない配列と未知の修飾子はコンパイルエラー
- lint 警告は 2 種類: 穴の中でシグナルを直接呼んでいる（`${count()}`）、`s.set` などを呼ばずに渡している
- 入力は素の JavaScript。TypeScript は Vite が先に JS へ変換するので、プラグインは `enforce` を付けない

## ベンチマークの読み方と、これまでに学んだこと

最新の計測は **Apple M5（10 コア）、Chromium 159（フル版、ヘッドレス）**。それ以前は 1 コアのサンドボックス（Chromium 153 ヘッドレス）で計測していた。以下は必ず踏まえること。

- **絶対値は実行ごとに 10〜28% ぶれる**（フル版 Chromium の重い操作）。同じ回・同じ操作の中では 5 実装がそろって動くので、**素の JS との比で比べる**（例: 1,000 行作成で hayate は 3 回とも 1.41〜1.42 倍）。前後比較も比で行い、`bench.mjs` は 1 回でなく 3 回実行する。ぶれの原因は未特定（Headless Shell 版では 5% 以内だった）
- **タイマーの精度は 5µs**（プレビューサーバが COOP/COEP を付けて cross-origin isolation が有効なため）。`bench.mjs` は小数 3 桁で出力する。0.1ms 未満の操作は数刻みしかないので、比は粗い
- **1ms 未満の操作を 1 回だけ測ると GC のタイミングを測ってしまう。** 現在の `bench.mjs` は、軽い操作をページ内で 10 回繰り返した中央値を 1 サンプルにしている
- **サンプルごとに新しいページを使う。** 同じページで作成・全削除を繰り返すと、lit-html が極端に遅くなる現象があった（原因未特定）
- **1 コア環境の「合計時間」は信頼できない。** 1 コアでは lit-html が「1,000 行作成」の合計で最速に見え、置換・クリアが 100ms を超えたが、複数コアではどちらも再現しなかった。他スレッドに CPU を譲る待ち時間が実装ごとに違っていたためと考えている。DOM の作り方を変えてもレイアウト時間は変わらないことを `layout-lab.mjs` で確認済み
- Svelte はクリックハンドラの更新をマイクロタスクで反映する。`check.mjs` はクリック後に 1 tick 待ってから DOM を読む
- イベントは lit-html だけ行ごとに `addEventListener`、他の 4 実装は委譲。公平性の注記として残すこと
- 調査用: `profile.mjs`（操作単位の CPU プロファイル。`npx vite build --minify false --outDir dist-prof` が必要）、`trace.mjs`（レイアウト対象数）、`trace-gc.mjs`（経過時間と CPU 時間）、`trace-threads.mjs`（他スレッドの稼働）

### 最新値（10 コア、スクリプト時間、ms。`bench.mjs 9` × 3 回の中央値。イベント委譲を入れた後）

| 操作 | 素の JS | hayate | lit-html | Solid | Svelte | hayate ÷ 素の JS（3 回） | Solid ÷ 素の JS（3 回） |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1,000 行作成 | 1.50 | 2.15 | 4.23 | 2.62 | 3.23 | 1.39〜1.45 | 1.64〜1.78 |
| 1,000 行置換 | 2.94 | 4.25 | 6.15 | 4.04 | 5.32 | 1.40〜1.46 | 1.21〜1.37 |
| 10 行おきに更新 | 0.045 | 0.075 | 0.190 | 0.135 | 0.225 | 1.67〜1.89 | 3.00 |
| 行の選択 | 0.010 | 0.020 | 0.155 | 0.050 | 0.355 | 1.33〜2.00 | 4.00〜5.00 |
| 2 行入れ替え | 0.025 | 0.065 | 0.185 | 0.175 | 0.245 | 2.60〜3.25 | 7.00〜8.50 |
| 1 行削除 | 0.015 | 0.045 | 0.175 | 0.085 | 0.185 | 2.75〜3.00 | 4.50〜5.67 |
| 1,000 行に 1,000 行追加 | 1.48 | 2.67 | 4.34 | 2.67 | 3.40 | 1.81〜1.86 | 1.80〜1.87 |
| 1,000 行クリア | 1.44 | 1.56 | 1.99 | 1.57 | 1.78 | 1.06〜1.12 | 1.09〜1.19 |
| 10,000 行作成 | 14.5 | 20.8 | 33.7 | 21.5 | 27.0 | 1.43〜1.48 | 1.46〜1.58 |

hayate が Solid に負けているのは置換だけ（追加は同程度）。委譲前は追加 1.89〜2.03 倍、10,000 行作成 1.59〜1.82 倍だった。
処理時間の内訳（委譲前、`profile.mjs` と操作単体のプロファイル）: 素の JS との差は、行ごとの管理処理（スコープ・エフェクト・each の差分・place / insert）の JS が約半分、GC が約 3 割で、飛び抜けて重い関数はない。

メモリ（JS ヒープ + Blink ヒープの増分）: 1,000 行で 素の JS 7,606KB / hayate 8,367KB / Solid 8,541KB / Svelte 8,890KB / lit-html 9,271KB、10,000 行で 72,458 / 77,746 / 81,625 / 84,108 / 89,407KB。JS ヒープだけなら hayate 743KB（`[fn, data]` で書くと約 690KB）。
委譲後、10,000 行の V8 JS ヒープが約 430KB 増えた（6,405 → 6,838KB）。**原因は `<a>` 2 万個の JS ラッパーに `$$click` を置くための `PropertyArray`**（1 個約 20B、ヒープスナップショットで 20,000 個 / +390KB を確認）。ただし 1,000 行でスナップショット上は +39KB あるのに JS ヒープの値が変わらない理由は未特定。
**一方で Blink のヒープ（embedder、cppgc）は 10,000 行で約 −3.3MB、1,000 行で約 −0.7MB**（`EventTargetData` / `V8EventListener` / `EventListener` / `RegisteredEventListener` などが消えた）。差し引きで委譲はメモリを減らしている。
**`measureUserAgentSpecificMemory`（`memory.mjs` の totalKB）は Blink のヒープを含まない**（10,000 行で 17MB に対し Blink のヒープは約 71MB）。そのため `memory.mjs` は CDP の `Runtime.getHeapUsage().embedderHeapUsedSize` の増分を blinkKB として取り、**比較には jsBlinkKB（JS ヒープ + Blink ヒープ）を使う**。メモリの約 9 割は Blink のヒープで、DOM ノード数でほぼ決まる。1,000 行では hayate の Blink ヒープが Solid・Svelte より多く、10,000 行では少ない理由は未特定
ランタイムサイズ: 全体で gzip 約 3.8KB、典型的なアプリで約 3.1KB（イベント委譲で約 0.23KB、`[fn, data]` で約 0.06KB 増えた）。

## 次の作業（上から順に）

1. **素の JS との差が大きい操作を詰める**: 追加（約 1.8 倍）・置換（約 1.4 倍、Solid より遅い）・10,000 行作成（約 1.45 倍）。差は行ごとの管理処理と GC に分散しているので、**推測で直さず、先に `profile.mjs` で内訳を取ること**
2. **テンプレート直下の穴の対応**（現在はコンパイルエラー）。フラグメントに開始・終了マーカーを持たせる必要がある
3. サンプルアプリ（`example/`）のブラウザでの動作確認（ビルドまでしか確認していない）
4. ランタイムサイズの削減（エラーメッセージが長い。開発ビルドと本番ビルドの分離を検討）
5. 改名と npm 公開の準備

## 作業ルール

- **変更の前後で必ず計測する。** 速くなったという主張には、同じ条件で取った前後の数値を付ける。差が計測のぶれの範囲なら、そう書く
- **負けている・変わっていない・悪化した結果も、そのまま報告する。** 都合のよい数値だけを選ばない。原因が特定できていないことは「未特定」と書く
- 性能改善は 1 つずつ行い、テスト（`npm test`）と `check.mjs` を通してからコミットする
- `each()` と `reconcile()` を変えたら、ランダム操作テスト（`test/dom.test.js` の最後のテスト）が通ることを確認する。新しい最適化の経路を足したら、その経路を通るテストも足す
- **公開 API の追加・変更は、実装前に相談する。** 変更したら `src/index.d.ts`、`llms.txt`、`README.md` を同時に更新する
- ランタイムを増やす変更では `npm run size` の前後を報告する
- ベンチマークの各実装（`bench/src/`）は、それぞれのフレームワークの定石で書く。hayate だけが有利になる書き方をしない。変えたら `check.mjs` で同じ DOM 結果になることを確認する
