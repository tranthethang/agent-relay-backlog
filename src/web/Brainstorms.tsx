import type { BrainstormResponse, BrainstormsResponse } from "../shared/types.ts";
import { formatDate, Problems, Questions, Status, useAnchor } from "./common.tsx";
import { useData } from "./data.ts";
import { Markdown } from "./Markdown.tsx";
import { Link } from "./router.tsx";

export function BrainstormList({ projectId, version }: { projectId: string; version: number }) {
  const path = `/api/projects/${projectId}/brainstorms`;
  const { data, error } = useData<BrainstormsResponse>(path, version);
  if (!data) return <Status error={error} />;
  return (
    <>
      <h2>Brainstorms</h2>
      <Problems problems={data.problems} />
      {data.brainstorms.length === 0 && <p>This project has no brainstorms yet.</p>}
      <ul>
        {data.brainstorms.map((item) => (
          <li key={item.name}>
            {formatDate(item.ymd)}{" "}
            <Link to={`/p/${projectId}/brainstorms/${item.name}`}>{item.title}</Link>
            <Problems problems={item.problems} />
          </li>
        ))}
      </ul>
    </>
  );
}

export function BrainstormPage(props: { projectId: string; name: string; version: number }) {
  const path = `/api/projects/${props.projectId}/brainstorms/${props.name}`;
  const { data, error } = useData<BrainstormResponse>(path, props.version);
  useAnchor(data !== undefined);
  if (!data) return <Status error={error} />;
  const { brainstorm } = data;
  return (
    <article>
      <p>
        {formatDate(brainstorm.ymd)} · <code>{brainstorm.name}</code>
      </p>
      <Problems problems={brainstorm.problems} />
      <div id="notes.md">
        <Markdown>{brainstorm.notes}</Markdown>
      </div>
      <Questions open={brainstorm.open} />
    </article>
  );
}
