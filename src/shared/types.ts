export interface Project {
  id: string;
  name: string;
  path: string;
}

export interface ProjectStatus extends Project {
  /** The project directory exists. */
  exists: boolean;
  /** The project has an .agent-relay directory. */
  hasAgentRelay: boolean;
}

export interface ProjectsResponse {
  projects: ProjectStatus[];
}

export interface ProjectResponse {
  project: ProjectStatus;
}

export interface ErrorResponse {
  error: string;
}
