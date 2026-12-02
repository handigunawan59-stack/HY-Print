import assert from 'node:assert/strict';
import test from 'node:test';
import { PDFDocument, PDFName, PDFNumber, PDFString, StandardFonts, rgb } from 'pdf-lib';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { inspectPdfPage } from '../src/pdf-inspection.js';

async function openPdf(t, draw) {
  const source = await PDFDocument.create();
  draw(source);
  const task = getDocument({ data: await source.save() });
  t.after(() => task.destroy());
  return task.promise;
}

test('inspects the source pixels and dimensions and confirms blank PDF pages', async t => {
  const pdf = await openPdf(t, source => {
    const page = source.addPage([72, 144]);
    page.drawRectangle({ x: 0, y: 0, width: 36, height: 144, color: rgb(1, 0, 0) });
    source.addPage([72, 144]);
  });
  const color = await inspectPdfPage(pdf, 1);
  assert.equal(color.coverage, 0.5);
  assert.equal(color.blank, false);
  assert.equal(color.width, 25.4);
  assert.equal(color.height, 50.8);
  assert.match(color.thumb, /^data:image\/png;base64,/);

  const blank = await inspectPdfPage(pdf, 2);
  assert.equal(blank.blank, true);
  assert.equal(blank.coverage, 0);
});

test('releases the working canvas and page cache when pixel reading fails', async t => {
  const pdf = await openPdf(t, source => source.addPage([20, 20]));
  const page = await pdf.getPage(1);
  const cleanup = t.mock.method(page, 'cleanup');
  const create = pdf.canvasFactory.create.bind(pdf.canvasFactory);
  let surface;
  t.mock.method(pdf.canvasFactory, 'create', (...args) => {
    surface = create(...args);
    t.mock.method(surface.context, 'getImageData', () => { throw new Error('pixel read failed'); });
    return surface;
  });
  await assert.rejects(inspectPdfPage(pdf, 1), /pixel read failed/);
  assert.equal(surface.canvas, null);
  assert.equal(cleanup.mock.callCount(), 1);
});

test('keeps a white page in the estimate when high-resolution rendering is unavailable', async t => {
  const pdf = await openPdf(t, source => source.addPage([20, 20]));
  t.mock.method(pdf.canvasFactory, 'reset', () => { throw new Error('canvas unavailable'); });
  const inspected = await inspectPdfPage(pdf, 1);
  assert.equal(inspected.blank, false);
  assert.equal(inspected.coverage, 0);
  assert.match(inspected.thumb, /^data:image\/png;base64,/);
});

function addBanner(source) {
  const page = source.addPage([10, 10_000]);
  page.node.set(PDFName.of('UserUnit'), PDFNumber.of(4));
  return page;
}

test('inspects a 40000-point banner within the canvas edge limit and retains its physical size', async t => {
  const pdf = await openPdf(t, source => {
    const page = addBanner(source);
    page.drawRectangle({ x: 0, y: 0, width: 10, height: 5_000, color: rgb(1, 0, 0) });
  });
  const create = pdf.canvasFactory.create.bind(pdf.canvasFactory);
  t.mock.method(pdf.canvasFactory, 'create', (width, height) => {
    if (Math.max(width, height) > 32767) throw new RangeError('unsupported canvas edge');
    return create(width, height);
  });
  const result = await inspectPdfPage(pdf, 1);
  assert.ok(result.coverage > 0.48 && result.coverage < 0.52);
  assert.equal(result.blank, false);
  assert.equal(result.width, 40 * 25.4 / 72);
  assert.equal(result.height, 40000 * 25.4 / 72);
});

test('never confirms a long white banner as blank from just one usable resolution', async t => {
  const pdf = await openPdf(t, source => addBanner(source));
  const page = await pdf.getPage(1);
  const render = t.mock.method(page, 'render');
  const result = await inspectPdfPage(pdf, 1);
  assert.equal(result.coverage, 0);
  assert.equal(result.blank, false);
  assert.equal(render.mock.callCount(), 1);
});

test('rejects a page exceeding the native pixel budget before allocating its canvas', async t => {
  const pdf = await openPdf(t, source => source.addPage([2000.5, 3999]));
  const create = t.mock.method(pdf.canvasFactory, 'create');
  await assert.rejects(inspectPdfPage(pdf, 1), /Ukuran halaman 1 terlalu besar/);
  assert.equal(create.mock.callCount(), 0);
});

test('print-hidden text is blank while white printable or unverified text is retained', async t => {
  const source = await PDFDocument.create();
  const context = source.context;
  const font = await source.embedFont(StandardFonts.Helvetica);
  const group = printState => context.register(context.obj({
    Type: 'OCG', Name: PDFString.of(printState), Usage: { Print: { PrintState: printState }, View: { ViewState: 'ON' } },
  }));
  const screen = group('OFF'), both = group('ON'), groups = [screen, both];
  source.catalog.set(PDFName.of('OCProperties'), context.obj({
    OCGs: groups,
    D: { BaseState: 'ON', ON: groups, Order: groups, AS: [{ Event: 'Print', Category: ['Print'], OCGs: groups }] },
  }));
  const redText = 'BT /F1 18 Tf 1 0 0 rg 10 50 Td (Screen) Tj ET';
  const whiteText = 'BT /F1 18 Tf 1 g 10 90 Td (White) Tj ET';
  const hiddenText = '/OC /Screen BDC ' + redText + ' EMC';
  const bothRequired = context.register(context.obj({ Type: 'OCMD', P: 'AllOn', OCGs: groups }));
  const eitherSuffices = context.register(context.obj({ Type: 'OCMD', P: 'AnyOn', OCGs: groups }));
  const cases = [
    [hiddenText, true],
    ['/OC /Screen BDC /Artifact BMC /OC /Both BDC ' + redText + ' EMC EMC EMC', true],
    ['/OC /Both BDC ' + hiddenText + ' EMC', true],
    [hiddenText + ' /OC /Both BDC ' + whiteText + ' EMC', false],
    [hiddenText + ' ' + whiteText, false],
    [whiteText, false],
    ['/OC /Both BDC ' + redText + ' EMC', false],
    ['/OC /BothRequired BDC ' + redText + ' EMC', true],
    ['/OC /EitherSuffices BDC ' + whiteText + ' EMC', false],
  ];
  for (const [content] of cases) {
    const page = source.addPage([200, 200]);
    page.node.set(PDFName.of('Resources'), context.obj({
      Properties: { Screen: screen, Both: both, BothRequired: bothRequired, EitherSuffices: eitherSuffices },
      Font: { F1: font.ref },
    }));
    page.node.set(PDFName.of('Contents'), context.register(context.flateStream(content)));
  }
  const task = getDocument({ data: await source.save(), useSystemFonts: true });
  t.after(() => task.destroy());
  const pdf = await task.promise;
  for (const [index, [content, expected]] of cases.entries()) {
    assert.equal((await inspectPdfPage(pdf, index + 1)).blank, expected, content);
  }
  const first = await pdf.getPage(1);
  t.mock.method(first, 'getOperatorList', () => { throw new Error('unavailable'); });
  assert.equal((await inspectPdfPage(pdf, 1)).blank, false);
});
