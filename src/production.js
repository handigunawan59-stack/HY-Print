import { filterPages, classifyColor } from "./model.js";
import { cleanSettings } from "./settings.js";

export function paperKey(page) {
  const dimensions = [page.width, page.height].sort((a, b) => a - b);
  if (dimensions.some((n) => !Number.isFinite(n) || n <= 0))
    throw new Error("Ukuran halaman tidak valid.");
  // 0.1 mm grouping preserves standard PDF rounding while keeping custom sizes separate.
  return dimensions.map((n) => n.toFixed(1)).join("x");
}
export function createJob(
  documents,
  rawSettings,
  { mode = "all", paper = "all" } = {},
) {
  const settings = cleanSettings(rawSettings),
    lines = [],
    pages = [],
    groups = new Map();
  const errors = documents
    .filter((doc) => doc.rangeDirty)
    .map((doc) => `Terapkan pilihan halaman pada ${doc.name}.`);
  let selectedPages = 0;
  for (const doc of documents) {
    const selected = filterPages(doc.pages, mode, true, true).filter(
      (p) => paper === "all" || paperKey(p) === paper,
    );
    if (!selected.length) continue;
    if (doc.kind === "docx" && !doc.reviewed)
      errors.push(`Periksa dan setujui hasil Word: ${doc.name}.`);
    const docLines = new Map();
    for (const p of selected) {
      if (!Number.isInteger(p.copies) || p.copies < 1 || p.copies > 99)
        throw new Error("Salinan harus berupa angka bulat 1–99.");
      const key = paperKey(p);
      groups.set(key, {
        key,
        paper: p.paper,
        width: Math.min(p.width, p.height),
        height: Math.max(p.width, p.height),
      });
      selectedPages++;
      const customRate = !!settings.paperRates?.[p.paper],
        rates = settings.paperRates?.[p.paper] || settings;
      const rate = p.color ? rates.colorPrice : rates.bwPrice,
        lineKey = `${key}:${p.color}`;
      if (!docLines.has(lineKey))
        docLines.set(lineKey, {
          documentId: doc.id,
          documentName: doc.name,
          paper: p.paper,
          paperKey: key,
          color: p.color,
          quantity: 0,
          rate,
          amount: 0,
          customRate,
        });
      const line = docLines.get(lineKey);
      line.quantity += p.copies;
      line.amount += p.copies * rate;
      pages.push({
        documentId: doc.id,
        documentName: doc.name,
        number: p.number,
        color: p.color,
        copies: p.copies,
        width: p.width,
        height: p.height,
      });
    }
    lines.push(...docLines.values());
  }
  const plan = pages.flatMap(({ copies, ...p }) =>
    Array.from({ length: copies }, () => ({ ...p })),
  );
  if (!plan.length) errors.push("Pilih setidaknya satu halaman berisi.");
  if (plan.length > 250)
    errors.push(
      "Maksimal 250 sisi cetak termasuk salinan. Kurangi pilihan halaman atau salinan.",
    );
  if (groups.size > 1)
    errors.push(
      "Ada beberapa ukuran kertas. Pilih satu kelompok ukuran kertas untuk setiap tugas cetak.",
    );
  const bw = plan.filter((p) => !p.color).length,
    color = plan.length - bw;
  return {
    createdAt: new Date().toISOString(),
    settings,
    lines,
    plan,
    groups: [...groups.values()],
    errors,
    selectedPages,
    impressions: plan.length,
    sheets: plan.length,
    bw,
    color,
    total: lines.reduce((n, l) => n + l.amount, 0),
  };
}
export function reclassifyPages(pages, threshold) {
  for (const page of pages)
    if (!page.colorOverride)
      page.color = classifyColor(page.coverage, threshold);
}
export function validateWordLayout({
  width,
  height,
  scrollWidth,
  clientWidth,
  scrollHeight,
  clientHeight,
  expectedHeight,
  brokenImages,
}) {
  if (brokenImages)
    throw new Error(
      "Gambar Word tidak dapat dimuat. Simpan sebagai PDF di Microsoft Word agar gambar tidak hilang.",
    );
  if (width < 1 || height < 1 || width > 2500 || height > 3500)
    throw new Error(
      "Ukuran halaman Word tidak dapat diproses. Simpan sebagai PDF di Word.",
    );
  if (
    scrollWidth > clientWidth + 3 ||
    scrollHeight > clientHeight + 3 ||
    (Number.isFinite(expectedHeight) &&
      expectedHeight > 0 &&
      height > expectedHeight + 3)
  )
    throw new Error(
      "Isi Word melewati batas halaman. Simpan sebagai PDF di Microsoft Word agar isi tidak terpotong.",
    );
}
