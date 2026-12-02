import {filterPages} from './model.js';
/** Physical PDF page numbers for one document, independent of estimate selection. */
export function pageNumberList(pages, mode='all') {
 const numbers=[...new Set(filterPages(pages,mode).map(p=>p.number))].sort((a,b)=>a-b);
 const ranges=[];
 for(let i=0;i<numbers.length;i++){
  const first=numbers[i];let last=first;
  while(i+1<numbers.length && numbers[i+1]===last+1)last=numbers[++i];
  ranges.push(first===last?String(first):`${first}-${last}`);
 }
 return ranges.join(', ');
}
