import test from 'node:test';
import assert from 'node:assert/strict';
import {fitCanvasScale} from '../src/canvas-scale.js';

const printScale = 300 / 72;

test('ordinary A4 pages keep the requested 300 dpi', () => {
  assert.equal(fitCanvasScale(595.28, 841.89, printScale), printScale);
});

test('long banners fit a browser canvas in either orientation', () => {
  for (const [width, height] of [[40, 40000], [40000, 40]]) {
    const scale = fitCanvasScale(width, height, printScale);
    assert.equal(Math.ceil(Math.max(width, height) * scale), 32767);
    assert.ok(Math.ceil(Math.min(width, height) * scale) >= 32);
  }
});

test('rounding both canvas edges up stays within the pixel budget', () => {
  for (const [width, height] of [[1300.2, 1800.3], [1800.3, 1300.2]]) {
    const scale = fitCanvasScale(width, height, printScale);
    const pixels = Math.ceil(width * scale) * Math.ceil(height * scale);
    assert.ok(pixels <= 16000000);
    assert.ok(pixels >= 15980000);
  }
});

test('respects the independent pixel budgets for initial and high-resolution inspection', () => {
  const initial = fitCanvasScale(2000, 2000, 3, 8_000_000);
  const verification = fitCanvasScale(2000, 2000, 3, 32_000_000);
  assert.ok(Math.ceil(2000 * initial) ** 2 <= 8_000_000);
  const verificationPixels = Math.ceil(2000 * verification) ** 2;
  assert.ok(verificationPixels > 31_000_000 && verificationPixels <= 32_000_000);
});
