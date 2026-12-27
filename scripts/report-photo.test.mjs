import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";
import { isReportPhoto, photoPdf } from "../frontend/src/views/reportPhoto.ts";

const { PDFDocument } = createRequire(new URL("../frontend/package.json", import.meta.url))("pdf-lib");
const jpeg = Buffer.from("/9j/4AAQSkZJRgABAQEAYABgAAD/2wBDAAIBAQEBAQIBAQECAgICAgQDAgICAgUEBAMEBgUGBgYFBgYGBwkIBgcJBwYGCAsICQoKCgoKBggLDAsKDAkKCgr/wgALCAAgABABAREA/8QAFQABAQAAAAAAAAAAAAAAAAAAAAj/2gAIAQEAAAABv4B//8QAFBABAAAAAAAAAAAAAAAAAAAAMP/aAAgBAQABBQIP/8QAFBABAAAAAAAAAAAAAAAAAAAAMP/aAAgBAQAGPwIP/8QAFBABAAAAAAAAAAAAAAAAAAAAMP/aAAgBAQABPyEP/9oACAEBAAAAEAD/xAAUEAEAAAAAAAAAAAAAAAAAAAAw/9oACAEBAAE/EA//2Q==", "base64");

test("accepts supported camera formats with or without picker MIME information", () => {
  assert(isReportPhoto(new File([], "report.HEIC")));
  assert(isReportPhoto(new File([], "report.png", { type: "image/png" })));
  assert(!isReportPhoto(new File([], "report.svg", { type: "image/svg+xml" })));
});

test("turns a prepared photo into one PDF page sized for the source image", async () => {
  const file = await photoPdf(new File([jpeg], "report.jpg", { type: "image/jpeg" }));
  assert.equal(file.type, "application/pdf");
  const doc = await PDFDocument.load(await file.arrayBuffer());
  assert.equal(doc.getPageCount(), 1);
  assert.deepEqual(doc.getPage(0).getSize(), { width: 16, height: 32 });
  assert.equal(doc.getTitle(), undefined);
});
