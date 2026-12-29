import { ROUTE_TUPLES } from "./registry-data";
import type {
  ExpansionKind,
  FeatureDescriptor,
  QolKind,
  RouteAction,
  RouteCluster,
  RouteShortcut,
  RouteTemplate,
  RouteTenEntry,
} from "./types";

/**
 * Builds the Route 10x10 registry: 87 route nodes (85 page fullPaths
 * + "__root" + "/_authenticated"), each configured with exactly 10
 * QoL features and 10 expansions chosen from 14+14 working
 * primitives. Selection is cluster-prioritised; kinds flagged as
 * meaningless for a route (print/templates) are skipped and replaced
 * by the next applicable primitive, so no route renders a dead
 * control. Labels/details are interpolated with the route's own
 * title, actions, related routes, and empty-state guidance.
 */

const QOL_PRIORITY: Record<RouteCluster, QolKind[]> = {
  public: [
    "breadcrumb",
    "copy-link",
    "outline-jump",
    "back-to-top",
    "command-actions",
    "recents",
    "pin-route",
    "shortcut-help",
    "text-size",
    "focus-width",
    "empty-guidance",
    "error-retry-report",
    "search-within",
    "skip-links",
  ],
  auth: [
    "breadcrumb",
    "command-actions",
    "copy-link",
    "shortcut-help",
    "error-retry-report",
    "text-size",
    "focus-width",
    "back-to-top",
    "skip-links",
    "recents",
    "pin-route",
    "empty-guidance",
    "outline-jump",
    "search-within",
  ],
  share: [
    "breadcrumb",
    "copy-link",
    "command-actions",
    "outline-jump",
    "back-to-top",
    "text-size",
    "focus-width",
    "shortcut-help",
    "error-retry-report",
    "skip-links",
    "recents",
    "pin-route",
    "empty-guidance",
    "search-within",
  ],
  library: [
    "search-within",
    "command-actions",
    "breadcrumb",
    "pin-route",
    "recents",
    "copy-link",
    "empty-guidance",
    "outline-jump",
    "back-to-top",
    "shortcut-help",
    "error-retry-report",
    "focus-width",
    "text-size",
    "skip-links",
  ],
  create: [
    "command-actions",
    "shortcut-help",
    "breadcrumb",
    "empty-guidance",
    "copy-link",
    "pin-route",
    "recents",
    "error-retry-report",
    "focus-width",
    "back-to-top",
    "search-within",
    "text-size",
    "outline-jump",
    "skip-links",
  ],
  study: [
    "shortcut-help",
    "command-actions",
    "breadcrumb",
    "pin-route",
    "back-to-top",
    "copy-link",
    "recents",
    "empty-guidance",
    "focus-width",
    "error-retry-report",
    "text-size",
    "skip-links",
    "search-within",
    "outline-jump",
  ],
  progress: [
    "outline-jump",
    "search-within",
    "command-actions",
    "breadcrumb",
    "copy-link",
    "pin-route",
    "recents",
    "empty-guidance",
    "back-to-top",
    "shortcut-help",
    "focus-width",
    "error-retry-report",
    "text-size",
    "skip-links",
  ],
  social: [
    "command-actions",
    "breadcrumb",
    "recents",
    "pin-route",
    "copy-link",
    "shortcut-help",
    "empty-guidance",
    "back-to-top",
    "search-within",
    "error-retry-report",
    "focus-width",
    "text-size",
    "outline-jump",
    "skip-links",
  ],
  print: [
    "command-actions",
    "breadcrumb",
    "copy-link",
    "shortcut-help",
    "empty-guidance",
    "pin-route",
    "recents",
    "back-to-top",
    "focus-width",
    "error-retry-report",
    "text-size",
    "skip-links",
    "search-within",
    "outline-jump",
  ],
  system: [
    "search-within",
    "command-actions",
    "breadcrumb",
    "shortcut-help",
    "copy-link",
    "pin-route",
    "recents",
    "empty-guidance",
    "error-retry-report",
    "back-to-top",
    "focus-width",
    "text-size",
    "outline-jump",
    "skip-links",
  ],
};

const EXPANSION_PRIORITY: Record<RouteCluster, ExpansionKind[]> = {
  public: [
    "next-action",
    "related-routes",
    "share-summary",
    "checklist",
    "route-notes",
    "export-context",
    "insights",
    "activity-log",
    "saved-links",
    "sync-status",
    "print-view",
    "templates",
    "goal-link",
    "session-timer",
  ],
  auth: [
    "next-action",
    "related-routes",
    "checklist",
    "sync-status",
    "route-notes",
    "activity-log",
    "export-context",
    "saved-links",
    "share-summary",
    "insights",
    "goal-link",
    "session-timer",
    "templates",
    "print-view",
  ],
  share: [
    "next-action",
    "related-routes",
    "share-summary",
    "checklist",
    "route-notes",
    "export-context",
    "saved-links",
    "activity-log",
    "insights",
    "sync-status",
    "print-view",
    "goal-link",
    "session-timer",
    "templates",
  ],
  library: [
    "related-routes",
    "next-action",
    "templates",
    "checklist",
    "route-notes",
    "export-context",
    "insights",
    "activity-log",
    "saved-links",
    "share-summary",
    "print-view",
    "sync-status",
    "goal-link",
    "session-timer",
  ],
  create: [
    "templates",
    "next-action",
    "checklist",
    "route-notes",
    "related-routes",
    "export-context",
    "activity-log",
    "saved-links",
    "share-summary",
    "sync-status",
    "insights",
    "goal-link",
    "session-timer",
    "print-view",
  ],
  study: [
    "session-timer",
    "next-action",
    "checklist",
    "insights",
    "route-notes",
    "related-routes",
    "activity-log",
    "goal-link",
    "export-context",
    "sync-status",
    "share-summary",
    "saved-links",
    "templates",
    "print-view",
  ],
  progress: [
    "insights",
    "goal-link",
    "next-action",
    "export-context",
    "related-routes",
    "checklist",
    "route-notes",
    "activity-log",
    "share-summary",
    "saved-links",
    "print-view",
    "sync-status",
    "session-timer",
    "templates",
  ],
  social: [
    "next-action",
    "related-routes",
    "activity-log",
    "checklist",
    "route-notes",
    "insights",
    "saved-links",
    "share-summary",
    "export-context",
    "sync-status",
    "goal-link",
    "session-timer",
    "templates",
    "print-view",
  ],
  print: [
    "print-view",
    "templates",
    "next-action",
    "checklist",
    "related-routes",
    "route-notes",
    "export-context",
    "saved-links",
    "share-summary",
    "activity-log",
    "insights",
    "sync-status",
    "goal-link",
    "session-timer",
  ],
  system: [
    "sync-status",
    "checklist",
    "next-action",
    "related-routes",
    "route-notes",
    "export-context",
    "activity-log",
    "insights",
    "saved-links",
    "share-summary",
    "templates",
    "goal-link",
    "session-timer",
    "print-view",
  ],
};

const PUBLIC_IDS = new Set(["__root", "/", "/account", "/login", "/privacy", "/terms"]);

function isAuthRoute(id: string): boolean {
  if (PUBLIC_IDS.has(id)) return false;
  if (id.startsWith("/auth/") || id.startsWith("/share")) return false;
  return true;
}

function parseActions(raw: string): RouteAction[] {
  return raw
    .split(";")
    .map((part) => {
      const at = part.lastIndexOf(">");
      return { label: part.slice(0, at).trim(), href: part.slice(at + 1).trim() };
    })
    .filter((a) => a.label.length > 0 && a.href.startsWith("/"));
}

/** Real, already-implemented shortcuts only — never invented keys. */
function shortcutsFor(id: string, auth: boolean): RouteShortcut[] {
  const list: RouteShortcut[] = [
    { keys: "?", label: "Open or close this route panel" },
    { keys: "Alt+P", label: "Pin or unpin this route" },
    { keys: "Alt+C", label: "Copy a link to this page" },
    { keys: "Alt+T", label: "Back to top" },
  ];
  if (auth) list.push({ keys: "Ctrl/Cmd+K", label: "Command palette" });
  if (id === "/review") {
    list.push(
      { keys: "Space", label: "Reveal the answer" },
      { keys: "1–4", label: "Grade the card" },
    );
  }
  if (id === "/cram") {
    list.push(
      { keys: "1 / 2", label: "Mark wrong / right" },
      { keys: "J / K", label: "Next / previous card" },
    );
  }
  return list;
}

function templatesFor(
  title: string,
  cluster: RouteCluster,
  emptyGuidance: string,
  nextLabel: string,
): RouteTemplate[] {
  const starterBody: Record<RouteCluster, string> = {
    public: `# ${title} notes\n\n- What I came here for:\n- Key points:\n- Follow-up:`,
    auth: `# ${title} checklist\n\n- [ ] Correct account\n- [ ] Link still fresh\n- [ ] Library intact after sign-in`,
    share: `# Shared resource notes\n\n- What this is:\n- Save a copy? \n- Questions for the sender:`,
    library: `# ${title} plan\n\n- Subject:\n- Source material:\n- First item to add:\n- Review cadence:`,
    create: `Create study material for ${title}.\nTopic:\nLevel:\nSource notes:\nFormat: question / answer pairs, answers shuffled when shown.`,
    study: `# ${title} session\n\n- Goal for this session:\n- Material:\n- Time box:\n- Mistakes to revisit:`,
    progress: `# ${title} review\n\n- Period:\n- What improved:\n- What slipped:\n- Next adjustment:`,
    social: `# ${title} plan\n\n- Who:\n- Material:\n- When:\n- House rules:`,
    print: `# ${title} print run\n\n- Source:\n- Copies:\n- Paper / margins:\n- Answer key separate: yes`,
    system: `# ${title} checklist\n\n- [ ] Reviewed current value\n- [ ] Changed one thing\n- [ ] Verified it stuck`,
  };
  return [
    { name: `${title} starter`, body: starterBody[cluster] },
    {
      name: `${title} next-step note`,
      body: `# ${title}\n\n${emptyGuidance}\n\nNext step: ${nextLabel}\nDone when:`,
    },
  ];
}

interface Draft {
  id: string;
  title: string;
  section: string;
  cluster: RouteCluster;
  flags: string;
  emptyGuidance: string;
  nextAction: RouteAction;
  related: string[];
  actions: RouteAction[];
}

function qolDescriptor(kind: QolKind, d: Draft): FeatureDescriptor<QolKind> {
  const t = d.title;
  const map: Record<QolKind, [string, string]> = {
    breadcrumb: [
      `${d.section} / ${t} context`,
      `Where you are in Knowly, with a jump back to ${d.nextAction.label}.`,
    ],
    "copy-link": [
      `Copy link to ${t}`,
      `Copies this exact ${t} address for sharing or bookmarking.`,
    ],
    "pin-route": [`Pin ${t}`, `Keeps ${t} one tap away on this device, account or not.`],
    recents: [
      `Recently visited`,
      `Your last routes on this device, so returning to ${t} neighbours is one tap.`,
    ],
    "shortcut-help": [`${t} shortcuts`, `Keys that work here, each with a button equivalent.`],
    "command-actions": [`Quick actions for ${t}`, d.actions.map((a) => a.label).join(" · ")],
    "empty-guidance": [`If ${t} is empty`, d.emptyGuidance],
    "error-retry-report": [
      `${t} not loading?`,
      `Reload the page or copy diagnostics (route, browser, time) to report it.`,
    ],
    "focus-width": [
      `${t} panel width & focus`,
      `Comfortable or compact panel, and a focus strip that hides extras.`,
    ],
    "back-to-top": [
      `Back to top of ${t}`,
      `Jump to the top, or restore where you left off scrolling here.`,
    ],
    "search-within": [`Find on ${t}`, `Count and jump to text already on this page.`],
    "outline-jump": [`${t} outline`, `Headings on this page as jump links.`],
    "text-size": [`${t} panel text size`, `Larger panel text, remembered on this device.`],
    "skip-links": [`Skip links for ${t}`, `Jump straight to the main content or the page heading.`],
  };
  const [label, detail] = map[kind];
  return { kind, label, detail };
}

function expansionDescriptor(
  kind: ExpansionKind,
  d: Draft,
  titleOf: (id: string) => string,
): FeatureDescriptor<ExpansionKind> {
  const t = d.title;
  const map: Record<ExpansionKind, [string, string]> = {
    "activity-log": [
      `${t} activity`,
      `Visits and panel actions on ${t}, stored only on this device.`,
    ],
    "route-notes": [`Notes for ${t}`, `A scratchpad that stays attached to ${t} on this device.`],
    "export-context": [
      `Export ${t} context`,
      `Download your ${t} notes, pins, goal, and activity as JSON or Markdown.`,
    ],
    "related-routes": [`Related to ${t}`, d.related.map(titleOf).join(" · ")],
    "next-action": [`Next: ${d.nextAction.label}`, `The most useful next step from ${t}.`],
    templates: [`${t} templates`, `Copy-ready starters shaped for ${t}.`],
    "sync-status": [
      `${t} connection & storage`,
      `Online state and on-device storage, checked live — nothing estimated.`,
    ],
    "session-timer": [
      `${t} session timer`,
      `Time a ${t} session; elapsed time is kept on this device.`,
    ],
    "goal-link": [`Goal for ${t}`, `One dated goal for ${t} with check-ins, kept on this device.`],
    "print-view": [`Print ${t}`, `Print this page — papers and previews always stay light.`],
    "share-summary": [
      `Copy ${t} summary`,
      `A Markdown summary of ${t} with your notes and next step, ready to paste.`,
    ],
    checklist: [`${t} checklist`, `Small steps for ${t}, ticked off on this device.`],
    "saved-links": [
      `Saved ${t} links`,
      `Save this exact address with a label; separate from pinning the route.`,
    ],
    insights: [`${t} visits`, `How often you open ${t} on this device — real local counts only.`],
  };
  const [label, detail] = map[kind];
  return { kind, label, detail };
}

function select<T extends string>(priority: T[], excluded: Set<T>, count = 10): T[] {
  const picked = priority.filter((kind) => !excluded.has(kind)).slice(0, count);
  if (picked.length !== count) {
    throw new Error(`Route 10x10 selection picked ${picked.length}, expected ${count}`);
  }
  return picked;
}

function buildRegistry(): RouteTenEntry[] {
  const drafts: Draft[] = ROUTE_TUPLES.map(
    ([
      id,
      title,
      section,
      cluster,
      flags,
      emptyGuidance,
      nextLabel,
      nextHref,
      related,
      actions,
    ]) => ({
      id,
      title,
      section,
      cluster,
      flags,
      emptyGuidance,
      nextAction: { label: nextLabel, href: nextHref },
      related: related
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean),
      actions: parseActions(actions),
    }),
  );
  const titleById = new Map(drafts.map((d) => [d.id, d.title]));
  const titleOf = (id: string) => titleById.get(id) ?? id;

  return drafts.map((d) => {
    const auth = isAuthRoute(d.id);
    const excludedQol = new Set<QolKind>();
    const excludedExpansions = new Set<ExpansionKind>();
    if (d.flags.includes("P")) excludedExpansions.add("print-view");
    if (d.flags.includes("T")) excludedExpansions.add("templates");
    return {
      id: d.id,
      title: d.title,
      section: d.section,
      cluster: d.cluster,
      auth,
      emptyGuidance: d.emptyGuidance,
      nextAction: d.nextAction,
      related: d.related,
      actions: d.actions,
      shortcuts: shortcutsFor(d.id, auth),
      templates: templatesFor(d.title, d.cluster, d.emptyGuidance, d.nextAction.label),
      qol: select(QOL_PRIORITY[d.cluster], excludedQol).map((kind) => qolDescriptor(kind, d)),
      expansions: select(EXPANSION_PRIORITY[d.cluster], excludedExpansions).map((kind) =>
        expansionDescriptor(kind, d, titleOf),
      ),
    };
  });
}

export const ROUTE_TEN_REGISTRY: RouteTenEntry[] = buildRegistry();

export const ROUTE_TEN_BY_ID: ReadonlyMap<string, RouteTenEntry> = new Map(
  ROUTE_TEN_REGISTRY.map((entry) => [entry.id, entry]),
);

export function normalizePathname(pathname: string): string {
  if (pathname.length > 1 && pathname.endsWith("/")) return pathname.slice(0, -1);
  return pathname;
}

function patternMatches(pattern: string, pathname: string): boolean {
  const p = normalizePathname(pattern).split("/").filter(Boolean);
  const a = normalizePathname(pathname).split("/").filter(Boolean);
  if (p.length !== a.length) return false;
  return p.every((seg, i) => seg.startsWith("$") || seg === a[i]);
}

/**
 * Resolve a live pathname to its registry entry. Index entries
 * ("/courses/$courseId/") win over their layout parent
 * ("/courses/$courseId") because the index is what the user sees;
 * the layout entries stay in the registry as shell context.
 */
export function matchRoute(pathname: string): RouteTenEntry | undefined {
  const candidates = ROUTE_TEN_REGISTRY.filter(
    (entry) =>
      entry.id.startsWith("/") &&
      entry.id !== "/_authenticated" &&
      patternMatches(entry.id, pathname),
  );
  if (candidates.length === 0) return undefined;
  candidates.sort((a, b) => {
    const indexScore = (e: RouteTenEntry) => (e.id.endsWith("/") && e.id.length > 1 ? 1 : 0);
    const staticScore = (e: RouteTenEntry) => e.id.split("$").length - 1;
    return (
      staticScore(a) - staticScore(b) || indexScore(b) - indexScore(a) || b.id.length - a.id.length
    );
  });
  return candidates[0];
}

/**
 * Concrete href for a related registry id. Static ids link directly;
 * $param patterns link to their nearest static parent list, since a
 * related link has no concrete id to fill in.
 */
export function relatedHref(id: string): string {
  if (id === "__root") return "/";
  if (!id.includes("$")) return normalizePathname(id);
  const staticSegments: string[] = [];
  for (const seg of id.split("/").filter(Boolean)) {
    if (seg.startsWith("$")) break;
    staticSegments.push(seg);
  }
  while (staticSegments.length > 0) {
    const candidate = `/${staticSegments.join("/")}`;
    if (matchRoute(candidate)) return candidate;
    staticSegments.pop();
  }
  return "/dashboard";
}
