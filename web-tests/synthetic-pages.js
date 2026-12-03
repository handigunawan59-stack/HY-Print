// Synthetic pages for color detection tests, so no customer document is needed.
// Pages are A4 at 72 dpi, the size the app analyses.
export const WIDTH = 595, HEIGHT = 842;

/** Deterministic random numbers (mulberry32) so every run sees the same page. */
export function random(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function gaussian(rand) {
  let u = 0;
  while (u === 0) u = rand();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rand());
}

export function blankPage(color = [255, 255, 255], width = WIDTH, height = HEIGHT) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < data.length; i += 4) {
    data[i] = color[0]; data[i + 1] = color[1]; data[i + 2] = color[2]; data[i + 3] = 255;
  }
  return { data, width, height };
}
function blend(page, x, y, color, alpha = 1) {
  if (x < 0 || y < 0 || x >= page.width || y >= page.height) return;
  const i = (y * page.width + x) * 4;
  for (let c = 0; c < 3; c++) page.data[i + c] = page.data[i + c] * (1 - alpha) + color[c] * alpha;
}
export function fillRect(page, x, y, w, h, color) {
  for (let yy = y; yy < y + h; yy++) for (let xx = x; xx < x + w; xx++) blend(page, xx, yy, color);
}

/** Lines of thin strokes with a softened edge, like small anti-aliased text. */
export function writeText(page, { left = 60, top = 70, right = 535, bottom = 770, color = [25, 25, 25], lineHeight = 14, seed = 1 } = {}) {
  const rand = random(seed);
  for (let y = top; y + 8 <= bottom; y += lineHeight) {
    const lineEnd = left + (right - left) * (0.6 + 0.4 * rand());
    let x = left;
    while (x < lineEnd) {
      const letters = 2 + Math.floor(rand() * 8);
      for (let l = 0; l < letters && x < lineEnd; l++) {
        for (let dy = 0; dy < 7; dy++) { blend(page, x, y + dy, color); blend(page, x + 1, y + dy, color, 0.45); }
        if (rand() < 0.5) { const bar = y + Math.floor(rand() * 7); for (let dx = 0; dx < 3; dx++) blend(page, x + dx, bar, color); }
        x += 4;
      }
      x += 5;
    }
  }
}

/** A ring with a bar across it, like an ink stamp. Returns the number of pixels painted. */
export function drawStamp(page, cx, cy, { radius = 46, thickness = 6, color = [200, 40, 60] } = {}) {
  let painted = 0;
  for (let y = cy - radius; y <= cy + radius; y++) for (let x = cx - radius; x <= cx + radius; x++) {
    const distance = Math.hypot(x - cx, y - cy);
    const onRing = distance <= radius && distance > radius - thickness;
    const onBar = Math.abs(y - cy) <= 3 && Math.abs(x - cx) <= radius - thickness - 6;
    if (onRing || onBar) { blend(page, x, y, color); painted++; }
  }
  return painted;
}

/**
 * Turn part of a page into something a scanner or phone camera would produce:
 * uneven light, a color cast from the paper or the lamp, and sensor noise.
 * `light(u, v)` receives the position as fractions of the page.
 */
export function simulateScan(page, { tint = [1, 1, 1], light = () => 1, noise = 3, seed = 7, region = [0, 0, page.width, page.height] } = {}) {
  const rand = random(seed), [x0, y0, x1, y1] = region;
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
    const i = (y * page.width + x) * 4, level = light(x / page.width, y / page.height);
    for (let c = 0; c < 3; c++) page.data[i + c] = page.data[i + c] * level * tint[c] + gaussian(rand) * noise;
  }
}

/** Single pixels of a random hue scattered over the page. Returns how many were placed. */
export function scatterSpecks(page, count, { strength = 45, seed = 11 } = {}) {
  const rand = random(seed), used = new Set();
  let placed = 0;
  while (placed < count) {
    const x = 2 + Math.floor(rand() * (page.width - 4) / 3) * 3, y = 2 + Math.floor(rand() * (page.height - 4) / 3) * 3;
    if (used.has(y * page.width + x)) continue;
    used.add(y * page.width + x);
    const color = [215, 215, 215];
    color[Math.floor(rand() * 3)] -= strength;
    blend(page, x, y, color);
    placed++;
  }
  return placed;
}

/** A smooth picture whose hue changes across the page, like a color photo. */
export function drawPhoto(page, [x0, y0, x1, y1]) {
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
    const u = (x - x0) / (x1 - x0), v = (y - y0) / (y1 - y0);
    blend(page, x, y, [120 + 110 * Math.sin(6 * u), 120 + 110 * Math.sin(5 * v + 2), 120 + 110 * Math.sin(4 * (u + v) + 4)]);
  }
}

/** The rule the app used before: share of pixels whose channels differ by 30 or more. */
export function legacyCoverage({ data }) {
  let colored = 0;
  for (let i = 0; i < data.length; i += 4) {
    if (Math.max(data[i], data[i + 1], data[i + 2]) - Math.min(data[i], data[i + 1], data[i + 2]) >= 30) colored++;
  }
  return colored / (data.length / 4);
}
