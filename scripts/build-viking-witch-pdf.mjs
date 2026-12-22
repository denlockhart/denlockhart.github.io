/**
 * Build a US Letter (8.5×11) printable PDF of The Viking Witch graphic novel.
 *
 * Usage: node scripts/build-viking-witch-pdf.mjs
 */
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { PDFDocument } from "pdf-lib";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");
const pagesDir = path.join(root, "projects", "viking-witch", "pages");
const outPath = path.join(root, "projects", "viking-witch", "The-Viking-Witch.pdf");

const LETTER_W = 612; // 8.5 in
const LETTER_H = 792; // 11 in
const MARGIN = 24; // 1/3 inch

const PAGE_FILES = [
  "page-01.png",
  "page-02.png",
  "page-03.png",
  "page-04.png",
  "page-05.png",
];

function fitRect(imgW, imgH, boxW, boxH) {
  const scale = Math.min(boxW / imgW, boxH / imgH);
  const w = imgW * scale;
  const h = imgH * scale;
  return {
    w,
    h,
    x: (LETTER_W - w) / 2,
    y: (LETTER_H - h) / 2,
  };
}

async function main() {
  const pdf = await PDFDocument.create();
  const boxW = LETTER_W - MARGIN * 2;
  const boxH = LETTER_H - MARGIN * 2;

  for (const file of PAGE_FILES) {
    const bytes = await fs.readFile(path.join(pagesDir, file));
    const image = await pdf.embedPng(bytes);
    const page = pdf.addPage([LETTER_W, LETTER_H]);
    const { w, h, x, y } = fitRect(image.width, image.height, boxW, boxH);
    page.drawImage(image, { x, y, width: w, height: h });
  }

  const pdfBytes = await pdf.save();
  await fs.writeFile(outPath, pdfBytes);
  console.log(`Wrote ${outPath} (${PAGE_FILES.length} letter pages)`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
