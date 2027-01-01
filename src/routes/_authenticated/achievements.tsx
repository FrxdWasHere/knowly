import { useState } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { Lock, Trophy } from "lucide-react";
import { AppPage } from "@/components/app-page";
import { PageHeader } from "@/components/app-shell";
import { Badge } from "@/components/ui/badge";
import { achievementIcon } from "@/components/achievement-icon";
import { ACHIEVEMENTS } from "@/lib/gamification";
import { achievementProgress } from "@/lib/progress-report";
import { useKnowly } from "@/store/knowly";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/achievements")({
  head: () => ({
    meta: [
      { title: "Achievements — Unlock Study Milestones | Knowly" },
      {
        name: "description",
        content:
          "See every Knowly achievement, what unlocks it, and how close you are to earning the next milestone badge.",
      },
      { property: "og:title", content: "Achievements — Knowly" },
      {
        property: "og:description",
        content: "Track unlocked and locked study milestones earned entirely offline.",
      },
    ],
  }),
  component: () => (
    <AppPage>
      <AchievementsPage />
    </AppPage>
  ),
});

function AchievementsPage() {
  const { state } = useKnowly();
  // De-duplicated, known ids only: stale/duplicate stored ids must not
  // push completion past 100% or the locked count below zero.
  const progress = achievementProgress(
    state.progress.unlockedAchievements,
    ACHIEVEMENTS.map((a) => a.id),
  );
  const unlocked = progress.unlockedIds;
  const [filter, setFilter] = useState<"all" | "unlocked" | "locked">("all");
  const visible = ACHIEVEMENTS.filter((a) =>
    filter === "all" ? true : filter === "unlocked" ? unlocked.has(a.id) : !unlocked.has(a.id),
  );
  const percent = progress.percent;

  return (
    <div>
      <PageHeader
        eyebrow="Social"
        title="Achievements"
        description={`${progress.unlockedCount} of ${progress.total} unlocked.`}
        action={
          <Badge variant="secondary" className="gap-1.5">
            <Trophy className="size-3.5" aria-hidden />
            {percent}% complete
          </Badge>
        }
      />

      <div
        className="mb-4 h-2 overflow-hidden rounded-full bg-muted"
        role="progressbar"
        aria-label="Achievements unlocked"
        aria-valuemin={0}
        aria-valuemax={progress.total}
        aria-valuenow={progress.unlockedCount}
        aria-valuetext={`${progress.unlockedCount} of ${progress.total} unlocked`}
      >
        <div
          className="h-full rounded-full bg-primary transition-[width] motion-reduce:transition-none"
          style={{ width: `${percent}%` }}
        />
      </div>
      <div
        className="panel-quiet mb-6 flex flex-wrap items-center gap-2 p-3"
        role="group"
        aria-label="Filter achievements"
      >
        {(
          [
            ["all", `All (${ACHIEVEMENTS.length})`],
            ["unlocked", `Unlocked (${progress.unlockedCount})`],
            ["locked", `Locked (${progress.lockedCount})`],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            aria-pressed={filter === key}
            onClick={() => setFilter(key)}
            className={cn(
              "press min-h-11 rounded-full border px-4 py-2 text-sm font-medium transition-colors",
              filter === key
                ? "border-primary/40 bg-primary/10 text-primary"
                : "border-border bg-surface text-muted-foreground shadow-sheet hover:border-primary/40 hover:text-foreground",
            )}
          >
            {label}
          </button>
        ))}
        <p className="ml-auto text-sm text-muted-foreground" aria-live="polite">
          Showing {visible.length}
        </p>
      </div>
      {visible.length === 0 ? (
        <div className="empty-state">
          <p className="font-display text-xl font-semibold text-foreground">
            {filter === "unlocked" ? "Nothing unlocked yet" : "Everything unlocked"}
          </p>
          <p className="max-w-md text-sm leading-6">
            {filter === "unlocked"
              ? "Study a deck or finish a review — your first badge lands here."
              : "Every milestone is yours. Show all to admire the full set."}
          </p>
          <button
            type="button"
            onClick={() => setFilter("all")}
            className="press mt-4 inline-flex min-h-11 items-center rounded-full border border-primary/40 bg-primary/10 px-4 py-2 text-sm font-semibold text-primary transition-colors hover:bg-primary/15"
          >
            Show all achievements
          </button>
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
          {visible.map((a) => {
            const has = unlocked.has(a.id);
            return (
              <article
                key={a.id}
                className={cn(
                  "panel relative flex gap-4 overflow-hidden p-6",
                  has
                    ? "border-primary/40 before:absolute before:inset-y-0 before:left-0 before:w-1 before:bg-primary"
                    : "border-dashed",
                )}
              >
                <div
                  className={cn(
                    "grid size-12 shrink-0 place-items-center rounded-2xl border text-lg",
                    has
                      ? "border-primary/30 bg-primary/10 text-primary"
                      : "border-border bg-surface-2 text-muted-foreground",
                  )}
                >
                  {has ? (
                    (() => {
                      const Icon = achievementIcon(a.icon);
                      return <Icon className="size-5" aria-hidden />;
                    })()
                  ) : (
                    <Lock className="size-4" aria-hidden />
                  )}
                </div>
                <div className="min-w-0">
                  <p className="font-display font-semibold tracking-tight">{a.name}</p>
                  <p className="mt-1.5 text-[13px] leading-5 text-muted-foreground">
                    {a.description}
                  </p>
                  <Badge
                    variant="outline"
                    className={cn(
                      "mt-3 text-[10px]",
                      has ? "text-primary" : "text-muted-foreground",
                    )}
                  >
                    {has ? "Unlocked" : "Locked"}
                  </Badge>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
