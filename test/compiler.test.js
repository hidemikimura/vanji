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

test('the rule in the output: a hole that calls a function becomes an effect, others are set once', () => {
  const out = c('const s = signal(0); const k = "x"; html`<p class=${s() ? "a" : "b"} title=${k} .cb=${k} .v=${s()} ?hidden=${s() > 1}>${s()}|${k}</p>`;');
  assert.match(out.code, /_\$effect\(\(\) => \{ _\$setAttr\(_\$\$r, "class", \(s\(\) \? "a" : "b"\)\); \}\)/);
  assert.match(out.code, /_\$attr\(_\$\$r, "title", k\)/);
  assert.match(out.code, /_\$\$r\.cb = k;/);
  assert.match(out.code, /_\$effect\(\(\) => \{ _\$\$r\.v = \(s\(\)\); \}\)/);
  assert.match(out.code, /_\$effect\(\(\) => \{ _\$\$r\.toggleAttribute\("hidden", !!\(s\(\) > 1\)\); \}\)/);
  assert.match(out.code, /_\$insert\(_\$\$r, \(\) => \(s\(\)\), _\$\$e0\)/);
  assert.match(out.code, /_\$insert\(_\$\$r, k, _\$\$e1\)/);
  assert.deepEqual(out.warnings, []);
});

test('component calls are wrapped so their body runs untracked; old arrow holes are inlined', () => {
  const out = c('const s = signal(0); html`<div>${Card(s(), ...rest)}<i class=${() => s()}></i></div>`;');
  assert.match(out.code, /_\$insert\(_\$\$r, \(\) => \(_\$c\(Card, s\(\), \.\.\.rest\)\), _\$\$e0\)/);
  assert.match(out.code, /_\$effect\(\(\) => \{ _\$setAttr\(_\$\$e1, "class", \(s\(\)\)\); \}\)/);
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

test('events: a plain addEventListener; modifiers are rejected with a hint', () => {
  assert.match(c('const f = () => {}; html`<a @click=${f} @my-event=${f}></a>`;').code, /_\$\$r\.addEventListener\("click", f\); _\$\$r\.addEventListener\("my-event", f\);/);
  fails('html`<a @click.once=${() => {}}></a>`;', /Unknown modifier "\.once" in "@click\.once"[\s\S]*hint:.*preventDefault/);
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
