#!/usr/bin/env node
import { execFile } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { createAppServer, DEFAULT_PORT, HOST, listen } from "./server/server.ts";

const HELP = `Usage: atry-backlog [options]

Start a local, read-only web viewer for .agent-relay data. Stop it with Ctrl+C.

Options:
  --port <n>   Listen on port n. Fail when it is in use.
               Default: ${DEFAULT_PORT}, or the next free port.
  --no-open    Do not open the browser.
  --help       Show this help.
  --version    Show the version.
`;

function parsePort(value: string): number {
  const port = Number(value);
  if (!/^\d+$/.test(value) || port < 1 || port > 65535) {
    throw new Error(`--port must be an integer from 1 to 65535, got "${value}"`);
  }
  return port;
}

function openBrowser(url: string): void {
  const [command, args] =
    process.platform === "darwin"
      ? ["open", [url]]
      : process.platform === "win32"
        ? ["rundll32", ["url.dll,FileProtocolHandler", url]]
        : ["xdg-open", [url]];
  execFile(command as string, args as string[], (error) => {
    if (error) console.error(`Could not open a browser. Open ${url} yourself.`);
  });
}

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      port: { type: "string" },
      "no-open": { type: "boolean" },
      help: { type: "boolean" },
      version: { type: "boolean" },
    },
  });
  if (values.help) {
    process.stdout.write(HELP);
    return;
  }
  if (values.version) {
    const manifest = readFileSync(new URL("../package.json", import.meta.url), "utf8");
    console.log((JSON.parse(manifest) as { version: string }).version);
    return;
  }
  const requested = values.port === undefined ? undefined : parsePort(values.port);
  const server = createAppServer({ webRoot: fileURLToPath(new URL("./web", import.meta.url)) });
  const port = await listen(server, requested);
  let shuttingDown = false;
  const shutdown = (): void => {
    if (shuttingDown) return;
    shuttingDown = true;
    server.close(() => process.exit(0));
    server.closeAllConnections();
  };
  process.on("SIGTERM", shutdown);
  process.on("SIGINT", shutdown);
  const url = `http://${HOST}:${port}/`;
  console.log(`atry-backlog is running at ${url}`);
  if (!values["no-open"]) openBrowser(url);
}

main().catch((error: unknown) => {
  console.error(`atry-backlog: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
});
