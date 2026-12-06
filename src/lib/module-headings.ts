export interface ModuleHeading {
  id: string;
  level: number;
  text: string;
}

/** Strip inline markdown from a heading's text for the outline label. */
function cleanHeadingText(raw: string): string {
  return raw
    .replace(/\s+#+\s*$/, "")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/[*_~`$]/g, "")
    .trim();
}

/**
 * Strip the blockquote / list-item container prefixes from a line and return
 * the container prefix plus the remaining content. The renderer (remark)
 * emits headings nested inside blockquotes and list items too, so the
 * extractor must count those — otherwise every later outline id drifts.
 * Up to 3 leading spaces are allowed (4+ is an indented code block).
 */
function stripContainers(line: string): { prefix: string; content: string } {
  let rest = line;
  let prefix = "";
  for (;;) {
    const spaces = /^( {0,3})/.exec(rest)?.[1] ?? "";
    rest = rest.slice(spaces.length);
    prefix += spaces;
    const blockquote = /^>\s?/.exec(rest);
    if (blockquote) {
      prefix += blockquote[0];
      rest = rest.slice(blockquote[0].length);
      continue;
    }
    const list = /^(?:[-*+]|\d{1,9}[.)])\s+/.exec(rest);
    if (list) {
      prefix += list[0];
      rest = rest.slice(list[0].length);
      continue;
    }
    break;
  }
  return { prefix, content: rest };
}

export function extractModuleHeadings(markdown: string, prefix: string) {
  let index = 0;
  let inFence = false;
  const headings: { id: string; level: number; text: string }[] = [];
  // The previous line, when it was plain paragraph text that a setext
  // underline could attach to. A setext underline only counts inside the
  // same container, so the prefix must match exactly.
  let prevText: { prefix: string; text: string } | null = null;

  const push = (level: number, text: string) => {
    const headingIndex = index++;
    headings.push({ id: `${prefix}-heading-${headingIndex}`, level, text });
  };

  for (const line of markdown.split(/\r?\n/)) {
    const { prefix: containerPrefix, content } = stripContainers(line);
    const trimmed = content.trim();

    if (/^(```|~~~)/.test(trimmed)) {
      inFence = !inFence;
      prevText = null;
      continue;
    }
    if (inFence) {
      prevText = null;
      continue;
    }
    if (trimmed === "") {
      prevText = null;
      continue;
    }

    // Setext underline: === (h1) / --- (h2) directly after a text line in
    // the same container. A --- after anything else is a thematic break.
    const setext = /^(=+|-+)\s*$/.exec(trimmed);
    if (setext && prevText && prevText.prefix === containerPrefix) {
      push(setext[1].startsWith("=") ? 1 : 2, prevText.text);
      prevText = null;
      continue;
    }

    // A thematic break (--- / *** / ___) is not paragraph text, so a later
    // underline cannot attach to it. (A --- that followed a text line was
    // already consumed as a setext underline above.)
    if (/^(-{3,}|\*{3,}|_{3,})\s*$/.test(trimmed)) {
      prevText = null;
      continue;
    }

    // ATX heading, levels 1–6 (feature 134: the outline covers the full
    // hierarchy, not just ###). The text is optional: a bare `#` (or `# `)
    // is an empty h1 in CommonMark and the renderer still assigns it an id.
    // Levels 4–6 count too — the outline and contents strips render them,
    // and the renderer assigns them ids, so deep subheadings are linkable.
    const match = /^(#{1,6})(?:\s+(.+?))?\s*#*\s*$/.exec(content);
    if (match) {
    const match = /^(#{1,6})(?:\s+(.+?))?\s*#*\s*$/.exec(content);
    if (match) {
      push(match[1].length, cleanHeadingText(match[2] ?? ""));
      prevText = null;
      continue;
    }

    // Plain paragraph text: a candidate for a following setext underline.
    // A line that opens a new container (list item, blockquote) still holds
    // paragraph text, so it counts — with its own prefix.
    prevText = { prefix: containerPrefix, text: cleanHeadingText(content) };
  }

  return headings;
}

/* ------------------------------------------------------------------ */
/* Per-section reading progress (feature 134)                          */
/* ------------------------------------------------------------------ */

/** One heading's document geometry, as the module page measures it. */
export interface HeadingSpan {
  id: string;
  /** Document offsetTop of the heading element, in px. */
  top: number;
  /** Height of the heading's section (to the next heading), in px. */
  height: number;
}

/**
 * Per-heading read fractions for the outline: how far the reader has
 * got through each section, from the viewport's bottom edge. A section
 * counts from its heading to the next heading (the last section runs to
 * the end of the document), so the outline's "you are here" bar moves
 * section by section instead of only tracking the whole page. Pure
 * geometry — the page measures the DOM and passes the spans in; the
 * fractions come out bucketed to 5% steps so the outline does not
 * re-render on every pixel.
 *
 * @param viewportBottom - window.scrollY + window.innerHeight
 * @param spans - headings in document order, each with its section height
 * @returns id -> fraction read (0–1, bucketed to 0.05)
 */
export function computeHeadingFractions(
  viewportBottom: number,
  spans: HeadingSpan[],
): Record<string, number> {
  const fractions: Record<string, number> = {};
  for (const span of spans) {
    const raw =
      span.height <= 0
        ? 0
        : Math.min(1, Math.max(0, (viewportBottom - span.top) / span.height));
    fractions[span.id] = Math.floor(raw * 20) / 20;
  }
  return fractions;
}
