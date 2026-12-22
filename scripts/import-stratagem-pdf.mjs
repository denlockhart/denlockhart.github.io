import path from "path";
import { fileURLToPath } from "url";
import { importPdfCards } from "./lib/import-pdf-cards.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, "..");

function printUsage() {
  console.log(`Import stratagem card pages from a local PDF into sources + print PDF.

Usage:
  node scripts/import-stratagem-pdf.mjs --input "exports/DarkAngels More.pdf"
  node scripts/import-stratagem-pdf.mjs --input file.pdf --slug my-detachment --name "Detachment Name"

Options:
  --input   PDF path (mixed full pages + card-sized stratagem pages)
  --slug    Folder name under data/stratagem-sources/ (default: slugified name)
  --name    Detachment display name (auto-detected from PDF text when possible)
`);
}

function parseArgs(argv) {
  const args = {};
  for (let i = 2; i < argv.length; i++) {
    const key = argv[i];
    if (key === "--help" || key === "-h") args.help = true;
    else if (key === "--input" || key === "-i") args.input = argv[++i];
    else if (key === "--slug") args.slug = argv[++i];
    else if (key === "--name") args.name = argv[++i];
  }
  return args;
}

const args = parseArgs(process.argv);
if (args.help || !args.input) {
  printUsage();
  process.exit(args.help ? 0 : 1);
}

const result = await importPdfCards({
  inputPath: path.resolve(args.input),
  outputSlug: args.slug,
  detachmentName: args.name,
  sourceRoot: path.join(ROOT, "data", "stratagem-sources"),
  exportsRoot: path.join(ROOT, "exports"),
});

console.log("Detachment:", result.detachmentName);
console.log("Sources:", result.sourceDir, `(${result.count} cards)`);
console.log("Print PDF:", result.pdfPath);
console.log("Preset id suggestion: dark-angels-" + result.outputSlug.replace(/^dark-angels-/, ""));
