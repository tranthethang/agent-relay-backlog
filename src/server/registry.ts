import { mkdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, isAbsolute, join, resolve } from "node:path";
import type { Project } from "../shared/types.ts";

export class RegistryError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export function defaultRegistryPath(): string {
  return join(homedir(), ".agent-relay", "projects.json");
}

export interface ProjectInput {
  name?: unknown;
  path?: unknown;
}

function isProject(value: unknown): value is Project {
  const project = value as Partial<Project> | null;
  return (
    typeof project?.id === "string" &&
    typeof project.name === "string" &&
    typeof project.path === "string"
  );
}

function slug(name: string): string {
  const base = name
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/đ/g, "d")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return base || "project";
}

/** Identity of a directory, so that a symlink or another spelling is the same directory. */
async function identity(path: string): Promise<string | undefined> {
  try {
    const info = await stat(path);
    return info.isDirectory() ? `${info.dev}:${info.ino}` : undefined;
  } catch {
    return undefined;
  }
}

function checkName(name: unknown): string {
  if (typeof name !== "string" || !name.trim()) throw new RegistryError(400, "Name is required");
  return name.trim();
}

async function checkPath(path: unknown, others: Project[]): Promise<string> {
  if (typeof path !== "string" || !path) throw new RegistryError(400, "Path is required");
  if (!isAbsolute(path)) throw new RegistryError(400, `Path must be absolute: ${path}`);
  const clean = resolve(path);
  let isDirectory: boolean;
  try {
    isDirectory = (await stat(clean)).isDirectory();
  } catch {
    throw new RegistryError(400, `Path does not exist: ${clean}`);
  }
  if (!isDirectory) throw new RegistryError(400, `Path is not a directory: ${clean}`);
  const own = await identity(clean);
  for (const other of others) {
    if (other.path === clean || (await identity(other.path)) === own) {
      throw new RegistryError(409, `Project "${other.name}" already uses this directory`);
    }
  }
  return clean;
}

export class Registry {
  private queue: Promise<unknown> = Promise.resolve();
  readonly file: string;

  constructor(file: string) {
    this.file = file;
  }

  async list(): Promise<Project[]> {
    let text: string;
    try {
      text = await readFile(this.file, "utf8");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
      throw new RegistryError(500, `Cannot read ${this.file}: ${(error as Error).message}`);
    }
    let data: { schema?: unknown; projects?: unknown };
    try {
      data = JSON.parse(text) ?? {};
    } catch (error) {
      throw new RegistryError(500, `Cannot parse ${this.file}: ${(error as Error).message}`);
    }
    // Refuse an unknown shape, so that a write never drops data.
    if (data.schema !== 1 || !Array.isArray(data.projects) || !data.projects.every(isProject)) {
      throw new RegistryError(500, `Cannot parse ${this.file}: not a schema 1 project list`);
    }
    return data.projects;
  }

  async get(id: string): Promise<Project> {
    const project = (await this.list()).find((item) => item.id === id);
    if (!project) throw new RegistryError(404, `Unknown project: ${id}`);
    return project;
  }

  add(input: ProjectInput): Promise<Project> {
    return this.write(async (projects) => {
      const name = checkName(input.name);
      const path = await checkPath(input.path, projects);
      const base = slug(name);
      const taken = new Set(projects.map((item) => item.id));
      let id = base;
      for (let n = 2; taken.has(id); n++) id = `${base}-${n}`;
      const project = { id, name, path };
      return { projects: [...projects, project], result: project };
    });
  }

  update(id: string, input: ProjectInput): Promise<Project> {
    return this.write(async (projects) => {
      const current = projects.find((item) => item.id === id);
      if (!current) throw new RegistryError(404, `Unknown project: ${id}`);
      const name = checkName(input.name ?? current.name);
      const others = projects.filter((item) => item.id !== id);
      const path = await checkPath(input.path ?? current.path, others);
      const project = { ...current, name, path };
      return {
        projects: projects.map((item) => (item.id === id ? project : item)),
        result: project,
      };
    });
  }

  remove(id: string): Promise<void> {
    return this.write(async (projects) => {
      const rest = projects.filter((item) => item.id !== id);
      if (rest.length === projects.length) throw new RegistryError(404, `Unknown project: ${id}`);
      return { projects: rest, result: undefined };
    });
  }

  /** Run one read, change, and write at a time. */
  private write<T>(
    change: (projects: Project[]) => Promise<{ projects: Project[]; result: T }>,
  ): Promise<T> {
    const next = this.queue.then(async () => {
      const { projects, result } = await change(await this.list());
      await this.save(projects);
      return result;
    });
    this.queue = next.catch(() => {});
    return next;
  }

  private async save(projects: Project[]): Promise<void> {
    await mkdir(dirname(this.file), { recursive: true });
    const temporary = `${this.file}.${process.pid}.tmp`;
    try {
      await writeFile(temporary, `${JSON.stringify({ schema: 1, projects }, null, 2)}\n`);
      await rename(temporary, this.file);
    } finally {
      await rm(temporary, { force: true });
    }
  }
}
