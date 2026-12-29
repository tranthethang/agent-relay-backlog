/** Tell the browser when a project's .agent-relay changes, with server-sent events. */
import { watch, type FSWatcher } from "node:fs";
import { stat } from "node:fs/promises";
import type { IncomingMessage, ServerResponse } from "node:http";
import { join } from "node:path";
import { RegistryError, type Registry } from "./registry.ts";

export const DEBOUNCE_MS = 75;
export const POLL_MS = 1000;

interface Watched {
  clients: Set<ServerResponse>;
  watcher?: FSWatcher;
  /** Inode of the watched directory, to see that it was replaced. */
  inode?: number;
  debounce?: NodeJS.Timeout;
  poll: NodeJS.Timeout;
}

async function directoryInode(path: string): Promise<number | undefined> {
  try {
    const info = await stat(path);
    return info.isDirectory() ? info.ino : undefined;
  } catch {
    return undefined;
  }
}

/** One watcher for each project directory, shared by its clients. */
export class WatchHub {
  private readonly projects = new Map<string, Watched>();
  private readonly pollMs: number;

  constructor(pollMs = POLL_MS) {
    this.pollMs = pollMs;
  }

  /** Number of watched project directories. */
  get size(): number {
    return this.projects.size;
  }

  /** Close all watchers, clear all timers, and end all active SSE streams. */
  close(): void {
    const all = [...this.projects.values()];
    this.projects.clear();
    for (const watched of all) {
      clearInterval(watched.poll);
      this.unwatch(watched);
      for (const client of watched.clients) client.end();
      watched.clients.clear();
    }
  }

  async add(projectPath: string, res: ServerResponse): Promise<void> {
    // The client may have left already. Its "close" event will not fire again.
    if (res.destroyed) return;
    res.writeHead(200, {
      "content-type": "text/event-stream",
      "cache-control": "no-store",
    });
    res.write(": connected\n\n");
    let watched = this.projects.get(projectPath);
    if (!watched) {
      const created: Watched = {
        clients: new Set(),
        poll: setInterval(() => void this.check(projectPath, created, true), this.pollMs),
      };
      watched = created;
      this.projects.set(projectPath, watched);
    }
    watched.clients.add(res);
    res.on("close", () => this.remove(projectPath, res));
    if (!watched.watcher) await this.check(projectPath, watched, false);
  }

  private remove(projectPath: string, res: ServerResponse): void {
    const watched = this.projects.get(projectPath);
    if (!watched?.clients.delete(res) || watched.clients.size > 0) return;
    clearInterval(watched.poll);
    this.unwatch(watched);
    this.projects.delete(projectPath);
  }

  private unwatch(watched: Watched): void {
    clearTimeout(watched.debounce);
    watched.debounce = undefined;
    watched.watcher?.close();
    watched.watcher = undefined;
  }

  /** Start, restart, or stop the watcher to match what is on disk. */
  private async check(projectPath: string, watched: Watched, announce: boolean): Promise<void> {
    const root = join(projectPath, ".agent-relay");
    const inode = await directoryInode(root);
    const gone = inode === undefined && (await directoryInode(projectPath)) === undefined;
    // The last client may have left during the await.
    if (this.projects.get(projectPath) !== watched) return;
    if (gone) {
      for (const client of watched.clients) client.end();
      return;
    }
    if (watched.watcher && watched.inode === inode) return;
    const removed = watched.watcher !== undefined;
    this.unwatch(watched);
    if (inode !== undefined) {
      try {
        watched.watcher = watch(root, { recursive: true }, () => this.changed(watched));
        watched.watcher.on("error", () => this.unwatch(watched));
        watched.inode = inode;
      } catch {
        return; // The next poll tries again.
      }
    }
    if (removed || (announce && inode !== undefined)) this.changed(watched);
  }

  private changed(watched: Watched): void {
    watched.debounce ??= setTimeout(() => {
      watched.debounce = undefined;
      for (const client of watched.clients) client.write("event: changed\ndata: {}\n\n");
    }, DEBOUNCE_MS);
  }
}

/** Serve GET /api/projects/<id>/events. Returns false for another path. */
export async function handleEvents(
  registry: Registry,
  hub: WatchHub,
  req: IncomingMessage,
  res: ServerResponse,
  pathname: string,
): Promise<boolean> {
  const id = /^\/api\/projects\/([a-z0-9-]+)\/events$/.exec(pathname)?.[1];
  if (id === undefined) return false;
  let status = 405;
  let error = "Method not allowed";
  if (req.method === "GET") {
    try {
      const { path } = await registry.get(id);
      if ((await directoryInode(path)) !== undefined) {
        await hub.add(path, res);
        return true;
      }
      [status, error] = [404, "Project directory does not exist"];
    } catch (failure) {
      if (!(failure instanceof RegistryError)) throw failure;
      [status, error] = [failure.status, failure.message];
    }
  }
  res.writeHead(status, { "content-type": "application/json; charset=utf-8" });
  res.end(JSON.stringify({ error }));
  return true;
}
