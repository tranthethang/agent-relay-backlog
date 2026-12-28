import { useEffect, useRef } from "react";
import type { OpenQuestion, Problem } from "../shared/types.ts";

export const formatDate = (ymd: string): string =>
  ymd.replace(/^(\d{4})(\d{2})(\d{2})$/, "$1-$2-$3");

export function Problems({ problems }: { problems: Problem[] }) {
  if (problems.length === 0) return null;
  return (
    <div role="alert" className="error">
      <p>Some files cannot be read:</p>
      <ul>
        {problems.map((problem) => (
          <li key={`${problem.file} ${problem.reason}`}>
            <code>{problem.file}</code>: {problem.reason}
          </li>
        ))}
      </ul>
    </div>
  );
}

export function Status({ error }: { error?: string }) {
  return error ? (
    <p role="alert" className="error">
      {error}
    </p>
  ) : (
    <p>Loading…</p>
  );
}

export function Questions({ open }: { open: OpenQuestion[] }) {
  if (open.length === 0) return null;
  return (
    <>
      <h3>Open questions</h3>
      <ul>
        {open.map((item, index) => (
          <li key={index}>
            {item.q}
            <ul>
              {item.a && <li>a. {item.a}</li>}
              {item.b && <li>b. {item.b}</li>}
              {item.need && <li>Need: {item.need}</li>}
            </ul>
          </li>
        ))}
      </ul>
    </>
  );
}

/** Scroll to the section in the URL once, when the page first has its content. */
export function useAnchor(ready: boolean): void {
  const done = useRef("");
  const hash = location.hash;
  useEffect(() => {
    if (!ready || !hash || done.current === hash) return;
    done.current = hash;
    let id: string;
    try {
      id = decodeURIComponent(hash.slice(1));
    } catch {
      return; // A malformed escape names no section.
    }
    document.getElementById(id)?.scrollIntoView?.();
  }, [ready, hash]);
}
