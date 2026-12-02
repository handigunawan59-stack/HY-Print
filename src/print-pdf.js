import { PDFDocument, PrintScaling } from "pdf-lib";
import { filterPages } from "./model.js";

export function selectedPrintPages(pages, mode) {
  return filterPages(pages, mode, true).map(page => page.number);
}

export async function preparePrintPdf(bytes, pageNumbers, copies) {
  if (!Number.isInteger(copies) || copies < 1 || copies > 99)
    throw new Error("Jumlah salinan harus berupa angka bulat 1–99.");
  if (!pageNumbers.length)
    throw new Error("Pilih setidaknya satu halaman untuk dicetak.");

  const source = await PDFDocument.load(bytes);
  const form = source.getForm();
  if (form.getFields().length) form.flatten();

  const output = await PDFDocument.create();
  output.catalog.getOrCreateViewerPreferences().setPrintScaling(PrintScaling.None);
  const indices = Array.from({ length: copies }, () => pageNumbers.map(number => number - 1)).flat();
  for (const page of await output.copyPages(source, indices)) output.addPage(page);
  return output.save();
}

/** Copy color pages losslessly; flatten explicit B/W pages using the supplied 300 dpi renderer. */
export async function buildPrintPdf(
  job,
  documents,
  rasterize,
  onProgress = () => {},
) {
  const output = await PDFDocument.create(),
    sources = new Map(),
    cache = new Map();
  output.setTitle("HY Print — Berkas siap cetak");
  output.setCreator("HY Print");
  output.catalog
    .getOrCreateViewerPreferences()
    .setPrintScaling(PrintScaling.None);
  for (const [index, item] of job.plan.entries()) {
    const doc = documents.get(item.documentId);
    if (!doc)
      throw new Error(
        "Dokumen sumber tidak tersedia. Tambahkan kembali dokumen.",
      );
    const key = `${item.documentId}:${item.number}:${item.color}`;
    if (item.color) {
      if (!sources.has(doc.id)) {
        const source = await PDFDocument.load(doc.bytes);
        // Flatten form values before copying so widgets are not lost in print/export.
        const form = source.getForm();
        if (form.getFields().length) form.flatten();
        sources.set(doc.id, source);
      }
      const [copy] = await output.copyPages(sources.get(doc.id), [
        item.number - 1,
      ]);
      output.addPage(copy);
    } else {
      if (!cache.has(key))
        cache.set(key, await output.embedPng(await rasterize(doc, item)));
      const page = output.addPage([
        (item.width * 72) / 25.4,
        (item.height * 72) / 25.4,
      ]);
      page.drawImage(cache.get(key), {
        x: 0,
        y: 0,
        width: page.getWidth(),
        height: page.getHeight(),
      });
    }
    onProgress(index + 1, job.plan.length);
  }
  return output.save();
}
