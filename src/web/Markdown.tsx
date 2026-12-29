/** Markdown from project files. It is untrusted: no raw HTML, and nothing loads by itself. */
import { memo } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";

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

export const Markdown = memo(function Markdown({ children }: { children: string }) {
  return (
    <div className="markdown">
      <ReactMarkdown remarkPlugins={[remarkGfm]} components={components}>
        {children}
      </ReactMarkdown>
    </div>
  );
});
