/** Markdown from project files. It is untrusted: no raw HTML, and nothing loads by itself. */
import { createContext, memo, useContext, useEffect, useRef, useSyncExternalStore } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import { translation } from "./translation/engine.ts";
import { rehypeTranslate } from "./translation/rehype.ts";

/** The id of the project on the page. The translation cache records it. */
export const TranslationProject = createContext("");

const isExternal = (url: string | undefined): boolean => /^(https?|mailto):/i.test(url ?? "");

function external(href: string | undefined, children: React.ReactNode) {
  // A relative or unsafe link has no target in this app. Show its text only.
  if (!isExternal(href)) return <span>{children}</span>;
  return (
    <a href={href} target="_blank" rel="noreferrer noopener">
      {children}
    </a>
  );
}

const components: Components = {
  a: ({ href, children }) => external(href, children),
  // An image would make a request to another host, so it is a link.
  img: ({ src, alt }) => external(typeof src === "string" ? src : undefined, alt || "image"),
  // The page has the only h1.
  h1: "h2",
  h2: "h3",
  h3: "h4",
  h4: "h5",
  h5: "h6",
};

interface MarkdownProps {
  children: string;
  /** "waiting" is text that can still change. Without a value, the text is never translated. */
  translate?: "ready" | "waiting";
}

export const Markdown = memo(function Markdown({ children, translate }: MarkdownProps) {
  const project = useContext(TranslationProject);
  const on = useSyncExternalStore(
    translation.subscribe,
    () => translate !== undefined && translation.getState().status === "on",
  );
  const active = on && translate === "ready";
  const units = useRef<string[]>([]);
  // The number of translated units. Draw again only when a unit of this text changes.
  useSyncExternalStore(translation.subscribe, () =>
    active ? units.current.filter((unit) => translation.get(unit) !== undefined).length : 0,
  );
  useEffect(() => {
    if (active) return translation.request(project, units.current);
  }, [active, project, children]);

  return (
    <>
      {on && !active && (
        <p className="mb-3 text-xs text-muted-foreground">
          Translated when the stage is completed
        </p>
      )}
      <div className="markdown">
        <ReactMarkdown
          remarkPlugins={[remarkGfm]}
          rehypePlugins={
            active
              ? [
                  [
                    rehypeTranslate,
                    {
                      get: translation.get,
                      onUnits: (found: string[]) => {
                        units.current = found;
                      },
                    },
                  ],
                ]
              : undefined
          }
          components={components}
        >
          {children}
        </ReactMarkdown>
      </div>
    </>
  );
});
