const sizes = [['A4',210,297], ['A3',297,420], ['A5',148,210], ['Letter',215.9,279.4], ['Legal',215.9,355.6], ['F4',210,330]];
export function paperName(w,h) {
  const [short,long] = [w,h].sort((a,b)=>a-b);
  return sizes.find(([,a,b])=>Math.abs(short-Math.min(a,b))<=2 && Math.abs(long-Math.max(a,b))<=2)?.[0] ?? 'Kustom';
}
export function classifyColor(coverage, thresholdPercent) {
  const percent = coverage * 100;
  // A decimal percentage can differ by one rounding step after conversion from pixels.
  return percent + percent * Number.EPSILON >= thresholdPercent;
}
export function analyzePagePixels(rgba) {
  let colored = 0;
  let blank = rgba.length > 0 && rgba.length % 4 === 0;
  for (let i = 0; i < rgba.length; i += 4) {
    const red = rgba[i], green = rgba[i + 1], blue = rgba[i + 2];
    if (red === 255 && green === 255 && blue === 255) continue;
    blank = false;
    const darkest = Math.min(red, green, blue);
    if (darkest < 240 && Math.max(red, green, blue) - darkest >= 30) colored++;
  }
  return { coverage: rgba.length ? colored / (rgba.length / 4) : 0, blank };
}
export function colorCoverage(rgba) {
  return analyzePagePixels(rgba).coverage;
}
// Only purely white pixels count as blank. Preserve even very faint marks.
export function isBlankPage(rgba) {
  if (!rgba.length || rgba.length % 4 !== 0) return false;
  for (let i=0; i<rgba.length; i+=4) {
    if (rgba[i] !== 255 || rgba[i+1] !== 255 || rgba[i+2] !== 255) return false;
  }
  return true;
}
export function hasNoVisibleText(textItems) {
  return Array.isArray(textItems) &&
    !textItems.some(item => typeof item?.str === 'string' && item.str.trim());
}
// A low-resolution white preview is insufficient evidence on its own.
export function isBlankFromEvidence(lowResolution, textItems, highResolution) {
  return isBlankPage(lowResolution) && hasNoVisibleText(textItems) &&
    !!highResolution && isBlankPage(highResolution);
}
export function calculate(pages, bwPrice, colorPrice) {
  let bw=0,color=0;
  for(const p of pages) if(p.selected && !p.blank) { if(p.color) color+=p.copies; else bw+=p.copies; }
  return {bw,color,total:bw*bwPrice+color*colorPrice};
}
export function printPlan(pages) {
  return pages.flatMap(p=>p.selected && !p.blank ? Array.from({length:p.copies},()=>({number:p.number,color:p.color})) : []);
}
export function documentKind(name) {
  const suffix = name.toLowerCase().split('.').pop();
  return suffix === 'pdf' || suffix === 'docx' ? suffix : null;
}
export function pageOverflow(renderedHeight, pageHeight) {
  return Number.isFinite(pageHeight) && pageHeight > 0 && renderedHeight > pageHeight + 3;
}
export function filterPages(pages, mode = 'all', selectedOnly = false, skipBlank = false) {
  if (!['all', 'color', 'bw', 'blank'].includes(mode)) throw new RangeError('Invalid page filter');
  return pages.filter(page => (!selectedOnly || page.selected) && (!skipBlank || !page.blank)
    && (mode === 'all' || (mode === 'blank' ? page.blank : !page.blank && page.color === (mode === 'color'))));
}
export function documentSummary(pages, mode='all') {
  const printing=filterPages(pages,mode,true,true);
  const counts=calculate(printing,0,0);
  const blank=pages.filter(page=>page.blank).length;
  return {total:pages.length,blank,content:pages.length-blank,printing:printing.length,
          sheets:counts.bw+counts.color,bw:counts.bw,color:counts.color};
}

