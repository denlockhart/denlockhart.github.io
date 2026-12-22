import path from "path";
import { fileURLToPath } from "url";
import { importFactionPackPdf } from "./lib/faction-pack-import.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, "..");

/** Dark Angels Faction Pack v1.0 — stratagem pages from exports/DarkAngels More.pdf */
const DETACHMENTS = [
  {
    pageIndex: 1,
    pageW: 595.3,
    pageH: 841.9,
    detachmentName: "Dark Age Arsenal",
    outputSlug: "dark-age-arsenal",
    autoDetect: true,
  },
  {
    pageIndex: 2,
    pageW: 595.3,
    pageH: 841.9,
    detachmentName: "Darkflight Pursuit",
    outputSlug: "darkflight-pursuit",
    autoDetect: true,
  },
  {
    pageIndex: 3,
    pageW: 595.3,
    pageH: 841.9,
    detachmentName: "Interrogation Conclave",
    outputSlug: "interrogation-conclave",
    autoDetect: true,
  },
  {
    pageIndex: 7,
    pageW: 609.4,
    pageH: 793.7,
    detachmentName: "Wrath of the Rock",
    outputSlug: "wrath-of-the-rock",
    autoDetect: true,
  },
];

const inputPath = path.join(ROOT, "exports", "DarkAngels More.pdf");
const results = await importFactionPackPdf({
  inputPath,
  detachments: DETACHMENTS,
  sourceRoot: path.join(ROOT, "data", "stratagem-sources"),
  exportsRoot: path.join(ROOT, "exports"),
});

for (const r of results) {
  console.log(`${r.detachmentName}: ${r.count} cards`);
  console.log(`  sources: ${r.sourceDir}`);
  console.log(`  print:   ${r.pdfPath}`);
}
