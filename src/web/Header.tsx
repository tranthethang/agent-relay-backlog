import {
  ChevronsUpDownIcon,
  MonitorIcon,
  MoonIcon,
  PencilIcon,
  PlusIcon,
  SearchIcon,
  SunIcon,
  Trash2Icon,
} from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { ProjectStatus } from "../shared/types.ts";
import { CommandPalette } from "./CommandPalette.tsx";
import { Link, navigate } from "./router.tsx";
import { useTheme, type Theme } from "./theme.ts";
import { TranslationMenu } from "./TranslationMenu.tsx";

const IS_MAC = /Mac|iPhone|iPad/.test(navigator.platform);

function Mark() {
  return (
    <svg viewBox="0 0 22 14" aria-hidden="true" className="h-3.5 w-5.5 shrink-0">
      <g transform="skewX(-12)">
        <rect x="3" width="5" height="14" className="fill-done" />
        <rect x="10" width="5" height="14" className="fill-done" />
        <rect x="17" width="5" height="14" className="fill-baton" />
      </g>
    </svg>
  );
}

interface ProjectMenuProps {
  project?: ProjectStatus;
  projects: ProjectStatus[];
  onAdd: () => void;
  onEdit: () => void;
  onRemove: () => void;
}

function ProjectMenu({ project, projects, onAdd, onEdit, onRemove }: ProjectMenuProps) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={<Button variant="outline" className="min-w-0 shrink justify-between" />}
        aria-label={`Project: ${project?.name ?? "none"}`}
      >
        <span className="truncate">{project?.name ?? "Choose a project"}</span>
        <ChevronsUpDownIcon className="text-muted-foreground" />
      </DropdownMenuTrigger>
      <DropdownMenuContent className="w-72 max-w-[calc(100vw-2rem)]">
        <DropdownMenuGroup>
          <DropdownMenuLabel>Projects</DropdownMenuLabel>
          <DropdownMenuRadioGroup
            value={project?.id ?? ""}
            onValueChange={(id) => navigate(`/p/${id}`)}
          >
            {projects.map((item) => (
              <DropdownMenuRadioItem key={item.id} value={item.id} closeOnClick className="py-1.5">
                <span className="min-w-0">
                  <span className="block truncate">{item.name}</span>
                  {(!item.exists || !item.hasAgentRelay) && (
                    <span className="block text-xs text-muted-foreground">
                      {item.exists ? "No .agent-relay directory" : "Directory not found"}
                    </span>
                  )}
                </span>
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuItem className="py-1.5" onClick={onAdd}>
          <PlusIcon /> Add project
        </DropdownMenuItem>
        {project && (
          <>
            <DropdownMenuItem className="py-1.5" onClick={onEdit}>
              <PencilIcon /> Edit project
            </DropdownMenuItem>
            <DropdownMenuItem className="py-1.5" variant="destructive" onClick={onRemove}>
              <Trash2Icon /> Remove from list
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function ThemeMenu() {
  const [theme, setTheme] = useTheme();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button variant="ghost" size="icon" />} aria-label="Theme">
        <SunIcon className="dark:hidden" />
        <MoonIcon className="hidden dark:block" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-36">
        <DropdownMenuRadioGroup value={theme} onValueChange={(value) => setTheme(value as Theme)}>
          <DropdownMenuRadioItem value="system" closeOnClick>
            <MonitorIcon /> System
          </DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="light" closeOnClick>
            <SunIcon /> Light
          </DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="dark" closeOnClick>
            <MoonIcon /> Dark
          </DropdownMenuRadioItem>
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function Header({ section, ...props }: ProjectMenuProps & { section?: string }) {
  const { project, projects } = props;
  const usable = project?.exists ? project : undefined;
  const [searching, setSearching] = useState(false);

  useEffect(() => {
    if (!usable) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() !== "k" || !(event.metaKey || event.ctrlKey)) return;
      event.preventDefault();
      setSearching((value) => !value);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [usable]);

  const base = `/p/${project?.id}`;
  const tab = (to: string, label: string, current: boolean) => (
    <Link
      to={to}
      aria-current={current ? "page" : undefined}
      className="flex h-8 items-center rounded-lg px-3 font-medium text-muted-foreground hover:text-foreground aria-[current]:bg-secondary aria-[current]:text-foreground"
    >
      {label}
    </Link>
  );
  return (
    <header className="sticky top-0 z-30 border-b bg-card">
      <div className="mx-auto flex min-h-(--header) max-w-7xl flex-wrap items-center gap-x-3 gap-y-2 px-4 py-2.5 sm:flex-nowrap sm:px-6 sm:py-0">
        <Link to="/" className="flex h-8 items-center gap-2 font-bold whitespace-nowrap max-sm:min-w-6">
          <Mark />
          <span className="max-sm:sr-only">atry-backlog</span>
        </Link>
        {projects.length > 0 && <ProjectMenu {...props} />}
        {usable && (
          <nav aria-label="Project" className="flex gap-1 max-sm:order-last max-sm:w-full">
            {tab(base, "Runs", section === undefined || section === "runs")}
            {tab(`${base}/brainstorms`, "Brainstorms", section === "brainstorms")}
            {tab(`${base}/stats`, "Stats", section === "stats")}
          </nav>
        )}
        <div className="ml-auto flex items-center gap-1.5">
          {usable && (
            <Button
              variant="outline"
              aria-keyshortcuts={IS_MAC ? "Meta+K" : "Control+K"}
              className="justify-start font-normal text-muted-foreground max-md:size-8 max-md:justify-center max-md:p-0 md:w-56"
              onClick={() => setSearching(true)}
            >
              <SearchIcon />
              <span className="max-md:sr-only">
                Search <span className="sr-only">this project</span>
              </span>
              <kbd aria-hidden="true" className="ml-auto font-sans text-xs max-md:hidden">
                {IS_MAC ? "⌘K" : "Ctrl K"}
              </kbd>
            </Button>
          )}
          <TranslationMenu />
          <ThemeMenu />
        </div>
      </div>
      {usable && (
        <CommandPalette
          project={usable}
          projects={projects}
          open={searching}
          onOpenChange={setSearching}
        />
      )}
    </header>
  );
}
