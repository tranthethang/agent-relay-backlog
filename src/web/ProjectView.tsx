import type { FormEvent } from "react";
import type { ProjectStatus } from "../shared/types.ts";
import { BrainstormList, BrainstormPage } from "./Brainstorms.tsx";
import { useChanges } from "./data.ts";
import { RunPage } from "./RunPage.tsx";
import { RunTable } from "./RunTable.tsx";
import { Link, navigate, useUrl } from "./router.tsx";
import { SearchPage } from "./SearchPage.tsx";

export function ProjectView({ project }: { project: ProjectStatus }) {
  if (!project.exists) {
    return (
      <p role="alert" className="error">
        The directory does not exist: <code>{project.path}</code>. Edit or remove the project.
      </p>
    );
  }
  return <ProjectPages project={project} />;
}

function ProjectPages({ project }: { project: ProjectStatus }) {
  const url = useUrl();
  const version = useChanges(project.id);
  const base = `/p/${project.id}`;
  const [, , , section, name] = url.pathname.split("/");
  const query = url.searchParams.get("q") ?? "";

  const onSearch = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const value = String(new FormData(event.currentTarget).get("q") ?? "").trim();
    if (value) navigate(`${base}/search?q=${encodeURIComponent(value)}`);
  };
  const props = { projectId: project.id, version };

  return (
    <>
      <h1>{project.name}</h1>
      <p>
        <code>{project.path}</code>
      </p>
      <nav>
        <Link to={base}>Runs</Link>
        <Link to={`${base}/brainstorms`}>Brainstorms</Link>
        <form role="search" key={url.pathname + url.search} onSubmit={onSearch}>
          <input
            type="search"
            name="q"
            aria-label="Search this project"
            placeholder="Search this project"
            defaultValue={section === "search" ? query : ""}
          />
          <button type="submit">Search</button>
        </form>
      </nav>
      {!section ? (
        <RunTable {...props} />
      ) : section === "runs" && name ? (
        <RunPage key={name} name={name} {...props} />
      ) : section === "brainstorms" ? (
        name ? (
          <BrainstormPage key={name} name={name} {...props} />
        ) : (
          <BrainstormList {...props} />
        )
      ) : section === "search" ? (
        <SearchPage query={query} {...props} />
      ) : (
        <p role="alert">Page not found.</p>
      )}
    </>
  );
}
