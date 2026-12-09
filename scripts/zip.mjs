// Builds dist/clarity-<version>.zip, ready to "Load unpacked" or upload to the Chrome Web Store.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
const { version } = JSON.parse(fs.readFileSync("manifest.json", "utf8"));
fs.mkdirSync("dist", { recursive: true });
const out = `dist/clarity-${version}.zip`;
fs.rmSync(out, { force: true });
execFileSync("zip", ["-r", "-q", out, "manifest.json", "src", "icons", "-x", "icons/icon512.png"], { stdio: "inherit" });
console.log(out);
