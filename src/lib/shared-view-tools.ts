// Pure helpers for the shared (limited-access) sidebar views in app-shell.tsx.
// No imports: app-shell.tsx imports from here, so this module must not import
// from app-shell.tsx (that would be a circular import).

export type SharedModuleTool = "details" | "print" | "export" | "complete";

/**
 * Which shared-deck tool is active for the current route. Moved verbatim out
 * of app-shell.tsx. The return type is written out inline because
 * SharedDeckTool is still defined in app-shell.tsx and this module has no
 * imports; the union is structurally identical to it.
 */
export function getSharedDeckActiveTool(
  pathname: string,
  search: string,
):
  | "details"
  | "study"
  | "arena"
  | "review"
  | "weak-spots"
  | "cram"
  | "quiz"
  | "exam"
  | "print"
  | "cards"
  | undefined {
  if (pathname.startsWith("/decks/")) return "details";
  if (pathname.startsWith("/study/")) return "study";
  if (pathname.startsWith("/arena/")) return "arena";
  if (pathname === "/review") {
    return new URLSearchParams(search).get("mode") === "weak" ? "weak-spots" : "review";
  }
  if (pathname === "/cram") return "cram";
  if (pathname === "/quiz") return "quiz";
  if (pathname === "/exam") return "exam";
  if (pathname === "/print") return "print";
  if (pathname === "/cards") return "cards";
  return undefined;
}

/**
 * Which shared-module tool is active for the current route.
 * "/modules/<id>" (optional trailing slash) is the module details view;
 * "/modules/<id>/print" is the print view. Everything else — the modules
 * index, edit pages, and non-module routes — has no active module tool.
 */
export function getSharedModuleActiveTool(pathname: string): SharedModuleTool | undefined {
  const match = pathname.match(/^\/modules\/([^/]+)(?:\/(print))?\/?$/);
  if (!match) return undefined;
  return match[2] === "print" ? "print" : "details";
}
