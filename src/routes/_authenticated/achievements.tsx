import { createFileRoute } from "@tanstack/react-router";
import { Lock, Trophy } from "lucide-react";
import { AppPage } from "@/components/app-page";
import { PageHeader } from "@/components/app-shell";
import { Badge } from "@/components/ui/badge";
import { achievementIcon } from "@/components/achievement-icon";
import { ACHIEVEMENTS } from "@/lib/gamification";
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
  const unlocked = state.progress.unlockedAchievements;

  return (
    <div>
      <PageHeader
        eyebrow="Social"
        title="Achievements"
        description={`${unlocked.length} of ${ACHIEVEMENTS.length} unlocked.`}
        action={
          <Badge variant="secondary" className="gap-1.5">
            <Trophy className="size-3.5" />
            {Math.round((unlocked.length / ACHIEVEMENTS.length) * 100)}% complete
          </Badge>
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
        {ACHIEVEMENTS.map((a) => {
          const has = unlocked.includes(a.id);
          return (
            <article
              key={a.id}
              className={cn(
                "panel hover-lift relative flex gap-4 overflow-hidden p-6 transition-paper",
                has
                  ? "border-primary/40 before:absolute before:inset-y-0 before:left-0 before:w-1 before:bg-primary"
                  : "opacity-70",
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
                    return <Icon className="size-5" />;
                  })()
                ) : (
                  <Lock className="size-4" />
                )}
              </div>
              <div className="min-w-0">
                <p className="font-display font-semibold tracking-tight">{a.name}</p>
                <p className="mt-1.5 text-[13px] leading-5 text-muted-foreground">
                  {a.description}
                </p>
                {has && (
                  <Badge variant="outline" className="mt-3 text-[10px] text-primary">
                    Unlocked
                  </Badge>
                )}
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
}
