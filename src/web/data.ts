import { useEffect, useState } from "react";
import { request } from "./api.ts";

/**
 * A number that grows each time the project's files change.
 * A reconnect counts as a change, because events can be lost while disconnected.
 */
export function useChanges(projectId: string): number {
  const [version, setVersion] = useState(0);
  useEffect(() => {
    if (typeof EventSource === "undefined") return;
    const source = new EventSource(`/api/projects/${projectId}/events`);
    const bump = () => setVersion((value) => value + 1);
    let lost = false;
    source.addEventListener("changed", bump);
    source.addEventListener("error", () => (lost = true));
    source.addEventListener("open", () => {
      if (lost) bump();
      lost = false;
    });
    return () => source.close();
  }, [projectId]);
  return version;
}

export interface Loaded<T> {
  data?: T;
  error?: string;
}

/**
 * Load a path, and load it again when version changes.
 * The old data stays on screen during a reload, so the scroll position stays.
 */
export function useData<T>(path: string, version: number): Loaded<T> {
  const [state, setState] = useState<Loaded<T> & { path?: string }>({});
  useEffect(() => {
    let stale = false;
    request<T>(path).then(
      (data) => !stale && setState({ path, data }),
      (error: Error) => !stale && setState({ path, error: error.message }),
    );
    return () => {
      stale = true;
    };
  }, [path, version]);
  return state.path === path ? state : {};
}
