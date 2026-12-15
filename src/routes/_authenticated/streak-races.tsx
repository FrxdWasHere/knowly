import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Flame } from "lucide-react";
import { AppPage } from "@/components/app-page";
import { PageHeader } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import { isSocialConfigured } from "@/lib/social/social-client";
import { backfillRaceDays, evaluateRace, listMyStreakRaces } from "@/lib/social/streak-races";
import type { StreakRace } from "@/lib/social/types";
import { CreateRaceForm, RaceCard } from "@/components/social/streak-races";
import { useProfiles } from "@/components/social/profile-chip";
import { loadFriendOptions, type FriendOption } from "@/components/social/social-data";
import { useKnowly } from "@/store/knowly";

export const Route = createFileRoute("/_authenticated/streak-races")({
  head: () => ({
    meta: [
      { title: "Streak Races — Head-to-Head Streak Battles | Knowly" },
      {
        name: "description",
        content:
          "Challenge a friend to a streak race: study every day for 7, 14 or 30 days. First to miss a day loses.",
      },
      { property: "og:title", content: "Streak Races — Knowly" },
    ],
  }),
  component: () => (
    <AppPage>
      <StreakRacesPage />
    </AppPage>
  ),
});

type LoadState =
  | { status: "loading" }
  | { status: "unavailable" }
  | { status: "signed-out" }
  | { status: "error"; message: string }
  | { status: "ready"; myId: string; races: StreakRace[]; friends: FriendOption[] };

function StreakRacesPage() {
  const { state } = useKnowly();
  const [load, setLoad] = useState<LoadState>({ status: "loading" });

  const loadRaces = async () => {
    if (!isSocialConfigured()) {
      setLoad({ status: "unavailable" });
      return;
    }
    const friends = await loadFriendOptions();
    if (!friends.ok) {
      setLoad(
        friends.code === "signed-out"
          ? { status: "signed-out" }
          : { status: "error", message: friends.error },
      );
      return;
    }
    const listed = await listMyStreakRaces();
    if (!listed.ok) {
      setLoad({ status: "error", message: listed.message });
      return;
    }
    // Item 68: viewing the page judges races too — not only finishing
    // a session. Backfill offline-studied days from local studyDays
    // first (a day studied while offline counts), then evaluate, so a
    // race whose end date passed closes even when nobody studies any
    // more. Re-list once if any race flipped to completed.
    let races = listed.data;
    const active = races.filter((r) => r.status === "active" && r.started_at);
    if (active.length) {
      const studyDays = state.progress.studyDays;
      let changed = false;
      for (const race of active) {
        try {
          await backfillRaceDays(race.id, studyDays);
          const judged = await evaluateRace(race.id);
          if (judged.ok && judged.data.status !== race.status) changed = true;
        } catch {
          // One race failing must not block the page.
        }
      }
      if (changed) {
        const refreshed = await listMyStreakRaces();
        if (refreshed.ok) races = refreshed.data;
      }
    }
    setLoad({ status: "ready", myId: friends.myId, races, friends: friends.friends });
  };

  useEffect(() => {
    void loadRaces();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const races = load.status === "ready" ? load.races : [];
  const userIds = [...new Set(races.flatMap((r) => [r.player_a_id, r.player_b_id]))];
  const { profiles } = useProfiles(userIds);

  if (load.status === "loading") {
    return (
      <div>
        <PageHeader eyebrow="Social" title="Streak races" description="Loading your races…" />
        <div className="panel space-y-3 p-6" role="status">
          <div className="skeleton h-4 w-2/5" aria-hidden />
          <p className="text-sm text-muted-foreground">Checking who you're racing…</p>
        </div>
      </div>
    );
  }
  if (load.status === "unavailable") {
    return (
      <div>
        <PageHeader
          title="Streak races"
          description="Both of you study every day for 7, 14 or 30 days. First to miss a day loses."
        />
        <p className="empty-state text-sm leading-6">
          Streak races need Knowly's online features, which aren't configured in this install yet.
        </p>
      </div>
    );
  }
  if (load.status === "signed-out") {
    return (
      <div>
        <PageHeader
          title="Streak races"
          description="Both of you study every day for 7, 14 or 30 days. First to miss a day loses."
        />
        <p className="panel p-6 text-sm leading-6 text-muted-foreground">
          <Link to="/login" className="font-medium text-primary underline-offset-4 hover:underline">
            Sign in
          </Link>{" "}
          to race your friends.
        </p>
      </div>
    );
  }
  if (load.status === "error") {
    return (
      <div>
        <PageHeader
          eyebrow="Social"
          title="Streak races"
          description="Something went wrong loading your races."
        />
        <p className="text-sm text-muted-foreground">{load.message}</p>
        <Button className="mt-4" variant="outline" onClick={() => void loadRaces()}>
          Try again
        </Button>
      </div>
    );
  }

  const incoming = races.filter((r) => r.status === "pending" && r.player_b_id === load.myId);
  const active = races.filter((r) => r.status === "active");
  const done = races.filter((r) => r.status === "completed" || r.status === "cancelled");
  const waiting = races.filter((r) => r.status === "pending" && r.player_a_id === load.myId);

  return (
    <div>
      <PageHeader
        eyebrow="Social"
        title="Streak races"
        description="Both of you study every day for 7, 14 or 30 days. First to miss a day loses; both miss the same day and it's a draw. Studying is counted automatically after any session."
      />

      <section className="panel mb-10 space-y-5 p-6 sm:p-7">
        <h2 className="flex items-center gap-2.5 font-display text-lg font-semibold tracking-tight">
          <Flame className="size-4 text-primary" /> Start a race
        </h2>
        <CreateRaceForm friends={load.friends} onCreated={() => void loadRaces()} />
      </section>

      {incoming.length > 0 && (
        <section className="mb-10">
          <h2 className="eyebrow mb-4">Challenges for you</h2>
          <div className="grid gap-4 lg:grid-cols-2">
            {incoming.map((r) => (
              <RaceCard
                key={r.id}
                race={r}
                myId={load.myId}
                profiles={profiles}
                onChanged={() => void loadRaces()}
              />
            ))}
          </div>
        </section>
      )}

      {waiting.length > 0 && (
        <section className="mb-10">
          <h2 className="eyebrow mb-4">Waiting for acceptance</h2>
          <div className="grid gap-4 lg:grid-cols-2">
            {waiting.map((r) => (
              <RaceCard
                key={r.id}
                race={r}
                myId={load.myId}
                profiles={profiles}
                onChanged={() => void loadRaces()}
              />
            ))}
          </div>
        </section>
      )}

      <section className="mb-10">
        <h2 className="eyebrow mb-4">Active races</h2>
        {active.length === 0 ? (
          <p className="empty-state text-sm leading-6">No active races right now.</p>
        ) : (
          <div className="grid gap-4 lg:grid-cols-2">
            {active.map((r) => (
              <RaceCard
                key={r.id}
                race={r}
                myId={load.myId}
                profiles={profiles}
                onChanged={() => void loadRaces()}
              />
            ))}
          </div>
        )}
      </section>

      {done.length > 0 && (
        <section className="mb-10">
          <h2 className="eyebrow mb-4">Finished</h2>
          <div className="grid gap-4 lg:grid-cols-2">
            {done.map((r) => (
              <RaceCard
                key={r.id}
                race={r}
                myId={load.myId}
                profiles={profiles}
                onChanged={() => void loadRaces()}
              />
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
