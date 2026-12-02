/** Change classification metadata only; never alter the source PDF or estimate selection. */
export function correctPage(page, changes) {
 for(const key of ['color','blank'])if(changes[key]!==undefined && typeof changes[key]!=='boolean')throw new TypeError('Koreksi halaman tidak valid.');
 for(const key of ['color','blank'])if(changes[key]!==undefined){page[key]=changes[key];page[key+'Override']=true;}
}
