import { html } from '@hidemikimura/vanji';
import { t } from '../state.js';
import { Code } from '../parts/code.js';
import { Counter } from '../demos/counter.js';
import { Todo } from '../demos/todo.js';
import { Table } from '../demos/table.js';
import counterSrc from '../demos/counter.js?raw';
import todoSrc from '../demos/todo.js?raw';
import tableSrc from '../demos/table.js?raw';

// Each demo runs from the file shown below it.
const Demo = (title, text, live, src, file) => html`<section class="demo">
  <h2>${t(title)}</h2>
  <p>${t(text)}</p>
  <div class="stage">${live}</div>
  <details>
    <summary>${t({ en: 'Source', ja: 'ソース' })}</summary>
    ${Code(src, file)}
  </details>
</section>`;

export const Demos = () => html`<article class="demos">
  <h1>${t({ en: 'Demos', ja: 'デモ' })}</h1>
  <p class="lead">${t({
    en: 'Each demo is a small vanji module running on this page. Open the source to see the whole file.',
    ja: 'どのデモも、このページで動いている小さな vanji のモジュールです。ソースを開くとファイル全体が見られます。',
  })}</p>
  ${Demo(
    { en: 'Counter', ja: 'カウンター' },
    { en: 'A signal, a computed value, and holes that call them.', ja: 'シグナルと computed、それを呼ぶ穴だけのカウンターです。' },
    Counter(),
    counterSrc,
    'counter.js'
  )}
  ${Demo(
    { en: 'Todo list', ja: 'Todo リスト' },
    { en: 'A keyed list with immutable updates, a form, and when().', ja: 'キー付きのリストとイミュータブルな更新、フォーム、when() の例です。' },
    Todo(),
    todoSrc,
    'todo.js'
  )}
  ${Demo(
    { en: 'A big table', ja: '大きな表' },
    {
      en: 'The benchmark table: create, append, update and swap thousands of rows and see how long the JavaScript took. Selecting a row touches only two rows.',
      ja: 'ベンチマークと同じ表です。数千行の作成・追加・更新・入れ替えをして、JavaScript にかかった時間を確かめられます。行の選択は 2 行しか触りません。',
    },
    Table(),
    tableSrc,
    'table.js'
  )}
</article>`;
