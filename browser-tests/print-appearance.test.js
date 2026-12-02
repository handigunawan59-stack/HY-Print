import assert from 'node:assert/strict';
import test from 'node:test';
import { PDFDocument, PDFName } from 'pdf-lib';
import { chromium } from 'playwright';
import { preview } from 'vite';

async function annotationSample() {
  const pdf = await PDFDocument.create();
  const appearance = pdf.context.register(pdf.context.flateStream('1 0 0 rg 0 0 100 100 re f', {
    Type: 'XObject', Subtype: 'Form', BBox: [0, 0, 100, 100], Resources: {},
  }));
  // A red square occupying 25% of each sheet: print-only, screen-only, then both.
  for (const flags of [36, 0, 4]) {
    const page = pdf.addPage([200, 200]);
    const annotation = pdf.context.register(pdf.context.obj({
      Type: 'Annot', Subtype: 'Square', Rect: [50, 50, 150, 150], F: flags, AP: { N: appearance },
    }));
    page.node.set(PDFName.of('Annots'), pdf.context.obj([annotation]));
  }
  return { name: 'anotasi.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await pdf.save()) };
}

test('inspection, previews and printing respect PDF print visibility', async t => {
  const server = await preview({ logLevel: 'error', preview: { host: '127.0.0.1', port: 0, proxy: {} } });
  t.after(() => server.close());
  const browser = await chromium.launch();
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.route('**/api/settings', route => route.fulfill({
    json: { threshold: 0.2, bwPrice: 500, colorPrice: 1200 },
  }));
  await page.goto('http://127.0.0.1:' + server.httpServer.address().port);
  await page.locator('#file').setInputFiles(await annotationSample());
  await page.waitForFunction(() => document.getElementById('stat-pages').textContent === '3');
  assert.equal(await page.locator('#numbers-color').inputValue(), '1, 3');
  assert.equal(await page.locator('#numbers-blank').inputValue(), '2');
  assert.equal(await page.locator('#total').textContent(), 'Rp 2.400');

  const expected = [[255, 0, 0], [255, 255, 255], [255, 0, 0]];
  await page.getByRole('button', { name: 'Perbesar halaman 1' }).click();
  for (const [index, rgb] of expected.entries()) {
    if (index) await page.locator('#preview-next').click();
    await page.waitForFunction(() => !document.getElementById('preview-color').disabled);
    const pixel = await page.locator('#preview-canvas').evaluate(canvas =>
      [...canvas.getContext('2d').getImageData(canvas.width / 2, canvas.height / 2, 1, 1).data].slice(0, 3)
    );
    assert.deepEqual(pixel, rgb);
  }
  await page.locator('#preview-close').click();

  // Sample the final sheets at the browser print boundary, without opening a system dialog.
  await page.evaluate(() => {
    const observer = new MutationObserver(() => {
      const frame = document.querySelector('iframe[title="Dokumen untuk dicetak"]');
      if (!frame) return;
      observer.disconnect();
      frame.contentWindow.print = () => {
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = 1;
        const context = canvas.getContext('2d');
        window.printedPixels = [...frame.contentDocument.images].map(image => {
          context.drawImage(image, image.naturalWidth / 2, image.naturalHeight / 2, 1, 1, 0, 0, 1, 1);
          return [...context.getImageData(0, 0, 1, 1).data].slice(0, 3);
        });
        frame.contentWindow.dispatchEvent(new Event('afterprint'));
      };
    });
    observer.observe(document.body, { childList: true });
  });
  await page.locator('#print-selected').click();
  await page.waitForFunction(() => window.printedPixels);
  assert.deepEqual(await page.evaluate(() => window.printedPixels), expected);
});
