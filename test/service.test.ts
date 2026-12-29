import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { createServer, type AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  assertNotNpxInstall,
  assertSupportedPlatform,
  createServiceManager,
  defaultIsPortFree,
  escapeSystemdArg,
  escapeXml,
  generateLaunchdPlist,
  generateSystemdUnit,
  isEphemeralNpxPath,
  LAUNCHD_LABEL,
  parseLaunchctlPrint,
  parsePortFromServiceFile,
  parseSystemctlShow,
  SYSTEMD_LOG_INFO,
  SYSTEMD_UNIT,
  type CommandResult,
  type CommandRunner,
} from "../src/server/service.ts";

const NOT_LOADED: CommandResult = { exitCode: 3, stdout: "", stderr: "Could not find service" };

let homeDir: string;

beforeEach(async () => {
  homeDir = await mkdtemp(join(tmpdir(), "atry-service-"));
});

afterEach(async () => {
  await rm(homeDir, { recursive: true, force: true });
});

function mockRunner(
  handler?: (command: string, args: string[]) => CommandResult | undefined,
): { calls: Array<{ command: string; args: string[] }>; runner: CommandRunner } {
  const calls: Array<{ command: string; args: string[] }> = [];
  const runner: CommandRunner = async (command, args) => {
    calls.push({ command, args });
    return handler?.(command, args) ?? { exitCode: 0, stdout: "", stderr: "" };
  };
  return { calls, runner };
}

describe("service helpers", () => {
  it("supports darwin and linux and rejects other platforms", () => {
    expect(assertSupportedPlatform("darwin")).toBe("darwin");
    expect(assertSupportedPlatform("linux")).toBe("linux");
    expect(() => assertSupportedPlatform("win32")).toThrow(/macOS and Linux only/);
  });

  it("detects ephemeral _npx cache paths", () => {
    expect(
      isEphemeralNpxPath("/Users/me/.npm/_npx/123abc/node_modules/@tranthethang/agent-relay-backlog/dist/cli.js"),
    ).toBe(true);
    expect(isEphemeralNpxPath("C:\\Users\\me\\AppData\\Local\\npm-cache\\_npx\\abc\\dist\\cli.js")).toBe(true);
    expect(isEphemeralNpxPath("/opt/homebrew/lib/node_modules/@tranthethang/agent-relay-backlog/dist/cli.js")).toBe(
      false,
    );
    expect(() =>
      assertNotNpxInstall("/home/u/.npm/_npx/abc/node_modules/@tranthethang/agent-relay-backlog/dist/cli.js"),
    ).toThrow(/npm install -g @tranthethang\/agent-relay-backlog/);
  });

  it("escapes XML and systemd arguments", () => {
    expect(escapeXml(`a & b <c> "d" 'e'`)).toBe("a &amp; b &lt;c&gt; &quot;d&quot; &apos;e&apos;");
    expect(escapeSystemdArg("/usr/bin/node")).toBe("/usr/bin/node");
    expect(escapeSystemdArg("/path/with spaces/100%/bin")).toBe('"/path/with spaces/100%%/bin"');
    expect(escapeSystemdArg('a"b\\c')).toBe('"a\\"b\\\\c"');
  });

  it("generates launchd plist XML and parses configured port", () => {
    const plist = generateLaunchdPlist({
      nodePath: "/opt/node & bin/node",
      cliPath: "/Users/me/dir's/dist/cli.js",
      port: 4848,
      logFile: "/Users/me/.agent-relay/backlog.log",
    });
    expect(plist).toContain(`<string>${LAUNCHD_LABEL}</string>`);
    expect(plist).toContain("<string>/opt/node &amp; bin/node</string>");
    expect(plist).toContain("<string>/Users/me/dir&apos;s/dist/cli.js</string>");
    expect(plist).toContain("<string>--no-open</string>");
    expect(plist).toContain("<string>--port</string>\n    <string>4848</string>");
    expect(plist).toContain("<key>RunAtLoad</key>\n  <true/>");
    expect(plist).toContain("<key>KeepAlive</key>\n  <true/>");
    expect(plist).toContain("<string>/Users/me/.agent-relay/backlog.log</string>");
    expect(parsePortFromServiceFile(plist, "darwin")).toBe(4848);
  });

  it("generates systemd unit content and parses configured port", () => {
    const unit = generateSystemdUnit({
      nodePath: "/usr/local/bin/node",
      cliPath: "/home/my user/lib/dist/cli.js",
      port: 4949,
    });
    expect(unit).toContain('ExecStart=/usr/local/bin/node "/home/my user/lib/dist/cli.js" --no-open --port 4949');
    expect(unit).toContain("Restart=on-failure");
    expect(unit).toContain("WantedBy=default.target");
    expect(parsePortFromServiceFile(unit, "linux")).toBe(4949);
  });

  it("escapes a dollar sign in systemd arguments but not in the program path", () => {
    const unit = generateSystemdUnit({ nodePath: "/opt/$n/node", cliPath: "/home/u/$HOME/cli.js", port: 4747 });
    expect(unit).toContain('ExecStart="/opt/$n/node" "/home/u/$$HOME/cli.js" --no-open --port 4747');
  });

  it("parses launchctl print and systemctl show outputs", () => {
    expect(
      parseLaunchctlPrint(`
        gui/501/io.agent-relay.backlog = {
          state = running
          pid = 4242
        }
      `),
    ).toEqual({ running: true, pid: 4242 });
    expect(parseLaunchctlPrint("state = not running")).toEqual({ running: false, pid: undefined });

    expect(parseSystemctlShow("ActiveState=active\nMainPID=7777\n")).toEqual({ running: true, pid: 7777 });
    expect(parseSystemctlShow("ActiveState=inactive\nMainPID=0\n")).toEqual({ running: false, pid: undefined });
  });
});

describe("ServiceManager (darwin / launchd)", () => {
  it("installs, queries status, restarts, stops, starts, and uninstalls", async () => {
    let loaded = false;
    const { calls, runner } = mockRunner((cmd, args) => {
      if (cmd !== "launchctl") return { exitCode: 1, stdout: "", stderr: "unexpected" };
      if (args[0] === "bootout") {
        const wasLoaded = loaded;
        loaded = false;
        return wasLoaded
          ? { exitCode: 0, stdout: "", stderr: "" }
          : { exitCode: 3, stdout: "", stderr: "Could not find service" };
      }
      if (args[0] === "bootstrap") {
        loaded = true;
        return { exitCode: 0, stdout: "", stderr: "" };
      }
      if (args[0] === "kickstart") {
        return loaded
          ? { exitCode: 0, stdout: "", stderr: "" }
          : { exitCode: 113, stdout: "", stderr: "Could not find service" };
      }
      if (args[0] === "print") {
        return loaded
          ? { exitCode: 0, stdout: "state = running\npid = 1234\n", stderr: "" }
          : { exitCode: 113, stdout: "", stderr: "Could not find service" };
      }
      return { exitCode: 0, stdout: "", stderr: "" };
    });

    const mgr = createServiceManager({
      platform: "darwin",
      homeDir,
      uid: 501,
      nodePath: "/usr/local/bin/node",
      cliPath: "/usr/local/lib/node_modules/@tranthethang/agent-relay-backlog/dist/cli.js",
      runner,
      isPortFree: async () => true,
    });

    const installed = await mgr.install(4800);
    expect(installed.installed).toBe(true);
    expect(installed.running).toBe(true);
    expect(installed.pid).toBe(1234);
    expect(installed.port).toBe(4800);
    expect(installed.url).toBe("http://127.0.0.1:4800/");
    expect(existsSync(installed.serviceFile)).toBe(true);
    expect(await readFile(installed.serviceFile, "utf8")).toContain("<string>4800</string>");
    expect(calls.slice(0, 3)).toEqual([
      { command: "launchctl", args: ["bootout", `gui/501/${LAUNCHD_LABEL}`] },
      { command: "launchctl", args: ["bootstrap", "gui/501", installed.serviceFile] },
      { command: "launchctl", args: ["print", `gui/501/${LAUNCHD_LABEL}`] },
    ]);

    calls.length = 0;
    const restarted = await mgr.restart();
    expect(restarted.running).toBe(true);
    expect(calls[0]).toEqual({ command: "launchctl", args: ["kickstart", "-k", `gui/501/${LAUNCHD_LABEL}`] });

    calls.length = 0;
    const stopped = await mgr.stop();
    expect(stopped.installed).toBe(true);
    expect(stopped.running).toBe(false);
    expect(calls[0]).toEqual({ command: "launchctl", args: ["bootout", `gui/501/${LAUNCHD_LABEL}`] });

    calls.length = 0;
    const started = await mgr.start();
    expect(started.running).toBe(true);
    expect(calls.slice(0, 2)).toEqual([
      { command: "launchctl", args: ["kickstart", `gui/501/${LAUNCHD_LABEL}`] },
      { command: "launchctl", args: ["bootstrap", "gui/501", installed.serviceFile] },
    ]);

    calls.length = 0;
    const removed = await mgr.uninstall();
    expect(removed.installed).toBe(false);
    expect(removed.running).toBe(false);
    expect(existsSync(installed.serviceFile)).toBe(false);
    expect(calls[0]).toEqual({ command: "launchctl", args: ["bootout", `gui/501/${LAUNCHD_LABEL}`] });
  });

  const darwinManager = (runner: CommandRunner, startWaitMs?: number) =>
    createServiceManager({
      platform: "darwin",
      homeDir,
      uid: 501,
      nodePath: "/usr/local/bin/node",
      cliPath: "/usr/local/lib/dist/cli.js",
      runner,
      isPortFree: async () => true,
      startWaitMs,
    });

  it("waits for launchd to report running after install, start, and restart", async () => {
    let prints = 0;
    const { runner } = mockRunner((_cmd, args) => {
      if (args[0] === "bootout") return NOT_LOADED;
      if (args[0] !== "print") return undefined;
      const state = prints++ === 0 ? "xpcproxy" : "running";
      return { exitCode: 0, stdout: `state = ${state}\npid = 1234\n`, stderr: "" };
    });
    const mgr = darwinManager(runner);
    for (const action of [() => mgr.install(), () => mgr.start(), () => mgr.restart()]) {
      prints = 0;
      expect(await action()).toMatchObject({ running: true, pid: 1234 });
      expect(prints).toBe(2);
    }
  });

  it.each([0, 36])("waits for launchd to unload the old service before a re-install (bootout exit %i)", async (code) => {
    let state: "absent" | "running" | "stopping" = "absent";
    let stoppingPrints = 0;
    const { runner } = mockRunner((_cmd, args) => {
      if (args[0] === "bootout") {
        if (state === "absent") return NOT_LOADED;
        state = "stopping";
        stoppingPrints = 0;
        return { exitCode: code, stdout: "", stderr: "" };
      }
      if (args[0] === "kickstart" && state === "absent") return NOT_LOADED;
      if (args[0] === "bootstrap") {
        if (state !== "absent") return { exitCode: 5, stdout: "", stderr: "Bootstrap failed: 5: Input/output error" };
        state = "running";
      }
      if (args[0] === "print") {
        if (state === "stopping" && ++stoppingPrints === 2) state = "absent";
        if (state === "absent") return NOT_LOADED;
        return { exitCode: 0, stdout: `state = ${state}\n`, stderr: "" };
      }
      return undefined;
    });
    const mgr = darwinManager(runner);
    await mgr.install();
    expect((await mgr.install()).running).toBe(true);
    expect((await mgr.stop()).running).toBe(false);
    expect((await mgr.start()).running).toBe(true);
  });

  it("keeps the plist when launchd does not unload the service in time", async () => {
    let loaded = false;
    const { runner } = mockRunner((_cmd, args) => {
      if (args[0] === "bootout" && !loaded) return NOT_LOADED;
      if (args[0] === "bootstrap") loaded = true;
      return args[0] === "print" ? { exitCode: 0, stdout: "state = running\n", stderr: "" } : undefined;
    });
    const mgr = createServiceManager({
      platform: "darwin",
      homeDir,
      uid: 501,
      nodePath: "/usr/local/bin/node",
      cliPath: "/usr/local/lib/dist/cli.js",
      runner,
      isPortFree: async () => true,
      stopWaitMs: 0,
    });
    const { serviceFile } = await mgr.install();
    await expect(mgr.uninstall()).rejects.toThrow(/did not unload/);
    expect(existsSync(serviceFile)).toBe(true);
  });

  it("reports a service that never starts as not running", async () => {
    const { runner } = mockRunner((_cmd, args) => {
      if (args[0] === "bootout") return NOT_LOADED;
      return args[0] === "print" ? { exitCode: 0, stdout: "state = spawn scheduled\n", stderr: "" } : undefined;
    });
    expect((await darwinManager(runner, 10).install()).running).toBe(false);
  });

  it("keeps the plist when bootout fails on uninstall", async () => {
    let fail = false;
    const { runner } = mockRunner((_cmd, args) => {
      if (args[0] === "bootout") {
        return fail ? { exitCode: 1, stdout: "", stderr: "Operation not permitted" } : NOT_LOADED;
      }
      return args[0] === "print" ? { exitCode: 0, stdout: "state = running\n", stderr: "" } : undefined;
    });
    const mgr = darwinManager(runner);
    const { serviceFile } = await mgr.install();
    fail = true;
    await expect(mgr.uninstall()).rejects.toThrow(/Operation not permitted/);
    expect(existsSync(serviceFile)).toBe(true);
  });

  it("rejects _npx install and surfaces launchctl stderr on failure", async () => {
    const { runner } = mockRunner((_cmd, args) => {
      if (args[0] === "bootout") return NOT_LOADED;
      return args[0] === "bootstrap"
        ? { exitCode: 5, stdout: "", stderr: "Bootstrap failed: 5: Input/output error" }
        : undefined;
    });
    const npxMgr = createServiceManager({
      platform: "darwin",
      homeDir,
      uid: 501,
      nodePath: "/usr/local/bin/node",
      cliPath: "/Users/me/.npm/_npx/deadbeef/node_modules/@tranthethang/agent-relay-backlog/dist/cli.js",
      runner,
      isPortFree: async () => true,
    });
    await expect(npxMgr.install()).rejects.toThrow(/npm install -g @tranthethang\/agent-relay-backlog/);

    const failingMgr = createServiceManager({
      platform: "darwin",
      homeDir,
      uid: 501,
      nodePath: "/usr/local/bin/node",
      cliPath: "/usr/local/lib/dist/cli.js",
      runner,
      isPortFree: async () => true,
    });
    await expect(failingMgr.install()).rejects.toThrow(/Bootstrap failed: 5: Input\/output error/);
  });
});

describe("ServiceManager (linux / systemd --user)", () => {
  it("runs daemon-reload, enable --now, start/stop/restart, show, and uninstall", async () => {
    let active = false;
    const { calls, runner } = mockRunner((cmd, args) => {
      if (cmd !== "systemctl") return { exitCode: 1, stdout: "", stderr: "unexpected" };
      if (args.includes("enable") || args.includes("start") || args.includes("restart")) {
        active = true;
      } else if (args.includes("disable") || args.includes("stop")) {
        active = false;
      } else if (args.includes("show")) {
        return {
          exitCode: 0,
          stdout: active ? "ActiveState=active\nMainPID=9001\n" : "ActiveState=inactive\nMainPID=0\n",
          stderr: "",
        };
      }
      return { exitCode: 0, stdout: "", stderr: "" };
    });

    const mgr = createServiceManager({
      platform: "linux",
      homeDir,
      nodePath: "/usr/bin/node",
      cliPath: "/usr/lib/node_modules/@tranthethang/agent-relay-backlog/dist/cli.js",
      runner,
      isPortFree: async () => true,
    });

    const installed = await mgr.install();
    expect(installed.installed).toBe(true);
    expect(installed.running).toBe(true);
    expect(installed.pid).toBe(9001);
    expect(installed.port).toBe(4747);
    expect(installed.logInfo).toBe(SYSTEMD_LOG_INFO);
    expect(existsSync(installed.serviceFile)).toBe(true);
    expect(calls.slice(0, 3)).toEqual([
      { command: "systemctl", args: ["--user", "daemon-reload"] },
      { command: "systemctl", args: ["--user", "enable", "--now", SYSTEMD_UNIT] },
      { command: "systemctl", args: ["--user", "show", "-p", "ActiveState", "-p", "MainPID", SYSTEMD_UNIT] },
    ]);

    calls.length = 0;
    const reinstalled = await mgr.install(4900);
    expect(reinstalled.installed).toBe(true);
    expect(reinstalled.running).toBe(true);
    expect(reinstalled.port).toBe(4900);
    expect(calls.slice(0, 5)).toEqual([
      { command: "systemctl", args: ["--user", "show", "-p", "ActiveState", "-p", "MainPID", SYSTEMD_UNIT] },
      { command: "systemctl", args: ["--user", "daemon-reload"] },
      { command: "systemctl", args: ["--user", "enable", "--now", SYSTEMD_UNIT] },
      { command: "systemctl", args: ["--user", "restart", SYSTEMD_UNIT] },
      { command: "systemctl", args: ["--user", "show", "-p", "ActiveState", "-p", "MainPID", SYSTEMD_UNIT] },
    ]);

    calls.length = 0;
    const stopped = await mgr.stop();
    expect(stopped.running).toBe(false);
    expect(calls[0]).toEqual({ command: "systemctl", args: ["--user", "stop", SYSTEMD_UNIT] });

    calls.length = 0;
    const started = await mgr.start();
    expect(started.running).toBe(true);
    expect(calls[0]).toEqual({ command: "systemctl", args: ["--user", "start", SYSTEMD_UNIT] });

    calls.length = 0;
    const restarted = await mgr.restart();
    expect(restarted.running).toBe(true);
    expect(calls[0]).toEqual({ command: "systemctl", args: ["--user", "restart", SYSTEMD_UNIT] });

    calls.length = 0;
    const removed = await mgr.uninstall();
    expect(removed.installed).toBe(false);
    expect(removed.running).toBe(false);
    expect(existsSync(installed.serviceFile)).toBe(false);
    expect(calls).toEqual([
      { command: "systemctl", args: ["--user", "disable", "--now", SYSTEMD_UNIT] },
      { command: "systemctl", args: ["--user", "daemon-reload"] },
    ]);
  });

  it("keeps the unit file when disable fails on uninstall", async () => {
    let fail = false;
    const { runner } = mockRunner((_cmd, args) =>
      fail && args.includes("disable") ? { exitCode: 1, stdout: "", stderr: "Access denied" } : undefined,
    );
    const mgr = createServiceManager({
      platform: "linux",
      homeDir,
      nodePath: "/usr/bin/node",
      cliPath: "/usr/lib/dist/cli.js",
      runner,
      isPortFree: async () => true,
    });
    const { serviceFile } = await mgr.install();
    fail = true;
    await expect(mgr.uninstall()).rejects.toThrow(/Access denied/);
    expect(existsSync(serviceFile)).toBe(true);
  });

  it("rejects start/stop/restart when not installed and surfaces systemctl stderr", async () => {
    const { runner } = mockRunner((_cmd, args) =>
      args.includes("daemon-reload")
        ? { exitCode: 1, stdout: "", stderr: "Failed to connect to bus" }
        : undefined,
    );
    const mgr = createServiceManager({
      platform: "linux",
      homeDir,
      nodePath: "/usr/bin/node",
      cliPath: "/usr/lib/dist/cli.js",
      runner,
      isPortFree: async () => true,
    });
    expect((await mgr.status()).installed).toBe(false);
    await expect(mgr.start()).rejects.toThrow(/Service is not installed/);
    await expect(mgr.install()).rejects.toThrow(/Failed to connect to bus/);
  });
});

describe.each(["darwin", "linux"] as const)("install port (%s)", (platform) => {
  const setup = (busy: number[]) => {
    let running = true;
    const { calls, runner } = mockRunner((_cmd, args) => {
      if (args[0] === "bootout") return NOT_LOADED;
      return args.includes("print") || args.includes("show")
        ? {
            exitCode: 0,
            stdout: running ? "state = running\nActiveState=active\n" : "state = waiting\nActiveState=failed\n",
            stderr: "",
          }
        : undefined;
    });
    const manager = createServiceManager({
      platform,
      homeDir,
      uid: 501,
      nodePath: "/usr/bin/node",
      cliPath: "/usr/lib/dist/cli.js",
      runner,
      startWaitMs: 0,
      isPortFree: async (port) => !busy.includes(port),
    });
    return { calls, manager, crash: () => (running = false) };
  };

  it("keeps the installed port without --port, and changes it with --port", async () => {
    const { manager } = setup([]);
    expect((await manager.install()).port).toBe(4747);
    expect((await manager.install(4900)).port).toBe(4900);
    expect((await manager.install()).port).toBe(4900);
    expect((await manager.install(4901)).port).toBe(4901);
  });

  it("refuses a busy port before it writes a file or runs a command", async () => {
    const { calls, manager } = setup([4747]);
    await expect(manager.install()).rejects.toThrow(/Port 4747 is in use by another process/);
    expect(calls).toEqual([]);
    expect((await manager.status()).installed).toBe(false);
  });

  it("keeps the installed service when the new port is busy", async () => {
    const { manager } = setup([4901]);
    await manager.install(4900);
    await expect(manager.install(4901)).rejects.toThrow(/Port 4901 is in use/);
    expect((await manager.status()).port).toBe(4900);
  });

  it("allows the port that the running service holds, but not when the service is down", async () => {
    const busy: number[] = [];
    const { manager, crash } = setup(busy);
    await manager.install(4900);
    busy.push(4900);
    expect((await manager.install()).port).toBe(4900);
    crash();
    await expect(manager.install()).rejects.toThrow(/Port 4900 is in use/);
  });
});

describe("defaultIsPortFree", () => {
  it("tells a busy port from a free one", async () => {
    const holder = createServer();
    await new Promise<void>((done) => holder.listen(0, "127.0.0.1", done));
    const { port } = holder.address() as AddressInfo;
    expect(await defaultIsPortFree(port)).toBe(false);
    await new Promise((done) => holder.close(done));
    expect(await defaultIsPortFree(port)).toBe(true);
  });
});
