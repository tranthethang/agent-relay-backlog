import type { ProjectResponse, ProjectsResponse, ProjectStatus } from "../shared/types.ts";

/** Call the local server. Throws with the server's error text. */
export async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, init);
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(body.error ?? `Request failed with status ${res.status}`);
  }
  return (res.status === 204 ? undefined : await res.json()) as T;
}

const json = (method: string, body: unknown): RequestInit => ({
  method,
  headers: { "content-type": "application/json" },
  body: JSON.stringify(body),
});

export interface ProjectFields {
  name: string;
  path: string;
}

export const listProjects = async (): Promise<ProjectStatus[]> =>
  (await request<ProjectsResponse>("/api/projects")).projects;

export const addProject = async (fields: ProjectFields): Promise<ProjectStatus> =>
  (await request<ProjectResponse>("/api/projects", json("POST", fields))).project;

export const editProject = async (id: string, fields: ProjectFields): Promise<ProjectStatus> =>
  (await request<ProjectResponse>(`/api/projects/${id}`, json("PATCH", fields))).project;

export const removeProject = (id: string): Promise<void> =>
  request(`/api/projects/${id}`, { method: "DELETE" });
