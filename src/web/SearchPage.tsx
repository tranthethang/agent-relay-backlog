import type { SearchResponse, SearchResult } from "../shared/types.ts";
import { Status } from "./common.tsx";
import { useData } from "./data.ts";
import { Link } from "./router.tsx";

function target(projectId: string, result: SearchResult): string {
  const folder = result.kind === "run" ? "runs" : "brainstorms";
  const anchor = result.file ? `#${result.file}` : "";
  return `/p/${projectId}/${folder}/${result.name}${anchor}`;
}

export function SearchPage(props: { projectId: string; query: string; version: number }) {
  const path = `/api/projects/${props.projectId}/search?q=${encodeURIComponent(props.query)}`;
  const { data, error } = useData<SearchResponse>(path, props.version);
  if (!data) return <Status error={error} />;
  return (
    <>
      <h2>Search: {props.query}</h2>
      {data.results.length === 0 && <p>No results.</p>}
      {data.truncated && <p>Only the first {data.results.length} results are shown.</p>}
      <ul className="results">
        {data.results.map((result) => (
          <li key={`${result.name}/${result.file}`}>
            <Link to={target(props.projectId, result)}>{result.title}</Link>{" "}
            <code>{result.file || result.kind}</code>
            <div>{result.snippet}</div>
          </li>
        ))}
      </ul>
    </>
  );
}
