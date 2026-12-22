import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  BookOpenCheck,
  CalendarClock,
  CheckCircle2,
  ChevronDown,
  Clock3,
  FileQuestion,
  GraduationCap,
  Layers,
  FileText,
  LayoutGrid,
  Library,
  List,
  Milestone,
  NotebookPen,
  Pencil,
  Play,
  Plus,
  Printer,
  Target,
  Trash2,
  Trophy,
} from "lucide-react";
import { Collapsible } from "@astryxdesign/core/Collapsible";
import { SegmentedControl, SegmentedControlItem } from "@astryxdesign/core/SegmentedControl";
import { Progress } from "@/components/ui/progress";
import { toast } from "sonner";
import { AppPage } from "@/components/app-page";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { ShareButton } from "@/components/share/share-button";
import { SendToChatButton } from "@/components/share/send-to-chat-dialog";
import { PopoutButton } from "@/components/popout-button";
import { MathText } from "@/components/math/math-text";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  courseStats,
  decksForCourse,
  lessonProgress,
  lessonStats,
  nextLesson,
} from "@/lib/courses";
import { createId } from "@/lib/id";
import { requestCheatSheetPrompt } from "@/lib/cheat-sheet-prefill";
import { requestExamPrompt } from "@/lib/exam-prefill";
import { buildCourseShareSnapshot } from "@/lib/share-content";
import { useKnowly } from "@/store/knowly";
import { cn } from "@/lib/utils";
import { RightRailToggle, useRightRail } from "@/components/right-rail";
import type { CourseLesson, Deck } from "@/lib/types";

export const Route = createFileRoute("/_authenticated/courses/$courseId/")({
  head: () => ({ meta: [{ title: "Course — Lessons, Progress & Assessments | Knowly" }] }),
  component: CourseOverviewRoute,
});

function CourseOverviewRoute() {
  const { courseId } = Route.useParams();
  return <CourseOverviewPage key={courseId} />;
}

function CourseOverviewPage() {
  const { courseId } = Route.useParams();
  const { state, deleteCourse, updateCourse, addDeck } = useKnowly();
  const navigate = useNavigate();
  const [deleteOpen, setDeleteOpen] = useState(false);
  const rightRail = useRightRail("knowly.course-rail.v1");
  const [deckToLink, setDeckToLink] = useState("");
  const [openModules, setOpenModules] = useState<Record<string, boolean>>({});
  // Lesson path (21st Lesson Path 43995, reimplemented) with a mandatory
  // list fallback: the toggle is always offered, and Potato Mode forces
  // the plain list (static, no winding offsets).
  const [curriculumView, setCurriculumView] = useState<"path" | "list">("path");
  const potatoMode = state.settings.potatoMode;
  const effectiveView = potatoMode ? "list" : curriculumView;

  const course = state.courses.find((item) => item.id === courseId);
  const progress = course ? state.courseProgress[course.id] : undefined;
  const stats = useMemo(() => (course ? courseStats(course, progress) : null), [course, progress]);
  const next = useMemo(() => (course ? nextLesson(course, progress) : null), [course, progress]);
  const linkedDecks = useMemo(
    () => (course ? decksForCourse(course, state.decks) : []),
    [course, state.decks],
  );

  if (!course || !stats) {
    return (
      <AppPage>
        <div className="empty-state mx-auto max-w-lg">
          <span className="icon-tile size-14 bg-primary/10 text-primary">
            <BookOpenCheck className="size-6" aria-hidden />
          </span>
          <h1 className="font-display text-xl font-semibold text-foreground">Course not found</h1>
          <Button asChild className="mt-2 press">
            <Link to="/courses">Back to courses</Link>
          </Button>
        </div>
      </AppPage>
    );
  }

  const firstLesson = course.modules.find((module) => module.lessons.length)?.lessons[0];
  const continueLesson = next?.lesson ?? firstLesson;
  const continueModule = next?.module ?? course.modules.find((module) => module.lessons.length);
  const featuredAssessment = course.finalExam ?? course.modules.find((module) => module.quiz)?.quiz;

  const createDeckFromLesson = (lesson: CourseLesson) => {
    const now = Date.now();
    const deck: Deck = {
      id: createId(),
      title: `${lesson.title} — Course Practice`,
      subject: course.subject,
      description: lesson.summary ?? `Practice deck copied from ${course.title}.`,
      color: course.color,
      tags: [...course.tags, "course-practice"],
      createdAt: now,
      favorite: false,
      questions: lesson.questions.map((question) => ({ ...question, id: createId() })),
      masteredIds: [],
      bookmarks: [],
      notes: {},
    };
    addDeck(deck);
    updateCourse(course.id, {
      linkedDeckIds: Array.from(new Set([...course.linkedDeckIds, deck.id])),
    });
    toast.success("Practice deck created", { description: lesson.title });
    navigate({ to: "/decks/$deckId", params: { deckId: deck.id } });
  };

  const linkDeck = () => {
    if (!deckToLink || course.linkedDeckIds.includes(deckToLink)) return;
    updateCourse(course.id, { linkedDeckIds: [...course.linkedDeckIds, deckToLink] });
    toast.success("Deck linked to course");
    setDeckToLink("");
  };

  return (
    <AppPage>
      <div className="reader-root mx-auto w-full max-w-[1720px]">
        <section className="panel anim-fade-up overflow-hidden">
          <div className="h-1.5 w-full" style={{ background: course.color }} aria-hidden />
          <div className="p-6 sm:p-8">
            {/* Header (lesson-reader pattern): the title column keeps a
              flex-1 basis so the action group wraps BELOW the title when
              space is limited instead of collapsing the title column. */}
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="min-w-0 flex-1 basis-72">
                <Link
                  to="/courses"
                  className="press inline-flex min-h-11 items-center gap-1.5 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground"
                >
                  <ArrowLeft className="size-3.5" /> All courses
                </Link>
                <div className="mt-2 flex items-start gap-4 sm:gap-5">
                  <span
                    className="icon-tile size-16 shrink-0 border border-border bg-surface-2 text-4xl shadow-sheet sm:size-20"
                    style={{
                      boxShadow: `0 18px 45px -22px color-mix(in oklab, ${course.color} 75%, transparent)`,
                    }}
                  >
                    {course.emoji || "📘"}
                  </span>
                  <div className="min-w-0">
                    <div className="eyebrow flex flex-wrap items-center gap-2">
                      <span>
                        <MathText text={course.subject} />
                      </span>
                      {course.level && (
                        <>
                          <span aria-hidden>·</span>
                          <span>{course.level}</span>
                        </>
                      )}
                    </div>
                    <h1 className="mt-3 max-w-3xl font-display text-4xl font-bold leading-[1.05] tracking-[-0.03em] sm:text-5xl">
                      <MathText text={course.title} />
                    </h1>
                    {course.description && (
                      <p className="mt-4 max-w-[65ch] text-[15px] leading-7 text-muted-foreground">
                        <MathText text={course.description} />
                      </p>
                    )}
                  </div>
                </div>
              </div>
              <div className="flex flex-wrap items-center justify-end gap-2">
                <ShareButton
                  resourceType="course"
                  resourceId={course.id}
                  title={course.title}
                  payload={buildCourseShareSnapshot(
                    course,
                    state.settings.documentTheme ?? "classic",
                  )}
                />
                <SendToChatButton
                  resourceType="course"
                  resourceId={course.id}
                  title={course.title}
                  payload={buildCourseShareSnapshot(
                    course,
                    state.settings.documentTheme ?? "classic",
                  )}
                />
                <PopoutButton />
                <Button asChild variant="ghost" size="sm">
                  <Link to="/courses/$courseId/print" params={{ courseId: course.id }}>
                    <Printer className="size-3.5" /> Print course
                  </Link>
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    requestCheatSheetPrompt({ sourceType: "course", sourceId: course.id });
                    navigate({ to: "/cheat-sheets/forge" });
                  }}
                >
                  <LayoutGrid className="size-3.5" /> Cheat sheet
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    requestExamPrompt({ sourceType: "course", sourceId: course.id });
                    navigate({ to: "/exams/forge" });
                  }}
                >
                  <FileText className="size-3.5" /> Exam
                </Button>
                <Button asChild variant="ghost" size="sm">
                  <Link to="/courses/$courseId/edit" params={{ courseId: course.id }}>
                    <Pencil className="size-3.5" /> Edit
                  </Link>
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label="Delete course"
                  onClick={() => setDeleteOpen(true)}
                >
                  <Trash2 className="size-4" />
                </Button>
              </div>
            </div>

            <div className="mt-8 flex flex-wrap gap-2.5">
              {continueLesson && continueModule && (
                <Button asChild size="lg" className="press">
                  <Link
                    to="/courses/$courseId/lessons/$lessonId"
                    params={{ courseId: course.id, lessonId: continueLesson.id }}
                  >
                    <Play className="size-4 fill-current" />
                    {next ? "Continue learning" : "Review lessons"}
                  </Link>
                </Button>
              )}
              {featuredAssessment && (
                <Button asChild size="lg" variant="outline" className="press">
                  <Link
                    to="/courses/$courseId/quiz"
                    params={{ courseId: course.id }}
                    search={{ assessment: featuredAssessment.id }}
                  >
                    <FileQuestion className="size-4" />
                    {featuredAssessment === course.finalExam ? "Final exam" : "Module quiz"}
                  </Link>
                </Button>
              )}
            </div>

            <div className="mt-6 flex flex-wrap items-center gap-2">
              <span className="chip">
                <Layers className="size-3.5" /> {course.modules.length} modules
              </span>
              <span className="chip">
                <BookOpenCheck className="size-3.5" /> {stats.lessons} lessons
              </span>
              <span className="chip">
                <FileQuestion className="size-3.5" /> {stats.questions} questions
              </span>
              {course.estimatedMinutes ? (
                <span className="chip">
                  <Clock3 className="size-3.5" /> {course.estimatedMinutes} min
                </span>
              ) : null}
            </div>

            <div className="panel-quiet mt-8 p-5">
              <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-xs">
                <span className="kpi-label">Your progress</span>
                <span className="font-display text-lg font-semibold tabular-nums">
                  {stats.completedLessons} of {stats.lessons} lessons · {stats.percent}%
                </span>
              </div>
              <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-surface-hover">
                <div
                  className="h-full w-full origin-left rounded-full transition-transform duration-(--motion-entrance) ease-(--ease-out-paper)"
                  style={{ transform: `scaleX(${stats.percent / 100})`, background: course.color }}
                />
              </div>
              <p className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-sm text-muted-foreground">
                <span>
                  Due now: <span className="font-medium text-foreground">{stats.due}</span>
                </span>
                <span>
                  <span className="font-medium text-foreground">{stats.questions}</span> questions
                </span>
                <span>
                  Assessments passed:{" "}
                  <span className="font-medium text-foreground">
                    {stats.passedAssessments}/{stats.assessments}
                  </span>
                </span>
                {next && (
                  <span>
                    Next: <MathText text={next.lesson.title} />
                  </span>
                )}
              </p>
            </div>
          </div>
        </section>

        <div className="mt-10">
          <div className="mb-3 flex justify-end">
            <RightRailToggle
              open={rightRail.open}
              onToggle={rightRail.toggle}
              label="course side panel"
              controlsId="course-right-rail"
            />
          </div>
          <div className={cn("grid gap-6", rightRail.open && "xl:grid-cols-[minmax(0,1fr)_320px]")}>
            <section className="min-w-0">
              <div className="mb-4 flex flex-wrap items-end justify-between gap-2">
                <div>
                  <p className="eyebrow mb-2">Course contents</p>
                  <h2 className="font-display text-2xl font-semibold tracking-tight">Curriculum</h2>
                  <p className="mt-1.5 text-sm leading-6 text-muted-foreground">
                    Work through each module, then check your understanding.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <span className="chip">
                    {stats.completedLessons}/{stats.lessons} complete
                  </span>
                  <SegmentedControl
                    value={effectiveView}
                    onChange={(next) => setCurriculumView(next as "path" | "list")}
                    label="Curriculum view"
                    size="sm"
                  >
                    <SegmentedControlItem
                      value="path"
                      label="Path"
                      isDisabled={potatoMode}
                      icon={<Milestone className="size-4" aria-hidden />}
                    />
                    <SegmentedControlItem
                      value="list"
                      label="List"
                      icon={<List className="size-4" aria-hidden />}
                    />
                  </SegmentedControl>
                  {potatoMode && (
                    <span className="text-xs text-muted-foreground">
                      List view while Potato Mode is on.
                    </span>
                  )}
                </div>
              </div>

              <div className="space-y-6">
                {course.modules.map((module, moduleIndex) => {
                  const moduleDone = module.lessons.filter(
                    (lesson) => lessonProgress(progress, lesson.id).status === "completed",
                  ).length;
                  const modulePercent = module.lessons.length
                    ? Math.round((moduleDone / module.lessons.length) * 100)
                    : 0;
                  const moduleActive = next?.module.id === module.id;
                  const open =
                    openModules[module.id] ?? (moduleIndex === 0 || Boolean(moduleActive));

                  return (
                    <div
                      key={module.id}
                      id={`module-${module.id}`}
                      className="panel scroll-mt-24 p-4 sm:p-5"
                    >
                      <Collapsible
                        isOpen={open}
                        onOpenChange={(next) =>
                          setOpenModules((current) => ({ ...current, [module.id]: next }))
                        }
                        trigger={
                          <span className="flex min-h-11 w-full items-center gap-3.5 px-2 py-2 text-left">
                            <span
                              className="icon-tile size-11 shrink-0 -rotate-2 border border-border font-mono text-sm font-semibold shadow-sheet"
                              style={{
                                background: `color-mix(in oklab, ${course.color} 12%, transparent)`,
                                color: course.color,
                              }}
                            >
                              {String(moduleIndex + 1).padStart(2, "0")}
                            </span>
                            <span className="min-w-0 flex-1">
                              <span className="flex flex-wrap items-center gap-2">
                                <span className="font-display text-lg font-semibold tracking-tight">
                                  <MathText text={module.title} />
                                </span>
                                {moduleActive && (
                                  <span className="chip border-primary/25 bg-primary/10 text-primary">
                                    Up next
                                  </span>
                                )}
                              </span>
                              <span className="mt-1 block text-sm text-muted-foreground">
                                {module.lessons.length} lessons
                                {module.quiz ? " · module quiz" : ""} · {moduleDone} complete
                              </span>
                              <span className="mt-2 flex max-w-xs items-center gap-2">
                                <Progress
                                  className="flex-1"
                                  value={modulePercent}
                                  aria-label={`${module.title} progress`}
                                />
                                <span className="w-8 text-right text-xs tabular-nums text-muted-foreground">
                                  {modulePercent}%
                                </span>
                              </span>
                            </span>
                          </span>
                        }
                      >
                        {effectiveView === "path" ? (
                          /* Winding lesson path: nodes alternate off a dashed
                           centre trail. Status comes from real progress —
                           nothing is locked, every node stays a link. */
                          <ol
                            className="dot-grid-soft relative mx-auto mt-3 max-w-xl rounded-3xl border border-border bg-surface-2/40 px-3 py-6"
                            aria-label={`${module.title} lesson path`}
                          >
                            <span
                              aria-hidden
                              className="absolute bottom-10 left-1/2 top-10 -translate-x-1/2 border-l-2 border-dashed border-primary/30"
                            />
                            {module.lessons.map((lesson, lessonIndex) => {
                              const lessonState = lessonProgress(progress, lesson.id);
                              const lessonStat = lessonStats(progress, lesson);
                              const complete = lessonState.status === "completed";
                              const inProgress = lessonState.status === "in-progress";
                              const isNext = next?.lesson.id === lesson.id;
                              const offset = [
                                "translate-x-0",
                                "translate-x-9 sm:translate-x-16",
                                "translate-x-14 sm:translate-x-24",
                                "translate-x-9 sm:translate-x-16",
                                "translate-x-0",
                                "-translate-x-9 sm:-translate-x-16",
                                "-translate-x-14 sm:-translate-x-24",
                                "-translate-x-9 sm:-translate-x-16",
                              ][lessonIndex % 8];
                              const statusLabel = complete
                                ? "Completed"
                                : isNext
                                  ? "Up next"
                                  : inProgress
                                    ? "In progress"
                                    : "Not started";
                              return (
                                <li
                                  key={lesson.id}
                                  className={cn("relative flex flex-col items-center py-3", offset)}
                                >
                                  <Link
                                    to="/courses/$courseId/lessons/$lessonId"
                                    params={{ courseId: course.id, lessonId: lesson.id }}
                                    aria-label={`${lesson.title} — ${statusLabel}`}
                                    aria-current={isNext ? "step" : undefined}
                                    className="press group flex flex-col items-center gap-2.5 rounded-3xl"
                                  >
                                    <span
                                      className={cn(
                                        "grid size-16 place-items-center rounded-full border-2 font-display text-lg font-bold shadow-lift transition-paper group-hover:-translate-y-0.5",
                                        complete
                                          ? "border-success bg-success text-success-foreground"
                                          : isNext
                                            ? "border-primary bg-primary text-primary-foreground ring-8 ring-primary/15"
                                            : inProgress
                                              ? "border-accent bg-accent/15 text-accent"
                                              : "border-border bg-surface text-muted-foreground",
                                      )}
                                    >
                                      {complete ? (
                                        <CheckCircle2 className="size-7" aria-hidden />
                                      ) : isNext ? (
                                        <Play className="size-6 fill-current" aria-hidden />
                                      ) : (
                                        lessonIndex + 1
                                      )}
                                    </span>
                                    <span
                                      className={cn(
                                        "w-44 max-w-[11rem] rounded-2xl border bg-surface px-3 py-2 text-center shadow-sheet transition-paper group-hover:border-primary/40 sm:w-52 sm:max-w-[13rem]",
                                        isNext ? "border-primary/40" : "border-border",
                                      )}
                                    >
                                      <span className="block text-sm font-semibold leading-5">
                                        <MathText text={lesson.title} />
                                      </span>
                                      <span className="mt-1 block font-mono text-xs tabular-nums text-muted-foreground">
                                        {statusLabel} · {lesson.questions.length} checkpoints
                                        {lessonStat.due > 0 ? ` · ${lessonStat.due} due` : ""}
                                        {lesson.estimatedMinutes
                                          ? ` · ${lesson.estimatedMinutes} min`
                                          : ""}
                                      </span>
                                      {isNext && (
                                        <span className="mt-1.5 inline-block rounded-full bg-primary px-2.5 py-0.5 text-xs font-bold text-primary-foreground">
                                          {inProgress ? "Continue" : "Start"}
                                        </span>
                                      )}
                                    </span>
                                  </Link>
                                  <Button
                                    size="icon"
                                    variant="ghost"
                                    className="hit-44 mt-1 size-8 rounded-full text-muted-foreground"
                                    aria-label={`Create practice deck from ${lesson.title}`}
                                    title="Create practice deck"
                                    onClick={() => createDeckFromLesson(lesson)}
                                    disabled={!lesson.questions.length}
                                  >
                                    <Library className="size-4" aria-hidden />
                                  </Button>
                                </li>
                              );
                            })}
                            {module.quiz && module.quiz.questions.length > 0 && (
                              <li className="relative flex flex-col items-center py-3">
                                <Link
                                  to="/courses/$courseId/quiz"
                                  params={{ courseId: course.id }}
                                  search={{ assessment: module.quiz.id }}
                                  aria-label={`${module.quiz.title} — module quiz`}
                                  className="press group flex flex-col items-center gap-3 rounded-3xl"
                                >
                                  <span className="grid size-14 rotate-45 place-items-center rounded-2xl border-2 border-accent bg-accent text-accent-foreground shadow-lift transition-paper group-hover:-translate-y-0.5">
                                    <FileQuestion className="size-6 -rotate-45" aria-hidden />
                                  </span>
                                  <span className="w-44 max-w-[11rem] rounded-2xl border border-accent/40 bg-surface px-3 py-2 text-center shadow-sheet sm:w-52 sm:max-w-[13rem]">
                                    <span className="block text-sm font-semibold leading-5">
                                      {module.quiz.title}
                                    </span>
                                    <span className="mt-1 block font-mono text-xs tabular-nums text-muted-foreground">
                                      Module quiz · {module.quiz.questions.length} questions · pass
                                      at {module.quiz.passingScore}%
                                    </span>
                                  </span>
                                </Link>
                              </li>
                            )}
                          </ol>
                        ) : (
                          <div className="mt-3 space-y-1">
                            {module.lessons.map((lesson, lessonIndex) => {
                              const lessonState = lessonProgress(progress, lesson.id);
                              const lessonStat = lessonStats(progress, lesson);
                              const complete = lessonState.status === "completed";
                              const isNext = next?.lesson.id === lesson.id;
                              return (
                                <div
                                  key={lesson.id}
                                  className={cn(
                                    "group flex flex-wrap items-center gap-3 rounded-2xl border border-transparent px-3 py-3 transition-paper hover:border-border hover:bg-surface-2 hover:shadow-sheet",
                                    isNext && "bg-primary/5 ring-1 ring-primary/15",
                                  )}
                                >
                                  <span
                                    className={cn(
                                      "grid size-8 shrink-0 place-items-center rounded-full text-xs font-semibold ring-1",
                                      complete
                                        ? "bg-success/10 text-success ring-success/20"
                                        : isNext
                                          ? "bg-primary/10 text-primary ring-primary/20"
                                          : "bg-surface-2 text-muted-foreground ring-border",
                                    )}
                                  >
                                    {complete ? (
                                      <CheckCircle2 className="size-4" />
                                    ) : (
                                      lessonIndex + 1
                                    )}
                                  </span>
                                  <Link
                                    to="/courses/$courseId/lessons/$lessonId"
                                    params={{ courseId: course.id, lessonId: lesson.id }}
                                    className="min-w-0 flex-1 basis-52"
                                  >
                                    <span className="flex flex-wrap items-center gap-2">
                                      <span
                                        className={cn(
                                          "text-sm font-medium transition-colors group-hover:text-primary",
                                          complete && "text-muted-foreground",
                                        )}
                                      >
                                        <MathText text={lesson.title} />
                                      </span>
                                      {isNext && (
                                        <span className="rounded-full bg-primary/10 px-1.5 py-0.5 text-xs font-semibold text-primary">
                                          Next
                                        </span>
                                      )}
                                    </span>
                                    <span className="mt-0.5 block text-sm text-muted-foreground">
                                      {lesson.questions.length} checkpoints
                                      {lessonStat.due > 0 ? ` · ${lessonStat.due} due` : ""}
                                      {lesson.estimatedMinutes
                                        ? ` · ${lesson.estimatedMinutes} min`
                                        : ""}
                                    </span>
                                  </Link>
                                  <div className="flex shrink-0 items-center gap-1">
                                    <Button asChild size="sm" variant="outline">
                                      <Link
                                        to="/courses/$courseId/lessons/$lessonId"
                                        params={{ courseId: course.id, lessonId: lesson.id }}
                                      >
                                        {complete ? "Review" : "Open"}
                                        <ArrowRight className="size-3.5" />
                                      </Link>
                                    </Button>
                                    <Button
                                      size="icon"
                                      variant="ghost"
                                      aria-label="Create practice deck from lesson"
                                      title="Create practice deck"
                                      onClick={() => createDeckFromLesson(lesson)}
                                      disabled={!lesson.questions.length}
                                    >
                                      <Library className="size-4" />
                                    </Button>
                                  </div>
                                </div>
                              );
                            })}

                            {module.quiz && module.quiz.questions.length > 0 && (
                              <div className="panel-quiet mt-3 flex flex-wrap items-center justify-between gap-3 p-4">
                                <div className="flex min-w-0 items-center gap-3">
                                  <span className="icon-tile size-10 shrink-0 rounded-full bg-primary/10 text-primary">
                                    <FileQuestion className="size-4" />
                                  </span>
                                  <div className="min-w-0">
                                    <p className="truncate text-sm font-medium">
                                      {module.quiz.title}
                                    </p>
                                    <p className="text-xs text-muted-foreground">
                                      {module.quiz.questions.length} questions · pass at{" "}
                                      {module.quiz.passingScore}%
                                    </p>
                                  </div>
                                </div>
                                <Button asChild size="sm" variant="outline">
                                  <Link
                                    to="/courses/$courseId/quiz"
                                    params={{ courseId: course.id }}
                                    search={{ assessment: module.quiz.id }}
                                  >
                                    Take quiz <ArrowRight className="size-3.5" />
                                  </Link>
                                </Button>
                              </div>
                            )}
                          </div>
                        )}
                      </Collapsible>
                    </div>
                  );
                })}
              </div>

              {course.finalExam && course.finalExam.questions.length > 0 && (
                <div className="panel mt-6 bg-primary/5 p-5 sm:p-6">
                  <div className="flex flex-wrap items-center justify-between gap-4">
                    <div className="flex min-w-0 items-center gap-3">
                      <span className="icon-tile size-12 shrink-0 bg-primary/10 text-primary">
                        <GraduationCap className="size-5" />
                      </span>
                      <div className="min-w-0">
                        <p className="eyebrow text-primary">Final assessment</p>
                        <h2 className="mt-0.5 truncate font-display text-lg font-semibold">
                          {course.finalExam.title}
                        </h2>
                        <p className="mt-0.5 text-xs text-muted-foreground">
                          {course.finalExam.questions.length} questions · pass at{" "}
                          {course.finalExam.passingScore}%
                          {course.finalExam.timeLimitMinutes
                            ? ` · ${course.finalExam.timeLimitMinutes} min`
                            : ""}
                        </p>
                      </div>
                    </div>
                    <Button asChild>
                      <Link
                        to="/courses/$courseId/quiz"
                        params={{ courseId: course.id }}
                        search={{ assessment: course.finalExam.id }}
                      >
                        <Play className="size-4" /> Start final
                      </Link>
                    </Button>
                  </div>
                </div>
              )}
            </section>

            {rightRail.open && (
              <aside id="course-right-rail" aria-label="Course side panel" className="space-y-5">
                {course.objectives.length > 0 && (
                  <section className="panel p-5 sm:p-6">
                    <div className="flex items-center gap-2.5">
                      <span className="icon-tile size-9 bg-primary/10 text-primary">
                        <Target className="size-4" aria-hidden />
                      </span>
                      <h2 className="font-display text-base font-semibold">What you'll learn</h2>
                    </div>
                    <ul className="mt-4 space-y-2.5 pl-1.5 text-sm leading-6 text-muted-foreground">
                      {course.objectives.map((objective) => (
                        <li key={objective} className="flex gap-2.5">
                          <CheckCircle2 className="mt-1.5 size-3.5 shrink-0 text-success" />
                          <span className="min-w-0">
                            <MathText text={objective} />
                          </span>
                        </li>
                      ))}
                    </ul>
                  </section>
                )}

                <section className="panel p-5 sm:p-6">
                  <div className="flex items-center gap-2.5">
                    <span className="icon-tile size-9 bg-primary/10 text-primary">
                      <Trophy className="size-4" aria-hidden />
                    </span>
                    <h2 className="font-display text-base font-semibold">Course details</h2>
                  </div>
                  <dl className="mt-4 space-y-2.5 text-sm">
                    <DetailRow label="Modules" value={course.modules.length} />
                    <DetailRow label="Lessons" value={stats.lessons} />
                    <DetailRow label="Questions" value={stats.questions} />
                    <DetailRow
                      label="Estimated time"
                      value={course.estimatedMinutes ? `${course.estimatedMinutes} min` : "—"}
                    />
                    <DetailRow
                      label="Last studied"
                      value={
                        stats.lastStudiedAt
                          ? new Date(stats.lastStudiedAt).toLocaleDateString()
                          : "Not yet"
                      }
                    />
                  </dl>
                  {course.tags.length > 0 && (
                    <div className="mt-4 flex flex-wrap gap-1.5">
                      {course.tags.map((tag) => (
                        <span key={tag} className="chip">
                          <MathText text={tag} />
                        </span>
                      ))}
                    </div>
                  )}
                </section>

                <section className="panel p-5 sm:p-6">
                  <div className="flex items-center gap-2.5">
                    <span className="icon-tile size-9 bg-primary/10 text-primary">
                      <NotebookPen className="size-4" aria-hidden />
                    </span>
                    <h2 className="font-display text-base font-semibold">Linked practice</h2>
                  </div>
                  <p className="mt-1 text-xs leading-5 text-muted-foreground">
                    Decks are optional. Course progress and review stay independent.
                  </p>
                  <div className="mt-4">
                    {linkedDecks.map((deck) => (
                      <Link
                        key={deck.id}
                        to="/decks/$deckId"
                        params={{ deckId: deck.id }}
                        className="flex items-center justify-between gap-2 border-b border-border/70 py-2.5 text-sm transition-colors last:border-b-0 hover:text-primary"
                      >
                        <span className="truncate">{deck.title}</span>
                        <span className="shrink-0 text-xs text-muted-foreground">
                          {deck.questions.length} cards
                        </span>
                      </Link>
                    ))}
                    {!linkedDecks.length && (
                      <p className="py-2.5 text-xs text-muted-foreground">No decks linked yet.</p>
                    )}
                  </div>
                  {state.decks.length > 0 && (
                    <div className="mt-4 flex gap-2">
                      <Select value={deckToLink} onValueChange={setDeckToLink}>
                        <SelectTrigger className="min-w-0 flex-1">
                          <SelectValue placeholder="Choose a deck" />
                        </SelectTrigger>
                        <SelectContent>
                          {state.decks
                            .filter((deck) => !course.linkedDeckIds.includes(deck.id))
                            .map((deck) => (
                              <SelectItem key={deck.id} value={deck.id}>
                                {deck.title}
                              </SelectItem>
                            ))}
                        </SelectContent>
                      </Select>
                      <Button
                        variant="outline"
                        size="icon"
                        onClick={linkDeck}
                        disabled={!deckToLink}
                        aria-label="Link deck"
                      >
                        <Plus className="size-4" />
                      </Button>
                    </div>
                  )}
                </section>

                <section className="panel bg-primary/5 p-5 sm:p-6">
                  <div className="flex items-center gap-2 text-sm font-semibold">
                    <CalendarClock className="size-4 text-primary" /> Study rhythm
                  </div>
                  <p className="mt-2 text-xs leading-5 text-muted-foreground">
                    {stats.due > 0
                      ? `${stats.due} checkpoint${stats.due === 1 ? "" : "s"} are ready for review right now.`
                      : "You're caught up on checkpoint reviews. Open the next lesson to keep momentum."}
                  </p>
                  <Button asChild variant="outline" size="sm" className="mt-3 w-full">
                    <Link to="/review">
                      <ArrowRight className="size-3.5" /> Open daily review
                    </Link>
                  </Button>
                </section>
              </aside>
            )}
          </div>
        </div>
      </div>

      <ConfirmDialog
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        title="Delete this course?"
        description="Course content and progress will be removed. Linked decks stay in your library."
        confirmLabel="Delete course"
        destructive
        onConfirm={() => {
          deleteCourse(course.id);
          toast.success("Course deleted");
          navigate({ to: "/courses" });
        }}
      />
    </AppPage>
  );
}

function DetailRow({ label, value }: { label: string; value: number | string }) {
  return (
    <div className="flex justify-between gap-3 border-b border-border/70 pb-2.5 last:border-b-0 last:pb-0">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="font-semibold tabular-nums">{value}</dd>
    </div>
  );
}
