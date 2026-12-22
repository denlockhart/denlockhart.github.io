import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";
import {
  analyzePdfPages,
  buildSleeveSheetFromImages,
  buildSleeveSheetFromInput,
  buildSleeveSheetsFromMixedPdf,
  groupCardPageIndices,
} from "./lib/sleeve-sheet.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, "..");

function printUsage() {
  console.log(`Build a letter-size stratagem sleeve PDF from local files.

Usage:
  node scripts/build-sleeves-from-pdf.mjs --input <file.pdf>
  node scripts/build-sleeves-from-pdf.mjs --input card1.png card2.png ...
  node scripts/build-sleeves-from-pdf.mjs --input stratagems.pdf --split --out exports/my-output/

Options:
  --split   Detect card-sized pages in a mixed Wahapedia PDF and build one
            print PDF per detachment group (full pages separate the groups).
  --out     Output file or folder (folder required with --split)

Input:
  PDF   — one stratagem per page (page is scaled to 2.5" x 3.5")
  PNG   — one or more images, one stratagem each

Output:
  US Letter PDF, 2 columns, ready to print at 100% scale.
`);
}

function parseArgs(argv) {
  const args = { inputs: [] };
  for (let i = 2; i < argv.length; i++) {
    const key = argv[i];
    if (key === "--help" || key === "-h") {
      args.help = true;
    } else if (key === "--split") {
      args.split = true;
    } else if (key === "--input" || key === "-i") {
      while (argv[i + 1] && !argv[i + 1].startsWith("--")) {
        args.inputs.push(argv[++i]);
      }
    } else if (key === "--out" || key === "-o") {
      args.out = argv[++i];
    }
  }
  return args;
}

const args = parseArgs(process.argv);
if (args.help || !args.inputs.length) {
  printUsage();
  process.exit(args.help ? 0 : 1);
}

const inputs = args.inputs.map((p) => path.resolve(p));
for (const input of inputs) {
  if (!fs.existsSync(input)) {
    console.error("File not found:", input);
    process.exit(1);
  }
}

if (args.split) {
  if (inputs.length !== 1 || path.extname(inputs[0]).toLowerCase() !== ".pdf") {
    console.error("--split requires a single PDF input.");
    process.exit(1);
  }
  const pdfBuffer = fs.readFileSync(inputs[0]);
  const pages = await analyzePdfPages(pdfBuffer);
  const groups = groupCardPageIndices(pages);
  console.log(`Found ${pages.length} pages, ${groups.length} detachment group(s):`);
  groups.forEach((g, i) => console.log(`  Group ${i + 1}: ${g.length} cards (PDF pages ${g.map((n) => n + 1).join(", ")})`));

  const stem = path.basename(inputs[0], path.extname(inputs[0])).replace(/\.pdf$/i, "");
  const outputDir = path.resolve(args.out ?? path.join(ROOT, "exports", stem));
  const results = await buildSleeveSheetsFromMixedPdf(pdfBuffer, outputDir);
  for (const r of results) {
    console.log("Created", r.outputPath, `(${r.count} cards)`);
  }
  process.exit(0);
}

const defaultName =
  inputs.length === 1
    ? `${path.basename(inputs[0], path.extname(inputs[0]))}-stratagems-sleeve.pdf`
    : "stratagems-sleeve.pdf";
const outputPath = path.resolve(args.out ?? path.join(ROOT, "exports", defaultName));

let result;
if (inputs.length === 1 && path.extname(inputs[0]).toLowerCase() === ".pdf") {
  result = await buildSleeveSheetFromInput(inputs[0], outputPath);
} else {
  const images = inputs.filter((p) => /\.(png|jpe?g)$/i.test(p));
  if (images.length !== inputs.length) {
    console.error("Mixed inputs: use one PDF, or one or more PNG/JPG files.");
    process.exit(1);
  }
  result = await buildSleeveSheetFromImages(images, outputPath);
}

console.log("Created", result.outputPath, `(${result.count} cards)`);
