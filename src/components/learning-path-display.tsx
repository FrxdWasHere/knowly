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
  ListCheck,
  Lock,
  Map,
  Play,
  RotateCcw,
  SkipForward,
  Sparkles,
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
  
  if (!deck || !deck.learningPath) {
    return null;
  }

  const learningPath = deck.learningPath;
  
  // Calculate overall progress
  const totalStages = learningPath.stages.length;
  const completedStages = learningPath.stages.filter(s => s.progress.status === "completed").length;
  const totalMasteryPct = learningPath.totalMasteryPct;
  
  return (
    <div className={cn("space-y-6", className)}>
      {/* Learning Path Header */}
      <Card className="p-6">
        <div className="flex items-start justify-between">
          <div>
            <div className="flex items-center gap-2 mb-2">
              <Sparkles className="size-5 text-primary" />
              <h2 className="font-display text-xl font-semibold">Learning Path</h2>
              <Badge variant="outline" className="text-xs">Deck: {deck.title}</Badge>
            </div>
            <p className="text-sm text-muted-foreground">
              {learningPath.description || `Your personalized learning journey through ${deck.subject}`}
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
            <span className="font-medium">{completedStages} of {totalStages} stages</span>
          </div>
          <Progress value={(completedStages / totalStages) * 100} className="h-2" />
        </div>
      </Card>
      
      {/* Learning Path Timeline */}
      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="font-semibold">Learning Stages</h3>
          <Badge variant="outline">{totalStages} stages</Badge>
        </div>
        
        {learningPath.stages.map((stage, index) => (
          <StageCard key={stage.id} stage={stage} index={index} total={totalStages} />
        ))}
      </div>
      
      {/* Quick Stats */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <StatCard
          icon={Clock}
          label="Estimated time"
          value={`${learningPath.estimatedMinutes} min`}
          subValue={`${learningPath.stages.length} stages`}
        />
        <StatCard
          icon={ListCheck}
          label="Concepts covered"
          value={learningPath.conceptsCovered.length.toString()}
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
function StageCard({ stage, index, total }: { stage: LearningStage; index: number; total: number }) {
  const [expanded, setExpanded] = useState(false);
  
  const isLast = index === total - 1;
  const isActive = stage.progress.status === "in-progress";
  const isCompleted = stage.progress.status === "completed";
  const isNotStarted = stage.progress.status === "not-started";
  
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
    <Card className={cn("overflow-hidden transition-all", isActive && "ring-2 ring-primary")}>
      {/* Stage header */}
      <div 
        className="flex items-center gap-4 p-4 cursor-pointer hover:bg-surface-2/50"
        onClick={() => setExpanded(!expanded)}
      >
        <div className="flex-shrink-0">
          <div className="flex flex-col items-center gap-1">
            <div className={cn(
              "flex items-center justify-center w-8 h-8 rounded-full text-sm font-bold",
              isCompleted ? "bg-success text-success-foreground" : "bg-primary text-primary-foreground"
            )}>
              {index + 1}
            </div>
            {!isLast && (
              <div className={cn(
                "w-0.5 h-6",
                isCompleted ? "bg-success" : "bg-secondary"
              )} />
            )}
          </div>
        </div>
        
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2">
            <h4 className="font-medium truncate">{stage.title}</h4>
            {isCompleted && (
              <Badge className="bg-success text-success-foreground text-[10px]">Completed</Badge>
            )}
            {isActive && (
              <Badge className="bg-primary text-primary-foreground text-[10px]">In Progress</Badge>
            )}
          </div>
          <p className="text-xs text-muted-foreground truncate">{stage.purpose}</p>
        </div>
        
        <div className="flex items-center gap-2">
          <span className="text-sm font-medium">{stage.masteryPct}%</span>
          {statusIcon}
        </div>
      </div>
      
      {/* Expanded content */}
      {expanded && (
        <div className="border-t border-border p-4 bg-surface-2/30">
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <h5 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-2">
                Concepts
              </h5>
              <div className="flex flex-wrap gap-1">
                {stage.concepts.map(concept => (
                  <Badge key={concept} variant="secondary" className="text-xs">
                    {concept}
                  </Badge>
                ))}
              </div>
            </div>
            
            <div>
              <h5 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-2">
                Activities ({stage.activities.length})
              </h5>
              <div className="space-y-1">
                {stage.activities.map(activity => (
                  <div key={activity.id} className="flex items-center gap-2 text-xs">
                    <ActivityTypeIcon type={activity.type} />
                    <span className="truncate">{activity.title}</span>
                    <span className="text-muted-foreground ml-auto">
                      {activity.masteryPct}% mastered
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
              <span className="font-medium">{stage.masteryPct}%</span>
            </div>
            <Progress value={stage.masteryPct} className="h-1.5" />
          </div>
          
          {/* Stats */}
          <div className="mt-4 flex items-center gap-4 text-xs text-muted-foreground">
            <span>{stage.estimatedMinutes} min estimated</span>
            <span>•</span>
            <span>{stage.progress.totalQuestionsAnswered} questions answered</span>
            <span>•</span>
            <span>{stage.progress.correctAnswers} correct</span>
          </div>
        </div>
      )}
    </Card>
  );
}

/**
 * ActivityTypeIcon - Returns an icon based on activity type
 */
function ActivityTypeIcon({ type }: { type: ActivityType }) {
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
    "problem-solving": <Sparkles className="size-3.5" />,
    "concept-mapping": <Map className="size-3.5" />,
    "self-assessment": <UserCheck className="size-3.5" />,
    "mastery-check": <GraduationCap className="size-3.5" />,
    "bonus-challenge": <Flame className="size-3.5" />,
    "error-analysis": <ListCheck className="size-3.5" />,
  };
  
  return iconMap[type] || <Layers className="size-3.5" />;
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
        <span className="text-xs font-semibold uppercase tracking-wider">{label}</span>
      </div>
      <div className="font-display text-xl font-bold">{value}</div>
      {subValue && <div className="text-xs text-muted-foreground">{subValue}</div>}
    </Card>
  );
}
