import type { ProjectStatus } from "../shared/types.ts";
import { BrainstormList, BrainstormPage } from "./Brainstorms.tsx";
import { Alert, Copyable } from "./common.tsx";
import { useChanges } from "./data.ts";
import { RunPage } from "./RunPage.tsx";
import { RunTable } from "./RunTable.tsx";
import { useUrl } from "./router.tsx";
import { SearchPage } from "./SearchPage.tsx";

export function ProjectView({ project }: { project: ProjectStatus }) {
  if (!project.exists) {
    return (
      <>
        <h1 className="mb-6 text-2xl font-bold">{project.name}</h1>
        <Alert>
          The directory does not exist: <code>{project.path}</code>. Edit or remove the project in the
          project menu.
        </Alert>
      </>
    );
  }
  return <ProjectPages project={project} />;
}

function ProjectPages({ project }: { project: ProjectStatus }) {
  const url = useUrl();
  const version = useChanges(project.id);
  const [, , , section, name] = url.pathname.split("/");
  const props = { projectId: project.id, version };

  if (!section) {
    return (
      <>
        <div className="mb-6">
          <h1 className="text-2xl font-bold">{project.name}</h1>
          <Copyable value={project.path} label="Copy project path" />
        </div>
        <RunTable {...props} />
      </>
    );
  }
  if (section === "runs" && name) return <RunPage key={name} name={name} {...props} />;
  if (section === "brainstorms") {
    return name ? (
      <BrainstormPage key={name} name={name} {...props} />
    ) : (
      <BrainstormList {...props} />
    );
  }
  if (section === "search") {
    return <SearchPage query={url.searchParams.get("q") ?? ""} {...props} />;
  }
  return <Alert>Page not found.</Alert>;
}
