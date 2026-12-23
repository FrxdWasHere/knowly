/**
 * Dashboard social cards (Knowly 5.1 worker 4).
 *
 * Three widgets for the dashboard grid — weekly league, friends feed
 * preview, duels inbox. The shell below mirrors the dashboard's own
 * `Widget` markup (same classes, same hide button) but lives here so this
 * file never imports the dashboard route — that would be a circular import.
 * They render nothing at all when social is unconfigured (offline solo use
 * stays clean); when configured but signed out they say so instead of
 * failing.
 *
 * The league card syncs weekly XP from local history on view
 * (`syncWeeklyXp` — the designed call pattern: after a session, or on
 * league view), then reads `getLeagueStandings`.
 */
import { useEffect, useState, type ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { Activity, EyeOff, GripVertical, RotateCcw, Swords, Trophy } from "lucide-react";
import { useKnowly } from "@/store/knowly";
import { type DashboardPanelChrome, type DashboardPanelId } from "@/lib/dashboard-layout";
import { getCurrentUserId, isSocialConfigured } from "@/lib/social/social-client";
import { getLeagueStandings, syncWeeklyXp, currentWeekStart } from "@/lib/social/leagues";
import type { LeagueStandingWithProfile } from "@/lib/social/leagues";
import { getFriendsFeed, type FeedItem } from "@/lib/social/activity";
import { listMyDuels, markDuelExpired } from "@/lib/social/duels";
import { isDuelExpired } from "@/lib/social/duel-scoring";
import type { Duel } from "@/lib/social/types";
import { weekLabel } from "@/lib/social-helpers";
import { LeagueTable } from "./league-views";
import { FeedList } from "./activity-feed";
import { cn } from "@/lib/utils";
import { useDashboardHeightSteps } from "@/hooks/use-dashboard-height-steps";

/** Same shell as the dashboard's Widget (kept local to avoid a route import cycle). */
function SocialWidget({
  id,
  title,
  icon: Icon,
  children,
  className,
  onHide,
  chrome,
}: {
  id: string;
  title: string;
  icon: React.ElementType;
  children: ReactNode;
  className?: string;
  onHide: (id: string) => void;
  /** Grid position, width and drag/resize handles from the dashboard layout. */
  chrome: DashboardPanelChrome;
}) {
  const { ref, heightSteps } = useDashboardHeightSteps(chrome.heightSteps);
  return (
    <section
      ref={ref}
      data-dashboard-panel={id}
      data-dashboard-height-steps={heightSteps}
      style={
        {
          order: chrome.order,
          height: chrome.heightSteps === undefined ? undefined : `${chrome.heightSteps * 24}px`,
        } as React.CSSProperties
      }
      className={cn(
        "dashboard-widget panel group relative min-w-0 p-4 transition-shadow",
        chrome.spanClass,
        chrome.heightSteps !== undefined && "dashboard-widget-resizable",
        chrome.dragging && "pointer-events-none z-20 opacity-60 shadow-float",
        className,
      )}
    >
      <div className="mb-3 flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-1.5">
          <button
            type="button"
            {...chrome.gripProps}
            className="hit-44-sm -ml-1.5 grid size-6 shrink-0 cursor-grab touch-none place-items-center rounded-full text-muted-foreground transition-colors hover:bg-surface-2 hover:text-foreground active:cursor-grabbing md:pointer-events-none md:opacity-0 md:group-hover:pointer-events-auto md:group-hover:opacity-100 md:group-focus-within:pointer-events-auto md:group-focus-within:opacity-100 [@media(hover:none)]:pointer-events-auto [@media(hover:none)]:opacity-100"
          >
            <GripVertical className="size-4" />
          </button>
          <h2 className="eyebrow flex min-w-0 items-center gap-2.5">
            <span className="icon-tile size-8 bg-primary/10 text-primary">
              <Icon className="size-4" aria-hidden />
            </span>
            <span className="truncate">{title}</span>
          </h2>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {chrome.manualSize && (
            <button
              type="button"
              aria-label={`Reset ${title} to auto size`}
              title="Reset to auto size"
              onClick={chrome.onResetSize}
              className="grid size-11 shrink-0 place-items-center rounded-full text-muted-foreground transition-colors hover:bg-surface-2 hover:text-foreground md:pointer-events-none md:opacity-0 md:group-hover:pointer-events-auto md:group-hover:opacity-100 md:group-focus-within:pointer-events-auto md:group-focus-within:opacity-100 [@media(hover:none)]:pointer-events-auto [@media(hover:none)]:opacity-100"
            >
              <RotateCcw className="size-3.5" />
            </button>
          )}
          <button
            aria-label={`Hide ${title} widget`}
            onClick={() => onHide(id)}
            className="grid size-11 shrink-0 place-items-center rounded-full text-muted-foreground opacity-100 transition-colors hover:bg-surface-2 hover:text-foreground md:pointer-events-none md:opacity-0 md:group-hover:pointer-events-auto md:group-hover:opacity-100 md:group-focus-within:pointer-events-auto md:group-focus-within:opacity-100 [@media(hover:none)]:pointer-events-auto [@media(hover:none)]:opacity-100"
          >
            <EyeOff className="size-3.5" />
          </button>
        </div>
      </div>
      <section className="dashboard-widget-body">{children}</section>
      {chrome.resizeProps && (
        <button
          type="button"
          {...chrome.resizeProps}
          className="hit-44-sm absolute bottom-1.5 right-1.5 hidden size-6 cursor-nwse-resize touch-none place-items-center rounded-full text-muted-foreground pointer-events-none opacity-0 transition-opacity hover:bg-surface-2 group-hover:pointer-events-auto group-hover:opacity-100 group-focus-within:pointer-events-auto group-focus-within:opacity-100 [@media(hover:none)]:pointer-events-auto [@media(hover:none)]:opacity-100 xl:grid"
        >
          <span className="block size-2.5 border-b-2 border-r-2 border-current" aria-hidden />
        </button>
      )}
    </section>
  );
}

export function DashboardSocialCards({
  show,
  hide,
  chromeFor,
}: {
  show: (id: string) => boolean;
  hide: (id: string) => void;
  /** Per-panel layout chrome (order, span, drag/resize handles) from the dashboard. */
  chromeFor: (id: DashboardPanelId) => DashboardPanelChrome;
}) {
  const { state } = useKnowly();
  const [configured] = useState(() => isSocialConfigured());
  const [signedIn, setSignedIn] = useState<boolean | null>(null);
  const [standings, setStandings] = useState<LeagueStandingWithProfile[] | null>(null);
  const [feed, setFeed] = useState<FeedItem[] | null>(null);
  const [pendingDuels, setPendingDuels] = useState<Duel[]>([]);
  const [myTurnDuels, setMyTurnDuels] = useState<Duel[]>([]);
  const [weekStart] = useState(() => currentWeekStart());

  useEffect(() => {
    if (!configured) return;
    let cancelled = false;
    void getCurrentUserId().then((id) => {
      if (!cancelled) setSignedIn(id !== null);
    });
    void (async () => {
      // Item 66: sync from the per-week accumulator when present, so
      // the board counts every session even past 200 in a week.
      const synced = await syncWeeklyXp(state.history, weekStart, state.leagueXpByWeek);
      if (cancelled || !synced.ok) return;
      const rows = await getLeagueStandings(weekStart);
      if (!cancelled && rows.ok) setStandings(rows.data);
    })();
    void getFriendsFeed(3).then((result) => {
      if (!cancelled && result.ok) setFeed(result.data);
    });
    void (async () => {
      const myId = await getCurrentUserId();
      if (cancelled || !myId) return;
      const pending = await listMyDuels("pending");
      if (!cancelled && pending.ok) {
        setPendingDuels(pending.data.filter((d) => d.challenged_id === myId));
      }
      const active = await listMyDuels("active");
      if (!cancelled && active.ok) {
        // Item 63: an expired duel is not "your turn" — drop it from
        // the inbox and mark it expired server-side (same as the duels
        // list page), so it stops looking playable.
        const unexpired = active.data.filter((d) => !isDuelExpired(d.expires_at));
        const stale = active.data.filter((d) => isDuelExpired(d.expires_at));
        if (stale.length) {
          void Promise.all(stale.map((d) => markDuelExpired(d.id).catch(() => null)));
        }
        setMyTurnDuels(
          unexpired.filter(
            (d) =>
              (d.challenger_id === myId && d.challenger_score === null) ||
              (d.challenged_id === myId && d.challenged_score === null),
          ),
        );
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [configured, weekStart]);

  if (!configured) return null;

  const signInNote = (
    <p className="text-sm text-muted-foreground">
      <Link to="/login" className="font-medium text-primary underline-offset-4 hover:underline">
        Sign in
      </Link>{" "}
      to use social features.
    </p>
  );

  const myRank = standings?.find((s) => s.is_me)?.rank;

  return (
    <>
      {show("league") && (
        <SocialWidget
          id="league"
          title="Weekly league"
          icon={Trophy}
          onHide={hide}
          chrome={chromeFor("league")}
          className="anim-fade-up"
        >
          {signedIn === false ? (
            signInNote
          ) : standings === null ? (
            <p className="text-sm text-muted-foreground">Loading this week's standings…</p>
          ) : (
            <div>
              <p className="mb-2 text-xs text-muted-foreground">
                {weekLabel(weekStart)}
                {myRank ? ` · You're #${myRank}` : " · Sync after a quiz to join the board."}
              </p>
              <LeagueTable standings={standings} weekStart={weekStart} compact />
              <Link
                to="/leagues"
                className="mt-1 inline-flex min-h-11 items-center text-xs font-medium text-primary underline-offset-4 hover:underline"
              >
                Open leagues →
              </Link>
            </div>
          )}
        </SocialWidget>
      )}

      {show("social-feed") && (
        <SocialWidget
          id="social-feed"
          title="Friends activity"
          icon={Activity}
          onHide={hide}
          chrome={chromeFor("social-feed")}
          className="anim-fade-up"
        >
          {signedIn === false ? (
            signInNote
          ) : feed === null ? (
            <p className="text-sm text-muted-foreground">Loading your friends' activity…</p>
          ) : (
            <div>
              <FeedList items={feed} />
              <Link
                to="/activity"
                className="mt-1 inline-flex min-h-11 items-center text-xs font-medium text-primary underline-offset-4 hover:underline"
              >
                Full activity feed →
              </Link>
            </div>
          )}
        </SocialWidget>
      )}

      {show("duels") && (
        <SocialWidget
          id="duels"
          title="Duels"
          icon={Swords}
          onHide={hide}
          chrome={chromeFor("duels")}
          className="anim-fade-up"
        >
          {signedIn === false ? (
            signInNote
          ) : (
            <div>
              {pendingDuels.length === 0 && myTurnDuels.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  No duels waiting. Challenge a friend to a deck and race them on it.
                </p>
              ) : (
                <ul className="space-y-2 text-sm leading-6">
                  {pendingDuels.length > 0 && (
                    <li>
                      <span className="font-display font-semibold tabular-nums">
                        {pendingDuels.length}
                      </span>{" "}
                      challenge
                      {pendingDuels.length === 1 ? "" : "s"} waiting for you
                    </li>
                  )}
                  {myTurnDuels.length > 0 && (
                    <li>
                      <span className="font-display font-semibold tabular-nums">
                        {myTurnDuels.length}
                      </span>{" "}
                      duel
                      {myTurnDuels.length === 1 ? "" : "s"} waiting for your turn
                    </li>
                  )}
                </ul>
              )}
              <Link
                to="/duels"
                className="mt-1 inline-flex min-h-11 items-center text-xs font-medium text-primary underline-offset-4 hover:underline"
              >
                Open duels →
              </Link>
            </div>
          )}
        </SocialWidget>
      )}
    </>
  );
}
