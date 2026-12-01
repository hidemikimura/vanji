import test from 'node:test';
import assert from 'node:assert/strict';
import { compile } from '../compiler/index.js';

const c = body => compile(`import { html, signal, computed } from 'hayate';\n${body}`, { id: 'x.js' });
const fails = (body, re) => assert.throws(() => c(body), e => (assert.match(e.message, re), true));

test('files without html`` are left alone', () => {
  assert.equal(compile(`const a = 1;`), null);
  assert.equal(compile(`import { signal } from 'hayate'; const a = signal(1);`), null);
  assert.equal(compile(`import { html } from 'lit'; html\`<p></p>\`;`), null);
});

test('static template compiles to a single clone call', () => {
  const out = c('export const a = () => html`<p>hi</p>`;');
  assert.match(out.code, /_\$template\("<p>hi<\/p>"\)/);
  assert.match(out.code, /export const a = \(\) => _tmpl\$0\(\);/);
});

test('aliased and namespace imports', () => {
  assert.match(compile("import { html as h } from 'hayate'; h`<p></p>`;").code, /_tmpl\$0\(\)/);
  assert.match(compile("import * as H from 'hayate'; H.html`<p></p>`;").code, /_tmpl\$0\(\)/);
});

test('arrow literals are inlined into effects', () => {
  const out = c('const s = signal(0); html`<p class=${() => s()} .title=${() => s()}></p>`;');
  assert.match(out.code, /_\$effect\(\(\) => \{ _\$setAttr\(_r, "class", \(s\(\)\)\); \}\)/);
  assert.match(out.code, /_r\.title = \(s\(\)\)/);
});

test('errors are located and actionable', () => {
  fails('html`<div><p>x</div>`;', /x\.js:2:0 <\/div> does not match <p>[\s\S]*hint:/);
  fails('html`<div>`;', /<div> is not closed/);
  fails('html`<table><tr><td>x</td></tr></table>`;', /<tr> cannot be a direct child of <table>[\s\S]*<tbody>/);
  fails('html`<p><div>x</div></p>`;', /<div> cannot be inside <p>/);
  fails('html`${1}<p></p>`;', /direct child of the template root/);
  fails('html`<${"div"}></div>`;', /Dynamic tag names/);
  fails('html`<div ${{}}></div>`;', /attribute name or spread/);
  fails('html`<button @click="x">a</button>`;', /"@click" must be bound to exactly one hole/);
  fails('html`<textarea>${1}</textarea>`;', /\.value=/);
  fails('async function f() { return html`<p>${await g()}</p>`; }', /"await" cannot be used directly/);
  fails('const a: number = 1; html`<p></p>`;', /expects plain JavaScript/);
});

test('lint: a signal called directly in a hole is reported', () => {
  const out = c('const n = signal(0); const d = computed(() => n() * 2);\nhtml`<p title=${d()}>${n()} ${() => n()} ${n} ${n.peek()}</p>`;');
  assert.equal(out.warnings.length, 2);
  assert.match(out.warnings[0].message, /`d\(\)` in attribute "title" is read once/);
  assert.match(out.warnings[1].message, /\$\{n\}/);
  assert.equal(out.warnings[1].line, 3);
});

test('comments are dropped, self-closing tags are allowed, quotes are normalised', () => {
  const out = c("html`<div title='a\"b'><!-- ${1} --><span /><br><input disabled></div>`;");
  assert.match(out.code, /<div title=\\"a&quot;b\\"><span><\/span><br><input disabled><\/div>/);
});

test('identical templates are emitted once', () => {
  const out = c('const a = () => html`<p>x</p>`; const b = () => html`<p>x</p>`;');
  assert.equal(out.code.match(/_\$template\(/g).length, 1);
});

test('lint: detached signal methods are reported', () => {
  const out = c('const n = signal(0); fetch("/x").then(n.set); n.set(1); html`<p>${n}</p>`;');
  assert.equal(out.warnings.length, 1);
  assert.match(out.warnings[0].message, /`n\.set` is passed without being called/);
});
