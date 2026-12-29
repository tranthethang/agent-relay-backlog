#!/usr/bin/env node
// Install the package into a temporary prefix and check that the command serves the app.
// Usage: node scripts/smoke.mjs [package spec]
// Without a spec, it packs this repository. Run `npm run build` first.
import { execFileSync, spawn } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const NAME = "@tranthethang/agent-relay-backlog";
const root = fileURLToPath(new URL("..", import.meta.url));
const npm = (args, cwd) => execFileSync("npm", args, { cwd, encoding: "utf8" });

function check(condition, message) {
  if (!condition) throw new Error(message);
}

function pack(destination) {
  const output = JSON.parse(npm(["pack", "--json", "--pack-destination", destination], root));
  const entry = Array.isArray(output) ? output[0] : Object.values(output)[0];
  const files = entry.files.map((file) => file.path);
  const extra = files.filter((file) => !/^(dist\/|package\.json$|LICENSE$|README\.md$)/.test(file));
  check(extra.length === 0, `The tarball holds unexpected files: ${extra.join(", ")}`);
  for (const file of ["dist/cli.js", "dist/web/index.html", "dist/THIRD_PARTY_NOTICES.md", "LICENSE"]) {
    check(files.includes(file), `The tarball lacks ${file}`);
  }
  const intermediate = files.filter(
    (file) => file === "dist/web/licenses.json" || /^dist\/metafile.*\.json$/.test(file),
  );
  check(
    intermediate.length === 0,
    `The tarball holds intermediate build files: ${intermediate.join(", ")}`,
  );
  return join(destination, entry.filename);
}

/** The URL that the command prints when it is ready. */
function ready(child) {
  return new Promise((done, fail) => {
    const timer = setTimeout(() => fail(new Error("The server did not start in 30 s")), 30_000);
    let output = "";
    child.stdout.on("data", (chunk) => {
      output += chunk;
      const url = /http:\/\/\S+\//.exec(output)?.[0];
      if (!url) return;
      clearTimeout(timer);
      done(url);
    });
    child.on("error", fail);
    child.on("exit", (code) => fail(new Error(`The server exited with code ${code}`)));
  });
}

async function get(url) {
  const res = await fetch(url, { signal: AbortSignal.timeout(10_000) });
  check(res.status === 200, `${url} returned ${res.status}`);
  return res.text();
}

const temporary = await mkdtemp(join(tmpdir(), "atry-backlog-smoke-"));
let child;
try {
  const spec = process.argv[2] ?? pack(temporary);
  const prefix = join(temporary, "prefix");
  const home = join(temporary, "home");
  await mkdir(home);
  npm(["install", "--prefix", prefix, "--no-audit", "--no-fund", "--prefer-online", spec], temporary);

  const installed = join(prefix, "node_modules", NAME);
  const notices = await readFile(join(installed, "dist", "THIRD_PARTY_NOTICES.md"), "utf8");
  for (const pkg of [
    "react",
    "minisearch",
    "@fontsource-variable/archivo",
    "@fontsource-variable/jetbrains-mono",
  ]) {
    check(notices.includes(`## ${pkg} `), `THIRD_PARTY_NOTICES.md does not name ${pkg}`);
  }
  const manifest = JSON.parse(await readFile(join(installed, "package.json"), "utf8"));
  const command = join(prefix, "node_modules", ".bin", "atry-backlog");
  const env = { ...process.env, HOME: home };
  const version = execFileSync(command, ["--version"], { env, encoding: "utf8" }).trim();
  check(version === manifest.version, `--version printed ${version}, not ${manifest.version}`);

  child = spawn(command, ["--no-open"], { env, stdio: ["ignore", "pipe", "inherit"] });
  const url = await ready(child);
  const page = await get(url);
  const asset = /src="(\/assets\/[^"]+\.js)"/.exec(page)?.[1];
  check(asset, "The page names no script");
  await get(new URL(asset, url));
  const projects = JSON.parse(await get(new URL("/api/projects", url)));
  check(projects.projects?.length === 0, "A new HOME lists projects");
  console.log(`smoke ok: ${NAME}@${version}`);
} finally {
  if (child && child.exitCode === null && child.signalCode === null && child.pid) {
    const exited = new Promise((done) => child.once("exit", done));
    child.kill();
    await exited;
  }
  await rm(temporary, { recursive: true, force: true });
}
