import assert from 'node:assert/strict';
import test from 'node:test';
import { PDFDocument, rgb } from 'pdf-lib';
import { chromium } from 'playwright';
import { preview } from 'vite';

async function printModeSample() {
  const pdf = await PDFDocument.create();
  // Distinct widths let the test identify source pages independently of their ink.
  for (const [width, ink, fraction] of [
    [200, rgb(0, 1, 0), 1], [210, rgb(1, 0, 0), 0.1], [220, rgb(1, 0, 1), 1],
    [230, rgb(0, 0, 1), 1], [240, rgb(1, 1, 0), 1],
  ]) {
    const sheet = pdf.addPage([width, 200]);
    sheet.drawRectangle({
      x: width * (1 - fraction) / 2, y: 100 * (1 - fraction),
      width: width * fraction, height: 200 * fraction, color: ink,
    });
  }
  return { name: 'mode.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await pdf.save()) };
}

async function printSheets(page, mode) {
  await page.locator('#print-filter').selectOption(mode);
  await page.evaluate(() => {
    window.printedSheets = null;
    const observer = new MutationObserver(() => {
      const frame = document.querySelector('iframe[title="Dokumen untuk dicetak"]');
      if (!frame) return;
      observer.disconnect();
      frame.contentWindow.print = () => {
        const sample = document.createElement('canvas');
        sample.width = sample.height = 1;
        const ctx = sample.getContext('2d');
        window.printedSheets = [...frame.contentDocument.images].map(image => {
          ctx.drawImage(image, image.naturalWidth / 2, image.naturalHeight / 2, 1, 1, 0, 0, 1, 1);
          return { width: image.style.width, pixel: [...ctx.getImageData(0, 0, 1, 1).data].slice(0, 3) };
        });
        frame.contentWindow.dispatchEvent(new Event('afterprint'));
      };
    });
    observer.observe(document.body, { childList: true });
  });
  await page.locator('#print-selected').click();
  await page.waitForFunction(() => window.printedSheets !== null);
  return page.evaluate(() => window.printedSheets);
}

test('print modes submit selected sheets in order with grayscale and original colors as classified', async t => {
  const server = await preview({ logLevel: 'error', preview: { host: '127.0.0.1', port: 0, proxy: {} } });
  t.after(() => server.close());
  const browser = await chromium.launch();
  t.after(() => browser.close());
  // The preview grid fits as many thumbnails as the screen allows; this size shows all five.
  const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
  await page.route('**/api/settings', route => route.fulfill({
    json: { threshold: 5, bwPrice: 500, colorPrice: 1500 },
  }));
  await page.goto('http://127.0.0.1:' + server.httpServer.address().port);
  await page.locator('#file').setInputFiles(await printModeSample());
  await page.waitForFunction(() => document.getElementById('stat-pages').textContent === '5');
  await page.getByRole('button', { name: 'Perbesar halaman 1' }).click();
  await page.locator('#preview-color').selectOption('bw');
  await page.locator('#preview-close').click();
  await page.getByRole('button', { name: 'Perbesar halaman 5' }).click();
  await page.locator('#preview-blank').selectOption('blank');
  await page.locator('#preview-close').click();
  await page.getByRole('checkbox', { name: 'Hitung halaman 3' }).uncheck();

  const mono = await printSheets(page, 'bw');
  assert.deepEqual(mono.map(sheet => sheet.width), ['200pt', '210pt']);
  for (const { pixel: [r, g, b] } of mono) {
    assert.equal(r, g, 'the submitted image must contain neutral ink');
    assert.equal(g, b);
  }
  // The small red mark below the threshold and the manually corrected green fill
  // must remain visible as different midtones in the raster sent to the printer.
  assert.ok(mono[1].pixel[0] > 0 && mono[1].pixel[0] < mono[0].pixel[0] && mono[0].pixel[0] < 255);
  const color = await printSheets(page, 'color');
  assert.deepEqual(color, [{ width: '230pt', pixel: [0, 0, 255] }]);
  assert.deepEqual(await printSheets(page, 'all'), [
    ...mono, ...color, { width: '240pt', pixel: [255, 255, 0] },
  ]);
});
