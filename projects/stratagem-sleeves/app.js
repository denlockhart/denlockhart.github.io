const PAGE_W_PT = 612;
const PAGE_H_PT = 792;
const SHEET_COLS = 2;
const CARD_W_PT = 2.5 * 72;
const CARD_H_PT = 3.5 * 72;

const $ = (sel) => document.querySelector(sel);

const quickFiles = $("#quick-files");
const dropZone = $("#drop-zone");
const fileSummary = $("#file-summary");
const btnQuick = $("#btn-quick");
const btnGenerate = $("#btn-generate");
const factionSelect = $("#faction-select");
const presetSelect = $("#preset-select");
const presetMeta = $("#preset-meta");
const statusBanner = $("#status-banner");

let selectedFiles = [];
let presets = [];
let busy = false;
const sourceCache = new Map();

function slugify(name) {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

function setStatus(message, type = "info") {
  if (!message) {
    statusBanner.classList.add("hidden");
    statusBanner.textContent = "";
    return;
  }
  statusBanner.textContent = message;
  statusBanner.className = `status-banner ${type}`;
}

function setBusy(isBusy, message) {
  busy = isBusy;
  btnQuick.disabled = busy || selectedFiles.length === 0;
  updatePresetButton();
  if (isBusy) setStatus(message, "busy");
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

async function loadPdfLib() {
  const { PDFDocument } = await import("https://cdn.jsdelivr.net/npm/pdf-lib@1.17.1/+esm");
  return PDFDocument;
}

async function buildSheetPdf({ pdfBuffer, pngBuffers, downloadName }) {
  const PDFDocument = await loadPdfLib();
  const pdfDoc = await PDFDocument.create();
  let cardCount = 0;
  const sheetPage = pdfDoc.addPage([PAGE_W_PT, PAGE_H_PT]);

  if (pdfBuffer) {
    const srcDoc = await PDFDocument.load(pdfBuffer);
    cardCount = srcDoc.getPageCount();
    if (!cardCount) throw new Error("PDF has no pages.");
    for (let i = 0; i < cardCount; i++) {
      const { x, y } = cardPosition(i, cardCount);
      const [embedded] = await pdfDoc.embedPdf(srcDoc, [i]);
      sheetPage.drawPage(embedded, { x, y, width: CARD_W_PT, height: CARD_H_PT });
    }
  } else {
    cardCount = pngBuffers.length;
    for (let i = 0; i < cardCount; i++) {
      const { x, y } = cardPosition(i, cardCount);
      const bytes = pngBuffers[i];
      const image = bytes[0] === 0xff && bytes[1] === 0xd8
        ? await pdfDoc.embedJpg(bytes)
        : await pdfDoc.embedPng(bytes);
      sheetPage.drawImage(image, { x, y, width: CARD_W_PT, height: CARD_H_PT });
    }
  }

  const pdfBytes = await pdfDoc.save();
  downloadBlob(new Blob([pdfBytes], { type: "application/pdf" }), downloadName);
  return cardCount;
}

function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

function isPdf(file) {
  return file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf");
}

function isImage(file) {
  return /^image\/(png|jpe?g)$/i.test(file.type) || /\.(png|jpe?g)$/i.test(file.name);
}

function updateFileSummary() {
  if (!selectedFiles.length) {
    fileSummary.classList.add("hidden");
    fileSummary.textContent = "";
    btnQuick.disabled = true;
    return;
  }

  const pdfs = selectedFiles.filter(isPdf);
  const images = selectedFiles.filter(isImage);

  if (pdfs.length && images.length) {
    fileSummary.textContent = "Use either one PDF or image files — not both.";
    fileSummary.classList.remove("hidden");
    btnQuick.disabled = true;
    return;
  }

  if (pdfs.length === 1) {
    fileSummary.textContent = `${pdfs[0].name} — each page becomes one card`;
    btnQuick.disabled = busy;
  } else if (images.length) {
    fileSummary.textContent = `${images.length} image${images.length === 1 ? "" : "s"} — one card each`;
    btnQuick.disabled = busy;
  } else {
    fileSummary.textContent = "Unsupported file type. Use PDF, PNG, or JPG.";
    btnQuick.disabled = true;
  }
  fileSummary.classList.remove("hidden");
}

function setSelectedFiles(files) {
  selectedFiles = [...files];
  updateFileSummary();
}

async function onQuickBuild() {
  if (!selectedFiles.length) return;

  const pdfs = selectedFiles.filter(isPdf);
  const images = selectedFiles.filter(isImage);

  setBusy(true, "Building print PDF…");
  try {
    let count;
    let name = "stratagems-sleeve.pdf";

    if (pdfs.length === 1) {
      name = `${slugify(pathStem(pdfs[0].name))}-stratagems-sleeve.pdf`;
      const buffer = await pdfs[0].arrayBuffer();
      count = await buildSheetPdf({ pdfBuffer: buffer, downloadName: name });
    } else if (images.length) {
      const sorted = [...images].sort((a, b) => a.name.localeCompare(b.name));
      const buffers = await Promise.all(sorted.map((f) => f.arrayBuffer()));
      count = await buildSheetPdf({ pngBuffers: buffers, downloadName: name });
    } else {
      throw new Error("Choose one PDF or one or more PNG/JPG files.");
    }

    setStatus(`Downloaded print PDF with ${count} card${count === 1 ? "" : "s"}.`, "info");
  } catch (err) {
    setStatus(err.message, "error");
  } finally {
    setBusy(false);
    updateFileSummary();
  }
}

function pathStem(filename) {
  return filename.replace(/\.[^.]+$/, "");
}

// --- Pre-made Tyranids presets ---

function sourcesBase(outputSlug) {
  return `/data/stratagem-sources/${outputSlug}/`;
}

async function hasSavedSources(outputSlug) {
  if (sourceCache.has(outputSlug)) return sourceCache.get(outputSlug);
  try {
    const res = await fetch(`${sourcesBase(outputSlug)}sources.json`, { method: "HEAD" });
    sourceCache.set(outputSlug, res.ok);
    return res.ok;
  } catch {
    sourceCache.set(outputSlug, false);
    return false;
  }
}

async function buildPdfFromSources(outputSlug, detachmentName) {
  const base = sourcesBase(outputSlug);
  const manifest = await (await fetch(`${base}sources.json`)).json();
  const pngBuffers = await Promise.all(
    manifest.cards.map(async (card) => {
      const res = await fetch(`${base}${card.file}`);
      if (!res.ok) throw new Error(`Missing card file: ${card.file}`);
      return new Uint8Array(await res.arrayBuffer());
    })
  );
  const count = await buildSheetPdf({
    pngBuffers,
    downloadName: `${slugify(detachmentName)}-stratagems-sleeve.pdf`,
  });
  return count;
}

async function loadPresets() {
  for (const url of ["/data/stratagem-sleeves/manifest.json", "presets.json"]) {
    try {
      const res = await fetch(url);
      if (!res.ok) continue;
      const data = await res.json();
      if (Array.isArray(data) && data.length) {
        presets = data.map((p) => ({
          id: p.id,
          faction: p.faction ?? "Unknown",
          detachmentName: p.detachmentName,
          outputSlug: p.outputSlug ?? p.id.replace(/^tyranids-/, ""),
        }));
        return;
      }
    } catch {
      /* try next */
    }
  }
}

function uniqueFactions(items) {
  return [...new Set(items.map((p) => p.faction))].sort();
}

function fillPresetSelect(faction) {
  const list = faction ? presets.filter((p) => p.faction === faction) : presets;
  presetSelect.innerHTML = '<option value="">Choose a detachment…</option>';
  for (const p of list) {
    const opt = document.createElement("option");
    opt.value = p.id;
    opt.textContent = p.detachmentName;
    presetSelect.appendChild(opt);
  }
  updatePresetMeta();
}

async function updatePresetMeta() {
  const preset = presets.find((p) => p.id === presetSelect.value);
  if (!preset) {
    presetMeta.textContent = "";
    updatePresetButton();
    return;
  }
  const saved = await hasSavedSources(preset.outputSlug);
  presetMeta.textContent = saved ? "Ready — click build below." : "Sources not on this site.";
  updatePresetButton(preset, saved);
}

function updatePresetButton(preset, saved) {
  preset ??= presets.find((p) => p.id === presetSelect.value);
  saved ??= preset ? sourceCache.get(preset.outputSlug) : false;
  btnGenerate.disabled = busy || !preset || !saved;
}

async function onGeneratePreset() {
  const preset = presets.find((p) => p.id === presetSelect.value);
  if (!preset) return;
  setBusy(true, "Building PDF…");
  try {
    const count = await buildPdfFromSources(preset.outputSlug, preset.detachmentName);
    setStatus(`Downloaded ${count} cards for ${preset.detachmentName}.`, "info");
  } catch (err) {
    setStatus(err.message, "error");
  } finally {
    setBusy(false);
    updatePresetMeta();
  }
}

// --- Init ---

dropZone.addEventListener("click", () => quickFiles.click());
quickFiles.addEventListener("change", () => setSelectedFiles(quickFiles.files));

dropZone.addEventListener("dragover", (e) => {
  e.preventDefault();
  dropZone.classList.add("drag-over");
});
dropZone.addEventListener("dragleave", () => dropZone.classList.remove("drag-over"));
dropZone.addEventListener("drop", (e) => {
  e.preventDefault();
  dropZone.classList.remove("drag-over");
  setSelectedFiles(e.dataTransfer.files);
});

btnQuick.addEventListener("click", onQuickBuild);
btnGenerate.addEventListener("click", onGeneratePreset);
factionSelect.addEventListener("change", () => fillPresetSelect(factionSelect.value));
presetSelect.addEventListener("change", updatePresetMeta);

await loadPresets();
if (presets.length) {
  for (const faction of uniqueFactions(presets)) {
    const opt = document.createElement("option");
    opt.value = faction;
    opt.textContent = faction;
    factionSelect.appendChild(opt);
  }
  fillPresetSelect("");
}

setStatus("Choose a PDF or images, then click Build print PDF.", "info");
