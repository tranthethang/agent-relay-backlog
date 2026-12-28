import { useEffect, useState } from "react";

/** public/theme.js reads the same key before the first paint. */
const KEY = "atry-backlog:theme";
export type Theme = "system" | "light" | "dark";

function read(): Theme {
  const saved = localStorage.getItem(KEY);
  return saved === "light" || saved === "dark" ? saved : "system";
}

export function useTheme(): [Theme, (theme: Theme) => void] {
  const [theme, setTheme] = useState(read);
  useEffect(() => {
    if (theme === "system") localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, theme);
    const system = window.matchMedia?.("(prefers-color-scheme: dark)");
    const apply = () =>
      document.documentElement.classList.toggle(
        "dark",
        theme === "system" ? Boolean(system?.matches) : theme === "dark",
      );
    apply();
    system?.addEventListener("change", apply);
    return () => system?.removeEventListener("change", apply);
  }, [theme]);
  return [theme, setTheme];
}
