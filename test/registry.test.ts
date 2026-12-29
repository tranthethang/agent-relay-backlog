import { mkdir, mkdtemp, readdir, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Registry } from "../src/server/registry.ts";

let dir: string;
let file: string;
let alpha: string;
let beta: string;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "atry-registry-"));
  file = join(dir, "home", "projects.json");
  alpha = join(dir, "alpha");
  beta = join(dir, "beta");
  await mkdir(alpha);
  await mkdir(beta);
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

describe("Registry", () => {
  it("lists zero projects when the file is missing", async () => {
    expect(await new Registry(file).list()).toEqual([]);
  });

  it("adds, edits, and removes, and survives a new instance", async () => {
    const first = new Registry(file);
    const added = await first.add({ name: "Đồ thị App", path: `${alpha}/` });
    expect(added).toEqual({ id: "do-thi-app", name: "Đồ thị App", path: alpha });
    await first.update(added.id, { name: "Renamed", path: beta });
    expect(await new Registry(file).list()).toEqual([
      { id: "do-thi-app", name: "Renamed", path: beta },
    ]);
    await writeFile(join(beta, "keep.txt"), "x");
    await first.remove(added.id);
    expect(await new Registry(file).list()).toEqual([]);
    expect(await readdir(beta)).toEqual(["keep.txt"]);
  });

  it("keeps ids unique", async () => {
    const registry = new Registry(file);
    expect((await registry.add({ name: "App", path: alpha })).id).toBe("app");
    expect((await registry.add({ name: "app", path: beta })).id).toBe("app-2");
  });

  it("says why it refuses a project", async () => {
    const registry = new Registry(file);
    await writeFile(join(dir, "file.txt"), "x");
    await registry.add({ name: "Alpha", path: alpha });
    await symlink(alpha, join(dir, "link"));
    const add = (path: string, name = "x") => registry.add({ name, path });
    await expect(add("relative/path")).rejects.toThrow("must be absolute");
    await expect(add(join(dir, "none"))).rejects.toThrow("does not exist");
    await expect(add(join(dir, "file.txt"))).rejects.toThrow("not a directory");
    await expect(add(alpha)).rejects.toThrow("already uses");
    await expect(add(join(dir, "link"))).rejects.toThrow("already uses");
    await expect(add(beta, "  ")).rejects.toThrow("Name is required");
    await expect(registry.update("none", { name: "x" })).rejects.toThrow("Unknown project");
    await expect(registry.remove("none")).rejects.toThrow("Unknown project");
  });

  it("persists two concurrent adds", async () => {
    const registry = new Registry(file);
    await Promise.all([
      registry.add({ name: "Alpha", path: alpha }),
      registry.add({ name: "Beta", path: beta }),
    ]);
    expect(await registry.list()).toHaveLength(2);
  });

  it.each(["{ broken", "null", '{"schema":2,"projects":[]}', '{"schema":1,"projects":[{}]}'])(
    "leaves a file it cannot read unchanged: %s",
    async (content) => {
      await mkdir(join(dir, "home"));
      await writeFile(file, content);
      const registry = new Registry(file);
      await expect(registry.list()).rejects.toThrow(file);
      await expect(registry.add({ name: "Alpha", path: alpha })).rejects.toThrow(file);
      expect(await readFile(file, "utf8")).toBe(content);
    },
  );
});
