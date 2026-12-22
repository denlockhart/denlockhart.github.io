import fs from "fs";
import path from "path";
import { PDFDocument } from "pdf-lib";

export const PAGE_W_PT = 612;
export const PAGE_H_PT = 792;
export const SHEET_COLS = 2;
export const CARD_W_PT = 2.5 * 72;
export const CARD_H_PT = 3.5 * 72;

/** Wahapedia card exports are ~539×357 pt; full pages are letter/A4. */
export function isCardSizedPage(width, height) {
  const short = Math.min(width, height);
  const long = Math.max(width, height);
  return short < 400 && long < 560;
}

export async function analyzePdfPages(pdfBuffer) {
  const srcDoc = await PDFDocument.load(pdfBuffer);
  const pages = [];
  for (let i = 0; i < srcDoc.getPageCount(); i++) {
    const { width, height } = srcDoc.getPage(i).getSize();
    pages.push({ index: i, width, height, isCard: isCardSizedPage(width, height) });
  }
  return pages;
}

export function groupCardPageIndices(pages) {
  const groups = [];
  let current = [];

  for (const page of pages) {
    if (page.isCard) {
      current.push(page.index);
    } else if (current.length) {
      groups.push(current);
      current = [];
    }
  }
  if (current.length) groups.push(current);
  return groups;
}

function cardPosition(index, total) {
  const rows = Math.ceil(total / SHEET_COLS);
  const sheetMarginX = (PAGE_W_PT - SHEET_COLS * CARD_W_PT) / 2;
  const sheetMarginY = (PAGE_H_PT - rows * CARD_H_PT) / 2;
  const col = index % SHEET_COLS;
  const row = Math.floor(index / SHEET_COLS);
  return {
    x: sheetMarginX + col * CARD_W_PT,
    y: PAGE_H_PT - sheetMarginY - (row + 1) * CARD_H_PT,
  };
}

async function drawPngCard(sheetPage, pdfDoc, pngBytes, index, total) {
  const { x, y } = cardPosition(index, total);
  const pngImage = await pdfDoc.embedPng(pngBytes);
  sheetPage.drawImage(pngImage, { x, y, width: CARD_W_PT, height: CARD_H_PT });
}

async function drawPdfPageCard(sheetPage, pdfDoc, srcDoc, pageIndex, index, total) {
  const { x, y } = cardPosition(index, total);
  const [embedded] = await pdfDoc.embedPdf(srcDoc, [pageIndex]);
  sheetPage.drawPage(embedded, { x, y, width: CARD_W_PT, height: CARD_H_PT });
}

/**
 * Build a sleeve sheet from specific page indices of a source PDF.
 */
export async function buildSleeveSheetFromPdfPages(pdfBuffer, pageIndices) {
  const srcDoc = await PDFDocument.load(pdfBuffer);
  const pdfDoc = await PDFDocument.create();
  const cardCount = pageIndices.length;
  if (!cardCount) throw new Error("No card pages to build.");

  const sheetPage = pdfDoc.addPage([PAGE_W_PT, PAGE_H_PT]);
  for (let i = 0; i < cardCount; i++) {
    await drawPdfPageCard(sheetPage, pdfDoc, srcDoc, pageIndices[i], i, cardCount);
  }

  return { pdfBytes: await pdfDoc.save(), count: cardCount };
}

/**
 * @param {object} options
 * @param {Buffer[]} [options.pngBuffers]
 * @param {Buffer} [options.pdfBuffer] - one page per card
 * @param {number[]} [options.pageIndices] - subset of PDF pages
 */
export async function buildSleeveSheetPdf({ pngBuffers, pdfBuffer, pageIndices }) {
  if (pdfBuffer && pageIndices?.length) {
    return buildSleeveSheetFromPdfPages(pdfBuffer, pageIndices);
  }

  const pdfDoc = await PDFDocument.create();
  let cardCount = 0;

  if (pdfBuffer) {
    const srcDoc = await PDFDocument.load(pdfBuffer);
    cardCount = srcDoc.getPageCount();
    if (!cardCount) throw new Error("PDF has no pages.");
    const sheetPage = pdfDoc.addPage([PAGE_W_PT, PAGE_H_PT]);
    for (let i = 0; i < cardCount; i++) {
      await drawPdfPageCard(sheetPage, pdfDoc, srcDoc, i, i, cardCount);
    }
  } else if (pngBuffers?.length) {
    cardCount = pngBuffers.length;
    const sheetPage = pdfDoc.addPage([PAGE_W_PT, PAGE_H_PT]);
    for (let i = 0; i < cardCount; i++) {
      await drawPngCard(sheetPage, pdfDoc, pngBuffers[i], i, cardCount);
    }
  } else {
    throw new Error("Provide a PDF or image files.");
  }

  return { pdfBytes: await pdfDoc.save(), count: cardCount };
}

/**
 * Split a mixed Wahapedia export (full pages + card pages) into sleeve PDFs per detachment.
 */
export async function buildSleeveSheetsFromMixedPdf(pdfBuffer, outputDir) {
  const pages = await analyzePdfPages(pdfBuffer);
  const groups = groupCardPageIndices(pages);
  if (!groups.length) {
    throw new Error("No card-sized pages found. Expected stratagem card pages (~539×357 pt).");
  }

  fs.mkdirSync(outputDir, { recursive: true });
  const results = [];

  for (let g = 0; g < groups.length; g++) {
    const indices = groups[g];
    const result = await buildSleeveSheetFromPdfPages(pdfBuffer, indices);
    const outputPath = path.join(outputDir, `detachment-${String(g + 1).padStart(2, "0")}-stratagems-sleeve.pdf`);
    fs.writeFileSync(outputPath, result.pdfBytes);
    results.push({ outputPath, count: result.count, pageIndices: indices });
  }

  return results;
}

export async function buildSleeveSheetFromInput(inputPath, outputPath) {
  const ext = path.extname(inputPath).toLowerCase();
  let result;

  if (ext === ".pdf") {
    result = await buildSleeveSheetPdf({ pdfBuffer: fs.readFileSync(inputPath) });
  } else if (/\.(png|jpe?g)$/i.test(ext)) {
    result = await buildSleeveSheetPdf({ pngBuffers: [fs.readFileSync(inputPath)] });
  } else {
    throw new Error(`Unsupported file type: ${ext}`);
  }

  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  fs.writeFileSync(outputPath, result.pdfBytes);
  return { ...result, outputPath };
}

export async function buildSleeveSheetFromImages(imagePaths, outputPath) {
  const pngBuffers = imagePaths.map((p) => fs.readFileSync(p));
  const result = await buildSleeveSheetPdf({ pngBuffers });
  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  fs.writeFileSync(outputPath, result.pdfBytes);
  return { ...result, outputPath };
}
