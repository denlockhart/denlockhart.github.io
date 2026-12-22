/**
 * Install or remove a Windows Startup entry that resurrects the local site (PM2).
 *
 * Usage:
 *   node scripts/install-serve-autostart.mjs
 *   node scripts/install-serve-autostart.mjs --remove
 */
import fs from "fs";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");
const remove = process.argv.includes("--remove");

const startupDir = path.join(
  process.env.APPDATA || "",
  "Microsoft",
  "Windows",
  "Start Menu",
  "Programs",
  "Startup"
);
const cmdPath = path.join(startupDir, "denlockhart-site.cmd");

if (!process.env.APPDATA || !fs.existsSync(startupDir)) {
  console.error("Windows Startup folder not found (APPDATA missing?).");
  process.exit(1);
}

if (remove) {
  if (fs.existsSync(cmdPath)) {
    fs.unlinkSync(cmdPath);
    console.log("Removed:", cmdPath);
  } else {
    console.log("Nothing to remove — Startup entry not present.");
  }
  process.exit(0);
}

const script = `@echo off
cd /d "${ROOT}"
call npx --yes pm2 resurrect >nul 2>&1
if errorlevel 1 call npm run serve:daemon >nul 2>&1
`;

fs.writeFileSync(cmdPath, script, "utf8");
console.log("Installed Startup entry:", cmdPath);
console.log("After reboot, http://localhost:3000/ should come up automatically.");
console.log('Tip: run "npm run serve:save" whenever you change which PM2 apps should restore.');
