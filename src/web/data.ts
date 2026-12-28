import { createContext, useContext, useEffect, useState } from "react";
import { request } from "./api.ts";

/**
 * A number that grows each time the project's files change.
 * A reconnect counts as a change, because events can be lost while disconnected.
 * A hidden tab disconnects. A browser allows six connections to one host over HTTP/1.1,
 * so open streams in hidden tabs would block every other request.
 */
export function useChanges(projectId: string): number {
  const [version, setVersion] = useState(0);
  useEffect(() => {
    if (typeof EventSource === "undefined") return;
    let source: EventSource | undefined;
    const bump = () => setVersion((value) => value + 1);
    let lost = false;
    const update = () => {
      if (document.visibilityState === "hidden") {
        source?.close();
        source = undefined;
        lost = true;
        return;
      }
      if (source) return;
      source = new EventSource(`/api/projects/${projectId}/events`);
      source.addEventListener("changed", bump);
      source.addEventListener("error", () => (lost = true));
      source.addEventListener("open", () => {
        if (lost) bump();
        lost = false;
      });
    };
    update();
    document.addEventListener("visibilitychange", update);
    return () => {
      document.removeEventListener("visibilitychange", update);
      source?.close();
    };
  }, [projectId]);
  return version;
}

/** What every page of a project gets. */
export interface PageProps {
  projectId: string;
  projectName: string;
  /** See useChanges. */
  version: number;
}

/** Name the tab after the page, so that tabs of one project can be told apart. */
export function useTitle(...parts: (string | undefined)[]): void {
  const title = [...parts, "atry-backlog"].filter(Boolean).join(" | ");
  useEffect(() => {
    document.title = title;
  }, [title]);
}

export interface Loaded<T> {
  data?: T;
  error?: string;
  /** True while loading a new path that is not yet in the cache. */
  loading?: boolean;
}

const CACHE_SIZE = 30;

/**
 * The last answers of one project. A page that opens again shows its last answer at once and then
 * loads, so that the browser can go back to the old scroll position.
 */
export const DataCache = createContext<Map<string, unknown> | undefined>(undefined);

/**
 * Load a path, and load it again when version changes.
 * The old data stays on screen during a reload (even if the reload fails), so the scroll position stays.
 * With keep, the data of the last path also stays until the new data arrives.
 */
export function useData<T>(path: string | undefined, version: number, keep = false): Loaded<T> {
  const cache = useContext(DataCache);
  const [state, setState] = useState<Loaded<T> & { path?: string }>({});
  useEffect(() => {
    if (!path) return;
    let stale = false;
    const controller = new AbortController();
    request<T>(path, { signal: controller.signal }).then(
      (data) => {
        if (stale) return;
        cache?.delete(path);
        cache?.set(path, data);
        if (cache && cache.size > CACHE_SIZE) cache.delete(cache.keys().next().value!);
        setState({ path, data });
      },
      (error: Error) => {
        if (stale || error.name === "AbortError") return;
        setState((prev) => ({
          path,
          data: prev.path === path ? prev.data : (cache?.get(path) as T | undefined),
          error: error.message,
        }));
      },
    );
    return () => {
      stale = true;
      controller.abort();
    };
  }, [path, version, cache]);
  if (!path) return {};
  if (state.path === path) return { data: state.data, error: state.error, loading: false };
  const cached = cache?.get(path) as T | undefined;
  if (cached !== undefined) return { data: cached, loading: false };
  return keep ? { data: state.data, loading: true } : { loading: true };
}
