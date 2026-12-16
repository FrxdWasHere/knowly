/**
 * Document extraction for Smart Mode.
 *
 * Every supported format is converted to plain text plus light metadata. The
 * heavy parsers are loaded on demand so the app stays fast and the server
 * bundle never touches browser-only code.
 *
 * DOCX pipeline (`extractFromDOCX`): mammoth is the primary converter
 * (`convertToHtml` + a small HTML→structured-text step), because the old
 * hand-rolled regex layer could not tell content from markup — tracked
 * deletions, field codes and hidden text all leaked through, and it could
 * not resolve relationships (footnotes, images, hyperlinks, numbering).
 * The hand-rolled extractor is kept as the fallback when mammoth throws.
 * Mammoth is loaded on demand inside `mammothToHtml` (item 107), so the
 * ~2 MB parser is not in the initial bundle for users who never upload a
 * .docx. Before mammoth runs, the package is pre-processed with JSZip: runs marked
 * hidden/vanished are stripped (mammoth does not do this) and OMML equations
 * are linearised to plain text (mammoth drops them entirely). Headers and
 * footers are read directly from the package in both paths, since mammoth
 * drops them.
 */

import type JSZip from "jszip";

import { ensurePromiseWithResolvers } from "./pdfjs-polyfills";

export interface ExtractedContent {
  text: string;
  metadata: {
    title?: string;
    author?: string;
    pageCount?: number;
    wordCount?: number;
    lastModified?: number;
  };
  sections?: Section[];
  /**
   * Sections dropped by the `MAX_DOCUMENT_SECTIONS` cap, if any — the
   * tail of a long document keeps its text, but its headings are not
   * available for topic analysis. Absent when nothing was dropped.
   */
  truncatedSections?: number;
}

/** Long documents keep their structure: forty sections was silently
 * dropping the tail of anything chaptered. Two hundred covers a long
 * textbook import; past that, `truncatedSections` says what was cut. */
export const MAX_DOCUMENT_SECTIONS = 200;

export interface Section {
  title: string;
  level: number;
  text: string;
  startIndex: number;
  endIndex: number;
}

/** Per-file cap for .docx uploads (finding 11): enforced before any bytes are read. */
export const DOCX_MAX_FILE_SIZE_BYTES = 25 * 1024 * 1024;
export const DOCX_MAX_FILE_SIZE_MB = 25;

const DOCX_TOO_LARGE = `This Word file is too large to open (over ${DOCX_MAX_FILE_SIZE_MB} MB). Split it into smaller files and try again.`;
const DOCX_IMAGE_ONLY =
  "This document appears to contain mostly images, which can't be read as text. Add alt text to the images in Word, or use a document with selectable text instead.";
const DOCX_CORRUPT =
  "This Word file looks corrupt or truncated, so it couldn't be opened. Try re-saving or re-downloading it.";
const DOCX_PROTECTED =
  "This file looks password-protected, or was saved in the older .doc format. Remove the password in Word, or save it as an unprotected .docx file, and try again.";

const countWords = (text: string) => (text.trim() ? text.trim().split(/\s+/).length : 0);

const NAMED_ENTITIES: Record<string, string> = {
  copy: "©",
  reg: "®",
  trade: "™",
  hellip: "…",
  mdash: "—",
  ndash: "–",
  laquo: "«",
  raquo: "»",
  lsquo: "‘",
  rsquo: "’",
  ldquo: "“",
  rdquo: "”",
  bull: "•",
  middot: "·",
  times: "×",
  divide: "÷",
  plusmn: "±",
  deg: "°",
  sect: "§",
  para: "¶",
};

const safeFromCodePoint = (code: number): string => {
  try {
    return String.fromCodePoint(code);
  } catch {
    return "�";
  }
};

const decodeEntities = (text: string) =>
  text
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&apos;/gi, "'")
    .replace(/&([a-z]+);/gi, (_, name) => NAMED_ENTITIES[name.toLowerCase()] ?? `&${name};`)
    .replace(/&#(\d+);/g, (_, code) => safeFromCodePoint(Number(code)))
    .replace(/&#x([0-9a-f]+);/gi, (_, code) => safeFromCodePoint(parseInt(code, 16)));

const escapeXml = (text: string) =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/**
 * Normalise WordprocessingML namespace prefixes once up front. Most
 * producers bind them to `w` / `wp` / `m`, but any prefix is legal XML —
 * a file that binds WordprocessingML to e.g. `x:` used to silently lose
 * paragraph breaks and structure on the fallback path, where every
 * pattern is written as `w:…`, and a non-`wp:` drawing prefix lost image
 * alt text the same way. Tags (`<x:p>`) and namespaced attributes
 * (`x:val="…"`) are rewritten; the `xmlns:x` declaration itself is left
 * alone (harmless once nothing references the prefix). Files that already
 * use the usual prefixes pass through untouched, and a part with no
 * matching namespace declaration is returned as-is.
 */
const W_NAMESPACE = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
const WP_NAMESPACE = "http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing";
const M_NAMESPACE = "http://schemas.openxmlformats.org/officeDocument/2006/math";

const NORMALISED_NAMESPACES: [string, string][] = [
  [W_NAMESPACE, "w"],
  [WP_NAMESPACE, "wp"],
  [M_NAMESPACE, "m"],
];

function normalizeXmlPrefixes(xml: string): string {
  let out = xml;
  for (const [uri, target] of NORMALISED_NAMESPACES) {
    const declared = new RegExp(
      `xmlns:([A-Za-z_][\\w.-]*)=["']${uri.replace(/\//g, "\\/")}["']`,
    ).exec(out);
    const prefix = declared?.[1];
    if (!prefix || prefix === target) continue;
    const escaped = prefix.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    out = out
      .replace(new RegExp(`<(/?)${escaped}:`, "g"), `<$1${target}:`)
      .replace(new RegExp(`(\\s)${escaped}:([A-Za-z][\\w.-]*)=`, "g"), `$1${target}:$2=`);
  }
  return out;
}

function tidy(text: string): string {
  return decodeEntities(text)
    .replace(/\r\n?/g, "\n")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function titleFromName(name: string): string {
  return name
    .replace(/\.[^/.]+$/, "")
    .replace(/[_-]+/g, " ")
    .trim();
}

function buildSectionsWithCount(text: string): { sections: Section[]; total: number } {
  const lines = text.split("\n");
  const sections: Section[] = [];
  let offset = 0;
  let current: Section | null = null;

  // Real `#` headings (from DOCX styles via mammoth/fallback, or Markdown)
  // mean the document already has structure: the guess-the-heading
  // heuristic is disabled entirely, otherwise short body lines like
  // "Kept text" become fake sections and swallow the real heading above
  // them (finding 8b). The heuristic stays as a fallback for unstyled text.
  const hasRealHeadings = lines.some((line) => /^#{1,4}\s+\S/.test(line));

  const push = () => {
    if (!current) return;
    current.endIndex = offset;
    current.text = current.text.trim();
    if (current.text) sections.push(current);
    current = null;
  };

  lines.forEach((line, index) => {
    const heading = line.match(/^#{1,4}\s+(.+)$/);
    const looksLikeHeading =
      !hasRealHeadings &&
      !heading &&
      line.trim().length >= 3 &&
      line.trim().length <= 70 &&
      /^[A-Z0-9]/.test(line.trim()) &&
      !/[.!?]$/.test(line.trim()) &&
      line.trim().split(/\s+/).length <= 9;

    if (heading || looksLikeHeading) {
      push();
      current = {
        title: (heading ? heading[1] : line).trim(),
        // The level is the count of '#' markers — the whole match's length
        // is the line length, not the level (an old bug made every
        // markdown heading level 4).
        level: heading ? Math.min(4, heading[0].match(/^#+/)?.[0].length ?? 1) : 1,
        text: "",
        startIndex: offset,
        endIndex: offset,
      };
    } else if (current) {
      current.text += `${line}\n`;
    }
    // Newlines sit *between* lines, so the final line adds no trailing +1
    // (the old code overcounted the last section's endIndex by 1).
    offset += line.length + (index < lines.length - 1 ? 1 : 0);
  });
  push();

  const total = sections.length;
  return { sections: sections.slice(0, MAX_DOCUMENT_SECTIONS), total };
}

function buildSections(text: string): Section[] {
  return buildSectionsWithCount(text).sections;
}

/** Sections plus how many the cap dropped, so extractors can warn. */
function extractSections(text: string): Pick<ExtractedContent, "sections" | "truncatedSections"> {
  const { sections, total } = buildSectionsWithCount(text);
  return {
    sections,
    ...(total > sections.length ? { truncatedSections: total - sections.length } : {}),
  };
}

export async function extractFromText(file: File): Promise<ExtractedContent> {
  const text = tidy(await file.text());
  return {
    text,
    metadata: {
      title: titleFromName(file.name),
      wordCount: countWords(text),
      lastModified: file.lastModified,
    },
    ...extractSections(text),
  };
}

export const extractFromMarkdown = extractFromText;

export async function extractFromHTML(file: File): Promise<ExtractedContent> {
  const raw = await file.text();
  const text = tidy(
    raw
      .replace(/<script[\s\S]*?<\/script>/gi, " ")
      .replace(/<style[\s\S]*?<\/style>/gi, " ")
      .replace(/<head[\s\S]*?<\/head>/gi, " ")
      .replace(/<\/(p|div|section|article|li|h[1-6]|tr|blockquote)>/gi, "\n")
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<li[^>]*>/gi, "• ")
      .replace(/<[^>]+>/g, " "),
  );
  const titleMatch = raw.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  return {
    text,
    metadata: {
      title: titleMatch ? tidy(titleMatch[1]) : titleFromName(file.name),
      wordCount: countWords(text),
      lastModified: file.lastModified,
    },
    ...extractSections(text),
  };
}

export async function extractFromPDF(file: File): Promise<ExtractedContent> {
  // pdf.js needs Promise.withResolvers (Chrome 119+); Chromium 109 does
  // not have it — see src/lib/pdfjs-polyfills.ts.
  ensurePromiseWithResolvers();
  const pdfjs = await import("pdfjs-dist");
  const worker = (await import("pdfjs-dist/build/pdf.worker.min.mjs?url")).default;
  pdfjs.GlobalWorkerOptions.workerSrc = worker;

  const data = await file.arrayBuffer();
  const pdf = await pdfjs.getDocument({ data }).promise;
  const parts: string[] = [];
  const sections: Section[] = [];
  let offset = 0;

  for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
    const page = await pdf.getPage(pageNumber);
    const content = await page.getTextContent();
    const pageText = content.items
      .map((item) => ("str" in item ? item.str : ""))
      .join(" ")
      .replace(/\s+/g, " ")
      .trim();
    const block = `[Page ${pageNumber}]\n${pageText}`;
    if (pageText) {
      sections.push({
        title: `Page ${pageNumber}`,
        level: 1,
        text: pageText,
        startIndex: offset,
        endIndex: offset + block.length,
      });
      parts.push(block);
      offset += block.length + 2;
    }
  }

  const text = tidy(parts.join("\n\n"));
  return {
    text,
    metadata: {
      title: titleFromName(file.name),
      pageCount: pdf.numPages,
      wordCount: countWords(text),
      lastModified: file.lastModified,
    },
    sections: sections.length ? sections : undefined,
  };
}

const ZIP_MAX_INFLATED_BYTES = 50 * 1024 * 1024;
const ZIP_MAX_PART_BYTES = 10 * 1024 * 1024;

/** Zip-bomb guard: reject archives whose inflated XML is huge, using
 * JSZip's recorded uncompressed sizes before inflating anything. */
function assertZipInflationCap(zip: { files: Record<string, unknown> }): void {
  let total = 0;
  for (const entry of Object.values(zip.files)) {
    const size = (entry as { _data?: { uncompressedSize?: number } })?._data?.uncompressedSize;
    if (typeof size !== "number") continue;
    if (size > ZIP_MAX_PART_BYTES)
      throw new Error("This file expands to too much content to open safely.");
    total += size;
    if (total > ZIP_MAX_INFLATED_BYTES)
      throw new Error("This file expands to too much content to open safely.");
  }
}

async function readZipText(
  file: File,
  pick: (entries: string[]) => string[],
): Promise<{ text: string; count: number }> {
  const JSZip = (await import("jszip")).default;
  if (file.size > DOCX_MAX_FILE_SIZE_BYTES) throw new Error(DOCX_TOO_LARGE);
  const zip = await JSZip.loadAsync(await file.arrayBuffer());
  assertZipInflationCap(zip);
  const entries = pick(Object.keys(zip.files)).sort((a, b) =>
    a.localeCompare(b, undefined, { numeric: true }),
  );
  const parts: string[] = [];
  for (const entry of entries) {
    const xml = await zip.file(entry)?.async("string");
    if (xml) parts.push(xml);
  }
  return { text: parts.join("\n"), count: entries.length };
}

/* ------------------------------------------------------------------ *
 * DOCX
 * ------------------------------------------------------------------ */

async function sniffDocxMagic(file: File): Promise<"zip" | "ole" | "other"> {
  const head = new Uint8Array(await file.slice(0, 4).arrayBuffer());
  if (
    head.length >= 4 &&
    head[0] === 0xd0 &&
    head[1] === 0xcf &&
    head[2] === 0x11 &&
    head[3] === 0xe0
  ) {
    return "ole";
  }
  if (head.length >= 2 && head[0] === 0x50 && head[1] === 0x4b) return "zip"; // "PK…"
  return "other";
}

async function loadDocxZip(buffer: ArrayBuffer): Promise<JSZip> {
  const JSZipLib = (await import("jszip")).default;
  try {
    const zip = await JSZipLib.loadAsync(buffer);
    assertZipInflationCap(zip);
    return zip;
  } catch (error) {
    // A ZipCrypto-encrypted entry throws at load time ("Encrypted zip are
    // not supported") — that is password protection, not corruption.
    if (error instanceof Error && /expands to too much/.test(error.message)) throw error;
    if (error instanceof Error && /encrypted/i.test(error.message)) {
      throw new Error(DOCX_PROTECTED);
    }
    throw new Error(DOCX_CORRUPT);
  }
}

/** Remove whole elements (`<w:del>…</w:del>`, `<mc:Fallback>…</mc:Fallback>`, …). */
function stripElement(xml: string, qualifiedName: string): string {
  return xml.replace(
    new RegExp(`<${qualifiedName}(?:\\s[^>]*)?>[\\s\\S]*?</${qualifiedName}>`, "g"),
    "",
  );
}

/** Drop runs whose properties mark them hidden (`w:vanish` / `w:webHidden`). */
function stripVanishRuns(xml: string): string {
  return xml.replace(/<w:r\b[^>]*>(?:(?!<\/w:r>)[\s\S])*?<\/w:r>/g, (run) => {
    const rPr = run.match(/<w:rPr>([\s\S]*?)<\/w:rPr>/);
    if (!rPr) return run;
    const hiddenTag = rPr[1].match(/<w:(?:vanish|webHidden)\b[^>]*>/);
    if (!hiddenTag) return run;
    // An explicit val of 0/false means "not hidden" — only strip real hides.
    const val = hiddenTag[0].match(/\bw:val="([^"]*)"/)?.[1]?.toLowerCase();
    return val === "0" || val === "false" || val === "off" || val === "no" ? run : "";
  });
}

function mathRunText(xml: string): string {
  return (
    Array.from(xml.matchAll(/<m:t>([\s\S]*?)<\/m:t>/g))
      .map((match) => decodeEntities(match[1]))
      .join(" ")
      .replace(/\s+/g, " ")
      // A script marker belongs to the run before it: "x ^{2}" reads as
      // "x^{2}", and the same for subscripts.
      .replace(/\s+([_^]\{)/g, "$1")
      .trim()
  );
}

/**
 * Turn OMML equations into readable linear text: fractions become
 * `(num)/(den)`, superscripts/subscripts become `x^{2}` / `x_{i}`, roots
 * become `√(…)`, everything else is the `m:t` runs joined with spaces.
 * The result is a plain run so both the mammoth and the fallback path can
 * read it as normal text.
 */
function lineariseMath(xml: string): string {
  return xml.replace(
    /<m:oMathPara>([\s\S]*?)<\/m:oMathPara>|<m:oMath>([\s\S]*?)<\/m:oMath>/g,
    (_match, para, math) => {
      let inner = (para ?? math) as string;
      // Script objects first: `<m:sSup>` holds the script *before* its
      // base in the XML, so the pair has to be reordered as one unit —
      // replacing a bare `<m:sup>` alone would emit "^{2} x".
      inner = inner.replace(/<m:sSup>([\s\S]*?)<\/m:sSup>/g, (_s, block) => {
        const script = mathRunText(block.match(/<m:sup>([\s\S]*?)<\/m:sup>/)?.[1] ?? "");
        const base = mathRunText(block.match(/<m:e>([\s\S]*?)<\/m:e>/)?.[1] ?? "");
        return `<m:t>${base}^{${script}}</m:t>`;
      });
      inner = inner.replace(/<m:sSub>([\s\S]*?)<\/m:sSub>/g, (_s, block) => {
        const script = mathRunText(block.match(/<m:sub>([\s\S]*?)<\/m:sub>/)?.[1] ?? "");
        const base = mathRunText(block.match(/<m:e>([\s\S]*?)<\/m:e>/)?.[1] ?? "");
        return `<m:t>${base}_{${script}}</m:t>`;
      });
      // Bare scripts (e.g. limits inside `<m:nary>`).
      inner = inner.replace(
        /<m:sup>([\s\S]*?)<\/m:sup>/g,
        (_s, sup) => `<m:t>^{${mathRunText(sup)}}</m:t>`,
      );
      inner = inner.replace(
        /<m:sub>([\s\S]*?)<\/m:sub>/g,
        (_s, sub) => `<m:t>_{${mathRunText(sub)}}</m:t>`,
      );
      inner = inner.replace(/<m:rad>([\s\S]*?)<\/m:rad>/g, (_r, rad) => {
        const base = mathRunText(rad.match(/<m:e>([\s\S]*?)<\/m:e>/)?.[1] ?? rad);
        return `<m:t>√(${base})</m:t>`;
      });
      const withFractions = inner.replace(/<m:f>([\s\S]*?)<\/m:f>/g, (_f, frac) => {
        const num = mathRunText(frac.match(/<m:num>([\s\S]*?)<\/m:num>/)?.[1] ?? "");
        const den = mathRunText(frac.match(/<m:den>([\s\S]*?)<\/m:den>/)?.[1] ?? "");
        return `<m:t>(${num})/(${den})</m:t>`;
      });
      const text = mathRunText(withFractions);
      return text ? `<w:r><w:t>${escapeXml(text)}</w:t></w:r>` : "";
    },
  );
}

/**
 * The one pre-processing step that kills findings 1, 2 and 7 together:
 * tracked deletions / moved-away text, field instruction codes and hidden
 * runs are removed before any text is read, and `w:cr` / `w:noBreakHyphen`
 * are rewritten into forms both paths understand (finding 13).
 * `<mc:Fallback>` is deliberately NOT stripped here: mammoth reads
 * AlternateContent itself (Choice only), but removing the Fallback makes
 * mammoth drop the whole block — the fallback path strips it separately.
 */
function preprocessDocxXml(xml: string): string {
  // Normalise the namespace prefixes first: every pattern below is written
  // as `w:…` / `wp:…` / `m:…`, so a producer that binds WordprocessingML
  // (or the drawing/math namespaces) to another prefix would otherwise
  // slip past all of them.
  let out = normalizeXmlPrefixes(xml);
  for (const tag of ["w:del", "w:moveFrom", "w:delText", "w:instrText", "w:delInstrText"]) {
    out = stripElement(out, tag);
  }
  out = stripVanishRuns(out);
  out = lineariseMath(out);
  out = out.replace(/<w:cr[^>]*\/>/g, "<w:br/>");
  out = out.replace(/<w:noBreakHyphen[^>]*\/>/g, "<w:t>-</w:t>");
  return out;
}

/** Plain text from a single WordprocessingML part (headers, footers, notes). */
function plainTextFromXml(xml: string): string {
  // Fallback path only: drop text-box fallback duplicates (finding 3).
  const clean = preprocessDocxXml(stripElement(xml, "mc:Fallback"));
  return tidy(
    clean
      .replace(/<w:tab[^>]*\/>/g, "\t")
      .replace(/<w:cr[^>]*\/>/g, "\n")
      .replace(/<w:br[^>]*\/>/g, "\n")
      .replace(/<w:br[^>]*>[\s\S]*?<\/w:br>/g, "\n")
      .replace(/<\/w:p>/g, "\n")
      .replace(/<\/w:tr>/g, "\n")
      .replace(/<\/w:tc>/g, " | ")
      .replace(/<[^>]+>/g, ""),
  );
}

function parseRels(xml: string): Map<string, { target: string; type: string }> {
  const map = new Map<string, { target: string; type: string }>();
  for (const match of xml.matchAll(/<Relationship\b[^>]*>/g)) {
    const id = match[0].match(/\bId="([^"]*)"/)?.[1];
    const target = match[0].match(/\bTarget="([^"]*)"/)?.[1];
    const type = match[0].match(/\bType="([^"]*)"/)?.[1] ?? "";
    if (id && target) map.set(id, { target, type });
  }
  return map;
}

async function readCoreMetadata(zip: JSZip): Promise<{
  title?: string;
  author?: string;
  lastModified?: number;
}> {
  const xml = await zip.file("word/docProps/core.xml")?.async("string");
  if (!xml) return {};
  const title = decodeEntities(xml.match(/<dc:title>([\s\S]*?)<\/dc:title>/)?.[1] ?? "").trim();
  const author = decodeEntities(
    xml.match(/<dc:creator>([\s\S]*?)<\/dc:creator>/)?.[1] ?? "",
  ).trim();
  const modified = xml.match(/<dcterms:modified>([\s\S]*?)<\/dcterms:modified>/)?.[1]?.trim();
  const lastModified = modified ? Date.parse(modified) : NaN;
  return {
    title: title || undefined,
    author: author || undefined,
    lastModified: Number.isNaN(lastModified) ? undefined : lastModified,
  };
}

async function readHeaderFooterText(zip: JSZip, kind: "header" | "footer"): Promise<string> {
  const entries = Object.keys(zip.files)
    .filter((entry) => new RegExp(`^word/${kind}\\d+\\.xml$`).test(entry))
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  const parts: string[] = [];
  for (const entry of entries) {
    const xml = await zip.file(entry)?.async("string");
    if (xml) {
      const text = plainTextFromXml(xml);
      if (text) parts.push(text);
    }
  }
  return parts.join("\n");
}

interface NumLevel {
  format: string;
  text: string;
  start: number;
}

interface NumberingModel {
  byNumId: Map<number, Map<number, NumLevel>>;
}

function parseNumbering(xml: string | null): NumberingModel {
  const byNumId = new Map<number, Map<number, NumLevel>>();
  if (!xml) return { byNumId };
  const abstracts = new Map<number, Map<number, NumLevel>>();
  for (const a of xml.matchAll(
    /<w:abstractNum\b[^>]*w:abstractNumId="(\d+)"[^>]*>([\s\S]*?)<\/w:abstractNum>/g,
  )) {
    const levels = new Map<number, NumLevel>();
    for (const lvl of a[2].matchAll(/<w:lvl\b[^>]*w:ilvl="(\d+)"[^>]*>([\s\S]*?)<\/w:lvl>/g)) {
      levels.set(Number(lvl[1]), {
        format: lvl[2].match(/<w:numFmt\b[^>]*w:val="([^"]*)"/)?.[1] ?? "decimal",
        text: lvl[2].match(/<w:lvlText\b[^>]*w:val="([^"]*)"/)?.[1] ?? "",
        start: Number(lvl[2].match(/<w:start\b[^>]*w:val="(\d+)"/)?.[1] ?? 1),
      });
    }
    abstracts.set(Number(a[1]), levels);
  }
  for (const n of xml.matchAll(/<w:num\b[^>]*w:numId="(\d+)"[^>]*>([\s\S]*?)<\/w:num>/g)) {
    const absId = Number(n[2].match(/<w:abstractNumId\b[^>]*w:val="(\d+)"/)?.[1] ?? NaN);
    const levels = abstracts.get(absId);
    if (levels) byNumId.set(Number(n[1]), levels);
  }
  return { byNumId };
}

function toRoman(n: number): string {
  const table: [number, string][] = [
    [1000, "M"],
    [900, "CM"],
    [500, "D"],
    [400, "CD"],
    [100, "C"],
    [90, "XC"],
    [50, "L"],
    [40, "XL"],
    [10, "X"],
    [9, "IX"],
    [5, "V"],
    [4, "IV"],
    [1, "I"],
  ];
  let out = "";
  let rest = Math.max(1, n);
  for (const [value, symbol] of table) {
    while (rest >= value) {
      out += symbol;
      rest -= value;
    }
  }
  return out;
}

function formatCounter(format: string, n: number): string {
  switch (format) {
    case "lowerLetter":
      return String.fromCharCode(96 + ((((n - 1) % 26) + 26) % 26) + 1);
    case "upperLetter":
      return String.fromCharCode(64 + ((((n - 1) % 26) + 26) % 26) + 1);
    case "lowerRoman":
      return toRoman(n).toLowerCase();
    case "upperRoman":
      return toRoman(n);
    case "decimal":
    default:
      return String(n);
  }
}

/** Per-document list counters, honouring `ilvl` nesting and `start` values. */
class ListCounters {
  private counts = new Map<number, number[]>();

  prefix(numId: number, ilvl: number, model: NumberingModel): string {
    const levels = model.byNumId.get(numId);
    if (!levels) return "";
    const level = levels.get(ilvl);
    if (!level) return "";
    let counts = this.counts.get(numId);
    if (!counts) {
      counts = [];
      this.counts.set(numId, counts);
    }
    counts.length = ilvl + 1; // returning to a shallower level resets deeper ones
    counts[ilvl] = counts[ilvl] === undefined ? level.start : counts[ilvl] + 1;
    const indent = "\t".repeat(ilvl);
    if (level.format === "bullet") return `${indent}${level.text || "•"} `;
    const label = formatCounter(level.format, counts[ilvl]);
    return `${indent}${(level.text || "%1.").replace(/%\d/g, label)} `;
  }
}

function parseNotes(xml: string | null, tag: "footnote" | "endnote"): Map<number, string> {
  const map = new Map<number, string>();
  if (!xml) return map;
  // The open tag must not be self-closing: `<w:footnote …/>` separator
  // entries would otherwise swallow the following real note as their body.
  const pattern = new RegExp(`<w:${tag}\\b([^>]*[^/>])>([\\s\\S]*?)</w:${tag}>`, "g");
  for (const match of xml.matchAll(pattern)) {
    if (/\bw:type="(separator|continuationSeparator)"/.test(match[1])) continue;
    const id = Number(match[1].match(/\bw:id="(\d+)"/)?.[1] ?? NaN);
    if (Number.isNaN(id)) continue;
    const text = plainTextFromXml(match[2]);
    if (text) map.set(id, text);
  }
  return map;
}

function parseComments(xml: string | null): { author: string; text: string }[] {
  if (!xml) return [];
  const out: { author: string; text: string }[] = [];
  for (const match of xml.matchAll(/<w:comment\b([^>]*)>([\s\S]*?)<\/w:comment>/g)) {
    const author = decodeEntities(match[1].match(/\bw:author="([^"]*)"/)?.[1] ?? "");
    const text = plainTextFromXml(match[2]);
    if (text) out.push({ author, text });
  }
  return out;
}

interface DocxContext {
  rels: Map<string, { target: string; type: string }>;
  footnotes: Map<number, string>;
  endnotes: Map<number, string>;
  footnoteNumbers: Map<number, number>;
  endnoteNumbers: Map<number, number>;
  nextNoteNumber: number;
}

/** Inline text of one XML fragment: images, hyperlinks, notes, breaks. */
function inlineText(xml: string, ctx: DocxContext): string {
  // Fallback path only: drop text-box fallback duplicates (finding 3).
  let out = preprocessDocxXml(stripElement(xml, "mc:Fallback"));
  out = out.replace(/<w:drawing>[\s\S]*?<\/w:drawing>|<w:pict>[\s\S]*?<\/w:pict>/g, (block) => {
    const descr =
      block.match(/<wp:docPr\b[^>]*\bdescr="([^"]*)"/)?.[1] ?? block.match(/\balt="([^"]*)"/)?.[1];
    return descr ? `[Image: ${decodeEntities(descr)}]` : "[Image]";
  });
  out = out.replace(/<w:hyperlink\b([^>]*)>([\s\S]*?)<\/w:hyperlink>/g, (_match, attrs, inner) => {
    const id = (attrs as string).match(/\br:id="([^"]*)"/)?.[1];
    const rel = id ? ctx.rels.get(id) : undefined;
    const text = inlineText(inner as string, ctx);
    if (rel && rel.target && text && text !== rel.target) return `${text} (${rel.target})`;
    return text;
  });
  const noteRef = (kind: "footnote" | "endnote") => (_match: string, id: string) => {
    const n = Number(id);
    const notes = kind === "footnote" ? ctx.footnotes : ctx.endnotes;
    const numbers = kind === "footnote" ? ctx.footnoteNumbers : ctx.endnoteNumbers;
    if (!notes.has(n)) return "";
    if (!numbers.has(n)) numbers.set(n, ctx.nextNoteNumber++);
    return `[^${numbers.get(n)}]`;
  };
  out = out.replace(/<w:footnoteReference\b[^>]*\bw:id="(\d+)"[^>]*\/>/g, noteRef("footnote"));
  out = out.replace(/<w:endnoteReference\b[^>]*\bw:id="(\d+)"[^>]*\/>/g, noteRef("endnote"));
  out = out
    .replace(/<w:tab[^>]*\/>/g, "\t")
    .replace(/<w:cr[^>]*\/>/g, "\n")
    .replace(/<w:br[^>]*\/>/g, "\n")
    .replace(/<w:br[^>]*>[\s\S]*?<\/w:br>/g, "\n")
    .replace(/<w:noBreakHyphen[^>]*\/>/g, "-")
    .replace(/<[^>]+>/g, "");
  return decodeEntities(out);
}

function paragraphLine(
  pXml: string,
  ctx: DocxContext,
  lists: ListCounters,
  numbering: NumberingModel,
): string {
  const headingLevel = pXml.match(/<w:pStyle\b[^>]*\bw:val="Heading([1-6])"/)?.[1];
  let prefix = "";
  if (!headingLevel) {
    const numPr = pXml.match(/<w:numPr>([\s\S]*?)<\/w:numPr>/);
    if (numPr) {
      const numId = Number(numPr[1].match(/<w:numId\b[^>]*\bw:val="(\d+)"/)?.[1] ?? NaN);
      const ilvl = Number(numPr[1].match(/<w:ilvl\b[^>]*\bw:val="(\d+)"/)?.[1] ?? 0);
      if (!Number.isNaN(numId)) prefix = lists.prefix(numId, ilvl, numbering);
    }
  }
  const text = inlineText(pXml, ctx).trim();
  if (!text) return "";
  if (headingLevel) return `${"#".repeat(Number(headingLevel))} ${text}`;
  return `${prefix}${text}`;
}

/**
 * Top-level `<w:p>` / `<w:tbl>` blocks in document order. Tables are
 * depth-tracked so nested tables stay inside their parent block, and
 * paragraphs inside tables are not returned as body paragraphs.
 */
function splitBlocks(xml: string): string[] {
  const out: string[] = [];
  const re = /<w:(p|tbl)\b[^>]*>|<\/w:(p|tbl)>/g;
  let depth = 0;
  let start = -1;
  let kind = "";
  let match: RegExpExecArray | null;
  while ((match = re.exec(xml))) {
    const isClose = match[0].startsWith("</");
    const tag = match[1] ?? match[2];
    if (!isClose && tag === "tbl") {
      if (depth === 0 && start === -1) {
        start = match.index;
        kind = "tbl";
      }
      depth += 1;
    } else if (isClose && tag === "tbl") {
      depth -= 1;
      if (depth === 0 && kind === "tbl" && start >= 0) {
        out.push(xml.slice(start, re.lastIndex));
        start = -1;
        kind = "";
      }
    } else if (!isClose && tag === "p") {
      if (depth === 0 && start === -1) {
        start = match.index;
        kind = "p";
      }
    } else if (isClose && tag === "p") {
      if (depth === 0 && kind === "p" && start >= 0) {
        out.push(xml.slice(start, re.lastIndex));
        start = -1;
        kind = "";
      }
    }
  }
  return out;
}

/** Top-level elements of one tag, depth-tracked so nested same-tag elements stay inside. */
function splitElements(xml: string, tag: string): string[] {
  const out: string[] = [];
  const re = new RegExp(`<w:${tag}\\b[^>]*>|</w:${tag}>`, "g");
  let depth = 0;
  let start = -1;
  let match: RegExpExecArray | null;
  while ((match = re.exec(xml))) {
    if (match[0].startsWith("</")) {
      depth -= 1;
      if (depth === 0 && start >= 0) {
        out.push(xml.slice(start, re.lastIndex));
        start = -1;
      }
    } else {
      if (depth === 0) start = match.index;
      depth += 1;
    }
  }
  return out;
}

function stripWrapper(xml: string, tag: string): string {
  return xml.replace(new RegExp(`^<w:${tag}\\b[^>]*>`), "").replace(new RegExp(`</w:${tag}>$`), "");
}

function tableLines(
  tblXml: string,
  ctx: DocxContext,
  lists: ListCounters,
  numbering: NumberingModel,
): string[] {
  const rows: string[] = [];
  for (const rowXml of splitElements(tblXml, "tr")) {
    const cells = splitElements(stripWrapper(rowXml, "tr"), "tc")
      // A vertically merged cell's continuation rows carry `<w:vMerge/>`
      // (or `w:val="continue"`) with no content of their own — keeping
      // them leaves phantom ` |  | ` gaps mid-row (finding 19). The
      // `restart` cell that starts the merge is real content and stays.
      .filter((cellXml) => !isVMergeContinue(cellXml))
      .map((cellXml) =>
        bodyLines(stripWrapper(cellXml, "tc"), ctx, lists, numbering).join(" ").trim(),
      );
    while (cells.length && cells[cells.length - 1] === "") cells.pop();
    if (cells.length) rows.push(cells.join(" | "));
  }
  return rows;
}

/** True when a table cell is a vertical-merge continuation, not real content. */
function isVMergeContinue(cellXml: string): boolean {
  const tag = cellXml.match(/<w:vMerge\b[^>]*>/);
  if (!tag) return false;
  return !/\bw:val="restart"/.test(tag[0]);
}

function bodyLines(
  xml: string,
  ctx: DocxContext,
  lists: ListCounters,
  numbering: NumberingModel,
): string[] {
  // Content controls wrap their paragraphs in w:sdtContent; unwrap them so
  // the paragraphs read as normal body text.
  const unwrapped = xml.replace(
    /<w:sdt>[\s\S]*?<w:sdtContent>([\s\S]*?)<\/w:sdtContent>[\s\S]*?<\/w:sdt>/g,
    "$1",
  );
  const lines: string[] = [];
  for (const block of splitBlocks(unwrapped)) {
    if (block.startsWith("<w:tbl")) {
      lines.push(...tableLines(block, ctx, lists, numbering));
    } else {
      const line = paragraphLine(block, ctx, lists, numbering);
      if (line) lines.push(line);
    }
  }
  return lines;
}

/**
 * Hand-rolled fallback extractor: the old regex pipeline with every
 * wrong-content bug patched (findings 1–10, 13, 17, 19, 20). Used when
 * mammoth throws; returns the body text only — headers, footers, metadata
 * and the empty check live in `extractFromDOCX`.
 */
async function extractFromDOCXLegacy(zip: JSZip): Promise<string> {
  const docXmlRaw = await zip.file("word/document.xml")?.async("string");
  if (!docXmlRaw) throw new Error("This Word file has no readable document body.");
  // Every pattern below is written as `w:…` — normalise each part's
  // namespace prefix up front so a non-`w:` producer keeps its paragraph
  // breaks, lists, notes and comments.
  const docXml = normalizeXmlPrefixes(docXmlRaw);
  const relsXml = (await zip.file("word/_rels/document.xml.rels")?.async("string")) ?? "";
  const numberingXml = normalizeXmlPrefixes(
    (await zip.file("word/numbering.xml")?.async("string")) ?? "",
  );
  const footnotesXml = normalizeXmlPrefixes(
    (await zip.file("word/footnotes.xml")?.async("string")) ?? "",
  );
  const endnotesXml = normalizeXmlPrefixes(
    (await zip.file("word/endnotes.xml")?.async("string")) ?? "",
  );
  const commentsXml = normalizeXmlPrefixes(
    (await zip.file("word/comments.xml")?.async("string")) ?? "",
  );

  const ctx: DocxContext = {
    rels: parseRels(relsXml),
    footnotes: parseNotes(footnotesXml ?? null, "footnote"),
    endnotes: parseNotes(endnotesXml ?? null, "endnote"),
    footnoteNumbers: new Map(),
    endnoteNumbers: new Map(),
    nextNoteNumber: 1,
  };
  const lists = new ListCounters();
  const numbering = parseNumbering(numberingXml ?? null);
  const bodyInner = docXml.match(/<w:body>([\s\S]*?)<\/w:body>/)?.[1] ?? docXml;

  const lines = bodyLines(bodyInner, ctx, lists, numbering);

  const noteEntries: [number, string][] = [];
  for (const [id, n] of ctx.footnoteNumbers) {
    const text = ctx.footnotes.get(id);
    if (text) noteEntries.push([n, text]);
  }
  for (const [id, n] of ctx.endnoteNumbers) {
    const text = ctx.endnotes.get(id);
    if (text) noteEntries.push([n, text]);
  }
  noteEntries.sort((a, b) => a[0] - b[0]);
  if (noteEntries.length) {
    lines.push("", ...noteEntries.map(([n, text]) => `[^${n}]: ${text}`));
  }
  const comments = parseComments(commentsXml ?? null);
  if (comments.length) {
    lines.push(
      "",
      "[Comments]",
      ...comments.map((c) => (c.author ? `${c.author}: ${c.text}` : c.text)),
    );
  }
  return tidy(lines.join("\n"));
}

/**
 * Small HTML→structured-text step for mammoth output. Headings become
 * `#` lines (so `buildSections` sees real levels), lists keep their
 * prefixes, tables become ` | ` rows, `<strong>` becomes `**markers**`,
 * links keep their URL in parentheses, images become `[Image: alt]`
 * placeholders, footnote references become `[^n]` with the notes block
 * rendered as `[^n]: …` lines, and comments become a `[Comments]` block.
 */
function mammothHtmlToText(html: string): string {
  const root: string[] = [];
  const sinks: string[][] = [root];
  const listStack: { kind: "ul" | "ol"; counter: number }[] = [];
  const liStack: { prefix: string; footnote: string | null }[] = [];
  const linkStack: { href: string | null }[] = [];
  let table: { rows: string[][]; row: string[] | null } | null = null;
  let commentNumber = "";

  const sink = () => sinks[sinks.length - 1];
  const append = (s: string) => {
    sink().push(s);
  };
  const attr = (tag: string, name: string) =>
    tag.match(new RegExp(`\\b${name}="([^"]*)"`))?.[1] ??
    tag.match(new RegExp(`\\b${name}='([^']*)'`))?.[1];

  for (const token of html.split(/(<[^>]+>)/g)) {
    if (!token) continue;
    if (!token.startsWith("<")) {
      append(decodeEntities(token));
      continue;
    }
    const tagMatch = token.match(/^<\/?([a-zA-Z][a-zA-Z0-9]*)/);
    if (!tagMatch) continue;
    const tagName = tagMatch[1].toLowerCase();
    const isClose = token.startsWith("</");

    if (tagName === "a" && !isClose) {
      linkStack.push({ href: attr(token, "href") ?? null });
      sinks.push([]);
      continue;
    }
    if (tagName === "a" && isClose) {
      const text = sinks.pop()?.join("") ?? "";
      const { href } = linkStack.pop() ?? { href: null };
      if (href) {
        const note = href.match(/^#(footnote|endnote)-(\d+)$/);
        if (note) append(`[^${note[2]}]`);
        else if (href.startsWith("#")) append("");
        else if (text) append(text === href ? text : `${text} (${href})`);
        else append(href);
      } else {
        append(text);
      }
      continue;
    }

    if (tagName === "img") {
      const alt = attr(token, "alt");
      append(alt ? `[Image: ${decodeEntities(alt)}]` : "[Image]");
      continue;
    }
    if ((tagName === "strong" || tagName === "b") && !isClose) {
      append("**");
      continue;
    }
    if ((tagName === "strong" || tagName === "b") && isClose) {
      append("**");
      continue;
    }
    if ((tagName === "em" || tagName === "i") && !isClose) {
      append("*");
      continue;
    }
    if ((tagName === "em" || tagName === "i") && isClose) {
      append("*");
      continue;
    }
    if (tagName === "br" || tagName === "hr") {
      append("\n");
      continue;
    }
    if (/^h[1-6]$/.test(tagName)) {
      if (!isClose) append(`\n${"#".repeat(Number(tagName[1]))} `);
      else append("\n");
      continue;
    }
    if (tagName === "p") {
      append("\n");
      continue;
    }
    if (tagName === "ul" || tagName === "ol") {
      if (!isClose) listStack.push({ kind: tagName, counter: 0 });
      else {
        listStack.pop();
        append("\n");
      }
      continue;
    }
    if (tagName === "li") {
      if (!isClose) {
        const list = listStack[listStack.length - 1];
        const indent = "\t".repeat(Math.max(0, listStack.length - 1));
        let prefix = "";
        if (list?.kind === "ol") {
          list.counter += 1;
          prefix = `${indent}${list.counter}. `;
        } else {
          prefix = `${indent}• `;
        }
        const id = attr(token, "id");
        const footnote = id?.match(/^(?:footnote|endnote)-(\d+)$/)?.[1] ?? null;
        liStack.push({ prefix, footnote });
        sinks.push([]);
      } else {
        const text = (sinks.pop()?.join("") ?? "").trim();
        const { prefix, footnote } = liStack.pop() ?? { prefix: "", footnote: null };
        if (footnote) append(`[^${footnote}] ${text}\n`);
        else if (text) append(`${prefix}${text}\n`);
      }
      continue;
    }
    if (tagName === "table") {
      if (!isClose) table = { rows: [], row: null };
      else {
        const rows = table?.rows ?? [];
        table = null;
        for (const row of rows) {
          const cells = [...row];
          while (cells.length && cells[cells.length - 1] === "") cells.pop();
          if (cells.length) append(`${cells.join(" | ")}\n`);
        }
        append("\n");
      }
      continue;
    }
    if (tagName === "tr") {
      if (!isClose && table) table.row = [];
      else if (isClose && table?.row) {
        table.rows.push(table.row);
        table.row = null;
      }
      continue;
    }
    if (tagName === "td" || tagName === "th") {
      if (!isClose && table) sinks.push([]);
      else if (isClose && table) {
        const text = (sinks.pop()?.join("") ?? "").replace(/\s+/g, " ").trim();
        table.row?.push(text);
      }
      continue;
    }
    if (tagName === "dl") {
      if (!isClose) append("\n[Comments]\n");
      continue;
    }
    if (tagName === "dt") {
      if (!isClose) {
        sinks.push([]);
      } else {
        const text = sinks.pop()?.join("") ?? "";
        commentNumber = text.match(/\[(\d+)\]/)?.[1] ?? "";
      }
      continue;
    }
    if (tagName === "dd") {
      if (!isClose) sinks.push([]);
      else {
        const text = (sinks.pop()?.join("") ?? "").trim();
        if (text) append(`[Comment ${commentNumber || "?"}] ${text}\n`);
      }
      continue;
    }
    if (tagName === "div" || tagName === "section" || tagName === "blockquote") {
      append("\n");
      continue;
    }
    // All other tags (span, sup, sub, …) are dropped; their text flows through.
  }

  return tidy(root.join(""));
}

async function mammothToHtml(buffer: ArrayBuffer): Promise<string> {
  // Item 107: mammoth is imported here, on first DOCX use, not at module
  // top — the parser is ~2 MB and only Smart Mode .docx uploads need it.
  // Same pattern as pdf.js in extractFromPDF below.
  const mammoth = await import("mammoth");
  const options = {
    styleMap: ["comment-reference => sup"],
    // Images are placeholders in plain text: no need to read their bytes.
    convertImage: mammoth.images.imgElement(async () => ({ src: "" })),
  };
  try {
    // The browser build takes { arrayBuffer }; the Node build (used by the
    // test runner) only accepts { buffer } — retry with a Buffer on the
    // "Could not find file in options" rejection.
    return (await mammoth.convertToHtml({ arrayBuffer: buffer }, options)).value;
  } catch (error) {
    if (error instanceof Error && error.message.includes("Could not find file in options")) {
      const nodeBuffer = (globalThis as { Buffer?: { from(data: ArrayBuffer): unknown } }).Buffer;
      if (nodeBuffer) {
        const input = { buffer: nodeBuffer.from(buffer) } as unknown as Parameters<
          typeof mammoth.convertToHtml
        >[0];
        return (await mammoth.convertToHtml(input, options)).value;
      }
    }
    throw error;
  }
}

/**
 * Mammoth path: the package is re-loaded from the same bytes and
 * pre-processed (hidden runs stripped, math linearised) there, so the
 * fallback still sees the original files.
 */
async function extractFromDOCXMammoth(buffer: ArrayBuffer): Promise<string> {
  const mammothZip = await loadDocxZip(buffer);
  for (const part of [
    "word/document.xml",
    "word/footnotes.xml",
    "word/endnotes.xml",
    "word/comments.xml",
  ]) {
    const entry = mammothZip.file(part);
    if (!entry) continue;
    mammothZip.file(part, preprocessDocxXml(await entry.async("string")));
  }
  const cleanBuffer = await mammothZip.generateAsync({ type: "arraybuffer" });
  return mammothHtmlToText(await mammothToHtml(cleanBuffer));
}

/**
 * Mammoth flattens every numbered level to decimal (`a)` becomes `1.`),
 * so documents using letter/roman numbering go through the patched
 * fallback instead — it reads `numbering.xml` and keeps the real format.
 */
function numberingNeedsLegacy(xml: string | null): boolean {
  if (!xml) return false;
  // The numbering part may bind WordprocessingML to a non-`w:` prefix too;
  // normalise before matching, or letter/roman numbering slips through to
  // mammoth and gets flattened to decimal.
  const normalised = normalizeXmlPrefixes(xml);
  for (const match of normalised.matchAll(/<w:numFmt\b[^>]*w:val="([^"]*)"/g)) {
    if (match[1] !== "decimal" && match[1] !== "bullet") return true;
  }
  return false;
}

function assertReadableText(text: string): void {
  const withoutImages = text.replace(/\[Image(?::[^\]]*)?\]/g, "").trim();
  if (withoutImages) return;
  if (/\[Image(?::[^\]]*)?\]/.test(text)) throw new Error(DOCX_IMAGE_ONLY);
  throw new Error("No readable text was found in this file.");
}

/** Messages the user can act on — these pass through untouched. */
const FRIENDLY_DOCX_ERRORS = new Set([
  DOCX_TOO_LARGE,
  DOCX_IMAGE_ONLY,
  DOCX_CORRUPT,
  DOCX_PROTECTED,
  "This Word file has no readable document body.",
  "No readable text was found in this file.",
]);

/**
 * Map a raw failure from inside the package (finding 12) to a message the
 * user can act on. A ZipCrypto-encrypted entry reads as password
 * protection; other recognisably zip-shaped failures (bad compression,
 * truncated entry, missing central directory) read as corruption. Anything
 * else is rethrown as-is, so a real bug in the extractor is never disguised
 * as a bad file.
 */
function asDocxError(error: unknown): Error {
  if (error instanceof Error) {
    if (FRIENDLY_DOCX_ERRORS.has(error.message)) return error;
    if (/encrypted/i.test(error.message)) return new Error(DOCX_PROTECTED);
    if (
      /corrupt|invalid signature|compression|multi-volume|end of data|uncompressed data size|central director/i.test(
        error.message,
      )
    ) {
      return new Error(DOCX_CORRUPT);
    }
  }
  return error instanceof Error ? error : new Error(DOCX_CORRUPT);
}

export async function extractFromDOCX(file: File): Promise<ExtractedContent> {
  if (file.size > DOCX_MAX_FILE_SIZE_BYTES) throw new Error(DOCX_TOO_LARGE);
  const magic = await sniffDocxMagic(file);
  if (magic === "ole") throw new Error(DOCX_PROTECTED);
  if (magic === "other") throw new Error(DOCX_CORRUPT);

  const buffer = await file.arrayBuffer();
  const zip = await loadDocxZip(buffer);
  if (!zip.file("word/document.xml")) {
    throw new Error("This Word file has no readable document body.");
  }

  try {
    return await extractFromDOCXLoaded(zip, buffer, file);
  } catch (error) {
    throw asDocxError(error);
  }
}

async function extractFromDOCXLoaded(
  zip: JSZip,
  buffer: ArrayBuffer,
  file: File,
): Promise<ExtractedContent> {
  const core = await readCoreMetadata(zip);
  const headers = await readHeaderFooterText(zip, "header");
  const footers = await readHeaderFooterText(zip, "footer");
  const numberingXml = await zip.file("word/numbering.xml")?.async("string");

  let bodyText: string;
  if (numberingNeedsLegacy(numberingXml ?? null)) {
    bodyText = await extractFromDOCXLegacy(zip);
  } else {
    try {
      bodyText = await extractFromDOCXMammoth(buffer);
    } catch {
      bodyText = await extractFromDOCXLegacy(zip);
    }
  }
  const text = tidy([headers, bodyText, footers].filter(Boolean).join("\n\n"));
  assertReadableText(text);

  return {
    text,
    metadata: {
      title: core.title ?? titleFromName(file.name),
      author: core.author,
      wordCount: countWords(text),
      lastModified: core.lastModified ?? file.lastModified,
    },
    ...extractSections(text),
  };
}

export async function extractFromPPTX(file: File): Promise<ExtractedContent> {
  const { text: xml, count } = await readZipText(file, (entries) =>
    entries.filter((entry) => /^ppt\/slides\/slide\d+\.xml$/.test(entry)),
  );
  if (!xml) throw new Error("This PowerPoint file has no readable slides.");

  // The joined XML starts with an <?xml …?> declaration before the first
  // <p:sld, which the split would otherwise keep as a phantom empty slide.
  const slides = xml.split(/(?=<p:sld[ >])/).filter((chunk) => chunk.includes("<p:sld"));
  const text = tidy(
    slides
      .map((slide, index) => {
        const runs = Array.from(slide.matchAll(/<a:t>([\s\S]*?)<\/a:t>/g)).map((match) =>
          decodeEntities(match[1]),
        );
        return `[Slide ${index + 1}]\n${runs.join(" ")}`;
      })
      .join("\n\n")
      .replace(/<[^>]+>/g, ""),
  );

  return {
    text,
    metadata: {
      title: titleFromName(file.name),
      pageCount: count,
      wordCount: countWords(text),
      lastModified: file.lastModified,
    },
  };
}

export async function extractFromRTF(file: File): Promise<ExtractedContent> {
  const raw = await file.text();
  let text = raw
    .replace(/\\'([0-9a-f]{2})/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/\\u(-?\d+)\??/g, (_, code) => String.fromCharCode(Number(code) + 65536))
    .replace(/\\par[d]?/g, "\n")
    .replace(/\\line/g, "\n")
    .replace(/\\tab/g, "\t")
    .replace(/\{\\\*[^{}]*\}/g, "")
    .replace(/\{[^{}]*\}/g, "")
    .replace(/\\[a-z]+-?\d* ?/gi, "")
    .replace(/[{}]/g, "");
  text = tidy(text);
  return {
    text,
    metadata: {
      title: titleFromName(file.name),
      wordCount: countWords(text),
      lastModified: file.lastModified,
    },
    ...extractSections(text),
  };
}

export async function extractDocument(file: File): Promise<ExtractedContent> {
  const name = file.name.toLowerCase();
  if (name.endsWith(".pdf")) return extractFromPDF(file);
  if (name.endsWith(".docx")) return extractFromDOCX(file);
  if (name.endsWith(".pptx")) return extractFromPPTX(file);
  if (name.endsWith(".rtf")) return extractFromRTF(file);
  if (name.endsWith(".html") || name.endsWith(".htm")) return extractFromHTML(file);
  if (
    name.endsWith(".txt") ||
    name.endsWith(".md") ||
    name.endsWith(".markdown") ||
    name.endsWith(".json") ||
    name.endsWith(".csv")
  ) {
    return extractFromText(file);
  }
  if (name.endsWith(".doc") || name.endsWith(".ppt")) {
    throw new Error(
      "Legacy .doc and .ppt files are not supported — save them as .docx or .pptx first.",
    );
  }
  // Last resort: treat it as text if the browser can decode it.
  return extractFromText(file);
}
