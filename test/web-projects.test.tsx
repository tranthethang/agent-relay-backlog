// @vitest-environment jsdom
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ProjectStatus } from "../src/shared/types.ts";
import "./web-dom.ts";
import { App } from "../src/web/App.tsx";

const status = (id: string, extra: Partial<ProjectStatus> = {}): ProjectStatus => ({
  id,
  name: id,
  path: `/work/${id}`,
  exists: true,
  hasAgentRelay: true,
  ...extra,
});

let projects: ProjectStatus[];

async function fakeFetch(url: string, init: RequestInit = {}): Promise<Response> {
  const id = url.split("/")[3];
  // The project page loads its runs. These tests have none.
  if (url.split("/")[4] === "runs") return Response.json({ runs: [], problems: [] });
  const body = init.body ? JSON.parse(init.body as string) : undefined;
  if (init.method === "POST" || init.method === "PATCH") {
    if (!body.path.startsWith("/")) {
      return Response.json({ error: "Path must be absolute" }, { status: 400 });
    }
    const project = status(id ?? body.name.toLowerCase(), body);
    projects = id ? projects.map((item) => (item.id === id ? project : item)) : [...projects, project];
    return Response.json({ project });
  }
  if (init.method === "DELETE") {
    projects = projects.filter((item) => item.id !== id);
    return new Response(null, { status: 204 });
  }
  return Response.json({ projects });
}

beforeEach(() => {
  projects = [status("alpha"), status("beta")];
  vi.stubGlobal("fetch", fakeFetch);
  localStorage.clear();
  history.replaceState(null, "", "/");
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const heading = (name: string) => screen.findByRole("heading", { level: 1, name });
const user = userEvent.setup();
const openMenu = async () => user.click(await screen.findByRole("button", { name: /^Project: / }));
const choose = async (name: string, role = "menuitem") => {
  await openMenu();
  await user.click(await screen.findByRole(role, { name }));
};

describe("project management", () => {
  it("opens the last used project from /", async () => {
    localStorage.setItem("atry-backlog:last", "beta");
    render(<App />);
    await heading("beta");
    expect(location.pathname).toBe("/p/beta");
  });

  it("shows the project from the URL and switches", async () => {
    history.replaceState(null, "", "/p/beta");
    render(<App />);
    await heading("beta");
    await choose("alpha", "menuitemradio");
    await heading("alpha");
    expect(location.pathname).toBe("/p/alpha");
  });

  it("adds with the keyboard and shows the server's error", async () => {
    projects = [];
    render(<App />);
    await screen.findByText(/No project yet/);
    await user.click(screen.getByRole("button", { name: "Add project" }));
    await waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText("Name")));
    await user.keyboard("Gamma");
    await user.tab();
    await user.keyboard("relative{Enter}");
    expect((await screen.findByRole("alert")).textContent).toBe("Path must be absolute");
    await user.clear(screen.getByLabelText("Absolute path"));
    await user.type(screen.getByLabelText("Absolute path"), "/work/gamma{Enter}");
    await heading("Gamma");
    expect(location.pathname).toBe("/p/gamma");
  });

  it("edits a project", async () => {
    history.replaceState(null, "", "/p/alpha");
    render(<App />);
    await heading("alpha");
    await choose("Edit project");
    const form = within(await screen.findByRole("form", { name: "Edit project" }));
    await user.clear(form.getByLabelText("Name"));
    await user.type(form.getByLabelText("Name"), "Renamed{Enter}");
    await heading("Renamed");
    expect(location.pathname).toBe("/p/alpha");
  });

  it("removes only after confirmation", async () => {
    history.replaceState(null, "", "/p/alpha");
    render(<App />);
    await heading("alpha");
    await choose("Remove from list");
    expect((await screen.findByRole("alertdialog")).textContent).toContain("No file is deleted");
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(projects).toHaveLength(2);
    await choose("Remove from list");
    await user.click(await screen.findByRole("button", { name: "Remove" }));
    await heading("beta");
    await waitFor(() => expect(projects.map((item) => item.id)).toEqual(["beta"]));
  });

  it("says when the id is unknown, and keeps the switcher", async () => {
    history.replaceState(null, "", "/p/none");
    render(<App />);
    expect((await screen.findByRole("alert")).textContent).toContain("none");
    expect(screen.getByRole("button", { name: "Project: none" })).toBeTruthy();
  });

  it("shows a missing directory with edit and remove", async () => {
    projects = [status("gone", { exists: false })];
    history.replaceState(null, "", "/p/gone");
    render(<App />);
    expect((await screen.findByRole("alert")).textContent).toContain("does not exist");
    await openMenu();
    expect(await screen.findByRole("menuitem", { name: "Edit project" })).toBeTruthy();
    expect(screen.getByRole("menuitem", { name: "Remove from list" })).toBeTruthy();
  });
});
