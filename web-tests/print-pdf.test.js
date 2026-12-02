import test from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument, degrees } from 'pdf-lib';
import * as printing from '../src/print-pdf.js';

const pages = [
  { number: 1, selected: true, color: false },
  { number: 2, selected: true, color: true },
  { number: 3, selected: true, blank: true },
  { number: 4, selected: false, color: true },
];

test('print filters apply to selected pages and All keeps selected blanks', () => {
  for (const [mode, expected] of [['all', [1, 2, 3]], ['bw', [1]], ['color', [2]]]) {
    assert.deepEqual(printing.selectedPrintPages(pages, mode), expected);
  }
});

test('print PDF preserves page sizes and rotation and collates distinct page copies', async () => {
  const source = await PDFDocument.create();
  source.addPage([100, 200]);
  source.addPage([300, 400]).setRotation(degrees(90));
  const bytes = await source.save();
  const output = await PDFDocument.load(await printing.preparePrintPdf(bytes, [1, 2], 2));
  assert.deepEqual(output.getPages().map(page => [...Object.values(page.getSize()), page.getRotation().angle]),
    [[100, 200, 0], [300, 400, 90], [100, 200, 0], [300, 400, 90]]);
  assert.equal(new Set(output.getPages().map(page => String(page.ref))).size, 4);
  await assert.rejects(printing.preparePrintPdf(bytes, [1], 1.5), /salinan/);
  await assert.rejects(printing.preparePrintPdf(bytes, [], 1), /Pilih/);
});

