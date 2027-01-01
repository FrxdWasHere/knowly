/**
 * Route 10x10 — shared types.
 *
 * Every route node in the app (85 page fullPaths + the root route +
 * the authenticated layout = 87) gets exactly 10 quality-of-life
 * features and 10 expansions, selected and configured per route from
 * the primitive pools below. A kind only appears in a route's list
 * when the RouteTenBar panel can actually run it there — kinds with
 * no honest data or meaning on a route (print on a live room,
 * templates on an auth callback) are excluded during selection and
 * replaced by the next applicable primitive, never rendered dead.
 */

export type RouteCluster =
  | "public"
  | "auth"
  | "share"
  | "library"
  | "create"
  | "study"
  | "progress"
  | "social"
  | "print"
  | "system";

export type QolKind =
  | "breadcrumb"
  | "copy-link"
  | "pin-route"
  | "recents"
  | "shortcut-help"
  | "command-actions"
  | "empty-guidance"
  | "error-retry-report"
  | "focus-width"
  | "back-to-top"
  | "search-within"
  | "outline-jump"
  | "text-size"
  | "skip-links";

export type ExpansionKind =
  | "activity-log"
  | "route-notes"
  | "export-context"
  | "related-routes"
  | "next-action"
  | "templates"
  | "sync-status"
  | "session-timer"
  | "goal-link"
  | "print-view"
  | "share-summary"
  | "checklist"
  | "saved-links"
  | "insights";

export interface RouteAction {
  label: string;
  /** Static in-app href (never a $param pattern). */
  href: string;
}

export interface RouteShortcut {
  keys: string;
  label: string;
}

export interface RouteTemplate {
  name: string;
  body: string;
}

export interface FeatureDescriptor<Kind extends string> {
  kind: Kind;
  /** Route-specific label, e.g. "Pin Decks". */
  label: string;
  /** Route-specific one-line explanation of what it does here. */
  detail: string;
}

export interface RouteTenEntry {
  /** Route pattern id: a fullPath ("/decks/$deckId"), "__root", or "/_authenticated". */
  id: string;
  title: string;
  section: string;
  cluster: RouteCluster;
  /** True when the route lives under the authenticated layout. */
  auth: boolean;
  /** What to do when this route has nothing to show yet. */
  emptyGuidance: string;
  /** The single most useful next step from this route. */
  nextAction: RouteAction;
  /** Ids of related registry entries. */
  related: string[];
  /** Command-palette style quick actions for this route. */
  actions: RouteAction[];
  shortcuts: RouteShortcut[];
  templates: RouteTemplate[];
  qol: FeatureDescriptor<QolKind>[];
  expansions: FeatureDescriptor<ExpansionKind>[];
}
