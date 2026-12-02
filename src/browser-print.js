import {fitCanvasScale} from './canvas-scale.js';
import {printAppearance} from './pdf-print-appearance.js';

let disposePreviousPrint;

// Every sheet becomes a bitmap held by the print iframe. Large jobs (e.g. 100+
// pages at 300 dpi = several GB decoded) freeze or crash the browser, so the
// resolution drops as the page count grows.
export function printDpi(sheetCount) {
  if (sheetCount <= 30) return 300;
  if (sheetCount <= 80) return 200;
  return 150;
}

async function renderPrintPage(page, canvas, printOptions, grayscale, dpi) {
  try {
    const size = page.getViewport({scale: 1});
    const scale = fitCanvasScale(size.width, size.height, dpi / 72);
    const viewport = page.getViewport({scale});
    canvas.width = Math.ceil(viewport.width);
    canvas.height = Math.ceil(viewport.height);
    const context = canvas.getContext('2d');
    await page.render({
      ...printOptions,
      canvasContext: context,
      viewport,
    }).promise;

    if (grayscale) {
      // The color blend takes hue/saturation from the fill and luminosity from
      // the printed PDF. A neutral fill removes chroma in place at print DPI.
      context.globalCompositeOperation = 'color';
      if (context.globalCompositeOperation !== 'color') throw new Error('Browser tidak mendukung konversi hitam putih.');
      context.fillStyle = '#000';
      context.fillRect(0, 0, canvas.width, canvas.height);
    }

    // Normal jobs stay lossless (PNG). Large jobs use JPEG (the white background
    // is already painted), which is far smaller and faster to encode.
    const type = dpi < 300 ? 'image/jpeg' : 'image/png';
    const blob = await new Promise(resolve => canvas.toBlob(resolve, type, 0.92));
    if (!blob) throw new Error(`Halaman ${page.pageNumber} gagal dirender.`);
    return {size, blob};
  } finally {
    canvas.width = canvas.height = 0;
    page.cleanup();
  }
}

export async function printSelectedPages(pdf, sheets, title, onProgress) {
  disposePreviousPrint?.();

  const frame = document.createElement('iframe');
  frame.title = 'Dokumen untuk dicetak';
  frame.setAttribute('aria-hidden', 'true');
  frame.tabIndex = -1;
  frame.style.cssText = 'position:fixed;width:1px;height:1px;left:-10000px;border:0';
  document.body.append(frame);

  const urls = [];
  const dispose = () => {
    frame.remove();
    for (const url of urls) URL.revokeObjectURL(url);
    if (disposePreviousPrint === dispose) disposePreviousPrint = undefined;
  };
  disposePreviousPrint = dispose;

  try {
    const printWindow = frame.contentWindow;
    const printDocument = frame.contentDocument;
    printDocument.title = title;

    const style = printDocument.createElement('style');
    style.textContent = 'html,body{margin:0} img{display:block;break-inside:avoid;break-before:page} img:first-child{break-before:auto}';
    printDocument.head.append(style);

    const pageSizes = new Map();
    const printOptions = printAppearance(pdf);
    // PDF.js registers embedded fonts in the document that loaded the PDF.
    const canvas = document.createElement('canvas');
    const dpi = printDpi(sheets.length);

    for (const [index, {number, grayscale}] of sheets.entries()) {
      onProgress(index + 1, sheets.length);
      const page = await pdf.getPage(number);
      const {size, blob} = await renderPrintPage(page, canvas, printOptions, grayscale, dpi);

      const image = printDocument.createElement('img');
      image.alt = '';
      const dimensions = `${size.width}pt ${size.height}pt`;
      if (!pageSizes.has(dimensions)) {
        const name = `paper-${pageSizes.size}`;
        pageSizes.set(dimensions, name);
        style.sheet.insertRule(`@page ${name} { size: ${dimensions}; margin: 0 }`, style.sheet.cssRules.length);
      }
      image.style.page = pageSizes.get(dimensions);
      // Round down to avoid spilling into an extra sheet during print layout.
      image.style.width = `${Math.floor(size.width * 100) / 100}pt`;
      image.style.height = `${Math.floor(size.height * 100) / 100}pt`;

      const url = URL.createObjectURL(blob);
      urls.push(url);
      image.src = url;
      printDocument.body.append(image);
      // Let the UI repaint progress instead of freezing during long jobs.
      await new Promise(resolve => setTimeout(resolve));
    }
    // Make sure every bitmap is loaded before the print dialog snapshots layout.
    await Promise.all(Array.from(printDocument.images, img => img.decode().catch(() => {})));
    printWindow.addEventListener('afterprint', dispose, {once: true});
    printWindow.print();
  } catch (error) {
    dispose();
    throw error;
  }
}
