import type { ReactNode } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import { cn } from "./cn";
import { CodeBlock } from "./code-block";

const SAFE_PROTOCOL = /^(https?:|mailto:)/i;

/**
 * Allow only http(s), mailto, relative paths and in-page anchors. Everything else (javascript:, data:,
 * vbscript:, …) becomes an empty string and the link is rendered as plain text.
 */
export function safeUrl(url: string): string {
  const value = url.trim();
  if (!value) return "";
  // Browsers treat a backslash like "/" and drop tabs/newlines, so "/\\evil.com" would leave the site.
  // eslint-disable-next-line no-control-regex -- rejecting control characters is the point
  if (/[\\\u0000-\u001f]/.test(value)) return "";
  if (value.startsWith("#") || value.startsWith("/") || value.startsWith("./") || value.startsWith("../")) {
    return value.startsWith("//") ? "" : value;
  }
  const colon = value.indexOf(":");
  const slash = value.search(/[/?#]/);
  // No scheme (e.g. "notes/week-1") → relative.
  if (colon === -1 || (slash !== -1 && slash < colon)) return value;
  return SAFE_PROTOCOL.test(value) ? value : "";
}

function isExternal(href: string): boolean {
  return /^https?:/i.test(href);
}

interface HastNode {
  type: string;
  tagName?: string;
  value?: string;
  properties?: Record<string, unknown>;
  children?: HastNode[];
}

function hastText(node: HastNode | undefined): string {
  if (!node) return "";
  if (node.type === "text") return node.value ?? "";
  return (node.children ?? []).map(hastText).join("");
}

type Level = 1 | 2 | 3 | 4 | 5 | 6;
const HEADING_CLASS: Record<Level, string> = {
  1: "text-h2 mt-5",
  2: "text-h3 mt-5",
  3: "text-h4 mt-4",
  4: "text-body font-semibold mt-3",
  5: "text-small font-semibold mt-3",
  6: "text-small font-semibold text-ink-2 mt-3",
};

function heading(level: Level, offset: number) {
  const Tag = `h${Math.min(6, level + offset)}` as "h1" | "h2" | "h3" | "h4" | "h5" | "h6";
  function Heading({ children }: { children?: ReactNode }) {
    return <Tag className={cn("font-display text-ink first:mt-0", HEADING_CLASS[level])}>{children}</Tag>;
  }
  return Heading;
}

function buildComponents(headingOffset: number): Components {
  return {
    h1: heading(1, headingOffset),
    h2: heading(2, headingOffset),
    h3: heading(3, headingOffset),
    h4: heading(4, headingOffset),
    h5: heading(5, headingOffset),
    h6: heading(6, headingOffset),
    p: ({ children }) => <p className="text-pretty">{children}</p>,
    a: ({ href, children }) => {
      if (!href) return <span>{children}</span>;
      const external = isExternal(href);
      return (
        <a
          href={href}
          className="font-medium text-accent-ink underline underline-offset-2 hover:no-underline"
          {...(external ? { target: "_blank", rel: "noopener noreferrer nofollow" } : {})}
        >
          {children}
          {external && <span className="sr-only"> (opens in a new tab)</span>}
        </a>
      );
    },
    ul: ({ children }) => <ul className="grid list-disc gap-1 pl-5 marker:text-ink-3">{children}</ul>,
    ol: ({ children }) => <ol className="grid list-decimal gap-1 pl-5 marker:text-ink-3">{children}</ol>,
    li: ({ children }) => <li className="pl-0.5 [&>ol]:mt-1 [&>ul]:mt-1">{children}</li>,
    blockquote: ({ children }) => (
      <blockquote className="grid gap-2 border-l-[3px] border-line-strong pl-3 text-ink-2">{children}</blockquote>
    ),
    hr: () => <hr className="border-line" />,
    strong: ({ children }) => <strong className="font-semibold text-ink">{children}</strong>,
    code: ({ children }) => (
      <code className="rounded-xs bg-surface-2 px-1 py-px font-mono text-[0.85em] break-words">{children}</code>
    ),
    pre: ({ node }) => {
      const codeEl = (node as HastNode | undefined)?.children?.find((c) => c.type === "element" && c.tagName === "code");
      const cls = codeEl?.properties?.className;
      const classes = Array.isArray(cls) ? cls.map(String) : typeof cls === "string" ? [cls] : [];
      const language = classes.find((c) => c.startsWith("language-"))?.slice("language-".length);
      return <CodeBlock code={hastText(codeEl).replace(/\n$/, "")} language={language} className="my-1" />;
    },
    table: ({ children }) => (
      <div className="max-w-full overflow-x-auto rounded-sm border border-line" tabIndex={0} role="region" aria-label="Table">
        <table className="w-full border-collapse text-small">{children}</table>
      </div>
    ),
    thead: ({ children }) => <thead className="bg-surface-2 text-left">{children}</thead>,
    th: ({ children, style }) => (
      <th style={style} className="border-b border-line px-3 py-2 font-semibold whitespace-nowrap text-ink-2">
        {children}
      </th>
    ),
    td: ({ children, style }) => (
      <td style={style} className="border-b border-line px-3 py-2 align-top [tr:last-child>&]:border-b-0">
        {children}
      </td>
    ),
    img: ({ src, alt }) => {
      const href = typeof src === "string" ? safeUrl(src) : "";
      const label = alt ? `Image: ${alt}` : "Image";
      return href ? (
        <a href={href} target="_blank" rel="noopener noreferrer nofollow" className="text-accent-ink underline underline-offset-2">
          {label}
        </a>
      ) : (
        <span>{label}</span>
      );
    },
    input: ({ checked, type }) =>
      type === "checkbox" ? (
        <input type="checkbox" checked={Boolean(checked)} readOnly disabled className="mr-1.5 align-middle accent-(--accent)" />
      ) : null,
  };
}

const componentCache = new Map<number, Components>();
function componentsFor(offset: number): Components {
  let components = componentCache.get(offset);
  if (!components) {
    components = buildComponents(offset);
    componentCache.set(offset, components);
  }
  return components;
}

export interface MarkdownProps {
  /** Markdown text (AI output, notes). Raw HTML is never rendered. */
  children: string;
  /**
   * How many levels to push headings down. Default 1: "# Title" renders an <h2>, because the page
   * already has its own <h1>.
   */
  headingOffset?: number;
  className?: string;
}

/**
 * Safe Markdown renderer for AI output and user notes: GFM (tables, task lists, strikethrough),
 * no raw HTML, only http(s)/mailto/relative links, external links open in a new tab.
 */
export function Markdown({ children, headingOffset = 1, className }: MarkdownProps) {
  return (
    <div data-slot="markdown" className={cn("grid min-w-0 gap-3 text-body leading-relaxed break-words text-ink", className)}>
      <ReactMarkdown remarkPlugins={[remarkGfm]} skipHtml urlTransform={safeUrl} components={componentsFor(Math.max(0, Math.min(5, Math.round(headingOffset))))}>
        {children}
      </ReactMarkdown>
    </div>
  );
}
