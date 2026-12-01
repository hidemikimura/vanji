// Framework-free experiment: build the same 1,000-row table in different ways and time the forced layout.
// Each variant changes ONE thing relative to "base". One fresh page per sample.
import { chromium } from 'playwright';
const exe = process.env.CHROME_PATH;
const browser = await chromium.launch({ ...(exe ? { executablePath: exe } : {}), args: ['--no-sandbox'] });
const pageSrc = `<!doctype html><html><head><meta charset="utf-8"><style>td{padding:4px}.danger{background:#fdd}</style></head>
<body><div id="app"><table><tbody></tbody></table></div><script>
const A=['pretty','large','big','small','tall','short','long','handsome','plain','quaint','clean','elegant','easy','angry','crazy','helpful','mushy','odd','unsightly','adorable','important','inexpensive','cheap','expensive','fancy'];
const C=['red','yellow','blue','green','pink','brown','purple','brown','white','black','orange'];
const N=['table','chair','house','bbq','desk','car','pony','cookie','sandwich','burger','pizza','mouse','keyboard'];
let seed=1,nextId=1;const rnd=m=>(seed=(seed*16807)%2147483647)%m;
const label=()=>A[rnd(A.length)]+' '+C[rnd(C.length)]+' '+N[rnd(N.length)];
const frame=()=>new Promise(r=>requestAnimationFrame(()=>setTimeout(r,0)));
window.run=async V=>{
  const tight='<tr><td class="col-md-1"></td><td class="col-md-4"><a></a></td><td class="col-md-1"><a>x</a></td><td class="col-md-6"></td></tr>';
  const spaced='\\n  <tr>\\n    <td class="col-md-1"></td>\\n    <td class="col-md-4"><a></a></td>\\n    <td class="col-md-1"><a>x</a></td>\\n    <td class="col-md-6"></td>\\n  </tr>';
  const t=document.createElement('template');
  t.innerHTML=(V.whitespace?spaced:tight).replace('<td class="col-md-1"></td>',V.marker?'<td class="col-md-1"><!--m--></td>':V.preText?'<td class="col-md-1"> </td>':'<td class="col-md-1"></td>').replace('<a></a>',V.marker?'<a><!--m--></a>':V.preText?'<a> </a>':'<a></a>');
  const tbody=document.querySelector('tbody');
  const setText=(el,v)=>{
    if(V.preText)el.firstChild.data=v;
    else if(V.marker)el.insertBefore(document.createTextNode(v),el.firstChild);
    else if(V.textContent)el.textContent=v;
    else el.appendChild(document.createTextNode(v));
  };
  const build=n=>{
    for(let i=0;i<n;i++){
      const frag=V.importNode?document.importNode(t.content,true):t.content.cloneNode(true);
      const tr=frag.querySelector('tr'),tds=tr.querySelectorAll('td'),a=tds[1].firstElementChild;
      const id=nextId++,text=label();
      if(V.classAttr)tr.setAttribute('class','');
      setText(tds[0],V.idAsString?String(id):id);setText(a,text);
      if(!V.noListeners){a.addEventListener('click',()=>{});tds[2].firstElementChild.addEventListener('click',()=>{});}
      if(V.keepRefs)(window.keep||(window.keep=[])).push({tr,a,t:a.firstChild,id,text});
      tbody.appendChild(V.insertFragment?frag:tr);
    }
  };
  const clear=()=>{if(V.clearOneByOne){while(tbody.firstChild)tbody.firstChild.remove();}else tbody.textContent='';window.keep=null;};
  for(let i=0;i<5;i++){build(150);document.body.offsetHeight;clear();}
  await frame();document.body.offsetHeight;await frame();await new Promise(r=>setTimeout(r,60));await frame();
  const t0=performance.now();build(1000);const t1=performance.now();document.body.offsetHeight;const t2=performance.now();
  return {script:t1-t0,layout:t2-t1,nodes:tbody.querySelectorAll('*').length,h:tbody.getBoundingClientRect().height};
};
</script></body></html>`;
const variants = {
  'base (clone, appendChild text, listeners)': {},
  'all text via textContent':                { textContent: true },
  'importNode instead of cloneNode':         { importNode: true },
  'whitespace between cells/rows':           { whitespace: true, insertFragment: true },
  'comment marker before text':              { marker: true },
  'text node pre-made in template (.data)':  { preText: true },
  'class="" on <tr>':                        { classAttr: true },
  'no event listeners':                      { noListeners: true },
  'JS keeps references to nodes':            { keepRefs: true },
  'warm-up cleared node by node':            { clearOneByOne: true },
  'lit-like (whitespace+marker+importNode+class, clear 1-by-1)': { whitespace: true, insertFragment: true, marker: true, importNode: true, classAttr: true, clearOneByOne: true },
};
const only = process.argv[2];
const med = xs => xs.slice().sort((a, b) => a - b)[xs.length >> 1];
const res = Object.fromEntries(Object.keys(variants).map(k => [k, { s: [], l: [] }]));
const names = Object.keys(variants).filter(k => !only || k.includes(only));
const SAMPLES = +(process.argv[3] || 7);
for (let k = 0; k < SAMPLES; k++) for (const name of names) {   // interleaved, so drift hits all variants equally
  const page = await browser.newPage();
  await page.setContent(pageSrc);
  const r = await page.evaluate(v => window.run(v), variants[name]);
  res[name].s.push(r.script); res[name].l.push(r.layout); res[name].h = r.h;
  await page.close();
}
console.log('variant'.padEnd(62), 'script', ' layout', '  (min–max layout)');
for (const name of names) { const r = res[name]; console.log(name.padEnd(62), med(r.s).toFixed(1).padStart(6), med(r.l).toFixed(1).padStart(7), `  (${Math.min(...r.l).toFixed(0)}–${Math.max(...r.l).toFixed(0)})  height ${r.h}`); }
process.exit(0);
