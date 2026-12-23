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
  Trash2,
  Download,
  Copy,
} from "lucide-react";
import { ConfirmDialog } from "@/components/confirm-dialog";
import {
  MultiSelectToolbar,
  SelectToggleButton,
  SelectionCheckbox,
  SelectionOverlay,
} from "@/components/multi-select";
import { downloadSelectedJson, selectedInOrder, selectionCardClass } from "@/lib/multi-select";
import { useMultiSelect } from "@/lib/use-multi-select";
import { duplicateCourse } from "@/lib/duplicate";
import { toast } from "sonner";

import { AppPage } from "@/components/app-page";
import { FeatureTour, useFeatureTour, type TourStep } from "@/components/feature-tour";
import { PageHeader } from "@/components/app-shell";
import { MathText } from "@/components/math/math-text";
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
import { FacetChips, FancyEmpty, ScaleProgress, SearchChip, ViewToggle } from "./library-study-ui";
import {
  buildFacets,
  facetMatches,
  matchesQuery,
  useLibraryView,
  type LibraryView,
} from "./library-study-logic";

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
  const { state, deleteCourse, addCourse } = useKnowly();
  const tour = useFeatureTour("knowly.courses.tour.v1");
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<CourseSort>("recent");
  const [subject, setSubject] = useState<string | null>(null);
  const [tag, setTag] = useState<string | null>(null);
  const [labelFilter, setLabelFilter] = useState("all");
  const [view, setView] = useLibraryView("knowly.library-view.courses.v1");
  const subjectFacets = useMemo(
    () => buildFacets(state.courses, (course) => [course.subject]),
    [state.courses],
  );
  const tagFacets = useMemo(
    () => buildFacets(state.courses, (course) => course.tags),
    [state.courses],
  );
  const filtersActive =
    query !== "" || sort !== "recent" || subject !== null || tag !== null || labelFilter !== "all";
  const clearFilters = () => {
    setQuery("");
    setSort("recent");
    setSubject(null);
    setTag(null);
    setLabelFilter("all");
  };
  const courses = useMemo(() => {
    const filtered = state.courses.filter(
      (course) =>
        facetMatches(subject, [course.subject]) &&
        facetMatches(tag, course.tags) &&
        matchesLabelFilter(course.labelIds, labelFilter) &&
        matchesQuery(query, [
          [course.title, course.subject, course.description ?? "", course.tags.join(" ")].join(" "),
        ]),
    );
    return sortCourses(filtered, state.courseProgress, sort);
  }, [state.courses, state.courseProgress, query, sort, subject, tag, labelFilter]);

  const selection = useMultiSelect(courses.map((c) => c.id));
  const [confirmBulkDelete, setConfirmBulkDelete] = useState(false);
  const selectedCourses = selectedInOrder(courses, selection.selected);

  return (
    <AppPage>
      <PageHeader
        eyebrow="Library"
        title="Courses"
        description="Structured learning paths with lessons, checkpoints and assessments — independent of decks, connected when you want them to be."
        action={
          <>
            <SelectToggleButton selection={selection} total={courses.length} />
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

      <div
        className="mb-6 space-y-3 rounded-[calc(var(--radius)+10px)] border-[1.5px] border-border bg-surface p-4 shadow-sheet sm:p-5"
        role="search"
        aria-label="Course filters"
      >
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative min-w-0 flex-1 basis-64">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              type="search"
              aria-label="Search courses"
              placeholder="Search courses, subjects or tags…"
              className="pl-9"
            />
          </div>
          <Select value={sort} onValueChange={(value) => setSort(value as CourseSort)}>
            <SelectTrigger className="w-52" aria-label="Sort courses">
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
          <ViewToggle view={view} onChange={setView} label="Course library layout" />
        </div>
        <FacetChips
          label="Subject"
          facets={subjectFacets}
          selected={subject}
          onSelect={setSubject}
          totalCount={state.courses.length}
          allLabel="All subjects"
        />
        <FacetChips
          label="Tags"
          facets={tagFacets}
          selected={tag}
          onSelect={setTag}
          totalCount={state.courses.length}
          allLabel="All tags"
          prefix="#"
        />
        <div className="flex flex-wrap items-center gap-2">
          <SearchChip query={query} onClear={() => setQuery("")} />
          <p
            className="font-mono text-[11px] tabular-nums text-muted-foreground"
            aria-live="polite"
          >
            Showing {courses.length} of {state.courses.length} courses
          </p>
          {filtersActive && (
            <button
              type="button"
              onClick={clearFilters}
              className="press min-h-11 rounded-full px-2 text-xs font-semibold text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60"
            >
              Clear all filters
            </button>
          )}
        </div>
      </div>

      <MultiSelectToolbar
        selection={selection}
        noun="courses"
        total={courses.length}
        actions={[
          {
            label: "Duplicate",
            icon: <Copy aria-hidden />,
            onClick: () => {
              selectedCourses.forEach((c) => addCourse(duplicateCourse(c)));
              toast.success(`${selectedCourses.length} course(s) duplicated`);
              selection.exit();
            },
          },
          {
            label: "Export JSON",
            icon: <Download aria-hidden />,
            onClick: () => downloadSelectedJson("knowly-courses.json", "course", selectedCourses),
          },
          {
            label: "Delete",
            icon: <Trash2 aria-hidden />,
            destructive: true,
            onClick: () => setConfirmBulkDelete(true),
          },
        ]}
      />
      <ConfirmDialog
        open={confirmBulkDelete}
        onOpenChange={setConfirmBulkDelete}
        title={`Delete ${selection.count} course(s)?`}
        description="The selected courses and their progress will be removed from this device. This cannot be undone."
        confirmLabel="Delete"
        destructive
        onConfirm={() => {
          selectedCourses.forEach((c) => deleteCourse(c.id));
          toast.success(`${selectedCourses.length} course(s) deleted`);
          selection.exit();
        }}
      />
      {courses.length === 0 ? (
        <EmptyCourses
          hasCourses={state.courses.length > 0}
          onClear={filtersActive ? clearFilters : undefined}
        />
      ) : (
        <div
          className={cn(
            "stagger",
            view === "grid" ? "grid gap-5 md:grid-cols-2 xl:grid-cols-3" : "flex flex-col gap-3",
          )}
        >
          {courses.map((course) => (
            <div
              key={course.id}
              className={`relative h-full rounded-[calc(var(--radius)+2px)] ${selectionCardClass(selection, course.id)}`}
            >
              <SelectionOverlay selection={selection} id={course.id} label={course.title} />
              <SelectionCheckbox selection={selection} id={course.id} label={course.title} />
              <CourseCard course={course} view={view} />
            </div>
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

function CourseCard({ course, view }: { course: Course; view: LibraryView }) {
  const { state, updateCourse } = useKnowly();
  const progress = state.courseProgress[course.id];
  const stats = courseStats(course, progress);
  const next = nextLesson(course, progress);

  return (
    <div
      className={cn(
        "sticker-card group flex min-w-0 overflow-hidden",
        view === "grid" ? "flex-col" : "flex-col sm:flex-row",
      )}
    >
      <div
        className={cn("shrink-0", view === "grid" ? "h-2 w-full" : "h-2 w-full sm:h-auto sm:w-2")}
        style={{ background: course.color }}
        aria-hidden
      />
      <div className="flex min-w-0 flex-1 flex-col p-5 sm:p-6">
        <div className="flex items-start gap-3">
          <Link
            to="/courses/$courseId"
            params={{ courseId: course.id }}
            className="flex min-w-0 flex-1 items-start gap-3"
          >
            <span className="icon-tile size-12 shrink-0 border border-border text-2xl">
              {course.emoji || "📘"}
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <h2 className="truncate font-display text-[22px] font-bold leading-tight tracking-[-0.03em]">
                  <MathText text={course.title} />
                </h2>
                <ChevronRight className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5" />
              </div>
              <p className="mt-2 flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
                <span className="sticker-chip bg-surface-2 text-foreground">
                  <MathText text={course.subject} />
                </span>
                {course.level && <span>{course.level}</span>}
              </p>
            </div>
          </Link>
          <button
            type="button"
            aria-label={`Toggle favorite for ${course.title}`}
            aria-pressed={course.favorite ?? false}
            onClick={() => updateCourse(course.id, { favorite: !course.favorite })}
            className="press -mr-2 grid size-11 shrink-0 place-items-center rounded-full transition-colors hover:bg-surface-2"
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
          <p className="mt-4 line-clamp-2 text-sm leading-6 text-muted-foreground">
            <MathText text={course.description} />
          </p>
        )}

        <div className="mt-4 flex flex-wrap gap-1.5">
          <span className="chip">{course.modules.length} modules</span>
          <span className="chip">{stats.lessons} lessons</span>
          <span className="chip">{stats.questions} questions</span>
          {stats.assessments > 0 && <span className="chip">{stats.assessments} assessments</span>}
          {course.tags.slice(0, 3).map((t) => (
            <span key={t} className="sticker-chip bg-surface text-muted-foreground">
              #{t}
            </span>
          ))}
        </div>

        <div className="mt-6">
          <div className="mb-2 flex items-center justify-between text-xs">
            <span className="text-muted-foreground">
              {stats.completedLessons}/{stats.lessons} lessons complete
            </span>
            <span className="font-semibold">{stats.percent}%</span>
          </div>
          <ScaleProgress
            value={stats.percent}
            label={`${course.title} progress`}
            barStyle={{ background: course.color }}
          />
        </div>

        <div className="mt-5 flex items-center justify-between gap-2 border-t border-border pt-4 text-sm">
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
            <span className="chip shrink-0 border-primary/25 bg-primary/10 text-primary">
              {stats.due} due
            </span>
          )}
        </div>
      </div>
    </div>
  );
}

function EmptyCourses({ hasCourses, onClear }: { hasCourses: boolean; onClear?: () => void }) {
  return (
    <FancyEmpty
      icon={hasCourses ? <Search className="size-7" /> : <BookOpenCheck className="size-7" />}
      title={hasCourses ? "No courses match those filters" : "Your first course starts here"}
      action={
        hasCourses && onClear ? (
          <Button className="mt-2 press" variant="outline" onClick={onClear}>
            Clear search &amp; filters
          </Button>
        ) : undefined
      }
    >
      {hasCourses
        ? "Try a different search, subject, tag or label."
        : "Generate a full course from a topic or reference notes, add one your AI wrote, or build the structure by hand."}
      {!hasCourses && (
        <span className="mt-3 flex flex-wrap justify-center gap-2">
          <Button asChild>
            <Link to="/courses/forge">
              <Sparkles className="size-4" /> Generate a course
            </Link>
          </Button>
          <Button variant="outline" onClick={() => openImportPanel({ kind: "course" })}>
            <Layers className="size-4" /> Add a course file
          </Button>
        </span>
      )}
    </FancyEmpty>
  );
}
