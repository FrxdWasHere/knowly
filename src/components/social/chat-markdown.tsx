/**
 * Markdown rendering for chat message bodies (chat features, item 24).
 *
 * Renders **bold**, *italic*, `code`, ```code blocks```, lists and
 * links. Everything is escaped by construction: text is rendered as
 * React strings, never via `dangerouslySetInnerHTML`, and links only
 * accept http(s) URLs. @mention chips keep working alongside markdown —
 * plain-text runs are passed through `renderMessageBody` from
 * `chat-view.tsx`, so a mention inside bold text still becomes a chip,
 * while mentions inside code spans / code blocks stay literal text.
 */
import type { ReactNode } from "react";
import { renderMessageBody } from "./chat-view";
import type { PublicProfileSummary, SocialProfile } from "@/lib/social/types";

export interface ChatMarkdownProps {
  body: string;
  profilesByUsername: Map<string, PublicProfileSummary | SocialProfile>;
  onMentionClick?: (userId: string, event: React.MouseEvent) => void;
}

/** One inline token: plain text, code, bold, italic, or a link. */
type InlineToken =
  | { kind: "text"; text: string }
  | { kind: "code"; text: string }
  | { kind: "bold"; text: string }
  | { kind: "italic"; text: string }
  | { kind: "link"; label: string; href: string };

/**
 * Code spans win over everything (no markdown inside them), then bold,
 * then links, then bare URLs, then italic. Underscore emphasis is
 * deliberately not supported — `snake_case` words must never turn
 * italic by accident.
 */
const INLINE_PATTERN =
  /(`[^`\n]+`)|(\*\*[^*\n]+\*\*)|(\[[^\]\n]+\]\(https?:\/\/[^\s)]+\))|(https?:\/\/[^\s<]+)|(\*[^*\n]+\*)/g;

/** Trailing punctuation that belongs to the sentence, not the URL. */
const URL_TRAILING_PUNCT = /[.,;:!?)"'\]}]+$/;

function stripUrlPunctuation(url: string): { href: string; tail: string } {
  const match = url.match(URL_TRAILING_PUNCT);
  if (!match) return { href: url, tail: "" };
  const cut = url.length - match[0].length;
  return { href: url.slice(0, cut), tail: url.slice(cut) };
}

/** Split one line of text into inline tokens (no recursion). */
export function tokenizeInline(text: string): InlineToken[] {
  const tokens: InlineToken[] = [];
  let last = 0;
  for (const match of text.matchAll(INLINE_PATTERN)) {
    const at = match.index ?? 0;
    if (at > last) tokens.push({ kind: "text", text: text.slice(last, at) });
    const [whole, code, bold, link, bareUrl, italic] = match;
    if (code !== undefined) {
      tokens.push({ kind: "code", text: code.slice(1, -1) });
    } else if (bold !== undefined) {
      tokens.push({ kind: "bold", text: bold.slice(2, -2) });
    } else if (link !== undefined) {
      const closeBracket = link.indexOf("](");
      tokens.push({
        kind: "link",
        label: link.slice(1, closeBracket),
        href: link.slice(closeBracket + 2, -1),
      });
    } else if (bareUrl !== undefined) {
      const { href, tail } = stripUrlPunctuation(bareUrl);
      tokens.push({ kind: "link", label: href, href });
      if (tail) tokens.push({ kind: "text", text: tail });
    } else if (italic !== undefined) {
      tokens.push({ kind: "italic", text: italic.slice(1, -1) });
    } else {
      tokens.push({ kind: "text", text: whole });
    }
    last = at + whole.length;
  }
  if (last < text.length) tokens.push({ kind: "text", text: text.slice(last) });
  return tokens.length > 0 ? tokens : [{ kind: "text", text }];
}

function renderInlineTokens(
  tokens: InlineToken[],
  profilesByUsername: Map<string, PublicProfileSummary | SocialProfile>,
  onMentionClick: ChatMarkdownProps["onMentionClick"],
  keyPrefix: string,
): ReactNode[] {
  const nodes: ReactNode[] = [];
  tokens.forEach((token, index) => {
    const key = `${keyPrefix}-${index}`;
    if (token.kind === "text") {
      // @mentions become chips here; everything else stays plain text.
      // Parts are pushed as-is: strings need no key, and the mention
      // chips renderMessageBody returns already carry their own keys.
      const parts = renderMessageBody(token.text, profilesByUsername, onMentionClick);
      for (const part of parts) nodes.push(part);
    } else if (token.kind === "code") {
      nodes.push(
        <code
          key={key}
          className="rounded-md bg-surface-2 px-1.5 py-px font-mono text-[0.85em] text-foreground"
        >
          {token.text}
        </code>,
      );
    } else if (token.kind === "bold") {
      nodes.push(
        <strong key={key} className="font-semibold">
          {renderInlineTokens(
            tokenizeInline(token.text),
            profilesByUsername,
            onMentionClick,
            `${key}-b`,
          )}
        </strong>,
      );
    } else if (token.kind === "italic") {
      nodes.push(
        <em key={key}>
          {renderInlineTokens(
            tokenizeInline(token.text),
            profilesByUsername,
            onMentionClick,
            `${key}-i`,
          )}
        </em>,
      );
    } else {
      // Links only ever carry http(s) hrefs (the tokenizer enforces
      // it), and the label is plain text — never a nested mention chip
      // inside an anchor.
      nodes.push(
        <a
          key={key}
          href={token.href}
          target="_blank"
          rel="noreferrer noopener"
          className="text-primary underline underline-offset-2 hover:text-primary/80"
        >
          {token.label}
        </a>,
      );
    }
  });
  return nodes;
}

/** One block of the body: a paragraph, a code fence, or a list. */
type Block =
  | { kind: "paragraph"; text: string }
  | { kind: "code"; text: string }
  | { kind: "list"; ordered: boolean; items: string[] };

const UNORDERED_ITEM = /^[-*+]\s+(.*)$/;
const ORDERED_ITEM = /^\d{1,3}[.)]\s+(.*)$/;

/** Split a body into blocks. Exported for tests. */
export function parseMarkdownBlocks(body: string): Block[] {
  const lines = body.split("\n");
  const blocks: Block[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (line.trim().startsWith("```")) {
      // Fenced code block: everything until the closing fence (or EOF).
      const fence: string[] = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith("```")) {
        fence.push(lines[i]);
        i++;
      }
      if (i < lines.length) i++; // consume the closing fence
      blocks.push({ kind: "code", text: fence.join("\n") });
      continue;
    }
    const unordered = line.match(UNORDERED_ITEM);
    const ordered = line.match(ORDERED_ITEM);
    if (unordered || ordered) {
      const orderedList = Boolean(ordered);
      const items: string[] = [];
      while (i < lines.length) {
        const itemMatch = lines[i].match(orderedList ? ORDERED_ITEM : UNORDERED_ITEM);
        if (!itemMatch) break;
        items.push(itemMatch[1]);
        i++;
      }
      blocks.push({ kind: "list", ordered: orderedList, items });
      continue;
    }
    if (line.trim() === "") {
      i++;
      continue;
    }
    // Paragraph: consecutive non-blank, non-special lines.
    const paragraph: string[] = [line];
    i++;
    while (
      i < lines.length &&
      lines[i].trim() !== "" &&
      !lines[i].trim().startsWith("```") &&
      !UNORDERED_ITEM.test(lines[i]) &&
      !ORDERED_ITEM.test(lines[i])
    ) {
      paragraph.push(lines[i]);
      i++;
    }
    blocks.push({ kind: "paragraph", text: paragraph.join("\n") });
  }
  return blocks;
}

/**
 * A message body rendered as markdown. The root carries the same text
 * classes as the plain `<p>` it replaces in `ChatMessageRow`, so the
 * row's sizing does not change; blocks stack with paragraph spacing.
 */
export function ChatMarkdown({ body, profilesByUsername, onMentionClick }: ChatMarkdownProps) {
  const blocks = parseMarkdownBlocks(body);
  return (
    <div className="whitespace-pre-wrap break-words text-sm leading-6 text-foreground">
      {blocks.map((block, blockIndex) => {
        if (block.kind === "code") {
          return (
            <pre
              key={`block-${blockIndex}`}
              tabIndex={0}
              role="region"
              aria-label="Code block"
              className="my-2 overflow-x-auto rounded-2xl border border-border bg-surface-2 p-4 text-[13px] leading-5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
            >
              <code className="font-mono">{block.text}</code>
            </pre>
          );
        }
        if (block.kind === "list") {
          const ListTag = block.ordered ? "ol" : "ul";
          return (
            <ListTag
              key={`block-${blockIndex}`}
              className={
                block.ordered
                  ? "my-1.5 list-decimal space-y-1 pl-5"
                  : "my-1.5 list-disc space-y-1 pl-5"
              }
            >
              {block.items.map((item, itemIndex) => (
                <li key={`item-${itemIndex}`}>
                  {renderInlineTokens(
                    tokenizeInline(item),
                    profilesByUsername,
                    onMentionClick,
                    `block-${blockIndex}-item-${itemIndex}`,
                  )}
                </li>
              ))}
            </ListTag>
          );
        }
        return (
          <span key={`block-${blockIndex}`} className={blockIndex > 0 ? "mt-1.5 block" : "block"}>
            {renderInlineTokens(
              tokenizeInline(block.text),
              profilesByUsername,
              onMentionClick,
              `block-${blockIndex}`,
            )}
          </span>
        );
      })}
    </div>
  );
}
