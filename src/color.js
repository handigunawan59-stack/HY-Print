// Decide which pixels of a rendered page are really colored.
//
// Counting every pixel whose channels differ is not enough: a scan or phone
// photo of a black and white document carries the tint of its paper or lamp
// over the whole page. A page is therefore read in three steps:
//   1. find the tints shared by large, noisy, light areas (paper casts);
//   2. measure each pixel against the tint that explains it best;
//   3. drop pixels whose surroundings carry no color of their own (specks).

const CHROMA_MIN = 30;          // channel spread from which a pixel counts as colored
const LIGHT_FLOOR = 40;         // darker pixels say too little about the paper tint
const BIN = 0.02, HALF_RANGE = 0.5, BINS = 50;   // histogram of log(r/g) and log(b/g)
const NO_BIN = 0xFFFF;
const CAST_MIN_SHARE = 0.02;    // a cast covers at least this share of the page
const CAST_MIN_STRENGTH = 0.02; // weaker tints need no correction
const CAST_MAX_STRENGTH = 0.3;  // stronger tints are a color someone chose
const FLAT_SHARE = 0.6;         // identical neighbours: a digital fill, not paper
const MAX_CASTS = 2;            // for example two photos pasted on one page
const NEIGHBOUR_NET = 90;       // summed signed color a 3x3 neighbourhood must carry

const LOG = Float64Array.from({ length: 256 }, (_, value) => Math.log(Math.max(value, 1)));
const luma = (r, g, b) => (r * 77 + g * 150 + b * 29) >> 8;

function densestWindow(histogram) {
  let best = { row: 0, column: 0, count: 0 };
  for (let row = 0; row < BINS; row++) for (let column = 0; column < BINS; column++) {
    let count = 0;
    for (let r = Math.max(0, row - 1); r <= Math.min(BINS - 1, row + 1); r++)
      for (let c = Math.max(0, column - 1); c <= Math.min(BINS - 1, column + 1); c++) count += histogram[r * BINS + c];
    if (count > best.count) best = { row, column, count };
  }
  return best;
}

/** Channel gains of the paper casts on a page, each scaled so its largest gain is 1. */
function findCasts(rgba, width, height) {
  const total = width * height, lumaCount = new Uint32Array(256);
  for (let i = 0; i < rgba.length; i += 4) lumaCount[luma(rgba[i], rgba[i + 1], rgba[i + 2])]++;
  let bright = 255;
  for (let seen = lumaCount[255]; bright > 0 && seen < total * 0.1; seen += lumaCount[--bright]);
  const lightMin = Math.max(LIGHT_FLOOR, bright * 0.5);

  const bins = new Uint16Array(total).fill(NO_BIN), histogram = new Uint32Array(BINS * BINS);
  for (let p = 0, i = 0; p < total; p++, i += 4) {
    const r = rgba[i], g = rgba[i + 1], b = rgba[i + 2];
    if ((r === g && g === b) || Math.min(r, g, b) < 8 || luma(r, g, b) < lightMin) continue;
    const row = Math.floor((LOG[r] - LOG[g] + HALF_RANGE) / BIN), column = Math.floor((LOG[b] - LOG[g] + HALF_RANGE) / BIN);
    if (row < 0 || row >= BINS || column < 0 || column >= BINS) continue;
    bins[p] = row * BINS + column;
    histogram[bins[p]]++;
  }

  const casts = [], inCluster = new Uint8Array(BINS * BINS);
  for (let attempt = 0; attempt < 6 && casts.length < MAX_CASTS; attempt++) {
    const peak = densestWindow(histogram);
    if (peak.count < total * CAST_MIN_SHARE) break;

    let weight = 0, red = 0, blue = 0;
    inCluster.fill(0);
    for (let row = Math.max(0, peak.row - 3); row <= Math.min(BINS - 1, peak.row + 3); row++)
      for (let column = Math.max(0, peak.column - 3); column <= Math.min(BINS - 1, peak.column + 3); column++) {
        const bin = row * BINS + column;
        inCluster[bin] = 1;
        if (Math.abs(row - peak.row) > 2 || Math.abs(column - peak.column) > 2) continue;
        weight += histogram[bin];
        red += histogram[bin] * ((row + 0.5) * BIN - HALF_RANGE);
        blue += histogram[bin] * ((column + 0.5) * BIN - HALF_RANGE);
      }

    // Paper is noisy: neighbouring pixels of the same tint rarely match exactly.
    let pairs = 0, identical = 0;
    for (let p = 0; p < total - 1; p++) {
      if (bins[p] === NO_BIN || bins[p + 1] === NO_BIN || !inCluster[bins[p]] || !inCluster[bins[p + 1]] || (p + 1) % width === 0) continue;
      const i = p * 4;
      pairs++;
      if (rgba[i] === rgba[i + 4] && rgba[i + 1] === rgba[i + 5] && rgba[i + 2] === rgba[i + 6]) identical++;
    }
    for (let bin = 0; bin < inCluster.length; bin++) if (inCluster[bin]) histogram[bin] = 0;

    const gains = [Math.exp(red / weight), 1, Math.exp(blue / weight)], top = Math.max(...gains);
    const strength = 1 - Math.min(...gains) / top;
    if (strength < CAST_MIN_STRENGTH || strength > CAST_MAX_STRENGTH) continue;
    if (pairs > 0 && identical / pairs >= FLAT_SHARE) continue;
    casts.push(gains.map(gain => gain / top));
  }
  return casts;
}

/**
 * Analyse one rendered page.
 * Returns the share of colored pixels, whether a paper cast was ignored, and a
 * mask with 1 for every pixel counted as color.
 * Without page dimensions only the plain per-pixel rule can be applied.
 */
export function analyzeColor(rgba, width, height) {
  const total = Math.floor(rgba.length / 4), mask = new Uint8Array(total);
  if (!total) return { coverage: 0, castIgnored: false, mask };
  const shaped = Number.isInteger(width) && Number.isInteger(height) && width > 0 && width * height === total;
  const casts = shaped ? findCasts(rgba, width, height) : [];

  // Signed color of each pixel under the tint that explains it best.
  const first = new Int16Array(total), second = new Int16Array(total);
  for (let p = 0, i = 0; p < total; p++, i += 4) {
    let r = rgba[i], g = rgba[i + 1], b = rgba[i + 2];
    let spread = Math.max(r, g, b) - Math.min(r, g, b);
    for (const [kr, kg, kb] of casts) {
      const cr = rgba[i] / kr, cg = rgba[i + 1] / kg, cb = rgba[i + 2] / kb;
      const corrected = Math.max(cr, cg, cb) - Math.min(cr, cg, cb);
      if (corrected < spread) { spread = corrected; r = cr; g = cg; b = cb; }
    }
    first[p] = r - g;
    second[p] = b - (r + g) / 2;
    if (spread >= CHROMA_MIN) mask[p] = 1;
  }

  let colored = 0;
  for (let p = 0; p < total; p++) {
    if (!mask[p]) continue;
    if (shaped) {
      const x = p % width, y = (p - x) / width;
      let sumFirst = 0, sumSecond = 0;
      for (let yy = Math.max(0, y - 1); yy <= Math.min(height - 1, y + 1); yy++)
        for (let xx = Math.max(0, x - 1); xx <= Math.min(width - 1, x + 1); xx++) {
          sumFirst += first[yy * width + xx];
          sumSecond += second[yy * width + xx];
        }
      if (Math.max(Math.abs(sumFirst), Math.abs(sumSecond)) < NEIGHBOUR_NET) { mask[p] = 2; continue; }
    }
    colored++;
  }
  for (let p = 0; p < total; p++) if (mask[p] === 2) mask[p] = 0;
  return { coverage: colored / total, castIgnored: casts.length > 0, mask };
}

const HIGHLIGHT = [255, 0, 170, 150];

/** Image pixels that highlight the counted color, widened by one pixel so thin strokes stay visible. */
export function overlayPixels(mask, width, height) {
  const pixels = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    if (!mask[y * width + x]) continue;
    for (let yy = Math.max(0, y - 1); yy <= Math.min(height - 1, y + 1); yy++)
      for (let xx = Math.max(0, x - 1); xx <= Math.min(width - 1, x + 1); xx++) pixels.set(HIGHLIGHT, (yy * width + xx) * 4);
  }
  return pixels;
}

const percent = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 2 });

/** One line for the operator: how much color was read, against which limit. */
export function describeColor(coverage, thresholdPercent, castIgnored) {
  const share = coverage * 100;
  const amount = share <= 0 ? 'Tidak ada warna terbaca.'
    : `Warna terbaca pada ${share < 0.01 ? 'kurang dari 0,01' : percent.format(share)}% halaman (batas ${percent.format(thresholdPercent)}%).`;
  return castIgnored ? `${amount} Semburat kertas diabaikan.` : amount;
}
