import type { RunsResponse, RunSummary } from "../shared/types.ts";
import { formatDate, Problems, Status } from "./common.tsx";
import { useData } from "./data.ts";
import { Link, navigate, useUrl } from "./router.tsx";

function progress(run: RunSummary): string {
  if (run.tasks.length === 0) return "–";
  const count = (status: string) => run.tasks.filter((task) => task.status === status).length;
  const skipped = count("skipped");
  return `${count("done")}/${run.tasks.length}${skipped ? `, ${skipped} skipped` : ""}`;
}

const values = (runs: RunSummary[], key: "lifecycle" | "stage"): string[] =>
  [...new Set(runs.map((run) => run[key]).filter(Boolean))].sort();

export function RunTable({ projectId, version }: { projectId: string; version: number }) {
  const { data, error } = useData<RunsResponse>(`/api/projects/${projectId}/runs`, version);
  // The filters are in the URL, so that Back and reload keep them.
  const url = useUrl();
  const filter = (key: string) => url.searchParams.get(key) ?? "";
  const setFilter = (key: string, value: string) => {
    if (value) url.searchParams.set(key, value);
    else url.searchParams.delete(key);
    navigate(url.pathname + url.search, { replace: true });
  };
  if (!data) return <Status error={error} />;

  const text = filter("q").toLowerCase();
  const runs = data.runs.filter(
    (run) =>
      (!filter("lifecycle") || run.lifecycle === filter("lifecycle")) &&
      (!filter("stage") || run.stage === filter("stage")) &&
      `${run.title} ${run.slug}`.toLowerCase().includes(text),
  );
  const select = (key: "lifecycle" | "stage", label: string) => (
    <label>
      {label}
      <select value={filter(key)} onChange={(event) => setFilter(key, event.target.value)}>
        <option value="">All</option>
        {values(data.runs, key).map((value) => (
          <option key={value}>{value}</option>
        ))}
      </select>
    </label>
  );

  return (
    <>
      <Problems problems={data.problems} />
      <div className="filters">
        {select("lifecycle", "Lifecycle")}
        {select("stage", "Stage")}
        <label>
          Filter by title or slug
          <input value={filter("q")} onChange={(event) => setFilter("q", event.target.value)} />
        </label>
        <span>
          {runs.length} of {data.runs.length} runs
        </span>
      </div>
      {data.runs.length === 0 ? (
        <p>This project has no runs yet.</p>
      ) : (
        <table>
          <thead>
            <tr>
              <th>Date</th>
              <th>Title</th>
              <th>Stage</th>
              <th>Lifecycle</th>
              <th>Tasks done</th>
            </tr>
          </thead>
          <tbody>
            {runs.map((run) => (
              <tr key={run.name}>
                <td className="nowrap">{formatDate(run.ymd)}</td>
                <td>
                  <Link to={`/p/${projectId}/runs/${run.name}`}>{run.title}</Link>
                  {run.problems.map((problem) => (
                    <div key={problem.file} className="error">
                      <code>{problem.file}</code>: {problem.reason}
                    </div>
                  ))}
                </td>
                <td>{run.stage}</td>
                <td>{run.lifecycle}</td>
                <td>{progress(run)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </>
  );
}
