/** A small router on the History API, so that each view has its own URL. */
import { useSyncExternalStore, type ComponentProps, type MouseEvent } from "react";

const listeners = new Set<() => void>();

export function navigate(url: string, options: { replace?: boolean } = {}): void {
  if (options.replace) history.replaceState(null, "", url);
  else history.pushState(null, "", url);
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  window.addEventListener("popstate", listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("popstate", listener);
  };
}

/** The current path and query. */
export function useUrl(): URL {
  const href = useSyncExternalStore(subscribe, () => location.href);
  return new URL(href);
}

type LinkProps = Omit<ComponentProps<"a">, "href" | "onClick"> & { to: string };

export function Link({ to, ...props }: LinkProps) {
  const onClick = (event: MouseEvent) => {
    // Let the browser open a new tab or window.
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey) return;
    event.preventDefault();
    navigate(to);
    window.scrollTo?.(0, 0);
  };
  return <a href={to} onClick={onClick} {...props} />;
}
