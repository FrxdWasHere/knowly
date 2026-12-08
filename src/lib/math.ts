/**
 * Math & LaTeX support — the KaTeX-free half.
 *
 * These helpers just split a piece of text into plain-language and math
 * segments (and carry the symbol palette for typed answers), so any screen
 * can detect maths without paying for the renderer. The actual typesetting
 * lives in `./latex` and is loaded on demand by `MathText` (item 106) —
 * KaTeX must not ride along in the initial bundle.
 *
 * Supported delimiters (matching what Prompt Forge asks the user's AI for):
 * - display math:  $$…$$  or  \[…]\
 * - inline math:   $…$   or  \(…\)
 */

export interface MathSegment {
  kind: "text" | "math";
  source: string;
  display: boolean;
}

interface MathDelimiter {
  open: string;
  close: string;
  display: boolean;
}

/** longer openers first, so $$ wins over $ */
const DELIMITERS: MathDelimiter[] = [
  { open: "$$", close: "$$", display: true },
  { open: "\\[", close: "\\]", display: true },
  { open: "$", close: "$", display: false },
  { open: "\\(", close: "\\)", display: false },
];

/** True when the text contains at least one math segment. */
export function hasLatex(text: string): boolean {
  return splitMath(text ?? "").some((s) => s.kind === "math");
}

export interface MathRange {
  /** index of the opening delimiter */
  start: number;
  /** index just past the closing delimiter */
  end: number;
  display: boolean;
}

/**
 * The [start, end) spans (delimiters included) of every complete math
 * segment, in order. Same delimiter and escaping rules as `splitMath`:
 * unterminated openers and escaped dollars are not spans. Callers that
 * cut or rewrite text use this to avoid slicing a math span in half —
 * a cut inside a span leaves an unterminated opener that `splitMath`
 * demotes to plain text, so the `$` shows literally and KaTeX never runs.
 */
export function mathRanges(text: string): MathRange[] {
  const ranges: MathRange[] = [];
  if (!text) return ranges;
  let i = 0;
  while (i < text.length) {
    // escaped dollar: literal "$", never a delimiter
    if (text[i] === "\\" && text[i + 1] === "$") {
      i += 2;
      continue;
    }
    const delimiter = DELIMITERS.find((d) => text.startsWith(d.open, i));
    if (!delimiter) {
      i++;
      continue;
    }
    const bodyStart = i + delimiter.open.length;
    let end = -1;
    let j = bodyStart;
    while (j < text.length) {
      if (text[j] === "\\" && text[j + 1] === "$") {
        j += 2;
        continue;
      }
      if (text.startsWith(delimiter.close, j)) {
        end = j;
        break;
      }
      j++;
    }
    if (end === -1) {
      // unterminated: not a span — skip the opener and keep scanning
      i += delimiter.open.length;
      continue;
    }
    if (text.slice(bodyStart, end).trim()) {
      ranges.push({ start: i, end: end + delimiter.close.length, display: delimiter.display });
    }
    i = end + delimiter.close.length;
  }
  return ranges;
}

/** Split text into a sequence of plain and math segments. */
export function splitMath(text: string): MathSegment[] {
  if (!text) return [{ kind: "text", source: "", display: false }];
  const segments: MathSegment[] = [];
  let plain = "";
  let i = 0;

  const flush = () => {
    if (plain) segments.push({ kind: "text", source: plain, display: false });
    plain = "";
  };

  while (i < text.length) {
    // escaped dollar: literal "$", never a delimiter
    if (text[i] === "\\" && text[i + 1] === "$") {
      plain += text.slice(i, i + 2);
      i += 2;
      continue;
    }

    const delimiter = DELIMITERS.find((d) => text.startsWith(d.open, i));
    if (!delimiter) {
      plain += text[i];
      i++;
      continue;
    }

    const bodyStart = i + delimiter.open.length;
    let end = -1;
    let j = bodyStart;
    while (j < text.length) {
      if (text[j] === "\\" && text[j + 1] === "$") {
        j += 2;
        continue;
      }
      if (text.startsWith(delimiter.close, j)) {
        end = j;
        break;
      }
      j++;
    }
    if (end === -1) {
      // unterminated: treat the opener as plain text
      plain += delimiter.open;
      i += delimiter.open.length;
      continue;
    }
    const source = text.slice(bodyStart, end);
    if (source.trim()) {
      flush();
      segments.push({ kind: "math", source, display: delimiter.display });
    } else {
      plain += delimiter.open + delimiter.close;
    }
    i = end + delimiter.close.length;
  }
  flush();
  return segments;
}

/* ------------------------------------------------------------------ *
 * Symbol palette for typed math answers
 * ------------------------------------------------------------------ */

export interface MathSymbol {
  /** shown on the button */
  label: string;
  /** inserted into the answer */
  insert: string;
  name: string;
}

export const MATH_SYMBOLS: MathSymbol[] = [
  { label: "×", insert: "×", name: "multiply" },
  { label: "÷", insert: "÷", name: "divide" },
  { label: "±", insert: "±", name: "plus-minus" },
  { label: "≈", insert: "≈", name: "approx" },
  { label: "≠", insert: "≠", name: "not equal" },
  { label: "≤", insert: "≤", name: "less or equal" },
  { label: "≥", insert: "≥", name: "greater or equal" },
  { label: "√", insert: "√", name: "square root" },
  { label: "²", insert: "²", name: "squared" },
  { label: "³", insert: "³", name: "cubed" },
  { label: "°", insert: "°", name: "degrees" },
  { label: "π", insert: "π", name: "pi" },
  { label: "θ", insert: "θ", name: "theta" },
  { label: "α", insert: "α", name: "alpha" },
  { label: "β", insert: "β", name: "beta" },
  { label: "λ", insert: "λ", name: "lambda" },
  { label: "μ", insert: "μ", name: "mu" },
  { label: "Δ", insert: "Δ", name: "delta" },
  { label: "Ω", insert: "Ω", name: "ohm" },
  { label: "∞", insert: "∞", name: "infinity" },
  { label: "∑", insert: "∑", name: "sum" },
  { label: "∫", insert: "∫", name: "integral" },
  { label: "→", insert: "→", name: "arrow" },
  { label: "f′", insert: "f′", name: "f prime" },
];
