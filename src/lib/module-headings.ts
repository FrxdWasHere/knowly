export interface ModuleHeading {
  id: string;
  level: number;
  text: string;
}

export function extractModuleHeadings(markdown: string, prefix: string) {
  let index = 0;
  let inFence = false;
  const headings: { id: string; level: number; text: string }[] = [];

  for (const line of markdown.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (/^(```|~~~)/.test(trimmed)) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;

    const match = /^(#{1,3})\s+(.+?)\s*#*\s*$/.exec(line);
    if (!match) continue;
    const headingIndex = index++;
    const text = match[2]
      .replace(/\s+#+\s*$/, "")
      .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
      .replace(/[*_~`$]/g, "")
      .trim();
    if (!text) continue;

    headings.push({
      id: `${prefix}-heading-${headingIndex}`,
      level: match[1].length,
      text,
    });
  }

  return headings;
}
