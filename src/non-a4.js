import {paperName} from './model.js';
import {pageNumberList} from './page-numbers.js';
/** Inspect physical PDF dimensions, independent of orientation, selection, or color. */
export function nonA4Summary(pages){
 const matching=pages.filter(p=>paperName(p.width,p.height)!=='A4'),groups=new Map();
 for(const p of matching){const name=paperName(p.width,p.height),dims=[p.width,p.height].sort((a,b)=>a-b).map(n=>n.toFixed(1));const label=name==='Kustom'?`Kustom · ${dims[0]} × ${dims[1]} mm`:name;
  if(!groups.has(label))groups.set(label,[]);groups.get(label).push(p);
 }
 return {count:matching.length,numbers:pageNumberList(matching),groups:[...groups].map(([label,pages])=>({label,count:pages.length,numbers:pageNumberList(pages)}))};
}
