import type { Review, RunResponse, RunTask } from "../shared/types.ts";
import { formatDate, Problems, Questions, Status, useAnchor } from "./common.tsx";
import { useData } from "./data.ts";
import { Markdown } from "./Markdown.tsx";

function Task({ task }: { task: RunTask }) {
  return (
    <section>
      <h3>
        {task.id}: {task.title} <span className="badge">{task.status || "no status"}</span>
      </h3>
      {task.deps.length > 0 && <p>After: {task.deps.join(", ")}</p>}
      <div id={`10-plan/${task.id}.md`}>
        <Markdown>{task.plan}</Markdown>
      </div>
      <div id={`20-implement/${task.id}.md`} className="report">
        <h4>Report</h4>
        {task.report ? <Markdown>{task.report}</Markdown> : <p>No report yet.</p>}
      </div>
    </section>
  );
}

function ReviewSection({ review }: { review: Review }) {
  const folder = review.kind === "self" ? "30-self-review" : "40-cross-review";
  return (
    <section id={`${folder}/${review.round}.md`}>
      <h3>
        {review.kind === "self" ? "Self-review" : "Cross-review"} {review.round}{" "}
        <span className="badge">
          {[review.tool, review.model].filter(Boolean).join(", ") || "unknown tool"}
        </span>
      </h3>
      {review.findings.length === 0 ? (
        <p>No findings.</p>
      ) : (
        <table>
          <thead>
            <tr>
              <th>Id</th>
              <th>Severity</th>
              <th>Status</th>
              <th>Location</th>
              <th>Evidence</th>
            </tr>
          </thead>
          <tbody>
            {review.findings.map((finding, index) => (
              <tr key={index}>
                <td>{finding.id}</td>
                <td>{finding.severity}</td>
                <td>{finding.status}</td>
                <td>
                  <code>
                    {finding.file}
                    {finding.line !== null && `:${finding.line}`}
                  </code>
                </td>
                <td>{finding.evidence}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {review.unverified.length > 0 && (
        <>
          <h4>Not verified</h4>
          <ul>
            {review.unverified.map((item, index) => (
              <li key={index}>
                {item.id} ({item.status}): {item.claim} {item.evidence}
              </li>
            ))}
          </ul>
        </>
      )}
      <Questions open={review.open} />
      <Markdown>{review.markdown}</Markdown>
    </section>
  );
}

export function RunPage(props: { projectId: string; name: string; version: number }) {
  const path = `/api/projects/${props.projectId}/runs/${props.name}`;
  const { data, error } = useData<RunResponse>(path, props.version);
  useAnchor(data !== undefined);
  if (!data) return <Status error={error} />;
  const { run } = data;
  return (
    <article>
      <h2>{run.title}</h2>
      <p>
        {formatDate(run.ymd)} · <code>{run.name}</code> · stage {run.stage || "unknown"} ·{" "}
        {run.lifecycle || "unknown"}
      </p>
      <Problems problems={run.problems} />
      <div id="10-plan/overview.md">
        <h2>Plan</h2>
        {run.overview ? <Markdown>{run.overview}</Markdown> : <p>No plan yet.</p>}
      </div>
      <h2>Tasks</h2>
      {run.planTasks.length === 0 && <p>No tasks yet.</p>}
      {run.planTasks.map((task) => (
        <Task key={task.id} task={task} />
      ))}
      <h2>Reviews</h2>
      {run.reviews.length === 0 && <p>No reviews yet.</p>}
      {run.reviews.map((review) => (
        <ReviewSection key={`${review.kind}-${review.round}`} review={review} />
      ))}
    </article>
  );
}
