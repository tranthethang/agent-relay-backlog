#!/usr/bin/env node
import { execFile } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { createAppServer, DEFAULT_PORT, HOST, listen } from "./server/server.ts";
import { createServiceManager, type ServiceStatus } from "./server/service.ts";

const HELP = `Usage: atry-backlog [options]
       atry-backlog service <action> [options]

Start a local, read-only web viewer for .agent-relay data. Stop it with Ctrl+C.

Options:
  --port <n>   Listen on port n. Fail when it is in use.
               Default: ${DEFAULT_PORT}, or the next free port.
  --no-open    Do not open the browser.
  --help       Show this help.
  --version    Show the version.

Commands:
  service      Manage the background daemon service (macOS and Linux).
               Run "atry-backlog service --help" for actions.
`;

const SERVICE_HELP = `Usage: atry-backlog service <action> [options]

Manage the background daemon service on macOS (launchd) and Linux (systemd --user).

Actions:
  install      Install and start the background service.
  uninstall    Stop and remove the background service (keeps ~/.agent-relay/projects.json).
  start        Start the installed background service.
  stop         Stop the running background service.
  restart      Restart the background service.
  status       Show installation status, running state, PID, URL, and logs.

Options:
  --port <n>   Port for "service install". Fail when another process holds it.
               Default: the port of the installed service, or ${DEFAULT_PORT}.
  --help       Show this help.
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

function formatStatus(status: ServiceStatus): string {
  const state = !status.installed
    ? "not installed"
    : status.running
      ? status.pid !== undefined
        ? `running (PID ${status.pid})`
        : "running"
      : "stopped";
  const lines = [
    `Status:       ${state}`,
    `URL:          ${status.url}`,
    `Service file: ${status.serviceFile}`,
    `Logs:         ${status.logInfo}`,
  ];
  return `${lines.join("\n")}\n`;
}

async function runService(
  positionals: string[],
  values: { port?: string; help?: boolean },
): Promise<void> {
  if (values.help) {
    process.stdout.write(SERVICE_HELP);
    return;
  }
  const [action, ...extra] = positionals;
  if (!action) {
    process.stderr.write(`atry-backlog: missing service action\n\n${SERVICE_HELP}`);
    process.exitCode = 1;
    return;
  }
  if (extra.length > 0) {
    process.stderr.write(`atry-backlog: unexpected arguments: ${extra.join(" ")}\n\n${SERVICE_HELP}`);
    process.exitCode = 1;
    return;
  }
  if (
    action !== "install" &&
    action !== "uninstall" &&
    action !== "start" &&
    action !== "stop" &&
    action !== "restart" &&
    action !== "status"
  ) {
    process.stderr.write(`atry-backlog: unknown service action "${action}"\n\n${SERVICE_HELP}`);
    process.exitCode = 1;
    return;
  }
  if (action !== "install" && values.port !== undefined) {
    throw new Error('--port is only supported with "atry-backlog service install"');
  }

  const port = values.port === undefined ? undefined : parsePort(values.port);
  const manager = createServiceManager({ cliPath: fileURLToPath(import.meta.url) });

  switch (action) {
    case "install": {
      const status = await manager.install(port);
      process.stdout.write(`Installed and started atry-backlog service.\n${formatStatus(status)}`);
      return;
    }
    case "uninstall": {
      const status = await manager.uninstall();
      process.stdout.write(
        `Uninstalled atry-backlog service (${status.serviceFile}).\nKept ~/.agent-relay/projects.json.\n`,
      );
      return;
    }
    case "start": {
      const status = await manager.start();
      process.stdout.write(`Started atry-backlog service.\n${formatStatus(status)}`);
      return;
    }
    case "stop": {
      const status = await manager.stop();
      process.stdout.write(`Stopped atry-backlog service.\n${formatStatus(status)}`);
      return;
    }
    case "restart": {
      const status = await manager.restart();
      process.stdout.write(`Restarted atry-backlog service.\n${formatStatus(status)}`);
      return;
    }
    case "status": {
      const status = await manager.status();
      process.stdout.write(formatStatus(status));
      return;
    }
  }
}

async function main(): Promise<void> {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      port: { type: "string" },
      "no-open": { type: "boolean" },
      help: { type: "boolean" },
      version: { type: "boolean" },
    },
  });

  if (positionals[0] === "service") {
    await runService(positionals.slice(1), values);
    return;
  }
  if (positionals.length > 0) {
    throw new Error(`Unknown command "${positionals[0]}". Run "atry-backlog --help" for usage.`);
  }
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
