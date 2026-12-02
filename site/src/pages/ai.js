import { html } from '@hidemikimura/vanji';
import { t } from '../state.js';
import { Code } from '../parts/code.js';
import skill from '../samples/skill.txt?raw';

export const Ai = () => html`<article class="ai">
  <h1>${t({ en: 'For AI assistants', ja: 'AI アシスタント向け' })}</h1>
  <p class="lead">${t({
    en: 'vanji is designed to be written by AI as well as by people: a small API, one rule, and compile errors that say how to fix them. Two files help an assistant write correct code from the start.',
    ja: 'vanji は、人だけでなく AI も書きやすいように作っています。API が小さく、ルールは 1 つで、コンパイルエラーは直し方を示します。次の 2 つのファイルを使うと、AI アシスタントが最初から正しいコードを書けます。',
  })}</p>

  <section>
    <h2>llms.txt</h2>
    <p>${t({
      en: 'The whole API and the common mistakes in about 150 lines. It ships in the package (node_modules/@hidemikimura/vanji/llms.txt) and is served here too. Point any assistant at it before it writes vanji code.',
      ja: '全 API とよくある誤りを約 150 行にまとめたファイルです。パッケージに同梱され（node_modules/@hidemikimura/vanji/llms.txt）、このサイトでも公開しています。vanji のコードを書かせる前に、AI に読ませてください。',
    })}</p>
    <p><a class="button" href="llms.txt">${t({ en: 'Open llms.txt', ja: 'llms.txt を開く' })}</a></p>
  </section>

  <section>
    <h2>${t({ en: 'Claude Code skill', ja: 'Claude Code の skill' })}</h2>
    <p>${t({
      en: 'A skill with the setup, the rule, patterns for lists, forms, data loading and third-party libraries, the common mistakes, and how to check the work. Copy it into your project and Claude Code uses it whenever it writes vanji code.',
      ja: '導入方法、ルール、リスト・フォーム・データ読み込み・外部ライブラリの書き方、よくある誤り、確認の手順をまとめた skill です。プロジェクトにコピーすると、Claude Code が vanji のコードを書くときに使います。',
    })}</p>
    ${Code(skill, 'Terminal')}
    <p>${t({
      en: 'Before release, two agents that had never seen vanji built a kanban board and a product list from the skill alone; both compiled and worked on the first try.',
      ja: '公開前に、vanji を知らない 2 つのエージェントが skill だけを頼りにカンバンと商品一覧を作り、どちらも最初からコンパイルが通って動きました。',
    })}</p>
  </section>
</article>
`;
