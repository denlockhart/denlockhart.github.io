import fs from "fs";
import path from "path";
import { createCanvas } from "@napi-rs/canvas";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { buildSleevePdfFromSources } from "./stratagem-sleeves.mjs";

export const CARD_W_PT = 2.5 * 72;
export const CARD_H_PT = 3.5 * 72;
export const CARD_W_PX = 750;
export const CARD_H_PX = 1050;

function slugify(name) {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

export function cardCropRect(pageW, pageH, col, row, cols = 2, rows = 3) {
  const marginX = (pageW - cols * CARD_W_PT) / 2;
  const marginY = (pageH - rows * CARD_H_PT) / 2;
  return {
    x: marginX + col * CARD_W_PT,
    y: marginY + row * CARD_H_PT,
    w: CARD_W_PT,
    h: CARD_H_PT,
  };
}

function isTitleText(text) {
  if (!text || text.length < 4 || text.length > 50) return false;
  if (!/^[A-Z][A-Z0-9\u2019'\-\s]+$/.test(text)) return false;
  if (
    /STRATAGEM|WHEN|TARGET|EFFECT|RESTRICTIONS|DETACHMENT|RULES|ADEPTUS|FRIENDLY|THAT|UNTIL|SELECT|ONE|UNIT|PHASE|CP$|^\d/.test(
      text
    )
  )
    return false;
  return true;
}

/** Detect stratagem cards from PDF text anchors (faction-pack full pages). */
export function detectCardsFromText(items, pageW, pageH) {
  const marginX = (pageW - 2 * CARD_W_PT) / 2;
  const titles = [];

  for (const item of items) {
    const text = item.str.trim();
    if (!isTitleText(text)) continue;

    const x = item.transform[4];
    const y = item.transform[5];
    const col = x < pageW / 2 ? 0 : 1;

    const hasStratagemLine = items.some(
      (o) =>
        Math.abs(o.transform[4] - x) < 100 &&
        y - o.transform[5] > 0 &&
        y - o.transform[5] < 30 &&
        /STRATAGEM/i.test(o.str)
    );
    if (!hasStratagemLine) continue;

    titles.push({ name: text, x, y, col });
  }

  titles.sort((a, b) => b.col - a.col || b.y - a.y);

  const byCol = [[], []];
  for (const t of titles) byCol[t.col].push(t);

  const singleColumnRight = byCol[0].length === 0 && byCol[1].length > 0;
  const cards = [];

  for (let col = 0; col < 2; col++) {
    const colTitles = byCol[col];
    for (let i = 0; i < colTitles.length; i++) {
      const title = colTitles[i];
      const next = colTitles[i + 1];
      const topFromBottom = title.y + 8;
      const bottomFromBottom = next ? next.y + 25 : topFromBottom - CARD_H_PT;
      const h = Math.min(Math.max(topFromBottom - bottomFromBottom, 100), CARD_H_PT);
      const yFromTop = pageH - topFromBottom;

      let x;
      let w;
      if (singleColumnRight) {
        x = pageW / 2 - 8;
        w = pageW / 2 - 20;
      } else {
        x = marginX + col * CARD_W_PT + (col === 1 ? 6 : 0);
        w = CARD_W_PT - 8;
      }

      cards.push({
        name: title.name,
        col,
        row: i,
        rect: {
          x,
          y: Math.max(0, yFromTop),
          w,
          h,
        },
      });
    }
  }

  return cards.sort((a, b) => a.col - b.col || a.row - b.row);
}

async function cropRectFromPage(pdf, pageIndex, rect) {
  const page = await pdf.getPage(pageIndex + 1);
  const scale = CARD_W_PX / CARD_W_PT;
  const viewport = page.getViewport({ scale });
  const fullCanvas = createCanvas(viewport.width, viewport.height);
  const ctx = fullCanvas.getContext("2d");
  await page.render({ canvasContext: ctx, viewport }).promise;

  const cropCanvas = createCanvas(CARD_W_PX, CARD_H_PX);
  cropCanvas
    .getContext("2d")
    .drawImage(
      fullCanvas,
      rect.x * scale,
      rect.y * scale,
      rect.w * scale,
      rect.h * scale,
      0,
      0,
      CARD_W_PX,
      CARD_H_PX
    );
  return cropCanvas.toBuffer("image/png");
}

async function cropCardFromPage(pdf, pageIndex, card, pageW, pageH) {
  if (card.rect) {
    return cropRectFromPage(pdf, pageIndex, card.rect);
  }
  const rect = cardCropRect(pageW, pageH, card.col, card.row);
  return cropRectFromPage(pdf, pageIndex, rect);
}

async function getPageTextItems(pdf, pageIndex) {
  const page = await pdf.getPage(pageIndex + 1);
  const content = await page.getTextContent();
  return content.items;
}

/**
 * Import stratagem cards cropped from full faction-pack PDF pages.
 */
export async function importFactionPackPdf({
  inputPath,
  detachments,
  sourceRoot,
  exportsRoot,
}) {
  const pdfBuffer = fs.readFileSync(inputPath);
  const pdf = await getDocument({ data: new Uint8Array(pdfBuffer), useSystemFonts: true }).promise;
  const results = [];

  for (const det of detachments) {
    let cards = det.cards;
    if (det.autoDetect) {
      const items = await getPageTextItems(pdf, det.pageIndex);
      cards = detectCardsFromText(items, det.pageW, det.pageH);
      if (cards.length === 0) {
        throw new Error(`No stratagem cards detected on page ${det.pageIndex + 1} (${det.detachmentName})`);
      }
    }

    const sourceDir = path.join(sourceRoot, det.outputSlug);
    fs.mkdirSync(sourceDir, { recursive: true });

    const manifestCards = [];
    for (const card of cards) {
      const pngBytes = await cropCardFromPage(pdf, det.pageIndex, card, det.pageW, det.pageH);
      const file = `${slugify(card.name)}.png`;
      fs.writeFileSync(path.join(sourceDir, file), pngBytes);
      manifestCards.push({ name: card.name, file });
    }

    const manifest = {
      detachmentName: det.detachmentName,
      outputSlug: det.outputSlug,
      faction: det.faction ?? "Dark Angels",
      filterValue: det.filterValue ?? "DA",
      importedFrom: path.basename(inputPath),
      importedAt: new Date().toISOString(),
      cards: manifestCards,
    };
    fs.writeFileSync(path.join(sourceDir, "sources.json"), JSON.stringify(manifest, null, 2));

    const exportDir = path.join(exportsRoot, det.outputSlug, "stratagems");
    const pdfPath = path.join(exportDir, `${det.outputSlug}-stratagems-sleeve.pdf`);
    await buildSleevePdfFromSources({ sourceDir, outputPath: pdfPath });

    results.push({
      detachmentName: det.detachmentName,
      outputSlug: det.outputSlug,
      sourceDir,
      pdfPath,
      count: manifestCards.length,
    });
  }

  return results;
}
