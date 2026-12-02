import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { after, before, test } from 'node:test';
import { PDFDocument, rgb } from 'pdf-lib';
import { chromium } from 'playwright';
import { preview } from 'vite';

let browser, server, url;
const rates = { threshold: 5, bwPrice: 500, colorPrice: 1200 };
let sample;

before(async () => {
  const pdf = await PDFDocument.create();
  for (let n = 0; n < 3; n++) {
    const page = pdf.addPage([200, 200]);
    // Exactly 1% color, between the offline threshold and the shop threshold.
    page.drawRectangle({ x: 20 * n, y: 0, width: 20, height: 20, color: rgb(1, 0, 0) });
  }
  sample = { name: 'contoh.pdf', mimeType: 'application/pdf', buffer: Buffer.from(await pdf.save()) };
  server = await preview({ logLevel: 'error', preview: { host: '127.0.0.1', port: 0, proxy: {} } });
  url = `http://127.0.0.1:${server.httpServer.address().port}`;
  browser = await chromium.launch();
});

after(async () => {
  try { await browser?.close(); } finally { await server?.close(); }
});

async function openWorkspace(t, setup) {
  const page = await browser.newPage();
  t.after(() => page.close());
  await page.route('**/api/settings', route => route.fulfill({ json: rates }));
  await setup?.(page);
  await page.goto(url);
  await page.locator('#file').setInputFiles(sample);
  await page.waitForFunction(() => document.querySelector('#stat-pages').textContent === '3');
  return page;
}

test('late tariffs update completed pages, preserving manual corrections and the estimate', async t => {
  const pending = Promise.withResolvers();
  const page = await openWorkspace(t, page =>
    page.route('**/api/settings', route => pending.resolve(route))
  );
  assert.equal(await page.locator('#numbers-color').inputValue(), '1-3');
  await page.getByRole('button', { name: 'Perbesar halaman 2' }).click();
  // Mark page 2 black and white, then explicitly choose color.
  await page.locator('#preview-color').selectOption('bw');
  await page.locator('#preview-color').selectOption('color');
  await (await pending.promise).fulfill({ json: rates });
  await page.waitForFunction(() => document.querySelector('#threshold-info').textContent === '5 %');
  assert.equal(await page.locator('#numbers-color').inputValue(), '2');
  assert.equal(await page.locator('#numbers-bw').inputValue(), '1, 3');
  assert.equal(await page.locator('#total').textContent(), 'Rp 2.200');
});

test('tariffs arriving during inspection apply to the whole incoming document', async t => {
  const page = await openWorkspace(t, page => page.addInitScript(() => {
    const originalFetch = window.fetch.bind(window);
    window.fetch = async (...args) => {
      if (new URL(args[0], location.href).pathname === '/api/settings') {
        // Deliver the response between inspected pages, independent of machine speed.
        const progress = document.getElementById('notice');
        const firstPage = new Promise(resolve => {
          const observer = new MutationObserver(() => {
            if (progress.textContent.includes('halaman 1 dari 3')) {
              observer.disconnect();
              resolve();
            }
          });
          observer.observe(progress, { childList: true, subtree: true });
        });
        const [response] = await Promise.all([originalFetch(...args), firstPage]);
        return response;
      }
      return originalFetch(...args);
    };
  }));
  assert.equal(await page.locator('#threshold-info').textContent(), '5 %');
  assert.equal(await page.locator('#numbers-bw').inputValue(), '1-3');
  assert.equal(await page.locator('#total').textContent(), 'Rp 1.500');
});

test('admin waits for current tariffs and preserves paper rates after retrying a failed load', async t => {
  const initial = Promise.withResolvers();
  const existing = { ...rates, paperRates: { A3: { bwPrice: 2000, colorPrice: 4000 } } };
  const page = await openWorkspace(t, async page => {
    await page.route('**/api/settings', route => route.fulfill({ json: existing }));
    await page.route('**/api/settings', route => initial.resolve(route), { times: 1 });
    await page.route('**/api/admin/session', route => route.fulfill({ json: { authenticated: true } }));
    await page.route('**/api/admin/settings', route =>
      route.fulfill({ json: { ok: true, settings: route.request().postDataJSON() } })
    );
  });
  await page.locator('#admin-open').click();
  const save = page.getByRole('button', { name: 'Simpan pengaturan' });
  await save.waitFor({ state: 'visible' });
  assert.equal(await save.isDisabled(), true, 'a pending load must block a full settings replacement');
  assert.equal(await page.locator('#bw-price').isDisabled(), true);
  await (await initial.promise).fulfill({ status: 503, json: { error: 'Coba lagi.' } });
  const retry = page.locator('#admin-dialog').getByRole('button', { name: 'Muat ulang tarif' });
  await retry.waitFor({ state: 'visible' });
  assert.equal(await save.isDisabled(), true);
  assert.equal(await page.locator('#admin-logout').isEnabled(), true);
  await retry.click();
  await page.locator('#bw-price').fill('800');
  const updated = page.waitForRequest(request =>
    request.method() === 'PUT' && new URL(request.url()).pathname === '/api/admin/settings'
  );
  await save.click();
  assert.deepEqual((await updated).postDataJSON(), { ...existing, bwPrice: 800 });
  await page.waitForFunction(() => document.querySelector('#bw-rate').textContent === 'Rp 800');
  await page.locator('#admin-close').click();
  assert.equal(await page.locator('#total').textContent(), 'Rp 2.400');
});

test('navigation clears the old preview immediately and closes without retaining a full-size canvas', async t => {
  const page = await openWorkspace(t);
  await page.getByRole('button', { name: 'Perbesar halaman 1' }).click();
  await page.waitForFunction(() => document.querySelector('#preview-status').textContent.includes('Warna asli'));
  const staleImageVisible = await page.evaluate(() => {
    document.getElementById('preview-next').click();
    const canvas = document.getElementById('preview-canvas');
    return canvas.width > 0 && canvas.height > 0 && canvas.checkVisibility();
  });
  assert.equal(staleImageVisible, false, 'the page 1 image cannot appear under the page 2 title');
  await page.waitForFunction(() => document.querySelector('#preview-status').textContent.includes('Warna asli'));
  assert.match(await page.locator('#preview-title').textContent(), /halaman 2$/);
  await page.getByRole('button', { name: 'Tutup pratinjau' }).click();
  await page.waitForFunction(() => document.getElementById('preview-canvas').width === 0);
});

test('restoring the applied range immediately unlocks the same print selection and reports', async t => {
  const page = await openWorkspace(t);
  await page.getByRole('button', { name: 'Pilihan halaman' }).click();
  const range = page.locator('#page-range');
  await range.fill('2');
  await page.locator('#apply-range').click();
  await range.fill('2,');
  await page.locator('#apply-range').click();
  assert.equal(await page.locator('#print-selected').isDisabled(), true);
  assert.equal(await page.locator('#report-csv').isDisabled(), true);
  await range.fill('2');
  assert.equal(await page.locator('#print-selected').isEnabled(), true);
  assert.equal(await page.locator('#report-csv').isEnabled(), true);
  assert.equal(await page.locator('#pages input:checked').count(), 1);
  assert.equal(await page.locator('#total').textContent(), 'Rp 500');
  await page.locator('#selection-dialog [data-close-dialog]').click();
  const summary = page.locator('#editor [role=status]');
  assert.match((await summary.allTextContents()).join(' '), /1 halaman.*contoh\.pdf.*nomor 2/i);
  await page.locator('#print-filter').selectOption('color');
  assert.match(await summary.innerText(), /tidak ada halaman warna/i);
  assert.equal(await page.locator('#print-selected').isDisabled(), true);
});

test('the report dialog explains empty, processing, and pending-document states', async t => {
  const page = await browser.newPage();
  t.after(() => page.close());
  await page.route('**/api/settings', route => route.fulfill({ json: rates }));
  await page.addInitScript(() => {
    const read = File.prototype.arrayBuffer;
    const gate = new Promise(resolve => { window.resumeFileRead = resolve; });
    File.prototype.arrayBuffer = async function () {
      await gate;
      return read.call(this);
    };
  });
  await page.goto(url);
  const report = page.locator('#report-dialog');
  await page.locator('#report-open').click();
  assert.match(await report.innerText(), /tambahkan PDF/i);
  assert.equal(await page.locator('#report-html').isDisabled(), true);
  await report.getByRole('button', {name: 'Tutup'}).click();

  await page.locator('#file').setInputFiles([sample, {...sample, name: 'kedua.pdf'}]);
  await page.locator('#report-open').click();
  assert.match(await report.innerText(), /tunggu/i);
  await page.evaluate(() => window.resumeFileRead());
  await page.waitForFunction(() => !document.getElementById('report-csv').disabled);
  assert.equal(await report.getByRole('status').isVisible(), false);
  await report.getByRole('button', {name: 'Tutup'}).click();

  await page.getByRole('button', {name: 'Pilihan halaman'}).click();
  await page.locator('#page-range').fill('2');
  await page.locator('#selection-dialog [data-close-dialog]').click();
  await page.locator('.document-picker > summary').click();
  await page.getByRole('button', {name: /contoh\.pdf/}).first().click();
  await page.locator('#report-open').click();
  const reason = await report.getByRole('status').innerText();
  assert.match(reason, /kedua\.pdf/);
  assert.doesNotMatch(reason, /contoh\.pdf/);
  assert.match(reason, /Pilihan halaman/);
  assert.match(reason, /Terapkan/);
  assert.equal(await page.locator('#report-csv').isDisabled(), true);
});

test('bulk color corrections use the applied page range and never the previous selection', async t => {
  const page = await openWorkspace(t);
  await page.getByRole('button', { name: 'Pilihan halaman' }).click();
  const range = page.locator('#page-range');
  const mode = page.locator('#bulk-mode');
  const correct = page.getByRole('button', { name: 'Koreksi pilihan' });
  await mode.selectOption('color');
  await range.fill('2');
  // A native click on a disabled button is ignored without waiting for it to become enabled.
  await correct.evaluate(button => button.click());
  assert.equal(await page.locator('#numbers-bw').inputValue(), '1-3');
  assert.equal(await correct.isDisabled(), true);

  await page.locator('#apply-range').click();
  await correct.click();
  assert.equal(await page.locator('#numbers-color').inputValue(), '2');
  assert.equal(await page.locator('#numbers-bw').inputValue(), '1, 3');
  assert.equal(await page.locator('#total').textContent(), 'Rp 1.200');
  await mode.selectOption('');
  assert.equal(await correct.isDisabled(), true);
  await mode.selectOption('bw');
  await page.locator('#select-none').click();
  assert.equal(await correct.isDisabled(), true);
});

test('a corrected blank page has the same tariff in the invoice and CSV and prints at source size', async t => {
  const page = await openWorkspace(t);
  await page.getByRole('button', { name: 'Perbesar halaman 2' }).click();
  await page.locator('#preview-color').selectOption('color');
  await page.locator('#preview-blank').selectOption('blank');
  await page.locator('#preview-close').click();
  await page.getByRole('button', { name: 'Pilihan halaman' }).click();
  await page.locator('#page-range').fill('2');
  await page.locator('#apply-range').click();
  await page.locator('#selection-dialog [data-close-dialog]').click();
  assert.equal(await page.locator('#total').textContent(), 'Rp 0');
  await page.locator('#estimate-open').click();
  await page.locator('.estimate-options summary').click();
  await page.locator('#include-blank').check();
  assert.match(await page.locator('#invoice-lines').textContent(), /Kosong · 1 × Rp 500/);
  assert.equal(await page.locator('#total').textContent(), 'Rp 500');
  await page.locator('#estimate-dialog [data-close-dialog]').click();
  await page.locator('#report-open').click();
  const downloading = page.waitForEvent('download');
  await page.locator('#report-csv').click();
  const download = await downloading;
  const csv = await readFile(await download.path(), 'utf8');
  assert.match(csv, /"Estimasi \(Rp\)","500"/);
  const row = csv.split('\r\n').find(line => line.startsWith('"contoh.pdf","2",'));
  assert.match(row, /"Kosong","1\.000","Ya","Ya","Ya","500","500"/);
  await page.locator('#report-dialog [data-close-dialog]').click();

  // Capture the prepared sheets at the boundary where a physical printer would take over.
  await page.evaluate(() => {
    const observer = new MutationObserver(() => {
      const frame = document.querySelector('iframe[title="Dokumen untuk dicetak"]');
      if (!frame) return;
      frame.contentWindow.print = () => {
        const images = [...frame.contentDocument.images];
        window.preparedSheets = images.map(img => ({
          width: img.style.width, height: img.style.height, loaded: img.naturalWidth > 0,
        }));
        frame.contentWindow.dispatchEvent(new Event('afterprint'));
      };
      observer.disconnect();
    });
    observer.observe(document.body, { childList: true });
  });
  await page.locator('#print-selected').click();
  await page.waitForFunction(() => window.preparedSheets);
  assert.deepEqual(await page.evaluate(() => window.preparedSheets), [
    { width: '200pt', height: '200pt', loaded: true },
  ]);
  assert.equal(await page.locator('iframe[title="Dokumen untuk dicetak"]').count(), 0);
});

test('a transient preview failure can be retried on the same page', async t => {
  const page = await openWorkspace(t);
  await page.evaluate(() => {
    const original = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function () {
      HTMLCanvasElement.prototype.getContext = original;
      throw new Error('canvas sementara tidak tersedia');
    };
  });
  await page.getByRole('button', { name: 'Perbesar halaman 1' }).click();
  await page.waitForFunction(() => document.querySelector('#preview-status').textContent.includes('gagal'));
  await page.getByRole('button', { name: 'Buka halaman' }).click();
  await page.waitForFunction(() => !document.getElementById('preview-color').disabled);
  assert.match(await page.locator('#preview-status').textContent(), /Warna asli/);
  assert.match(await page.locator('#preview-title').textContent(), /halaman 1$/);
});

test('each document keeps its own print filter when importing, selecting or removing PDFs', async t => {
  const page = await openWorkspace(t);
  const mode = page.locator('#print-filter');
  const print = page.locator('#print-selected');
  // The fixture pages are all classified as black and white at the shop threshold.
  await mode.selectOption('color');
  assert.equal(await print.isDisabled(), true);
  await page.locator('#file').setInputFiles({ ...sample, name: 'kedua.pdf' });
  await page.waitForFunction(() => document.getElementById('page-count').textContent === '2 berkas');
  assert.equal(await mode.inputValue(), 'all');
  assert.equal(await print.isEnabled(), true);
  await mode.selectOption('bw');

  const picker = page.locator('#active-document-label');
  await picker.click();
  await page.locator('#documents').getByText(sample.name, { exact: true }).click();
  assert.equal(await mode.inputValue(), 'color');
  assert.equal(await print.isDisabled(), true);
  await picker.click();
  await page.getByRole('button', { name: 'Hapus ' + sample.name, exact: true }).click();
  assert.equal(await picker.textContent(), 'kedua.pdf');
  assert.equal(await mode.inputValue(), 'bw');
  assert.equal(await print.isEnabled(), true);
});

test('same-name PDF imports retain distinct identities in the picker, invoice and downloaded reports', async t => {
  const page = await openWorkspace(t);
  const literal = { ...sample, name: 'contoh (2).pdf' };
  await page.locator('#file').setInputFiles([sample, literal]);
  await page.waitForFunction(() => document.getElementById('page-count').textContent === '3 berkas');
  const second = 'contoh.pdf (2)';
  const pickerLabels = page.locator('#documents .document-select strong');
  assert.deepEqual(await pickerLabels.allTextContents(), ['contoh.pdf', second, literal.name]);

  await page.locator('#active-document-label').click();
  await page.locator('#documents').getByText(second, { exact: true }).click();
  await page.getByRole('button', { name: 'Perbesar halaman 1' }).click();
  assert.equal(await page.locator('#preview-title').textContent(), second + ' — halaman 1');
  await page.locator('#preview-color').selectOption('color');
  await page.locator('#preview-close').click();
  await page.locator('#estimate-open').click();
  await page.locator('.estimate-options summary').click();
  await page.locator('#estimate-mode').selectOption('color');
  assert.deepEqual(await page.locator('#invoice-lines strong').allTextContents(), [second]);
  assert.equal(await page.locator('#total').textContent(), 'Rp 1.200');
  await page.locator('#estimate-dialog [data-close-dialog]').click();

  await page.locator('#report-open').click();
  async function downloadReport(format) {
    const downloaded = page.waitForEvent('download');
    await page.locator('#report-' + format).click();
    return readFile(await (await downloaded).path(), 'utf8');
  }
  const csv = await downloadReport('csv');
  assert.match(csv, /"contoh\.pdf \(2\)","1",[^\r\n]*"Ya","Ya","1200","1200"/);
  assert.match(csv, /"contoh\.pdf","1",[^\r\n]*"Ya","Tidak","500","0"/);
  const report = await browser.newPage();
  t.after(() => report.close());
  await report.setContent(await downloadReport('html'));
  const billed = await report.locator('tbody tr').evaluateAll(rows => rows
    .filter(row => row.cells[10].textContent === 'Ya')
    .map(row => [row.cells[0].textContent, row.cells[1].textContent, row.cells[12].textContent]));
  assert.deepEqual(billed, [[second, '1', '1200']]);
  await page.locator('#report-dialog [data-close-dialog]').click();

  await page.locator('#active-document-label').click();
  await page.getByRole('button', { name: 'Hapus contoh.pdf', exact: true }).click();
  await page.locator('#file').setInputFiles(sample);
  await page.waitForFunction(() => document.getElementById('page-count').textContent === '3 berkas');
  assert.deepEqual(await pickerLabels.allTextContents(), [second, literal.name, 'contoh.pdf (3)']);
  assert.deepEqual(await page.locator('#invoice-lines strong').allTextContents(), [second]);
});
