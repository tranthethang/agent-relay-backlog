#!/usr/bin/env node
// Collect license notices for all packages bundled into dist/cli.js and dist/web/.
import { readdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const VITE_LICENSES = join(root, "dist", "web", "licenses.json");
const TSUP_METAFILE = join(root, "dist", "metafile-esm.json");
const OUTPUT = join(root, "dist", "THIRD_PARTY_NOTICES.md");

// Vite's build.license tracks JS modules only, not CSS @import packages or font assets.
const CSS_AND_FONT_PACKAGES = [
  "@fontsource-variable/archivo",
  "@fontsource-variable/jetbrains-mono",
  "tailwindcss",
  "tw-animate-css",
];

const LICENSE_FILE = /^(licen[cs]e|copying|notice)(\.[^.]+)?$/i;

function compare(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}

function licenseId(value) {
  if (typeof value === "string") return value;
  if (value && typeof value === "object" && typeof value.type === "string") return value.type;
  return "";
}

async function readLicenseText(packageDir) {
  let names;
  try {
    names = (await readdir(packageDir)).filter((name) => LICENSE_FILE.test(name)).sort(compare);
  } catch {
    return "";
  }
  const parts = [];
  for (const name of names) {
    const content = (await readFile(join(packageDir, name), "utf8")).trim();
    if (content) parts.push(content);
  }
  return parts.join("\n\n");
}

async function readPackageEntry(packageDir) {
  const pkg = JSON.parse(await readFile(join(packageDir, "package.json"), "utf8"));
  const text = await readLicenseText(packageDir);
  return {
    name: String(pkg.name ?? ""),
    version: String(pkg.version ?? ""),
    license: licenseId(pkg.license) || "UNKNOWN",
    text,
  };
}

function packageDirFromInput(inputPath) {
  const normalized = inputPath.replaceAll("\\", "/");
  const marker = "node_modules/";
  const last = normalized.lastIndexOf(marker);
  if (last === -1) return undefined;
  const after = normalized.slice(last + marker.length);
  const parts = after.split("/");
  const pkgName = parts[0]?.startsWith("@") ? `${parts[0]}/${parts[1]}` : parts[0];
  if (!pkgName) return undefined;
  return join(root, normalized.slice(0, last + marker.length), pkgName);
}

const entries = new Map();

function add(entry) {
  if (!entry.name) return;
  const key = `${entry.name}@${entry.version}`;
  const existing = entries.get(key);
  if (!existing || (!existing.text && entry.text)) {
    entries.set(key, entry);
  }
}

// 1. Web JS dependencies from Vite's build.license JSON.
const viteList = JSON.parse(await readFile(VITE_LICENSES, "utf8"));
for (const item of viteList) {
  const name = String(item.name ?? "");
  const version = String(item.version ?? "");
  const license = String(item.identifier ?? "") || "UNKNOWN";
  let text = typeof item.text === "string" ? item.text.trim() : "";
  if (!text && name) {
    text = await readLicenseText(join(root, "node_modules", name));
  }
  add({ name, version, license, text });
}

// 2. CLI bundle dependencies from tsup's esbuild metafile.
const metafile = JSON.parse(await readFile(TSUP_METAFILE, "utf8"));
const cliDirs = new Set();
for (const input of Object.keys(metafile.inputs ?? {})) {
  const dir = packageDirFromInput(input);
  if (dir) cliDirs.add(dir);
}
for (const dir of [...cliDirs].sort(compare)) {
  add(await readPackageEntry(dir));
}

// 3. CSS and font packages imported from styles.css.
for (const pkg of CSS_AND_FONT_PACKAGES) {
  add(await readPackageEntry(join(root, "node_modules", pkg)));
}

const sorted = [...entries.values()].sort(
  (a, b) => compare(a.name, b.name) || compare(a.version, b.version),
);

for (const entry of sorted) {
  if (!entry.text) {
    throw new Error(`Missing license text for bundled package: ${entry.name}@${entry.version}`);
  }
}

const sections = [
  "# Third-party notices",
  "",
  "This package bundles the following third-party software and fonts.",
];

for (const entry of sorted) {
  sections.push(
    "",
    "---",
    "",
    `## ${entry.name} ${entry.version}`,
    "",
    `License: ${entry.license}`,
    "",
    entry.text,
  );
}

await writeFile(OUTPUT, `${sections.join("\n")}\n`, "utf8");
await rm(VITE_LICENSES, { force: true });
await rm(TSUP_METAFILE, { force: true });
