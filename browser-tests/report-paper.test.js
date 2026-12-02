import assert from 'node:assert/strict';
import test from 'node:test';
import { chromium } from 'playwright';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { reportHtml } from '../src/inspection.js';

test('printed HTML reports retain the rightmost columns across sheets', async t => {
  const pages = Array.from({ length: 80 }, (_, index) => ({
    number: index + 1, width: 210, height: 297, paper: 'A4',
    selected: true, color: false, blank: false, coverage: 0,
  }));
  const html = reportHtml(
    [{ id: 'd1', name: 'Laporan pemeriksaan naskah.pdf', pages }],
    { threshold: 0.2, bwPrice: 735, colorPrice: 1500 },
  );
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.setContent(html);
  const bytes = await page.pdf({ format: 'A4', preferCSSPageSize: true });
  const task = getDocument({ data: Uint8Array.from(bytes) });
  t.after(() => task.destroy());
  const pdf = await task.promise;
  assert.ok(pdf.numPages > 1);
  let printedAmounts = 0;
  for (let number = 1; number <= pdf.numPages; number++) {
    const sheet = await pdf.getPage(number);
    const content = await sheet.getTextContent();
    const items = content.items.map(item => item.str?.trim());
    const text = items.join('').replace(/\s/g, '');
    assert.ok(text.includes('Koreksistatuskosongmanual'), `missing final column on sheet ${number}`);
    printedAmounts += items.filter(item => item === '735').length;
  }
  // Each row prints the rate and the subtotal.
  assert.equal(printedAmounts, 2 * pages.length);
});
