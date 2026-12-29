import {
  FileTextIcon,
  FolderIcon,
  LightbulbIcon,
  RouteIcon,
  SearchIcon,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import {
  Command,
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import type {
  BrainstormsResponse,
  ProjectStatus,
  RunsResponse,
  SearchResponse,
  SearchResult,
} from "../shared/types.ts";
import { fold, holds, matchesItem, parseQuery } from "../shared/query.ts";
import { request } from "./api.ts";
import { Highlight } from "./common.tsx";
import { useData } from "./data.ts";
import { navigate } from "./router.tsx";
import { resultUrl, searchPath } from "./SearchPage.tsx";
import { fileLabel, plainSnippet, readableName, readableTitle } from "./text.ts";

const TITLES = 4;
const MATCHES = 6;

interface Props {
  project: ProjectStatus;
  projects: ProjectStatus[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

const EMPTY_MATCHES = { results: [] as SearchResult[], approximate: false };

/** Matches inside files. The last ones stay on screen until the next ones arrive. */
function useFileMatches(
  projectId: string,
  query: string,
): { results: SearchResult[]; approximate: boolean } {
  const [matches, setMatches] = useState(EMPTY_MATCHES);
  useEffect(() => {
    if (query.length < 2) {
      setMatches(EMPTY_MATCHES);
      return;
    }
    let stale = false;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      request<SearchResponse>(searchPath(projectId, query), { signal: controller.signal }).then(
        (data) =>
          !stale &&
          setMatches({
            results: data.results.filter((result) => result.file),
            approximate: data.approximate,
          }),
        (error: Error) => !stale && error.name !== "AbortError" && setMatches(EMPTY_MATCHES),
      );
    }, 150);
    return () => {
      stale = true;
      controller.abort();
      clearTimeout(timer);
    };
  }, [projectId, query]);
  return matches;
}

function Palette({ project, projects, onOpenChange }: Props) {
  const [text, setText] = useState("");
  const query = text.trim();
  const base = `/p/${project.id}`;
  const runs = useData<RunsResponse>(`/api/projects/${project.id}/runs`, 0).data?.runs ?? [];
  const brainstorms =
    useData<BrainstormsResponse>(`/api/projects/${project.id}/brainstorms`, 0).data?.brainstorms ??
    [];
  const list = useRef<HTMLDivElement>(null);
  // A new query starts at its best match.
  useEffect(() => void list.current?.scrollTo?.(0, 0), [query]);
  const { results: files, approximate } = useFileMatches(project.id, query);

  const go = (url: string) => {
    onOpenChange(false);
    navigate(url);
    window.scrollTo?.(0, 0);
  };
  const others = projects.filter(
    (item) => item.id !== project.id && holds(fold(item.name), parseQuery(query)),
  );
  const foundRuns = runs.filter((run) => matchesItem(run, query)).slice(0, TITLES);
  const foundBrainstorms = query ? brainstorms.filter((item) => matchesItem(item, query)).slice(0, TITLES) : [];

  return (
    <Command shouldFilter={false} label="Search">
      <CommandInput
        aria-label="Search this project"
        placeholder={`Search ${project.name}`}
        value={text}
        onValueChange={setText}
      />
      <CommandList ref={list} className="mt-1 max-h-[min(30rem,65dvh)]">
        <CommandEmpty>Nothing found.</CommandEmpty>
        {foundRuns.length > 0 && (
          <CommandGroup heading={query ? "Runs" : "Latest runs"}>
            {foundRuns.map((run) => (
              <CommandItem
                key={run.name}
                value={`run ${run.name}`}
                onSelect={() => go(`${base}/runs/${run.name}`)}
              >
                <RouteIcon />
                <span className="min-w-0 truncate">
                  <Highlight text={run.title} query={query} />
                </span>
              </CommandItem>
            ))}
          </CommandGroup>
        )}
        {foundBrainstorms.length > 0 && (
          <CommandGroup heading="Brainstorms">
            {foundBrainstorms.map((item) => (
              <CommandItem
                key={item.name}
                value={`brainstorm ${item.name}`}
                onSelect={() => go(`${base}/brainstorms/${item.name}`)}
              >
                <LightbulbIcon />
                <span className="min-w-0 truncate">
                  <Highlight text={readableTitle(item)} query={query} />
                </span>
              </CommandItem>
            ))}
          </CommandGroup>
        )}
        {query && files.length > 0 && (
          <CommandGroup heading={approximate ? "Similar words in files" : "In files"}>
            {files.slice(0, MATCHES).map((result) => (
              <CommandItem
                key={`${result.name}/${result.file}`}
                value={`file ${result.name}/${result.file}`}
                onSelect={() => go(resultUrl(project.id, result))}
                className="items-start"
              >
                <FileTextIcon className="mt-0.5" />
                <span className="min-w-0">
                  <span className="block truncate">
                    {readableName(result)}
                    <span className="text-muted-foreground">, {fileLabel(result.file)}</span>
                  </span>
                  <span className="block truncate text-xs text-muted-foreground">
                    <Highlight
                      text={plainSnippet(result.snippet)}
                      query={result.words?.length ? result.words.join(" ") : query}
                    />
                  </span>
                </span>
              </CommandItem>
            ))}
          </CommandGroup>
        )}
        {query && (
          <CommandGroup>
            <CommandItem
              value="search all"
              onSelect={() => go(`${base}/search?q=${encodeURIComponent(query)}`)}
            >
              <SearchIcon />
              <span className="min-w-0 truncate">Show all results for “{query}”</span>
            </CommandItem>
          </CommandGroup>
        )}
        {others.length > 0 && (
          <CommandGroup heading="Switch project">
            {others.map((item) => (
              <CommandItem key={item.id} value={`project ${item.id}`} onSelect={() => go(`/p/${item.id}`)}>
                <FolderIcon />
                <span className="min-w-0 truncate">{item.name}</span>
              </CommandItem>
            ))}
          </CommandGroup>
        )}
      </CommandList>
    </Command>
  );
}

export function CommandPalette(props: Props) {
  return (
    <CommandDialog
      open={props.open}
      onOpenChange={props.onOpenChange}
      title="Search"
      description="Find a run, a brainstorm, or a text in this project."
      className="top-[12vh] sm:max-w-xl"
    >
      <Palette {...props} />
    </CommandDialog>
  );
}
