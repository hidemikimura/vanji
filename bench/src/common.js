const A = ['pretty','large','big','small','tall','short','long','handsome','plain','quaint','clean','elegant','easy','angry','crazy','helpful','mushy','odd','unsightly','adorable','important','inexpensive','cheap','expensive','fancy'];
const C = ['red','yellow','blue','green','pink','brown','purple','brown','white','black','orange'];
const N = ['table','chair','house','bbq','desk','car','pony','cookie','sandwich','burger','pizza','mouse','keyboard'];
let seed = 1;
const rnd = max => (seed = (seed * 16807) % 2147483647) % max;
let nextId = 1;
export const label = () => `${A[rnd(A.length)]} ${C[rnd(C.length)]} ${N[rnd(N.length)]}`;
export const newId = () => nextId++;

const frame = () => new Promise(r => requestAnimationFrame(() => setTimeout(r, 0)));

// impl: { run(n), add(n), update(), select(i), swap(), remove(i), clear() }  (all synchronous)
export function install(impl) {
  // [setup, operation, repetitions]. Light operations are repeated within a page and the median is
  // taken: a single run of a sub-millisecond operation mostly measures when the GC happens to run.
  const cases = {
    'create 1,000 rows':     [() => {},                                  () => impl.run(1000)],
    'replace 1,000 rows':    [() => impl.run(1000),                      () => impl.run(1000)],
    'update every 10th row': [() => impl.run(1000),                      () => impl.update(), 10],
    'select row':            [() => { impl.run(1000); impl.select(1); }, r => impl.select(100 + r * 37), 10],
    'swap 2 rows':           [() => impl.run(1000),                      () => impl.swap(), 10],
    'remove 1 row':          [() => impl.run(1000),                      () => impl.remove(500), 10],
    'append 1,000 to 1,000': [() => impl.run(1000),                      () => impl.add(1000)],
    'clear 1,000 rows':      [() => impl.run(1000),                      () => impl.clear()],
    'create 10,000 rows':    [() => {},                                  () => impl.run(10000)],
  };
  const median = xs => xs.slice().sort((a, b) => a - b)[xs.length >> 1];
  const idle = async () => { await frame(); await new Promise(r => setTimeout(r, 60)); await frame(); };
  const prep = async name => {
    // warm the JIT on a small table, set up, then let the browser settle (paint, pending GC)
    for (let i = 0; i < 5; i++) {
      impl.run(100); impl.update(); impl.select(3); impl.add(50); impl.remove(5); impl.run(100); impl.clear();
    }
    await frame();
    cases[name][0]();
    document.body.offsetHeight;
    await idle();
  };
  const runOp = (name, r = 0) => {
    const t0 = performance.now();
    cases[name][1](r);
    const t1 = performance.now();
    document.body.offsetHeight; // style + layout
    return { script: t1 - t0, total: performance.now() - t0 };
  };
  // One page load = one sample.
  window.sample = async name => {
    await prep(name);
    const reps = cases[name][2] || 1, runs = [];
    for (let r = 0; r < reps; r++) {
      runs.push(runOp(name, r));
      if (reps > 1) await frame();
    }
    return { script: median(runs.map(x => x.script)), total: median(runs.map(x => x.total)) };
  };
  window.prep = prep; // for profile.mjs
  window.runOp = runOp;
  window.caseNames = Object.keys(cases);
  window.impl = impl;
}
