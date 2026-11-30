/** Safe download filename for a deck JSON export. */
export function deckExportFilename(title: string): string {
  const base = title
    .replace(/[\\/:*?"<>|]+/g, "-")
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^[-.]+|[-.]+$/g, "")
    .toLowerCase();
  return `${base || "deck"}.json`;
}
