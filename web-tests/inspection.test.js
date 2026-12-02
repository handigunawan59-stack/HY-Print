import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeDocuments, reportCsv, reportHtml } from '../src/inspection.js';
const settings={threshold:0.2,bwPrice:500,colorPrice:1000,paperRates:{A3:{bwPrice:1000,colorPrice:2000}}};
const p=(number,extras={})=>({number,width:210,height:297,paper:'A4',selected:true,color:false,blank:false,coverage:0,...extras});
const docs=[{id:'a',name:'<script>,"A".pdf',pages:[p(1),p(2,{color:true,coverage:.2}),p(3,{blank:true}),p(4,{selected:false}),p(5,{paper:'A3',width:420,height:297,color:true})]}];
test('inspection counts every page while estimating selected pages once regardless of old copies',()=>{
 const q=analyzeDocuments(docs,settings);assert.equal(q.pages,5);assert.equal(q.color,2);assert.equal(q.bw,2);assert.equal(q.blank,1);assert.equal(q.billable,3);assert.equal(q.total,3500);assert.equal(q.landscape,1);assert.equal(q.sizes.length,2);
 const copied=structuredClone(docs);copied[0].pages[0].copies=99;assert.equal(analyzeDocuments(copied,settings).total,3500);
});
test('mixed sizes never block analysis and filters affect only estimation',()=>{const q=analyzeDocuments(docs,settings,{mode:'color',paper:'all'});assert.equal(q.total,3000);assert.equal(q.pages,5);assert.equal(q.billable,2);assert.equal(q.lines.length,2);});
test('blank pages are visible, optionally billable, and manual correction changes counts',()=>{assert.equal(analyzeDocuments(docs,settings,{includeBlank:true}).total,4000);const d=structuredClone(docs);d[0].pages[2].blank=false;assert.equal(analyzeDocuments(d,settings).blank,0);assert.equal(analyzeDocuments(d,settings).total,4000);});
test('reports preserve every page and safely escape document names and spreadsheet formulas',()=>{const csv=reportCsv(docs,settings);assert.ok(csv.includes('3500'));assert.ok(csv.includes('"<script>,""A"".pdf"'));const html=reportHtml(docs,settings);assert.ok(html.includes('&lt;script&gt;'));assert.ok(!html.includes('<script>'));assert.ok(html.includes('Estimasi'));const d=[{id:'b',name:'=1+1.pdf',pages:[p(1)]}];assert.ok(reportCsv(d,settings).includes("'=1+1.pdf"));});
test('analysis works without loaded tariffs and never invents a payable total',()=>{const q=analyzeDocuments(docs,null);assert.equal(q.pages,5);assert.equal(q.total,null);assert.equal(q.billable,3);});

test('both reports distinguish selection, applied filters, and manual blank correction', () => {
 const documents = [{id:'a', name:'Bukti.pdf', pages:[
  p(1, {blank:true, detectedBlank:false, blankOverride:true}),
  p(2, {color:true, coverage:0, colorOverride:true, selected:false}),
 ]}];
 const csv = reportCsv(documents, settings);
 const html = reportHtml(documents, settings);
 for (const report of [csv, html]) {
  for (const label of ['Deteksi otomatis', 'Koreksi status kosong manual', 'Dipilih', 'Masuk estimasi', 'Tarif Rp']) {
   assert.ok(report.includes(label), label);
  }
 }
 assert.ok(csv.includes('"Kosong","0.000","Tidak","Ya","Tidak","500","0","Hitam putih","Ya"'));
 assert.ok(csv.includes('"Warna","0.000","Ya","Tidak","Tidak","1000","0","Hitam putih","Tidak"'));
 assert.ok(html.includes('<td>Kosong</td><td>0.000</td><td>Tidak</td><td>Ya</td><td>Tidak</td><td>500</td><td>0</td><td>Hitam putih</td><td>Ya</td>'));
});

test('reports show the fallback detection threshold when pricing is unavailable', () => {
 const documents = [{id:'a', name:'Bukti.pdf', pages:[p(1, {color:true, coverage:0.002})]}];
 const csv = reportCsv(documents, null);
 assert.ok(csv.includes('"Ambang warna (%)","0.2"'));
 assert.ok(csv.includes('"Estimasi (Rp)","Belum tersedia"'));
 assert.ok(csv.includes('"Ya","","","Warna","Tidak"'));
});

test('a corrected blank page counts only in the all-classifications estimate at its paper’s black-and-white rate', () => {
 const documents = [{id: 'a', name: 'Koreksi.pdf', pages: [
  p(1, {paper: 'A3', width: 297, height: 420, color: true, blank: true, blankOverride: true}),
  p(2, {paper: 'A3', width: 297, height: 420}),
  p(3, {paper: 'A3', width: 297, height: 420, color: true}),
 ]}];

 const summary = analyzeDocuments(documents, settings, {includeBlank: true});
 assert.equal(summary.total, 4000);
 assert.equal(summary.rows[0].amount, 1000);
 assert.deepEqual(summary.lines.map(line => [line.blank, line.quantity, line.amount]), [
  [true, 1, 1000], [false, 1, 1000], [false, 1, 2000],
 ]);
 for (const [mode, page] of [['bw', 2], ['color', 3]]) {
  const filtered = analyzeDocuments(documents, settings, {mode, includeBlank: true});
  assert.deepEqual(filtered.rows.filter(row => row.included).map(row => row.number), [page]);
 }
});

test('invoice lines keep separately priced paper categories with the same rounded dimensions', () => {
 const documents = [{id: 'a', name: 'Campuran.pdf', pages: [
  p(1, {width: 211.99, paper: 'A4'}),
  p(2, {width: 212.01, paper: 'Kustom'}),
 ]}];
 const tariffs = {...settings, paperRates: {Kustom: {bwPrice: 800, colorPrice: 1300}}};
 const summary = analyzeDocuments(documents, tariffs);
 assert.deepEqual(summary.lines.map(line => [line.paper, line.quantity, line.rate, line.amount]), [
  ['A4', 1, 500, 500], ['Kustom', 1, 800, 800],
 ]);
 assert.equal(summary.total, 1300);
});
