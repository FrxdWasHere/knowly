import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import rehypeKatex from "rehype-katex";
import {
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
} from "react";
import type { ExamTheme } from "@/lib/exam-print";
import {
  createReadingHighlightAnchor,
  locateReadingHighlight,
  normalizeReadingText,
  type ReadingHighlightAnchor,
} from "@/lib/reading-highlights";
import type { ReadingHighlight } from "@/lib/types";
import { documentThemeStyle, getDocumentThemeDesign } from "@/lib/document-themes";
import { useAppliedDark } from "@/hooks/use-applied-dark";
import { alphaCssColor } from "@/lib/chromium109-color-mix";
import { cn } from "@/lib/utils";
import { safeColor } from "@/lib/safe-url";

interface MdastNode {
  type: string;
  value?: string;
  children?: MdastNode[];
}

const NO_BREAK_PARENTS = new Set(["code", "inlineCode", "math", "inlineMath", "html"]);

// Only block-level parents get stray edge breaks trimmed. Inline
// containers (link, strong, emphasis, ...) keep their edge whitespace:
// "Read[ **this** ](/guide)now" must stay "Read this now", not collapse
// to "Readthisnow" when the spaces around the formatted content go.
const BLOCK_PARENTS = new Set([
  "root",
  "paragraph",
  "heading",
  "blockquote",
  "listItem",
  "tableCell",
  "footnoteDefinition",
]);

/**
 * Single newlines in lesson prose are intentional line breaks (the prompt
 * presets tell the LLM to write them), but CommonMark collapses them to
 * spaces. Convert them to mdast `break` nodes — the remark-breaks
 * behaviour, without a new dependency. Code, inline code, maths and raw
 * HTML keep their literal newlines; paragraph breaks (blank lines) are
 * already separate paragraphs and untouched.
 */
export function remarkLineBreaks() {
  return (tree: MdastNode) => {
    const visit = (node: MdastNode) => {
      if (!node.children || NO_BREAK_PARENTS.has(node.type)) return;
      node.children = node.children.flatMap((child) => {
        if (
          child.type === "text" &&
          typeof child.value === "string" &&
          child.value.includes("\n")
        ) {
          const parts = child.value.split("\n");
          const output: MdastNode[] = [];
          parts.forEach((part, index) => {
            if (index > 0) output.push({ type: "break" });
            if (part) output.push({ type: "text", value: part });
          });
          return output;
        }
        visit(child);
        return [child];
      });
      // A text node that starts/ends with a newline (e.g. "\nhello\n"
      // from an LLM block) would otherwise emit stray leading/trailing
      // <br> — blank space the author never asked for. Trim breaks (and
      // whitespace-only text) at the edges of each parent.
      if (BLOCK_PARENTS.has(node.type)) {
        const isStrayEdge = (child: MdastNode) =>
          child.type === "break" ||
          (child.type === "text" &&
            (child.value ?? "").includes("\n") &&
            !(child.value ?? "").trim());
        while (node.children.length && isStrayEdge(node.children[0]!)) node.children.shift();
        while (node.children.length && isStrayEdge(node.children[node.children.length - 1]!))
          node.children.pop();
      }
    };
    visit(tree);
  };
}

/**
 * URL allowlist for markdown href/src.
 *
 * Links: https, mailto, tel, in-document anchors and same-site relative
 * paths only — plain http is dropped (downgrade / mixed content), and any
 * backslash is rejected outright: browsers normalise "/\\evil.example"
 * and "\\/evil.example" to protocol-relative URLs, so a leading-slash
 * check alone is bypassable.
 *
 * Images: external images are blocked entirely (tracking pixels, IP/UA
 * leakage to whoever authored the imported course). Only same-site
 * relative paths, blob: and raster data: images (the app's own embedded
 * uploads) may load.
 *
 * Blocked URLs return "" and the link/image components below render a
 * span / nothing instead of href=""/src="".
 */
export function markdownUrlTransform(url: string, key?: string): string {
  const trimmed = url.trim();
  // Character-code check, not a control-character regex (no-control-regex).
  const hasForbiddenChar = [...trimmed].some((char) => {
    const code = char.codePointAt(0) ?? 0;
    return char === "\\" || /\s/.test(char) || code <= 0x1f || code === 0x7f;
  });
  // The markdown parser percent-encodes a backslash before this transform
  // sees it ("/\\evil.example" arrives as "/%5Cevil.example"), so the
  // literal check above never fires on that path. Reject the encoded form
  // of backslash and control characters too.
  const hasEncodedForbidden = /%(?:5c|0[0-9a-f]|1[0-9a-f]|7f)/i.test(trimmed);
  if (!trimmed || hasForbiddenChar || hasEncodedForbidden) return "";
  // Relative references: rooted (/x), explicit (./x, ../x), query-only
  // (?page=2) and bare (guide.md, images/cell.png — what authors wrote
  // before this allowlist existed). Anything scheme-shaped that is not
  // explicitly allowed below is rejected, as is protocol-relative //.
  const hasScheme = /^[a-z][a-z0-9+.-]*:/i.test(trimmed);
  const relative = !hasScheme && !trimmed.startsWith("//") && !trimmed.startsWith("#");
  if (key === "src") {
    if (relative) return trimmed;
    if (/^blob:/i.test(trimmed)) return trimmed;
    if (/^data:image\/(?:png|jpe?g|gif|webp|avif)[;,]/i.test(trimmed)) return trimmed;
    return "";
  }
  if (/^(?:https:|mailto:|tel:)/i.test(trimmed)) return trimmed;
  if (trimmed.startsWith("#") || relative) return trimmed;
  return "";
}

/**
 * Markdown images that will actually render (allowlist applied), with
 * their alt text. Print preload and the print-parity inventory use this
 * so a blocked external image is never waited on or counted present
 * just because its alt text survives as prose.
 */
export function markdownImages(markdown: string): Array<{ alt: string; url: string }> {
  const images: Array<{ alt: string; url: string }> = [];
  for (const match of markdown.matchAll(
    /!\[([^\]]*)\]\(\s*<?([^)\s>]+)>?(?:\s+["'][^"']*["'])?\s*\)/g,
  )) {
    const url = markdownUrlTransform(match[2] ?? "", "src");
    if (url) images.push({ alt: (match[1] ?? "").trim(), url });
  }
  return images;
}

export function markdownImageUrls(markdown: string): string[] {
  return markdownImages(markdown).map((image) => image.url);
}

/**
 * Shared link/image rendering for screen and print markdown, so the
 * allowlist above cannot be bypassed by a renderer that forgets it.
 * Blocked links degrade to plain text; blocked images to their alt text
 * (or nothing) — never an empty href/src the browser would resolve
 * against the current page.
 */
export function MarkdownLink({ href, children }: { href?: string; children?: ReactNode }) {
  if (!href) return <>{children}</>;
  // Only https leaves the app: mailto/tel hand off to another app and
  // must not spawn a blank tab first.
  if (/^https:/i.test(href)) {
    return (
      <a href={href} target="_blank" rel="noreferrer noopener">
        {children}
        <span className="sr-only" data-markdown-announcement>
          {" "}
          (opens in new tab)
        </span>
      </a>
    );
  }
  return <a href={href}>{children}</a>;
}

export function MarkdownImage({
  src,
  alt,
  eager = false,
}: {
  src?: string;
  alt?: string;
  /** Paper/print rendering: load now, not when scrolled into view, so
   * pagination measurement and the print dialog see the real image. */
  eager?: boolean;
}) {
  if (!src) return alt ? <>{alt}</> : null;
  return (
    <img
      src={src}
      alt={alt ?? ""}
      loading={eager ? "eager" : "lazy"}
      decoding="async"
      referrerPolicy="no-referrer"
    />
  );
}

const REMARK_PLUGINS = [remarkGfm, remarkMath, remarkLineBreaks];
const EMPTY_HIGHLIGHTS: ReadingHighlight[] = [];
const EMPTY_SUGGESTED: string[] = [];

/**
 * ModuleMarkdownText — shared typesetting for module bodies.
 *
 * variant "screen": themed rendering for editors and viewers.
 * variant "paper":  measured print flow; ink colors get neutralised by the
 *                   module print stylesheet, while tinted backgrounds and the
 *                   accent (as background/border color) stay colorful.
 */

const sharedClass = cn(
  "text-[0.98em] leading-[calc(1.72*var(--paper-gap,1))]",
  // paragraphs — comfortable measure, no orphaned first/last margins
  "[&_p]:my-[calc(0.55em*var(--paper-gap,1))] [&_p]:text-pretty [&_p:first-child]:mt-0 [&_p:last-child]:mb-0",
  // headings — tight leading, restrained tracking, generous air above
  "[&_h1]:mt-[calc(1.75rem*var(--paper-gap,1))] [&_h1]:mb-[calc(0.75rem*var(--paper-gap,1))] [&_h1]:pb-1.5 [&_h1]:text-[1.32em] [&_h1]:font-bold [&_h1]:leading-[1.25] [&_h1]:tracking-tight [&_h1]:border-b-2 [&_h1]:border-[color:var(--md-accent)]",
  "[&_h2]:relative [&_h2]:mt-[calc(1.5rem*var(--paper-gap,1))] [&_h2]:mb-[calc(0.625rem*var(--paper-gap,1))] [&_h2]:pl-[1.05em] [&_h2]:text-[1.16em] [&_h2]:font-bold [&_h2]:leading-snug [&_h2]:tracking-tight",
  "[&_h2]:before:absolute [&_h2]:before:left-0 [&_h2]:before:top-[0.3em] [&_h2]:before:size-[0.4em] [&_h2]:before:rotate-45 [&_h2]:before:rounded-[0.1em] [&_h2]:before:content-[''] [&_h2]:before:bg-[color:var(--md-accent)]",
  "[&_h3]:mt-[calc(1rem*var(--paper-gap,1))] [&_h3]:mb-[calc(0.5rem*var(--paper-gap,1))] [&_h3]:text-[1.03em] [&_h3]:font-semibold [&_h3]:tracking-[0.01em]",
  "[&_h4]:mt-[calc(0.75rem*var(--paper-gap,1))] [&_h4]:mb-[calc(0.25rem*var(--paper-gap,1))] [&_h4]:text-[0.95em] [&_h4]:font-semibold [&_h4]:uppercase [&_h4]:tracking-[0.06em] [&_h4]:text-[color:var(--document-ink-85)]",
  "[&_h5]:mt-[calc(0.75rem*var(--paper-gap,1))] [&_h5]:mb-[calc(0.25rem*var(--paper-gap,1))] [&_h5]:font-semibold",
  // links & emphasis
  "[&_a]:font-medium [&_a]:underline [&_a]:underline-offset-[0.2em] [&_a]:decoration-dotted [&_a]:decoration-[color:var(--md-accent)]",
  "[&_strong]:font-semibold [&_em]:italic",
  // lists — real indent (lists only), spaced items, accent markers
  "[&_ul]:my-[calc(0.55em*var(--paper-gap,1))] [&_ol]:my-[calc(0.55em*var(--paper-gap,1))] [&_ul]:pl-[1.9em] [&_ol]:pl-[1.9em]",
  "[&_ul>li]:list-disc [&_ul>li]:marker:text-[color:var(--md-accent)] [&_ul>li]:marker:text-[0.75em]",
  "[&_ol>li]:list-decimal [&_ol>li]:marker:font-semibold [&_ol>li]:marker:text-[color:var(--md-accent)]",
  "[&_li]:my-[calc(0.3em*var(--paper-gap,1))] [&_li]:text-pretty [&_li>p]:my-[calc(0.2em*var(--paper-gap,1))]",
  // nested lists double the indent via the root padding + their own hanging markers
  "[&_li>ul]:mt-[calc(0.25em*var(--paper-gap,1))] [&_li>ol]:mt-[calc(0.25em*var(--paper-gap,1))]",
  // task lists (GFM)
  "[&_li.task-list-item]:list-none [&_li.task-list-item]:pl-0 [&_input[type=checkbox]]:mr-1.5 [&_input[type=checkbox]]:translate-y-[0.15em]",
  // blockquote — accent bar, slightly smaller, calm color
  "[&_blockquote]:my-[calc(0.7em*var(--paper-gap,1))] [&_blockquote]:border-l-[3px] [&_blockquote]:border-[color:var(--md-accent)] [&_blockquote]:pl-4 [&_blockquote]:italic [&_blockquote]:text-[0.95em]",
  "[&_blockquote>*:first-child]:mt-0 [&_blockquote>*:last-child]:mb-0",
  // inline code — tinted from the document ink, never the app --muted:
  // on a dark document page (terminal, neon) the app muted token would
  // paint a near-white chip behind dark-page text.
  "[&_code:not(pre code)]:rounded-[0.3em] [&_code:not(pre code)]:bg-[color:var(--document-ink-8)] [&_code:not(pre code)]:px-[0.35em] [&_code:not(pre code)]:py-[0.12em] [&_code:not(pre code)]:text-[0.87em] [&_code:not(pre code)]:font-mono",
  "[&_pre]:my-[calc(0.8em*var(--paper-gap,1))] [&_pre]:overflow-auto [&_pre]:whitespace-pre-wrap [&_pre]:break-words",
  "[&_img]:mx-auto [&_img]:block [&_img]:max-w-full [&_hr]:my-0 [&_hr]:border-0",
  // tables — measured cells, generous padding
  "[&_th]:px-[0.65em] [&_th]:py-[0.45em] [&_th]:text-left [&_th]:text-[0.72em] [&_th]:font-bold [&_th]:uppercase [&_th]:tracking-[0.09em]",
  "[&_td]:px-[0.65em] [&_td]:py-[0.5em] [&_td]:align-top [&_td]:text-[0.95em] [&_td]:border-t",
);

// Screen rendering reads document vars only — app tokens (--border,
// --muted, --foreground) belong to the app chrome around the page, and
// would paint light-app colours onto dark document pages.
const screenClass = cn(
  "[&_td]:border-[color:var(--document-ink-16)] [&_pre]:my-[calc(0.8em*var(--paper-gap,1))] [&_pre]:rounded-2xl [&_pre]:border [&_pre]:border-[color:var(--document-ink-16)] [&_pre]:bg-[color:var(--document-ink-6)] [&_pre]:p-3.5 [&_pre]:text-[0.86em] [&_pre_code]:bg-transparent [&_pre_code]:p-0 [&_pre_code]:text-[1em] [&_pre_code]:text-[color:var(--document-ink)] [&_img]:my-3 [&_img]:rounded-2xl [&_img]:border [&_img]:border-[color:var(--document-ink-16)] [&_img]:shadow-sm",
);

const paperClass = cn(
  "[&_td]:border-[color:var(--document-ink-16)] [&_pre]:my-[calc(0.8em*var(--paper-gap,1))] [&_pre]:rounded-[0.5em] [&_pre]:bg-[color:var(--document-ink-6)] [&_pre]:p-3 [&_pre]:text-[0.88em] [&_pre_code]:bg-transparent [&_pre_code]:p-0 [&_img]:my-[calc(0.5rem*var(--paper-gap,1))] [&_img]:rounded-[0.5em]",
);

interface MarkdownNode {
  type: string;
  value?: string;
  tagName?: string;
  properties?: Record<string, unknown>;
  children?: MarkdownNode[];
}

interface TextPosition {
  node: MarkdownNode | null;
  start: number;
  end: number;
}

interface TextMark {
  node: MarkdownNode;
  start: number;
  end: number;
  kind: "learner" | "ai";
  id?: string;
}

const BLOCK_TAGS = new Set([
  "blockquote",
  "div",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "li",
  "ol",
  "p",
  "pre",
  "table",
  "td",
  "th",
  "tr",
  "ul",
]);

function isKatex(node: MarkdownNode): boolean {
  const classes = node.properties?.className;
  return (
    node.tagName === "span" &&
    (classes === "katex" || (Array.isArray(classes) && classes.includes("katex")))
  );
}

export function createReadingHighlightPlugin(
  highlights: ReadingHighlight[],
  suggestedHighlights: string[] = [],
  removable = false,
) {
  return () => (tree: MarkdownNode) => {
    let text = "";
    const positions: TextPosition[] = [];

    const appendSpace = () => {
      if (!text || text.endsWith(" ")) return;
      text += " ";
      positions.push({ node: null, start: 0, end: 0 });
    };

    const visit = (node: MarkdownNode) => {
      if (node.type === "text" && typeof node.value === "string") {
        let index = 0;
        while (index < node.value.length) {
          if (/\s/.test(node.value[index]!)) {
            const start = index;
            while (index < node.value.length && /\s/.test(node.value[index]!)) index += 1;
            if (text && !text.endsWith(" ")) {
              text += " ";
              positions.push({ node, start, end: index });
            }
            continue;
          }
          text += node.value[index]!;
          positions.push({ node, start: index, end: index + 1 });
          index += 1;
        }
        return;
      }

      if (isKatex(node)) return;
      const isBlock =
        node.type === "element" && Boolean(node.tagName && BLOCK_TAGS.has(node.tagName));
      if (isBlock) appendSpace();
      node.children?.forEach(visit);
      if (isBlock) appendSpace();
    };

    visit(tree);
    const normalized = normalizeReadingText(text);
    const trimStart = text.length - text.trimStart().length;
    const textPositions = positions.slice(trimStart, trimStart + normalized.length);
    const marksByNode = new Map<MarkdownNode, TextMark[]>();

    const addMarkRange = (
      start: number,
      end: number,
      mark: Omit<TextMark, "node" | "start" | "end">,
    ) => {
      let group: TextMark | null = null;
      const flush = () => {
        if (!group) return;
        const current = marksByNode.get(group.node) ?? [];
        current.push(group);
        marksByNode.set(group.node, current);
        group = null;
      };

      for (const position of textPositions.slice(start, end)) {
        if (!position.node) {
          flush();
          continue;
        }
        const overlapsLearnerHighlight =
          mark.kind === "ai" &&
          (marksByNode.get(position.node) ?? []).some(
            (existing) =>
              existing.kind === "learner" &&
              existing.start < position.end &&
              existing.end > position.start,
          );
        if (overlapsLearnerHighlight) {
          flush();
          continue;
        }
        if (group && group.node === position.node && position.start <= group.end) {
          group.end = Math.max(group.end, position.end);
        } else {
          flush();
          group = {
            node: position.node,
            start: position.start,
            end: position.end,
            ...mark,
          };
        }
      }
      flush();
    };

    for (const highlight of highlights) {
      const located = locateReadingHighlight(normalized, highlight);
      if (located) addMarkRange(located.start, located.end, { kind: "learner", id: highlight.id });
    }

    for (const suggestion of suggestedHighlights) {
      const quote = normalizeReadingText(suggestion);
      if (!quote) continue;
      const start = normalized.indexOf(quote);
      if (start >= 0) addMarkRange(start, start + quote.length, { kind: "ai" });
    }

    const applyMarks = (parent: MarkdownNode) => {
      if (!parent.children) return;
      parent.children = parent.children.flatMap((child) => {
        if (child.type === "text" && marksByNode.has(child)) {
          const value = child.value ?? "";
          const marks = [...(marksByNode.get(child) ?? [])].sort((a, b) => a.start - b.start);
          const output: MarkdownNode[] = [];
          let cursor = 0;
          for (const mark of marks) {
            if (mark.start < cursor) continue;
            if (mark.start > cursor) {
              output.push({ type: "text", value: value.slice(cursor, mark.start) });
            }
            output.push({
              type: "element",
              tagName: "mark",
              properties: {
                className: [mark.kind === "learner" ? "reading-highlight" : "ai-reading-highlight"],
                ...(mark.kind === "learner" && mark.id ? { dataReadingHighlightId: mark.id } : {}),
                // Removable highlights are keyboard-operable too: click
                // was the only way to remove one, so keyboard and
                // switch users could add highlights they could never
                // take back. Only when the caller actually handles
                // removal (never on paper/print).
                ...(removable && mark.kind === "learner" && mark.id
                  ? {
                      tabIndex: 0,
                      role: "button",
                      ariaLabel: `Remove highlight: ${value.slice(mark.start, mark.end)}`,
                    }
                  : {}),
                title:
                  mark.kind === "learner"
                    ? removable
                      ? "Click, or focus and press Enter, to remove this highlight"
                      : "Highlighted passage"
                    : "AI-selected key passage",
              },
              children: [{ type: "text", value: value.slice(mark.start, mark.end) }],
            });
            cursor = mark.end;
          }
          if (cursor < value.length) output.push({ type: "text", value: value.slice(cursor) });
          return output;
        }
        applyMarks(child);
        return [child];
      });
    };

    applyMarks(tree);
  };
}

export function ModuleMarkdownText({
  markdown,
  accent,
  variant = "screen",
  headingPrefix,
  className,
  theme = "classic",
  highlights = EMPTY_HIGHLIGHTS,
  suggestedHighlights = EMPTY_SUGGESTED,
  onAddHighlight,
  onRemoveHighlight,
}: {
  markdown: string;
  /** accent color — module color on screen, kept as tint on paper */
  accent?: string;
  variant?: "screen" | "paper";
  headingPrefix?: string;
  className?: string;
  theme?: ExamTheme;
  highlights?: ReadingHighlight[];
  suggestedHighlights?: string[];
  onAddHighlight?: (anchor: ReadingHighlightAnchor) => void;
  onRemoveHighlight?: (id: string) => void;
}) {
  const safeAccent = safeColor(accent, "var(--primary)");
  // Screen palettes derive from the applied theme; subscribe so a theme
  // flip (shared-view toggle included) re-derives instead of leaving a
  // stale dark sheet in a light app, or the reverse (PR #78).
  const appDark = useAppliedDark();
  const rootRef = useRef<HTMLDivElement>(null);
  const [selectionAction, setSelectionAction] = useState<{
    anchor: ReadingHighlightAnchor;
    top: number;
    left: number;
  } | null>(null);
  const rehypePlugins = useMemo(
    () => [
      [rehypeKatex, { maxSize: 20, maxExpand: 500 }] as never,
      createReadingHighlightPlugin(
        highlights,
        suggestedHighlights,
        Boolean(onRemoveHighlight) && variant === "screen",
      ),
    ],
    [highlights, suggestedHighlights, onRemoveHighlight, variant],
  );
  let headingIndex = 0;
  const nextHeadingId = () =>
    headingPrefix ? `${headingPrefix}-heading-${headingIndex++}` : undefined;

  const components: Components = {
    h1: ({ children }) => (
      <h1 id={nextHeadingId()} className="scroll-mt-24">
        {children}
      </h1>
    ),
    h2: ({ children }) => (
      <h2 id={nextHeadingId()} className="scroll-mt-24">
        {children}
      </h2>
    ),
    h3: ({ children }) => (
      <h3 id={nextHeadingId()} className="scroll-mt-24">
        {children}
      </h3>
    ),
    // Feature 134: the outline covers levels 1–6, so the renderer must
    // assign ids to h4–h6 too — in the same document order as
    // extractModuleHeadings counts them, or every later outline id drifts.
    h4: ({ children }) => (
      <h4 id={nextHeadingId()} className="scroll-mt-24">
        {children}
      </h4>
    ),
    h5: ({ children }) => (
      <h5 id={nextHeadingId()} className="scroll-mt-24">
        {children}
      </h5>
    ),
    h6: ({ children }) => (
      <h6 id={nextHeadingId()} className="scroll-mt-24">
        {children}
      </h6>
    ),
    a: MarkdownLink,
    img: ({ src, alt }: { src?: string; alt?: string }) => (
      <MarkdownImage src={src} alt={alt} eager={variant === "paper"} />
    ),
    hr: () => (
      <div aria-hidden className="my-[1.1em] flex items-center justify-center gap-2">
        <span className="h-px flex-1 bg-[color:var(--document-ink-25)]" />
        <span
          className="size-[0.45em] rotate-45 rounded-[0.1em]"
          style={{ background: safeAccent }}
        />
        <span className="h-px flex-1 bg-[color:var(--document-ink-25)]" />
      </div>
    ),
    table: ({ children }: { children?: ReactNode }) => (
      // Keyboard users must be able to scroll a wide table too: the
      // wrapper is a focusable, labelled region (screen variant only
      // matters — paper tables do not scroll, but focus is harmless).
      <div
        tabIndex={0}
        role="region"
        aria-label="Scrollable table"
        className={cn(
          "my-[0.85em] overflow-x-auto rounded-[0.6em] border",
          "border-[color:var(--document-ink-20)]",
          "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[color:var(--md-accent)]",
        )}
      >
        <table className="w-full border-collapse">{children}</table>
      </div>
    ),
    th: ({ children }: { children?: ReactNode }) => (
      <th
        className=""
        style={{
          // A tint of the accent over transparent is just the accent at
          // 14% alpha, whatever the mix space — precomputed for 109; a
          // var() accent falls back to the raw color-mix() (modern only).
          background:
            alphaCssColor(safeAccent, 14) ?? `color-mix(in oklab, ${safeAccent} 14%, transparent)`,
        }}
      >
        {children}
      </th>
    ),
  };

  const handleSelection = () => {
    if (!onAddHighlight || variant !== "screen") return;
    const root = rootRef.current;
    const selection = window.getSelection();
    if (!root || !selection || selection.isCollapsed || !selection.toString().trim()) {
      setSelectionAction(null);
      return;
    }
    const range = selection.getRangeAt(0);
    if (!root.contains(range.startContainer) || !root.contains(range.endContainer)) {
      setSelectionAction(null);
      return;
    }
    const before = document.createRange();
    before.selectNodeContents(root);
    before.setEnd(range.startContainer, range.startOffset);
    const after = document.createRange();
    after.selectNodeContents(root);
    after.setStart(range.endContainer, range.endOffset);
    const textWithoutMath = (part: Range) => {
      const contents = part.cloneContents();
      contents
        .querySelectorAll(".katex, [data-markdown-announcement]")
        .forEach((node) => node.remove());
      return contents.textContent ?? "";
    };
    const anchor = createReadingHighlightAnchor(
      textWithoutMath(before),
      textWithoutMath(range),
      textWithoutMath(after),
    );
    if (!anchor) {
      setSelectionAction(null);
      return;
    }
    const bounds = range.getBoundingClientRect();
    setSelectionAction({
      anchor,
      top: Math.max(10, bounds.top - 44),
      left: Math.max(72, Math.min(window.innerWidth - 72, bounds.left + bounds.width / 2)),
    });
  };

  const handleClick = (event: MouseEvent<HTMLDivElement>) => {
    const target = event.target;
    if (!(target instanceof HTMLElement)) return;
    const marker = target.closest<HTMLElement>("[data-reading-highlight-id]");
    const id = marker?.dataset.readingHighlightId;
    if (id) {
      onRemoveHighlight?.(id);
      setSelectionAction(null);
    }
  };

  const handleHighlightKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== "Enter" && event.key !== " " && event.key !== "Backspace") return;
    const target = event.target;
    if (!(target instanceof HTMLElement)) return;
    const marker = target.closest<HTMLElement>("[data-reading-highlight-id]");
    const id = marker?.dataset.readingHighlightId;
    if (id && onRemoveHighlight) {
      event.preventDefault();
      onRemoveHighlight(id);
      setSelectionAction(null);
    }
  };

  const themeStyle = documentThemeStyle(
    theme,
    variant === "paper" ? "paper" : "screen",
    safeAccent,
    { appDark },
  );

  return (
    <div
      ref={rootRef}
      data-document-theme={theme}
      data-document-table-style={getDocumentThemeDesign(theme).tableStyle}
      data-document-heading-style={getDocumentThemeDesign(theme).titleRule}
      className={cn(
        "document-markdown",
        sharedClass,
        variant === "paper" ? paperClass : screenClass,
        onAddHighlight && variant === "screen" && "relative",
        className,
      )}
      style={{ ...themeStyle, ["--md-accent" as string]: safeAccent }}
      onMouseUp={handleSelection}
      onKeyUp={handleSelection}
      onKeyDown={handleHighlightKeyDown}
      onClick={handleClick}
    >
      <ReactMarkdown
        remarkPlugins={REMARK_PLUGINS}
        urlTransform={markdownUrlTransform}
        rehypePlugins={rehypePlugins}
        components={components}
      >
        {markdown}
      </ReactMarkdown>
      {selectionAction && onAddHighlight && (
        <button
          type="button"
          className="reading-highlight-action"
          style={{ top: selectionAction.top, left: selectionAction.left }}
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => {
            onAddHighlight(selectionAction.anchor);
            setSelectionAction(null);
            window.getSelection()?.removeAllRanges();
          }}
        >
          Highlight
        </button>
      )}
    </div>
  );
}
