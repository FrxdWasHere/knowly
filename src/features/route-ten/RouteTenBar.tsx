import { Link, useRouterState } from "@tanstack/react-router";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";

import { smoothScrollBehavior } from "@/lib/reduced-motion";
import { countPageSearchMatches } from "./page-search";
import { matchRoute, relatedHref, ROUTE_TEN_BY_ID } from "./registry";
import {
  addSavedLink,
  buildRouteContextExport,
  checklistItems,
  emptyRouteTenState,
  formatElapsed,
  getSharedRouteTenState,
  isPinned,
  recordVisit,
  removeSavedLink,
  routeContextToMarkdown,
  ROUTE_TEN_CLEARED_EVENT,
  safeRouteAddress,
  setNote,
  subscribeRouteTenState,
  timerElapsedMs,
  toggleChecklistItem,
  togglePin,
  updateRouteTenState,
  type RouteTenState,
} from "./store";
import type { ExpansionKind, QolKind, RouteTenEntry } from "./types";

/**
 * Compact per-route bar + expandable panel manifesting the route's
 * 10 QoL features and 10 expansions from the registry. Every control
 * works locally on this device (localStorage, clipboard, download,
 * print, scroll) — no decorative buttons. Mounted once in the root
 * route for public pages and once in the authenticated layout for
 * app pages; the scope check keeps exactly one instance visible.
 *
 * Paper & Ink tokens only; panel surfaces are transparent over
 * bg-background so the dark-mode box rule holds. No animation, so
 * Potato Mode and reduced motion are honoured by construction.
 */

const BTN =
  "inline-flex min-h-11 items-center gap-1.5 border border-border bg-transparent px-2.5 py-1 text-xs font-medium text-foreground hover:border-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary";
const BTN_PRIMARY =
  "inline-flex min-h-11 items-center gap-1.5 border border-primary bg-primary px-2.5 py-1 text-xs font-medium text-primary-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary";
const INPUT =
  "min-h-11 w-full border border-border bg-transparent px-2.5 py-1.5 text-sm text-foreground placeholder:text-muted-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary";

interface HeadingItem {
  text: string;
  level: number;
  element: Element;
}

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      const area = document.createElement("textarea");
      area.value = text;
      area.style.position = "fixed";
      area.style.opacity = "0";
      document.body.appendChild(area);
      area.select();
      const ok = document.execCommand("copy");
      area.remove();
      return ok;
    } catch {
      return false;
    }
  }
}

function download(filename: string, content: string, type: string) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}

export function RouteTenBar({ scope }: { scope: "public" | "app" }) {
  const pathname = useRouterState({ select: (r) => r.location.pathname });
  const matched = matchRoute(pathname);
  const entry: RouteTenEntry | undefined =
    matched ?? (scope === "public" ? ROUTE_TEN_BY_ID.get("__root") : undefined);
  const visible = entry !== undefined && entry.auth === (scope === "app");

  const [open, setOpen] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [state, setState] = useState<RouteTenState>(emptyRouteTenState);
  const [status, setStatus] = useState("");
  const [online, setOnline] = useState(true);
  const [now, setNow] = useState(() => Date.now());
  const [noteDraft, setNoteDraft] = useState("");
  const [goalText, setGoalText] = useState("");
  const [goalDue, setGoalDue] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResult, setSearchResult] = useState("");
  const [headings, setHeadings] = useState<HeadingItem[]>([]);
  const [storageInfo, setStorageInfo] = useState("");
  const scrollSaveAt = useRef(0);

  // Both mounted bars share one state owner in the store, so a
  // hidden bar can never write a stale snapshot over newer data.
  const update = useCallback(
    (fn: (prev: RouteTenState) => RouteTenState) => updateRouteTenState(fn),
    [],
  );

  useEffect(() => {
    const unsubscribe = subscribeRouteTenState(() => setState(getSharedRouteTenState()));
    setState(getSharedRouteTenState());
    setLoaded(true);
    setOnline(navigator.onLine);
    const onOnline = () => setOnline(true);
    const onOffline = () => setOnline(false);
    window.addEventListener("online", onOnline);
    // Erased data must not linger in drafts where Save could revive it.
    const onCleared = () => {
      setState(getSharedRouteTenState());
      setNoteDraft("");
      setGoalText("");
      setGoalDue("");
      setSearchQuery("");
      setSearchResult("");
    };
    window.addEventListener(ROUTE_TEN_CLEARED_EVENT, onCleared);
    window.addEventListener("offline", onOffline);
    return () => {
      unsubscribe();
      window.removeEventListener("online", onOnline);
      window.removeEventListener(ROUTE_TEN_CLEARED_EVENT, onCleared);
      window.removeEventListener("offline", onOffline);
    };
  }, []);

  const entryId = entry?.id;
  const entryTitle = entry?.title;
  useEffect(() => {
    if (!loaded || !visible || !entryId || !entryTitle) return;
    update((prev) => recordVisit(prev, { id: entryId, title: entryTitle }, pathname, Date.now()));
    setOpen(false);
    setStatus("");
    setSearchResult("");
    setHeadings([]);
  }, [loaded, visible, entryId, entryTitle, pathname, update]);

  useEffect(() => {
    if (!entryId) return;
    setNoteDraft(state.notes[entryId] ?? "");
    setGoalText(state.goals[entryId]?.text ?? "");
    setGoalDue(state.goals[entryId]?.due ?? "");
    // Drafts resync when the route changes or the panel opens, not on
    // every keystroke-driven state write.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entryId, open, loaded]);

  const timer = entryId ? state.timers[entryId] : undefined;
  const timerRunning = timer?.runningSince != null;
  useEffect(() => {
    if (!timerRunning) return;
    setNow(Date.now());
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [timerRunning]);

  // Keep "today" current for the insights chart even with no timer
  // running: refresh at local midnight and when a suspended tab resumes.
  useEffect(() => {
    let id = 0;
    const schedule = () => {
      const current = new Date();
      const nextMidnight = new Date(
        current.getFullYear(),
        current.getMonth(),
        current.getDate() + 1,
        0,
        0,
        1,
      );
      id = window.setTimeout(
        () => {
          setNow(Date.now());
          schedule();
        },
        Math.max(1000, nextMidnight.getTime() - current.getTime()),
      );
    };
    schedule();
    const onResume = () => {
      if (!document.hidden) setNow(Date.now());
    };
    document.addEventListener("visibilitychange", onResume);
    window.addEventListener("focus", onResume);
    return () => {
      window.clearTimeout(id);
      document.removeEventListener("visibilitychange", onResume);
      window.removeEventListener("focus", onResume);
    };
  }, []);

  useEffect(() => {
    if (open) setNow(Date.now());
  }, [open]);

  // Remember scroll position per route for the restore control.
  useEffect(() => {
    if (!visible || !entryId) return;
    const onScroll = () => {
      const t = Date.now();
      if (t - scrollSaveAt.current < 1500) return;
      scrollSaveAt.current = t;
      const y = Math.round(window.scrollY);
      update((prev) =>
        Math.abs((prev.scroll[entryId] ?? 0) - y) > 40
          ? { ...prev, scroll: { ...prev.scroll, [entryId]: y } }
          : prev,
      );
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, [visible, entryId, update]);

  const announce = useCallback((message: string) => setStatus(message), []);

  const doCopyLink = useCallback(async () => {
    const safe = new URL(safeRouteAddress(window.location.href), window.location.origin);
    const ok = await copyText(safe.toString());
    announce(ok ? "Link copied." : "Copy failed — copy the address bar instead.");
    if (ok && entryId && entryTitle) {
      update((prev) => ({
        ...prev,
        activity: [
          ...prev.activity,
          {
            routeId: entryId,
            type: "copy-link" as const,
            label: `Copied link to ${entryTitle}`,
            at: Date.now(),
          },
        ].slice(-200),
      }));
    }
  }, [announce, entryId, entryTitle, update]);

  const doTogglePin = useCallback(() => {
    if (!entryId || !entryTitle) return;
    update((prev) =>
      togglePin(prev, { routeId: entryId, path: pathname, title: entryTitle }, Date.now()),
    );
    announce(
      isPinned(state, entryId) ? `${entryTitle} unpinned.` : `${entryTitle} pinned on this device.`,
    );
  }, [announce, entryId, entryTitle, pathname, state, update]);

  const doBackToTop = useCallback(() => {
    window.scrollTo({ top: 0, behavior: smoothScrollBehavior() });
  }, []);

  useEffect(() => {
    if (!visible) return;
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }
      if (event.key === "?" && !event.metaKey && !event.ctrlKey) {
        event.preventDefault();
        setOpen((v) => !v);
      } else if (event.altKey && event.code === "KeyP") {
        event.preventDefault();
        doTogglePin();
      } else if (event.altKey && event.code === "KeyC") {
        event.preventDefault();
        void doCopyLink();
      } else if (event.altKey && event.code === "KeyT") {
        event.preventDefault();
        doBackToTop();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [visible, doTogglePin, doCopyLink, doBackToTop]);

  if (!visible || !entry) return null;

  const pinned = isPinned(state, entry.id);
  const detailClass = state.prefs.textSize === "large" ? "text-sm" : "text-xs";
  const panelWidth = state.prefs.width === "compact" ? "max-w-3xl" : "max-w-6xl";
  const elapsed = timerElapsedMs(timer, now);
  const routeActivity = state.activity
    .filter((a) => a.routeId === entry.id)
    .slice(-8)
    .reverse();
  const goal = state.goals[entry.id];
  const doneItems = new Set(state.checklists[entry.id] ?? []);
  const savedForRoute = state.savedLinks.filter((s) => s.routeId === entry.id);
  const visits = state.visits[entry.id] ?? 0;
  const lastVisit = state.lastVisitAt[entry.id];

  const scanHeadings = () => {
    const found: HeadingItem[] = [];
    const seen = new Set<Element>();
    document.querySelectorAll("h1, h2, h3").forEach((el) => {
      if (seen.has(el) || el.closest("[data-route-ten]")) return;
      seen.add(el);
      const text = (el.textContent ?? "").trim();
      if (text) found.push({ text, level: Number(el.tagName.slice(1)), element: el });
    });
    setHeadings(found.slice(0, 30));
    announce(found.length ? `${found.length} heading(s) found.` : "No headings on this page yet.");
  };

  const runSearch = () => {
    const query = searchQuery.trim().toLowerCase();
    if (!query) {
      setSearchResult("Type something to find on this page.");
      return;
    }
    // Search page content only: counting the panel itself would let
    // the "No matches for …" message match its own query next time.
    const parts: string[] = [];
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, {
      acceptNode: (node) => {
        const parent = node.parentElement;
        if (
          !parent ||
          parent.closest("[data-route-ten]") ||
          parent.closest("script, style, noscript, template, [hidden]")
        ) {
          return NodeFilter.FILTER_REJECT;
        }
        return NodeFilter.FILTER_ACCEPT;
      },
    });
    let textNode = walker.nextNode();
    while (textNode) {
      parts.push(textNode.textContent ?? "");
      textNode = walker.nextNode();
    }
    const count = countPageSearchMatches(parts, query);
    setSearchResult(
      count === 0
        ? `No matches for “${searchQuery.trim()}” on this page.`
        : `${count} match(es) on this page.`,
    );
    const winFind = (window as unknown as { find?: (q: string) => boolean }).find;
    if (count > 0 && typeof winFind === "function") {
      // Skip any hit inside the panel itself (e.g. the query input).
      for (let attempt = 0; attempt <= count; attempt += 1) {
        if (!winFind.call(window, searchQuery.trim())) break;
        const anchor = window.getSelection()?.anchorNode;
        const element = anchor instanceof Element ? anchor : anchor?.parentElement;
        if (!element?.closest("[data-route-ten]")) break;
      }
    }
  };

  const exportContext = (format: "json" | "md") => {
    const ctx = buildRouteContextExport(entry, state, pathname, Date.now());
    const slug =
      entry.title
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "") || "route";
    if (format === "json") {
      download(`knowly-${slug}-context.json`, JSON.stringify(ctx, null, 2), "application/json");
    } else {
      download(`knowly-${slug}-context.md`, routeContextToMarkdown(ctx), "text/markdown");
    }
    update((prev) => ({
      ...prev,
      activity: [
        ...prev.activity,
        {
          routeId: entry.id,
          type: "export" as const,
          label: `Exported ${entry.title} context (${format})`,
          at: Date.now(),
        },
      ].slice(-200),
    }));
    announce(`${entry.title} context downloaded as ${format.toUpperCase()}.`);
  };

  const block = (label: string, detail: string, children: ReactNode) => (
    <div key={label} className="border border-border p-3">
      <p className="text-sm font-semibold text-foreground">{label}</p>
      <p className={`mt-1 leading-5 text-muted-foreground ${detailClass}`}>{detail}</p>
      <div className="mt-2 flex flex-wrap items-center gap-2">{children}</div>
    </div>
  );

  const appLink = (href: string, label: string, primary = false) => (
    <Link key={`${href}-${label}`} to={href as never} className={primary ? BTN_PRIMARY : BTN}>
      {label}
    </Link>
  );

  const qolControl = (kind: QolKind): ReactNode => {
    switch (kind) {
      case "breadcrumb":
        return (
          <>
            <span className="text-xs text-muted-foreground">
              {entry.section} / <span className="font-medium text-foreground">{entry.title}</span>
            </span>
            {appLink(entry.nextAction.href, entry.nextAction.label)}
          </>
        );
      case "copy-link":
        return (
          <button type="button" className={BTN} onClick={() => void doCopyLink()}>
            Copy link
          </button>
        );
      case "pin-route":
        return (
          <>
            <button type="button" className={BTN} aria-pressed={pinned} onClick={doTogglePin}>
              {pinned ? "Unpin" : "Pin"} {entry.title}
            </button>
            {state.pins.map((pin) => (
              <span key={pin.routeId}>{appLink(pin.path, `Pinned: ${pin.title}`)}</span>
            ))}
          </>
        );
      case "recents":
        return state.recents.length ? (
          state.recents.map((recent) => (
            <span key={recent.path}>
              {appLink(
                recent.path,
                recent.path === pathname ? `${recent.title} (here)` : recent.title,
              )}
            </span>
          ))
        ) : (
          <span className="text-xs text-muted-foreground">Routes you open will collect here.</span>
        );
      case "shortcut-help":
        return (
          <ul className="w-full space-y-1 text-xs text-muted-foreground">
            {entry.shortcuts.map((shortcut) => (
              <li key={shortcut.keys} className="flex flex-wrap gap-x-2">
                <kbd className="border border-border px-1.5 py-0.5 font-mono text-foreground">
                  {shortcut.keys}
                </kbd>
                <span>{shortcut.label}</span>
              </li>
            ))}
          </ul>
        );
      case "command-actions":
        return entry.actions.map((action) => appLink(action.href, action.label));
      case "empty-guidance":
        return appLink(entry.nextAction.href, entry.nextAction.label, true);
      case "error-retry-report":
        return (
          <>
            <button type="button" className={BTN} onClick={() => window.location.reload()}>
              Reload page
            </button>
            <button
              type="button"
              className={BTN}
              onClick={() =>
                void copyText(
                  [
                    `Knowly page problem`,
                    `Route: ${entry.id} (${pathname})`,
                    `When: ${new Date().toISOString()}`,
                    `Online: ${online ? "yes" : "no"}`,
                    `Viewport: ${window.innerWidth}x${window.innerHeight}`,
                    `Browser: ${navigator.userAgent}`,
                  ].join("\n"),
                ).then((ok) =>
                  announce(
                    ok ? "Diagnostics copied — paste them into your report." : "Copy failed.",
                  ),
                )
              }
            >
              Copy diagnostics
            </button>
          </>
        );
      case "focus-width":
        return (
          <>
            <button
              type="button"
              className={BTN}
              aria-pressed={state.prefs.width === "compact"}
              onClick={() =>
                update((prev) => ({
                  ...prev,
                  prefs: {
                    ...prev.prefs,
                    width: prev.prefs.width === "compact" ? "comfortable" : "compact",
                  },
                }))
              }
            >
              Panel width: {state.prefs.width}
            </button>
            <button
              type="button"
              className={BTN}
              aria-pressed={state.prefs.focusStrip}
              onClick={() =>
                update((prev) => ({
                  ...prev,
                  prefs: { ...prev.prefs, focusStrip: !prev.prefs.focusStrip },
                }))
              }
            >
              Focus strip: {state.prefs.focusStrip ? "on" : "off"}
            </button>
          </>
        );
      case "back-to-top":
        return (
          <>
            <button type="button" className={BTN} onClick={doBackToTop}>
              Back to top
            </button>
            <button
              type="button"
              className={BTN}
              onClick={() => {
                const y = state.scroll[entry.id] ?? 0;
                window.scrollTo({ top: y, behavior: smoothScrollBehavior() });
                announce(
                  y > 0
                    ? "Restored your scroll position here."
                    : "No saved scroll position for this route yet.",
                );
              }}
            >
              Restore scroll
            </button>
          </>
        );
      case "search-within":
        return (
          <form
            className="flex w-full flex-wrap items-center gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              runSearch();
            }}
          >
            <label className="sr-only" htmlFor="route-ten-search">
              Find on {entry.title}
            </label>
            <input
              id="route-ten-search"
              className={`${INPUT} max-w-56`}
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
              placeholder={`Find on ${entry.title}…`}
            />
            <button type="submit" className={BTN}>
              Find
            </button>
            {searchResult ? (
              <span className="text-xs text-muted-foreground" role="status">
                {searchResult}
              </span>
            ) : null}
          </form>
        );
      case "outline-jump":
        return (
          <>
            <button type="button" className={BTN} onClick={scanHeadings}>
              Scan headings
            </button>
            {headings.map((heading, index) => (
              <button
                key={`${heading.text}-${index}`}
                type="button"
                className={BTN}
                onClick={() =>
                  heading.element.scrollIntoView({
                    behavior: smoothScrollBehavior(),
                    block: "start",
                  })
                }
              >
                {"— ".repeat(Math.max(0, heading.level - 1))}
                {heading.text}
              </button>
            ))}
          </>
        );
      case "text-size":
        return (
          <button
            type="button"
            className={BTN}
            aria-pressed={state.prefs.textSize === "large"}
            onClick={() =>
              update((prev) => ({
                ...prev,
                prefs: {
                  ...prev.prefs,
                  textSize: prev.prefs.textSize === "large" ? "normal" : "large",
                },
              }))
            }
          >
            Panel text: {state.prefs.textSize}
          </button>
        );
      case "skip-links":
        return (
          <>
            <a href="#main-content" className={BTN}>
              Skip to main content
            </a>
            <button
              type="button"
              className={BTN}
              onClick={() => {
                const heading = document.querySelector("h1");
                if (heading instanceof HTMLElement) {
                  heading.tabIndex = -1;
                  heading.focus();
                  heading.scrollIntoView({ behavior: smoothScrollBehavior(), block: "start" });
                } else {
                  announce("No page heading found.");
                }
              }}
            >
              Go to page heading
            </button>
          </>
        );
    }
  };

  const expansionControl = (kind: ExpansionKind): ReactNode => {
    switch (kind) {
      case "activity-log":
        return (
          <>
            {routeActivity.length ? (
              <ul className="w-full space-y-1 text-xs text-muted-foreground">
                {routeActivity.map((item, index) => (
                  <li key={`${item.at}-${index}`}>
                    {new Date(item.at).toLocaleString()} — {item.label}
                  </li>
                ))}
              </ul>
            ) : (
              <span className="text-xs text-muted-foreground">
                Nothing logged here yet on this device.
              </span>
            )}
            {routeActivity.length ? (
              <button
                type="button"
                className={BTN}
                onClick={() => {
                  update((prev) => ({
                    ...prev,
                    activity: prev.activity.filter((a) => a.routeId !== entry.id),
                  }));
                  announce(`${entry.title} activity cleared.`);
                }}
              >
                Clear log
              </button>
            ) : null}
          </>
        );
      case "route-notes":
        return (
          <div className="w-full">
            <label className="sr-only" htmlFor="route-ten-notes">
              Notes for {entry.title}
            </label>
            <textarea
              id="route-ten-notes"
              className={INPUT}
              rows={3}
              maxLength={4000}
              value={noteDraft}
              onChange={(event) => setNoteDraft(event.target.value)}
              placeholder={`Scratchpad for ${entry.title}…`}
            />
            <div className="mt-2 flex flex-wrap gap-2">
              <button
                type="button"
                className={BTN_PRIMARY}
                onClick={() => {
                  const result = update((prev) =>
                    setNote(prev, entry.id, noteDraft, entry.title, Date.now()),
                  );
                  announce(
                    result.persisted
                      ? `Note saved for ${entry.title} on this device.`
                      : "Saving to this device failed — the note is kept on this screen only.",
                  );
                }}
              >
                Save note
              </button>
              {state.notes[entry.id] ? (
                <button
                  type="button"
                  className={BTN}
                  onClick={() => {
                    setNoteDraft("");
                    const result = update((prev) =>
                      setNote(prev, entry.id, "", entry.title, Date.now()),
                    );
                    announce(
                      result.persisted
                        ? `Note cleared for ${entry.title}.`
                        : "Clearing on this device failed — the saved note may reappear.",
                    );
                  }}
                >
                  Clear note
                </button>
              ) : null}
            </div>
          </div>
        );
      case "export-context":
        return (
          <>
            <button type="button" className={BTN} onClick={() => exportContext("json")}>
              Download JSON
            </button>
            <button type="button" className={BTN} onClick={() => exportContext("md")}>
              Download Markdown
            </button>
          </>
        );
      case "related-routes":
        return entry.related.map((relatedId) => {
          const related = ROUTE_TEN_BY_ID.get(relatedId);
          return appLink(relatedHref(relatedId), related?.title ?? relatedId);
        });
      case "next-action":
        return appLink(entry.nextAction.href, entry.nextAction.label, true);
      case "templates":
        return (
          <div className="w-full space-y-2">
            {entry.templates.map((template) => (
              <div key={template.name} className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-medium text-foreground">{template.name}</span>
                <button
                  type="button"
                  className={BTN}
                  onClick={() =>
                    void copyText(template.body).then((ok) =>
                      announce(ok ? `“${template.name}” copied.` : "Copy failed."),
                    )
                  }
                >
                  Copy template
                </button>
                <details className="w-full">
                  <summary className="cursor-pointer text-xs text-muted-foreground">
                    Preview
                  </summary>
                  <pre className="mt-1 overflow-x-auto whitespace-pre-wrap border border-border p-2 text-xs text-muted-foreground">
                    {template.body}
                  </pre>
                </details>
              </div>
            ))}
          </div>
        );
      case "sync-status":
        return (
          <>
            <span className="text-xs text-muted-foreground" role="status">
              {online
                ? "Browser is online. Knowly sync state itself is shown in Settings."
                : "Offline — everything here keeps working on this device."}
            </span>
            <button
              type="button"
              className={BTN}
              onClick={() => {
                if (!navigator.storage?.estimate) {
                  setStorageInfo("Storage estimate is not available in this browser.");
                  return;
                }
                void navigator.storage
                  .estimate()
                  .then((estimate) => {
                    const used = estimate.usage ?? 0;
                    const quota = estimate.quota ?? 0;
                    setStorageInfo(
                      quota > 0
                        ? `Using about ${(used / 1048576).toFixed(1)} MB of ${(quota / 1048576).toFixed(0)} MB available to Knowly.`
                        : `Using about ${(used / 1048576).toFixed(1)} MB on this device.`,
                    );
                  })
                  .catch(() => setStorageInfo("Storage estimate failed in this browser."));
              }}
            >
              Check storage
            </button>
            {storageInfo ? (
              <span className="text-xs text-muted-foreground">{storageInfo}</span>
            ) : null}
          </>
        );
      case "session-timer":
        return (
          <>
            <span
              className="font-mono text-base font-semibold text-foreground"
              aria-label={`Elapsed ${formatElapsed(elapsed)}`}
            >
              {formatElapsed(elapsed)}
            </span>
            {timerRunning ? (
              <button
                type="button"
                className={BTN}
                onClick={() => {
                  update((prev) => ({
                    ...prev,
                    timers: {
                      ...prev.timers,
                      [entry.id]: {
                        accumulatedMs: timerElapsedMs(prev.timers[entry.id], Date.now()),
                        runningSince: null,
                      },
                    },
                  }));
                  announce(`${entry.title} timer paused at ${formatElapsed(elapsed)}.`);
                }}
              >
                Pause
              </button>
            ) : (
              <button
                type="button"
                className={BTN_PRIMARY}
                onClick={() => {
                  update((prev) => ({
                    ...prev,
                    timers: {
                      ...prev.timers,
                      [entry.id]: {
                        accumulatedMs: prev.timers[entry.id]?.accumulatedMs ?? 0,
                        runningSince: Date.now(),
                      },
                    },
                  }));
                  announce(`${entry.title} timer started.`);
                }}
              >
                {elapsed > 0 ? "Resume" : "Start"} timer
              </button>
            )}
            {elapsed > 0 ? (
              <button
                type="button"
                className={BTN}
                onClick={() => {
                  update((prev) => ({
                    ...prev,
                    timers: {
                      ...prev.timers,
                      [entry.id]: { accumulatedMs: 0, runningSince: null },
                    },
                  }));
                  announce(`${entry.title} timer reset.`);
                }}
              >
                Reset
              </button>
            ) : null}
          </>
        );
      case "goal-link":
        return (
          <div className="w-full">
            {goal ? (
              <p className="text-xs text-muted-foreground">
                {goal.text}
                {goal.due ? ` — due ${goal.due}` : ""} · {goal.checkins} check-in(s)
              </p>
            ) : null}
            <div className="mt-2 flex flex-wrap gap-2">
              <label className="sr-only" htmlFor="route-ten-goal">
                Goal for {entry.title}
              </label>
              <input
                id="route-ten-goal"
                className={`${INPUT} max-w-64`}
                value={goalText}
                onChange={(event) => setGoalText(event.target.value)}
                placeholder={`Goal for ${entry.title}…`}
              />
              <label className="sr-only" htmlFor="route-ten-goal-due">
                Goal due date
              </label>
              <input
                id="route-ten-goal-due"
                type="date"
                className={`${INPUT} max-w-44`}
                value={goalDue}
                onChange={(event) => setGoalDue(event.target.value)}
              />
              <button
                type="button"
                className={BTN}
                onClick={() => {
                  if (!goalText.trim()) {
                    announce("Write the goal first.");
                    return;
                  }
                  const result = update((prev) => ({
                    ...prev,
                    goals: {
                      ...prev.goals,
                      [entry.id]: {
                        text: goalText.trim(),
                        due: goalDue,
                        checkins: prev.goals[entry.id]?.checkins ?? 0,
                      },
                    },
                    activity: [
                      ...prev.activity,
                      {
                        routeId: entry.id,
                        type: "goal" as const,
                        label: `Set goal for ${entry.title}`,
                        at: Date.now(),
                      },
                    ].slice(-200),
                  }));
                  announce(
                    result.persisted
                      ? `Goal saved for ${entry.title}.`
                      : "Saving to this device failed — the goal is kept on this screen only.",
                  );
                }}
              >
                Save goal
              </button>
              {goal ? (
                <>
                  <button
                    type="button"
                    className={BTN}
                    onClick={() => {
                      update((prev) => {
                        const current = prev.goals[entry.id];
                        if (!current) return prev;
                        return {
                          ...prev,
                          goals: {
                            ...prev.goals,
                            [entry.id]: { ...current, checkins: current.checkins + 1 },
                          },
                        };
                      });
                      announce(`Checked in on your ${entry.title} goal.`);
                    }}
                  >
                    Check in
                  </button>
                  <button
                    type="button"
                    className={BTN}
                    onClick={() => {
                      setGoalText("");
                      setGoalDue("");
                      update((prev) => {
                        const goals = { ...prev.goals };
                        delete goals[entry.id];
                        return { ...prev, goals };
                      });
                      announce(`${entry.title} goal cleared.`);
                    }}
                  >
                    Clear goal
                  </button>
                </>
              ) : null}
            </div>
          </div>
        );
      case "print-view":
        return (
          <button type="button" className={BTN} onClick={() => window.print()}>
            Print {entry.title}
          </button>
        );
      case "share-summary":
        return (
          <button
            type="button"
            className={BTN}
            onClick={() => {
              const ctx = buildRouteContextExport(entry, state, pathname, Date.now());
              void copyText(routeContextToMarkdown(ctx)).then((ok) =>
                announce(ok ? `${entry.title} summary copied as Markdown.` : "Copy failed."),
              );
            }}
          >
            Copy Markdown summary
          </button>
        );
      case "checklist":
        return (
          <ul className="w-full space-y-1.5">
            {checklistItems(entry).map((item) => (
              <li key={item}>
                <label className="flex min-h-11 cursor-pointer items-center gap-2 text-sm text-foreground">
                  <input
                    type="checkbox"
                    className="size-6 accent-primary"
                    checked={doneItems.has(item)}
                    onChange={() => update((prev) => toggleChecklistItem(prev, entry.id, item))}
                  />
                  <span
                    className={
                      doneItems.has(item) ? "text-muted-foreground line-through" : undefined
                    }
                  >
                    {item}
                  </span>
                </label>
              </li>
            ))}
          </ul>
        );
      case "saved-links":
        return (
          <>
            <button
              type="button"
              className={BTN}
              onClick={() => {
                const address = safeRouteAddress(window.location.href);
                const result = update((prev) =>
                  addSavedLink(prev, {
                    routeId: entry.id,
                    path: address,
                    label: `${entry.title} — ${address}`,
                    at: Date.now(),
                  }),
                );
                announce(
                  result.persisted
                    ? `Saved this ${entry.title} address.`
                    : "Saving to this device failed — the address is kept on this screen only.",
                );
              }}
            >
              Save this address
            </button>
            {savedForRoute.map((saved) => (
              <span key={saved.path} className="inline-flex items-center gap-1">
                {appLink(saved.path, saved.label)}
                <button
                  type="button"
                  className={BTN}
                  aria-label={`Remove saved link ${saved.label}`}
                  onClick={() => update((prev) => removeSavedLink(prev, saved.path))}
                >
                  Remove
                </button>
              </span>
            ))}
          </>
        );
      case "insights": {
        const days: { label: string; count: number }[] = [];
        const today = new Date(now);
        for (let offset = 6; offset >= 0; offset -= 1) {
          // Calendar-day arithmetic: fixed 24h steps skip a date
          // across the spring daylight-saving transition.
          const day = new Date(today.getFullYear(), today.getMonth(), today.getDate() - offset);
          const count = state.activity.filter(
            (a) =>
              a.routeId === entry.id &&
              a.type === "visit" &&
              new Date(a.at).toDateString() === day.toDateString(),
          ).length;
          days.push({ label: day.toLocaleDateString(undefined, { weekday: "narrow" }), count });
        }
        const max = Math.max(1, ...days.map((d) => d.count));
        return (
          <div className="w-full">
            <p className="text-xs text-muted-foreground">
              {visits} visit(s) on this device
              {lastVisit ? ` · last ${new Date(lastVisit).toLocaleString()}` : ""}. Last 7 days:
            </p>
            <div
              className="mt-2 flex items-end gap-1.5"
              role="img"
              aria-label={`Visits per day for ${entry.title}: ${days.map((d) => d.count).join(", ")}`}
            >
              {days.map((day, index) => (
                <span key={index} className="flex flex-col items-center gap-1">
                  <span
                    className="block w-4 bg-primary"
                    style={{ height: `${4 + Math.round((day.count / max) * 28)}px` }}
                  />
                  <span className="text-[10px] text-muted-foreground">{day.label}</span>
                </span>
              ))}
            </div>
          </div>
        );
      }
    }
  };

  return (
    <div
      data-route-ten
      className="fixed right-3 bottom-3 z-40 max-w-[min(72rem,calc(100vw-1.5rem))] border border-border bg-background text-foreground shadow-[4px_4px_0_var(--border)] print:hidden"
    >
      <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center gap-x-3 gap-y-1 px-4 py-1.5 text-xs">
        <nav aria-label="Breadcrumb">
          <ol className="flex flex-wrap items-center gap-x-1.5">
            <li className="text-muted-foreground">{entry.section}</li>
            <li aria-hidden="true" className="text-muted-foreground">
              /
            </li>
            <li aria-current="page" className="font-semibold">
              {entry.title}
            </li>
          </ol>
        </nav>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          {!state.prefs.focusStrip ? (
            <>
              <button type="button" className={BTN} aria-pressed={pinned} onClick={doTogglePin}>
                {pinned ? "Unpin" : "Pin"}
              </button>
              <button type="button" className={BTN} onClick={() => void doCopyLink()}>
                Copy link
              </button>
              {timerRunning ? (
                <span
                  className="font-mono text-xs font-semibold"
                  aria-label={`${entry.title} timer running`}
                >
                  {formatElapsed(elapsed)}
                </span>
              ) : null}
            </>
          ) : null}
          <button
            type="button"
            className={BTN}
            aria-expanded={open}
            aria-controls="route-ten-panel"
            onClick={() => setOpen((v) => !v)}
          >
            {open ? "Close" : `${entry.title} tools`} {open ? "▴" : "▾"}
          </button>
        </div>
      </div>
      <p className="sr-only" role="status" aria-live="polite">
        {status}
      </p>
      {open ? (
        <section
          id="route-ten-panel"
          aria-label={`${entry.title} tools`}
          className="max-h-[70dvh] overflow-y-auto border-t border-border"
        >
          <div className={`mx-auto w-full px-4 py-4 ${panelWidth}`}>
            {status ? (
              <p className="mb-3 text-xs font-medium text-foreground" role="status">
                {status}
              </p>
            ) : null}
            <p className="font-display text-base font-semibold">Everyday tools for {entry.title}</p>
            <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {entry.qol.map((feature) =>
                block(feature.label, feature.detail, qolControl(feature.kind)),
              )}
            </div>
            <p className="mt-6 font-display text-base font-semibold">More for {entry.title}</p>
            <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {entry.expansions.map((feature) =>
                block(feature.label, feature.detail, expansionControl(feature.kind)),
              )}
            </div>
          </div>
        </section>
      ) : null}
    </div>
  );
}
