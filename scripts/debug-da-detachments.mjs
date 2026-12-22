import puppeteer from "puppeteer";
import fs from "fs";
import path from "path";
import os from "os";

function chromeOpts() {
  const opts = { headless: true };
  const p = path.join(os.homedir(), "AppData", "Local", "Google", "Chrome", "Application", "chrome.exe");
  if (fs.existsSync(p)) opts.executablePath = p;
  return opts;
}

const names = [
  "Dark Age Arsenal",
  "Darkflight Pursuit",
  "Interrogation Conclave",
  "Wrath of the Rock",
  "Dark Age",
  "Darkflight",
  "Interrogation",
];

const browser = await puppeteer.launch(chromeOpts());
const page = await browser.newPage();
await page.goto("https://wahapedia.ru/wh40k10ed/factions/space-marines/", {
  waitUntil: "networkidle2",
  timeout: 120000,
});
await page.evaluate(() => {
  const sel =
    document.querySelector("select.FilterSelectTY") ??
    [...document.querySelectorAll("select")].find((s) => [...s.options].some((o) => o.value === "DA"));
  if (sel) {
    sel.value = "DA";
    sel.dispatchEvent(new Event("change", { bubbles: true }));
  }
});
await new Promise((r) => setTimeout(r, 2500));

for (const name of names) {
  const count = await page.evaluate((detachmentName) => {
    return [...document.querySelectorAll(".str10Wrap")].filter((w) => {
      const t = w.querySelector(".str10Type");
      return t && t.textContent.includes(detachmentName);
    }).length;
  }, name);
  if (count) console.log(name + ":", count);
}

const types = await page.evaluate(() =>
  [...new Set([...document.querySelectorAll(".str10Type")].map((el) => el.textContent.split("–")[0].trim()))].filter(
    (t) => /dark|wrath|interrogation|arsenal|pursuit|flight/i.test(t)
  )
);
console.log("Types:", types.join("\n  "));

await browser.close();
