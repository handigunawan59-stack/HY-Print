import { initIcons } from './ui-icons.js';
import './app.css';
import * as pdfjs from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { classifyColor, filterPages } from './model.js';
import { inspectPdfPage } from './pdf-inspection.js';
import { analyzeDocuments, sizeKey, reportHtml, reportCsv } from './inspection.js';
import { validatePageCount, pageWindow } from './inspection-limits.js';
import { initPagePreview } from './page-preview.js';
import { correctPage } from './page-correction.js';
import { nonA4Summary } from './non-a4.js';
import { pageNumberList } from './page-numbers.js';
import { normalizePageLabels, pageLabelList, duplicateLabels } from './page-labels.js';
import { parsePageRange } from './page-range.js';
import { printSelectedPages } from './browser-print.js';
import { initAdmin } from './admin.js';
import { $, el } from './dom.js';
import { cleanSettings, DEFAULT_COLOR_THRESHOLD, RATE_PAPERS } from './settings.js';
pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
const state = {
  documents: [],
  activeId: null,
  busy: false,
  settings: null,
  previewFilter: 'all',
  previewWindow: 0,
  // 'physical' = page order (what printing uses); 'label' = numbers shown by PDF viewers.
  numberMode: 'physical',
};
// The page grid fills the space left on screen (no page scroll), so the
// number of thumbnails per "bagian" follows the grid's measured size.
const MAX_TILE_WIDTH = 210;
const TILE_META_HEIGHT = 54;
let gridLayout = { cols: 3, rows: 2 };
const previewPageSize = () => gridLayout.cols * gridLayout.rows;

function measureGrid(grid) {
  const width = grid.clientWidth,
    height = grid.clientHeight;
  if (!width) return gridLayout; // hidden (e.g. the "Hasil" tab on phones)
  const gap = parseFloat(getComputedStyle(grid).columnGap) || 12;
  const cols = Math.min(10, Math.max(1, Math.ceil((width + gap) / (MAX_TILE_WIDTH + gap))));
  const tileWidth = (width - (cols - 1) * gap) / cols;
  // Phones get squatter tiles so at least two rows fit on screen.
  const tileHeight = tileWidth * (width < 520 ? 0.85 : 1.15) + TILE_META_HEIGHT;
  const rows = Math.min(6, Math.max(1, Math.floor((height + gap) / (tileHeight + gap))));
  return { cols, rows };
}
function applyGridLayout() {
  const grid = $('pages');
  const previousSize = previewPageSize();
  gridLayout = measureGrid(grid);
  grid.style.gridTemplateColumns = `repeat(${gridLayout.cols}, minmax(0, 1fr))`;
  grid.style.gridTemplateRows = `repeat(${gridLayout.rows}, minmax(0, 1fr))`;
  const nextSize = previewPageSize();
  if (nextSize === previousSize) return;
  // Keep the first visible page in view when the layout changes size.
  state.previewWindow = Math.floor((state.previewWindow * previousSize) / nextSize);
  drawRows();
  if (state.busy) setBusy(true);
}
new ResizeObserver(() => applyGridLayout()).observe($('pages'));

const workspaceViews = document.querySelectorAll('[data-workspace-view]');
for (const button of workspaceViews) {
  button.addEventListener('click', () => {
    $('workspace').dataset.view = button.dataset.workspaceView;
    for (const option of workspaceViews) option.setAttribute('aria-pressed', String(option === button));
  });
}
for (const button of document.querySelectorAll('[data-open-dialog]')) {
  button.addEventListener('click', () => $(button.dataset.openDialog).showModal());
}
for (const button of document.querySelectorAll('[data-close-dialog]')) {
  button.addEventListener('click', () => button.closest('dialog').close());
}

let nextDocumentId = 1;
const importCountsByFilename = new Map();
const activeDocument = () => state.documents.find((d) => d.id === state.activeId) || null;
const activePages = () => activeDocument()?.pages ?? [];
const rupiah = (n) => (n === null ? '—' : 'Rp ' + n.toLocaleString('id-ID'));
let noticeTimer;
/** Toast message. Info hides itself after a few seconds; errors stay until clicked. */
function showNotice(text, { error = false } = {}) {
  const notice = $('notice');
  clearTimeout(noticeTimer);
  notice.textContent = text;
  notice.hidden = !text;
  notice.classList.toggle('is-error', error);
  notice.title = text ? 'Klik untuk menutup' : '';
  if (text && !error) noticeTimer = setTimeout(() => (notice.hidden = true), 6000);
}
$('notice').addEventListener('click', () => showNotice(''));

// The document dropdown closes on an outside click or Escape, like a native menu.
const documentPicker = document.querySelector('.document-picker');
document.addEventListener('pointerdown', (event) => {
  if (documentPicker.open && !documentPicker.contains(event.target)) documentPicker.open = false;
});
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && documentPicker.open) {
    documentPicker.open = false;
    documentPicker.querySelector('summary').focus();
  }
});
function options() {
  return {
    mode: $('estimate-mode').value,
    paper: $('paper-group').value,
    includeBlank: $('include-blank').checked,
  };
}
const currentThreshold = () => state.settings?.threshold ?? DEFAULT_COLOR_THRESHOLD;
function reclassifyPages(pages, threshold) {
  for (const page of pages) {
    if (!page.colorOverride) page.color = classifyColor(page.coverage, threshold);
  }
}
function printSelectionStatus(doc, pages) {
  if (!doc || state.busy) return '';
  if (doc.rangeDirty) return 'Terapkan rentang di Pilihan halaman sebelum mencetak.';
  if (!pages.length) {
    if (doc.printMode === 'all') return 'Pilih setidaknya satu halaman untuk dicetak.';
    const kind = doc.printMode === 'bw' ? 'hitam putih' : 'warna';
    return `Tidak ada halaman ${kind} yang dipilih di ${doc.name}. Periksa filter cetak atau pilihan halaman.`;
  }
  const ranges = pageNumberList(pages).split(', ');
  const numbers = ranges.length > 8 ? ranges.slice(0, 8).join(', ') + ', …' : ranges.join(', ');
  return `${pages.length} halaman siap cetak dari ${doc.name} · nomor ${numbers}`;
}
function updateSelectionControls() {
  const doc = activeDocument();
  const mode = $('print-filter');
  mode.disabled = state.busy || !doc;
  const selectionUnavailable = mode.disabled || doc.rangeDirty;
  const pages = doc ? filterPages(doc.pages, doc.printMode, true) : [];
  $('print-selected').disabled = selectionUnavailable || !pages.length;
  const status = printSelectionStatus(doc, pages);
  const hint = $('print-selection-status');
  if (hint.textContent !== status) hint.textContent = status;
  hint.hidden = !status;
  $('apply-bulk').disabled =
    selectionUnavailable || !$('bulk-mode').value || !doc.pages.some(page => page.selected);
}
function updateSummary() {
  updateSelectionControls();
  const q = analyzeDocuments(state.documents, state.settings, options());
  for (const key of ['pages', 'color', 'bw', 'blank']) $('stat-' + key).textContent = q[key];
  $('total').textContent = rupiah(q.total);
  $('summary').textContent = `${q.billable} dari ${q.pages} halaman masuk estimasi.`;
  $('doc-summary').textContent =
    `${q.documents} dokumen · ${q.sizes.length} ukuran kertas · ${q.landscape} mendatar`;
  const lines = $('invoice-lines');
  lines.replaceChildren();
  for (const line of q.lines) {
    const row = el('div', { class: 'invoice-line' });
    const label = line.blank ? 'Kosong' : line.color ? 'Warna' : 'Hitam putih';
    row.append(
      el('strong', {}, line.document),
      el('p', {}, `${line.paper} · ${label} · ${line.quantity} × ${rupiah(line.rate)}`),
      el('b', {}, rupiah(line.amount)),
      el('small', {}, line.customRate ? 'Tarif khusus ukuran' : 'Tarif dasar'),
    );
    lines.append(row);
  }
  const pending = state.documents.filter(doc => doc.rangeDirty);
  let reportStatus = '';
  if (state.busy) reportStatus = 'Tunggu hingga pemrosesan PDF selesai.';
  else if (!q.pages) reportStatus = 'Tambahkan PDF untuk membuat laporan.';
  else if (pending.length) {
    const names = pending.map(doc => '“' + doc.name + '”').join(', ');
    reportStatus = `Rentang halaman belum diterapkan untuk ${names}. Buka Pilihan halaman pada dokumen tersebut, lalu tekan Terapkan.`;
  }
  $('report-status').textContent = reportStatus;
  $('report-status').hidden = !reportStatus;
  for (const id of ['report-html', 'report-csv']) $(id).disabled = Boolean(reportStatus);
  if (pending.length)
    $('summary').textContent +=
      ' Terapkan rentang halaman yang belum disimpan sebelum mengunduh laporan.';
  updatePageNumbers();
  updateQuality();
}

const useLabels = (doc) => Boolean(doc?.hasLabels) && state.numberMode === 'label';
const numberList = (doc, mode) =>
  useLabels(doc) ? pageLabelList(doc.pages, mode) : pageNumberList(doc?.pages || [], mode);

function updateNumberMode(doc) {
  const toggle = $('number-mode');
  toggle.hidden = !doc?.hasLabels;
  for (const button of toggle.querySelectorAll('[data-number-mode]')) {
    const active = button.dataset.numberMode === (useLabels(doc) ? 'label' : 'physical');
    button.classList.toggle('active', active);
    button.setAttribute('aria-pressed', String(active));
  }
  const hint = $('number-mode-hint');
  let text = '';
  if (doc?.hasLabels) {
    if (useLabels(doc)) {
      const duplicates = duplicateLabels(doc.pages);
      text = 'Sesuai nomor yang tampil di Foxit/Acrobat. Untuk dialog cetak, nomor Fisik paling aman.';
      if (duplicates.length) {
        const sample = duplicates
          .slice(0, 3)
          .map((d) => `“${d.label}” (hal. ${d.numbers.join(' & ')})`)
          .join(', ');
        text = `Label kembar: ${sample}${duplicates.length > 3 ? ', …' : ''}. Gunakan nomor Fisik untuk mencetak.`;
      }
    } else {
      const first = doc.pages.find((p) => p.label !== String(p.number));
      text = `PDF ini memakai label halaman sendiri (mis. hal. ${first.number} tampil “${first.label}”). Nomor di bawah adalah urutan fisik.`;
    }
  }
  hint.textContent = text;
  hint.hidden = !text;
  hint.classList.toggle('is-warning', useLabels(doc) && duplicateLabels(doc.pages).length > 0);
}

function updatePageNumbers() {
  const doc = activeDocument();
  $('copy-document-label').textContent = doc
    ? 'Dokumen aktif: ' + doc.name
    : 'Pilih dokumen untuk menyalin nomor halamannya.';
  updateNumberMode(doc);
  for (const mode of ['all', 'color', 'bw', 'blank']) {
    const text = doc ? numberList(doc, mode) : '';
    $('numbers-' + mode).value = text;
    $('number-count-' + mode).textContent = filterPages(doc?.pages || [], mode).length;
    document.querySelector('[data-copy-pages="' + mode + '"]').disabled = state.busy || !text;
  }
  const summary = nonA4Summary(doc?.pages || []);
  $('non-a4-count').textContent = summary.count + ' halaman';
  $('numbers-non-a4').value = summary.numbers;
  document.querySelector('[data-copy-pages="non-a4"]').disabled = state.busy || !summary.count;
  $('non-a4-hint').textContent = doc
    ? summary.count
      ? 'Ukuran asli ' + doc.name + '. A4 mendatar tetap termasuk A4.'
      : 'Semua halaman dokumen aktif berukuran A4.'
    : 'Ukuran asli dokumen aktif. A4 mendatar tetap termasuk A4.';
  const groups = $('non-a4-groups');
  groups.replaceChildren();
  if (!summary.count)
    groups.append(
      el(
        'p',
        { class: 'hint' },
        doc ? 'Tidak ada ukuran selain A4.' : 'Tambahkan PDF untuk melihat ukuran halamannya.',
      ),
    );
  for (const group of summary.groups) {
    const row = el('div', { class: 'non-a4-group' });
    row.append(
      el('strong', {}, group.label),
      el('span', {}, group.count + ' halaman'),
      el('p', {}, 'Halaman ' + group.numbers),
    );
    groups.append(row);
  }
  $('copy-status').textContent = '';
  $('paper-copy-status').textContent = '';
}
async function copyPageNumbers(mode) {
  const doc = activeDocument();
  if (!doc || state.busy) return;
  const text = mode === 'non-a4' ? nonA4Summary(doc.pages).numbers : numberList(doc, mode);
  if (!text) return;
  const kind = mode !== 'non-a4' && useLabels(doc) ? ' (label PDF)' : '';
  const label = {
    all: 'semua',
    color: 'warna',
    bw: 'hitam putih',
    blank: 'kosong',
    'non-a4': 'bukan A4',
  }[mode];
  const status = $(mode === 'non-a4' ? 'paper-copy-status' : 'copy-status');
  try {
    await navigator.clipboard.writeText(text);
    status.textContent = 'Nomor halaman ' + label + kind + ' disalin dari ' + doc.name + '.';
  } catch {
    const field = $('numbers-' + mode);
    field.focus();
    field.select();
    status.textContent =
      'Salin otomatis tidak diizinkan browser. Nomor sudah dipilih; tekan Ctrl+C atau gunakan menu Salin.';
  }
}
for (const button of document.querySelectorAll('[data-copy-pages]'))
  button.onclick = () => copyPageNumbers(button.dataset.copyPages);
for (const button of document.querySelectorAll('[data-number-mode]'))
  button.onclick = () => {
    state.numberMode = button.dataset.numberMode;
    updatePageNumbers();
    drawRows();
  };

function updatePaperGroups() {
  const select = $('paper-group');
  const previous = select.value;
  const groups = new Map();
  for (const doc of state.documents) {
    for (const page of doc.pages) {
      const key = sizeKey(page);
      if (!groups.has(key)) groups.set(key, new Set());
      groups.get(key).add(page.paper);
    }
  }
  select.replaceChildren(el('option', { value: 'all' }, 'Semua ukuran'));
  for (const [key, names] of groups) {
    select.append(
      el('option', { value: key }, `${[...names].join(' / ')} · ${key.replace('x', ' × ')} mm`),
    );
  }
  select.value = groups.has(previous) ? previous : 'all';
}
function updateQuality() {
  const d = activeDocument(),
    box = $('quality-details');
  box.replaceChildren();
  $('reset-colors').disabled = state.busy || !d;
  if (!d) {
    box.textContent = 'Tambahkan PDF untuk melihat hasil pemeriksaan.';
    return;
  }
  const sizes = new Set(d.pages.map(sizeKey)),
    orientations = new Set(d.pages.map((p) => p.width > p.height));
  const list = el('ul');
  const flagged = d.pages.filter(
    (p) => !p.blank && p.coverage > 0 && Math.abs(p.coverage * 100 - currentThreshold()) < 0.1,
  );
  for (const text of [
    `${d.pages.length} halaman diperiksa. ${sizes.size} ukuran fisik; ${d.pages.filter((p) => p.width > p.height).length} mendatar.`,
    sizes.size > 1
      ? 'Ukuran kertas campuran: periksa dimensi setiap halaman.'
      : 'Ukuran kertas konsisten.',
    orientations.size > 1
      ? 'Orientasi campuran: dokumen memuat halaman tegak dan mendatar.'
      : 'Orientasi halaman konsisten.',
    `${d.pages.filter((p) => p.blank).length} halaman ditandai kosong. Periksa tanda kecil atau hasil scan.`,
    `${d.pages.filter((p) => p.colorOverride).length} koreksi warna manual · ${d.pages.filter((p) => p.blankOverride).length} koreksi status kosong.`,
    flagged.length
      ? `Periksa warna dekat ambang pada halaman ${flagged.map((p) => p.number).join(', ')}.`
      : 'Tidak ada persentase warna yang dekat dengan ambang saat ini.',
    'Deteksi warna/kosong adalah perkiraan, bukan pengukuran tinta atau jaminan kualitas scan.',
  ])
    list.append(el('li', {}, text));
  box.append(list);
}
function setBusy(value) {
  state.busy = value;
  for (const id of [
    'file',
    'add-file',
    'admin-open',
    'page-range',
    'apply-range',
    'bulk-mode',
    'select-all',
    'select-none',
    'grid-prev',
    'grid-next',
  ])
    $(id).disabled =
      value || (!['file', 'add-file', 'admin-open'].includes(id) && !activePages().length);
  document
    .querySelectorAll('#documents button,#pages input,#pages select,#pages button,[data-preview-filter]')
    .forEach((n) => (n.disabled = value));
  $('grid-prev').disabled = value || state.previewWindow === 0;
  $('grid-next').disabled =
    value ||
    (state.previewWindow + 1) * previewPageSize() >=
      filterPages(activePages(), state.previewFilter).length;
  updateSummary();
}
function showActiveRange() {
  const d = activeDocument();
  $('page-range').value = d?.rangeDraft || '';
  $('range-message').textContent = d?.rangeDirty
    ? 'Tekan Terapkan untuk menggunakan rentang ini pada koreksi, estimasi, dan cetak.'
    : 'Pilihan halaman berlaku untuk estimasi dan cetak. Semua halaman tetap diperiksa.';
}
function clearRange() {
  const doc = activeDocument();
  if (!doc) return;
  const hadDraft = doc.rangeDirty;
  doc.rangeDraft = doc.rangeApplied = '';
  doc.rangeDirty = false;
  showActiveRange();
  if (hadDraft) drawDocuments();
}
function drawDocuments() {
  const box = $('documents');
  box.replaceChildren();
  if (!state.documents.length)
    box.append(el('p', { class: 'empty' }, 'Tambahkan PDF untuk memulai pemeriksaan.'));
  for (const d of state.documents) {
    const row = el('div', { class: 'document-row' + (d.id === state.activeId ? ' is-active' : '') }),
      b = el('button', { class: 'document-select', 'aria-pressed': d.id === state.activeId });
    b.append(
      el('strong', {}, d.name),
      el('small', {}, `${d.pages.length} halaman${d.rangeDirty ? ' · rentang belum diterapkan' : ''}`),
    );
    b.onclick = () => {
      state.activeId = d.id;
      state.previewWindow = 0;
      refresh();
      const picker = box.closest('details');
      picker.open = false;
      picker.querySelector('summary').focus();
    };
    const remove = el('button', { class: 'document-remove', 'aria-label': 'Hapus ' + d.name }, '×');
    remove.onclick = () => {
      state.documents = state.documents.filter((x) => x.id !== d.id);
      d.loadingTask.destroy();
      if (d.id === state.activeId) state.activeId = state.documents[0]?.id || null;
      refresh();
    };
    row.append(b, remove);
    box.append(row);
  }
  $('page-count').textContent = state.documents.length + ' berkas';
  $('active-document-label').textContent = activeDocument()?.name || 'Belum ada PDF';
  updatePaperGroups();
}
function drawRows() {
  const box = $('pages');
  box.replaceChildren();
  const matching = filterPages(activePages(), state.previewFilter),
    size = previewPageSize();
  state.previewWindow = Math.max(
    0,
    Math.min(state.previewWindow, Math.ceil(matching.length / size) - 1),
  );
  const windowed = pageWindow(matching, state.previewWindow, size),
    visible = windowed.pages;
  $('preview-label').textContent = matching.length
    ? `${state.previewWindow * size + 1}–${state.previewWindow * size + visible.length} dari ${matching.length} hasil (${activePages().length} halaman)`
    : 'Tidak ada halaman';
  $('grid-prev').disabled = state.busy || state.previewWindow === 0;
  $('grid-next').disabled = state.busy || state.previewWindow >= windowed.total - 1;
  $('grid-count').textContent = matching.length
    ? `Bagian ${state.previewWindow + 1} dari ${windowed.total}`
    : '0 bagian';
  if (!visible.length) {
    const empty = el('div', { class: 'empty-preview' });
    empty.append(
      el('span', {}, 'PDF'),
      el(
        'h3',
        {},
        activePages().length ? 'Tidak ada halaman pada filter ini' : 'Mulai dari dokumen Anda',
      ),
      el(
        'p',
        {},
        activePages().length
          ? 'Pilih filter lain untuk melanjutkan pemeriksaan.'
          : 'Pilih atau seret berkas ke tombol Tambah PDF.',
      ),
    );
    box.append(empty);
    return;
  }
  for (const p of visible) {
    const tile = el('article', { class: 'page-tile' }),
      image = el('button', { class: 'tile-image', 'aria-label': `Perbesar halaman ${p.number}` });
    image.append(el('img', { src: p.thumb, alt: `Halaman ${p.number}`, loading: 'lazy' }));
    image.disabled = state.busy;
    image.onclick = () => preview.open(activeDocument(), p.number);
    const label = el('label', { class: 'tile-label' }),
      check = el('input', { type: 'checkbox', 'aria-label': `Hitung halaman ${p.number}` });
    check.disabled = state.busy;
    check.checked = p.selected;
    check.onchange = () => {
      p.selected = check.checked;
      clearRange();
      updateSummary();
    };
    // Show the PDF's own label next to the physical number when they differ.
    const showLabel = activeDocument()?.hasLabels && p.label !== String(p.number);
    label.append(check, el('span', {}, 'Hal. ' + p.number));
    if (showLabel)
      label.append(el('small', { class: 'tile-pdf-label', title: 'Label di PDF: ' + p.label }, p.label));
    const badge = el(
      'span',
      { class: 'page-badge ' + (p.blank ? 'is-blank' : p.color ? 'is-color' : 'is-bw') },
      p.blank ? 'Kosong' : p.color ? 'Warna' : 'H/P',
    );
    const orientation = p.width > p.height ? 'Mendatar' : 'Tegak';
    const coverage = `${(p.coverage * 100).toFixed(2)}%${p.colorOverride ? ' · manual' : ''}`;
    const meta = el(
      'span',
      {
        class: 'page-dimensions',
        title: `${p.paper} · ${p.width.toFixed(1)} × ${p.height.toFixed(1)} mm · ${orientation} · warna ${(p.coverage * 100).toFixed(3)}%${p.colorOverride ? ' · koreksi manual' : ' · otomatis'}`,
      },
      `${p.paper} · ${orientation} · ${coverage}`,
    );
    const row = el('div', { class: 'tile-row' });
    row.append(label, badge);
    tile.classList.toggle('is-unselected', !p.selected);
    check.addEventListener('change', () => tile.classList.toggle('is-unselected', !check.checked));
    tile.append(image, row, meta);
    box.append(tile);
  }
}
function refresh() {
  $('print-filter').value = activeDocument()?.printMode ?? 'all';
  showActiveRange();
  drawDocuments();
  drawRows();
  setBusy(state.busy);
}
const preview = initPagePreview(() => {
  drawRows();
  updateSummary();
});

function refreshClassifications() {
  for (const doc of state.documents) reclassifyPages(doc.pages, currentThreshold());
  drawRows();
  preview.syncCorrections();
  updateSummary();
}

let settingsRevision = 0;
function showSettingsStatus(message, retry = false) {
  for (const prefix of ['', 'admin-']) {
    const status = $(prefix + 'settings-status');
    status.textContent = message;
    status.hidden = !message;
    $(prefix + 'settings-retry').hidden = !retry;
  }
  // A save replaces every tariff, including paper overrides that may still be loading.
  for (const control of $('admin-form').querySelectorAll('input, button[type=submit]'))
    control.disabled = Boolean(message);
}
function applySettings(value) {
  value = cleanSettings(value);
  settingsRevision++;
  state.settings = value;
  $('bw-rate').textContent = rupiah(value.bwPrice);
  $('color-rate').textContent = rupiah(value.colorPrice);
  $('threshold-info').textContent = `${value.threshold} %`;
  $('threshold').value = value.threshold;
  $('bw-price').value = value.bwPrice;
  $('color-price').value = value.colorPrice;
  for (const paper of RATE_PAPERS)
    for (const key of ['bwPrice', 'colorPrice'])
      $(`rate-${paper}-${key}`).value = value.paperRates?.[paper]?.[key] ?? '';
  showSettingsStatus('');
  refreshClassifications();
}
async function loadSettings() {
  const revision = ++settingsRevision;
  showSettingsStatus('Memuat tarif…');
  try {
    const response = await fetch('/api/settings', { cache: 'no-store' });
    if (!response.ok) throw new Error('Pengaturan belum tersedia.');
    const value = await response.json();
    if (revision === settingsRevision) applySettings(value);
  } catch (error) {
    if (revision !== settingsRevision) return;
    state.settings = null;
    $('bw-rate').textContent = '—';
    $('color-rate').textContent = '—';
    $('threshold-info').textContent = '—';
    showSettingsStatus('Tarif gagal dimuat. Periksa koneksi, lalu muat ulang tarif.', true);
    refreshClassifications();
  }
}

initAdmin(applySettings);
$('settings-retry').addEventListener('click', loadSettings);
$('admin-settings-retry').addEventListener('click', loadSettings);

async function processFile(file) {
  if (!file.size) throw new Error('File kosong. Pilih dokumen yang berisi data.');
  if (file.size > 50 * 1024 * 1024)
    throw new Error('Maksimal 50 MB per file. Kurangi ukuran file atau pisahkan dokumen.');
  if (!/\.pdf$/i.test(file.name))
    throw new Error('Pilih file PDF. Format Word dan gambar tidak didukung.');
  let loadingTask;
  try {
    const bytes = await file.arrayBuffer();
    loadingTask = pdfjs.getDocument({
      data: new Uint8Array(bytes),
      standardFontDataUrl: '/pdfjs/standard_fonts/',
      cMapUrl: '/pdfjs/cmaps/',
      cMapPacked: true,
      wasmUrl: '/pdfjs/wasm/',
      iccUrl: '/pdfjs/iccs/',
      stopAtErrors: true,
    });
    const pdf = await loadingTask.promise;
    const existingPages = state.documents.reduce((count, doc) => count + doc.pages.length, 0);
    validatePageCount(existingPages, pdf.numPages);
    // Labels a PDF viewer shows (e.g. "Sampul", "ii", "1"); null when they equal the page order.
    const labels = normalizePageLabels(await pdf.getPageLabels().catch(() => null), pdf.numPages);
    const pages = [];
    for (let n = 1; n <= pdf.numPages; n++) {
      const inspected = await inspectPdfPage(pdf, n);
      pages.push({
        ...inspected,
        label: labels?.[n - 1] ?? String(n),
        detectedBlank: inspected.blank,
        selected: true,
        colorOverride: false,
      });
      showNotice(`Memeriksa ${file.name}, halaman ${n} dari ${pdf.numPages}…`);
      if (n % 8 === 0) await new Promise((resolve) => setTimeout(resolve, 0));
    }
    const occurrence = (importCountsByFilename.get(file.name) ?? 0) + 1;
    importCountsByFilename.set(file.name, occurrence);
    return {
      id: `doc-${nextDocumentId++}`,
      // Put the import number after .pdf so a literal name like "scan (2).pdf" stays distinct.
      name: occurrence === 1 ? file.name : `${file.name} (${occurrence})`,
      pages,
      hasLabels: Boolean(labels),
      pdf,
      loadingTask,
      printMode: 'all',
      rangeDraft: '',
      rangeApplied: '',
      rangeDirty: false,
    };
  } catch (error) {
    await loadingTask?.destroy();
    throw error;
  }
}
async function inspectFiles(files) {
  if (!files.length || state.busy) return;
  setBusy(true);
  const failed = [];
  try {
    for (const file of files) {
      if (state.documents.length >= 20) {
        failed.push(file.name + ': maksimal 20 file.');
        continue;
      }
      try {
        const doc = await processFile(file);
        reclassifyPages(doc.pages, currentThreshold());
        state.documents.push(doc);
        state.activeId = doc.id;
        state.previewWindow = 0;
      } catch (error) {
        const message =
          error.name === 'PasswordException'
            ? 'PDF dilindungi kata sandi. Gunakan PDF yang sudah dibuka.'
            : error.message;
        failed.push(file.name + ': ' + message);
      }
    }
  } finally {
    state.busy = false;
    refresh();
    showNotice(failed.join(' '), { error: failed.length > 0 });
  }
}
$('file').onchange = (e) => {
  const files = [...e.target.files];
  e.target.value = '';
  inspectFiles(files);
};
$('add-file').onclick = () => $('file').click();
const drop = $('add-file');
for (const name of ['dragenter', 'dragover'])
  drop.addEventListener(name, (e) => {
    e.preventDefault();
    drop.classList.add('dragover');
  });
for (const name of ['dragleave', 'drop'])
  drop.addEventListener(name, (e) => {
    e.preventDefault();
    drop.classList.remove('dragover');
  });
drop.addEventListener('drop', (e) => inspectFiles([...e.dataTransfer.files]));
$('page-range').oninput = () => {
  const doc = activeDocument();
  if (!doc) return;
  const wasDirty = doc.rangeDirty;
  doc.rangeDraft = $('page-range').value;
  doc.rangeDirty = doc.rangeDraft.trim() !== doc.rangeApplied;
  showActiveRange();
  if (doc.rangeDirty !== wasDirty) {
    drawDocuments();
    updateSummary();
  }
};
$('apply-range').onclick = () => {
  const d = activeDocument();
  if (!d) return;
  try {
    const numbers = new Set(parsePageRange($('page-range').value, d.pages.length));
    for (const p of d.pages) p.selected = numbers.has(p.number);
    d.rangeApplied = d.rangeDraft.trim();
    d.rangeDirty = false;
    showNotice('Pilihan estimasi dan cetak diperbarui.');
    refresh();
  } catch (e) {
    $('range-message').textContent = e.message;
  }
};
for (const [id, value] of [
  ['select-all', true],
  ['select-none', false],
])
  $(id).onclick = () => {
    for (const p of activePages()) p.selected = value;
    clearRange();
    refresh();
  };
$('apply-bulk').onclick = () => {
  if ($('apply-bulk').disabled) return;
  const color = $('bulk-mode').value === 'color';
  for (const page of activePages()) {
    if (page.selected) correctPage(page, { color });
  }
  drawRows();
  updateSummary();
};
for (const button of document.querySelectorAll('[data-preview-filter]'))
  button.onclick = () => {
    state.previewFilter = button.dataset.previewFilter;
    state.previewWindow = 0;
    document.querySelectorAll('[data-preview-filter]').forEach((b) => {
      b.classList.toggle('active', b === button);
      b.setAttribute('aria-pressed', String(b === button));
    });
    drawRows();
  };
for (const id of ['paper-group', 'estimate-mode', 'include-blank']) $(id).onchange = updateSummary;
$('reset-colors').onclick = () => {
  for (const p of activePages()) p.colorOverride = false;
  reclassifyPages(activePages(), currentThreshold());
  drawRows();
  updateSummary();
};
$('bulk-mode').onchange = updateSelectionControls;
$('print-filter').onchange = (event) => {
  const doc = activeDocument();
  if (!doc) return;
  doc.printMode = event.target.value;
  updateSelectionControls();
};
$('print-selected').onclick = async () => {
  if ($('print-selected').disabled) return;
  const doc = activeDocument();
  const sheets = filterPages(doc.pages, doc.printMode, true).map(page => ({
    number: page.number,
    grayscale: !page.blank && !page.color,
  }));

  setBusy(true);
  try {
    await printSelectedPages(doc.pdf, sheets, doc.name, (page, total) => {
      showNotice(`Memuat halaman cetak ${page} dari ${total}…`);
    });
    showNotice('');
  } catch (error) {
    showNotice('Dialog cetak gagal dibuka. ' + error.message, { error: true });
  } finally {
    setBusy(false);
  }
};

function downloadReport(type) {
  if (state.busy || !state.documents.length || state.documents.some((d) => d.rangeDirty)) return;
  const content =
    type === 'csv'
      ? reportCsv(state.documents, state.settings, options())
      : reportHtml(state.documents, state.settings, options());
  const url = URL.createObjectURL(
    new Blob([content], { type: type === 'csv' ? 'text/csv;charset=utf-8' : 'text/html;charset=utf-8' }),
  );
  const a = el('a', {
    href: url,
    download: `HY-Print-laporan-${new Date().toISOString().replace(/[:.]/g, '-')}.${type}`,
  });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
  showNotice('Laporan pemeriksaan sudah diunduh.');
}
$('report-html').onclick = () => downloadReport('html');
$('report-csv').onclick = () => downloadReport('csv');
window.addEventListener('beforeunload', (event) => {
  if (state.documents.length || state.busy) {
    event.preventDefault();
    event.returnValue = '';
  }
});
$('grid-prev').onclick = () => {
  if (state.previewWindow > 0) {
    state.previewWindow--;
    drawRows();
  }
};
$('grid-next').onclick = () => {
  state.previewWindow++;
  drawRows();
};

loadSettings();
refresh();

initIcons();
try {
  localStorage.removeItem('hyprint.dissertationHistory');
} catch {}
if (location.hash && location.hash !== '#workspace')
  history.replaceState(null, '', location.pathname + location.search);
