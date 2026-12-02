import assert from 'node:assert/strict';
import test from 'node:test';
import { PDFDocument, PDFName, PDFString } from 'pdf-lib';
import { chromium } from 'playwright';
import { preview } from 'vite';

/** Ten pages labelled like a thesis: "Sampul", i–iv, 1–5. */
export async function labelledSample() {
  const pdf = await PDFDocument.create();
  for (let i = 0; i < 10; i++) pdf.addPage([595.28, 841.89]);
  const { context } = pdf;
  const sampul = context.obj({ P: PDFString.of('Sampul') });
  const roman = context.obj({ S: PDFName.of('r') });
  const decimal = context.obj({ S: PDFName.of('D') });
  pdf.catalog.set(PDFName.of('PageLabels'), context.obj({ Nums: [0, sampul, 1, roman, 5, decimal] }));
  return { name: 'berlabel.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await pdf.save()) };
}

test('page numbers can be copied as PDF labels as shown in Foxit/Acrobat', async t => {
  const server = await preview({ logLevel: 'error', preview: { host: '127.0.0.1', port: 0, proxy: {} } });
  t.after(() => server.close());
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await page.route('**/api/settings', route => route.fulfill({
    json: { threshold: 5, bwPrice: 500, colorPrice: 1500 },
  }));
  await page.goto('http://127.0.0.1:' + server.httpServer.address().port);
  await page.locator('#file').setInputFiles(await labelledSample());
  await page.waitForFunction(() => document.getElementById('stat-pages').textContent === '10');

  // Physical numbers stay the default, so printing and copying keep working as before.
  await assert.doesNotReject(page.locator('#number-mode').waitFor({ state: 'visible' }));
  assert.equal(await page.locator('#numbers-all').inputValue(), '1-10');
  assert.match(await page.locator('#number-mode-hint').textContent(), /hal\. 1 tampil “Sampul”/);
  assert.equal(await page.locator('.tile-pdf-label').first().textContent(), 'Sampul');

  await page.locator('[data-number-mode="label"]').click();
  assert.equal(await page.locator('#numbers-all').inputValue(), 'Sampul, i-iv, 1-5');
  assert.equal(await page.locator('[data-number-mode="label"]').getAttribute('aria-pressed'), 'true');

  await page.locator('[data-number-mode="physical"]').click();
  assert.equal(await page.locator('#numbers-all').inputValue(), '1-10');
});

test('PDFs without page labels do not show the label toggle', async t => {
  const server = await preview({ logLevel: 'error', preview: { host: '127.0.0.1', port: 0, proxy: {} } });
  t.after(() => server.close());
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await page.route('**/api/settings', route => route.fulfill({
    json: { threshold: 5, bwPrice: 500, colorPrice: 1500 },
  }));
  await page.goto('http://127.0.0.1:' + server.httpServer.address().port);
  const pdf = await PDFDocument.create();
  for (let i = 0; i < 3; i++) pdf.addPage([595.28, 841.89]);
  await page.locator('#file').setInputFiles({
    name: 'biasa.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await pdf.save()),
  });
  await page.waitForFunction(() => document.getElementById('stat-pages').textContent === '3');
  assert.equal(await page.locator('#number-mode').isHidden(), true);
  assert.equal(await page.locator('.tile-pdf-label').count(), 0);
  assert.equal(await page.locator('#numbers-all').inputValue(), '1-3');
});
