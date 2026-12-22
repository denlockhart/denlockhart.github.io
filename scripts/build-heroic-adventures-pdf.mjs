/**
 * Build a US Letter PDF of The Midnight Conclave packet.
 *
 * Requires the local site (npm start / serve:daemon).
 * Usage: node scripts/build-heroic-adventures-pdf.mjs
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import puppeteer from "puppeteer";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");
const outPath = path.join(root, "projects", "heroic-adventures", "The-Midnight-Conclave.pdf");
const url = process.env.HA_PACKET_URL || "http://localhost:3000/projects/heroic-adventures/";

function chromeOpts() {
  const opts = { headless: true };
  let bundled;
  try {
    bundled = puppeteer.executablePath();
  } catch {
    bundled = null;
  }
  if (bundled && fs.existsSync(bundled)) return opts;
  const candidates = [
    process.env.CHROME_PATH,
    process.env.PUPPETEER_EXECUTABLE_PATH,
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
    path.join(os.homedir(), "AppData", "Local", "Google", "Chrome", "Application", "chrome.exe"),
  ].filter(Boolean);
  const found = candidates.find((p) => fs.existsSync(p));
  if (found) opts.executablePath = found;
  return opts;
}

const browser = await puppeteer.launch(chromeOpts());
try {
  const page = await browser.newPage();
  await page.setViewport({ width: 1100, height: 1400, deviceScaleFactor: 2 });
  const res = await page.goto(url, { waitUntil: "networkidle0", timeout: 60000 });
  if (!res || !res.ok()) {
    throw new Error(`Could not load ${url} (status ${res?.status() ?? "none"}). Start the site with npm start.`);
  }
  await page.waitForSelector("#packet h1", { timeout: 15000 });
  await page.waitForSelector("#packet .npc", { timeout: 15000 });
  await page.waitForSelector("#packet .stat", { timeout: 15000 });
  await page.pdf({
    path: outPath,
    format: "Letter",
    printBackground: true,
    preferCSSPageSize: true,
  });
  const stat = fs.statSync(outPath);
  console.log(`Wrote ${outPath} (${Math.round(stat.size / 1024)} KB)`);
} finally {
  await browser.close();
}
