---
name: vanji
description: Build and edit web UIs with vanji (@hidemikimura/vanji), a compile-time html`` + signals framework for Vite. Use this skill whenever a project depends on @hidemikimura/vanji or imports from it, whenever you write or fix html`...` templates, signal(), computed(), each() or when() in such a project, or when the user asks to start a new app "with vanji" / "vanjiで" (vanji でアプリを作って、vanji のコンポーネントを書いて、など). Also use it to debug vanji compile errors and warnings ("[vanji] x.js:3:5 …") or UI that does not update.
---

# Building UIs with vanji

This skill says how to work. The API and its rules are in the installed package, which always matches the installed
version; they are not repeated here.

## 1. Read the specification first

    node_modules/@hidemikimura/vanji/llms.txt

It is short and says which detail file (`llms/*.md`) and which tested example (`recipes/*.ts`) to read for the task:
lists, data loading, shared values, error boundaries, async work, forms, diagnostics. Read those before writing that kind of code, and copy from the recipes instead
of inventing a pattern.

Not installed yet: `npm install @hidemikimura/vanji && npm install -D vite typescript`, then read it for the setup.
Older versions have only llms.txt; then that file is the whole specification.

If the project also uses `@hidemikimura/vanji-ui`, read that package for its components (llms.txt if present, else
README.md and dist/types). vanji's own rules still apply.

## 2. Keep this model in mind

This is not React. A component runs once and returns real DOM; nothing re-renders. A template hole that calls a
function (`${count()}`) updates, everything else is set once. When a screen does not update, a signal was read outside
a hole, or an object was changed in place.

## 3. Let the tools find mistakes

1. Turn warnings into build failures if the project does not yet (llms/diagnostics.md, "Failing the build").
2. After each change run the type check and `npx vite build`. For `[vanji] file:line:column … [code]`, apply the hint,
   and look the code up in llms/diagnostics.md when the hint is not enough. Do not silence a warning by rewriting the
   code until the compiler no longer recognises it.
3. The warnings see one file at a time. Check by hand what they cannot see: signals imported from other files, props.

## 4. Check the behaviour

A green build does not mean the screen works. Write tests for what the user does and sees (Vitest + jsdom). Wherever
data is loaded or saved, include: slow, empty, failing, answered in the wrong order, answered after leaving the
screen, submitted twice. Then use the changed screens in a browser and check the console.

Report what was tested, what was only looked at, and what was not checked.
