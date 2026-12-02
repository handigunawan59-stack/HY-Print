import { classifyColor } from './model.js';
import { cleanSettings, DEFAULT_COLOR_THRESHOLD } from './settings.js';
export function sizeKey({width, height}) {
 const short = Math.min(width, height).toFixed(1);
 const long = Math.max(width, height).toFixed(1);
 return `${short}x${long}`;
}

export function analyzeDocuments(documents, rawSettings, {mode = 'all', paper = 'all', includeBlank = false} = {}) {
 const settings = rawSettings ? cleanSettings(rawSettings) : null;
 const counts = {color: 0, bw: 0, blank: 0};
 const sizes = new Set();
 const rows = [];
 const lines = [];
 let landscape = 0;
 let billable = 0;
 let total = settings ? 0 : null;

 for (const doc of documents) {
  const documentLines = new Map();
  for (const page of doc.pages) {
   const size = sizeKey(page);
   const kind = page.blank ? 'blank' : page.color ? 'color' : 'bw';
   const isLandscape = page.width > page.height;
   counts[kind]++;
   sizes.add(size);
   if (isLandscape) landscape++;

   const included = !!page.selected && (kind !== 'blank' || includeBlank)
    && (mode === 'all' || mode === kind) && (paper === 'all' || paper === size);
   const paperRates = settings?.paperRates?.[page.paper];
   const rates = paperRates ?? settings;
   const rate = rates ? (kind === 'color' ? rates.colorPrice : rates.bwPrice) : null;
   rows.push({
    document: doc.name, documentId: doc.id, number: page.number,
    paper: page.paper, width: page.width, height: page.height, landscape: isLandscape,
    color: page.color, blank: page.blank, coverage: page.coverage,
    manual: !!page.colorOverride, blankOverride: !!page.blankOverride,
    detectedBlank: page.detectedBlank ?? (page.blankOverride ? null : page.blank),
    selected: !!page.selected, included, rate, amount: included ? rate : 0,
   });

   if (!included) continue;
   billable++;
   const lineKey = JSON.stringify([page.paper, size, kind]);
   let line = documentLines.get(lineKey);
   if (!line) {
    line = {
     document: doc.name, paper: page.paper, size, color: kind === 'color',
     blank: kind === 'blank', quantity: 0, rate, amount: settings ? 0 : null,
     customRate: !!paperRates,
    };
    documentLines.set(lineKey, line);
    lines.push(line);
   }
   line.quantity++;
   if (rate !== null) {
    line.amount += rate;
    total += rate;
   }
  }
 }
 return {
  documents: documents.length, pages: rows.length, ...counts, landscape,
  portrait: rows.length - landscape, sizes: [...sizes], rows, lines,
  billable, total, threshold: settings?.threshold ?? null,
 };
}
const csvCell=value=>'"'+String(/^[=+@\-\t\r]/.test(String(value))?"'"+value:value).replaceAll('"','""')+'"';
const escape=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const reportColumns = [
 ['Dokumen', row => row.document],
 ['Halaman', row => row.number],
 ['Ukuran', row => row.paper],
 ['Lebar mm', row => row.width.toFixed(1)],
 ['Tinggi mm', row => row.height.toFixed(1)],
 ['Orientasi', row => row.landscape ? 'Mendatar' : 'Tegak'],
 ['Klasifikasi', row => classification(row.blank, row.color)],
 ['Warna (%)', row => (row.coverage * 100).toFixed(3)],
 ['Koreksi warna manual', row => yesNo(row.manual)],
 ['Dipilih', row => yesNo(row.selected)],
 ['Masuk estimasi', row => yesNo(row.included)],
 ['Tarif Rp', row => row.rate],
 ['Subtotal Rp', row => row.amount],
 ['Deteksi otomatis', (row, threshold) => row.detectedBlank === null
  ? null
  : classification(row.detectedBlank, classifyColor(row.coverage, threshold))],
 ['Koreksi status kosong manual', row => yesNo(row.blankOverride)],
];

function classification(blank, color) {
 if (blank) return 'Kosong';
 return color ? 'Warna' : 'Hitam putih';
}

function yesNo(value) {
 return value ? 'Ya' : 'Tidak';
}

function reportData(documents, settings, options) {
 const summary = analyzeDocuments(documents, settings, options);
 const threshold = summary.threshold ?? DEFAULT_COLOR_THRESHOLD;
 return {
  summary,
  threshold,
  headers: reportColumns.map(([label]) => label),
  rows: summary.rows.map(row => reportColumns.map(([, value]) => value(row, threshold))),
 };
}

export function reportCsv(documents, settings, options) {
 const {summary, threshold, headers, rows} = reportData(documents, settings, options);
 const data = [
  ['HY Print — Laporan pemeriksaan PDF'],
  ['Dibuat', new Date().toISOString()],
  ['Ambang warna (%)', threshold],
  ['Total halaman', summary.pages],
  ['Halaman dihitung', summary.billable],
  ['Estimasi (Rp)', summary.total ?? 'Belum tersedia'],
  [],
  headers,
  ...rows,
 ];
 return '\uFEFF' + data.map(row => row.map(value => csvCell(value ?? '')).join(',')).join('\r\n');
}

export function reportHtml(documents, settings, options) {
 const {summary, threshold, headers, rows} = reportData(documents, settings, options);
 const total = summary.total === null ? 'Belum tersedia' : 'Rp ' + summary.total.toLocaleString('id-ID');
 const tableRows = rows.map(row =>
  `<tr>${row.map(value => `<td>${escape(value ?? '—')}</td>`).join('')}</tr>`
 ).join('');
 return `<!doctype html>
<html lang="id">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Laporan pemeriksaan PDF — HY Print</title>
<style>
body{font:15px/1.5 system-ui;max-width:1440px;margin:24px auto;padding:16px;color:#18314b}
.table-scroll{overflow-x:auto}
table{border-collapse:collapse;width:100%}
th,td{padding:8px;text-align:left;vertical-align:top;border-bottom:1px solid #ccd5df}
th{background:#edf2f6}
td:first-child{overflow-wrap:anywhere;min-width:9ch}
@page{size:landscape;margin:10mm}
@media print{
 body{max-width:none;margin:0;padding:0;font-size:9pt;line-height:1.3}
 .table-scroll{overflow:visible}
 th,td{padding:1mm;overflow-wrap:anywhere}
 th:first-child,td:first-child{width:13%;min-width:0}
 tr{break-inside:avoid}
}
</style>
</head>
<body>
<h1>Laporan pemeriksaan PDF</h1>
<p>HY Print · ${escape(new Date().toLocaleString('id-ID'))}</p>
<p>${summary.documents} dokumen · ${summary.pages} halaman · ${summary.color} warna · ${summary.bw} hitam putih · ${summary.blank} kosong</p>
<p>${summary.billable} halaman masuk estimasi. Estimasi biaya ${total}. Ambang warna ${threshold}%.</p>
<p>Kolom Dipilih mengikuti pilihan halaman Anda. Kolom Masuk estimasi menunjukkan halaman yang dihitung setelah filter diterapkan.</p>
<div class="table-scroll" role="region" aria-label="Rincian halaman" tabindex="0">
<table><thead><tr>${headers.map(label => `<th scope="col">${label}</th>`).join('')}</tr></thead><tbody>${tableRows}</tbody></table>
</div>
</body>
</html>`;
}
