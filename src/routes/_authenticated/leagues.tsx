import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { ChevronLeft, ChevronRight, RefreshCw, Trophy } from "lucide-react";
import { AppPage } from "@/components/app-page";
import { PageHeader } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import { useKnowly } from "@/store/knowly";
import { isSocialConfigured } from "@/lib/social/social-client";
import {
  currentWeekStart,
  getLeagueStandings,
  syncWeeklyXp,
  type LeagueStandingWithProfile,
} from "@/lib/social/leagues";
import { parseDayKey, weekStartKey } from "@/lib/social/league-logic";
import { weekLabel } from "@/lib/social-helpers";
import { LeagueTable } from "@/components/social/league-views";

export const Route = createFileRoute("/_authenticated/leagues")({
  head: () => ({
    meta: [
      { title: "Weekly Leagues — Friends XP Leaderboard | Knowly" },
      {
        name: "description",
        content: "Friends-only weekly XP league. Resets every Monday; ties share a rank.",
      },
      { property: "og:title", content: "Weekly Leagues — Knowly" },
    ],
  }),
  component: () => (
    <AppPage>
      <LeaguesPage />
    </AppPage>
  ),
});

function shiftWeek(weekStart: string, weeks: number): string {
  const date = parseDayKey(weekStart);
  date.setDate(date.getDate() + weeks * 7);
  return weekStartKey(date);
}

function LeaguesPage() {
  const { state } = useKnowly();
  const [weekStart, setWeekStart] = useState(() => currentWeekStart());
  const [standings, setStandings] = useState<LeagueStandingWithProfile[] | null>(null);
  const [status, setStatus] = useState<
    "loading" | "unavailable" | "signed-out" | "error" | "ready"
  >("loading");
  const [message, setMessage] = useState("");
  const [syncing, setSyncing] = useState(false);
  const thisWeek = currentWeekStart();
  const isCurrentWeek = weekStart === thisWeek;

  const load = async (week: string, syncFirst: boolean) => {
    if (!isSocialConfigured()) {
      setStatus("unavailable");
      return;
    }
    if (syncFirst) {
      setSyncing(true);
      // Item 66: sync from the per-week accumulator when present, so
      // the board counts every session even past 200 in a week.
      const synced = await syncWeeklyXp(state.history, week, state.leagueXpByWeek);
      setSyncing(false);
      if (!synced.ok) {
        if (synced.error === "signed-out") {
          setStatus("signed-out");
          return;
        }
        setStatus("error");
        setMessage(synced.message);
        return;
      }
    }
    setStatus("loading");
    const rows = await getLeagueStandings(week);
    if (!rows.ok) {
      if (rows.error === "signed-out") {
        setStatus("signed-out");
        return;
      }
      setStatus("error");
      setMessage(rows.message);
      return;
    }
    setStandings(rows.data);
    setStatus("ready");
  };

  useEffect(() => {
    void load(weekStart, true);
    // Sync once on mount for the current week; week navigation re-reads only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const goWeek = (weeks: number) => {
    const next = shiftWeek(weekStart, weeks);
    if (next > thisWeek) return; // never look past the current week
    setWeekStart(next);
    setStandings(null);
    void load(next, false);
  };

  const mine = standings?.find((s) => s.is_me);

  return (
    <div>
      <PageHeader
        eyebrow="Social"
        title="Weekly leagues"
        description="Friends-only XP leaderboard. The week starts Monday and resets on its own — no timer, just the calendar."
        action={
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => goWeek(-1)}
              aria-label="Previous week"
            >
              <ChevronLeft />
            </Button>
            <span className="chip min-w-28 justify-center px-3 py-2 text-sm text-foreground">
              {weekLabel(weekStart)}
            </span>
            <Button
              variant="outline"
              size="sm"
              onClick={() => goWeek(1)}
              disabled={isCurrentWeek}
              aria-label="Next week"
            >
              <ChevronRight />
            </Button>
            {!isCurrentWeek && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setWeekStart(thisWeek);
                  setStandings(null);
                  void load(thisWeek, false);
                }}
              >
                This week
              </Button>
            )}
            <Button
              size="sm"
              disabled={syncing || !isCurrentWeek}
              onClick={() => {
                void load(weekStart, true).then(() => toast.success("Weekly XP synced."));
              }}
            >
              <RefreshCw className={syncing ? "animate-spin" : ""} /> Sync my XP
            </Button>
          </div>
        }
      />

      {status === "loading" && (
        <div className="panel max-w-3xl space-y-3 p-6" role="status">
          <div className="skeleton h-4 w-2/5" aria-hidden />
          <div className="skeleton h-4 w-3/5" aria-hidden />
          <p className="text-sm text-muted-foreground">Loading the standings…</p>
        </div>
      )}
      {status === "unavailable" && (
        <p className="empty-state max-w-3xl text-sm leading-6">
          Leagues need Knowly's online features, which aren't configured in this install yet.
        </p>
      )}
      {status === "signed-out" && (
        <p className="panel max-w-3xl p-6 text-sm leading-6 text-muted-foreground">
          <Link to="/login" className="font-medium text-primary underline-offset-4 hover:underline">
            Sign in
          </Link>{" "}
          to see your league.
        </p>
      )}
      {status === "error" && (
        <div>
          <p className="text-sm text-muted-foreground">{message}</p>
          <Button className="mt-4" variant="outline" onClick={() => void load(weekStart, false)}>
            Try again
          </Button>
        </div>
      )}
      {status === "ready" && standings && (
        <div className="max-w-3xl space-y-6">
          {mine && (
            <p className="flex items-center gap-2.5 rounded-2xl border border-primary/40 bg-primary/10 px-5 py-4 text-sm font-medium">
              <Trophy className="size-4 text-primary" />
              {mine.rank === 1
                ? `You're leading the league with ${mine.xp.toLocaleString()} XP.`
                : `You're #${mine.rank} with ${mine.xp.toLocaleString()} XP.`}
              {standings[0] && standings[0].rank < mine.rank
                ? ` ${Math.max(0, standings[0].xp - mine.xp).toLocaleString()} XP behind the leader.`
                : ""}
            </p>
          )}
          <LeagueTable standings={standings} weekStart={weekStart} />
          <p className="px-1 text-xs leading-5 text-muted-foreground">
            XP comes from your local session history and is synced when you open this page or finish
            a session. Friends who haven't synced yet don't appear — no fake zero rows. Equal XP
            shares a rank (the next rank skips).
          </p>
        </div>
      )}
    </div>
  );
}
