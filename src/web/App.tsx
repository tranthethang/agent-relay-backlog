import { useCallback, useEffect, useState } from "react";
import { flushSync } from "react-dom";
import type { ProjectStatus } from "../shared/types.ts";
import * as api from "./api.ts";
import { ProjectForm } from "./ProjectForm.tsx";
import { ProjectView } from "./ProjectView.tsx";
import { navigate, useUrl } from "./router.tsx";

export const LAST_PROJECT_KEY = "atry-backlog:last";

export function App() {
  const url = useUrl();
  const id = /^\/p\/([^/]+)/.exec(url.pathname)?.[1];
  const [projects, setProjects] = useState<ProjectStatus[]>();
  const [error, setError] = useState("");
  const [form, setForm] = useState<"add" | "edit">();
  const project = projects?.find((item) => item.id === id);

  const reload = useCallback(async () => {
    try {
      setProjects(await api.listProjects());
      setError("");
    } catch (failure) {
      setError((failure as Error).message);
    }
  }, []);

  useEffect(() => void reload(), [reload]);

  // "/" opens the last used project.
  useEffect(() => {
    if (url.pathname !== "/" || !projects?.length) return;
    const last = localStorage.getItem(LAST_PROJECT_KEY);
    const next = projects.find((item) => item.id === last) ?? projects[0]!;
    navigate(`/p/${next.id}`, { replace: true });
  }, [url.pathname, projects]);

  useEffect(() => {
    if (project) localStorage.setItem(LAST_PROJECT_KEY, project.id);
    document.title = project ? `${project.name} · atry-backlog` : "atry-backlog";
  }, [project]);

  useEffect(() => setForm(undefined), [id]);

  const save = async (fields: api.ProjectFields) => {
    const saved =
      form === "edit" && project
        ? await api.editProject(project.id, fields)
        : await api.addProject(fields);
    await reload();
    setForm(undefined);
    navigate(`/p/${saved.id}`);
  };

  const remove = async () => {
    if (!project) return;
    const question = `Remove "${project.name}" from the list? No file is deleted.`;
    if (!window.confirm(question)) return;
    try {
      await api.removeProject(project.id);
      localStorage.removeItem(LAST_PROJECT_KEY);
      // Drop it from the list first, or "/" would open the removed project again.
      flushSync(() => setProjects((list) => list?.filter((item) => item.id !== project.id)));
      navigate("/");
      await reload();
    } catch (failure) {
      setError((failure as Error).message);
    }
  };

  return (
    <>
      <header>
        <strong>atry-backlog</strong>
        {projects && projects.length > 0 && (
          <label className="switcher">
            Project
            <select value={project?.id ?? ""} onChange={(event) => navigate(`/p/${event.target.value}`)}>
              {!project && (
                <option value="" disabled>
                  Choose a project
                </option>
              )}
              {projects.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </select>
          </label>
        )}
        <button type="button" onClick={() => setForm("add")}>
          Add
        </button>
        {project && (
          <>
            <button type="button" onClick={() => setForm("edit")}>
              Edit
            </button>
            <button type="button" onClick={() => void remove()}>
              Remove
            </button>
          </>
        )}
      </header>
      <main>
        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}
        {form && (
          <ProjectForm
            key={form}
            title={form === "add" ? "Add project" : "Edit project"}
            initial={form === "edit" ? project : undefined}
            onSubmit={save}
            onCancel={() => setForm(undefined)}
          />
        )}
        {projects &&
          (project ? (
            <ProjectView key={`${project.id}:${project.path}`} project={project} />
          ) : id ? (
            <p role="alert">No project has the id “{id}”. Choose a project or add one.</p>
          ) : (
            projects.length === 0 && <p>No project yet. Select Add to register a project directory.</p>
          ))}
      </main>
    </>
  );
}
