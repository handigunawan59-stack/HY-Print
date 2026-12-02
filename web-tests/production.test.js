import test from "node:test";
import assert from "node:assert/strict";
import * as production from "../src/production.js";
import { PDFDocument, rgb, degrees } from "pdf-lib";

const settings = {
  threshold: 1,
  bwPrice: 500,
  colorPrice: 1500,
  paperRates: { A3: { bwPrice: 1000, colorPrice: 3000 } },
};
const page = (number, extras = {}) => ({
  number,
  width: 210,
  height: 297,
  paper: "A4",
  selected: true,
  blank: false,
  color: false,
  copies: 1,
  ...extras,
});
const docs = () => [
  {
    id: "a",
    name: "A.pdf",
    kind: "pdf",
    pages: [
      page(1, { copies: 2 }),
      page(2, { color: true }),
      page(3, { blank: true }),
    ],
  },
  {
    id: "b",
    name: "B.docx",
    kind: "docx",
    reviewed: false,
    pages: [
      page(1, { paper: "A3", width: 297, height: 420, color: true, copies: 2 }),
    ],
  },
];

test("quote itemizes source paper, color, and copies with explicit base-rate fallback", () => {
  const q = production.createJob(docs(), settings, {
    mode: "all",
    paper: "all",
    reverse: false,
  });
  assert.equal(q.total, 8500);
  assert.equal(q.impressions, 5);
  assert.equal(q.selectedPages, 3);
  assert.deepEqual(
    q.lines.map((l) => [
      l.documentName,
      l.paper,
      l.color,
      l.quantity,
      l.rate,
      l.amount,
      l.customRate,
    ]),
    [
      ["A.pdf", "A4", false, 2, 500, 1000, false],
      ["A.pdf", "A4", true, 1, 1500, 1500, false],
      ["B.docx", "A3", true, 2, 3000, 6000, true],
    ],
  );
});
test("paper grouping filters both billing and print sequence and blocks mixed physical sizes", () => {
  const all = production.createJob(docs(), settings, {
    mode: "all",
    paper: "all",
  });
  assert.ok(all.errors.some((e) => e.includes("ukuran kertas")));
  const q = production.createJob(docs(), settings, {
    mode: "all",
    paper: production.paperKey(page(1)),
  });
  assert.equal(q.total, 2500);
  assert.equal(q.impressions, 3);
  assert.equal(q.errors.length, 0);
  assert.deepEqual(
    q.plan.map((p) => [p.documentId, p.number]),
    [
      ["a", 1],
      ["a", 1],
      ["a", 2],
    ],
  );
});
test("Word approval is required only for documents included in the final job", () => {
  const d = docs();
  d[0].pages = [];
  assert.ok(
    production.createJob(d, settings).errors.some((e) => e.includes("Word")),
  );
  d[1].reviewed = true;
  assert.equal(production.createJob(d, settings).errors.length, 0);
});
test("unapplied ranges explain the block even for a document outside the chosen paper group", () => {
  const d = docs();
  d[1].rangeDirty = true;
  const q = production.createJob(d, settings, {
    paper: production.paperKey(page(1)),
  });
  assert.ok(
    q.errors.some((e) => e.includes("pilihan halaman") && e.includes("B.docx")),
  );
});
test("job freezes quantities and prices and enforces 250 impressions before export", () => {
  const d = [docs()[0]];
  const s = structuredClone(settings);
  const q = production.createJob(d, s);
  d[0].pages[0].copies = 99;
  s.bwPrice = 999;
  assert.equal(q.total, 2500);
  assert.equal(q.plan.length, 3);
  d[0].pages = [
    page(1, { copies: 99 }),
    page(2, { copies: 99 }),
    page(3, { copies: 99 }),
  ];
  assert.ok(
    production.createJob(d, settings).errors.some((e) => e.includes("250")),
  );
});
test("unknown rates and invalid quantities cannot produce a payable job", () => {
  assert.throws(() =>
    production.createJob([docs()[0]], { ...settings, bwPrice: -1 }),
  );
  for (const copies of [0, 1.5, 100, NaN])
    assert.throws(() =>
      production.createJob(
        [{ id: "a", name: "a", pages: [page(1, { copies })] }],
        settings,
      ),
    );
});
test("custom paper dimensions are separated even when both have the same paper label", () => {
  assert.notEqual(
    production.paperKey(page(1, { width: 210, height: 340, paper: "Kustom" })),
    production.paperKey(page(2, { width: 210, height: 350, paper: "Kustom" })),
  );
  assert.equal(
    production.paperKey(page(1)),
    production.paperKey(page(1, { width: 297, height: 210 })),
  );
});
test("manual color overrides survive reclassification until explicitly reset", () => {
  const pages = [
    page(1, { color: true, colorOverride: true, coverage: 0 }),
    page(2, { coverage: 0.03 }),
  ];
  production.reclassifyPages(pages, 5);
  assert.deepEqual(
    pages.map((p) => p.color),
    [true, false],
  );
});
test("DOCX quality check rejects missing images and horizontal overflow", () => {
  assert.throws(() =>
    production.validateWordLayout({
      width: 794,
      height: 1123,
      scrollWidth: 820,
      clientWidth: 794,
      scrollHeight: 1123,
      clientHeight: 1123,
      expectedHeight: 1123,
      brokenImages: 0,
    }),
  );
  assert.throws(() =>
    production.validateWordLayout({
      width: 794,
      height: 1123,
      scrollWidth: 794,
      clientWidth: 794,
      scrollHeight: 1123,
      clientHeight: 1123,
      expectedHeight: 1123,
      brokenImages: 1,
    }),
  );
  assert.doesNotThrow(() =>
    production.validateWordLayout({
      width: 794,
      height: 1123,
      scrollWidth: 794,
      clientWidth: 794,
      scrollHeight: 1123,
      clientHeight: 1123,
      expectedHeight: 1123,
      brokenImages: 0,
    }),
  );
});
test("final PDF preserves vector text, source rotation, crop, and repeated page order", async () => {
  const source = await PDFDocument.create();
  const first = source.addPage([595, 842]);
  first.drawText("Vector text retained", {
    x: 40,
    y: 700,
    color: rgb(1, 0, 0),
  });
  const second = source.addPage([595, 842]);
  second.setRotation(degrees(90));
  second.setCropBox(10, 20, 550, 780);
  const bytes = await source.save();
  const d = [
    {
      id: "v",
      name: "v.pdf",
      kind: "pdf",
      bytes,
      pages: [
        page(1, { color: true, copies: 2 }),
        page(2, {
          color: true,
          width: 275.17,
          height: 194.03,
          paper: "Kustom",
        }),
      ],
    },
  ];
  const job = production.createJob(d, settings);
  // Test the exporter independently: mixed paper preflight belongs to the operator flow.
  const { buildPrintPdf } = await import("../src/print-pdf.js");
  const result = await buildPrintPdf(
    job,
    new Map(d.map((doc) => [doc.id, doc])),
    async () => {
      throw new Error("Color PDF must not rasterize");
    },
  );
  const output = await PDFDocument.load(result);
  assert.equal(output.getPageCount(), 3);
  assert.equal(output.getPage(2).getRotation().angle, 90);
  assert.deepEqual(output.getPage(2).getCropBox(), {
    x: 10,
    y: 20,
    width: 550,
    height: 780,
  });
  assert.ok(output.getPage(1).node.Contents());
  assert.ok(output.getPage(0).node.Contents());
});

test("black-and-white export uses source dimensions and reuses raster work for repeated copies", async () => {
  const { buildPrintPdf } = await import("../src/print-pdf.js");
  const d = [
    {
      id: "bw",
      name: "bw.pdf",
      kind: "pdf",
      pages: [page(1, { copies: 3, width: 297, height: 210 })],
    },
  ];
  const job = production.createJob(d, settings);
  let calls = 0;
  const png = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=",
    "base64",
  );
  const result = await buildPrintPdf(
    job,
    new Map([["bw", d[0]]]),
    async (doc, item) => {
      assert.equal(doc.id, "bw");
      assert.equal(item.number, 1);
      calls++;
      return png;
    },
  );
  assert.equal(calls, 1);
  const output = await PDFDocument.load(result);
  assert.equal(output.getPageCount(), 3);
  for (const p of output.getPages()) {
    assert.ok(Math.abs(p.getWidth() - 841.88976) < 0.01);
    assert.ok(Math.abs(p.getHeight() - 595.27559) < 0.01);
  }
});
test("PDF form values are flattened into the final color print pages", async () => {
  const { buildPrintPdf } = await import("../src/print-pdf.js");
  const source = await PDFDocument.create();
  const p = source.addPage();
  const field = source.getForm().createTextField("customer");
  field.setText("HY Print");
  field.addToPage(p, { x: 40, y: 500, width: 200, height: 30 });
  const d = {
    id: "form",
    name: "form.pdf",
    kind: "pdf",
    bytes: await source.save(),
    pages: [page(1, { color: true })],
  };
  const output = await PDFDocument.load(
    await buildPrintPdf(
      production.createJob([d], settings),
      new Map([["form", d]]),
    ),
  );
  assert.equal(output.getForm().getFields().length, 0);
  assert.ok(output.getPage(0).node.Contents());
});

 test("obsolete reverse options cannot reorder a print job", () => {
  const job = production.createJob(docs(), settings, { reverse: true });
  assert.deepEqual(job.plan.map(p => [p.documentId, p.number]), [["a",1],["a",1],["a",2],["b",1],["b",1]]);
 });
