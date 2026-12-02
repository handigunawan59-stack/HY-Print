import { OPS } from 'pdfjs-dist';
import { analyzePagePixels, hasNoVisibleText, isBlankPage, paperName } from './model.js';
import { fitCanvasScale } from './canvas-scale.js';
import { printAppearance } from './pdf-print-appearance.js';

const MAX_PAGE_PIXELS = 8_000_000;
const MAX_BLANK_CHECK_PIXELS = 32_000_000;

function pixelCount(viewport) {
  return Math.ceil(viewport.width) * Math.ceil(viewport.height);
}

async function renderPixels(page, viewport, { canvas, context }, appearance) {
  await page.render({ ...appearance, canvasContext: context, viewport }).promise;
  return context.getImageData(0, 0, canvas.width, canvas.height).data;
}

function makeThumbnail(canvas, factory) {
  const scale = Math.min(260 / canvas.width, 330 / canvas.height, 1);
  const width = Math.max(1, Math.round(canvas.width * scale));
  const height = Math.max(1, Math.round(canvas.height * scale));
  const thumbnail = factory.create(width, height);
  try {
    thumbnail.context.drawImage(canvas, 0, 0, width, height);
    return thumbnail.canvas.toDataURL('image/png');
  } finally {
    factory.destroy(thumbnail);
  }
}

function isPrintHidden(layer, config) {
  if (layer?.type === 'OCG') return config.getGroup(layer.id)?.visible === false;
  // Let PDF.js evaluate membership only when every referenced group is known.
  if (layer?.type !== 'OCMD' || layer.expression || !layer.ids?.length) return false;
  return layer.ids.every(id => config.getGroup(id)) && config.isVisible(layer) === false;
}

// Text extraction includes screen-only layers and omits their group IDs. The print
// operator list identifies those layers and the glyphs drawn inside each one.
async function onlyPrintHiddenText(page, items, appearance) {
  const config = await appearance.optionalContentConfigPromise;
  if (!config.getOrder()) return false;
  const { fnArray, argsArray } = await page.getOperatorList(appearance);
  const parents = [];
  const glyphs = [];
  let hidden = false;
  for (let index = 0; index < fnArray.length; index++) {
    switch (fnArray[index]) {
      case OPS.beginMarkedContent:
      case OPS.beginMarkedContentProps: {
        parents.push(hidden);
        const [tag, layer] = argsArray[index];
        if (tag === 'OC' && isPrintHidden(layer, config)) hidden = true;
        break;
      }
      case OPS.endMarkedContent:
        if (!parents.length) return false;
        hidden = parents.pop();
        break;
      case OPS.showText:
        if (!hidden) return false;
        for (const glyph of argsArray[index][0]) {
          if (typeof glyph === 'number') continue; // Spacing adjustment.
          if (typeof glyph?.unicode !== 'string') return false;
          glyphs.push(glyph.unicode);
        }
        break;
      case OPS.showSpacedText:
      case OPS.nextLineShowText:
      case OPS.nextLineSetSpacingShowText:
        // PDF.js normally normalizes these into showText. Keep unfamiliar data.
        return false;
    }
  }
  // PDF.js may insert layout whitespace during extraction. Every other character
  // must be accounted for by known hidden glyphs; keep uncertain text billable.
  const extracted = items.map(item => item.str).join('').replace(/\s/g, '');
  return !parents.length && extracted.length > 0 && glyphs.join('').replace(/\s/g, '') === extracted;
}

async function confirmBlankPage(page, sourceViewport, surface, factory, appearance) {
  try {
    const scale = fitCanvasScale(sourceViewport.width, sourceViewport.height, 2, MAX_BLANK_CHECK_PIXELS);
    const viewport = page.getViewport({ scale });
    const width = Math.ceil(viewport.width), height = Math.ceil(viewport.height);
    // At the canvas edge limit two renders can have the same resolution.
    if (width <= surface.canvas.width && height <= surface.canvas.height) return false;
    const text = await page.getTextContent();
    if (!hasNoVisibleText(text.items) && !(await onlyPrintHiddenText(page, text.items, appearance))) return false;

    factory.reset(surface, width, height);
    return isBlankPage(await renderPixels(page, viewport, surface, appearance));
  } catch {
    // Keep the page in the estimate when its contents cannot be verified.
    return false;
  }
}

export async function inspectPdfPage(pdf, number) {
  const page = await pdf.getPage(number);
  const factory = pdf.canvasFactory;
  let surface;
  try {
    const sourceViewport = page.getViewport({ scale: 1 });
    if (!(sourceViewport.width >= 1 && sourceViewport.height >= 1 && pixelCount(sourceViewport) <= MAX_PAGE_PIXELS)) {
      throw new Error(`Ukuran halaman ${number} terlalu besar untuk diproses dengan aman. Ekspor ulang dengan ukuran kertas standar.`);
    }
    const scale = fitCanvasScale(sourceViewport.width, sourceViewport.height, 1, MAX_PAGE_PIXELS);
    const viewport = page.getViewport({ scale });
    surface = factory.create(Math.ceil(viewport.width), Math.ceil(viewport.height));
    const appearance = printAppearance(pdf);
    const initial = analyzePagePixels(await renderPixels(page, viewport, surface, appearance));
    const thumb = makeThumbnail(surface.canvas, factory);
    const blank = initial.blank && await confirmBlankPage(page, sourceViewport, surface, factory, appearance);
    const width = sourceViewport.width * 25.4 / 72;
    const height = sourceViewport.height * 25.4 / 72;
    return { number, width, height, paper: paperName(width, height), coverage: initial.coverage, blank, thumb };
  } finally {
    if (surface) factory.destroy(surface);
    page.cleanup();
  }
}
