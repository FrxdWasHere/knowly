import { createFileRoute, Link } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import {
  BookOpenCheck,
  BrainCircuit,
  ChevronRight,
  Compass,
  Layers,
  PanelLeft,
  Plus,
  Search,
  Sparkles,
  Star,
  Wand2,
} from "lucide-react";
import { AppPage } from "@/components/app-page";
import { FeatureTour, useFeatureTour, type TourStep } from "@/components/feature-tour";
import { PageHeader } from "@/components/app-shell";
import { MathText } from "@/components/math/math-text";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { courseStats, nextLesson } from "@/lib/courses";
import { matchesLabelFilter, sortCourses, type CourseSort } from "@/lib/library-sort";
import { openImportPanel } from "@/lib/import-panel";
import { useKnowly } from "@/store/knowly";
import { cn } from "@/lib/utils";
import type { Course } from "@/lib/types";

export const Route = createFileRoute("/_authenticated/courses/")({
  head: () => ({
    meta: [
      { title: "Courses — Structured Learning Paths | Knowly" },
      {
        name: "description",
        content:
          "Build AI-generated or hand-written courses with modules, lessons, checkpoints, quizzes and a final exam. Courses work independently of decks and can link to them for extra practice.",
      },
    ],
  }),
  component: CoursesPage,
});

const COURSE_TOUR_STEPS: TourStep[] = [
  {
    eyebrow: "Welcome to Courses",
    title: "Learn in a structure that makes sense",
    description:
      "Courses live beside your decks but keep their own progress. Build knowledge in modules, then check it with short, focused questions.",
    icon: BookOpenCheck,
    bullets: [
      "Modules keep related lessons together",
      "Checkpoints test understanding as you read",
      "Every lesson keeps its own notes and review schedule",
    ],
  },
  {
    eyebrow: "An immersive workspace",
    title: "The sidebar becomes your curriculum",
    description:
      "Open any course and the normal navigation steps aside for a live course tree, so you always know where you are and what comes next.",
    icon: PanelLeft,
    bullets: [
      "Jump between modules and lessons in one click",
      "See lesson completion and the next lesson at a glance",
      "Module quizzes and the final exam stay in reach",
    ],
  },
  {
    eyebrow: "Active recall built in",
    title: "Read, answer, remember",
    description:
      "Checkpoint questions feed a separate course review schedule. Module quizzes and timed final exams give you a realistic test when you are ready.",
    icon: BrainCircuit,
    bullets: [
      "Spaced review without mixing up your deck schedule",
      "Pass marks, timers and retry history for assessments",
      "Optional linked decks for extra practice",
    ],
  },
  {
    eyebrow: "Make it yours",
    title: "Start with a topic or your own material",
    description:
      "Generate a full course with AI, add one your AI already made, or build lessons by hand. Your first course is a few clicks away.",
    icon: Sparkles,
    bullets: [
      "Course Forge turns a topic into modules and lessons",
      "Add a course your AI already wrote",
      "Link course lessons to handwritten notebooks",
    ],
  },
];

function CoursesPage() {
  const { state } = useKnowly();
  const tour = useFeatureTour("knowly.courses.tour.v1");
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<CourseSort>("recent");
  const [labelFilter, setLabelFilter] = useState("all");
  const courses = useMemo(() => {
    const term = query.trim().toLowerCase();
    const filtered = state.courses.filter(
      (course) =>
        matchesLabelFilter(course.labelIds, labelFilter) &&
        (!term ||
          [course.title, course.subject, course.description, course.tags.join(" ")]
            .join(" ")
            .toLowerCase()
            .includes(term)),
    );
    return sortCourses(filtered, state.courseProgress, sort);
  }, [state.courses, state.courseProgress, query, sort, labelFilter]);

  return (
    <AppPage>
      <PageHeader
        title="Courses"
        description="Structured learning paths with lessons, checkpoints and assessments — independent of decks, connected when you want them to be."
        action={
          <>
            <Button variant="ghost" onClick={tour.replay}>
              <Compass className="size-4" />
              <span className="hidden sm:inline">Tour</span>
            </Button>
            <Button variant="outline" onClick={() => openImportPanel({ kind: "course" })}>
              <Plus className="size-4" /> Import course
            </Button>
            <Button asChild>
              <Link to="/courses/forge">
                <Wand2 className="size-4" /> Course Forge
              </Link>
            </Button>
          </>
        }
      />

      <div className="mb-6 flex flex-wrap items-center gap-3">
        <div className="relative min-w-0 flex-1 basis-64">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search courses, subjects or tags…"
            className="pl-9"
          />
        </div>
        <Select value={sort} onValueChange={(value) => setSort(value as CourseSort)}>
          <SelectTrigger className="w-44" aria-label="Sort courses">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="recent">Recently updated</SelectItem>
            <SelectItem value="title">Title A–Z</SelectItem>
            <SelectItem value="most-progress">Most progress</SelectItem>
            <SelectItem value="least-progress">Least progress</SelectItem>
          </SelectContent>
        </Select>
        {state.labels.length > 0 && (
          <Select value={labelFilter} onValueChange={setLabelFilter}>
            <SelectTrigger className="w-44" aria-label="Filter courses by label">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All labels</SelectItem>
              {state.labels.map((l) => (
                <SelectItem key={l.id} value={l.id}>
                  {l.emoji ? `${l.emoji} ` : ""}
                  {l.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
        <Badge variant="outline">{state.courses.length} courses</Badge>
      </div>

      {courses.length === 0 ? (
        <EmptyCourses hasCourses={state.courses.length > 0} />
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {courses.map((course) => (
            <CourseCard key={course.id} course={course} />
          ))}
        </div>
      )}

      <FeatureTour
        open={tour.open}
        onOpenChange={tour.setOpen}
        onDismiss={tour.dismiss}
        steps={COURSE_TOUR_STEPS}
        product="Knowly Courses"
        finishLabel="Browse courses"
      />
    </AppPage>
  );
}

function CourseCard({ course }: { course: Course }) {
  const { state, updateCourse } = useKnowly();
  const progress = state.courseProgress[course.id];
  const stats = courseStats(course, progress);
  const next = nextLesson(course, progress);

  return (
    <div className="panel group flex min-w-0 flex-col overflow-hidden transition-paper duration-(--motion-standard) hover:-translate-y-0.5 hover:border-primary/35">
      <div className="h-1.5 w-full" style={{ background: course.color }} />
      <div className="flex flex-1 flex-col p-5">
        <div className="flex items-start gap-3">
          <Link
            to="/courses/$courseId"
            params={{ courseId: course.id }}
            className="flex min-w-0 flex-1 items-start gap-3"
          >
            <span className="grid size-12 shrink-0 place-items-center rounded-xl bg-surface-2 text-2xl ring-1 ring-border">
              {course.emoji || "📘"}
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <h2 className="truncate font-display text-lg font-semibold">
                  <MathText text={course.title} />
                </h2>
                <ChevronRight className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
              </div>
              <p className="mt-0.5 truncate text-xs text-muted-foreground">
                <MathText text={course.subject} />
                {course.level ? ` · ${course.level}` : ""}
              </p>
            </div>
          </Link>
          <button
            type="button"
            aria-label={`Toggle favorite for ${course.title}`}
            aria-pressed={course.favorite ?? false}
            onClick={() => updateCourse(course.id, { favorite: !course.favorite })}
            className="grid size-8 shrink-0 place-items-center rounded-full hover:bg-surface-2"
          >
            <Star
              className={cn(
                "size-4",
                course.favorite ? "fill-primary text-primary" : "text-muted-foreground",
              )}
            />
          </button>
        </div>

        {course.description && (
          <p className="mt-3 line-clamp-2 text-sm leading-6 text-muted-foreground">
            <MathText text={course.description} />
          </p>
        )}

        <div className="mt-4 flex flex-wrap gap-1.5">
          <Badge variant="outline">{course.modules.length} modules</Badge>
          <Badge variant="outline">{stats.lessons} lessons</Badge>
          <Badge variant="outline">{stats.questions} questions</Badge>
          {stats.assessments > 0 && (
            <Badge variant="outline">{stats.assessments} assessments</Badge>
          )}
        </div>

        <div className="mt-5">
          <div className="mb-1.5 flex items-center justify-between text-xs">
            <span className="text-muted-foreground">
              {stats.completedLessons}/{stats.lessons} lessons complete
            </span>
            <span className="font-semibold">{stats.percent}%</span>
          </div>
          <div className="h-2 overflow-hidden rounded-full bg-surface-2">
            <div
              className="h-full rounded-full transition-paper"
              style={{ width: `${stats.percent}%`, background: course.color }}
            />
          </div>
        </div>

        <div className="mt-4 flex items-center justify-between gap-2 border-t border-border pt-3 text-xs">
          <span className="truncate text-muted-foreground">
            {next ? (
              <>
                Next: <MathText text={next.lesson.title} />
              </>
            ) : stats.lessons ? (
              "All lessons complete"
            ) : (
              "No lessons yet"
            )}
          </span>
          {stats.due > 0 && (
            <Badge className="shrink-0 bg-primary/15 text-primary">{stats.due} due</Badge>
          )}
        </div>
      </div>
    </div>
  );
}

function EmptyCourses({ hasCourses }: { hasCourses: boolean }) {
  return (
    <div className="panel flex flex-col items-center px-6 py-16 text-center">
      <span className="grid size-16 place-items-center rounded-2xl bg-primary/12 text-primary ring-1 ring-primary/20">
        {hasCourses ? <Search className="size-7" /> : <BookOpenCheck className="size-7" />}
      </span>
      <h2 className="mt-4 font-display text-xl font-semibold">
        {hasCourses ? "No courses match that search" : "Your first course starts here"}
      </h2>
      <p className="mt-2 max-w-md text-sm leading-6 text-muted-foreground">
        {hasCourses
          ? "Try a different search, sort or label."
          : "Generate a full course from a topic or reference notes, add one your AI wrote, or build the structure by hand."}
      </p>
      {!hasCourses && (
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <Button asChild>
            <Link to="/courses/forge">
              <Sparkles className="size-4" /> Generate a course
            </Link>
          </Button>
          <Button variant="outline" onClick={() => openImportPanel({ kind: "course" })}>
            <Layers className="size-4" /> Add a course file
          </Button>
        </div>
      )}
    </div>
  );
}
