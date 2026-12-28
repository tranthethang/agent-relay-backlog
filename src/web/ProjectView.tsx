import type { ProjectStatus } from "../shared/types.ts";

export function ProjectView({ project }: { project: ProjectStatus }) {
  if (!project.exists) {
    return (
      <p role="alert" className="error">
        The directory does not exist: <code>{project.path}</code>. Edit or remove the project.
      </p>
    );
  }
  return (
    <>
      <h1>{project.name}</h1>
      <p>
        <code>{project.path}</code>
      </p>
      {!project.hasAgentRelay && <p>This project has no .agent-relay directory yet.</p>}
    </>
  );
}
