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
} from "lucide-react";
import { AppPage } from "@/components/app-page";
import { PageHeader } from "@/components/app-shell";
import { Badge } from "@/components/ui/badge";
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
    <div className={cn("space-y-6", className)}>
      {/* Learning Path Header */}
      <Card className="p-6">
        <div className="flex items-start justify-between">
          <div>
            <div className="flex items-center gap-2 mb-2">
              <Route className="size-5 text-primary" />
              <h2 className="font-display text-xl font-semibold">Learning Path</h2>
              <Badge variant="outline" className="text-xs">
                Deck: {deck.title}
              </Badge>
            </div>
            <p className="text-sm text-muted-foreground">
              {learningPath.description ||
                `Your personalized learning journey through ${deck.subject}`}
            </p>
          </div>
          <div className="text-right">
            <div className="text-2xl font-bold">{totalMasteryPct}%</div>
            <div className="text-xs text-muted-foreground">Overall mastery</div>
          </div>
        </div>

        {/* Progress bar */}
        <div className="mt-6">
          <div className="flex justify-between text-xs mb-2">
            <span className="text-muted-foreground">Completed</span>
            <span className="font-medium">
              {completedStages} of {totalStages} stages
            </span>
          </div>
          <Progress
            value={totalStages ? (completedStages / totalStages) * 100 : 0}
            className="h-2"
          />
        </div>
      </Card>

      {/* Learning Path Timeline */}
      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="font-semibold">Learning Stages</h3>
          <Badge variant="outline">{totalStages} stages</Badge>
        </div>

        {stages.map((stage, index) => (
          <StageCard key={stage?.id ?? index} stage={stage} index={index} total={totalStages} />
        ))}
      </div>

      {/* Quick Stats */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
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
      <div className="h-1 w-1 rounded-full bg-primary animate-pulse" />
      <div className="h-1 w-1 rounded-full bg-primary animate-pulse" />
      <div className="h-1 w-1 rounded-full bg-primary animate-pulse" />
    </div>
  ) : isNotStarted ? (
    <Lock className="size-5 text-muted-foreground" />
  ) : (
    <Circle className="size-5" />
  );

  return (
    <Card className={cn("overflow-hidden transition-paper", isActive && "ring-2 ring-primary")}>
      {/* Stage header */}
      <button
        type="button"
        aria-expanded={expanded}
        className="flex w-full items-center gap-4 p-4 text-left cursor-pointer hover:bg-surface-2/50"
        onClick={() => setExpanded(!expanded)}
      >
        <div className="flex-shrink-0">
          <div className="flex flex-col items-center gap-1">
            <div
              className={cn(
                "flex items-center justify-center w-8 h-8 rounded-full text-sm font-bold",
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
            <span role="heading" aria-level={4} className="font-medium truncate">{title}</span>
            {isCompleted && (
              <Badge className="bg-success text-success-foreground text-[10px]">Completed</Badge>
            )}
            {isActive && (
              <Badge className="bg-primary text-primary-foreground text-[10px]">In Progress</Badge>
            )}
          </div>
          <span className="block text-xs text-muted-foreground truncate">{stage?.purpose ?? ""}</span>
        </div>

        <div className="flex items-center gap-2">
          <span className="text-sm font-medium">{masteryPct}%</span>
          {statusIcon}
        </div>
      </button>

      {/* Expanded content */}
      {expanded && (
        <div className="border-t border-border p-4 bg-surface-2/30">
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <h5 className="text-xs font-semibold text-muted-foreground mb-2">
                Concepts
              </h5>
              <div className="flex flex-wrap gap-1">
                {concepts.map((concept) => (
                  <Badge key={concept} variant="secondary" className="text-xs">
                    {concept}
                  </Badge>
                ))}
              </div>
            </div>

            <div>
              <h5 className="text-xs font-semibold text-muted-foreground mb-2">
                Activities ({activities.length})
              </h5>
              <div className="space-y-1">
                {activities.map((activity) => (
                  <div
                    key={activity?.id ?? activity?.title}
                    className="flex items-center gap-2 text-xs"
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
          <div className="mt-4">
            <div className="flex justify-between text-xs mb-1">
              <span className="text-muted-foreground">Stage progress</span>
              <span className="font-medium">{masteryPct}%</span>
            </div>
            <Progress value={masteryPct} className="h-1.5" />
          </div>

          {/* Stats */}
          <div className="mt-4 flex items-center gap-4 text-xs text-muted-foreground">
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
  icon: any;
  label: string;
  value: string;
  subValue?: string;
}) {
  return (
    <Card className="p-4">
      <div className="flex items-center gap-2 text-primary mb-2">
        <Icon className="size-4" />
        <span className="text-xs font-semibold">{label}</span>
      </div>
      <div className="font-display text-xl font-bold">{value}</div>
      {subValue && <div className="text-xs text-muted-foreground">{subValue}</div>}
    </Card>
  );
}
