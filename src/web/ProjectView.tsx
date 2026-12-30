import { useState } from "react";
import type { ProjectStatus } from "../shared/types.ts";
import { BrainstormList, BrainstormPage } from "./Brainstorms.tsx";
import { Alert, Copyable } from "./common.tsx";
import { DataCache, useChanges, useTitle } from "./data.ts";
import { TranslationProject } from "./Markdown.tsx";
import { RunPage } from "./RunPage.tsx";
import { RunTable } from "./RunTable.tsx";
import { useUrl } from "./router.tsx";
import { SearchPage } from "./SearchPage.tsx";
import { StatsPage } from "./StatsPage.tsx";

function MissingProject({ project }: { project: ProjectStatus }) {
  useTitle(project.name);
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

export function ProjectView({
  project,
  onClosed,
}: {
  project: ProjectStatus;
  onClosed?: () => void;
}) {
  const [cache] = useState(() => new Map<string, unknown>());
  if (!project.exists) return <MissingProject project={project} />;
  return (
    <DataCache value={cache}>
      <TranslationProject value={project.id}>
        <ProjectPages project={project} onClosed={onClosed} />
      </TranslationProject>
    </DataCache>
  );
}

function ProjectPages({
  project,
  onClosed,
}: {
  project: ProjectStatus;
  onClosed?: () => void;
}) {
  const url = useUrl();
  const version = useChanges(project.id, onClosed);
  const [, , , section, name] = url.pathname.split("/");
  const props = { projectId: project.id, projectName: project.name, version };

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
  if (section === "stats" && !name) return <StatsPage {...props} />;
  if (section === "search") {
    return <SearchPage {...props} />;
  }
  return <Alert>Page not found.</Alert>;
}
