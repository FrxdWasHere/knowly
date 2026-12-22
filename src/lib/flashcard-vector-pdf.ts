import type { Question } from "@/lib/types";
import { downloadOrShare, type DownloadResult } from "@/lib/download-or-share";
import { displayAnswer } from "@/lib/interactive";
import { flashcardBackOmitsExplanation } from "@/lib/flashcard-sheet-layout";
import { flashcardAttemptTrackerLines } from "@/lib/flashcard-attempt-tracker";
import {
  DOCUMENT_BRAND_CORAL,
  DOCUMENT_BRAND_GRAPE,
  DOCUMENT_BRAND_LEMON,
} from "@/lib/document-themes";

/**
 * Vector PDF export for flashcards (print performance pass), hardened
 * for edge cases (22 Dec 2026).
 *
 * Why: browser print of 60 dense sheets spools slowly. This path draws
 * text and rules directly with jsPDF: no DOM layout, compressed
 * streams, tens of KB instead of megabytes of page images.
 *
 * Edge-case contract — never refuse a deck, never silently garble:
 * - WinAnsi text: jsPDF core Helvetica, true vector.
 * - Math/Greek/symbols: embedded KaTeX TTFs (already a dependency for
 *   math rendering), drawn as vector runs only on faces that need
 *   them. LaTeX source is transliterated to readable math text first
 *   (\frac{1}{2} -> (1)/(2), \sqrt{x} -> √(x), \alpha -> α).
 * - Scripts/emoji/combining marks no bundled font covers (CJK, peso
 *   sign, IPA, Arabic, emoji…): that FACE only is rasterized with the
 *   device's own fonts via canvas and embedded as an image; every
 *   other face stays vector. Counted in the result notice. Without a
 *   canvas (tests/SSR) unsupported glyphs become ? and are counted —
 *   still never silent.
 * - Markdown images with PNG/JPEG data URLs embed as images; other
 *   image sources become a labelled placeholder line + notice.
 * - Every question payload field prints (stimulus, table, chart data,
 *   parts, rubric, grid, checklist, tier 2, assertion/reason,
 *   diagram, blanks…) — nothing is dropped on the floor.
 * - Long faces shrink to a legible floor, then ellipsize AND count as
 *   clipped in the notice. Empty deck/sheets and invalid geometry
 *   fail loudly before any file is produced.
 * - Papers always render light (house rule), whatever the app mode or
 *   doc theme; cut guides follow the studio toggle; single-card
 *   margins follow the studio margins; footer never overprints cards.
 * - Output is untagged (no structure tree): a print-optimized export,
 *   not an accessible PDF. The HTML print path stays.
 */

export interface VectorPdfSide {
  kind: "front" | "back";
  questionIndex: number;
  question: Question;
  display: Question;
}

export interface VectorPdfSheet {
  kind: "front" | "back" | "mixed";
  cells: (VectorPdfSide | null)[];
  gridCols: number;
  gridRows: number;
  sheetNumber: number;
  totalSheets: number;
  multiCard: boolean;
  layout?: {
    cardsPerPage?: number;
    sheetWmm: number;
    sheetHmm: number;
    renderedCardWmm: number;
    renderedCardHmm: number;
    renderedGapMm: number;
    offsetXmm: number;
    offsetYmm: number;
  };
}

export type FlashcardPdfMode = "vector" | "flattened";

export interface VectorPdfOptions {
  /** Per-side content margins (single-card mode), mm. */
  marginsMm?: { top: number; right: number; bottom: number; left: number };
  /** Base face font size, pt. Unset = 13 front / 11 back. */
  fontSizePt?: number;
  /** Draw cut-guide hairlines around cards (default true). */
  cutGuides?: boolean;
  /** Draw the default Knowly brand stripe (default true). */
  brandStripe?: boolean;
  /** Accent for the first stripe segment; defaults to classic coral. */
  brandStripeAccent?: string;
  /** Injectable face rasterizer (tests); default uses canvas. */
  rasterizeFace?: FaceRasterizer;
  /** Skip the download (tests / PDF inspection); return blob instead. */
  returnBlob?: boolean;
  /**
   * "vector" (default): text/rules drawn directly, smallest file.
   * "flattened": printer-safe — each sheet is ONE JPEG image, no
   * fonts, no transparency, no per-glyph operators. Mimics the
   * pages-to-images-to-PDF workaround for printers/spoolers that
   * crash on complex PDFs (Fred, 120 sheets, 22 Dec 2026).
   */
  mode?: FlashcardPdfMode;
  /** Flattened sheet DPI, capped (default 200; 150 lightest). */
  flattenedDpi?: 150 | 200 | 300;
  /** Injectable sheet rasterizer (tests); default uses canvas. */
  rasterizeSheet?: SheetRasterizer;
}

export type SheetRasterizer = (args: {
  sheet: VectorPdfSheet;
  sheetWmm: number;
  sheetHmm: number;
  dpi: number;
  options: VectorPdfOptions;
}) => Promise<{ dataUrl: string; clippedFaces: number; placeholderImages: number } | null>;

export type FaceRasterizer = (args: {
  lines: string[];
  widthMm: number;
  heightMm: number;
  fontPt: number;
}) => Promise<{ dataUrl: string; clipped: boolean } | null>;

/** WinAnsi (CP1252) printable range check for jsPDF core fonts. */
export function isWinAnsiSafe(text: string): boolean {
  for (const ch of text) {
    const code = ch.codePointAt(0) ?? 0;
    if (code === 0x0a || code === 0x09) continue;
    if (code >= 0x20 && code <= 0x7e) continue;
    if (code >= 0xa0 && code <= 0xff) continue;
    if (
      [
        0x2013, 0x2014, 0x2018, 0x2019, 0x201c, 0x201d, 0x2026, 0x2022, 0x20ac, 0x2030, 0x2039,
        0x203a, 0x0152, 0x0153, 0x0160, 0x0161, 0x0178, 0x017d, 0x017e, 0x0192, 0x02c6, 0x02dc,
        0x201a, 0x201e, 0x2020, 0x2021, 0x2030, 0x2039, 0x203a, 0x2122,
      ].includes(code)
    )
      continue;
    return false;
  }
  return true;
}

/**
 * Glyphs the embedded KaTeX fonts cover, by font. Verified against the
 * shipped TTF cmaps (KaTeX_Main-Regular, KaTeX_Math-Italic,
 * KaTeX_AMS-Regular, KaTeX_Size1-Regular).
 */
const SYMBOL_FONTS: { name: string; file: string; chars: string }[] = [
  {
    name: "KaTeXMain",
    file: "KaTeX_Main-Regular.ttf",
    chars: "∞≈±←↔⇒∈⊂∪∩∀∃ΔΩ°′√∫≤≥×÷−–⊃∂∇⊥∥∠∅△",
  },
  { name: "KaTeXMath", file: "KaTeX_Math-Italic.ttf", chars: "αβγδεζηθικλμνξπρστυφχψωΓΘΛΞΠΣΦΨΩ" },
  { name: "KaTeXAMS", file: "KaTeX_AMS-Regular.ttf", chars: "✓★→←≈−∴∵" },
  { name: "KaTeXSize1", file: "KaTeX_Size1-Regular.ttf", chars: "∑√∫∏" },
];
const SYMBOL_CHAR_FONT = new Map<string, string>();
for (const font of SYMBOL_FONTS) {
  for (const ch of font.chars) if (!SYMBOL_CHAR_FONT.has(ch)) SYMBOL_CHAR_FONT.set(ch, font.name);
}

/** True when every glyph can be drawn as vector (core or KaTeX). */
export function isVectorSafe(text: string): boolean {
  for (const ch of text) {
    if (isWinAnsiSafe(ch) || SYMBOL_CHAR_FONT.has(ch)) continue;
    return false;
  }
  return true;
}

const GREEK: Record<string, string> = {
  alpha: "α",
  beta: "β",
  gamma: "γ",
  delta: "δ",
  epsilon: "ε",
  zeta: "ζ",
  eta: "η",
  theta: "θ",
  iota: "ι",
  kappa: "κ",
  lambda: "λ",
  mu: "μ",
  nu: "ν",
  xi: "ξ",
  pi: "π",
  rho: "ρ",
  sigma: "σ",
  tau: "τ",
  upsilon: "υ",
  phi: "φ",
  chi: "χ",
  psi: "ψ",
  omega: "ω",
  Gamma: "Γ",
  Delta: "Δ",
  Theta: "Θ",
  Lambda: "Λ",
  Xi: "Ξ",
  Pi: "Π",
  Sigma: "Σ",
  Phi: "Φ",
  Psi: "Ψ",
  Omega: "Ω",
};
const LATEX_SYMBOLS: Record<string, string> = {
  times: "×",
  div: "÷",
  pm: "±",
  leq: "≤",
  le: "≤",
  geq: "≥",
  ge: "≥",
  neq: "≠",
  approx: "≈",
  infty: "∞",
  sum: "∑",
  int: "∫",
  prod: "∏",
  sqrt: "√",
  cdot: "·",
  rightarrow: "→",
  leftarrow: "←",
  leftrightarrow: "↔",
  Rightarrow: "⇒",
  in: "∈",
  subset: "⊂",
  cup: "∪",
  cap: "∩",
  forall: "∀",
  exists: "∃",
  degree: "°",
  prime: "′",
  checkmark: "✓",
  star: "★",
  ne: "≠",
  sim: "≈",
  partial: "∂",
  nabla: "∇",
  perp: "⊥",
  parallel: "∥",
  angle: "∠",
  left: "",
  right: "",
  big: "",
  Big: "",
  displaystyle: "",
  quad: " ",
  qquad: "  ",
  cdots: "…",
  ldots: "…",
  to: "→",
  subseteq: "⊂",
  supset: "⊃",
  emptyset: "∅",
  therefore: "∴",
  because: "∵",
};

/** Transliterate LaTeX math to readable plain math text. */
export function latexToPlain(text: string): string {
  // Protect currency: "$5 and $10" is money, not math delimiters.
  const currency: string[] = [];
  let out = text.replace(/\$(?=\d)/g, () => {
    currency.push("$");
    return "\uE000";
  });
  out = out
    .replace(/\\begin\{(?:cases|aligned|array|matrix|pmatrix|bmatrix)\}/g, " ")
    .replace(/\\end\{(?:cases|aligned|array|matrix|pmatrix|bmatrix)\}/g, " ")
    .replace(/\\\\/g, "; ")
    .replace(/\\[()[\]]/g, "");
  // \frac{a}{b} / \dfrac / \tfrac, nested one level at a time.
  for (let i = 0; i < 8; i++) {
    const next = out.replace(
      /\\[dt]?frac\s*\{([^{}]*)\}\s*\{([^{}]*)\}/g,
      (_m, a: string, b: string) => `(${a})/(${b})`,
    );
    if (next === out) break;
    out = next;
  }
  out = out
    .replace(/\\sqrt\s*\{([^{}]*)\}/g, "√($1)")
    .replace(/\\(?:text|mathrm|mathbf|mathit|operatorname)\s*\{([^{}]*)\}/g, "$1")
    .replace(/\^\{([^{}]*)\}/g, "^($1)")
    .replace(/_\{([^{}]*)\}/g, "_($1)")
    .replace(/\\([A-Za-z]+)/g, (m, name: string) => GREEK[name] ?? LATEX_SYMBOLS[name] ?? name)
    .replace(/\\([%&_#{}])/g, "$1")
    .replace(/\$\$?/g, "")
    .replace(/[{}]/g, "")
    .replace(/\uE000/g, "$");
  return out;
}

export interface ExtractedImage {
  alt: string;
  dataUrl: string | null;
  source: string;
}

/** Pull markdown images out of text; returns cleaned text + images. */
export function extractImages(text: string): { text: string; images: ExtractedImage[] } {
  const images: ExtractedImage[] = [];
  const cleaned = text.replace(
    /!\[([^\]]*)\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g,
    (_m, alt: string, src: string) => {
      const embeddable = /^data:image\/(png|jpe?g);base64,/i.test(src);
      images.push({ alt: alt || "image", dataUrl: embeddable ? src : null, source: src });
      return embeddable ? "" : `[Image: ${alt || "see original"}]`;
    },
  );
  return { text: cleaned, images };
}

/** Strip light markdown + LaTeX so vector text reads clean. */
export function plainText(text: string): string {
  return latexToPlain(
    text
      .normalize("NFC")
      .replace(/\r\n?/g, "\n")
      .replace(/\t/g, "    ")
      // Control chars (except tab/newline) and bidi overrides corrupt
      // PDF text runs; drop them rather than embedding them.
      // eslint-disable-next-line no-control-regex -- stripping control chars is the point
      .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, "")
      .replace(/\*\*([^*]+)\*\*/g, "$1")
      .replace(/\*([^\s*][^*]*[^\s*]|[^\s*])\*/g, "$1")
      .replace(/`([^`]+)`/g, "$1")
      .replace(/^#{1,6}\s+/gm, "")
      .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1"),
  ).trim();
}

const LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
const letter = (i: number) => LETTERS[i] ?? String(i + 1);

/** Every payload field, as printable lines. Nothing dropped. */
function payloadLines(
  q: Question,
  front: boolean,
  take: (t: string) => string = plainText,
): string[] {
  const lines: string[] = [];
  if (q.stimulus) lines.push(take(q.stimulus), "");
  if (q.stimulusTable?.columns?.length) {
    lines.push(q.stimulusTable.columns.map(take).join(" | "));
    for (const row of q.stimulusTable.rows ?? []) lines.push(row.map(take).join(" | "));
    lines.push("");
  }
  if (q.stimulusChart?.labels?.length) {
    const c = q.stimulusChart;
    lines.push(
      `${c.chartType} chart${c.unit ? ` (${c.unit})` : ""}: ` +
        c.labels.map((label, i) => `${take(label)} = ${c.values[i] ?? ""}`).join(", "),
      "",
    );
  }
  if (q.assertion) lines.push(`Assertion: ${take(q.assertion)}`);
  if (q.reason) lines.push(`Reason: ${take(q.reason)}`);
  if (q.diagram) lines.push(`Diagram: ${take(q.diagram)}`, "");
  if (q.parts?.length) {
    for (const part of q.parts) {
      lines.push(
        `${take(part.label)} ${take(part.question)}${front ? "" : ` — ${take(part.answer)}`}`,
      );
      if (front && part.options?.length)
        part.options.forEach((o, i) => lines.push(`   ${letter(i)}. ${take(o)}`));
    }
    lines.push("");
  }
  if (q.grid?.rows?.length && q.grid.columns?.length) {
    lines.push(
      `Grid: rows ${q.grid.rows.map(take).join(", ")}; columns ${q.grid.columns.map(take).join(", ")}`,
    );
    if (!front && q.grid.correct?.length) lines.push(`Correct cells: ${q.grid.correct.join(", ")}`);
    lines.push("");
  }
  if (q.checklist?.length) {
    q.checklist.forEach((step, i) => lines.push(`[ ] ${i + 1}. ${take(step.step)}`));
    lines.push("");
  }
  if (q.tier2) {
    lines.push(take(q.tier2.question));
    if (front) q.tier2.options.forEach((o, i) => lines.push(`   ${letter(i)}. ${take(o)}`));
    else lines.push(`Tier 2 answer: ${take(q.tier2.answer)}`);
    lines.push("");
  }
  if (!front && q.rubric?.length) {
    lines.push("Rubric:");
    for (const r of q.rubric) lines.push(`- ${take(r.criterion)} (${r.points} pts)`);
    lines.push("");
  }
  if (!front && q.numeric && Number.isFinite(q.numeric.value)) {
    lines.push(
      `Numeric answer: ${q.numeric.value}${q.numeric.unit ? ` ${q.numeric.unit}` : ""}` +
        (q.numeric.tolerance ? ` (±${q.numeric.tolerance})` : ""),
      "",
    );
  }
  return lines;
}

/** Text lines + images for one face, from the shuffled display copy.
 *  At 6+ cards per page the back is answer-only (explanation and
 *  incorrect-explanation omitted, including their images), matching
 *  browser print and DOCX. */
export function vectorSideContent(
  side: VectorPdfSide,
  options?: { cardsPerPage?: number },
): {
  lines: string[];
  images: ExtractedImage[];
} {
  const q = side.question;
  const d = side.display;
  const images: ExtractedImage[] = [];
  const take = (text: string) => {
    const found = extractImages(text);
    images.push(...found.images);
    return plainText(found.text);
  };
  let lines: string[];
  if (side.kind === "back") {
    lines = [`Answer: ${take(displayAnswer(q) || q.answer)}`];
    if (q.correctOptions?.length) lines.push(`Correct: ${q.correctOptions.map(take).join(", ")}`);
    if (q.blanks?.length) lines.push(`Blanks: ${q.blanks.map(take).join(", ")}`);
    // displayAnswer already carries parts/grid/tier2/numeric; rubric
    // criteria are the one payload worth repeating on the back.
    if (q.numeric && Number.isFinite(q.numeric.value)) {
      lines.push(
        `Numeric answer: ${q.numeric.value}${q.numeric.unit ? ` ${q.numeric.unit}` : ""}` +
          (q.numeric.tolerance ? ` (±${q.numeric.tolerance})` : ""),
      );
    }
    if (q.rubric?.length) {
      lines.push("Rubric:");
      for (const r of q.rubric) lines.push(`- ${take(r.criterion)} (${r.points} pts)`);
    }
    if (!flashcardBackOmitsExplanation(options?.cardsPerPage ?? 1)) {
      if (q.explanation) lines.push("", take(q.explanation));
      if (q.incorrectExplanation) lines.push("", take(q.incorrectExplanation));
    }
  } else {
    lines = [...payloadLines(d, true, take), take(d.question)];
    if (d.options?.length) {
      lines.push("");
      d.options.forEach((option, i) => lines.push(`${letter(i)}. ${take(option)}`));
    }
    if (d.items?.length) {
      lines.push("");
      d.items.forEach((item, i) => lines.push(`${i + 1}. ${take(item)}`));
    }
    if (d.pairs?.length) {
      lines.push("");
      d.pairs.forEach((pair, i) => lines.push(`${i + 1}. ${take(pair.left)}`));
      lines.push("");
      d.pairs.forEach((pair, i) => lines.push(`${letter(i)}. ${take(pair.right)}`));
    }
    if (d.wordBank?.length) {
      lines.push("", `Word bank: ${d.wordBank.map(take).join("  ·  ")}`);
    }
  }
  const hasFaceContent = lines.some((line) => line.trim().length > 0);
  if (side.kind === "front") {
    if (!hasFaceContent) lines = ["(blank card)"];
    lines.push("", ...flashcardAttemptTrackerLines());
  }
  // Collapse 3+ blank lines; drop leading/trailing blanks.
  const collapsed: string[] = [];
  for (const line of lines) {
    if (line === "" && (collapsed.length === 0 || collapsed[collapsed.length - 1] === "")) continue;
    collapsed.push(line);
  }
  while (collapsed[collapsed.length - 1] === "") collapsed.pop();
  return { lines: collapsed.length ? collapsed : ["(blank card)"], images };
}

/** Back-compat: lines only. */
export function vectorSideLines(
  side: VectorPdfSide,
  options?: { cardsPerPage?: number },
): string[] {
  return vectorSideContent(side, options).lines;
}

export interface VectorEligibility {
  /** KaTeX fonts actually needed — only these get embedded. */
  symbolFontsNeeded?: string[];
  ok: boolean;
  /** Faces that will rasterize (scripts/emoji beyond bundled fonts). */
  rasterFaces: number;
  /** Faces using embedded KaTeX symbol fonts. */
  symbolFaces: number;
  /** Images that cannot embed and become labelled placeholders. */
  placeholderImages: number;
  blockedCards: number;
  reason?: string;
}

/**
 * Plan, don't refuse: every deck exports. Only an empty plan or
 * invalid geometry is not ok.
 */
export function vectorPdfEligibility(sheets: VectorPdfSheet[]): VectorEligibility {
  let faces = 0;
  let rasterFaces = 0;
  let symbolFaces = 0;
  let placeholderImages = 0;
  const symbolFontsNeeded = new Set<string>();
  for (const sheet of sheets) {
    for (const cell of sheet.cells) {
      if (!cell) continue;
      faces += 1;
      const { lines, images } = vectorSideContent(cell, {
        cardsPerPage: sheet.layout?.cardsPerPage ?? 1,
      });
      const text = lines.join("\n");
      // Collect needed fonts from ALL faces: a mixed raster+symbol
      // face whose raster fails falls back to vector symbol runs.
      for (const ch of text) {
        const f = SYMBOL_CHAR_FONT.get(ch);
        if (f) symbolFontsNeeded.add(f);
      }
      if (!isVectorSafe(text)) rasterFaces += 1;
      else if (!isWinAnsiSafe(text)) symbolFaces += 1;
      placeholderImages += images.filter((img) => !img.dataUrl).length;
    }
  }
  if (faces === 0) {
    return {
      ok: false,
      rasterFaces,
      symbolFaces,
      placeholderImages,
      blockedCards: 0,
      reason: "No cards selected — nothing to export.",
    };
  }
  return {
    ok: true,
    rasterFaces,
    symbolFaces,
    placeholderImages,
    blockedCards: 0,
    symbolFontsNeeded: [...symbolFontsNeeded],
  };
}

export interface VectorPdfResult {
  mode: FlashcardPdfMode;
  pages: number;
  bytes: number;
  download: DownloadResult | null;
  blob?: Blob;
  rasterFaces: number;
  symbolFaces: number;
  clippedFaces: number;
  placeholderImages: number;
  substitutedFaces: number;
  /** Human notice for anything non-pure-vector; empty when pure. */
  notice: string;
}

const MIN_FONT_PT = 6.5;
const BATCH_SHEETS = 20;

type Doc = InstanceType<(typeof import("jspdf"))["jsPDF"]>;

const SYMBOL_FONT_LOADERS: Record<string, () => Promise<{ default: string }>> = {
  "KaTeX_Main-Regular.ttf": () => import("katex/dist/fonts/KaTeX_Main-Regular.ttf?url"),
  "KaTeX_Math-Italic.ttf": () => import("katex/dist/fonts/KaTeX_Math-Italic.ttf?url"),
  "KaTeX_AMS-Regular.ttf": () => import("katex/dist/fonts/KaTeX_AMS-Regular.ttf?url"),
  "KaTeX_Size1-Regular.ttf": () => import("katex/dist/fonts/KaTeX_Size1-Regular.ttf?url"),
};

async function ensureSymbolFonts(doc: Doc, needed?: string[]): Promise<boolean> {
  try {
    // Embed only fonts this deck uses (jsPDF subsets glyphs, but
    // every embedded font program is still RIP work).
    for (const font of SYMBOL_FONTS.filter((f) => !needed?.length || needed.includes(f.name))) {
      const { default: url } = await SYMBOL_FONT_LOADERS[font.file]();
      const res = await fetch(url);
      if (!res.ok) return false;
      const bytes = new Uint8Array(await res.arrayBuffer());
      let binary = "";
      for (let i = 0; i < bytes.length; i += 0x8000) {
        binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
      }
      doc.addFileToVFS(font.file, btoa(binary));
      doc.addFont(font.file, font.name, "normal");
    }
    return true;
  } catch {
    return false;
  }
}

/** Canvas raster for one face, using the device's own fonts. */
export const canvasFaceRasterizer: FaceRasterizer = async ({
  lines,
  widthMm,
  heightMm,
  fontPt,
}) => {
  if (typeof document === "undefined") return null;
  // 200 DPI JPEG: print-sharp for card text, a fraction of the
  // bytes of 300 DPI PNG, and no alpha for printer RIPs to flatten.
  const dpi = 200;
  const scale = dpi / 25.4;
  const fit = Math.min(1, 4096 / (widthMm * scale), 4096 / (heightMm * scale));
  const widthPx = Math.max(64, Math.round(widthMm * scale * fit));
  const heightPx = Math.max(64, Math.round(heightMm * scale * fit));
  const canvas = document.createElement("canvas");
  canvas.width = widthPx;
  canvas.height = heightPx;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, widthPx, heightPx);
  ctx.fillStyle = "#14100c";
  ctx.textBaseline = "top";
  const pxPerPt = (dpi / 72) * (widthPx / (widthMm * scale));
  let pt = Math.max(MIN_FONT_PT, fontPt);
  let wrapped: string[] = [];
  let linePx = 0;
  while (pt >= MIN_FONT_PT) {
    ctx.font = `${pt * pxPerPt}px system-ui, sans-serif`;
    linePx = pt * pxPerPt * 1.28;
    wrapped = [];
    for (const line of lines) {
      if (!line) {
        wrapped.push("");
        continue;
      }
      let current = "";
      // Char-level tokens for scripts without spaces (CJK/Thai) and
      // long URLs: split words that alone exceed the line.
      const tokens = line
        .split(/\s+/)
        .flatMap((word) => (ctx.measureText(word).width > widthPx ? [...word] : [word]));
      for (const word of tokens) {
        const trial = current ? `${current} ${word}` : word;
        if (ctx.measureText(trial).width <= widthPx && current) current = trial;
        else if (!current) current = word;
        else {
          wrapped.push(current);
          current = word;
        }
      }
      if (current) wrapped.push(current);
    }
    if (wrapped.length * linePx <= heightPx) break;
    pt -= 0.5;
  }
  const maxLines = Math.max(1, Math.floor(heightPx / linePx));
  const shown = wrapped.slice(0, maxLines);
  const clipped = wrapped.length > maxLines;
  if (clipped && shown.length) shown[shown.length - 1] = `${shown[shown.length - 1]} …`;
  shown.forEach((line, i) => {
    if (line) ctx.fillText(line, 0, i * linePx);
  });
  return { dataUrl: canvas.toDataURL("image/jpeg", 0.88), clipped };
};

interface DrawStats {
  rasterFaces: number;
  symbolFaces: number;
  clippedFaces: number;
  placeholderImages: number;
  substitutedFaces: number;
}

export async function exportFlashcardsVectorPdf(
  args: {
    deckTitle: string;
    sheets: VectorPdfSheet[];
    sheetWmm: number;
    sheetHmm: number;
    onProgress?: (done: number, total: number) => void;
    signal?: AbortSignal;
  } & VectorPdfOptions,
): Promise<VectorPdfResult> {
  const { deckTitle, sheets, sheetWmm, sheetHmm, onProgress, signal } = args;
  if (!sheets.length) throw new Error("No sheets to export — select at least one card.");
  if (![sheetWmm, sheetHmm].every((v) => Number.isFinite(v) && v >= 20 && v <= 2000)) {
    throw new Error(`Invalid paper size ${sheetWmm}×${sheetHmm} mm for vector PDF.`);
  }
  if (args.marginsMm && !sheets.some((sheet) => sheet.multiCard)) {
    const m = args.marginsMm;
    if (m.left + m.right >= sheetWmm - 10 || m.top + m.bottom >= sheetHmm - 10) {
      throw new Error("Margins leave no room for card content on this paper size.");
    }
  }
  const plan = vectorPdfEligibility(sheets);
  if (!plan.ok) throw new Error(plan.reason ?? "Nothing to export.");

  const { jsPDF } = await import("jspdf");
  const orientation = sheetWmm > sheetHmm ? "landscape" : "portrait";
  const doc = new jsPDF({ orientation, unit: "mm", format: [sheetWmm, sheetHmm], compress: true });
  doc.setProperties({ title: `${deckTitle} flashcards`, creator: "Knowly" });

  const stats: DrawStats = {
    rasterFaces: 0,
    symbolFaces: 0,
    clippedFaces: 0,
    placeholderImages: (args.mode ?? "vector") === "flattened" ? 0 : plan.placeholderImages,
    substitutedFaces: 0,
  };
  const mode: FlashcardPdfMode = args.mode ?? "vector";
  let fontsReady = false;
  if (mode === "vector" && plan.symbolFontsNeeded?.length)
    fontsReady = await ensureSymbolFonts(doc, plan.symbolFontsNeeded);

  // Flattened sheets are heavier per page: smaller batches keep the
  // tab responsive and cancel snappy on huge decks.
  const batch = mode === "flattened" ? 4 : BATCH_SHEETS;
  for (let start = 0; start < sheets.length; start += batch) {
    if (signal?.aborted) throw new DOMException("Vector PDF export cancelled", "AbortError");
    for (const [batchIndex, sheet] of sheets.slice(start, start + batch).entries()) {
      if (signal?.aborted) throw new DOMException("Vector PDF export cancelled", "AbortError");
      if (start + batchIndex > 0) doc.addPage([sheetWmm, sheetHmm], orientation);
      if (mode === "flattened") {
        const rasterize = args.rasterizeSheet ?? canvasSheetRasterizer;
        const dpi = args.flattenedDpi ?? 200;
        const flat = await rasterize({ sheet, sheetWmm, sheetHmm, dpi, options: args });
        if (!flat)
          throw new Error("Flattened PDF needs a browser canvas — use Vector PDF instead.");
        doc.addImage(flat.dataUrl, "JPEG", 0, 0, sheetWmm, sheetHmm);
        stats.rasterFaces += sheet.cells.filter(Boolean).length;
        stats.clippedFaces += flat.clippedFaces;
        stats.placeholderImages += flat.placeholderImages;
        onProgress?.(start + batchIndex + 1, sheets.length);
      } else {
        await drawSheet(doc, sheet, sheetWmm, sheetHmm, args, fontsReady, stats);
      }
    }
    onProgress?.(Math.min(start + batch, sheets.length), sheets.length);
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
  }

  if (signal?.aborted) throw new DOMException("Vector PDF export cancelled", "AbortError");
  const blob = doc.output("blob");
  const filename = `${
    deckTitle
      .replace(/[\\/:*?"<>|]/g, "")
      .trim()
      .slice(0, 80) || "flashcards"
  }-flashcards${mode === "flattened" ? "-flattened" : ""}.pdf`;
  const download = args.returnBlob ? null : await downloadOrShare(blob, filename);
  const notes: string[] = [];
  if (mode === "flattened")
    notes.push(`flattened printer-safe PDF at ${args.flattenedDpi ?? 200} DPI`);
  else if (stats.rasterFaces)
    notes.push(
      `${stats.rasterFaces} face${stats.rasterFaces === 1 ? "" : "s"} flattened to image (scripts/emoji)`,
    );
  if (stats.clippedFaces)
    notes.push(
      `${stats.clippedFaces} face${stats.clippedFaces === 1 ? "" : "s"} too long for the card, shortened with …`,
    );
  if (stats.substitutedFaces)
    notes.push(
      `${stats.substitutedFaces} face${stats.substitutedFaces === 1 ? "" : "s"} had glyphs no font could draw, shown as ?`,
    );
  if (stats.placeholderImages)
    notes.push(
      `${stats.placeholderImages} image${stats.placeholderImages === 1 ? "" : "s"} shown as labelled placeholder`,
    );
  return {
    mode,
    pages: sheets.length,
    bytes: blob.size,
    download,
    blob: args.returnBlob ? blob : undefined,
    ...stats,
    notice: notes.join("; "),
  };
}

/**
 * Flatten one whole sheet to a single JPEG (printer-safe mode).
 * White background, no alpha, capped DPI and canvas size: the page
 * a printer RIP sees is one DCTDecode image and nothing else.
 */
export const canvasSheetRasterizer: SheetRasterizer = async ({
  sheet,
  sheetWmm,
  sheetHmm,
  dpi,
  options,
}) => {
  if (typeof document === "undefined") return null;
  const scale = dpi / 25.4;
  const fit = Math.min(1, 4960 / (sheetWmm * scale), 4960 / (sheetHmm * scale));
  const px = scale * fit; // px per mm
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(64, Math.round(sheetWmm * px));
  canvas.height = Math.max(64, Math.round(sheetHmm * px));
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  let clippedFaces = 0;
  let placeholderImages = 0;
  const cols = Math.max(1, Math.floor(sheet.gridCols) || 1);
  let gridBottom = 0;
  for (const [index, cell] of sheet.cells.entries()) {
    if (!cell) continue;
    const col = index % cols;
    const row = Math.floor(index / cols);
    let x: number, y: number, w: number, h: number;
    if (sheet.multiCard && sheet.layout) {
      const l = sheet.layout;
      w = l.renderedCardWmm;
      h = l.renderedCardHmm;
      x = l.offsetXmm + col * (w + l.renderedGapMm);
      y = l.offsetYmm + row * (h + l.renderedGapMm);
    } else {
      const m = options.marginsMm ?? { top: 10, right: 10, bottom: 12, left: 10 };
      x = m.left;
      y = m.top;
      w = sheetWmm - m.left - m.right;
      h = sheetHmm - m.top - m.bottom;
    }
    gridBottom = Math.max(gridBottom, y + h);
    if (options.cutGuides !== false && sheet.multiCard) {
      ctx.strokeStyle = "#a0a0a0";
      ctx.lineWidth = Math.max(1, 0.2 * px);
      ctx.strokeRect(x * px, y * px, w * px, h * px);
    }
    // Same inset rule as vector mode (multi-card margins, quarter cap).
    const inset = sheet.multiCard
      ? Math.min(options.marginsMm?.top ?? 3, h / 4, options.marginsMm?.left ?? 3, w / 4)
      : 3;
    const { lines, images } = vectorSideContent(cell, {
      cardsPerPage: sheet.layout?.cardsPerPage ?? 1,
    });
    let textYmm = y + inset;
    const textHmm = h - inset * 2;
    ctx.save();
    ctx.beginPath();
    ctx.rect(x * px, y * px, w * px, h * px);
    ctx.clip();
    const embeddable = images.filter((img) => img.dataUrl);
    for (const image of images) {
      if (!image.dataUrl) {
        placeholderImages += 1;
        lines.unshift(`[Image: ${image.alt}]`);
        continue;
      }
      // 45% of face height TOTAL across images, like vector mode.
      const drawn = await drawDataImage(
        ctx,
        image.dataUrl,
        (x + inset) * px,
        textYmm * px,
        (w - inset * 2) * px,
        ((textHmm * 0.45) / Math.max(1, embeddable.length)) * px,
      );
      if (drawn > 0) textYmm += drawn / px + 2;
      else {
        placeholderImages += 1;
        lines.unshift(`[Image: ${image.alt}]`);
      }
    }
    const basePt = Math.max(MIN_FONT_PT, options.fontSizePt ?? (cell.kind === "front" ? 13 : 11));
    const clipped = drawCanvasLines(
      ctx,
      lines,
      (x + inset) * px,
      textYmm * px,
      (w - inset * 2) * px,
      (y + h - inset - textYmm) * px,
      basePt,
      px,
    );
    if (clipped) clippedFaces += 1;
    ctx.restore();
  }
  // Footer only where it cannot overprint a card (same guard as vector).
  if (sheet.sheetNumber && sheet.totalSheets && gridBottom <= sheetHmm - 7) {
    ctx.fillStyle = "#787878";
    ctx.font = `${7 * px * 0.353}px system-ui, sans-serif`;
    ctx.textAlign = "center";
    ctx.fillText(
      `Page ${sheet.sheetNumber} of ${sheet.totalSheets}`,
      canvas.width / 2,
      canvas.height - 4 * px,
    );
    ctx.textAlign = "left";
  }
  return { dataUrl: canvas.toDataURL("image/jpeg", 0.85), clippedFaces, placeholderImages };
};

function drawDataImage(
  ctx: CanvasRenderingContext2D,
  dataUrl: string,
  x: number,
  y: number,
  maxW: number,
  maxH: number,
): Promise<number> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const s = Math.min(maxW / img.width, maxH / img.height);
      const iw = img.width * s,
        ih = img.height * s;
      ctx.drawImage(img, x + (maxW - iw) / 2, y, iw, ih);
      resolve(ih);
    };
    img.onerror = () => resolve(0);
    img.src = dataUrl;
  });
}

/** Wrap + shrink + draw lines on canvas; returns true if clipped. */
function drawCanvasLines(
  ctx: CanvasRenderingContext2D,
  lines: string[],
  x: number,
  y: number,
  widthPx: number,
  heightPx: number,
  basePt: number,
  pxPerMm: number,
): boolean {
  ctx.fillStyle = "#14100c";
  ctx.textBaseline = "top";
  let pt = basePt;
  let wrapped: string[] = [];
  let linePx = 0;
  while (pt >= MIN_FONT_PT) {
    const fontPx = pt * 0.353 * pxPerMm;
    ctx.font = `${fontPx}px system-ui, sans-serif`;
    linePx = fontPx * 1.28;
    wrapped = [];
    for (const line of lines) {
      if (!line) {
        wrapped.push("");
        continue;
      }
      let current = "";
      const tokens = line
        .split(/\s+/)
        .flatMap((word) => (ctx.measureText(word).width > widthPx ? [...word] : [word]));
      for (const word of tokens) {
        const trial = current ? `${current} ${word}` : word;
        if (ctx.measureText(trial).width <= widthPx && current) current = trial;
        else if (!current) current = word;
        else {
          wrapped.push(current);
          current = word;
        }
      }
      if (current) wrapped.push(current);
    }
    if (wrapped.length * linePx <= heightPx) break;
    pt -= 0.5;
  }
  const maxLines = Math.max(1, Math.floor(heightPx / linePx));
  const shown = wrapped.slice(0, maxLines);
  const clipped = wrapped.length > maxLines;
  if (clipped && shown.length) shown[shown.length - 1] = `${shown[shown.length - 1]} …`;
  shown.forEach((line, i) => {
    if (line) ctx.fillText(line, x, y + i * linePx);
  });
  return clipped;
}

async function drawSheet(
  doc: Doc,
  sheet: VectorPdfSheet,
  sheetWmm: number,
  sheetHmm: number,
  options: VectorPdfOptions,
  fontsReady: boolean,
  stats: DrawStats,
) {
  // Papers render light regardless of app mode/theme (house rule).
  doc.setFillColor(255, 255, 255);
  doc.rect(0, 0, sheetWmm, sheetHmm, "F");
  const cols = Math.max(1, Math.floor(sheet.gridCols) || 1);
  let gridBottom = 0;
  for (const [index, cell] of sheet.cells.entries()) {
    if (!cell) continue;
    const col = index % cols;
    const row = Math.floor(index / cols);
    let x: number, y: number, w: number, h: number;
    if (sheet.multiCard && sheet.layout) {
      const l = sheet.layout;
      w = l.renderedCardWmm;
      h = l.renderedCardHmm;
      x = l.offsetXmm + col * (w + l.renderedGapMm);
      y = l.offsetYmm + row * (h + l.renderedGapMm);
    } else {
      const m = options.marginsMm ?? { top: 10, right: 10, bottom: 12, left: 10 };
      const clamp = (v: number) => Math.min(Math.max(Number.isFinite(v) ? v : 10, 0), 50);
      x = clamp(m.left);
      y = clamp(m.top);
      w = sheetWmm - clamp(m.left) - clamp(m.right);
      h = sheetHmm - clamp(m.top) - clamp(m.bottom);
    }
    // Clamp geometry onto the sheet; degenerate cards still get a box.
    x = Math.min(Math.max(x, 0), sheetWmm - 5);
    y = Math.min(Math.max(y, 0), sheetHmm - 5);
    w = Math.min(Math.max(w, 5), sheetWmm - x);
    h = Math.min(Math.max(h, 5), sheetHmm - y);
    gridBottom = Math.max(gridBottom, y + h);
    if (options.brandStripe !== false) {
      drawBrandStripe(
        doc,
        sheet.multiCard ? x : 0,
        sheet.multiCard ? y : 0,
        sheet.multiCard ? w : sheetWmm,
        options.brandStripeAccent ?? DOCUMENT_BRAND_CORAL,
      );
    }
    if (options.cutGuides !== false) {
      doc.setDrawColor(160, 160, 160);
      doc.setLineWidth(0.2);
      // Single-card: the card is the sheet, guide at the sheet edge.
      // Multi-card: guide around each card tile.
      if (sheet.multiCard) doc.rect(x, y, w, h, "S");
      else doc.rect(0.1, 0.1, sheetWmm - 0.2, sheetHmm - 0.2, "S");
    }
    const inset = sheet.multiCard
      ? {
          top: Math.min(options.marginsMm?.top ?? 3, h / 4),
          right: Math.min(options.marginsMm?.right ?? 3, w / 4),
          bottom: Math.min(options.marginsMm?.bottom ?? 3, h / 4),
          left: Math.min(options.marginsMm?.left ?? 3, w / 4),
        }
      : { top: 3, right: 3, bottom: 3, left: 3 };
    const stripeOffset = options.brandStripe !== false && sheet.multiCard ? 1.5 : 0;
    await drawFace(
      doc,
      cell,
      x + inset.left,
      y + inset.top + stripeOffset,
      w - inset.left - inset.right,
      h - inset.top - inset.bottom - stripeOffset,
      options,
      fontsReady,
      stats,
      sheet.layout?.cardsPerPage ?? 1,
    );
  }
  // Footer only where it cannot overprint a card.
  if (gridBottom <= sheetHmm - 7) {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7);
    doc.setTextColor(120, 120, 120);
    doc.text(`Page ${sheet.sheetNumber} of ${sheet.totalSheets}`, sheetWmm / 2, sheetHmm - 4, {
      align: "center",
    });
  }
}

function drawBrandStripe(doc: Doc, x: number, y: number, width: number, accent: string) {
  const colors = [accent, DOCUMENT_BRAND_LEMON, DOCUMENT_BRAND_GRAPE];
  const stops = [0, 0.44, 0.7, 1];
  for (let i = 0; i < colors.length; i++) {
    const hex = colors[i]!.replace("#", "");
    doc.setFillColor(
      Number.parseInt(hex.slice(0, 2), 16),
      Number.parseInt(hex.slice(2, 4), 16),
      Number.parseInt(hex.slice(4, 6), 16),
    );
    const segmentX = x + width * stops[i]!;
    const segmentWidth = width * (stops[i + 1]! - stops[i]!);
    doc.rect(segmentX, y, segmentWidth, 1.5, "F");
  }
}

function runsFor(line: string, fontsReady: boolean): { text: string; font: string }[] {
  const runs: { text: string; font: string }[] = [];
  for (const ch of line) {
    const font = fontsReady ? (SYMBOL_CHAR_FONT.get(ch) ?? "helvetica") : "helvetica";
    const safe = font === "helvetica" && !isWinAnsiSafe(ch) ? "?" : ch;
    const last = runs[runs.length - 1];
    if (last && last.font === font) last.text += safe;
    else runs.push({ text: safe, font });
  }
  return runs;
}

function measure(doc: Doc, text: string, fontPt: number, fontsReady: boolean): number {
  let width = 0;
  for (const run of runsFor(text, fontsReady)) {
    doc.setFont(run.font, "normal");
    doc.setFontSize(fontPt);
    width += doc.getTextWidth(run.text);
  }
  return width;
}

function wrapLines(
  doc: Doc,
  lines: string[],
  widthMm: number,
  fontPt: number,
  fontsReady: boolean,
): string[] {
  const out: string[] = [];
  for (const line of lines) {
    if (!line) {
      out.push("");
      continue;
    }
    let current = "";
    for (const word of line.split(/\s+/)) {
      // Break over-long words (URLs, compounds) by character.
      const pieces: string[] = [];
      if (measure(doc, word, fontPt, fontsReady) > widthMm) {
        let piece = "";
        for (const ch of word) {
          if (piece && measure(doc, piece + ch, fontPt, fontsReady) > widthMm) {
            pieces.push(piece);
            piece = ch;
          } else piece += ch;
        }
        if (piece) pieces.push(piece);
      } else pieces.push(word);
      for (const piece of pieces) {
        const trial = current ? `${current} ${piece}` : piece;
        if (current && measure(doc, trial, fontPt, fontsReady) > widthMm) {
          out.push(current);
          current = piece;
        } else current = trial;
      }
    }
    if (current) out.push(current);
  }
  return out;
}

async function drawFace(
  doc: Doc,
  side: VectorPdfSide,
  x: number,
  y: number,
  w: number,
  h: number,
  options: VectorPdfOptions,
  fontsReady: boolean,
  stats: DrawStats,
  cardsPerPage = 1,
) {
  const { lines, images } = vectorSideContent(side, { cardsPerPage });
  const basePt = Math.max(MIN_FONT_PT, options.fontSizePt ?? (side.kind === "front" ? 13 : 11));
  const text = lines.join("\n");
  const needsRaster = !isVectorSafe(text) || (!fontsReady && !isWinAnsiSafe(text));

  // Embedded images take the top slice; text flows below.
  let textY = y;
  let textH = h;
  const embeddable = images.filter((img) => img.dataUrl);
  for (const image of embeddable) {
    if (!image.dataUrl) continue;
    try {
      const props = doc.getImageProperties(image.dataUrl);
      const maxH = (h * 0.45) / Math.max(1, embeddable.length);
      const scale = Math.min(w / props.width, maxH / props.height);
      const iw = props.width * scale;
      const ih = props.height * scale;
      // No alias: jsPDF auto-dedupes identical image data by full
      // hash, so a repeated image is stored once.
      doc.addImage(image.dataUrl, x + (w - iw) / 2, textY, iw, ih);
      textY += ih + 2;
      textH -= ih + 2;
    } catch {
      stats.placeholderImages += 1;
      lines.unshift(`[Image: ${image.alt}]`);
    }
  }
  if (textH < 6) {
    stats.clippedFaces += 1;
    return;
  }

  if (needsRaster) {
    const rasterize = options.rasterizeFace ?? canvasFaceRasterizer;
    let raster: Awaited<ReturnType<FaceRasterizer>> = null;
    try {
      raster = await rasterize({ lines, widthMm: w, heightMm: textH, fontPt: basePt });
    } catch {
      raster = null;
    }
    if (raster) {
      try {
        doc.addImage(
          raster.dataUrl,
          raster.dataUrl.startsWith("data:image/jpeg") ? "JPEG" : "PNG",
          x,
          textY,
          w,
          textH,
        );
        stats.rasterFaces += 1;
        if (raster.clipped) stats.clippedFaces += 1;
        return;
      } catch {
        // Corrupt raster: fall through to ? vector text, counted below.
      }
    }
    // No canvas/raster failed: ? substitution below, counted honestly.
    stats.substitutedFaces += 1;
  } else if (!isWinAnsiSafe(text)) {
    stats.symbolFaces += 1;
  }

  doc.setTextColor(20, 16, 12);
  let fontPt = basePt;
  let wrapped: string[] = [];
  while (fontPt >= MIN_FONT_PT) {
    wrapped = wrapLines(doc, lines, w, fontPt, fontsReady);
    if (wrapped.length * fontPt * 0.45 <= textH) break;
    fontPt -= 0.5;
  }
  fontPt = Math.max(fontPt, MIN_FONT_PT);
  const lineHmm = fontPt * 0.45;
  const maxLines = Math.max(1, Math.floor(textH / lineHmm));
  const shown = wrapped.slice(0, maxLines);
  if (wrapped.length > maxLines && shown.length) {
    shown[shown.length - 1] = `${shown[shown.length - 1].replace(/\s+\S*$/, "")} …`;
    stats.clippedFaces += 1;
  }
  shown.forEach((line, i) => {
    if (!line) return;
    let cursor = x;
    for (const run of runsFor(line, fontsReady)) {
      doc.setFont(run.font, "normal");
      doc.setFontSize(fontPt);
      doc.text(run.text, cursor, textY + i * lineHmm + lineHmm * 0.8);
      cursor += doc.getTextWidth(run.text);
    }
  });
}
