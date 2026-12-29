import { CheckIcon, CopyIcon, TriangleAlertIcon } from "lucide-react";
import { cn } from "cn";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import type { OpenQuestion, Problem } from "../shared/types.ts";
import { isActive } from "./relay.tsx";
import { sentence, splitMatches } from "./text.ts";

export function Alert({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div
      role="alert"
      className={cn(
        "flex gap-2.5 rounded-lg bg-destructive/10 px-3.5 py-3 leading-relaxed text-destructive",
        className,
      )}
    >
      <TriangleAlertIcon aria-hidden="true" className="mt-1 size-4 shrink-0" />
      <div className="min-w-0 wrap-anywhere">{children}</div>
    </div>
  );
}

export function Problems({ problems }: { problems: Problem[] }) {
  if (problems.length === 0) return null;
  return (
    <Alert>
      <p className="font-medium">Some files cannot be read:</p>
      <ul>
        {problems.map((problem) => (
          <li key={`${problem.file} ${problem.reason}`}>
            <code>{problem.file}</code>: {problem.reason}
          </li>
        ))}
      </ul>
    </Alert>
  );
}

/** The state before the data: an error, or a placeholder that appears only on a slow load. */
export function Status({ error }: { error?: string }) {
  if (error) return <Alert>{error}</Alert>;
  return (
    <div role="status" className="animate-in fill-mode-backwards delay-200 fade-in-0">
      <span className="sr-only">Loading…</span>
      <Skeleton className="mb-6 h-7 w-1/3" />
      {Array.from({ length: 8 }, (_, index) => (
        <Skeleton key={index} className="mb-3 h-6 w-full" />
      ))}
    </div>
  );
}

type Tone = "done" | "baton" | "danger" | "muted" | "plain";

const TONES: Record<Tone, string> = {
  done: "bg-done-soft text-done-ink",
  baton: "bg-baton-soft text-baton-ink",
  danger: "bg-destructive/10 text-destructive",
  muted: "bg-muted text-muted-foreground",
  plain: "border-border text-foreground",
};

export function Tag({ tone, children }: { tone: Tone; children: ReactNode }) {
  return (
    <Badge variant="outline" className={cn("border-transparent", TONES[tone])}>
      {children}
    </Badge>
  );
}

export function LifecycleTag({ lifecycle }: { lifecycle: string }) {
  const tone = lifecycle === "closed" ? "done" : isActive({ lifecycle }) ? "baton" : "muted";
  return <Tag tone={tone}>{sentence(lifecycle || "unknown")}</Tag>;
}

const STATUS_TONES: Record<string, Tone> = {
  done: "done",
  fixed: "done",
  verified: "done",
  "in-progress": "baton",
  open: "baton",
  escalated: "danger",
  blocked: "danger",
};

/** The status of a task, a finding, or a claim. */
export function StatusTag({ status }: { status: string }) {
  return (
    <Tag tone={STATUS_TONES[status] ?? "muted"}>
      {sentence(status.replaceAll("-", " ") || "no status")}
    </Tag>
  );
}

/** Local date and time in YYYY-MM-DD HH:MM:SS format. */
export const formatDateTime = (ms: number): string => new Date(ms).toLocaleString("sv-SE");

/** The current time, updated each second while `enabled`. */
export function useNow(enabled: boolean): number {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!enabled) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [enabled]);
  return now;
}

export function CopyButton({ value, label }: { value: string; label: string }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 1500);
    return () => clearTimeout(timer);
  }, [copied]);
  const copy = () => navigator.clipboard?.writeText(value).then(() => setCopied(true), () => {});
  return (
    <Button
      variant="ghost"
      size="icon-xs"
      aria-label={copied ? "Copied" : label}
      title={label}
      onClick={() => void copy()}
    >
      {copied ? <CheckIcon className="text-done" /> : <CopyIcon />}
    </Button>
  );
}

/** A path or name that people paste into a terminal. */
export function Copyable({ value, label }: { value: string; label: string }) {
  return (
    <span className="inline-flex min-w-0 items-center gap-1 text-muted-foreground">
      <code className="min-w-0 text-xs wrap-anywhere">{value}</code>
      <CopyButton value={value} label={label} />
    </span>
  );
}

export function Highlight({ text, query }: { text: string; query: string }) {
  return splitMatches(text, query).map((part, index) =>
    part.match ? <mark key={index}>{part.text}</mark> : part.text,
  );
}

/** Plain text from JSON files. Agents mark code in it with backticks. */
export function Inline({ text }: { text: string }) {
  return text.split(/`([^`]+)`/).map((part, index) =>
    index % 2 === 1 ? (
      <code key={index} className="rounded-sm bg-muted px-1 py-0.5">
        {part}
      </code>
    ) : (
      part
    ),
  );
}

export function Questions({ open }: { open: OpenQuestion[] }) {
  if (open.length === 0) return null;
  return (
    <section className="max-w-[72ch]">
      <h3 className="mb-1 text-base font-semibold">Open questions</h3>
      <ol className="divide-y">
        {open.map((item, index) => (
          <li key={index} className="py-4 text-[0.9375rem] leading-relaxed">
            <p className="font-medium">
              <Inline text={item.q} />
            </p>
            <dl className="mt-2 grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1.5">
              {[
                ["A", item.a],
                ["B", item.b],
                ["Need", item.need],
              ].map(
                ([term, text]) =>
                  text && (
                    <div key={term} className="contents">
                      <dt className="font-medium text-muted-foreground">{term}</dt>
                      <dd>
                        <Inline text={text} />
                      </dd>
                    </div>
                  ),
              )}
            </dl>
          </li>
        ))}
      </ol>
    </section>
  );
}

/**
 * Go to the section in the URL once, when the page first has its content.
 * onTarget runs first, so that the page can open a section that is collapsed.
 */
export function useAnchor(ready: boolean, onTarget?: (id: string) => void): void {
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
    onTarget?.(id);
    document.getElementById(id)?.scrollIntoView?.();
  }, [ready, hash, onTarget]);
}
