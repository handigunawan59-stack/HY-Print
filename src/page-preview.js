import { fitCanvasScale } from './canvas-scale.js';
import { correctPage } from './page-correction.js';
import { printAppearance } from './pdf-print-appearance.js';

/** The dialog owns one document and one active PDF.js render at a time. */
export function initPagePreview(onCorrection) {
  const field = (name) => document.getElementById('preview-' + name);
  const dialog = field('dialog');
  const color = field('color');
  const blank = field('blank');
  const jump = field('jump');
  const zoomIn = document.getElementById('zoom-in');
  const zoomOut = document.getElementById('zoom-out');
  let doc, renderTask;
  let number = 1,
    zoom = 1,
    revision = 0;

  function clearRender() {
    revision++;
    renderTask?.cancel();
    renderTask = null;
    const canvas = field('canvas');
    canvas.width = canvas.height = 0;
    color.disabled = blank.disabled = true;
  }

  function syncCorrections() {
    if (!doc) return;
    const page = doc.pages[number - 1];
    color.value = page.color ? 'color' : 'bw';
    blank.value = page.blank ? 'blank' : 'content';
    const classification = page.blank ? 'Kosong' : page.color ? 'Warna' : 'Hitam putih';
    field('meta').textContent =
      `${page.paper} · ${page.width.toFixed(1)} × ${page.height.toFixed(1)} mm · ${classification} · warna ${(page.coverage * 100).toFixed(3)}%`;
    field('correction-status').textContent =
      page.colorOverride || page.blankOverride
        ? 'Koreksi manual aktif. Estimasi dan daftar nomor sudah diperbarui.'
        : 'Hasil deteksi otomatis. Koreksi jika perlu.';
  }

  async function renderPage() {
    clearRender();
    const current = revision;
    field('title').textContent = `${doc.name} — halaman ${number}`;
    jump.value = number;
    jump.max = doc.pages.length;
    field('count').textContent = 'dari ' + doc.pages.length;
    field('prev').disabled = number === 1;
    field('next').disabled = number === doc.pages.length;
    document.getElementById('zoom-label').textContent = Math.round(zoom * 100) + '%';
    zoomOut.disabled = zoom <= 0.5;
    zoomIn.disabled = zoom >= 3;
    syncCorrections();
    if (!dialog.open) dialog.showModal();
    field('status').textContent = 'Memuat halaman…';

    let page, buffer;
    try {
      page = await doc.pdf.getPage(number);
      if (current !== revision) return;
      const base = page.getViewport({ scale: 1 });
      const scale = fitCanvasScale(base.width, base.height, Math.min(1.5, 1000 / base.width) * zoom);
      const viewport = page.getViewport({ scale });
      buffer = field('canvas').cloneNode(false);
      buffer.width = Math.ceil(viewport.width);
      buffer.height = Math.ceil(viewport.height);
      renderTask = page.render({ ...printAppearance(doc.pdf), canvasContext: buffer.getContext('2d'), viewport });
      await renderTask.promise;
      if (current !== revision) return;
      field('canvas').replaceWith(buffer);
      buffer = null;
      color.disabled = blank.disabled = false;
      field('status').textContent =
        'Warna asli sesuai tampilan cetak PDF. Halaman berlabel hitam putih akan dicetak dalam skala abu-abu.';
    } catch (error) {
      if (current === revision) field('status').textContent = 'Pratinjau gagal: ' + error.message;
    } finally {
      if (buffer) buffer.width = buffer.height = 0;
      page?.cleanup();
      if (current === revision) renderTask = null;
    }
  }

  function goTo(value) {
    if (!Number.isInteger(value) || value < 1 || value > doc.pages.length) {
      jump.value = number;
      return;
    }
    if (number === value && zoom === 1 && !color.disabled) return;
    number = value;
    zoom = 1;
    renderPage();
  }

  field('close').onclick = () => dialog.close();
  dialog.onclose = () => {
    if (dialog.open) return;
    clearRender();
    doc = null;
  };
  field('prev').onclick = () => goTo(number - 1);
  field('next').onclick = () => goTo(number + 1);
  field('go').onclick = jump.onchange = () => goTo(Number(jump.value));
  jump.onkeydown = (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      goTo(Number(jump.value));
    }
  };
  for (const [button, change] of [
    [zoomIn, 0.25],
    [zoomOut, -0.25],
  ]) {
    button.onclick = () => {
      zoom = Math.min(3, Math.max(0.5, zoom + change));
      renderPage();
    };
  }
  for (const input of [color, blank]) {
    input.onchange = () => {
      if (!doc || !dialog.open || input.disabled) return;
      correctPage(
        doc.pages[number - 1],
        input === color ? { color: color.value === 'color' } : { blank: blank.value === 'blank' },
      );
      syncCorrections();
      onCorrection();
    };
  }
  return {
    open(document, pageNumber) {
      doc = document;
      number = pageNumber;
      zoom = 1;
      renderPage();
    },
    syncCorrections,
  };
}
