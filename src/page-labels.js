import { filterPages } from './model.js';

// PDF page labels (/PageLabels) are the numbers a viewer such as Foxit or
// Acrobat shows: "Sampul", "i", "ii", …, "1", "2". They can differ from the
// physical page order that HY Print prints with.

const ROMAN = [[1000, 'm'], [900, 'cm'], [500, 'd'], [400, 'cd'], [100, 'c'], [90, 'xc'],
  [50, 'l'], [40, 'xl'], [10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i']];

function toRoman(value) {
  let text = '';
  for (const [amount, symbol] of ROMAN) while (value >= amount) { text += symbol; value -= amount; }
  return text;
}
function romanValue(text) {
  if (!/^[ivxlcdm]+$/.test(text)) return null;
  let value = 0, rest = text;
  for (const [amount, symbol] of ROMAN) while (rest.startsWith(symbol)) { value += amount; rest = rest.slice(symbol.length); }
  // Only canonical numerals ("iv", not "iiii") count as a sequence.
  return !rest && toRoman(value) === text ? value : null;
}

/** Split a label into a style, a prefix and a numeric value so runs can be compressed. */
function parseLabel(label) {
  const decimal = /^(.*?)(\d+)$/.exec(label);
  if (decimal) return { style: 'decimal', prefix: decimal[1], value: Number(decimal[2]) };
  if (/^[ivxlcdm]+$/.test(label)) {
    const value = romanValue(label);
    if (value) return { style: 'roman', prefix: '', value };
  }
  if (/^[IVXLCDM]+$/.test(label)) {
    const value = romanValue(label.toLowerCase());
    if (value) return { style: 'ROMAN', prefix: '', value };
  }
  return { style: 'text', prefix: label, value: null };
}
function follows(previous, next) {
  return previous.style !== 'text' && previous.style === next.style
    && previous.prefix === next.prefix && next.value === previous.value + 1;
}

/** Normalise pdf.js getPageLabels() output; null when the PDF has no meaningful labels. */
export function normalizePageLabels(labels, pageCount) {
  if (!Array.isArray(labels) || labels.length !== pageCount) return null;
  const clean = labels.map((label, index) => {
    const text = typeof label === 'string' ? label.trim() : '';
    return text || String(index + 1);
  });
  return clean.some((label, index) => label !== String(index + 1)) ? clean : null;
}

const labelOf = page => page.label ?? String(page.number);

/** Page labels for one category, compressed into runs such as "Sampul, ii-v, 1-12". */
export function pageLabelList(pages, mode = 'all') {
  const sorted = [...new Map(filterPages(pages, mode).map(page => [page.number, page])).values()]
    .sort((a, b) => a.number - b.number);
  const runs = [];
  for (let i = 0; i < sorted.length; i++) {
    const first = sorted[i];
    let last = first;
    while (i + 1 < sorted.length && sorted[i + 1].number === last.number + 1
      && follows(parseLabel(labelOf(last)), parseLabel(labelOf(sorted[i + 1])))) last = sorted[++i];
    runs.push(first === last ? labelOf(first) : `${labelOf(first)}-${labelOf(last)}`);
  }
  return runs.join(', ');
}

/** Labels used by more than one page, with their physical numbers. */
export function duplicateLabels(pages) {
  const seen = new Map();
  for (const page of pages) {
    const label = labelOf(page);
    if (!seen.has(label)) seen.set(label, []);
    seen.get(label).push(page.number);
  }
  return [...seen].filter(([, numbers]) => numbers.length > 1).map(([label, numbers]) => ({ label, numbers }));
}
