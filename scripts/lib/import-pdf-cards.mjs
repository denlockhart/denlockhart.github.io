import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import { createCanvas } from "@napi-rs/canvas";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import {
  analyzePdfPages,
  groupCardPageIndices,
  buildSleeveSheetFromPdfPages,
} from "./sleeve-sheet.mjs";

const CARD_W_PX = 750;
const CARD_H_PX = 1050;

function slugify(name) {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

async function renderPageToPng(pdf, pageIndex, scale = 2) {
  const page = await pdf.getPage(pageIndex + 1);
  const viewport = page.getViewport({ scale });
  const canvas = createCanvas(viewport.width, viewport.height);
  const ctx = canvas.getContext("2d");
  await page.render({ canvasContext: ctx, viewport }).promise;
  return canvas.toBuffer("image/png");
}

async function pageText(pdf, pageIndex) {
  const page = await pdf.getPage(pageIndex + 1);
  const content = await page.getTextContent();
  return content.items.map((item) => item.str).join(" ");
}

function guessDetachmentName(text) {
  const match =
    text.match(/([A-Z][A-Za-z’'\\-\\s]+Task Force)/) ||
    text.match(/([A-Z][A-Za-z’'\\-\\s]+of Hunters)/) ||
    text.match(/(Wrath of the Rock)/i);
  return match?.[1]?.trim().replace(/\s+/g, " ") ?? null;
}

/**
 * Import card pages from a mixed Wahapedia-style PDF into data/stratagem-sources/.
 */
export async function importPdfCards({
  inputPath,
  outputSlug,
  detachmentName,
  sourceRoot,
  exportsRoot,
}) {
  const pdfBuffer = fs.readFileSync(inputPath);
  const pages = await analyzePdfPages(pdfBuffer);
  const groups = groupCardPageIndices(pages);

  if (groups.length !== 1) {
    throw new Error(
      `Expected one stratagem group; found ${groups.length}. Use --split for multiple print PDFs.`
    );
  }

  const cardIndices = groups[0];
  const loadingTask = getDocument({ data: new Uint8Array(pdfBuffer), useSystemFonts: true });
  const pdf = await loadingTask.promise;

  let name = detachmentName;
  if (!name) {
    for (let i = 0; i < Math.min(pages.length, 10); i++) {
      if (pages[i].isCard) continue;
      const text = await pageText(pdf, i);
      name = guessDetachmentName(text);
      if (name) break;
    }
  }
  if (!name) {
    name = path.basename(inputPath, path.extname(inputPath)).replace(/[_]+/g, " ").trim();
  }

  const slug = outputSlug ?? slugify(name);
  const sourceDir = path.join(sourceRoot ?? path.join(process.cwd(), "data", "stratagem-sources"), slug);
  fs.mkdirSync(sourceDir, { recursive: true });

  const cards = [];
  for (let i = 0; i < cardIndices.length; i++) {
    const pageIndex = cardIndices[i];
    const pngBytes = await renderPageToPng(pdf, pageIndex);
    const fileName = `card-${String(i + 1).padStart(2, "0")}.png`;
    fs.writeFileSync(path.join(sourceDir, fileName), pngBytes);
    cards.push({ name: `Card ${i + 1}`, file: fileName });
  }

  const manifest = {
    detachmentName: name,
    outputSlug: slug,
    importedFrom: path.basename(inputPath),
    importedAt: new Date().toISOString(),
    cards,
  };
  fs.writeFileSync(path.join(sourceDir, "sources.json"), JSON.stringify(manifest, null, 2));

  const exportDir = path.join(exportsRoot ?? path.join(process.cwd(), "exports"), slug, "stratagems");
  fs.mkdirSync(exportDir, { recursive: true });
  const pdfPath = path.join(exportDir, `${slugify(name)}-stratagems-sleeve.pdf`);
  const sheet = await buildSleeveSheetFromPdfPages(pdfBuffer, cardIndices);
  fs.writeFileSync(pdfPath, sheet.pdfBytes);

  return { sourceDir, pdfPath, detachmentName: name, outputSlug: slug, count: cards.length };
}
