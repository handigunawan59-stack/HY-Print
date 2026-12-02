export const MAX_SOURCE_PAGES = 1000;
export function validatePageCount(existing, incoming) {if (existing + incoming > MAX_SOURCE_PAGES) throw new Error(`Maksimal ${MAX_SOURCE_PAGES.toLocaleString('id-ID')} halaman dalam satu pemeriksaan.`);}
export function pageWindow(pages, index = 0, size = 40) {return {pages:pages.slice(index * size, (index + 1) * size),index,total:Math.ceil(pages.length / size)};}
