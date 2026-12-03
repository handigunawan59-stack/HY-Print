import test from 'node:test';
import assert from 'node:assert/strict';
import { colorCoverage, classifyColor } from '../src/model.js';
import { blankPage, fillRect, writeText, drawStamp, simulateScan, scatterSpecks, drawPhoto, legacyCoverage } from './synthetic-pages.js';

// The lowest threshold an admin can save is 0.1 %, so a black and white page
// has to stay below that to be safe at every setting.
const LOWEST_THRESHOLD = 0.001;
const coverage = page => colorCoverage(page.data, page.width, page.height);

function scannedTextPage(scan) {
  const page = blankPage();
  writeText(page);
  simulateScan(page, scan);
  return page;
}

test('a scan of black text on yellowish paper is black and white', () => {
  const page = scannedTextPage({ tint: [0.94, 0.90, 0.80] });
  assert.ok(legacyCoverage(page) > 0.5, 'the page must reproduce the old misdetection');
  assert.ok(coverage(page) < LOWEST_THRESHOLD, `coverage ${coverage(page)}`);
});

test('a phone photo with a bluish cast and a shadow across it is black and white', () => {
  const page = scannedTextPage({ tint: [0.86, 0.92, 1], light: (u, v) => 1 - 0.45 * (u + v) / 2, noise: 4 });
  assert.ok(legacyCoverage(page) > 0.3, 'the page must reproduce the old misdetection');
  assert.ok(coverage(page) < LOWEST_THRESHOLD, `coverage ${coverage(page)}`);
});

test('a tinted photo of a document pasted into a white Word page is black and white', () => {
  const page = blankPage();
  writeText(page, { top: 50, bottom: 100 });
  writeText(page, { left: 100, top: 150, right: 495, bottom: 680, seed: 3 });
  simulateScan(page, { tint: [0.95, 0.89, 0.78], region: [80, 120, 515, 700] });
  assert.ok(legacyCoverage(page) > 0.2, 'the page must reproduce the old misdetection');
  assert.ok(coverage(page) < LOWEST_THRESHOLD, `coverage ${coverage(page)}`);
});

test('two pasted photos with different casts are black and white', () => {
  const page = blankPage();
  writeText(page, { left: 90, top: 80, right: 505, bottom: 380, seed: 4 });
  writeText(page, { left: 90, top: 470, right: 505, bottom: 770, seed: 5 });
  simulateScan(page, { tint: [0.95, 0.89, 0.78], region: [70, 60, 525, 400], seed: 8 });
  simulateScan(page, { tint: [0.85, 0.91, 1], region: [70, 450, 525, 790], seed: 9 });
  assert.ok(legacyCoverage(page) > 0.3, 'the page must reproduce the old misdetection');
  assert.ok(coverage(page) < LOWEST_THRESHOLD, `coverage ${coverage(page)}`);
});

test('a grainy scan does not turn into color through noise alone', () => {
  const page = scannedTextPage({ tint: [0.96, 0.93, 0.86], noise: 7 });
  assert.ok(coverage(page) < LOWEST_THRESHOLD, `coverage ${coverage(page)}`);
});

test('stray specks of color on a clean page are not counted', () => {
  const page = blankPage();
  writeText(page);
  const specks = scatterSpecks(page, 3000);
  assert.ok(legacyCoverage(page) >= specks / (page.width * page.height), 'the specks must count under the old rule');
  assert.equal(coverage(page), 0);
});

test('a red stamp on a yellowish scan still counts, and only the stamp', () => {
  const page = blankPage();
  writeText(page);
  const stamp = drawStamp(page, 430, 640) / (page.width * page.height);
  simulateScan(page, { tint: [0.94, 0.90, 0.80] });
  assert.ok(stamp > 0.002, 'the stamp must be large enough to matter at the shop threshold');
  assert.ok(coverage(page) > stamp * 0.7 && coverage(page) < stamp * 1.3, `coverage ${coverage(page)} for a stamp of ${stamp}`);
  assert.equal(classifyColor(coverage(page), 0.2), true);
});

test('colored text on a clean digital page counts exactly as before', () => {
  const page = blankPage();
  writeText(page, { bottom: 600 });
  writeText(page, { top: 620, bottom: 660, color: [0, 0, 238], seed: 6 });
  assert.ok(legacyCoverage(page) > 0.002, 'the blue lines must be enough to count as color');
  assert.equal(coverage(page), legacyCoverage(page));
});

test('a flat pastel background made by a designer stays color', () => {
  const page = blankPage([255, 226, 220]);
  writeText(page);
  assert.ok(coverage(page) > 0.5, `coverage ${coverage(page)}`);
});

test('a scan of a strongly yellow flyer stays color', () => {
  const page = blankPage([255, 235, 59]);
  writeText(page);
  simulateScan(page, { tint: [0.97, 0.97, 0.97] });
  assert.ok(coverage(page) > 0.5, `coverage ${coverage(page)}`);
});

test('a color photo on a white page stays color', () => {
  const page = blankPage();
  writeText(page, { bottom: 300 });
  drawPhoto(page, [80, 340, 515, 700]);
  simulateScan(page, { region: [80, 340, 515, 700], noise: 2 });
  assert.ok(coverage(page) > 0.2, `coverage ${coverage(page)}`);
});

test('a color photo on a yellowish scan stays color', () => {
  const page = blankPage();
  writeText(page, { bottom: 300 });
  drawPhoto(page, [80, 340, 515, 700]);
  simulateScan(page, { tint: [0.94, 0.90, 0.80] });
  assert.ok(coverage(page) > 0.15 && coverage(page) < 0.45, `coverage ${coverage(page)}`);
});

test('the analysis reports that a paper cast was ignored', async () => {
  const { analyzeColor } = await import('../src/color.js');
  const scan = scannedTextPage({ tint: [0.94, 0.90, 0.80] }), clean = blankPage();
  writeText(clean);
  assert.equal(analyzeColor(scan.data, scan.width, scan.height).castIgnored, true);
  assert.equal(analyzeColor(clean.data, clean.width, clean.height).castIgnored, false);
});

test('the analysis marks which pixels were counted as color', async () => {
  const { analyzeColor } = await import('../src/color.js');
  const page = blankPage();
  writeText(page);
  drawStamp(page, 430, 640);
  simulateScan(page, { tint: [0.94, 0.90, 0.80] });
  const { mask, coverage: share } = analyzeColor(page.data, page.width, page.height);
  assert.equal(mask.length, page.width * page.height);
  let inside = 0, outside = 0;
  for (let y = 0; y < page.height; y++) for (let x = 0; x < page.width; x++) {
    if (!mask[y * page.width + x]) continue;
    if (Math.abs(x - 430) <= 50 && Math.abs(y - 640) <= 50) inside++; else outside++;
  }
  assert.ok(inside > 1000, `marked inside the stamp: ${inside}`);
  assert.ok(outside < 20, `marked outside the stamp: ${outside}`);
  assert.equal(share, (inside + outside) / mask.length);
});

test('a photo taken under a warm lamp is black and white', () => {
  const page = scannedTextPage({ tint: [1, 0.88, 0.72], noise: 4 });
  assert.ok(coverage(page) < LOWEST_THRESHOLD, `coverage ${coverage(page)}`);
});

test('the highlight covers counted pixels and their direct neighbours only', async () => {
  const { overlayPixels } = await import('../src/color.js');
  const mask = new Uint8Array(5 * 5);
  mask[12] = 1; // centre of a 5 x 5 page
  const pixels = overlayPixels(mask, 5, 5);
  const alpha = (x, y) => pixels[(y * 5 + x) * 4 + 3];
  assert.equal(pixels.length, 5 * 5 * 4);
  assert.ok(alpha(2, 2) > 0 && alpha(1, 1) > 0 && alpha(3, 2) > 0, 'the pixel and its neighbours are highlighted');
  assert.equal(alpha(0, 0), 0);
  assert.equal(alpha(4, 2), 0);
});

test('the color report states the share, the limit and an ignored cast', async () => {
  const { describeColor } = await import('../src/color.js');
  assert.equal(describeColor(0, 0.2, false), 'Tidak ada warna terbaca.');
  assert.equal(describeColor(0.00416, 0.2, false), 'Warna terbaca pada 0,42% halaman (batas 0,2%).');
  assert.equal(describeColor(0.00001, 0.2, false), 'Warna terbaca pada kurang dari 0,01% halaman (batas 0,2%).');
  assert.equal(describeColor(0, 0.2, true), 'Tidak ada warna terbaca. Semburat kertas diabaikan.');
});

test('pixel data without page dimensions still gives the plain share of colored pixels', () => {
  assert.equal(colorCoverage(new Uint8ClampedArray([255, 0, 0, 255, 220, 220, 220, 255])), 0.5);
});
