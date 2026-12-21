import { useState } from "react";
import {
  BookOpen,
  CheckCircle2,
  Circle,
  Clock,
  Flag,
  Flame,
  GraduationCap,
  Layers,
  LayoutDashboard,
  Lightbulb,
  ListCheck,
  Lock,
  Map,
  Play,
  RotateCcw,
  Route,
  SkipForward,
  Trophy,
  UserCheck,
  Zap,
  type LucideIcon,
} from "lucide-react";
import { AppPage } from "@/components/app-page";
import { PageHeader } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { useKnowly } from "@/store/knowly";
import { cn } from "@/lib/utils";
import type { LearningPath, LearningStage, ActivityType } from "@/lib/types";

/**
 * LearningPathDisplayProps - Props for the learning path display component
 */
interface LearningPathDisplayProps {
  deckId: string;
  className?: string;
}

/**
 * LearningPathDisplay - Displays the current learning path for a deck
 */
export function LearningPathDisplay({ deckId, className }: LearningPathDisplayProps) {
  const { state } = useKnowly();
  const deck = state.decks.find((d) => d.id === deckId);

  if (!deck || !deck.learningPath || typeof deck.learningPath !== "object") {
    return null;
  }

  // Defensive reads throughout: this component must not throw on a loose or
  // un-normalized path (bug bash 2 #40). It is still not wired into any page;
  // these guards only make it safe to mount.
  const learningPath = deck.learningPath;
  const stages = Array.isArray(learningPath.stages) ? learningPath.stages : [];

  // Calculate overall progress
  const totalStages = stages.length;
  const completedStages = stages.filter((s) => s?.progress?.status === "completed").length;
  const totalMasteryPct =
    typeof learningPath.totalMasteryPct === "number" ? learningPath.totalMasteryPct : 0;

  return (
    <div className={cn("space-y-8", className)}>
      {/* Learning Path Header */}
      <Card className="p-6 sm:p-8">
        <div className="flex items-start justify-between">
          <div>
            <p className="eyebrow mb-3">Deck: {deck.title}</p>
            <div className="flex items-center gap-3">
              <span className="icon-tile size-11 bg-primary/10 text-primary">
                <Route className="size-5" aria-hidden />
              </span>
              <h2 className="font-display text-2xl font-semibold tracking-tight">Learning Path</h2>
            </div>
            <p className="mt-3 max-w-[65ch] text-[15px] leading-7 text-muted-foreground">
              {learningPath.description ||
                `Your personalized learning journey through ${deck.subject}`}
            </p>
          </div>
          <div className="panel-quiet shrink-0 p-4 text-right">
            <div className="kpi-value text-primary">{totalMasteryPct}%</div>
            <div className="kpi-label mt-1">Overall mastery</div>
          </div>
        </div>

        {/* Progress bar */}
        <div className="mt-8">
          <div className="mb-2.5 flex justify-between text-sm">
            <span className="text-muted-foreground">Completed</span>
            <span className="font-medium">
              {completedStages} of {totalStages} stages
            </span>
          </div>
          <Progress
            aria-label="Course progress"
            value={totalStages ? (completedStages / totalStages) * 100 : 0}
            className="h-2"
          />
        </div>
      </Card>

      {/* Learning Path Timeline */}
      <div className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <p className="eyebrow mb-2">Journey</p>
            <h3 className="font-display text-xl font-semibold tracking-tight">Learning Stages</h3>
          </div>
          <span className="chip">{totalStages} stages</span>
        </div>

        {stages.map((stage, index) => (
          <StageCard key={stage?.id ?? index} stage={stage} index={index} total={totalStages} />
        ))}
      </div>

      {/* Quick Stats */}
      <div className="bento-grid grid-cols-2 sm:grid-cols-4">
        <StatCard
          icon={Clock}
          label="Estimated time"
          value={`${typeof learningPath.estimatedMinutes === "number" ? learningPath.estimatedMinutes : 0} min`}
          subValue={`${stages.length} stages`}
        />
        <StatCard
          icon={ListCheck}
          label="Concepts covered"
          value={(Array.isArray(learningPath.conceptsCovered)
            ? learningPath.conceptsCovered.length
            : 0
          ).toString()}
          subValue="Key topics"
        />
        <StatCard
          icon={Trophy}
          label="Mastery earned"
          value={`${totalMasteryPct}%`}
          subValue="of learning path"
        />
        <StatCard
          icon={Zap}
          label="Est. XP"
          value={`${Math.round(totalMasteryPct * 10)}`}
          subValue="XP potential"
        />
      </div>
    </div>
  );
}

/**
 * StageCard - Displays a single stage in the learning path
 */
function StageCard({
  stage,
  index,
  total,
}: {
  stage: LearningStage;
  index: number;
  total: number;
}) {
  const [expanded, setExpanded] = useState(false);

  // Defensive reads: a loose stage may lack progress, concepts or activities.
  const progress: Partial<LearningStage["progress"]> = stage?.progress ?? {};
  const activities = Array.isArray(stage?.activities) ? stage.activities : [];
  const concepts = Array.isArray(stage?.concepts) ? stage.concepts : [];
  const masteryPct = typeof stage?.masteryPct === "number" ? stage.masteryPct : 0;
  const estimatedMinutes = typeof stage?.estimatedMinutes === "number" ? stage.estimatedMinutes : 0;
  const title = stage?.title ?? "Untitled stage";

  const isLast = index === total - 1;
  const isActive = progress.status === "in-progress";
  const isCompleted = progress.status === "completed";
  const isNotStarted = progress.status === "not-started";

  const statusIcon = isCompleted ? (
    <CheckCircle2 className="size-5 text-success" />
  ) : isActive ? (
    <div className="flex items-center gap-1">
      <div className="h-1 w-1 rounded-full bg-primary" />
      <div className="h-1 w-1 rounded-full bg-primary" />
      <div className="h-1 w-1 rounded-full bg-primary" />
    </div>
  ) : isNotStarted ? (
    <Lock className="size-5 text-muted-foreground" />
  ) : (
    <Circle className="size-5" />
  );

  return (
    <Card
      className={cn(
        "overflow-hidden transition-paper",
        isActive && "border-primary/40 ring-1 ring-primary/25",
      )}
    >
      {/* Stage header */}
      <button
        type="button"
        aria-expanded={expanded}
        className="press flex min-h-11 w-full cursor-pointer items-center gap-4 p-5 text-left transition-colors hover:bg-surface-2"
        onClick={() => setExpanded(!expanded)}
      >
        <div className="flex-shrink-0">
          <div className="flex flex-col items-center gap-1">
            <div
              className={cn(
                "icon-tile size-10 rounded-full text-sm font-semibold shadow-sheet",
                isCompleted
                  ? "bg-success text-success-foreground"
                  : "bg-primary text-primary-foreground",
              )}
            >
              {index + 1}
            </div>
            {!isLast && (
              <div className={cn("w-0.5 h-6", isCompleted ? "bg-success" : "bg-secondary")} />
            )}
          </div>
        </div>

        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2">
            <span
              role="heading"
              aria-level={4}
              className="truncate font-display text-base font-semibold"
            >
              {title}
            </span>
            {isCompleted && (
              <span className="chip border-success/30 bg-success/10 text-success">Completed</span>
            )}
            {isActive && (
              <span className="chip border-primary/25 bg-primary/10 text-primary">In Progress</span>
            )}
          </div>
          <span className="mt-0.5 block truncate text-sm text-muted-foreground">
            {stage?.purpose ?? ""}
          </span>
        </div>

        <div className="flex items-center gap-2">
          <span className="font-display text-base font-semibold tabular-nums">{masteryPct}%</span>
          {statusIcon}
        </div>
      </button>

      {/* Expanded content */}
      {expanded && (
        <div className="border-t border-border bg-surface-2/60 p-5 sm:p-6">
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <h5 className="eyebrow mb-3">Concepts</h5>
              <div className="flex flex-wrap gap-1.5">
                {concepts.map((concept) => (
                  <span key={concept} className="chip">
                    {concept}
                  </span>
                ))}
              </div>
            </div>

            <div>
              <h5 className="eyebrow mb-3">Activities ({activities.length})</h5>
              <div className="space-y-2">
                {activities.map((activity) => (
                  <div
                    key={activity?.id ?? activity?.title}
                    className="panel-quiet flex min-h-11 items-center gap-2.5 px-3.5 py-2 text-sm"
                  >
                    <ActivityTypeIcon type={activity?.type} />
                    <span className="truncate">{activity?.title ?? "Untitled activity"}</span>
                    <span className="text-muted-foreground ml-auto">
                      {typeof activity?.masteryPct === "number" ? activity.masteryPct : 0}% mastered
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Progress */}
          <div className="mt-6">
            <div className="mb-2 flex justify-between text-sm">
              <span className="text-muted-foreground">Stage progress</span>
              <span className="font-medium">{masteryPct}%</span>
            </div>
            <Progress aria-label="Stage progress" value={masteryPct} className="h-1.5" />
          </div>

          {/* Stats */}
          <div className="mt-5 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground">
            <span>{estimatedMinutes} min estimated</span>
            <span>•</span>
            <span>
              {typeof progress.totalQuestionsAnswered === "number"
                ? progress.totalQuestionsAnswered
                : 0}{" "}
              questions answered
            </span>
            <span>•</span>
            <span>
              {typeof progress.correctAnswers === "number" ? progress.correctAnswers : 0} correct
            </span>
          </div>
        </div>
      )}
    </Card>
  );
}

/**
 * ActivityTypeIcon - Returns an icon based on activity type
 */
function ActivityTypeIcon({ type }: { type?: ActivityType }) {
  const iconMap: Record<ActivityType, React.ReactNode> = {
    "concept-introduction": <BookOpen className="size-3.5" />,
    "understanding-check": <CheckCircle2 className="size-3.5" />,
    "active-recall": <Zap className="size-3.5" />,
    "application-exercises": <Flag className="size-3.5" />,
    "reinforcement-practice": <RotateCcw className="size-3.5" />,
    "integration-challenge": <Layers className="size-3.5" />,
    "final-assessment": <Trophy className="size-3.5" />,
    "review-session": <ListCheck className="size-3.5" />,
    "practice-quiz": <LayoutDashboard className="size-3.5" />,
    "scenario-based": <Map className="size-3.5" />,
    "problem-solving": <Lightbulb className="size-3.5" />,
    "concept-mapping": <Map className="size-3.5" />,
    "self-assessment": <UserCheck className="size-3.5" />,
    "mastery-check": <GraduationCap className="size-3.5" />,
    "bonus-challenge": <Flame className="size-3.5" />,
    "error-analysis": <ListCheck className="size-3.5" />,
  };

  return (type ? iconMap[type] : undefined) || <Layers className="size-3.5" />;
}

/**
 * StatCard - Small statistics card
 */
function StatCard({
  icon: Icon,
  label,
  value,
  subValue,
}: {
  icon: LucideIcon;
  label: string;
  value: string;
  subValue?: string;
}) {
  return (
    <div className="bento-cell">
      <span className="icon-tile size-10 bg-primary/10 text-primary">
        <Icon className="size-4" aria-hidden />
      </span>
      <div className="kpi-value mt-4 text-2xl">{value}</div>
      <div className="kpi-label mt-1.5">{label}</div>
      {subValue && <div className="mt-1 text-sm text-muted-foreground">{subValue}</div>}
    </div>
  );
}
