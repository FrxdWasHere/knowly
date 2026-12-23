/**
 * Consolidated DOCX export pipeline for courses, modules, and exams.
 *
 * This file contains all export functions and helper utilities previously
 * distributed across course-docx.ts and exam-docx.ts. It imports utilities
 * from docx-utils.ts and docx-paper-design.ts, organizing content in clear sections:
 *
 * 1. Imports and types
 * 2. Markdown-to-DOCX conversion (inline runs, tables, block parsing)
 * 3. Question rendering (formatting, layouts)
 * 4. Course and module section
 * 5. Exam section
 * 6. Document assembly (headers, footers, styling)
 * 7. Main export functions
 */

import {
  AlignmentType,
  BorderStyle,
  Document,
  ExternalHyperlink,
  Footer,
  Header,
  HeadingLevel,
  HorizontalPositionAlign,
  HorizontalPositionRelativeFrom,
  ImageRun,
  PageBreak,
  PageNumber,
  PageOrientation,
  Packer,
  Paragraph,
  type ParagraphChild,
  SectionType,
  ShadingType,
  TabStopType,
  Table,
  TableCell,
  TableRow,
  TextRun,
  TextWrappingType,
  VerticalAlign,
  VerticalPositionRelativeFrom,
  WidthType,
} from "docx";
import { LETTERS, examOptionLabel, examQuestionLabel, printableAnswer } from "@/lib/exam-print";
import { displayAnswerLetter } from "@/lib/question-display";
import { TYPE_LABELS } from "@/lib/answers";
import { contentBlockPlainText, isContentBlockType } from "@/lib/content-blocks";
import { courseStats, decksForCourse } from "@/lib/courses";
import {
  buildDocxPaperArt,
  DOCX_DOCUMENT_FONT,
  DOCX_FONT_SIZE_HALF_POINTS,
  docxBodyFontSizeHalfPoints,
  docxTypeScale,
  resolveDocxExamAppearance,
  resolveDocxDesign,
  type DocxPaperDesign,
  type PaperDims,
} from "@/lib/docx-paper-design";
import {
  PRINT_MARGIN_HALF_INCH_MM,
  SPACING_DEFAULT,
  defaultCoursePrintOptions,
  getPaperDims,
  normalizeSpacing,
  printMarginsToPx,
  resolvePrintMargins,
  type CoursePrintOptions,
  type PaperFontScale,
  type PaperFooterStyle,
  type PaperColumns,
  type PaperOrientation,
  type PaperSizeId,
  type CustomPaperSize,
  type PaperSpacing,
  type PaperTypeface,
  type PrintMarginsMm,
} from "@/lib/print-options";
import {
  buildFlashcardSides,
  displayCorrectLetters,
  effectiveCardsPerPage,
  flashcardSelectionFromOptions,
  fillBlankSegments,
  filterFlashcardFaces,
  matchingRightLetter,
  type DeckFlashcardsOptions,
  type FlashcardSide,
} from "@/components/print/deck-flashcards";
import { flashcardBackOmitsExplanation } from "@/lib/flashcard-sheet-layout";
import {
  type Course,
  type CourseBlock,
  type CourseProgress,
  type Deck,
  type Module,
  type Question,
} from "@/lib/types";
import type { CheatSheet, CheatSheetSection } from "@/lib/cheat-sheets";
import {
  computedColorToHex,
  containsRtl,
  estimateDocxExport,
  fitImageDimensions,
  footerTextBudget,
  resolveHex,
  seededShuffle,
  tint,
  truncateWithEllipsis,
  px,
  yieldToEventLoop,
  throwIfAborted,
  DocxExportAbortedError,
  DocxImageBudget,
  CALLOUT_TONES,
  DOCX_IMAGE_DECODE_LIMIT_BYTES,
  DOCX_MAX_IMAGE_BYTES,
  DOCX_SIZE_WARNING_BYTES,
  DOCX_TOTAL_IMAGE_BYTES,
  sanitizeDocxFilename,
  type CalloutTone,
  type DocxExportEstimate,
  type FlowStyle,
  type Shading,
  type BorderLeft,
} from "@/lib/docx-utils";
import { type ExamOptions, type ExamPaletteId, type ExamTheme } from "@/lib/exam-print";
import { BLANK_TOKEN, countBlanks, displayAnswer } from "@/lib/interactive";
import { flashcardAttemptTrackerLines } from "@/lib/flashcard-attempt-tracker";
import { splitMath } from "@/lib/math";
import { latexToDocxMath } from "@/lib/docx-math";

/**
 * Warnings collected while building a document (bug bash 3, H1): a bad
 * LaTeX snippet no longer aborts the whole export — the raw source is kept
 * as plain text (matching the UI's KaTeX `throwOnError: false` behaviour)
 * and the offending question/field is recorded here so the export toast can
 * tell the user which equations were downgraded. The caller creates one,
 * passes it to a `*DocxBlob` function, and reads `.list` afterwards.
 */
export interface DocxExportWarning {
  field: string;
  source: string;
}

/** Page geometry a Word export actually uses: the chosen sheet (custom
 *  sizes included) and the chosen per-side margins. Every exporter and
 *  assembleDocx resolve through here so the .docx can never silently
 *  fall back to A4 / 0.5in while the preview shows something else. */
export interface DocxPageGeometryOptions {
  paper: PaperSizeId;
  orientation: PaperOrientation;
  customPaper?: CustomPaperSize;
  margins?: PrintMarginsMm;
  /** Legacy uniform margin (flashcards / cheat sheets); `margins` wins. */
  marginMm?: number;
}
export function docxPageGeometry(
  options: DocxPageGeometryOptions,
  fallbackMarginMm: number = PRINT_MARGIN_HALF_INCH_MM,
) {
  const dims = getPaperDims(options.paper, options.orientation, options.customPaper);
  const marginsMm = resolvePrintMargins(options.margins, options.marginMm, fallbackMarginMm);
  const marginsPx = printMarginsToPx(marginsMm);
  // Word page margins are twips (1/1440in); convert from mm directly so
  // 12.7mm lands on exactly 720 twips (0.5in), not a px-rounded value.
  const toTwips = (mm: number) => Math.round((mm * 1440) / 25.4);
  return {
    dims,
    marginsMm,
    marginsPx,
    marginTwips: {
      top: toTwips(marginsMm.top),
      right: toTwips(marginsMm.right),
      bottom: toTwips(marginsMm.bottom),
      left: toTwips(marginsMm.left),
    },
    contentWidthPx: Math.max(120, dims.width - marginsPx.left - marginsPx.right),
  };
}

export class DocxExportWarnings {
  readonly list: DocxExportWarning[] = [];
  add(field: string, source: string): void {
    if (!this.list.some((w) => w.field === field && w.source === source)) {
      this.list.push({ field, source });
    }
  }
  get size(): number {
    return this.list.length;
  }
}

/** Paragraph direction for RTL content (L4): bidi on, Word right-aligns. */
function rtlProps(text: string): { bidirectional?: boolean } {
  return containsRtl(text) ? { bidirectional: true } : {};
}

/** Strip common raw-HTML tags (and decode the usual entities) from markdown. */
function stripHtmlTags(text: string): string {
  return text
    .replace(/<br\s*\/?>/gi, " ")
    .replace(/<\/?(b|strong|i|em|u|s|del|code|span|div|p|a|sup|sub|mark|small)[^>]*>/gi, "")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'");
}

/**
 * Markdown backslash escapes (`\*`, `\$`, `\_`, `\\`, …) are protected with
 * private-use placeholders before inline parsing so `\*foo\*` stays literal
 * instead of becoming italic, then restored when the runs are built.
 */
const ESCAPED_CHAR = /\\([\\`*_{}[\]()#+\-.!<>$])/g;
const protectEscapes = (text: string): string =>
  text.replace(ESCAPED_CHAR, (_, c: string) => `\uE000${c.charCodeAt(0).toString(16)}\uE001`);
const restoreEscapes = (text: string): string =>
  text.replace(/\uE000([0-9a-f]+)\uE001/g, (_, hex: string) =>
    String.fromCharCode(parseInt(hex, 16)),
  );

/** Activity squares carry the deck id in `block.markdown` (module-schema). */
export function activityDeckId(block: CourseBlock): string | undefined {
  if (!block || block.type !== "activity") return undefined;
  const id = typeof block.markdown === "string" ? block.markdown.trim() : "";
  return id ? id : undefined;
}

function activityDeckIds(blocks: CourseBlock[]): string[] {
  return [...new Set(blocks.flatMap((b) => activityDeckId(b) ?? []))];
}

/** Rough byte size of a data-URL image without decoding it. */
function dataUrlByteLength(url: string): number {
  if (!url.startsWith("data:")) return 0;
  const comma = url.indexOf(",");
  return comma < 0 ? 0 : Math.floor((url.length - comma - 1) * 0.75);
}

/** Rough byte size of data-URL images embedded in blocks (L1 estimate). */
function dataUrlImageBytes(blocks: CourseBlock[]): number {
  let bytes = 0;
  for (const block of blocks ?? []) {
    if (block?.type === "image" && block.url) bytes += dataUrlByteLength(block.url);
  }
  return bytes;
}

/* ================================================================== *
 * HEAVY-DOCUMENT ROBUSTNESS (bug bash 3, follow-up)
 *
 * A 500-page export used to be one long synchronous build: one bad
 * question killed it, the tab froze while it ran, and the whole document
 * plus the whole zip sat in memory twice over. The pieces below fix what
 * can be fixed inside this library:
 * - every question / block / answer renders in its own try/catch, so one
 *   poisoned input becomes a placeholder + warning, never a dead export;
 * - the chunked loops yield to the event loop per lesson / per 25 exam
 *   questions / per 16 blocks, with real section counts on `onStatus`;
 * - an AbortSignal threads through the same loops, so the UI can cancel;
 * - images have a per-image byte cap, a per-export total budget, and a
 *   decode limit, so one monster photo cannot OOM the tab;
 * - a preflight estimate (counts + bytes) warns up front and recommends
 *   the per-module split export for the biggest courses.
 *
 * What is NOT fixed here, deliberately: true streaming of the .docx
 * package. Verified against the installed `docx` 9.13.0: `Packer.pack`
 * calls `compiler.compile(...).generateAsync(...)` — JSZip builds the
 * whole zip in memory — and `Packer.toStream` only wraps that same
 * `generateAsync({ type: "nodebuffer" })` call, emitting the finished
 * buffer as a single chunk. There is no streaming path to switch to
 * without reimplementing the library's Compiler (serialising the whole
 * Document graph to XML part by part and zipping it with a streaming
 * writer); that is a named next step, not something to half-do here.
 * The memory wins shipped instead: image budgets (the biggest
 * uncontrolled allocation), direct embeds reusing the fetched bytes
 * instead of copying them, and no duplicate copies of image data in the
 * export path.
 * ================================================================== */

/** Per-run options for the heavy-document path (all optional, backward compatible). */
export interface DocxExportRunOptions {
  /** Cancels the export at the next chunk boundary. */
  signal?: AbortSignal;
  /** Per-image byte cap after downscale/re-encode (default DOCX_MAX_IMAGE_BYTES). */
  maxImageBytes?: number;
  /** Total embedded-image budget for this export (default DOCX_TOTAL_IMAGE_BYTES). */
  totalImageBytes?: number;
}

/** Coerce a possibly-malformed stored array field to an array (never throws). */
function asArray<T>(value: unknown): T[] {
  return Array.isArray(value) ? (value as T[]) : [];
}

/** A visible placeholder for content that could not be rendered. */
function placeholderParagraph(text: string, design: DocxPaperDesign): Paragraph {
  return new Paragraph({
    spacing: { before: 80, after: 80 },
    children: [new TextRun({ text, italics: true, color: design.muted })],
  });
}

/**
 * One question, isolated: any throw while rendering it (malformed stored
 * data, a bad option list, a null question) becomes a placeholder paragraph
 * plus a warning entry, and the rest of the export carries on.
 */
function safeQuestionChildren(
  q: Question,
  number: number,
  design: DocxPaperDesign,
  warnings?: DocxExportWarnings,
  bodyFontSizeHalfPoints: number = DOCX_FONT_SIZE_HALF_POINTS.normal,
): Paragraph[] {
  try {
    if (!q || typeof q !== "object") throw new Error("missing question");
    return questionChildren(q, number, design, warnings, bodyFontSizeHalfPoints);
  } catch {
    warnings?.add(`Question ${number}`, `Question ${q?.id ?? number} could not be rendered`);
    return [placeholderParagraph(`[Question ${number} could not be rendered]`, design)];
  }
}

/** One exam question, isolated the same way. */
function safeExamQuestionChildren(
  question: Question,
  index: number,
  design: DocxPaperDesign,
  options: ExamOptions,
  warnings?: DocxExportWarnings,
): Paragraph[] {
  try {
    if (!question || typeof question !== "object") throw new Error("missing question");
    return examQuestionChildren(question, index, design, options, warnings);
  } catch {
    warnings?.add(`Exam question ${index}`, `Exam question ${index} could not be rendered`);
    return [placeholderParagraph(`[Exam question ${index} could not be rendered]`, design)];
  }
}

/** One answer-key line, isolated: a bad answer never kills the whole key. */
function safeAnswerParagraph(
  question: Question,
  index: number,
  design: DocxPaperDesign,
  warnings?: DocxExportWarnings,
): Paragraph {
  try {
    if (!question || typeof question !== "object") throw new Error("missing question");
    return new Paragraph({
      spacing: { after: 50 },
      children: [
        new TextRun({ text: `${index + 1}. `, bold: true }),
        ...inlineRuns(
          printableAnswer(question),
          { bold: true },
          [],
          undefined,
          warnings,
          `Answer ${index + 1}`,
        ),
        ...(question.explanation
          ? inlineRuns(
              ` — ${question.explanation}`,
              {
                italics: true,
                color: design.muted,
              },
              [],
              undefined,
              warnings,
              `Answer ${index + 1}`,
            )
          : []),
      ],
      ...rtlProps(printableAnswer(question)),
    });
  } catch {
    warnings?.add(`Answer ${index + 1}`, `Answer ${index + 1} could not be rendered`);
    return placeholderParagraph(`[Answer ${index + 1} could not be rendered]`, design);
  }
}

/**
 * Toast description for the warnings collector. Warnings now cover more
 * than bad equations (skipped images, unrenderable questions/tables), so
 * the routes share this generic wording instead of each claiming the
 * count is equations.
 */
export function warningsToastDescription(warnings: DocxExportWarnings): string | undefined {
  if (warnings.size === 0) return undefined;
  const n = warnings.size;
  return `${n} item${n === 1 ? "" : "s"} couldn't be rendered fully and ${n === 1 ? "was" : "were"} kept as a placeholder or plain text.`;
}

/** Count the content behind a course for preflight (tolerates malformed data). */
function countCourseContent(course: Course): {
  questionCount: number;
  blockCount: number;
  textChars: number;
  imageBytes: number;
} {
  let questionCount = 0;
  let blockCount = 0;
  let textChars = (course.title?.length ?? 0) + (course.description?.length ?? 0);
  let imageBytes = 0;
  for (const module of course.modules ?? []) {
    if (!module || typeof module !== "object") continue;
    for (const lesson of module.lessons ?? []) {
      if (!lesson || typeof lesson !== "object") continue;
      questionCount += lesson.questions?.length ?? 0;
      blockCount += lesson.blocks?.length ?? 0;
      textChars += lesson.summary?.length ?? 0;
      for (const block of lesson.blocks ?? []) {
        textChars += (block?.markdown?.length ?? 0) + (block?.title?.length ?? 0);
      }
      imageBytes += dataUrlImageBytes(lesson.blocks ?? []);
    }
    questionCount += module.quiz?.questions.length ?? 0;
  }
  questionCount += course.finalExam?.questions.length ?? 0;
  return { questionCount, blockCount, textChars, imageBytes };
}

/** Preflight estimate for a whole course (pure, sync — safe to call before starting). */
export function estimateCourseDocx(course: Course): DocxExportEstimate {
  return estimateDocxExport(countCourseContent(course));
}

/** Preflight estimate for a single module. */
export function estimateModuleDocx(module: Module): DocxExportEstimate {
  const questionCount = module.questions?.length ?? 0;
  let textChars = (module.title?.length ?? 0) + (module.notes?.length ?? 0);
  for (const block of module.blocks ?? []) {
    textChars += (block?.markdown?.length ?? 0) + (block?.title?.length ?? 0);
  }
  return estimateDocxExport({
    questionCount,
    blockCount: module.blocks?.length ?? 0,
    textChars,
    imageBytes: dataUrlImageBytes(module.blocks ?? []),
  });
}

/** Preflight estimate for an exam paper. */
export function estimateExamDocx(questions: Question[]): DocxExportEstimate {
  const list = questions ?? [];
  let textChars = 0;
  for (const q of list) {
    if (!q || typeof q !== "object") continue;
    textChars += (q.question?.length ?? 0) + (q.answer?.length ?? 0);
    for (const option of asArray<string>(q.options)) textChars += option?.length ?? 0;
  }
  return estimateDocxExport({ questionCount: list.length, textChars });
}

/**
 * Preflight report (replaces the old bare `warnIfHugeExport`): counts and
 * megabytes up front, plus the split-export suggestion for the biggest
 * courses. This is a warning, not a cap — the export still runs.
 */
function reportPreflight(estimate: DocxExportEstimate, onStatus?: (message: string) => void): void {
  if (estimate.bytes <= DOCX_SIZE_WARNING_BYTES) return;
  const mb = (estimate.bytes / 1_000_000).toFixed(1);
  const splitHint = estimate.splitRecommended
    ? " For the fastest result, export it in per-module parts instead."
    : "";
  onStatus?.(
    `Large export — about ${mb} MB (${estimate.questionCount} questions, ${estimate.blockCount} blocks). This may take a moment…${splitHint}`,
  );
}

// Re-exported for routes/tests that need the abort error type.
export { DocxExportAbortedError };

/* ================================================================== *
 * MARKDOWN-TO-DOCX CONVERSION
 * ================================================================== */

/**
 * Cached regex pattern for markdown inline parsing.
 * Moved to module scope to avoid recompilation on every call.
 */
const MARKDOWN_INLINE_PATTERN =
  /\*\*\*([^*]+)\*\*\*|___([^_]+)___|\*\*([^*]+)\*\*|__([^_]+)__|~~([^~]+)~~|`([^`]+)`|\[([^\]]+)\]\(([^)]+)\)|\*([^*]+)\*|_([^_]+)_/g;

type InlineRunStyle = FlowStyle & {
  allCaps?: boolean;
  bold?: boolean;
  characterSpacing?: number;
  color?: string;
  font?: string;
  size?: number;
};

type TextRunFormatting = {
  allCaps?: boolean;
  bold?: boolean;
  characterSpacing?: number;
  color?: string;
  font?: string;
  italics?: boolean;
  size?: number;
  strike?: boolean;
  style?: string;
  underline?: { type: "single" };
};

/**
 * Parse inline Markdown formatting from a plain-text segment supporting:
 * - Bold: **text** or __text__
 * - Italic: *text* or _text_
 * - Code: `text`
 * - Links: [text](url)
 * - Strikethrough: ~~...~~
 */
function markdownTextRuns(
  text: string,
  style: InlineRunStyle = {},
  suggestedHighlights: string[] = [],
  highlightFill?: string,
): ParagraphChild[] {
  const runs: ParagraphChild[] = [];
  // Raw HTML is stripped (M7) and backslash escapes are protected (M7) before
  // inline parsing, so `\*foo\*` stays literal and `<b>x</b>` renders as `x`.
  const cleanText = protectEscapes(stripHtmlTags(text));
  const inheritedStyle = {
    ...(style.bold === undefined ? {} : { bold: style.bold }),
    ...(style.italics === undefined ? {} : { italics: style.italics }),
    ...(style.color ? { color: style.color } : {}),
    ...(style.characterSpacing === undefined ? {} : { characterSpacing: style.characterSpacing }),
    ...(style.font ? { font: style.font } : {}),
    ...(style.size === undefined ? {} : { size: style.size }),
    ...(style.allCaps === undefined ? {} : { allCaps: style.allCaps }),
  };
  const append = (value: string, formatting: TextRunFormatting = {}) => {
    const lowerValue = value.toLocaleLowerCase();
    // Highlight EVERY occurrence of each phrase (M7), not just the first.
    const matches = suggestedHighlights
      .flatMap((phrase) => {
        const needle = phrase.toLocaleLowerCase();
        if (!needle) return [];
        const found: { start: number; end: number }[] = [];
        let from = 0;
        while (true) {
          const start = lowerValue.indexOf(needle, from);
          if (start < 0) break;
          found.push({ start, end: start + phrase.length });
          from = start + phrase.length;
        }
        return found;
      })
      .sort((a, b) => a.start - b.start || b.end - a.end);
    let cursor = 0;
    const push = (segment: string, highlighted: boolean) => {
      if (!segment) return;
      // Newlines become real line breaks and tabs stay tabs (M8): `docx`
      // emits a raw `\n` inside `<w:t>` otherwise, which Word renders as a
      // space (or drops entirely).
      for (const part of restoreEscapes(segment).split(/(\n|\t)/)) {
        if (!part) continue;
        if (part === "\n") {
          runs.push(new TextRun({ break: 1 }));
          continue;
        }
        if (part === "\t") {
          runs.push(new TextRun({ children: ["\t"] }));
          continue;
        }
        runs.push(
          new TextRun({
            ...inheritedStyle,
            ...formatting,
            text: part,
            ...(highlighted && highlightFill
              ? { shading: { type: ShadingType.CLEAR, fill: highlightFill } }
              : {}),
          }),
        );
      }
    };

    for (const match of matches) {
      if (match.start < cursor) continue;
      push(value.slice(cursor, match.start), false);
      push(value.slice(match.start, match.end), true);
      cursor = match.end;
    }
    push(value.slice(cursor), false);
  };

  // Pattern that matches (in priority order to avoid conflicts):
  // - Bold: **...** or __...__
  // - Italic: *...* or _..._
  // - Strikethrough: ~~...~~
  // - Code: `...`
  // - Links: [...](...)
  const pattern = MARKDOWN_INLINE_PATTERN;

  let last = 0;
  let match: RegExpExecArray | null;

  while ((match = pattern.exec(cleanText))) {
    // Add plain text before this match
    if (match.index > last) {
      append(cleanText.slice(last, match.index));
    }

    // Bold-italic: ***...***
    if (match[1] != null) {
      append(match[1], { bold: true, italics: true });
    }
    // Bold-italic: ___...___
    else if (match[2] != null) {
      append(match[2], { bold: true, italics: true });
    }
    // Bold: **text**
    else if (match[3] != null) {
      append(match[3], { bold: true });
    }
    // Bold: __...__ (group 6)
    else if (match[4] != null) {
      append(match[4], { bold: true });
    }
    // Strikethrough: ~~...~~ (group 7)
    else if (match[5] != null) {
      append(match[5], { strike: true });
    }
    // Code: `...` (group 8)
    else if (match[6] != null) {
      append(match[6], { font: "Consolas", color: "1E293B" });
    }
    // Link: [text](url) (groups 9-10) — a real clickable hyperlink (M4),
    // not styled text with the URL dumped inline.
    else if (match[7] != null && match[8] != null) {
      runs.push(
        new ExternalHyperlink({
          link: match[8],
          children: [
            new TextRun({
              ...inheritedStyle,
              text: restoreEscapes(match[7]),
              style: "Hyperlink",
              color: "0563C1",
              underline: { type: "single" },
            }),
          ],
        }),
      );
    }
    // Italic: *...* (group 11)
    else if (match[9] != null) {
      append(match[9], { italics: true });
    }
    // Italic: _..._ (group 12)
    else if (match[10] != null) {
      append(match[10], { italics: true });
    }

    last = pattern.lastIndex;
  }

  // Add remaining text
  if (last < cleanText.length) {
    append(cleanText.slice(last));
  }

  return runs.length > 0 ? runs : [new TextRun("")];
}

function inlineRuns(
  text: string,
  style: InlineRunStyle = {},
  suggestedHighlights: string[] = [],
  highlightFill?: string,
  warnings?: DocxExportWarnings,
  field = "content",
): ParagraphChild[] {
  const runs: ParagraphChild[] = [];
  const segments = splitMath(text);

  segments.forEach((segment, index) => {
    if (segment.kind === "math") {
      if (segment.display && runs.length > 0) runs.push(new TextRun({ break: 1 }));
      try {
        runs.push(latexToDocxMath(segment.source));
      } catch {
        // H1: one bad equation must not kill the whole export. Fall back to
        // the raw source as plain text (the UI's KaTeX renders it the same
        // way with throwOnError: false) and record it for the export toast.
        warnings?.add(field, segment.source);
        runs.push(
          new TextRun({
            text: segment.display ? `$$${segment.source}$$` : `$${segment.source}$`,
          }),
        );
      }
      if (segment.display && index < segments.length - 1) runs.push(new TextRun({ break: 1 }));
    } else {
      runs.push(...markdownTextRuns(segment.source, style, suggestedHighlights, highlightFill));
    }
  });

  return runs.length > 0 ? runs : [new TextRun("")];
}

/**
 * Parse markdown tables into Word table objects. Every row is normalized to
 * the header's cell count (H5): short rows are padded, extra cells merge
 * into the last cell, so the `<w:tblGrid>` built from the header always
 * matches every row.
 */
function mdTable(
  header: string[],
  rows: string[][],
  design: DocxPaperDesign,
  suggestedHighlights: string[],
  highlightFill?: string,
  warnings?: DocxExportWarnings,
): Table {
  const borderStyle =
    design.tableStyle === "editorial"
      ? BorderStyle.DOUBLE
      : design.tableStyle === "ruled"
        ? BorderStyle.DOTTED
        : design.tableStyle === "grid"
          ? BorderStyle.SINGLE
          : BorderStyle.SINGLE;
  const borderSize = design.tableStyle === "minimal" ? 3 : design.tableStyle === "boxed" ? 10 : 6;
  const borders = {
    top: { style: borderStyle, size: borderSize, color: design.border },
    bottom: { style: borderStyle, size: borderSize, color: design.border },
    left: { style: borderStyle, size: borderSize, color: design.border },
    right: { style: borderStyle, size: borderSize, color: design.border },
  };
  const headerFill = design.style === "friendly" ? "F1F5F9" : tint(design.accent, 0.84);
  const normalizeRow = (cells: string[]): string[] => {
    const out = [...cells];
    while (out.length < header.length) out.push("");
    if (out.length > header.length) {
      const extra = out.splice(header.length - 1);
      out[header.length - 1] = extra.join(" | ");
    }
    return out;
  };
  const rowOf = (cells: string[], isHeader: boolean) =>
    new TableRow({
      tableHeader: isHeader,
      children: normalizeRow(cells).map(
        (cell) =>
          new TableCell({
            borders,
            shading: isHeader ? { type: ShadingType.CLEAR, fill: headerFill } : undefined,
            margins: { top: 40, bottom: 40, left: 50, right: 50 },
            children: [
              new Paragraph({
                children: inlineRuns(
                  cell,
                  isHeader ? { bold: true, color: design.ink } : {},
                  suggestedHighlights,
                  highlightFill,
                  warnings,
                  "Table",
                ),
                spacing: { line: 300, lineRule: "auto" },
              }),
            ],
            verticalAlign: VerticalAlign.CENTER,
          }),
      ),
    });
  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    rows: [rowOf(header, true), ...rows.map((row) => rowOf(row, false))],
  });
}

/**
 * Parse and render markdown blocks into Paragraph and Table objects.
 * Supports headings, lists, code blocks, blockquotes, tables, etc.
 */
function markdownToDocx(
  md: string,
  design: DocxPaperDesign,
  style: FlowStyle = {},
  suggestedHighlights: string[] = [],
  warnings?: DocxExportWarnings,
  field = "Lesson content",
  bodyFontSizeHalfPoints: number = DOCX_FONT_SIZE_HALF_POINTS.normal,
): (Paragraph | Table)[] {
  const out: (Paragraph | Table)[] = [];
  const shading: Shading | undefined = style.fill
    ? { type: ShadingType.CLEAR, fill: style.fill }
    : undefined;
  const border: BorderLeft | undefined = style.borderColor
    ? {
        left: { style: BorderStyle.SINGLE, size: 18, color: style.borderColor, space: 6 },
      }
    : undefined;
  const highlightFill = suggestedHighlights.length ? tint(design.accent, 0.82) : undefined;

  const lines = md.split("\n");
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) {
      i++;
      continue;
    }
    if (line.trim().startsWith("```")) {
      const buf: string[] = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith("```")) {
        buf.push(lines[i]);
        i++;
      }
      i++;
      for (const codeLine of buf) {
        out.push(
          new Paragraph({
            shading: { type: ShadingType.CLEAR, fill: design.soft },
            spacing: { after: 0 },
            children: [
              new TextRun({
                text: codeLine.length ? codeLine : " ",
                font: "Consolas",
                // Code is body-sized by the shared scale — it used to be a
                // flat 10pt, a stray size at the small/large font scales.
                size: bodyFontSizeHalfPoints,
                color: design.ink,
              }),
            ],
          }),
        );
      }
      continue;
    }
    const heading = line.match(/^(#{1,6})\s+(.*)$/);
    if (heading) {
      const level = heading[1].length;
      // h5/h6 have no Word heading style here — they render as H4 (bold,
      // via the style) rather than literally as `##### text` (M7).
      out.push(
        new Paragraph({
          heading:
            level === 1
              ? HeadingLevel.HEADING_1
              : level === 2
                ? HeadingLevel.HEADING_2
                : level === 3
                  ? HeadingLevel.HEADING_3
                  : HeadingLevel.HEADING_4,
          children: inlineRuns(heading[2], {}, suggestedHighlights, highlightFill, warnings, field),
          spacing: { before: level <= 2 ? 200 : 140, after: 80 },
          ...rtlProps(heading[2]),
        }),
      );
      i++;
      continue;
    }
    const separator = lines[i + 1] ?? "";
    if (line.trim().startsWith("|") && /^\s*\|?[\s:|-]+\|[\s:|-]*$/.test(separator)) {
      // A `\|` inside a cell is an escaped pipe, not a cell boundary (H5).
      const parse = (l: string) =>
        l
          .trim()
          .replace(/^\|/, "")
          .replace(/\|$/, "")
          .replace(/\\\|/g, "\uE000")
          .split("|")
          .map((c) => c.trim().replace(/\uE000/g, "|"));
      const header = parse(line);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && lines[i].trim().startsWith("|")) {
        rows.push(parse(lines[i]));
        i++;
      }
      // One poisoned table must not kill a 500-page export: a table that
      // throws while building becomes a placeholder + warning instead.
      try {
        out.push(mdTable(header, rows, design, suggestedHighlights, highlightFill, warnings));
      } catch {
        warnings?.add(
          field,
          `Table could not be rendered: ${truncateWithEllipsis(header.join(" | "), 80)}`,
        );
        out.push(
          new Paragraph({
            children: [
              new TextRun({
                text: "[Table could not be rendered]",
                italics: true,
                color: design.muted,
              }),
            ],
          }),
        );
      }
      out.push(new Paragraph({ spacing: { after: 80 }, children: [] }));
      continue;
    }
    if (line.trim().startsWith(">")) {
      while (i < lines.length && lines[i].trim().startsWith(">")) {
        const quoteText = lines[i].replace(/^\s*>\s?/, "");
        out.push(
          new Paragraph({
            indent: { left: 360 },
            border: {
              left: { style: BorderStyle.SINGLE, size: 18, color: design.accent, space: 10 },
            },
            children: inlineRuns(
              quoteText,
              { italics: true },
              suggestedHighlights,
              highlightFill,
              warnings,
              field,
            ),
            shading: { type: ShadingType.CLEAR, fill: design.soft },
            spacing: {
              before: 60,
              after: 60,
              line: design.lineSpacing,
              lineRule: "auto",
            },
            ...rtlProps(quoteText),
          }),
        );
        i++;
      }
      continue;
    }
    if (/^\s*[-*+]\s+/.test(line)) {
      while (i < lines.length && /^\s*[-*+]\s+/.test(lines[i])) {
        // Two spaces of indent per nesting level (M7), capped at level 8.
        const indent = lines[i].match(/^\s*/)?.[0].length ?? 0;
        const itemText = lines[i].replace(/^\s*[-*+]\s+/, "");
        out.push(
          new Paragraph({
            bullet: { level: Math.min(8, Math.floor(indent / 2)) },
            children: inlineRuns(
              itemText,
              style,
              suggestedHighlights,
              highlightFill,
              warnings,
              field,
            ),
            shading,
            border,
            indent: style.fill ? { left: 40 } : undefined,
            spacing: { after: 60, line: design.lineSpacing, lineRule: "auto" },
            ...rtlProps(itemText),
          }),
        );
        i++;
      }
      continue;
    }
    const ordered = /^\s*(\d+)[.)]\s+/;
    if (ordered.test(line)) {
      // Renumber from 1 (M7): source lists are often all `1.` by mistake.
      // Nested ordered lists keep their own counter per indent level (M7):
      // two spaces of indent per level, like the bullet branch, so a
      // sub-list restarts at 1 instead of continuing the parent's count
      // or flattening onto it.
      const counters: number[] = [];
      while (i < lines.length && ordered.test(lines[i])) {
        const indent = lines[i].match(/^\s*/)?.[0].length ?? 0;
        const level = Math.min(4, Math.floor(indent / 2));
        while (counters.length <= level) counters.push(0);
        counters.length = level + 1;
        counters[level] = (counters[level] ?? 0) + 1;
        const number = counters[level]!;
        const itemText = lines[i].replace(ordered, "");
        out.push(
          new Paragraph({
            indent: { left: 360 * (level + 1), hanging: 360 },
            children: [
              new TextRun({ text: `${number}. `, bold: true }),
              ...inlineRuns(itemText, style, suggestedHighlights, highlightFill, warnings, field),
            ],
            shading,
            border,
            spacing: { after: 60, line: design.lineSpacing, lineRule: "auto" },
            ...rtlProps(itemText),
          }),
        );
        i++;
      }
      continue;
    }
    if (/^\s*(---+|\*\*\*+|___+)\s*$/.test(line)) {
      out.push(
        new Paragraph({
          border: {
            bottom: {
              style:
                design.headingRule === "double"
                  ? BorderStyle.DOUBLE
                  : design.headingRule === "dotted"
                    ? BorderStyle.DOTTED
                    : design.headingRule === "dashed"
                      ? BorderStyle.DASHED
                      : BorderStyle.SINGLE,
              size: 12,
              color: design.accent,
              space: 4,
            },
          },
          spacing: { before: 160, after: 160 },
          children: [],
        }),
      );
      i++;
      continue;
    }
    const buf: string[] = [];
    while (
      i < lines.length &&
      lines[i].trim() &&
      !/^\s*([-*+]\s+|>|#{1,6}\s|\||```|\d+[.)]\s)/.test(lines[i]) &&
      !/^\s*(---+|\*\*\*+|___+)\s*$/.test(lines[i])
    ) {
      buf.push(lines[i].trim());
      i++;
    }
    // tables inside callouts lose their fill; paragraphs carry the shaded style
    const paraText = buf.join(" ");
    out.push(
      new Paragraph({
        children: inlineRuns(paraText, style, suggestedHighlights, highlightFill, warnings, field),
        shading,
        border,
        indent: style.fill ? { left: 40 } : undefined,
        spacing: {
          before: style.fill ? 40 : 80,
          after: style.fill ? 60 : design.paragraphAfter,
          line: design.lineSpacing,
          lineRule: "auto",
        },
        ...rtlProps(paraText),
      }),
    );
  }
  return out;
}

/* ================================================================== *
 * QUESTION RENDERING
 * ================================================================== */

/**
 * Create a metadata run for a question (type, difficulty, concept).
 * Small (0.8× body) by the shared scale — never a stray size.
 */
function metaRun(q: Question, design: DocxPaperDesign, bodyFontSizeHalfPoints: number): TextRun {
  const bits = [TYPE_LABELS[q.type], q.difficulty, q.concept].filter(Boolean).join(" · ");
  return new TextRun({
    text: `   (${bits})`,
    color: design.muted,
    size: docxTypeScale(bodyFontSizeHalfPoints).small,
  });
}

/**
 * Render a complete question with its options, blanks, or other interactive elements.
 *
 * Ordering items, matching right-hand options and the word bank are shown in
 * a seeded shuffle (H2/M10) — the stored order IS the answer, so printing
 * it would give the answer away. Multiple-choice / multiple-select options
 * are shuffled the same way, so the stored (usually correct-first) order
 * never leaks. `printableAnswer` (stored order) is what the answer key
 * uses, so the key stays correct. The seed is the question id, so a
 * re-export shuffles identically.
 */
function questionChildren(
  q: Question,
  number: number,
  design: DocxPaperDesign,
  warnings?: DocxExportWarnings,
  bodyFontSizeHalfPoints: number = DOCX_FONT_SIZE_HALF_POINTS.normal,
): Paragraph[] {
  const out: Paragraph[] = [];
  const field = `Question ${number}`;
  // Stored data is not always well-formed (a pasted import can leave
  // `options` a string, or `id` missing): coerce list fields to arrays so
  // a malformed question renders oddly instead of throwing.
  const seed = typeof q.id === "string" && q.id ? q.id : `question-${number}`;
  const options = asArray<string>(q.options);
  const items = asArray<string>(q.items);
  const pairs = asArray<{ left: string; right: string }>(q.pairs);
  const wordBank = asArray<string>(q.wordBank);
  const blanks = asArray<string>(q.blanks);
  // RTL follows the stem: an RTL question's options right-align with it (L4).
  const questionRtl = rtlProps(q.question);

  // Styled question number with background. keepNext/keepLines (M2) keep
  // the stem with its options instead of stranding it at a page bottom.
  // The number is body-sized (bold + accent is the emphasis): it used to
  // be hard-coded 24pt in the same paragraph as a 9/10/11pt stem, which
  // is exactly the "number huge, text tiny" report. The size is explicit
  // and equals the stem's effective size, so it scales with the font-size
  // option instead of floating free of it.
  out.push(
    new Paragraph({
      spacing: { before: 200, after: 80, line: 300, lineRule: "auto" },
      border: {
        top: { style: BorderStyle.SINGLE, size: 6, color: design.border, space: 2 },
      },
      keepNext: true,
      keepLines: true,
      children: [
        new TextRun({
          text: `${number}. `,
          bold: true,
          size: bodyFontSizeHalfPoints,
          color: design.accent,
        }),
        ...inlineRuns(q.question, {}, [], undefined, warnings, field),
        metaRun(q, design, bodyFontSizeHalfPoints),
      ],
      ...questionRtl,
    }),
  );
  // Every follow-up line keeps its own lines together and, except the last
  // one, stays with the line after it — a short question moves as a unit.
  const followUp = (children: ParagraphChild[], last: boolean): Paragraph =>
    new Paragraph({
      indent: { left: 360 },
      keepLines: true,
      keepNext: !last,
      children,
      ...questionRtl,
    });
  switch (q.type) {
    case "multiple-choice":
    case "multiple-select":
      seededShuffle(options, seed).forEach((option, index, all) =>
        out.push(
          followUp(
            [
              new TextRun({
                text: q.type === "multiple-select" ? "☐ " : `${LETTERS[index] ?? index + 1}. `,
                bold: q.type !== "multiple-select",
              }),
              ...inlineRuns(option, {}, [], undefined, warnings, field),
            ],
            index === all.length - 1,
          ),
        ),
      );
      break;
    case "true-false":
      out.push(followUp([new TextRun("☐ True        ☐ False")], true));
      break;
    case "ordering":
      seededShuffle(items, seed).forEach((item, index, all) =>
        out.push(
          followUp(
            [new TextRun("________  "), ...inlineRuns(item, {}, [], undefined, warnings, field)],
            index === all.length - 1,
          ),
        ),
      );
      break;
    case "matching": {
      // Both lists are seeded-shuffled: the lefts used to sit in stored
      // order while the rights shuffled, so the left-hand numbering gave
      // the pairing away. The two lists are independent — the answer key
      // still reads the stored pairs (printableAnswer), so the key stays
      // correct. Same `${seed}:matching` seed family as the rights, with
      // a `-left` suffix so the two shuffles differ.
      seededShuffle(
        pairs.map((pair) => pair.left),
        `${seed}:matching-left`,
      ).forEach((left) =>
        out.push(
          followUp(
            [new TextRun("________  "), ...inlineRuns(left, {}, [], undefined, warnings, field)],
            false,
          ),
        ),
      );
      seededShuffle(
        pairs.map((pair) => pair.right),
        `${seed}:matching`,
      ).forEach((right, index, all) =>
        out.push(
          followUp(
            [
              new TextRun({ text: `${LETTERS[index] ?? index + 1}. `, bold: true }),
              ...inlineRuns(right, {}, [], undefined, warnings, field),
            ],
            index === all.length - 1,
          ),
        ),
      );
      break;
    }
    case "word-bank": {
      if (wordBank.length) {
        out.push(
          followUp(
            [
              new TextRun({ text: "Word bank: ", bold: true }),
              ...inlineRuns(
                seededShuffle(wordBank, `${seed}:word-bank`).join(" · "),
                {},
                [],
                undefined,
                warnings,
                field,
              ),
            ],
            false,
          ),
        );
      }
      const blankCount = Math.max(1, blanks.length || 1);
      for (let blank = 0; blank < blankCount; blank++) {
        out.push(followUp([new TextRun("____________")], blank === blankCount - 1));
      }
      break;
    }
    case "fill-blank":
      // The blanks are already in the question text — no extra ruled lines
      // (M10); those belong to short-answer questions.
      break;
    default:
      for (let line = 0; line < 3; line++) {
        out.push(followUp([new TextRun("____________________")], line === 2));
      }
      break;
  }
  return out;
}

/**
 * Render a set of questions with a section heading.
 */
function questionSet(
  label: string,
  questions: Question[],
  design: DocxPaperDesign,
  warnings?: DocxExportWarnings,
  bodyFontSizeHalfPoints: number = DOCX_FONT_SIZE_HALF_POINTS.normal,
): Paragraph[] {
  const list = questions ?? [];
  if (list.length === 0) return [];
  return [
    new Paragraph({
      heading: HeadingLevel.HEADING_4,
      spacing: { before: 200, after: 60 },
      children: [new TextRun(label)],
    }),
    ...list.flatMap((q, index) =>
      safeQuestionChildren(q, index + 1, design, warnings, bodyFontSizeHalfPoints),
    ),
  ];
}

/**
 * Render answer lines with explanations for the answer key. Each line is
 * isolated (see `safeAnswerParagraph`): one bad answer cannot kill the key.
 */
function answerLines(
  questions: Question[],
  design: DocxPaperDesign,
  warnings?: DocxExportWarnings,
): Paragraph[] {
  return (questions ?? []).map((question, index) =>
    safeAnswerParagraph(question, index, design, warnings),
  );
}

/**
 * Maps a data-URL image MIME type to the `docx` ImageRun type the library can
 * embed, or `undefined` for types it cannot (WebP, SVG, …) — those fall back
 * to the `[Image]` placeholder instead of being embedded under a wrong type.
 */
export function docxImageType(mime: string): "jpg" | "png" | "gif" | "bmp" | undefined {
  switch (mime) {
    case "image/jpeg":
      return "jpg";
    case "image/png":
      return "png";
    case "image/gif":
      return "gif";
    case "image/bmp":
      return "bmp";
    default:
      return undefined;
  }
}

/**
 * True for TIFF images: by MIME type, or by magic bytes when the host
 * sends no (or a wrong) content type. TIFF is the one common format
 * `createImageBitmap` generally cannot decode, so it gets its own
 * warning in `imageChildren` instead of the silent `[Image]` placeholder.
 */
export function isTiffImage(bytes: Uint8Array, mime: string): boolean {
  if (mime === "image/tiff" || mime === "image/x-tiff") return true;
  if (bytes.length < 4) return false;
  // II*\0 (little-endian) or MM\0* (big-endian).
  return (
    (bytes[0] === 0x49 && bytes[1] === 0x49 && bytes[2] === 0x2a && bytes[3] === 0x00) ||
    (bytes[0] === 0x4d && bytes[1] === 0x4d && bytes[2] === 0x00 && bytes[3] === 0x2a)
  );
}

/** Longest side an embedded image may have; larger images are downscaled. */
const MAX_IMAGE_DIMENSION = 1200;
/** Widest/tallest an image is displayed on the page (px). */
const MAX_DISPLAY_WIDTH = 460;
const MAX_DISPLAY_HEIGHT = 480;

/**
 * Fetch image bytes from a data: URL or a remote URL. Remote fetches are
 * subject to CORS (M1): a host that does not send `Access-Control-Allow-Origin`
 * rejects the fetch, and the export falls back to the `[Image]` placeholder
 * — same-origin and CORS-enabled hosts embed fine. Returns null when the
 * image cannot be obtained at all.
 */
async function fetchImageBytes(url: string): Promise<{ bytes: Uint8Array; mime: string } | null> {
  if (url.startsWith("data:image/")) {
    const comma = url.indexOf(",");
    if (comma < 0) return null;
    const mime = url.slice(5, url.indexOf(";"));
    try {
      return {
        bytes: Uint8Array.from(atob(url.slice(comma + 1)), (c) => c.charCodeAt(0)),
        mime,
      };
    } catch {
      return null;
    }
  }
  if (/^https?:\/\//i.test(url)) {
    try {
      const response = await fetch(url);
      if (!response.ok) return null;
      const mime = response.headers.get("content-type")?.split(";")[0]?.trim() ?? "";
      return { bytes: new Uint8Array(await response.arrayBuffer()), mime };
    } catch {
      return null;
    }
  }
  return null;
}

function makeCanvas(
  width: number,
  height: number,
): {
  getContext: (kind: "2d") => { drawImage: (...args: unknown[]) => void } | null;
  convertToBlob?: (options?: { type?: string }) => Promise<Blob>;
  toBlob?: (callback: (blob: Blob | null) => void, type?: string) => void;
} | null {
  if (typeof OffscreenCanvas !== "undefined") {
    return new OffscreenCanvas(width, height) as unknown as ReturnType<typeof makeCanvas>;
  }
  if (typeof document !== "undefined") {
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    return canvas as unknown as ReturnType<typeof makeCanvas>;
  }
  return null;
}

async function canvasToBytes(
  canvas: NonNullable<ReturnType<typeof makeCanvas>>,
  mime: "image/png" | "image/jpeg",
  quality?: number,
): Promise<Uint8Array | null> {
  // `makeCanvas` returns the narrowest common shape (OffscreenCanvas in
  // workers, HTMLCanvasElement in the page); both accept a quality for
  // JPEG, so cast to the shared surface once, here.
  const drawable = canvas as unknown as {
    convertToBlob?: (options?: { type?: string; quality?: number }) => Promise<Blob>;
    toBlob?: (callback: (blob: Blob | null) => void, type?: string, quality?: number) => void;
  };
  try {
    if (typeof drawable.convertToBlob === "function") {
      const blob = await drawable.convertToBlob({ type: mime, quality });
      return new Uint8Array(await blob.arrayBuffer());
    }
    if (typeof drawable.toBlob === "function") {
      const blob = await new Promise<Blob | null>((resolve) =>
        drawable.toBlob!((b) => resolve(b), mime, quality),
      );
      return blob ? new Uint8Array(await blob.arrayBuffer()) : null;
    }
  } catch {
    return null;
  }
  return null;
}

type PreparedImage = {
  bytes: Uint8Array;
  type: "jpg" | "png" | "gif" | "bmp";
  width: number;
  height: number;
};

/**
 * Prepare image bytes for embedding (M1): decode with `createImageBitmap`,
 * rasterize anything the `docx` library cannot embed directly (WebP, SVG —
 * TIFF is generally NOT decodable by `createImageBitmap`, so a TIFF that
 * fails here falls back to a placeholder with a TIFF-specific warning in
 * `imageChildren`, naming the image and the PNG fix) to PNG via canvas, and
 * downscale/re-encode to `MAX_IMAGE_DIMENSION` so a 5 MB photo does not
 * stay 5 MB in the file.
 * Images already in an embeddable type and within the budget are embedded
 * as-is — the fetched bytes are reused, not copied. Returns `null` when the
 * image cannot be decoded at all (no `createImageBitmap` in this
 * environment, unsupported type, corrupt data) and `"oversize"` when it was
 * decoded fine but is still over `maxBytes` after downscale/re-encode, so
 * the caller can warn about the size instead of silently dropping it.
 */
async function prepareImageForEmbed(
  bytes: Uint8Array,
  mime: string,
  maxBytes: number = DOCX_MAX_IMAGE_BYTES,
): Promise<PreparedImage | "oversize" | null> {
  if (typeof createImageBitmap === "undefined") return null;
  let bitmap: { width: number; height: number; close?: () => void };
  try {
    bitmap = await createImageBitmap(new Blob([bytes.buffer as ArrayBuffer], { type: mime }));
  } catch {
    return null;
  }
  try {
    const fitted = fitImageDimensions(bitmap.width, bitmap.height, MAX_IMAGE_DIMENSION);
    const directType = docxImageType(mime);
    const withinDims = fitted.width === bitmap.width && fitted.height === bitmap.height;
    if (directType && withinDims && bytes.length <= maxBytes) {
      return { bytes, type: directType, width: bitmap.width, height: bitmap.height };
    }
    const canvas = makeCanvas(fitted.width, fitted.height);
    const context = canvas?.getContext("2d");
    if (!canvas || !context) return null;
    context.drawImage(bitmap, 0, 0, fitted.width, fitted.height);
    // A JPEG that only needs shrinking (dimensions already fit) is
    // re-encoded as JPEG — rasterizing it to PNG would usually make it
    // BIGGER, not smaller. Anything resized becomes PNG.
    const reencoded =
      mime === "image/jpeg" && withinDims
        ? await canvasToBytes(canvas, "image/jpeg", 0.82)
        : await canvasToBytes(canvas, "image/png");
    if (!reencoded) return null;
    if (reencoded.length > maxBytes) return "oversize";
    return {
      bytes: reencoded,
      type: mime === "image/jpeg" && withinDims ? "jpg" : "png",
      width: fitted.width,
      height: fitted.height,
    };
  } finally {
    bitmap.close?.();
  }
}

/**
 * Render block images embedded in the DOCX or as placeholders. Never
 * throws: a fetch/decode/embed failure, an oversized image, or a spent
 * image budget all degrade to a placeholder — with a warning entry for
 * the oversized/budget cases so the export toast can say what was skipped.
 * (Plain undecodable/CORS-blocked images keep the old silent placeholder:
 * that is the pre-existing M1 behaviour, not a skip worth alarming over.
 * TIFF is the exception: it gets a named warning and a TIFF-specific
 * placeholder, because the fix — convert to PNG — is actionable.)
 */
async function imageChildren(
  block: CourseBlock,
  design: DocxPaperDesign,
  context: {
    warnings?: DocxExportWarnings;
    imageBudget?: DocxImageBudget;
    /** Display cap for embedded images; halved in two-column exports so media stays inside its column. */
    maxDisplayWidth?: number;
    maxImageBytes?: number;
  } = {},
): Promise<Paragraph[]> {
  const placeholder = (note?: string): Paragraph[] => [
    new Paragraph({
      alignment: AlignmentType.CENTER,
      children: [
        new TextRun({
          text: note ?? (block.caption ? `[Image: ${block.caption}]` : "[Image]"),
          italics: true,
          color: design.muted,
        }),
      ],
    }),
  ];
  const label = block.caption ? `Image "${truncateWithEllipsis(block.caption, 60)}"` : "Image";
  try {
    if (!block.url) return placeholder();
    // Never decode a monster: the bitmap alone could OOM the tab.
    if (dataUrlByteLength(block.url) > DOCX_IMAGE_DECODE_LIMIT_BYTES) {
      context.warnings?.add(label, "Image skipped: too large to process (over 32 MB)");
      return placeholder();
    }
    const maxBytes = context.maxImageBytes ?? DOCX_MAX_IMAGE_BYTES;
    const fetched = await fetchImageBytes(block.url);
    if (!fetched) return placeholder();
    if (fetched.bytes.length > DOCX_IMAGE_DECODE_LIMIT_BYTES) {
      context.warnings?.add(label, "Image skipped: too large to process (over 32 MB)");
      return placeholder();
    }
    const prepared = await prepareImageForEmbed(fetched.bytes, fetched.mime, maxBytes);
    if (prepared === "oversize") {
      context.warnings?.add(
        label,
        `Image skipped: still over ${Math.round(maxBytes / 1_000_000)} MB after downscaling`,
      );
      return placeholder();
    }
    if (!prepared) {
      // A TIFF that `createImageBitmap` could not decode is not a mystery
      // failure: say so, naming the image, and say what to do about it.
      // Other undecodable images keep the old silent placeholder.
      if (isTiffImage(fetched.bytes, fetched.mime)) {
        context.warnings?.add(
          label,
          "TIFF images can't be embedded — convert to PNG and try again",
        );
        return placeholder(
          block.caption
            ? `[Image: ${block.caption} — TIFF, convert to PNG to embed]`
            : "[TIFF image — convert to PNG to embed]",
        );
      }
      return placeholder();
    }
    const image = prepared;
    if (context.imageBudget && !context.imageBudget.tryReserve(image.bytes.length)) {
      context.warnings?.add(label, "Image skipped: total image budget for this export is spent");
      return placeholder();
    }
    const maxWidth = context.maxDisplayWidth ?? MAX_DISPLAY_WIDTH;
    const scale = Math.min(1, maxWidth / image.width, MAX_DISPLAY_HEIGHT / image.height);
    return [
      new Paragraph({
        alignment: AlignmentType.CENTER,
        spacing: { before: 80, after: 80 },
        children: [
          new ImageRun({
            type: image.type,
            data: image.bytes,
            transformation: {
              width: Math.round(image.width * scale),
              height: Math.round(image.height * scale),
            },
          }),
        ],
      }),
    ];
  } catch {
    context.warnings?.add(label, "Image could not be embedded");
    return placeholder();
  }
}

/** What `blockChildren` needs beyond the blocks themselves. */
interface BlockContext {
  /** Decks by id, for activity squares (`block.markdown` is the deck id). */
  decksById?: Map<string, Deck>;
  /** The lesson/module's own questions, for checkpoint markers. */
  questions?: Question[];
  warnings?: DocxExportWarnings;
  /** Cancels the export at the next chunk boundary. */
  signal?: AbortSignal;
  /** Running total of embedded image bytes for this export. */
  imageBudget?: DocxImageBudget;
  maxDisplayWidth?: number;
  /** Per-image byte cap (default DOCX_MAX_IMAGE_BYTES). */
  maxImageBytes?: number;
  /** Body size in half-points: block titles are sized relative to it. */
  bodyFontSizeHalfPoints?: number;
}

/**
 * One markdown source, isolated: a throw anywhere inside markdown parsing
 * (a poisoned table, a pathological inline run) becomes a placeholder
 * paragraph + warning instead of killing the whole export.
 */
function safeMarkdownToDocx(
  md: string,
  design: DocxPaperDesign,
  style: FlowStyle = {},
  suggestedHighlights: string[] = [],
  warnings?: DocxExportWarnings,
  field = "Lesson content",
  bodyFontSizeHalfPoints: number = DOCX_FONT_SIZE_HALF_POINTS.normal,
): (Paragraph | Table)[] {
  try {
    return markdownToDocx(
      md ?? "",
      design,
      style,
      suggestedHighlights,
      warnings,
      field,
      bodyFontSizeHalfPoints,
    );
  } catch {
    warnings?.add(
      field,
      `Content could not be rendered: ${truncateWithEllipsis(String(md ?? "").slice(0, 80), 80)}`,
    );
    return [placeholderParagraph("[Content could not be rendered]", design)];
  }
}

/**
 * Render course blocks (markdown, callouts, images, dividers) into DOCX elements.
 * Chunked: yields to the event loop every 16 blocks and honours `signal`,
 * so a block-heavy lesson cannot freeze the tab or ignore a cancel.
 */
async function blockChildren(
  blocks: CourseBlock[],
  design: DocxPaperDesign,
  onStatus?: (message: string) => void,
  context: BlockContext = {},
): Promise<(Paragraph | Table)[]> {
  const out: (Paragraph | Table)[] = [];
  const { decksById, questions, warnings, signal, imageBudget, maxImageBytes, maxDisplayWidth } =
    context;
  // Block titles are small labels, like the print preview's 0.74em
  // small-caps callout titles — never larger than the body text, and
  // certainly never larger than the H1 (body × 1.8). They used to be a
  // flat 22pt, bigger than every heading in the document.
  const bodyFontSizeHalfPoints =
    context.bodyFontSizeHalfPoints ?? DOCX_FONT_SIZE_HALF_POINTS.normal;
  const list = blocks ?? [];
  for (const [blockIndex, block] of list.entries()) {
    if (blockIndex > 0 && blockIndex % 16 === 0) {
      throwIfAborted(signal);
      await yieldToEventLoop();
    }
    if (!block || typeof block !== "object") {
      warnings?.add(`Block ${blockIndex + 1}`, "Block could not be rendered");
      out.push(placeholderParagraph(`[Block ${blockIndex + 1} could not be rendered]`, design));
      continue;
    }
    if (block.type === "checkpoint") {
      // M3: the checkpoint keeps its inline position as a marker. The
      // question itself is still rendered at the end under "Check your
      // understanding", so the marker names it instead of duplicating it
      // (duplicating would also break the answer-key numbering).
      const index = questions?.findIndex((q) => q?.id === block.questionId) ?? -1;
      out.push(
        new Paragraph({
          shading: { type: ShadingType.CLEAR, fill: tint(design.accent, 0.94) },
          border: {
            left: { style: BorderStyle.SINGLE, size: 18, color: design.accent, space: 8 },
          },
          indent: { left: 60 },
          spacing: { before: 120, after: 80, line: 300, lineRule: "auto" },
          children: [
            new TextRun({
              text: index >= 0 ? `◆ Checkpoint · Question ${index + 1}` : "◆ Checkpoint",
              bold: true,
              color: design.accent,
            }),
            new TextRun({
              text:
                index >= 0
                  ? " — see “Check your understanding” below"
                  : " — question not found in this lesson",
              italics: true,
              color: design.muted,
            }),
          ],
        }),
      );
      continue;
    }
    if (block.type === "activity") {
      // H3: an activity square renders as a callout-style "Practice · {deck
      // title}" paragraph, exactly like the print preview — it used to
      // vanish from the .docx entirely, deck and all.
      const deckId = activityDeckId(block);
      const deck = deckId ? decksById?.get(deckId) : undefined;
      const label = block.title || deck?.title || "Linked deck";
      out.push(
        new Paragraph({
          shading: { type: ShadingType.CLEAR, fill: tint(design.accent, 0.94) },
          border: {
            left: { style: BorderStyle.SINGLE, size: 24, color: design.accent, space: 8 },
          },
          indent: { left: 60 },
          spacing: { before: 160, after: 40, line: 300, lineRule: "auto" },
          children: [
            new TextRun({
              text: `Practice · ${label}`,
              bold: true,
              size: bodyFontSizeHalfPoints,
              color: design.accent,
            }),
          ],
        }),
      );
      out.push(
        new Paragraph({
          shading: { type: ShadingType.CLEAR, fill: tint(design.accent, 0.94) },
          border: {
            left: { style: BorderStyle.SINGLE, size: 24, color: design.accent, space: 8 },
          },
          indent: { left: 60 },
          spacing: { before: 0, after: 80, line: 300, lineRule: "auto" },
          children: [
            new TextRun({
              text: deck
                ? `${deck.subject} · ${deck.questions?.length ?? 0} cards ready to study`
                : "Relink this activity to a deck in the module editor.",
              color: design.muted,
            }),
          ],
        }),
      );
      continue;
    }
    if (block.type === "markdown") {
      out.push(
        ...safeMarkdownToDocx(
          block.markdown ?? "",
          design,
          {},
          block.highlightedText,
          warnings,
          undefined,
          bodyFontSizeHalfPoints,
        ),
      );
    } else if (block.type === "callout" || block.type === "example") {
      const toneName = block.type === "example" ? "example" : (block.tone ?? "info");
      const onAccent = toneName === "info" || toneName === "tip" || toneName === "definition";
      const tone = CALLOUT_TONES[toneName] ?? CALLOUT_TONES.info!;
      // Info and definition notes take the paper's identity colour, exactly
      // like the preview's `border-primary` / `bg-primary` treatment.
      const border = onAccent ? design.accent : tone.border;
      const fill = onAccent
        ? tint(design.accent, toneName === "info" ? 0.94 : 0.9)
        : tint(tone.from, 0.88);
      const label = onAccent ? design.accent : tone.label;
      // Better padding and styling for callouts
      out.push(
        new Paragraph({
          shading: { type: ShadingType.CLEAR, fill },
          border: {
            left: { style: BorderStyle.SINGLE, size: 24, color: border, space: 8 },
          },
          indent: { left: 60, firstLine: 0 },
          spacing: { before: 160, after: 80, line: 300, lineRule: "auto" },
          children: [
            new TextRun({
              text: block.title || (block.type === "example" ? "Example" : "Note"),
              bold: true,
              // A small bold label, like the preview's small-caps callout
              // title — the scale's small size (0.8× body).
              size: docxTypeScale(bodyFontSizeHalfPoints).small,
              allCaps: true,
              color: label,
            }),
          ],
        }),
      );
      out.push(
        ...safeMarkdownToDocx(
          block.markdown ?? "",
          design,
          { fill, borderColor: border },
          block.highlightedText,
          warnings,
          undefined,
          bodyFontSizeHalfPoints,
        ),
      );
    } else if (isContentBlockType(block.type)) {
      // Text/graphic blocks export in their revealed plain-text form,
      // matching print: steps shown, answers marked.
      out.push(
        ...safeMarkdownToDocx(
          contentBlockPlainText(block),
          design,
          {},
          undefined,
          warnings,
          undefined,
          bodyFontSizeHalfPoints,
        ),
      );
    } else if (block.type === "image") {
      onStatus?.("Embedding image…");
      out.push(
        ...(await imageChildren(block, design, {
          warnings,
          imageBudget,
          maxImageBytes,
          maxDisplayWidth,
        })),
      );
    } else if (block.type === "divider") {
      // Better styled divider with more breathing room
      out.push(
        new Paragraph({
          border: {
            bottom: { style: BorderStyle.SINGLE, size: 12, color: design.accent, space: 4 },
          },
          spacing: { before: 160, after: 160 },
          children: [],
        }),
      );
    }
  }
  return out;
}

/* ================================================================== *
 * COURSE AND MODULE EXPORTS
 * ================================================================== */

/**
 * Render the cover page content for a course.
 */
function coverChildren(
  course: Course,
  progress: CourseProgress | undefined,
  design: DocxPaperDesign,
  options: CoursePrintOptions,
  dims: PaperDims,
  warnings?: DocxExportWarnings,
): (Paragraph | Table)[] {
  const stats = courseStats(course, progress);
  const themed = options.coverStyle === "book";
  const ink = themed ? design.cover.ink : design.ink;
  const muted = themed ? design.cover.muted : design.muted;
  const line = themed ? design.cover.line : design.border;
  const subject = `${course.subject}${course.level ? ` · ${course.level}` : ""}`;
  // Every cover size comes from the one shared scale, keyed off the body
  // size — the title/subject/stats keep their display treatment (a cover
  // is a poster), but they now move with the font-size option instead of
  // being flat point sizes that ignore it.
  const scale = docxTypeScale(docxBodyFontSizeHalfPoints(options.fontScale, options.fontSizePt));
  const out: (Paragraph | Table)[] = [];

  out.push(
    new Paragraph({
      spacing: { after: 240 },
      border: {
        bottom: { style: BorderStyle.SINGLE, size: 28, color: design.accent, space: 8 },
      },
      children: [],
    }),
    new Paragraph({
      spacing: { after: 40 },
      children: [
        new TextRun({ text: `${course.emoji || "📘"}  `, size: scale.coverEmoji }),
        ...inlineRuns(
          subject,
          { bold: true, color: ink, size: scale.coverSubject, allCaps: true },
          [],
          undefined,
          warnings,
          "Cover",
        ),
      ],
    }),
    new Paragraph({
      spacing: { after: 0 },
      children: [
        new TextRun({
          text: "Knowly study pack",
          color: muted,
          size: scale.coverEyebrow,
          allCaps: true,
        }),
      ],
    }),
    // breathing room, so the title block sits where the cover centres it
    new Paragraph({ spacing: { before: Math.round(dims.height * 0.2 * 15) }, children: [] }),
    new Paragraph({
      spacing: { after: 240, line: 320, lineRule: "auto" },
      children: inlineRuns(
        course.title,
        { bold: true, color: ink, size: scale.coverTitle },
        [],
        undefined,
        warnings,
        "Cover",
      ),
    }),
  );

  if (course.description) {
    out.push(
      new Paragraph({
        spacing: { after: 160 },
        children: [
          ...inlineRuns(
            course.description,
            { italics: true, color: muted, size: scale.coverDescription },
            [],
            undefined,
            warnings,
            "Cover",
          ),
        ],
      }),
    );
  }

  // The plain cover lists the outcomes, like its paper counterpart.
  if (!themed) {
    for (const objective of course.objectives.slice(0, 5)) {
      out.push(
        new Paragraph({
          spacing: { after: 40 },
          indent: { left: 240, hanging: 240 },
          children: [
            new TextRun({ text: "•  ", color: design.accent, bold: true }),
            ...inlineRuns(
              objective,
              { color: design.ink, size: scale.body },
              [],
              undefined,
              warnings,
              "Cover",
            ),
          ],
        }),
      );
    }
    // The cover shows five objectives at most — say how many more are
    // inside, instead of letting the list pass for the whole set.
    if (course.objectives.length > 5) {
      out.push(
        new Paragraph({
          spacing: { after: 40 },
          indent: { left: 240 },
          children: [
            new TextRun({
              text: `+${course.objectives.length - 5} more objectives inside`,
              italics: true,
              color: muted,
              size: scale.body,
            }),
          ],
        }),
      );
    }
  }

  // The classic cover matches its printed counterpart: the white sheet
  // carries the same contents strip as CoverBodyClassic (numbered lessons
  // in order). The strip is classic-theme only, like the paper one; the
  // full Contents page still follows after the cover.
  if (options.coverStyle === "classic" && (options.theme ?? "classic") === "classic") {
    const lessons = course.modules.flatMap((module) => module.lessons);
    if (lessons.length > 0) {
      out.push(
        new Paragraph({
          spacing: { before: 200, after: 80 },
          children: [
            new TextRun({
              text: "Contents",
              bold: true,
              color: muted,
              size: scale.caption,
              allCaps: true,
            }),
          ],
        }),
      );
      lessons.forEach((lesson, index) => {
        out.push(
          new Paragraph({
            spacing: { after: 20 },
            children: [
              new TextRun({
                text: `${String(index + 1).padStart(2, "0")}  `,
                bold: true,
                color: muted,
                size: scale.body,
              }),
              ...inlineRuns(
                lesson.title,
                { color: ink, size: scale.body },
                [],
                undefined,
                warnings,
                "Cover",
              ),
            ],
          }),
        );
      });
    }
  }

  out.push(
    new Paragraph({
      spacing: { before: Math.round(dims.height * 0.08 * 15), after: 160 },
      border: { bottom: { style: BorderStyle.SINGLE, size: 12, color: line, space: 6 } },
      children: [],
    }),
  );

  const statPairs: [string, string | number][] = [
    ["Modules", course.modules.length],
    ["Lessons", stats.lessons],
    ["Questions", stats.questions],
    ["Assessments", stats.assessments],
    ["Minutes", course.estimatedMinutes ?? "—"],
    ["Progress", `${stats.percent}%`],
  ];
  const statRuns: TextRun[] = [];
  statPairs.forEach(([label, value], index) => {
    // Stat values stay big on purpose — a cover stat is a display number,
    // not body text — but the size now comes from the scale (2.4× body)
    // instead of a flat 24pt, so it moves with the font-size option. The
    // labels are the cover eyebrow size (1.8× body).
    if (index > 0) statRuns.push(new TextRun({ text: "    ", size: scale.coverEyebrow }));
    statRuns.push(
      new TextRun({ text: String(value), bold: true, color: ink, size: scale.coverStatValue }),
    );
    statRuns.push(
      new TextRun({ text: ` ${label}`, color: muted, size: scale.coverEyebrow, allCaps: true }),
    );
  });
  out.push(
    new Paragraph({ spacing: { after: 100, line: 300, lineRule: "auto" }, children: statRuns }),
  );

  if (course.tags.length > 0) {
    out.push(
      new Paragraph({
        spacing: { after: 80 },
        children: course.tags.flatMap((tag, index) => [
          ...(index > 0 ? [new TextRun({ text: "  ·  ", color: muted, size: scale.caption })] : []),
          ...inlineRuns(tag, { color: ink, size: scale.caption }, [], undefined, warnings, "Cover"),
        ]),
      }),
    );
  }

  out.push(
    new Paragraph({
      children: [
        new TextRun({
          text: "Printed study pack · generated with Knowly",
          color: muted,
          size: scale.small,
          allCaps: true,
        }),
      ],
    }),
  );

  return out;
}

/**
 * Export a complete course to DOCX format, including modules, lessons,
 * assessments, answer key, and optional cover/contents. Chunked: yields
 * to the event loop after every lesson (with real section counts on
 * `onStatus`) and honours `runOpts.signal`, so a 500-page course neither
 * freezes the tab nor ignores a cancel.
 */
export async function courseDocxBlob(
  course: Course,
  progress: CourseProgress | undefined,
  decks: Deck[],
  options: CoursePrintOptions,
  onStatus?: (message: string) => void,
  warnings?: DocxExportWarnings,
  runOpts?: DocxExportRunOptions,
): Promise<Blob> {
  const signal = runOpts?.signal;
  throwIfAborted(signal);
  const imageBudget = new DocxImageBudget(runOpts?.totalImageBytes ?? DOCX_TOTAL_IMAGE_BYTES);
  const maxImageBytes = runOpts?.maxImageBytes ?? DOCX_MAX_IMAGE_BYTES;
  const design = resolveDocxDesign({
    theme: options.theme,
    palette: options.palette,
    fallbackAccent: resolveHex(course.color),
    style: options.printStyle,
  });
  const dims = docxPageGeometry(options).dims;
  const modules = course.modules ?? [];
  // Body size + shared scale for this export: question numbers, metas,
  // TOC furniture and code blocks all derive from it.
  const bodyFontSizeHalfPoints = docxBodyFontSizeHalfPoints(options.fontScale, options.fontSizePt);
  const scale = docxTypeScale(bodyFontSizeHalfPoints);

  onStatus?.("Gathering course content…");

  // Preflight: counts + size up front, so a photo-heavy course warns
  // instead of silently producing a 100 MB file.
  reportPreflight(estimateCourseDocx(course), onStatus);

  const children: (Paragraph | Table)[] = [];
  const pushAll = (parts: (Paragraph | Table)[]) => {
    for (const part of parts) children.push(part);
  };
  // H4: page breaks are controlled ONLY at call sites now (the Heading 1
  // style no longer breaks). `brokePage` tracks an explicit break so the
  // next heading does not add a second one on top of it.
  let brokePage = false;
  const newPage = () => {
    children.push(new Paragraph({ children: [new PageBreak()] }));
    brokePage = true;
  };

  /* cover */
  if (options.includeCover) {
    onStatus?.("Creating cover page…");
    pushAll(coverChildren(course, progress, design, options, dims, warnings));
    // a compact hero shares page 1 with the contents that follow
    if (options.heroLayout !== "compact") newPage();
  }
  // Cover stays full-width in two-column Word export (continuous
  // section break after it); everything after flows in columns.
  const coverChildCount = children.length;

  /* contents */
  if (options.includeToc) {
    onStatus?.("Generating table of contents…");
    // M11: a static contents list, not a live TOC field. The field is empty
    // until updated — Word auto-updates it on open, but LibreOffice and
    // Google Docs ignore it, so the TOC showed as empty there. Static
    // entries work everywhere (without page numbers: Word paginates this
    // file when it opens it, so no page number written here could be right).
    // The "Contents" title is a styled paragraph, not a heading, so it does
    // not list itself.
    children.push(
      new Paragraph({
        spacing: { after: 160 },
        children: [
          new TextRun({ text: "Contents", bold: true, size: scale.heading1, color: design.accent }),
        ],
      }),
    );
    for (const [moduleIndex, module] of modules.entries()) {
      if (!module || typeof module !== "object") continue;
      children.push(
        new Paragraph({
          spacing: { after: 30 },
          children: inlineRuns(
            `Module ${moduleIndex + 1} · ${module.title}`,
            { bold: true },
            [],
            undefined,
            warnings,
            "Contents",
          ),
        }),
      );
      for (const [lessonIndex, lesson] of (module.lessons ?? []).entries()) {
        if (!lesson || typeof lesson !== "object") continue;
        children.push(
          new Paragraph({
            indent: { left: 360 },
            spacing: { after: 30 },
            children: inlineRuns(
              `Lesson ${lessonIndex + 1} · ${lesson.title}`,
              {},
              [],
              undefined,
              warnings,
              "Contents",
            ),
          }),
        );
      }
    }
    if (course.finalExam?.questions.length) {
      children.push(
        new Paragraph({
          spacing: { after: 30 },
          children: inlineRuns(
            `Final exam · ${course.finalExam.title}`,
            { bold: true },
            [],
            undefined,
            warnings,
            "Contents",
          ),
        }),
      );
    }
    if (options.includeAnswerKey) {
      children.push(
        new Paragraph({
          spacing: { after: 30 },
          children: [new TextRun({ text: "Answer key", bold: true })],
        }),
      );
    }
    children.push(
      new Paragraph({
        spacing: { before: 160 },
        children: [
          new TextRun({
            text: "Contents lists the sections in order. Page numbers are not shown: Word paginates this file when it opens it.",
            italics: true,
            color: design.muted,
            size: scale.caption,
          }),
        ],
      }),
    );
    // Feature #135 parity: the print contents page carries the
    // course-level objectives ("What you'll learn"), but the DOCX only
    // listed them on the plain cover — under the default book cover (and
    // with no cover at all) they vanished from the file entirely. They
    // ride on the Contents page here, in full, like print does.
    if (course.objectives.length > 0 && (options.coverStyle === "book" || !options.includeCover)) {
      children.push(
        new Paragraph({
          heading: HeadingLevel.HEADING_2,
          spacing: { before: 200, after: 40 },
          children: [new TextRun("What you'll learn")],
        }),
      );
      for (const objective of course.objectives) {
        children.push(
          new Paragraph({
            bullet: { level: 0 },
            spacing: { after: 30 },
            children: inlineRuns(objective, {}, [], undefined, warnings, "Course objectives"),
          }),
        );
      }
    }
    if (options.breaks !== "lessons") newPage();
    // With breaks === "lessons" there is no break after the TOC, so the TOC
    // content now occupies the current page and the first module heading
    // must break on its own (the cover break above must not suppress it).
    else brokePage = false;
  }

  // Feature #135 parity, no-TOC case: with no Contents page the objectives
  // still need a home when the cover did not list them (book cover, or no
  // cover). They go here, ahead of Module 1, and `brokePage` is cleared so
  // the module heading still breaks onto its own page per `breaks`.
  if (
    !options.includeToc &&
    course.objectives.length > 0 &&
    (options.coverStyle === "book" || !options.includeCover)
  ) {
    children.push(
      new Paragraph({
        heading: HeadingLevel.HEADING_2,
        spacing: { before: 200, after: 40 },
        children: [new TextRun("What you'll learn")],
      }),
    );
    for (const objective of course.objectives) {
      children.push(
        new Paragraph({
          bullet: { level: 0 },
          spacing: { after: 30 },
          children: inlineRuns(objective, {}, [], undefined, warnings, "Course objectives"),
        }),
      );
    }
    brokePage = false;
  }

  /* modules */
  const deckById = new Map(decks.map((deck) => [deck.id, deck]));
  const printedDecks = new Set<string>();
  const answeredDecks = new Set<string>();

  const pushDeck = (ids: string[], breakBeforeLessons: boolean) => {
    for (const id of ids) {
      const deck = deckById.get(id);
      if (!deck || !deck.questions?.length || printedDecks.has(id)) continue;
      printedDecks.add(id);
      children.push(
        new Paragraph({
          heading: HeadingLevel.HEADING_3,
          pageBreakBefore: breakBeforeLessons,
          spacing: { before: 200, after: 40 },
          children: inlineRuns(
            `Practice deck · ${deck.title}`,
            {},
            [],
            undefined,
            warnings,
            "Practice deck",
          ),
        }),
      );
      if (deck.description) {
        children.push(
          new Paragraph({
            spacing: { after: 80 },
            children: inlineRuns(
              deck.description,
              { color: design.muted },
              [],
              undefined,
              warnings,
              "Practice deck",
            ),
          }),
        );
      }
      deck.questions.forEach((question, index) =>
        children.push(
          ...safeQuestionChildren(question, index + 1, design, warnings, bodyFontSizeHalfPoints),
        ),
      );
    }
  };

  // Running count for the chunked progress messages below.
  let renderedQuestions = 0;
  for (const [moduleIndex, module] of modules.entries()) {
    throwIfAborted(signal);
    if (!module || typeof module !== "object") {
      warnings?.add(`Module ${moduleIndex + 1}`, "Module could not be rendered");
      continue;
    }
    // 10–50% of the job is gathering module content, weighted by module
    // index (L1: the percentage tracks real module progress, not a timer).
    const progressPercent = Math.round((moduleIndex / modules.length) * 40 + 10);
    onStatus?.(
      `Processing content: ${progressPercent}% (Module ${moduleIndex + 1}/${modules.length})`,
    );
    // H4/M5: break before a module only when something is already on the
    // page, no break was just emitted (cover/TOC), and breaks is not "flow".
    const breakBeforeModule = options.breaks !== "flow" && children.length > 0 && !brokePage;
    children.push(
      new Paragraph({
        heading: HeadingLevel.HEADING_1,
        pageBreakBefore: breakBeforeModule,
        spacing: { after: 80 },
        children: inlineRuns(
          `Module ${moduleIndex + 1} · ${module.title}`,
          {},
          [],
          undefined,
          warnings,
          "Module heading",
        ),
      }),
    );
    brokePage = false;
    if (module.summary) {
      pushAll(
        safeMarkdownToDocx(
          module.summary,
          design,
          {},
          [],
          warnings,
          "Module summary",
          bodyFontSizeHalfPoints,
        ),
      );
    }
    for (const objective of module.objectives ?? []) {
      children.push(
        new Paragraph({
          bullet: { level: 0 },
          spacing: { after: 30 },
          children: inlineRuns(objective, {}, [], undefined, warnings, "Module objective"),
        }),
      );
    }

    const lessons = module.lessons ?? [];
    for (const [lessonIndex, lesson] of lessons.entries()) {
      throwIfAborted(signal);
      if (!lesson || typeof lesson !== "object") {
        warnings?.add(`Lesson ${lessonIndex + 1}`, "Lesson could not be rendered");
        continue;
      }
      children.push(
        new Paragraph({
          heading: HeadingLevel.HEADING_2,
          pageBreakBefore: options.breaks === "lessons",
          spacing: { before: 240, after: 60 },
          children: inlineRuns(
            `Lesson ${lessonIndex + 1} · ${lesson.title}`,
            {},
            [],
            undefined,
            warnings,
            "Lesson heading",
          ),
        }),
      );
      const meta = [
        `Lesson ${lessonIndex + 1}`,
        lesson.estimatedMinutes ? `${lesson.estimatedMinutes} min` : null,
      ]
        .filter(Boolean)
        .join(" · ");
      children.push(
        new Paragraph({
          spacing: { after: 80 },
          children: [
            new TextRun({ text: meta, color: design.muted, size: scale.small, allCaps: true }),
          ],
        }),
      );
      if (lesson.summary) {
        pushAll(
          safeMarkdownToDocx(
            lesson.summary,
            design,
            {},
            [],
            warnings,
            "Lesson summary",
            bodyFontSizeHalfPoints,
          ),
        );
      }
      for (const objective of lesson.objectives ?? []) {
        children.push(
          new Paragraph({
            bullet: { level: 0 },
            spacing: { after: 30 },
            children: inlineRuns(objective, {}, [], undefined, warnings, "Lesson objective"),
          }),
        );
      }

      pushAll(
        await blockChildren(lesson.blocks, design, onStatus, {
          decksById: deckById,
          questions: lesson.questions,
          warnings,
          signal,
          imageBudget,
          maxImageBytes,
          maxDisplayWidth: options.columns === 2 ? MAX_DISPLAY_WIDTH / 2 : undefined,
          bodyFontSizeHalfPoints: docxBodyFontSizeHalfPoints(options.fontScale, options.fontSizePt),
        }),
      );
      renderedQuestions += lesson.questions?.length ?? 0;
      // Chunk boundary: yield to the event loop after every lesson so the
      // tab stays alive on a 500-page course, and report real counts.
      onStatus?.(
        `Processing content: ${Math.round(((moduleIndex + (lessonIndex + 1) / Math.max(1, lessons.length)) / Math.max(1, modules.length)) * 40 + 10)}% (Module ${moduleIndex + 1}/${modules.length} · Lesson ${lessonIndex + 1}/${lessons.length} · ${renderedQuestions} questions)`,
      );
      await yieldToEventLoop();
      throwIfAborted(signal);

      const lessonState = progress?.lessons[lesson.id];
      if (lessonState?.notes && options.includeNotes) {
        children.push(
          new Paragraph({
            border: { left: { style: BorderStyle.SINGLE, size: 18, color: design.rule, space: 6 } },
            indent: { left: 40 },
            spacing: { before: 140, after: 60 },
            children: [new TextRun({ text: "Lesson notes", bold: true, color: design.muted })],
          }),
        );
        pushAll(
          safeMarkdownToDocx(
            lessonState.notes,
            design,
            { borderColor: design.rule, italics: true },
            [],
            warnings,
            "Lesson notes",
            bodyFontSizeHalfPoints,
          ),
        );
      }

      pushAll(
        questionSet(
          "Check your understanding",
          lesson.questions,
          design,
          warnings,
          bodyFontSizeHalfPoints,
        ),
      );
    }

    if (module.quiz?.questions.length) {
      children.push(
        new Paragraph({
          heading: HeadingLevel.HEADING_2,
          spacing: { before: 240, after: 40 },
          pageBreakBefore: options.breaks === "lessons",
          children: inlineRuns(
            `Module quiz · ${module.quiz.title}`,
            {},
            [],
            undefined,
            warnings,
            "Module quiz",
          ),
        }),
      );
      children.push(
        new Paragraph({
          spacing: { after: 80 },
          children: [
            new TextRun({
              text: `${module.quiz.questions.length} questions · pass at ${module.quiz.passingScore}%${module.quiz.timeLimitMinutes ? ` · ${module.quiz.timeLimitMinutes} min` : ""}`,
              color: design.muted,
              size: scale.small,
              allCaps: true,
            }),
          ],
        }),
      );
      module.quiz.questions.forEach((question, index) =>
        children.push(
          ...safeQuestionChildren(question, index + 1, design, warnings, bodyFontSizeHalfPoints),
        ),
      );
    }

    // H3: activity squares link decks too (deck id in block.markdown), so
    // their decks print even when not in linkedDeckIds.
    const moduleActivityDeckIds = (module.lessons ?? []).flatMap((lesson) =>
      activityDeckIds(lesson.blocks ?? []),
    );
    pushDeck(
      [...(module.linkedDeckIds ?? []), ...moduleActivityDeckIds],
      options.breaks === "lessons",
    );
    // Yield between modules too: a module with many lessons already yields
    // per lesson, but a lesson-free module would otherwise never yield.
    await yieldToEventLoop();
    throwIfAborted(signal);
  }

  /* final exam */
  if (course.finalExam?.questions.length) {
    children.push(
      new Paragraph({
        heading: HeadingLevel.HEADING_1,
        pageBreakBefore: children.length > 0,
        spacing: { after: 40 },
        children: inlineRuns(
          `Final exam · ${course.finalExam.title}`,
          {},
          [],
          undefined,
          warnings,
          "Final exam",
        ),
      }),
      new Paragraph({
        spacing: { after: 100 },
        children: [
          new TextRun({
            text: `${course.finalExam.questions.length} questions · pass at ${course.finalExam.passingScore}%${course.finalExam.timeLimitMinutes ? ` · ${course.finalExam.timeLimitMinutes} min` : ""}`,
            color: design.muted,
            size: scale.small,
            allCaps: true,
          }),
        ],
      }),
    );
    course.finalExam.questions.forEach((question, index) =>
      children.push(
        ...safeQuestionChildren(question, index + 1, design, warnings, bodyFontSizeHalfPoints),
      ),
    );
  }

  /* course practice decks */
  pushDeck(course.linkedDeckIds ?? [], options.breaks === "lessons");

  /* answer key */
  if (options.includeAnswerKey) {
    children.push(
      new Paragraph({
        heading: HeadingLevel.HEADING_1,
        pageBreakBefore: children.length > 0,
        spacing: { after: 120 },
        children: [new TextRun("Answer key")],
      }),
    );
    // The key is built module by module with a yield between modules, so
    // it cannot become one long synchronous stretch on a huge course.
    for (const [moduleIndex, module] of modules.entries()) {
      throwIfAborted(signal);
      if (!module || typeof module !== "object") continue;
      children.push(
        new Paragraph({
          heading: HeadingLevel.HEADING_2,
          spacing: { before: 200, after: 40 },
          children: inlineRuns(
            `Module ${moduleIndex + 1} · ${module.title}`,
            {},
            [],
            undefined,
            warnings,
            "Answer key",
          ),
        }),
      );
      (module.lessons ?? []).forEach((lesson) => {
        if (!lesson || !lesson.questions?.length) return;
        children.push(
          new Paragraph({
            heading: HeadingLevel.HEADING_3,
            spacing: { before: 140, after: 40 },
            children: inlineRuns(
              `Lesson · ${lesson.title}`,
              {},
              [],
              undefined,
              warnings,
              "Answer key",
            ),
          }),
        );
        children.push(...answerLines(lesson.questions, design, warnings));
      });
      if (module.quiz?.questions.length) {
        children.push(
          new Paragraph({
            heading: HeadingLevel.HEADING_3,
            spacing: { before: 140, after: 40 },
            children: inlineRuns(
              `Module quiz · ${module.quiz.title}`,
              {},
              [],
              undefined,
              warnings,
              "Answer key",
            ),
          }),
        );
        children.push(...answerLines(module.quiz.questions, design, warnings));
      }
      // Activity-linked decks get their answers too (H3).
      [
        ...(module.linkedDeckIds ?? []),
        ...(module.lessons ?? []).flatMap((l) => activityDeckIds(l.blocks ?? [])),
      ].forEach((id) => {
        const deck = deckById.get(id);
        if (!deck || !deck.questions?.length || answeredDecks.has(id)) return;
        answeredDecks.add(id);
        children.push(
          new Paragraph({
            heading: HeadingLevel.HEADING_3,
            spacing: { before: 140, after: 40 },
            children: inlineRuns(
              `Practice deck · ${deck.title}`,
              {},
              [],
              undefined,
              warnings,
              "Answer key",
            ),
          }),
        );
        children.push(...answerLines(deck.questions, design, warnings));
      });
      await yieldToEventLoop();
    }
    if (course.finalExam?.questions.length) {
      children.push(
        new Paragraph({
          heading: HeadingLevel.HEADING_2,
          spacing: { before: 200, after: 40 },
          children: inlineRuns(
            `Final exam · ${course.finalExam.title}`,
            {},
            [],
            undefined,
            warnings,
            "Answer key",
          ),
        }),
      );
      children.push(...answerLines(course.finalExam.questions, design, warnings));
    }
    course.linkedDeckIds?.forEach((id) => {
      const deck = deckById.get(id);
      if (!deck || !deck.questions?.length || answeredDecks.has(id)) return;
      answeredDecks.add(id);
      children.push(
        new Paragraph({
          heading: HeadingLevel.HEADING_2,
          spacing: { before: 200, after: 40 },
          children: inlineRuns(
            `Practice deck · ${deck.title}`,
            {},
            [],
            undefined,
            warnings,
            "Answer key",
          ),
        }),
      );
      children.push(...answerLines(deck.questions, design, warnings));
    });
  }

  onStatus?.("Rendering the paper design (60%)…");
  throwIfAborted(signal);
  const art = await buildDocxPaperArt(design, dims, {
    cover: options.includeCover && options.coverStyle === "book",
    wash: true,
  });

  onStatus?.("Assembling the Word document…");
  return assembleDocx({
    title: course.title,
    description: course.description,
    children,
    options,
    design,
    art,
    footerLeft: course.title,
    runningHeader: options.runningHeader ? course.title : null,
    coverDark: Boolean(options.includeCover && options.coverStyle === "book" && art.cover),
    singleColumnPrefixCount: coverChildCount,
    onStatus,
    warnings,
    signal,
  });
}

/**
 * Split export for the biggest courses: one .docx per module, zipped
 * together (JSZip, the same dynamic-import pattern document-extraction
 * uses — no new dependency). Each part is a single-module course built by
 * `courseDocxBlob`, so every part gets the chunked build, the per-question
 * isolation and the image budgets for free. The cover goes on part 1 only,
 * each part carries its own answer key for its module, and the final exam
 * (if any) rides in the last part. The route offers this when the
 * preflight estimate recommends splitting.
 */
export async function courseDocxSplitZip(
  course: Course,
  progress: CourseProgress | undefined,
  decks: Deck[],
  options: CoursePrintOptions,
  onStatus?: (message: string) => void,
  warnings?: DocxExportWarnings,
  runOpts?: DocxExportRunOptions,
): Promise<Blob> {
  const modules = course.modules ?? [];
  if (modules.length < 2) {
    throw new Error(
      "Splitting needs at least two modules — export this course as one file instead.",
    );
  }
  const signal = runOpts?.signal;
  throwIfAborted(signal);
  const JSZip = (await import("jszip")).default;
  const zip = new JSZip();
  for (const [index, module] of modules.entries()) {
    throwIfAborted(signal);
    const partNumber = index + 1;
    onStatus?.(
      `Building part ${partNumber} of ${modules.length}… (${Math.round(((index + 1) / modules.length) * 90)}%)`,
    );
    const partCourse: Course = {
      ...course,
      modules: [module],
      // The final exam and the course-level decks belong in the last part.
      finalExam: index === modules.length - 1 ? course.finalExam : undefined,
      linkedDeckIds: index === modules.length - 1 ? (course.linkedDeckIds ?? []) : [],
    };
    const part = await courseDocxBlob(
      partCourse,
      progress,
      decks,
      {
        ...options,
        includeCover: index === 0 && options.includeCover,
        includeToc: false,
      },
      onStatus,
      warnings,
      runOpts,
    );
    zip.file(
      `${String(partNumber).padStart(2, "0")} - ${sanitizeDocxFilename(module.title, "module")}.docx`,
      part,
    );
    await yieldToEventLoop();
  }
  onStatus?.("Zipping the parts… (95%)");
  throwIfAborted(signal);
  // DEFLATE, not JSZip's STORE default: the parts are whole .docx files,
  // and storing them raw would bloat the zip and leave their inner zip
  // signatures visible to naive zip scanners.
  return zip.generateAsync({ type: "blob", compression: "DEFLATE" });
}

/**
 * Export module options type.
 */
export interface ModuleDocxOptions {
  /** Two-column body flow; the title block stays full-width. */
  columns?: PaperColumns;
  paper: PaperSizeId;
  orientation: PaperOrientation;
  /** User-defined sheet, used when `paper` is "custom". */
  customPaper?: CustomPaperSize;
  /** Per-side content margins in mm; the old 0.5in default when unset. */
  margins?: PrintMarginsMm;
  /** Legacy uniform margin; `margins` wins when both are set. */
  marginMm?: number;
  fontScale: PaperFontScale;
  /** Word-style point size that wins over `fontScale` when set. */
  fontSizePt?: number;
  typeface: PaperTypeface;
  spacing: PaperSpacing;
  footerStyle: PaperFooterStyle;
  includeTitlePage: boolean;
  /** "page" gives the hero its own sheet, "compact" keeps it on page 1 */
  heroLayout?: CoursePrintOptions["heroLayout"];
  includeAnswerKey: boolean;
  includeNotes: boolean;
  /** paper theme / palette / style, shared with the exam and course studios */
  theme?: CoursePrintOptions["theme"];
  palette?: CoursePrintOptions["palette"];
  printStyle?: CoursePrintOptions["printStyle"];
}

/**
 * Export a module to DOCX format — similar to course export but without
 * cover, contents, or course-level assessments. Chunked like the course
 * export: yields after the blocks and honours `runOpts.signal`.
 */
export async function moduleDocxBlob(
  module: Module,
  decks: Deck[],
  progressNotes: string | undefined,
  options: ModuleDocxOptions,
  onStatus?: (message: string) => void,
  warnings?: DocxExportWarnings,
  runOpts?: DocxExportRunOptions,
): Promise<Blob> {
  const signal = runOpts?.signal;
  throwIfAborted(signal);
  const imageBudget = new DocxImageBudget(runOpts?.totalImageBytes ?? DOCX_TOTAL_IMAGE_BYTES);
  const maxImageBytes = runOpts?.maxImageBytes ?? DOCX_MAX_IMAGE_BYTES;
  const design = resolveDocxDesign({
    theme: options.theme,
    palette: options.palette,
    fallbackAccent: resolveHex(module.color),
    style: options.printStyle,
  });
  const dims = docxPageGeometry(options).dims;
  const themedTitle = Boolean(options.includeTitlePage && design.style === "design");
  const titleInk = themedTitle ? design.cover.ink : design.ink;
  const titleMuted = themedTitle ? design.cover.muted : design.muted;
  const titleLine = themedTitle ? design.cover.line : design.border;
  const moduleQuestions = module.questions ?? [];
  const moduleBlocks = module.blocks ?? [];
  // Body size + shared scale for this export.
  const bodyFontSizeHalfPoints = docxBodyFontSizeHalfPoints(options.fontScale, options.fontSizePt);
  const scale = docxTypeScale(bodyFontSizeHalfPoints);

  onStatus?.("Gathering module content…");
  reportPreflight(estimateModuleDocx(module), onStatus);
  const children: (Paragraph | Table)[] = [];
  const pushAll = (parts: (Paragraph | Table)[]) => {
    for (const part of parts) children.push(part);
  };

  children.push(
    new Paragraph({
      spacing: { after: 60 },
      border: { bottom: { style: BorderStyle.SINGLE, size: 24, color: design.accent, space: 1 } },
      children: [],
    }),
    new Paragraph({
      heading: HeadingLevel.HEADING_1,
      spacing: { before: 120, after: 60 },
      children: inlineRuns(
        module.title,
        { bold: true, color: titleInk },
        [],
        undefined,
        warnings,
        "Module title",
      ),
      ...rtlProps(module.title),
    }),
    new Paragraph({
      spacing: { after: 160 },
      children: inlineRuns(
        `${module.subject} · ${moduleQuestions.length} questions · ${module.estimatedMinutes} min`,
        { color: titleMuted, size: scale.small, allCaps: true },
      ),
    }),
  );

  if ((module.objectives ?? []).length) {
    children.push(
      new Paragraph({
        heading: HeadingLevel.HEADING_3,
        spacing: { before: 160, after: 60 },
        children: [new TextRun({ text: "What you'll learn", color: titleInk })],
      }),
    );
    for (const objective of module.objectives ?? []) {
      children.push(
        new Paragraph({
          indent: { left: 240, hanging: 240 },
          spacing: { after: 40 },
          children: [
            new TextRun({ text: "•  ", color: design.accent, bold: true }),
            ...inlineRuns(
              objective,
              { color: titleInk, size: scale.body },
              [],
              undefined,
              warnings,
              "Module objective",
            ),
          ],
        }),
      );
    }
  }

  if (options.includeTitlePage && !themedTitle) {
    children.push(
      new Paragraph({
        spacing: { before: Math.round(dims.height * 0.2 * 15), after: 120 },
        border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: titleLine, space: 1 } },
        children: [],
      }),
    );
  }

  // The sheet opens with a full-page title; the lesson flow starts on page two.
  // A compact hero stays in flow, so the lesson follows it on the same page.
  if (options.includeTitlePage && options.heroLayout !== "compact") {
    children.push(new Paragraph({ children: [new PageBreak()] }));
  }
  // Title block + objectives + title-page break stay full-width in
  // two-column Word export; the lesson flow after it columns.
  const titleChildCount = children.length;

  if (module.notes) {
    pushAll(
      safeMarkdownToDocx(
        module.notes,
        design,
        {},
        [],
        warnings,
        "Module notes",
        bodyFontSizeHalfPoints,
      ),
    );
  }

  const deckById = new Map(decks.map((deck) => [deck.id, deck]));
  pushAll(
    await blockChildren(moduleBlocks, design, onStatus, {
      decksById: deckById,
      questions: moduleQuestions,
      warnings,
      signal,
      imageBudget,
      maxImageBytes,
      maxDisplayWidth: options.columns === 2 ? MAX_DISPLAY_WIDTH / 2 : undefined,
      bodyFontSizeHalfPoints: docxBodyFontSizeHalfPoints(options.fontScale, options.fontSizePt),
    }),
  );
  await yieldToEventLoop();
  throwIfAborted(signal);

  if (options.includeNotes && progressNotes) {
    children.push(
      new Paragraph({
        border: { left: { style: BorderStyle.SINGLE, size: 18, color: design.rule, space: 6 } },
        indent: { left: 40 },
        spacing: { before: 140, after: 60 },
        children: [new TextRun({ text: "Your notes", bold: true, color: design.muted })],
      }),
    );
    pushAll(
      safeMarkdownToDocx(
        progressNotes,
        design,
        { borderColor: design.rule, italics: true },
        [],
        warnings,
        "Your notes",
        bodyFontSizeHalfPoints,
      ),
    );
  }

  pushAll(
    questionSet("Practice questions", moduleQuestions, design, warnings, bodyFontSizeHalfPoints),
  );

  // H3: practice decks include activity-linked decks, not just linkedDeckIds.
  const practiceDecks = [
    ...new Set([...(module.linkedDeckIds ?? []), ...activityDeckIds(moduleBlocks)]),
  ]
    .map((id) => deckById.get(id))
    .filter((deck): deck is Deck => !!deck && (deck.questions?.length ?? 0) > 0);
  for (const deck of practiceDecks) {
    children.push(
      new Paragraph({
        heading: HeadingLevel.HEADING_3,
        spacing: { before: 200, after: 40 },
        children: inlineRuns(
          `Practice deck · ${deck.title}`,
          {},
          [],
          undefined,
          warnings,
          "Practice deck",
        ),
      }),
    );
    deck.questions.forEach((question, index) =>
      children.push(
        ...safeQuestionChildren(question, index + 1, design, warnings, bodyFontSizeHalfPoints),
      ),
    );
  }

  if (options.includeAnswerKey && (moduleQuestions.length || practiceDecks.length)) {
    children.push(
      new Paragraph({
        heading: HeadingLevel.HEADING_1,
        pageBreakBefore: true,
        spacing: { after: 120 },
        children: [new TextRun("Answer key")],
      }),
    );
    if (moduleQuestions.length) {
      children.push(...answerLines(moduleQuestions, design, warnings));
    }
    for (const deck of practiceDecks) {
      children.push(
        new Paragraph({
          heading: HeadingLevel.HEADING_3,
          spacing: { before: 140, after: 40 },
          children: inlineRuns(
            `Practice deck · ${deck.title}`,
            {},
            [],
            undefined,
            warnings,
            "Answer key",
          ),
        }),
        ...answerLines(deck.questions, design, warnings),
      );
    }
  }

  onStatus?.("Rendering the paper design (60%)…");
  throwIfAborted(signal);
  const art = await buildDocxPaperArt(design, dims, {
    cover: themedTitle,
    wash: true,
  });

  onStatus?.("Assembling the Word document…");
  return assembleDocx({
    title: module.title,
    children,
    options,
    design,
    art,
    footerLeft: module.title,
    runningHeader: null,
    coverDark: themedTitle && Boolean(art.cover),
    singleColumnPrefixCount: titleChildCount,
    onStatus,
    warnings,
    signal,
  });
}

/* ================================================================== *
 * CHEAT SHEET EXPORTS
 *
 * A cheat sheet is one dense revision card, so its export is a single
 * flowing document — no cover, no TOC, no answer key, and no page
 * breaks of its own (audit H4: the Heading 1 style carries no
 * pageBreakBefore in this tree, and no explicit PageBreak is emitted
 * here, so the file never opens with a blank page). It reuses the same
 * hardened machinery as the course/module/exam exporters:
 *
 * - `inlineRuns` for every title and point, so `**bold**` survives and
 *   one bad LaTeX snippet falls back to raw text with a warning (H1)
 *   instead of killing the whole file;
 * - one section renders in its own try/catch, so one poisoned section
 *   becomes a placeholder + warning and the rest of the card carries on;
 * - the theme/palette/print-style resolution is the same
 *   `resolveDocxDesign` call the paper preview uses, with the sheet's
 *   own colour as the fallback accent (palette > sheet colour > theme).
 *
 * Cheat sheets have no images, tables, ordering/matching questions or
 * activity blocks, so the audit's H2/H3/H5/M1/M10 failure modes do not
 * apply here — but the per-section isolation above is what keeps a
 * future one from ever taking the file down with it.
 * ================================================================== */

export interface CheatSheetDocxOptions {
  /** Two-column body flow; the title block stays full-width. */
  columns?: PaperColumns;
  paper: PaperSizeId;
  orientation: PaperOrientation;
  /** User-defined sheet, used when `paper` is "custom". */
  customPaper?: CustomPaperSize;
  /** Per-side content margins in mm; the old 0.5in default when unset. */
  margins?: PrintMarginsMm;
  /** Legacy uniform margin; `margins` wins when both are set. */
  marginMm?: number;
  fontScale: PaperFontScale;
  /** Word-style point size that wins over `fontScale` when set. */
  fontSizePt?: number;
  typeface: PaperTypeface;
  spacing: PaperSpacing;
  footerStyle: PaperFooterStyle;
  /** paper theme / palette / style, shared with the exam and course studios */
  theme?: CoursePrintOptions["theme"];
  palette?: CoursePrintOptions["palette"];
  printStyle?: CoursePrintOptions["printStyle"];
}

/** Preflight estimate for a cheat sheet (pure, sync — safe to call before starting). */
export function estimateCheatSheetDocx(sheet: CheatSheet): DocxExportEstimate {
  let textChars = (sheet.title?.length ?? 0) + (sheet.subject?.length ?? 0);
  let filledPoints = 0;
  for (const section of sheet.sections ?? []) {
    textChars += section?.title?.length ?? 0;
    for (const point of section?.points ?? []) {
      textChars += point.text?.length ?? 0;
      if (point?.text?.trim()) filledPoints += 1;
    }
  }
  return estimateDocxExport({
    questionCount: filledPoints,
    blockCount: sheet.sections?.length ?? 0,
    textChars,
  });
}

/** One cheat-sheet section, isolated: a bad section becomes a placeholder
 * plus a warning entry, never a dead export. */
function safeCheatSheetSection(
  section: CheatSheetSection,
  index: number,
  design: DocxPaperDesign,
  warnings?: DocxExportWarnings,
): Paragraph[] {
  try {
    if (!section || typeof section !== "object") throw new Error("missing section");
    const field = `Section ${index + 1}`;
    const points = section.points ?? [];
    const out: Paragraph[] = [
      new Paragraph({
        heading: HeadingLevel.HEADING_3,
        spacing: { before: 160, after: 40 },
        keepNext: true,
        keepLines: true,
        children: inlineRuns(
          section.title?.trim() ? section.title.trim() : "Untitled section",
          {},
          [],
          undefined,
          warnings,
          field,
        ),
        ...rtlProps(section.title ?? ""),
      }),
    ];
    if (points.length === 0) {
      out.push(
        new Paragraph({
          indent: { left: 240 },
          spacing: { after: 40 },
          children: [new TextRun({ text: "No points yet", italics: true, color: design.muted })],
        }),
      );
      return out;
    }
    // M2 pattern: point lines keep together and stay with the next line,
    // so a short section moves as a unit instead of splitting across pages.
    points.forEach((point, pointIndex) => {
      const last = pointIndex === points.length - 1;
      const text = point?.text?.trim() ?? "";
      out.push(
        new Paragraph({
          indent: { left: 240, hanging: 240 },
          spacing: { after: 40 },
          keepLines: true,
          keepNext: !last,
          children: text
            ? [
                new TextRun({ text: "•  ", color: design.accent, bold: true }),
                ...inlineRuns(text, {}, [], undefined, warnings, field),
              ]
            : [new TextRun({ text: "Empty point", italics: true, color: design.muted })],
          ...rtlProps(text),
        }),
      );
    });
    return out;
  } catch {
    warnings?.add(`Section ${index + 1}`, `Section ${index + 1} could not be rendered`);
    return [placeholderParagraph(`[Section ${index + 1} could not be rendered]`, design)];
  }
}

/**
 * Export a cheat sheet to DOCX format — the same paper design as the
 * on-screen card and the printed page, in the chosen theme. Yields once
 * while the sections render and honours `runOpts.signal`.
 */
export async function cheatSheetDocxBlob(
  sheet: CheatSheet,
  options: CheatSheetDocxOptions,
  onStatus?: (message: string) => void,
  warnings?: DocxExportWarnings,
  runOpts?: DocxExportRunOptions,
): Promise<Blob> {
  const signal = runOpts?.signal;
  throwIfAborted(signal);
  const design = resolveDocxDesign({
    theme: options.theme,
    palette: options.palette,
    fallbackAccent: resolveHex(sheet.color),
    style: options.printStyle,
  });
  const dims = docxPageGeometry(options).dims;
  const sections = sheet.sections ?? [];
  const filledPoints = sections
    .flatMap((s) => s?.points ?? [])
    .filter((p) => p?.text?.trim()).length;
  // Body size + shared scale for this export.
  const scale = docxTypeScale(
    docxBodyFontSizeHalfPoints(options.fontScale ?? "normal", options.fontSizePt),
  );

  onStatus?.("Gathering cheat sheet content…");
  reportPreflight(estimateCheatSheetDocx(sheet), onStatus);
  const children: (Paragraph | Table)[] = [];

  children.push(
    new Paragraph({
      spacing: { after: 60 },
      border: { bottom: { style: BorderStyle.SINGLE, size: 24, color: design.accent, space: 1 } },
      children: [],
    }),
    new Paragraph({
      heading: HeadingLevel.HEADING_1,
      spacing: { before: 120, after: 60 },
      children: inlineRuns(
        sheet.title,
        { bold: true, color: design.ink },
        [],
        undefined,
        warnings,
        "Cheat sheet title",
      ),
      ...rtlProps(sheet.title),
    }),
    new Paragraph({
      spacing: { after: 160 },
      children: inlineRuns(
        `${sheet.subject ? `${sheet.subject} · ` : ""}${sections.length} sections · ${filledPoints} key points`,
        { color: design.muted, size: scale.small, allCaps: true },
      ),
    }),
  );

  for (const [index, section] of sections.entries()) {
    if (index > 0 && index % 16 === 0) {
      throwIfAborted(signal);
      await yieldToEventLoop();
    }
    children.push(...safeCheatSheetSection(section, index, design, warnings));
  }
  if (sections.length === 0) {
    children.push(
      new Paragraph({
        spacing: { before: 120 },
        children: [
          new TextRun({
            text: "No sections yet — add one to start your cheat sheet.",
            italics: true,
            color: design.muted,
          }),
        ],
      }),
    );
  }
  await yieldToEventLoop();
  throwIfAborted(signal);

  onStatus?.("Rendering the paper design (60%)…");
  throwIfAborted(signal);
  const art = await buildDocxPaperArt(design, dims, { cover: false, wash: true });

  onStatus?.("Assembling the Word document…");
  return assembleDocx({
    title: sheet.title,
    children,
    options,
    design,
    art,
    footerLeft: sheet.title,
    runningHeader: null,
    coverDark: false,
    singleColumnPrefixCount: 3,
    onStatus,
    warnings,
    signal,
  });
}

/* ================================================================== *
 * EXAM EXPORTS
 * ================================================================== */

/**
 * Render question children for exam format (with optional points per question).
 */
function examQuestionChildren(
  question: Question,
  index: number,
  design: DocxPaperDesign,
  options: ExamOptions,
  warnings?: DocxExportWarnings,
): Paragraph[] {
  const children: Paragraph[] = [];
  const field = `Exam question ${index}`;
  const compact = options.spacing === "compact";
  const before = compact ? 60 : 160;
  const after = compact ? 30 : 100;
  const optionAfter = compact ? 20 : 60;
  const answerLineCount = Math.max(0, Math.trunc(options.answerLines));
  // The exam number shares the body size with its stem (bold + accent is
  // the emphasis) — the course-side `questionChildren` had this number
  // hard-coded at 24pt next to 10pt text, and the exam side must not
  // drift the same way. Explicit and equal to the stem's effective size.
  const bodyFontSizeHalfPoints = docxBodyFontSizeHalfPoints(options.fontSize, options.fontSizePt);
  // RTL follows the stem: an RTL question's options right-align with it (L4).
  const questionRtl = rtlProps(question.question);
  // Stored data is not always well-formed: coerce list fields to arrays so
  // a malformed question renders oddly instead of throwing (see
  // `questionChildren` for the course-side equivalent).
  const seed =
    typeof question.id === "string" && question.id ? question.id : `exam-question-${index}`;
  const mcOptions = asArray<string>(question.options);
  const orderItems = asArray<string>(question.items);
  const matchPairs = asArray<{ left: string; right: string }>(question.pairs);
  const bankWords = asArray<string>(question.wordBank);
  const blankList = asArray<string>(question.blanks);
  const hasFollowup =
    question.type === "multiple-choice" || question.type === "multiple-select"
      ? mcOptions.length > 0
      : question.type === "true-false" ||
        question.type === "ordering" ||
        question.type === "matching" ||
        question.type === "word-bank" ||
        answerLineCount > 0;

  children.push(
    new Paragraph({
      spacing: { before, after: hasFollowup ? optionAfter : after },
      keepNext: true,
      keepLines: true,
      children: [
        new TextRun({
          text: `${examQuestionLabel(index - 1, options.numberStyle)} `,
          bold: true,
          size: bodyFontSizeHalfPoints,
          color: design.accent,
        }),
        ...inlineRuns(question.question, {}, [], undefined, warnings, field),
        ...(options.showPoints
          ? [
              new TextRun({
                text: ` [${options.pointsPerQuestion} ${options.pointsPerQuestion === 1 ? "pt" : "pts"}]`,
                color: design.muted,
                italics: true,
              }),
            ]
          : []),
      ],
      ...questionRtl,
    }),
  );

  // M2: option lines keep together and stay with the next line, so a
  // short question moves as a unit instead of splitting across pages.
  // `last` marks the final line of the question (no keepNext after it).
  const appendLine = (
    runs: ParagraphChild[],
    indent = 360,
    spacingAfter = optionAfter,
    last = false,
  ) => {
    children.push(
      new Paragraph({
        indent: { left: indent },
        spacing: { after: spacingAfter },
        keepLines: true,
        keepNext: !last,
        children: runs,
        ...questionRtl,
      }),
    );
  };

  switch (question.type) {
    case "multiple-choice":
    case "multiple-select":
      // MC/MS options are a seeded shuffle of the stored order, so the
      // stored (usually correct-first) order never leaks. Same seed
      // convention as ordering/matching/word-bank above.
      seededShuffle(mcOptions, seed).forEach((option, optionIndex, allOptions) =>
        appendLine(
          [
            new TextRun({
              text:
                question.type === "multiple-select"
                  ? "☐ "
                  : `${examOptionLabel(optionIndex, options.optionCase)}. `,
              bold: question.type !== "multiple-select",
              color: design.accent,
            }),
            ...inlineRuns(option, {}, [], undefined, warnings, field),
          ],
          360,
          optionIndex === allOptions.length - 1 ? after : optionAfter,
          optionIndex === allOptions.length - 1,
        ),
      );
      break;
    case "true-false":
      appendLine([new TextRun("◯ True        ◯ False")], 360, after, true);
      break;
    case "ordering":
      {
        // H2: display order is a seeded shuffle of the stored (correct) order.
        const items = seededShuffle(orderItems, seed);
        appendLine(
          [new TextRun({ text: "Arrange in order:", italics: true, color: design.muted })],
          0,
          items.length > 0 ? optionAfter : after,
        );
        items.forEach((item, itemIndex) =>
          appendLine(
            [new TextRun("________  "), ...inlineRuns(item, {}, [], undefined, warnings, field)],
            360,
            itemIndex === items.length - 1 ? after : optionAfter,
            itemIndex === items.length - 1,
          ),
        );
      }
      break;
    case "matching": {
      const pairs = matchPairs;
      appendLine(
        [new TextRun({ text: "Match each item:", italics: true, color: design.muted })],
        0,
        pairs.length > 0 ? optionAfter : after,
      );
      // Both lists are seeded-shuffled: the lefts used to sit in stored
      // order while the rights shuffled, so the left-hand numbering gave
      // the pairing away. Same `${seed}:matching` seed family as the
      // rights, with a `-left` suffix so the two shuffles differ. The
      // answer key still reads the stored pairs (printableAnswer), so
      // the key stays correct.
      seededShuffle(
        pairs.map((pair) => pair.left),
        `${seed}:matching-left`,
      ).forEach((left, pairIndex) =>
        appendLine(
          [
            new TextRun(`${pairIndex + 1}. ________  `),
            ...inlineRuns(left, {}, [], undefined, warnings, field),
          ],
          360,
          optionAfter,
        ),
      );
      // H2: the right-hand options are a seeded shuffle of the stored order,
      // so 1=A, 2=B, … no longer gives the answers away.
      seededShuffle(
        pairs.map((pair) => pair.right),
        `${seed}:matching`,
      ).forEach((right, pairIndex, allRights) =>
        appendLine(
          [
            new TextRun({
              text: `${examOptionLabel(pairIndex, options.optionCase)}. `,
              bold: true,
              color: design.accent,
            }),
            ...inlineRuns(right, {}, [], undefined, warnings, field),
          ],
          360,
          pairIndex === allRights.length - 1 ? after : optionAfter,
          pairIndex === allRights.length - 1,
        ),
      );
      break;
    }
    case "word-bank": {
      if (bankWords.length) {
        appendLine(
          [
            new TextRun({ text: "Word bank: ", bold: true }),
            ...inlineRuns(
              seededShuffle(bankWords, `${seed}:word-bank`).join(", "),
              {},
              [],
              undefined,
              warnings,
              field,
            ),
          ],
          360,
          optionAfter,
        );
      }
      const blankCount = Math.max(1, blankList.length || 1);
      for (let blank = 0; blank < blankCount; blank++) {
        appendLine(
          [new TextRun("____________________")],
          360,
          blank === blankCount - 1 ? after : optionAfter,
          blank === blankCount - 1,
        );
      }
      break;
    }
    case "fill-blank":
      // M10: the blanks are already in the question text — no extra ruled
      // lines (those belong to short-answer questions).
      break;
    default:
      for (let line = 0; line < answerLineCount; line++) {
        appendLine(
          [new TextRun("______________________________")],
          360,
          line === answerLineCount - 1 ? after : optionAfter,
          line === answerLineCount - 1,
        );
      }
      break;
  }

  return children;
}

/**
 * Lay out question blocks in two columns when requested by the exam settings.
 *
 * Rows are balanced by estimated height: blocks are ordered longest-first
 * and paired with their nearest neighbour in length, so a long question
 * never sits next to a short one leaving half the row empty. (Pairing
 * longest-with-shortest looks balanced row-to-row but makes every row as
 * tall as its longest question, so it wastes more space than pairing
 * similar lengths.) A very long question already drops the whole paper to
 * one column at the call site. Without lengths the positional order is kept.
 */
function examQuestionsTable(questionBlocks: Paragraph[][], lengths?: number[]): Table {
  const order = questionBlocks.map((_, index) => index);
  if (lengths && lengths.length === questionBlocks.length) {
    order.sort((a, b) => (lengths[b] ?? 0) - (lengths[a] ?? 0));
  }
  const rows: TableRow[] = [];
  for (let i = 0; i < order.length; i += 2) {
    const cells = [questionBlocks[order[i]!], questionBlocks[order[i + 1]!]].map(
      (block) =>
        new TableCell({
          width: { size: 50, type: WidthType.PERCENTAGE },
          verticalAlign: VerticalAlign.TOP,
          margins: { top: 0, bottom: 0, left: 100, right: 100 },
          children: block ?? [new Paragraph({ children: [] })],
        }),
    );
    rows.push(new TableRow({ cantSplit: true, children: cells }));
  }

  const noBorder = { style: BorderStyle.NIL, size: 0, color: "FFFFFF", space: 0 };
  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    borders: {
      top: noBorder,
      bottom: noBorder,
      left: noBorder,
      right: noBorder,
      insideHorizontal: noBorder,
      insideVertical: noBorder,
    },
    rows,
  });
}

/**
 * Build answer lines with the same numbering and typography as the paper.
 */
function examAnswerLines(
  questions: Question[],
  design: DocxPaperDesign,
  options: ExamOptions,
  warnings?: DocxExportWarnings,
): Paragraph[] {
  const lines: Paragraph[] = [];

  (questions ?? []).forEach((question, index) => {
    // One bad answer must not kill the whole key.
    try {
      if (!question || typeof question !== "object") throw new Error("missing question");
      const answer = printableAnswer(question);
      const typeLabel = TYPE_LABELS[question.type] || question.type;

      lines.push(
        new Paragraph({
          spacing: { before: 80, after: 40 },
          children: [
            new TextRun({
              text: `${examQuestionLabel(index, options.numberStyle)} `,
              bold: true,
              color: design.accent,
            }),
            ...inlineRuns(
              answer,
              { bold: true },
              [],
              undefined,
              warnings,
              `Exam answer ${index + 1}`,
            ),
            new TextRun({
              text: ` — ${typeLabel}`,
              color: design.muted,
              italics: true,
            }),
          ],
        }),
      );

      if (question.explanation) {
        lines.push(
          new Paragraph({
            spacing: { after: 80 },
            indent: { left: 360 },
            children: inlineRuns(
              question.explanation,
              {
                italics: true,
                color: design.muted,
              },
              [],
              undefined,
              warnings,
              `Exam answer ${index + 1}`,
            ),
          }),
        );
      }
    } catch {
      warnings?.add(`Exam answer ${index + 1}`, `Exam answer ${index + 1} could not be rendered`);
      lines.push(placeholderParagraph(`[Exam answer ${index + 1} could not be rendered]`, design));
    }
  });

  return lines;
}

/**
 * Export an exam paper to DOCX format. Chunked: yields to the event loop
 * every 25 questions (with real counts on `onStatus`) and honours
 * `runOpts.signal`.
 */
export async function examDocxBlob(
  title: string,
  questions: Question[],
  options: ExamOptions,
  coursePrintOptions: CoursePrintOptions,
  courseColor?: string,
  onStatus?: (message: string) => void,
  warnings?: DocxExportWarnings,
  runOpts?: DocxExportRunOptions,
): Promise<Blob> {
  const signal = runOpts?.signal;
  throwIfAborted(signal);
  const list = questions ?? [];
  const appearance = resolveDocxExamAppearance(
    options,
    coursePrintOptions,
    courseColor ? resolveHex(courseColor) : undefined,
  );
  const design = appearance.design;
  const dims = docxPageGeometry({
    paper: options.paper ?? coursePrintOptions.paper,
    orientation: options.orientation ?? coursePrintOptions.orientation,
    customPaper: options.customPaper ?? coursePrintOptions.customPaper,
    margins: options.margins ?? coursePrintOptions.margins,
  }).dims;
  const baseFontSizeHalfPoints = appearance.fontSizeHalfPoints;
  // Exam title/subject come from the shared scale, not ad-hoc factors.
  const scale = docxTypeScale(baseFontSizeHalfPoints);

  onStatus?.("Building the exam…");
  reportPreflight(estimateExamDocx(list), onStatus);

  const children: (Paragraph | Table)[] = [];
  const titleAlignment =
    options.headerAlign === "center" ? AlignmentType.CENTER : AlignmentType.LEFT;

  children.push(
    new Paragraph({
      alignment: titleAlignment,
      spacing: { after: 40 },
      children: [
        ...inlineRuns(
          options.title || title,
          {
            bold: true,
            size: scale.examTitle,
            color: design.ink,
          },
          [],
          undefined,
          warnings,
          "Exam title",
        ),
      ],
    }),
  );

  if (options.subject) {
    children.push(
      new Paragraph({
        alignment: titleAlignment,
        spacing: { after: 120 },
        children: inlineRuns(
          options.subject,
          {
            italics: true,
            size: scale.examSubject,
            color: design.muted,
          },
          [],
          undefined,
          warnings,
          "Exam subject",
        ),
      }),
    );
  }

  if (options.showNameLines) {
    children.push(
      new Paragraph({
        spacing: { after: 40 },
        children: [
          ...inlineRuns(
            `Name: ${options.studentName || "________________"}    `,
            {},
            [],
            undefined,
            warnings,
            "Exam header",
          ),
          ...inlineRuns(
            `Class: ${options.studentClass || "________________"}    `,
            {},
            [],
            undefined,
            warnings,
            "Exam header",
          ),
          ...inlineRuns(
            `Date: ${options.date || "________________"}    `,
            {},
            [],
            undefined,
            warnings,
            "Exam header",
          ),
          new TextRun("Score: ______"),
        ],
      }),
    );
  } else if (options.date) {
    children.push(
      new Paragraph({
        alignment: AlignmentType.RIGHT,
        spacing: { after: 120 },
        children: inlineRuns(
          `Date: ${options.date}`,
          { italics: true },
          [],
          undefined,
          warnings,
          "Exam header",
        ),
      }),
    );
  }

  if (options.showInstructions && options.instructions) {
    onStatus?.("Adding instructions…");
    children.push(
      new Paragraph({
        heading: HeadingLevel.HEADING_2,
        spacing: { after: 80, before: 80 },
        children: [new TextRun("Instructions")],
      }),
    );
    children.push(
      new Paragraph({
        spacing: { after: 120 },
        children: inlineRuns(options.instructions, {}, [], undefined, warnings, "Instructions"),
      }),
    );
  }

  const totalPoints = options.pointsPerQuestion * list.length;
  const headerMeta = [
    `${list.length} question${list.length === 1 ? "" : "s"}`,
    options.showPoints ? `${totalPoints} point${totalPoints === 1 ? "" : "s"}` : null,
  ]
    .filter(Boolean)
    .join(" · ");

  children.push(
    new Paragraph({
      heading: HeadingLevel.HEADING_2,
      spacing: { after: 80, before: 80 },
      children: [new TextRun("Questions")],
    }),
  );

  if (headerMeta) {
    children.push(
      new Paragraph({
        spacing: { after: 120 },
        children: [
          new TextRun({
            text: headerMeta,
            color: design.muted,
            italics: true,
          }),
        ],
      }),
    );
  }

  const questionBlocks: Paragraph[][] = [];
  onStatus?.(`Formatting ${list.length} questions…`);
  for (const [index, question] of list.entries()) {
    if (index > 0 && index % 25 === 0) {
      // Chunk boundary: yield + report real counts, so a 500-question
      // paper cannot freeze the tab, and a cancel lands promptly.
      onStatus?.(`Formatting questions: ${index} of ${list.length}`);
      await yieldToEventLoop();
      throwIfAborted(signal);
    }
    questionBlocks.push(safeExamQuestionChildren(question, index + 1, design, options, warnings));
  }
  // L5: two columns waste half a row and can split a long question inside
  // its cell, so a very long question drops the whole paper to one column.
  const examQuestionLength = (q: Question): number =>
    [
      q?.question,
      ...asArray<string>(q?.options),
      ...asArray<string>(q?.items),
      ...asArray<{ left: string; right: string }>(q?.pairs).flatMap((pair) => [
        pair?.left,
        pair?.right,
      ]),
      ...asArray<string>(q?.wordBank),
    ].join(" ").length;
  const hasLongQuestion = list.some((q) => examQuestionLength(q) > 800);
  if (options.columns === 2 && !hasLongQuestion) {
    if (questionBlocks.length)
      children.push(examQuestionsTable(questionBlocks, list.map(examQuestionLength)));
  } else {
    children.push(...questionBlocks.flat());
  }

  if (options.includeAnswerKey) {
    onStatus?.("Generating answer key…");
    // H4: the break lives on the heading itself — no explicit PageBreak
    // paragraph on top of it (that combination made a blank page).
    children.push(
      new Paragraph({
        heading: HeadingLevel.HEADING_1,
        pageBreakBefore: true,
        spacing: { after: 120 },
        children: [new TextRun("Answer key")],
      }),
    );
    children.push(...examAnswerLines(list, design, options, warnings));
  }

  onStatus?.("Rendering the paper design (20%)…");
  throwIfAborted(signal);
  const art = await buildDocxPaperArt(design, dims, {
    cover: false,
    wash: true,
  });

  onStatus?.("Assembling the Word document (80%)…");
  return assembleDocx({
    title,
    children,
    // M6: the exam's spacing ("compact" | "roomy") maps onto the document's
    // line spacing as a percent of the normal rhythm (90 / 114); previously
    // the course default ("normal") always won.
    options: {
      ...coursePrintOptions,
      paper: options.paper ?? coursePrintOptions.paper,
      orientation: options.orientation ?? coursePrintOptions.orientation,
      customPaper: options.customPaper ?? coursePrintOptions.customPaper,
      margins: options.margins ?? coursePrintOptions.margins,
      fontScale: options.fontSize,
      fontSizePt: options.fontSizePt,
      spacing: options.spacing === "roomy" ? 114 : 90,
      // Deck questions already pair in a two-column table; a section
      // column on top would nest columns inside columns.
      columns: 1,
    },
    design,
    art,
    footerLeft: options.footerText?.trim() || title,
    runningHeader: options.headerText?.trim() || null,
    headerAlignment: titleAlignment,
    coverDark: false,
    onStatus,
    warnings,
    signal,
  });
}

/* ================================================================== *
 * Feature 129 — deck flashcards DOCX export
 * ================================================================== */

/** Preflight estimate for a flashcards DOCX export. */
export function estimateDeckFlashcardsDocx(deck: Deck): DocxExportEstimate {
  let textChars = deck.title.length;
  for (const q of deck.questions ?? []) {
    textChars += (q.question?.length ?? 0) + (q.answer?.length ?? 0);
    for (const option of asArray<string>(q.options)) textChars += option?.length ?? 0;
  }
  return estimateDocxExport({ questionCount: deck.questions?.length ?? 0, textChars });
}

function flashcardCellParagraphs(
  lines: { text: string; bold?: boolean; italic?: boolean; size?: number }[],
  design: DocxPaperDesign,
  field: string,
  warnings?: DocxExportWarnings,
): Paragraph[] {
  return lines.map(
    (line) =>
      new Paragraph({
        spacing: { after: 40, line: 300, lineRule: "auto" },
        children: inlineRuns(
          line.text,
          {
            bold: line.bold,
            italics: line.italic,
            size: line.size,
            color: line.bold ? design.ink : undefined,
          },
          [],
          undefined,
          warnings,
          field,
        ),
        ...rtlProps(line.text),
      }),
  );
}

/** Front-face lines for one card, from its seeded display copy. */
function flashcardFrontLines(display: Question): { text: string; bold?: boolean }[] {
  const lines: { text: string; bold?: boolean }[] = [{ text: display.question, bold: true }];
  switch (display.type) {
    case "multiple-choice":
    case "multiple-select":
      (display.options ?? []).forEach((option, i) =>
        lines.push({ text: `${LETTERS[i] ?? i + 1}. ${option}` }),
      );
      break;
    case "true-false":
      lines.push({ text: "☐ True    ☐ False" });
      break;
    case "ordering":
      (display.items ?? []).forEach((item, i) => lines.push({ text: `${i + 1}. ${item}` }));
      break;
    case "matching":
      (display.pairs ?? []).forEach((pair, i) =>
        lines.push({ text: `${i + 1}. ${pair.left}        ${LETTERS[i] ?? i + 1}. ${pair.right}` }),
      );
      break;
    case "word-bank":
      if ((display.wordBank ?? []).length) {
        lines.push({ text: `Word bank: ${(display.wordBank ?? []).join(" · ")}` });
      }
      lines.push({ text: "Write the answers on the lines below." });
      break;
    case "fill-blank":
    case "short-answer":
    case "flashcard":
    default:
      break;
  }
  lines.push(...flashcardAttemptTrackerLines().map((text) => ({ text })));
  return lines;
}

/** Back-face lines for one card: the answer, then the explanation —
 *  omitted at 6+ cards per page, matching every other print path. */
function flashcardBackLines(
  question: Question,
  display: Question,
  omitExplanation = false,
): { text: string; bold?: boolean; italic?: boolean }[] {
  const lines: { text: string; bold?: boolean; italic?: boolean }[] = [];
  switch (question.type) {
    case "multiple-choice": {
      const letter = displayAnswerLetter(question, display);
      lines.push({
        text: letter ? `${letter}. ${printableAnswer(question)}` : printableAnswer(question),
        bold: true,
      });
      break;
    }
    case "multiple-select": {
      const correct = displayCorrectLetters(question, display);
      if (correct.length) {
        correct.forEach((entry) =>
          lines.push({
            text: entry.letter ? `${entry.letter}. ${entry.text}` : entry.text,
            bold: true,
          }),
        );
      } else {
        lines.push({ text: printableAnswer(question), bold: true });
      }
      break;
    }
    case "ordering":
      (question.items ?? []).forEach((item, i) =>
        lines.push({ text: `${i + 1}. ${item}`, bold: true }),
      );
      break;
    case "matching":
      // Back lists the ORIGINAL pairs, not the display pairs: the
      // display zips two independently shuffled lists, so a display
      // "pair" is an arbitrary left next to an arbitrary right — only
      // the stored pairs are the true mapping. The letter is the true
      // right's letter in the shuffled display, so print and Word agree
      // on which letter is correct.
      (question.pairs ?? []).forEach((pair, i) =>
        lines.push({
          text: `${i + 1}. ${pair.left} → ${matchingRightLetter(pair.right, display)}. ${pair.right}`,
          bold: true,
        }),
      );
      break;
    default:
      lines.push({ text: printableAnswer(question), bold: true });
      break;
  }
  if (!omitExplanation && question.explanation?.trim()) {
    lines.push({ text: `Why: ${question.explanation}`, italic: true });
  }
  return lines;
}

/**
 * Feature 129 — flashcards as editable Word cards. Each card is one row
 * of a two-column table (Front | Back) in the same seeded display order
 * as print (`buildFlashcardSides`), with the same subset / face filter the
 * studio offers, dashed cut borders on every cell, and a "cut along the
 * lines" header. Text goes through `inlineRuns`, so LaTeX stays math-safe
 * like every other export. One poisoned card becomes a placeholder row
 * plus a warning, never a dead export.
 */
export async function deckFlashcardsDocxBlob(
  deck: Deck,
  options: DeckFlashcardsOptions,
  onStatus?: (message: string) => void,
  warnings?: DocxExportWarnings,
  runOpts?: DocxExportRunOptions,
): Promise<Blob> {
  const signal = runOpts?.signal;
  throwIfAborted(signal);
  const design = resolveDocxDesign({
    theme: options.theme,
    palette: options.palette,
    fallbackAccent: resolveHex(deck.color),
    style: options.printStyle,
  });
  const dims = docxPageGeometry(options).dims;
  const sides = filterFlashcardFaces(
    buildFlashcardSides(
      deck,
      options.subset ?? "all",
      options.typeFilter ?? "all",
      Date.now(),
      flashcardSelectionFromOptions(options),
    ),
    options.sides ?? "both",
  );
  // Pair fronts with backs by question; a front-only / back-only export
  // leaves the other cell as an empty cut-ready box.
  const byId = new Map<string, { front?: FlashcardSide; back?: FlashcardSide }>();
  for (const side of sides) {
    const entry = byId.get(side.question.id) ?? {};
    if (side.kind === "front") entry.front = side;
    else entry.back = side;
    byId.set(side.question.id, entry);
  }
  const pairs = Array.from(byId.values());
  const omitExplanation = flashcardBackOmitsExplanation(effectiveCardsPerPage(options));
  // Body size + shared scale for this export (card headers are small labels).
  const scale = docxTypeScale(
    docxBodyFontSizeHalfPoints(options.fontScale ?? "normal", options.fontSizePt),
  );

  onStatus?.("Building flashcards…");
  reportPreflight(estimateDeckFlashcardsDocx(deck), onStatus);
  const children: (Paragraph | Table)[] = [];

  children.push(
    new Paragraph({
      heading: HeadingLevel.HEADING_1,
      spacing: { after: 60 },
      children: inlineRuns(
        `${deck.title} — Flashcards`,
        { bold: true, color: design.ink },
        [],
        undefined,
        warnings,
        "Flashcards title",
      ),
      ...rtlProps(deck.title),
    }),
    new Paragraph({
      spacing: { after: 40 },
      children: inlineRuns(
        `${pairs.length} card${pairs.length === 1 ? "" : "s"} · ${deck.subject}`,
        { italics: true, color: design.muted },
        [],
        undefined,
        warnings,
        "Flashcards meta",
      ),
    }),
    new Paragraph({
      spacing: { after: 160 },
      children: inlineRuns(
        "✂ Cut along the dashed lines. Fronts are on the left, answers on the right — fold or cut apart to study.",
        { bold: true, color: design.ink },
        [],
        undefined,
        warnings,
        "Flashcards cut note",
      ),
    }),
  );

  if (!pairs.length) {
    children.push(
      new Paragraph({
        spacing: { before: 120 },
        children: [
          new TextRun({
            text: "No cards match the selected filter — widen the subset and try again.",
            italics: true,
            color: design.muted,
          }),
        ],
      }),
    );
  } else {
    const cutBorders = {
      top: { style: BorderStyle.DASHED, size: 6, color: design.border },
      bottom: { style: BorderStyle.DASHED, size: 6, color: design.border },
      left: { style: BorderStyle.DASHED, size: 6, color: design.border },
      right: { style: BorderStyle.DASHED, size: 6, color: design.border },
    };
    const cellOf = (lines: Paragraph[], header: string) =>
      new TableCell({
        borders: cutBorders,
        margins: { top: 80, bottom: 80, left: 100, right: 100 },
        verticalAlign: VerticalAlign.TOP,
        children: [
          new Paragraph({
            spacing: { after: 60 },
            children: [
              new TextRun({
                text: header.toUpperCase(),
                bold: true,
                size: scale.small,
                color: design.accent,
                allCaps: true,
              }),
            ],
          }),
          ...lines,
        ],
      });
    const headerRow = new TableRow({
      tableHeader: true,
      children: (["Front", "Back"] as const).map(
        (header) =>
          new TableCell({
            borders: cutBorders,
            shading: { type: ShadingType.CLEAR, fill: tint(design.accent, 0.84) },
            margins: { top: 40, bottom: 40, left: 100, right: 100 },
            children: [
              new Paragraph({
                children: [new TextRun({ text: header, bold: true, color: design.ink })],
              }),
            ],
          }),
      ),
    });
    const rows: TableRow[] = [headerRow];
    for (const [index, pair] of pairs.entries()) {
      if (index > 0 && index % 25 === 0) {
        onStatus?.(`Formatting cards: ${index} of ${pairs.length}`);
        await yieldToEventLoop();
        throwIfAborted(signal);
      }
      try {
        const question = pair.front?.question ?? pair.back!.question;
        const display = pair.front?.display ?? pair.back!.display;
        const frontLines = pair.front
          ? flashcardCellParagraphs(
              flashcardFrontLines(display),
              design,
              `Card ${index + 1} front`,
              warnings,
            )
          : [new Paragraph({ children: [new TextRun({ text: "—", color: design.muted })] })];
        const backLines = pair.back
          ? flashcardCellParagraphs(
              flashcardBackLines(question, display, omitExplanation),
              design,
              `Card ${index + 1} back`,
              warnings,
            )
          : [new Paragraph({ children: [new TextRun({ text: "—", color: design.muted })] })];
        rows.push(
          new TableRow({
            cantSplit: true,
            children: [cellOf(frontLines, "Front"), cellOf(backLines, "Back")],
          }),
        );
      } catch (error) {
        warnings?.add(`Card ${index + 1}`, "Could not be rendered");
        rows.push(
          new TableRow({
            children: [
              cellOf(
                [
                  new Paragraph({
                    children: [
                      new TextRun({ text: "[Card could not be rendered]", italics: true }),
                    ],
                  }),
                ],
                "Front",
              ),
              cellOf(
                [
                  new Paragraph({
                    children: [
                      new TextRun({ text: "[Card could not be rendered]", italics: true }),
                    ],
                  }),
                ],
                "Back",
              ),
            ],
          }),
        );
        void error;
      }
    }
    children.push(
      new Table({
        width: { size: 100, type: WidthType.PERCENTAGE },
        rows,
      }),
    );
  }

  onStatus?.("Rendering the paper design (20%)…");
  throwIfAborted(signal);
  const art = await buildDocxPaperArt(design, dims, { cover: false, wash: true });

  onStatus?.("Assembling the Word document (80%)…");
  return assembleDocx({
    title: `${deck.title} — Flashcards`,
    children,
    options: {
      ...defaultCoursePrintOptions,
      paper: options.paper,
      orientation: options.orientation,
      customPaper: options.customPaper,
      margins: options.margins,
      marginMm: options.marginMm,
      fontScale: options.fontScale ?? "normal",
      fontSizePt: options.fontSizePt,
      columns: 1, // Front|Back table is the flashcard column layout.
    },
    design,
    art,
    footerLeft: `${deck.title} — Flashcards`,
    runningHeader: null,
    coverDark: false,
    onStatus,
    warnings,
    signal,
  });
}

/* ================================================================== *
 * DOCUMENT ASSEMBLY
 * ================================================================== */

/**
 * Real Word page numbers on the right, the pack title on the left.
 */
function pageFooter(
  style: PaperFooterStyle,
  left: string,
  color: string,
  contentWidth: number,
  fontSizeHalfPoints: number,
  fontFamily: string,
  warnings?: DocxExportWarnings,
): Footer | undefined {
  if (style === "none") return undefined;
  // M12: a long title used to push the page number off the right edge or
  // wrap the footer to two lines — truncate it with an ellipsis.
  const footerLeft = truncateWithEllipsis(left, footerTextBudget(contentWidth, fontSizeHalfPoints));
  const numbers: string[] =
    style === "of"
      ? ["Page ", PageNumber.CURRENT, " of ", PageNumber.TOTAL_PAGES]
      : style === "plain"
        ? [PageNumber.CURRENT]
        : [PageNumber.CURRENT, " / ", PageNumber.TOTAL_PAGES];
  // Header/footer text is the scale's small size (0.8× body) — verified
  // 80%-of-body in the audit, now expressed through the one scale.
  const smallSize = docxTypeScale(fontSizeHalfPoints).small;
  return new Footer({
    children: [
      new Paragraph({
        tabStops: [{ type: TabStopType.RIGHT, position: contentWidth }],
        children: [
          ...(footerLeft
            ? [
                ...inlineRuns(
                  footerLeft,
                  {
                    size: smallSize,
                    font: fontFamily,
                    color,
                  },
                  [],
                  undefined,
                  warnings,
                  "Footer",
                ),
              ]
            : []),
          new TextRun({
            children: ["\t", ...numbers],
            size: smallSize,
            font: fontFamily,
            color,
          }),
        ],
      }),
    ],
  });
}

/**
 * A page-sized image anchored behind the text, so the theme's wash (or the
 * cover art) reaches the sheet edge exactly like it does on the printed page.
 * The bytes live in the .docx package — nothing is linked or downloaded.
 */
function pageHeader(
  data: Uint8Array | undefined,
  dims: PaperDims,
  runningHeader: string | null,
  color: string,
  fontSizeHalfPoints: number,
  fontFamily: string,
  alignment: (typeof AlignmentType)[keyof typeof AlignmentType],
  warnings?: DocxExportWarnings,
): Header | undefined {
  if (!data && !runningHeader) return undefined;
  const children: ParagraphChild[] = [];
  if (data) {
    children.push(
      new ImageRun({
        type: "png",
        data,
        transformation: { width: dims.width, height: dims.height },
        floating: {
          behindDocument: true,
          allowOverlap: true,
          zIndex: 0,
          horizontalPosition: { relative: HorizontalPositionRelativeFrom.PAGE, offset: 0 },
          verticalPosition: { relative: VerticalPositionRelativeFrom.PAGE, offset: 0 },
          wrap: { type: TextWrappingType.NONE },
        },
      }),
    );
  }
  if (runningHeader) {
    children.push(
      ...inlineRuns(
        runningHeader,
        {
          size: docxTypeScale(fontSizeHalfPoints).small,
          font: fontFamily,
          bold: true,
          allCaps: true,
          characterSpacing: 60,
          color,
        },
        [],
        undefined,
        warnings,
        "Header",
      ),
    );
  }
  return new Header({
    children: [
      new Paragraph({
        alignment,
        spacing: { before: 0, after: 0 },
        children,
      }),
    ],
  });
}

/**
 * Assemble the final Word document from content, design, and paper settings.
 * Chosen page size (custom included) and per-side margins, themed
 * typography and furniture.
 */
async function assembleDocx({
  title,
  description,
  children,
  options,
  design,
  art,
  footerLeft,
  runningHeader,
  headerAlignment = AlignmentType.CENTER,
  coverDark,
  singleColumnPrefixCount = 0,
  onStatus,
  warnings,
  signal,
}: {
  title: string;
  description?: string;
  children: (Paragraph | Table)[];
  options: DocxPageGeometryOptions & {
    fontScale: PaperFontScale;
    /** Word-style point size that wins over `fontScale` when set. */
    fontSizePt?: number;
    typeface: PaperTypeface;
    spacing: PaperSpacing;
    footerStyle: PaperFooterStyle;
    columns?: PaperColumns;
  };
  design: DocxPaperDesign;
  art: { cover?: Uint8Array; wash?: Uint8Array };
  footerLeft: string;
  runningHeader: string | null;
  headerAlignment?: (typeof AlignmentType)[keyof typeof AlignmentType];
  /** true when page one carries the dark/light themed cover art */
  coverDark: boolean;
  /** Leading children (cover/title) kept full-width when columns=2. */
  singleColumnPrefixCount?: number;
  onStatus?: (message: string) => void;
  warnings?: DocxExportWarnings;
  signal?: AbortSignal;
}): Promise<Blob> {
  const geometry = docxPageGeometry(options);
  const dims = geometry.dims;
  const contentWidth = px(geometry.contentWidthPx);
  const bodyFontSizeHalfPoints = docxBodyFontSizeHalfPoints(options.fontScale, options.fontSizePt);
  // One document font for every export (see DOCX_DOCUMENT_FONT): the
  // saved typeface and the theme's body/heading fonts never reach the
  // .docx — the classic theme's body font is even the literal CSS var
  // "var(--font-sans-family)", which Word would print as a font name.
  const fontFamily = DOCX_DOCUMENT_FONT;
  // The slider's percent scales the design's line spacing proportionally:
  // 85% of the rhythm is 85% of the line spacing, so the Word export
  // matches the density the slider shows on screen.
  const lineSpacing = Math.round(design.lineSpacing * (normalizeSpacing(options.spacing) / 100));
  // Headings step up from the body by the one shared scale (1.8 / 1.4 /
  // 1.2 / 1.0×) — no heading style may carry its own stray size, and the
  // Heading 1 style carries no pageBreakBefore (H4: breaks live only at
  // call sites, so no blank pages).
  const scale = docxTypeScale(bodyFontSizeHalfPoints);
  const headingSizes = {
    1: scale.heading1,
    2: scale.heading2,
    3: scale.heading3,
    4: scale.heading4,
  };

  const headingStyle = (level: 1 | 2 | 3 | 4) => ({
    id: `Heading${level}`,
    name: `Heading ${level}`,
    basedOn: "Normal",
    next: "Normal",
    quickFormat: true,
    run: {
      font: fontFamily,
      size: headingSizes[level],
      bold: true,
      color: design.accent,
    },
    paragraph: {
      spacing: {
        before:
          level === 1
            ? design.paragraphAfter * 3
            : level === 2
              ? design.paragraphAfter * 2
              : level === 3
                ? design.paragraphAfter
                : Math.round(design.paragraphAfter * 0.75),
        after: Math.round(design.paragraphAfter * 0.8),
      },
      keepNext: true,
      outlineLevel: level - 1,
      ...(level === 1
        ? {
            border: {
              bottom: {
                style:
                  design.headingRule === "double"
                    ? BorderStyle.DOUBLE
                    : design.headingRule === "dotted"
                      ? BorderStyle.DOTTED
                      : design.headingRule === "dashed"
                        ? BorderStyle.DASHED
                        : BorderStyle.SINGLE,
                size: 12,
                color: design.accent,
                space: 6,
              },
            },
          }
        : {}),
    },
  });

  const bodyHeader = pageHeader(
    art.wash,
    dims,
    runningHeader,
    design.muted,
    bodyFontSizeHalfPoints,
    fontFamily,
    headerAlignment,
    warnings,
  );
  const bodyFooter = pageFooter(
    options.footerStyle,
    footerLeft,
    design.muted,
    contentWidth,
    bodyFontSizeHalfPoints,
    fontFamily,
    warnings,
  );
  const coverHeader = coverDark
    ? pageHeader(
        art.cover,
        dims,
        null,
        design.cover.muted,
        bodyFontSizeHalfPoints,
        fontFamily,
        headerAlignment,
        warnings,
      )
    : undefined;
  const coverFooter = coverDark
    ? pageFooter(
        options.footerStyle,
        footerLeft,
        design.cover.muted,
        contentWidth,
        bodyFontSizeHalfPoints,
        fontFamily,
        warnings,
      )
    : undefined;

  const docxDocument = new Document({
    creator: "Knowly",
    title,
    description,
    features: { updateFields: true },
    styles: {
      default: {
        document: {
          run: { font: fontFamily, size: bodyFontSizeHalfPoints, color: design.ink },
          paragraph: {
            spacing: {
              line: lineSpacing,
              lineRule: "auto",
            },
          },
        },
      },
      paragraphStyles: [headingStyle(1), headingStyle(2), headingStyle(3), headingStyle(4)],
    },
    sections: (() => {
      const pageProps = {
        page: {
          size: {
            width: px(dims.width),
            height: px(dims.height),
            orientation:
              options.orientation === "landscape"
                ? PageOrientation.LANDSCAPE
                : PageOrientation.PORTRAIT,
          },
          // The margins picked in the studio, per side (0.5in each
          // side only when nothing was ever picked).
          margin: geometry.marginTwips,
        },
      };
      const headers =
        bodyHeader || coverHeader
          ? {
              headers: {
                ...(bodyHeader ? { default: bodyHeader } : {}),
                ...(coverHeader ? { first: coverHeader } : {}),
              },
            }
          : {};
      const footers =
        bodyFooter || coverFooter
          ? {
              footers: {
                ...(bodyFooter ? { default: bodyFooter } : {}),
                ...(coverFooter ? { first: coverFooter } : {}),
              },
            }
          : {};
      const twoCol = options.columns === 2;
      const prefix = twoCol ? Math.min(Math.max(singleColumnPrefixCount, 0), children.length) : 0;
      if (!twoCol || prefix === 0) {
        return [
          {
            properties: {
              ...(coverHeader ? { titlePage: true } : {}),
              ...pageProps,
              ...(twoCol ? { column: { count: 2, space: 480, equalWidth: true } } : {}),
            },
            ...headers,
            ...footers,
            children,
          },
        ];
      }
      // Cover/title full-width, body in two columns on the same page
      // flow: a continuous section break, never a forced new page
      // (compact heroes and cheat-sheet titles share page 1).
      return [
        {
          properties: {
            ...(coverHeader ? { titlePage: true } : {}),
            ...pageProps,
          },
          ...headers,
          ...footers,
          children: children.slice(0, prefix),
        },
        {
          properties: {
            type: SectionType.CONTINUOUS,
            ...pageProps,
            column: { count: 2, space: 480, equalWidth: true },
          },
          ...headers,
          ...footers,
          children: children.slice(prefix),
        },
      ];
    })(),
  });

  onStatus?.("Compressing the Word document (90%)…");
  // Last chance to cancel before the pack: `Packer.toBlob` itself is one
  // monolithic, uncancellable step (see the streaming note at the top of
  // this file) — yield first so the tab gets a final paint and a cancel
  // click lands before the zip build starts.
  throwIfAborted(signal);
  await yieldToEventLoop();
  throwIfAborted(signal);
  const blob = await Packer.toBlob(docxDocument);
  onStatus?.("Done! Download ready (100%)");
  return blob;
}
