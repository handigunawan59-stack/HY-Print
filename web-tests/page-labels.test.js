import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizePageLabels, pageLabelList, duplicateLabels } from '../src/page-labels.js';

// A dissertation: cover, roman front matter, then chapters numbered from 1.
const labels = ['Sampul', 'i', 'ii', 'iii', 'iv', '1', '2', '3', '4', '5'];
const pages = labels.map((label, index) => ({
  number: index + 1, label, color: false, blank: false,
}));

test('labels that only repeat the page order are treated as no labels', () => {
  assert.equal(normalizePageLabels(['1', '2', '3'], 3), null);
  assert.equal(normalizePageLabels(null, 3), null);
  assert.equal(normalizePageLabels(['i', 'ii'], 3), null, 'length mismatch is ignored');
  assert.deepEqual(normalizePageLabels(['Sampul', '', ' ii '], 3), ['Sampul', '2', 'ii']);
});

test('label lists compress roman and decimal runs and keep text labels', () => {
  assert.equal(pageLabelList(pages), 'Sampul, i-iv, 1-5');
  pages[6].color = true; // label "2"
  pages[3].color = true; // label "iii"
  assert.equal(pageLabelList(pages, 'color'), 'iii, 2');
  assert.equal(pageLabelList(pages, 'bw'), 'Sampul, i-ii, iv, 1, 3-5');
});

test('runs only join physically adjacent pages with the same style and prefix', () => {
  const mixed = ['A-1', 'A-2', 'B-3', 'x', 'xi', 'XII', 'iiii', 'v'].map((label, i) => ({
    number: i + 1, label, color: false, blank: false,
  }));
  assert.equal(pageLabelList(mixed), 'A-1-A-2, B-3, x-xi, XII, iiii, v');
  // A gap in physical order breaks a run even if labels continue.
  const gap = [{ number: 1, label: '7' }, { number: 3, label: '8' }];
  assert.equal(pageLabelList(gap), '7, 8');
});

test('pages without labels fall back to the physical number', () => {
  assert.equal(pageLabelList([{ number: 4 }, { number: 5 }]), '4-5');
});

test('duplicate labels are reported with their physical pages', () => {
  const repeated = ['1', '2', '1', '2', 'Lampiran'].map((label, i) => ({ number: i + 1, label }));
  assert.deepEqual(duplicateLabels(repeated), [
    { label: '1', numbers: [1, 3] },
    { label: '2', numbers: [2, 4] },
  ]);
  assert.deepEqual(duplicateLabels(pages), []);
});
