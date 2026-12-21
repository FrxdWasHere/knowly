/**
 * Lossless compound-answer encoding (CodeRabbit PR #94, finding 7).
 *
 * Compound answers (parts, cloze blanks, two-tier, confidence, odd-one-out,
 * ranking, diagram pairs) are stored as one flat string joined by " | ".
 * Joining raw text is lossy: a pasted " | " inside one part splits into
 * phantom parts and shifts every later answer. So each part is escaped
 * before joining: backslash -> "\\", pipe -> "\\|", and the pair
 * separator inside a diagram side (" => ") -> " =\\> ".
 *
 * Graders decode with decodeCompoundAnswer / decodePairAnswer instead of
 * `given.split(" | ")` / `chunk.split(" => ")`, then compare the decoded
 * parts against the raw stored parts. The encoding is backward-compatible
 * for ordinary answers: a part with no backslash/pipe encodes to itself,
 * and a plain legacy answer with no escape sequences decodes to itself,
 * so previously stored responses grade exactly as before.
 */
const escapeCompoundPart = (part: string): string =>
  part.replace(/\\/g, "\\\\").replace(/\|/g, "\\|").replace(/ => /g, " =\\> ");

const unescapeCompoundPart = (part: string): string => {
  let out = "";
  for (let i = 0; i < part.length; i++) {
    const next = part[i + 1];
    if (part[i] === "\\" && (next === "\\" || next === "|" || next === ">")) {
      out += next;
      i += 1;
    } else {
      out += part[i];
    }
  }
  return out;
};

export function encodeCompoundAnswer(parts: readonly string[]): string {
  return parts.map(escapeCompoundPart).join(" | ");
}

export function decodeCompoundAnswer(value: string): string[] {
  return value.split(" | ").map(unescapeCompoundPart);
}

export function encodePairAnswer(pairs: readonly { left: string; right: string }[]): string {
  // Escape each side separately so only the real separator stays " => ".
  return pairs
    .map((pair) => `${escapeCompoundPart(pair.left)} => ${escapeCompoundPart(pair.right)}`)
    .join(" | ");
}

export function decodePairAnswer(value: string): { left: string; right: string }[] {
  if (!value) return [];
  // Split the raw chunks first: unescaping before the split would turn an
  // escaped " =\\> " inside a side back into a separator.
  return value.split(" | ").flatMap((chunk) => {
    const at = chunk.indexOf(" => ");
    return at === -1
      ? []
      : [
          {
            left: unescapeCompoundPart(chunk.slice(0, at)),
            right: unescapeCompoundPart(chunk.slice(at + 4)),
          },
        ];
  });
}
