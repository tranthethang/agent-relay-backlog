/** Manage the background daemon service on macOS (launchd) and Linux (systemd --user). */
import { execFile } from "node:child_process";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:net";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { DEFAULT_PORT, HOST } from "./server.ts";

export const LAUNCHD_LABEL = "io.agent-relay.backlog";
export const SYSTEMD_UNIT = "atry-backlog.service";
export const START_WAIT_MS = 2000;
export const START_POLL_MS = 100;
/** Longer than the 20 seconds after which launchd kills a service that does not exit. */
export const STOP_WAIT_MS = 25_000;
export const SYSTEMD_LOG_INFO = "journalctl --user -u atry-backlog";

export type ServicePlatform = "darwin" | "linux";

export interface CommandResult {
  exitCode: number;
  stdout: string;
  stderr: string;
}

export type CommandRunner = (command: string, args: string[]) => Promise<CommandResult>;

export interface ServiceStatus {
  installed: boolean;
  running: boolean;
  pid?: number;
  port: number;
  url: string;
  serviceFile: string;
  logInfo: string;
}

export interface ServiceOptions {
  platform?: NodeJS.Platform;
  homeDir?: string;
  uid?: number;
  nodePath?: string;
  cliPath?: string;
  runner?: CommandRunner;
  /** How long to wait for launchd to report a started service as running. */
  startWaitMs?: number;
  /** How long to wait for launchd to unload a stopped service. */
  stopWaitMs?: number;
  /** Tell whether the service can listen on a port. */
  isPortFree?: (port: number) => Promise<boolean>;
}

export function assertSupportedPlatform(platform: NodeJS.Platform = process.platform): ServicePlatform {
  if (platform === "darwin" || platform === "linux") return platform;
  throw new Error(
    `Background service is supported on macOS and Linux only (current platform: ${platform}). Run "atry-backlog" in the foreground instead.`,
  );
}

export function isEphemeralNpxPath(cliPath: string): boolean {
  return cliPath.split(/[\\/]+/).includes("_npx");
}

export function assertNotNpxInstall(cliPath: string): void {
  if (isEphemeralNpxPath(cliPath)) {
    throw new Error(
      `Cannot install background service from an ephemeral npx cache (${cliPath}). Install globally first: npm install -g @tranthethang/agent-relay-backlog`,
    );
  }
}

export function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

export function escapeSystemdArg(value: string): string {
  const escaped = value.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/%/g, "%%");
  if (value === "" || /[\s"'\\;$#]/.test(value)) {
    return `"${escaped}"`;
  }
  return escaped;
}

/** systemd expands "$" in arguments, even in quotes, but not in the path of the program itself. */
export function escapeSystemdParam(value: string): string {
  return escapeSystemdArg(value).replaceAll("$", () => "$$");
}

export function launchdServicePaths(homeDir: string): { serviceFile: string; logFile: string } {
  return {
    serviceFile: join(homeDir, "Library", "LaunchAgents", `${LAUNCHD_LABEL}.plist`),
    logFile: join(homeDir, ".agent-relay", "backlog.log"),
  };
}

export function systemdServicePaths(homeDir: string): { serviceFile: string; logInfo: string } {
  return {
    serviceFile: join(homeDir, ".config", "systemd", "user", SYSTEMD_UNIT),
    logInfo: SYSTEMD_LOG_INFO,
  };
}

export function generateLaunchdPlist(params: {
  nodePath: string;
  cliPath: string;
  port: number;
  logFile: string;
}): string {
  const args = [params.nodePath, params.cliPath, "--no-open", "--port", String(params.port)];
  const argLines = args.map((arg) => `    <string>${escapeXml(arg)}</string>`).join("\n");
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>${escapeXml(LAUNCHD_LABEL)}</string>
  <key>ProgramArguments</key>
  <array>
${argLines}
  </array>
  <key>RunAtLoad</key>
  <true/>
  <key>KeepAlive</key>
  <true/>
  <key>StandardOutPath</key>
  <string>${escapeXml(params.logFile)}</string>
  <key>StandardErrorPath</key>
  <string>${escapeXml(params.logFile)}</string>
</dict>
</plist>
`;
}

export function generateSystemdUnit(params: {
  nodePath: string;
  cliPath: string;
  port: number;
}): string {
  const execStart = [
    escapeSystemdArg(params.nodePath),
    escapeSystemdParam(params.cliPath),
    "--no-open",
    "--port",
    String(params.port),
  ].join(" ");
  return `[Unit]
Description=Agent Relay Backlog Viewer
After=network.target

[Service]
Type=simple
ExecStart=${execStart}
Restart=on-failure
RestartSec=3

[Install]
WantedBy=default.target
`;
}

function validPort(raw: string | undefined): number | undefined {
  if (!raw) return undefined;
  const port = Number(raw);
  return Number.isInteger(port) && port >= 1 && port <= 65535 ? port : undefined;
}

export function parsePortFromServiceFile(
  content: string,
  platform: ServicePlatform,
): number | undefined {
  if (platform === "darwin") {
    const match = /<string>--port<\/string>\s*<string>(\d+)<\/string>/.exec(content);
    return validPort(match?.[1]);
  }
  const execLine = /^ExecStart=(.*)$/m.exec(content)?.[1];
  if (!execLine) return undefined;
  const match = /(?:^|\s)--port\s+"?(\d+)"?(?:\s|$)/.exec(execLine);
  return validPort(match?.[1]);
}

export function parseLaunchctlPrint(stdout: string): { running: boolean; pid?: number } {
  const running = /\bstate\s*=\s*running\b/i.test(stdout);
  const pidMatch = /\bpid\s*=\s*(\d+)\b/i.exec(stdout);
  const pid = pidMatch ? Number(pidMatch[1]) : undefined;
  return {
    running,
    pid: pid !== undefined && pid > 0 ? pid : undefined,
  };
}

export function parseSystemctlShow(stdout: string): { running: boolean; pid?: number } {
  const activeState = /^ActiveState=(.*)$/m.exec(stdout)?.[1]?.trim();
  const mainPidRaw = /^MainPID=(\d+)$/m.exec(stdout)?.[1];
  const mainPid = mainPidRaw ? Number(mainPidRaw) : 0;
  return {
    running: activeState === "active",
    pid: mainPid > 0 ? mainPid : undefined,
  };
}

export function defaultCommandRunner(command: string, args: string[]): Promise<CommandResult> {
  return new Promise((resolve) => {
    execFile(command, args, { encoding: "utf8" }, (error, stdout, stderr) => {
      if (!error) {
        resolve({ exitCode: 0, stdout: stdout ?? "", stderr: stderr ?? "" });
        return;
      }
      const code = typeof error.code === "number" ? error.code : 1;
      resolve({
        exitCode: code,
        stdout: stdout ?? "",
        stderr: stderr || error.message,
      });
    });
  });
}

export function defaultIsPortFree(port: number): Promise<boolean> {
  return new Promise((done, fail) => {
    const probe = createServer();
    probe.once("error", (error: NodeJS.ErrnoException) => {
      if (error.code === "EADDRINUSE") done(false);
      else fail(error);
    });
    probe.listen(port, HOST, () => probe.close(() => done(true)));
  });
}

async function runOrThrow(runner: CommandRunner, command: string, args: string[]): Promise<CommandResult> {
  const result = await runner(command, args);
  if (result.exitCode !== 0) {
    const detail = result.stderr.trim() || result.stdout.trim() || `exit code ${result.exitCode}`;
    throw new Error(`${command} ${args.join(" ")} failed: ${detail}`);
  }
  return result;
}

/** EINPROGRESS: launchd is still stopping the service. */
const LAUNCHD_IN_PROGRESS = 36;

function isLaunchdNotLoaded(result: CommandResult): boolean {
  const text = `${result.stderr}\n${result.stdout}`.toLowerCase();
  return (
    result.exitCode === 3 ||
    result.exitCode === 113 ||
    text.includes("could not find service") ||
    text.includes("no such process")
  );
}

async function readServiceFile(path: string): Promise<string | undefined> {
  try {
    return await readFile(path, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw error;
  }
}

export interface ServiceManager {
  /** Without a port, keep the port of the installed service, or use the default port. */
  install(port?: number): Promise<ServiceStatus>;
  uninstall(): Promise<ServiceStatus>;
  start(): Promise<ServiceStatus>;
  stop(): Promise<ServiceStatus>;
  restart(): Promise<ServiceStatus>;
  status(): Promise<ServiceStatus>;
}

export function createServiceManager(options: ServiceOptions = {}): ServiceManager {
  const platform = assertSupportedPlatform(options.platform ?? process.platform);
  const homeDir = options.homeDir ?? homedir();
  const nodePath = options.nodePath ?? process.execPath;
  const cliPath = options.cliPath ?? fileURLToPath(import.meta.url);
  const runner = options.runner ?? defaultCommandRunner;
  const startWaitMs = options.startWaitMs ?? START_WAIT_MS;
  const stopWaitMs = options.stopWaitMs ?? STOP_WAIT_MS;

  const isPortFree = options.isPortFree ?? defaultIsPortFree;

  /** Choose the port to install, and refuse one that another process holds. */
  const installPort = async (current: ServiceStatus, requested?: number): Promise<number> => {
    // Without a service file, the current port is the default port.
    const port = requested ?? current.port;
    // The running service holds its own port, and the install restarts it.
    const ownPort = current.running && current.port === port;
    if (!ownPort && !(await isPortFree(port))) {
      throw new Error(
        `Port ${port} is in use by another process. Stop that process, or choose another port: atry-backlog service install --port <n>`,
      );
    }
    return port;
  };

  const getUid = (): number => {
    const uid = options.uid ?? process.getuid?.();
    if (uid === undefined) {
      throw new Error("Could not determine current user ID for launchd domain.");
    }
    return uid;
  };

  if (platform === "darwin") {
    const { serviceFile, logFile } = launchdServicePaths(homeDir);
    const domain = () => `gui/${getUid()}`;
    const target = () => `${domain()}/${LAUNCHD_LABEL}`;

    const status = async (): Promise<ServiceStatus> => {
      const content = await readServiceFile(serviceFile);
      const installed = content !== undefined;
      const port = (content ? parsePortFromServiceFile(content, "darwin") : undefined) ?? DEFAULT_PORT;
      let running = false;
      let pid: number | undefined;
      if (installed) {
        const res = await runner("launchctl", ["print", target()]);
        if (res.exitCode === 0) {
          const parsed = parseLaunchctlPrint(res.stdout);
          running = parsed.running;
          pid = parsed.pid;
        }
      }
      return {
        installed,
        running,
        pid,
        port,
        url: `http://${HOST}:${port}/`,
        serviceFile,
        logInfo: logFile,
      };
    };

    /** launchd reports a new process as "xpcproxy" for a moment before it is "running". */
    const statusAfterStart = async (): Promise<ServiceStatus> => {
      const deadline = Date.now() + startWaitMs;
      let current = await status();
      while (!current.running && Date.now() < deadline) {
        await new Promise((done) => setTimeout(done, START_POLL_MS));
        current = await status();
      }
      return current;
    };

    /** bootout can return before the process has exited, and a bootstrap then fails, so wait. */
    const bootout = async (): Promise<void> => {
      const res = await runner("launchctl", ["bootout", target()]);
      if (isLaunchdNotLoaded(res)) return;
      if (res.exitCode !== 0 && res.exitCode !== LAUNCHD_IN_PROGRESS) {
        const detail = res.stderr.trim() || res.stdout.trim() || `exit code ${res.exitCode}`;
        throw new Error(`launchctl bootout ${target()} failed: ${detail}`);
      }
      const deadline = Date.now() + stopWaitMs;
      while (!isLaunchdNotLoaded(await runner("launchctl", ["print", target()]))) {
        if (Date.now() >= deadline) {
          throw new Error(`launchd did not unload ${target()} in time. Try again.`);
        }
        await new Promise((done) => setTimeout(done, START_POLL_MS));
      }
    };

    const requireInstalled = async (): Promise<void> => {
      if ((await readServiceFile(serviceFile)) === undefined) {
        throw new Error('Service is not installed. Run "atry-backlog service install" first.');
      }
    };

    return {
      async install(requested?: number): Promise<ServiceStatus> {
        assertNotNpxInstall(cliPath);
        const port = await installPort(await status(), requested);
        await mkdir(dirname(serviceFile), { recursive: true });
        await mkdir(dirname(logFile), { recursive: true });
        await writeFile(serviceFile, generateLaunchdPlist({ nodePath, cliPath, port, logFile }), "utf8");
        await bootout();
        await runOrThrow(runner, "launchctl", ["bootstrap", domain(), serviceFile]);
        return statusAfterStart();
      },
      async uninstall(): Promise<ServiceStatus> {
        const content = await readServiceFile(serviceFile);
        const port = (content ? parsePortFromServiceFile(content, "darwin") : undefined) ?? DEFAULT_PORT;
        await bootout();
        await rm(serviceFile, { force: true });
        return {
          installed: false,
          running: false,
          port,
          url: `http://${HOST}:${port}/`,
          serviceFile,
          logInfo: logFile,
        };
      },
      async start(): Promise<ServiceStatus> {
        await requireInstalled();
        const kick = await runner("launchctl", ["kickstart", target()]);
        if (kick.exitCode !== 0) {
          await runOrThrow(runner, "launchctl", ["bootstrap", domain(), serviceFile]);
        }
        return statusAfterStart();
      },
      async stop(): Promise<ServiceStatus> {
        await requireInstalled();
        await bootout();
        return status();
      },
      async restart(): Promise<ServiceStatus> {
        await requireInstalled();
        const kick = await runner("launchctl", ["kickstart", "-k", target()]);
        if (kick.exitCode !== 0) {
          await runOrThrow(runner, "launchctl", ["bootstrap", domain(), serviceFile]);
        }
        return statusAfterStart();
      },
      status,
    };
  }

  // Linux (systemd --user)
  const { serviceFile, logInfo } = systemdServicePaths(homeDir);

  const status = async (): Promise<ServiceStatus> => {
    const content = await readServiceFile(serviceFile);
    const installed = content !== undefined;
    const port = (content ? parsePortFromServiceFile(content, "linux") : undefined) ?? DEFAULT_PORT;
    let running = false;
    let pid: number | undefined;
    if (installed) {
      const res = await runner("systemctl", [
        "--user",
        "show",
        "-p",
        "ActiveState",
        "-p",
        "MainPID",
        SYSTEMD_UNIT,
      ]);
      if (res.exitCode === 0) {
        const parsed = parseSystemctlShow(res.stdout);
        running = parsed.running;
        pid = parsed.pid;
      }
    }
    return {
      installed,
      running,
      pid,
      port,
      url: `http://${HOST}:${port}/`,
      serviceFile,
      logInfo,
    };
  };

  const requireInstalled = async (): Promise<void> => {
    if ((await readServiceFile(serviceFile)) === undefined) {
      throw new Error('Service is not installed. Run "atry-backlog service install" first.');
    }
  };

  return {
    async install(requested?: number): Promise<ServiceStatus> {
      assertNotNpxInstall(cliPath);
      const current = await status();
      const port = await installPort(current, requested);
      await mkdir(dirname(serviceFile), { recursive: true });
      await writeFile(serviceFile, generateSystemdUnit({ nodePath, cliPath, port }), "utf8");
      await runOrThrow(runner, "systemctl", ["--user", "daemon-reload"]);
      await runOrThrow(runner, "systemctl", ["--user", "enable", "--now", SYSTEMD_UNIT]);
      if (current.installed) {
        await runOrThrow(runner, "systemctl", ["--user", "restart", SYSTEMD_UNIT]);
      }
      return status();
    },
    async uninstall(): Promise<ServiceStatus> {
      const content = await readServiceFile(serviceFile);
      const port = (content ? parsePortFromServiceFile(content, "linux") : undefined) ?? DEFAULT_PORT;
      const disable = ["--user", "disable", "--now", SYSTEMD_UNIT];
      // Without a unit file there may be nothing to disable, so a failure is expected.
      if (content === undefined) await runner("systemctl", disable);
      else await runOrThrow(runner, "systemctl", disable);
      await rm(serviceFile, { force: true });
      await runOrThrow(runner, "systemctl", ["--user", "daemon-reload"]);
      return {
        installed: false,
        running: false,
        port,
        url: `http://${HOST}:${port}/`,
        serviceFile,
        logInfo,
      };
    },
    async start(): Promise<ServiceStatus> {
      await requireInstalled();
      await runOrThrow(runner, "systemctl", ["--user", "start", SYSTEMD_UNIT]);
      return status();
    },
    async stop(): Promise<ServiceStatus> {
      await requireInstalled();
      await runOrThrow(runner, "systemctl", ["--user", "stop", SYSTEMD_UNIT]);
      return status();
    },
    async restart(): Promise<ServiceStatus> {
      await requireInstalled();
      await runOrThrow(runner, "systemctl", ["--user", "restart", SYSTEMD_UNIT]);
      return status();
    },
    status,
  };
}
