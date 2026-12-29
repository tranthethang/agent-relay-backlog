import { useCallback, useEffect, useState } from "react";
import { flushSync } from "react-dom";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import type { ProjectStatus } from "../shared/types.ts";
import * as api from "./api.ts";
import { Alert } from "./common.tsx";
import { Header } from "./Header.tsx";
import { ProjectForm } from "./ProjectForm.tsx";
import { ProjectView } from "./ProjectView.tsx";
import { navigate, useUrl } from "./router.tsx";

export const LAST_PROJECT_KEY = "atry-backlog:last";

export function App() {
  const url = useUrl();
  const [, id, section] = /^\/p\/([^/]+)(?:\/([^/]+))?/.exec(url.pathname) ?? [];
  const [projects, setProjects] = useState<ProjectStatus[]>();
  const [error, setError] = useState("");
  const [form, setForm] = useState<"add" | "edit">();
  const [removing, setRemoving] = useState(false);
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
    // Each page of a project names the tab.
    else document.title = "atry-backlog";
  }, [project]);

  useEffect(() => {
    setForm(undefined);
    setRemoving(false);
  }, [id]);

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
    setRemoving(false);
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
      <Header
        project={project}
        projects={projects ?? []}
        section={section}
        onAdd={() => setForm("add")}
        onEdit={() => setForm("edit")}
        onRemove={() => setRemoving(true)}
      />
      <main className="mx-auto max-w-7xl px-4 pt-8 pb-24 sm:px-6">
        {error && <Alert className="mb-6">{error}</Alert>}
        {projects &&
          (project ? (
            <ProjectView
              key={`${project.id}:${project.path}`}
              project={project}
              onClosed={() => void reload()}
            />
          ) : id ? (
            <Alert>No project has the id “{id}”. Choose a project or add one.</Alert>
          ) : url.pathname !== "/" ? (
            <Alert>Page not found.</Alert>
          ) : (
            projects.length === 0 && (
              <Empty className="py-28">
                <EmptyHeader>
                  <EmptyTitle className="text-xl font-bold">No project yet</EmptyTitle>
                  <EmptyDescription>
                    Add a directory that holds <code>.agent-relay</code> to read its runs, reviews,
                    and brainstorms.
                  </EmptyDescription>
                </EmptyHeader>
                <Button onClick={() => setForm("add")}>Add project</Button>
              </Empty>
            )
          ))}
      </main>
      {form && (
        <ProjectForm
          key={form}
          title={form === "add" ? "Add project" : "Edit project"}
          initial={form === "edit" ? project : undefined}
          onSubmit={save}
          onCancel={() => setForm(undefined)}
        />
      )}
      <AlertDialog open={removing && project !== undefined} onOpenChange={setRemoving}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remove “{project?.name}” from the list?</AlertDialogTitle>
            <AlertDialogDescription>
              No file is deleted. You can add the project again later.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={() => void remove()}>
              Remove
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
