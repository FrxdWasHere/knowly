import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { ModuleMarkdownText } from "@/components/module-markdown-lazy";
import { ContentBlockView } from "@/components/blocks/content-block-view";
import { isContentBlockType } from "@/lib/content-blocks";
import { DocumentThemePicker } from "@/components/reading/document-theme-picker";
import { PopoutButton } from "@/components/popout-button";
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  BookOpenCheck,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ClipboardCheck,
  Clock3,
  Info,
  Lightbulb,
  List,
  NotebookPen,
  Pencil,
  RotateCcw,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { AppPage } from "@/components/app-page";
import { ShareButton } from "@/components/share/share-button";
import { SendToChatButton } from "@/components/share/send-to-chat-dialog";
import { buildLessonShareSnapshot } from "@/lib/share-content";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import {
  InteractiveQuestion,
  isInteractiveComplete,
} from "@/components/questions/interactive-question";
import { checkAnswer, questionFeedbackExplanation, TYPE_LABELS } from "@/lib/answers";
import { displayAnswer, isInteractive } from "@/lib/interactive";
import { shuffleInteractiveDisplay } from "@/lib/question-display";
import { isSelfMarkedQuestionType } from "@/lib/defaults";
import {
  READ_COMPLETE_THRESHOLD,
  SHORT_CONTENT_DWELL_MS,
  allLessons,
  bucketReadFraction,
  contentFitsViewport,
  courseStats,
  findLesson,
  lessonProgress,
  readFractionForScroll,
} from "@/lib/courses";
import { createId } from "@/lib/id";
import { computeHeadingFractions, extractModuleHeadings } from "@/lib/module-headings";
import { OutlineList } from "@/components/reading-outline";
import { RightRailToggle, useRightRail } from "@/components/right-rail";
import { emptyPage, NOTE_COLORS } from "@/lib/notes/types";
import { listNotebooks, putNotebook, putPage } from "@/lib/notes/db";
import { useKnowly } from "@/store/knowly";
import { MathKeypad, MathText } from "@/components/math/math-text";
import type { CourseBlock, Question } from "@/lib/types";
import type { NotebookMeta } from "@/lib/notes/types";
import { cn } from "@/lib/utils";
import { documentThemeStyle, getDocumentThemeDesign } from "@/lib/document-themes";
import { useAppliedDark } from "@/hooks/use-applied-dark";
import { CheatSheetPointText } from "@/components/cheat-sheet/cheat-sheet-sheet";
import type { ExamTheme } from "@/lib/exam-print";
import type { ReadingHighlightAnchor } from "@/lib/reading-highlights";
import type { ReadingHighlight } from "@/lib/types";

export const Route = createFileRoute("/_authenticated/courses/$courseId/lessons/$lessonId")({
  head: () => ({ meta: [{ title: "Course Lesson — Read, Check & Take Notes | Knowly" }] }),
  component: CourseLessonRoute,
});

// Keyed by course + lesson: notes, scroll/auto-complete refs and
// outline state belong to one lesson only.
function CourseLessonRoute() {
  const { courseId, lessonId } = Route.useParams();
  return <CourseLessonPage key={`${courseId}:${lessonId}`} />;
}

function CourseLessonPage() {
  const { courseId, lessonId } = Route.useParams();
  const appDark = useAppliedDark();
  const {
    state,
    markCourseLesson,
    updateLessonReadFraction,
    updateCourseProgress,
    recordCourseQuestion,
    recordSession,
    setState,
    updateSettings,
  } = useKnowly();
  const navigate = useNavigate();
  const course = state.courses.find((item) => item.id === courseId);
  const found = course ? findLesson(course, lessonId) : null;
  const progress = course ? state.courseProgress[course.id] : undefined;
  const lessonState = found ? lessonProgress(progress, found.lesson.id) : undefined;
  const articleRef = useRef<HTMLElement | null>(null);
  // Latest lesson status, for the completion guard — refs update every
  // render, so the scroll handler and the button always see the truth even
  // when their closures are stale.
  const lessonStatusRef = useRef(lessonState?.status);
  lessonStatusRef.current = lessonState?.status;
  const xpEnabledRef = useRef(state.settings.xpEnabled);
  xpEnabledRef.current = state.settings.xpEnabled;
  // Lessons XP was already awarded for in this mount. Set synchronously
  // when awarding, so a button click landing in the same commit cycle as an
  // auto-complete cannot double-award.
  const xpAwardedLessonRef = useRef<string | null>(null);
  // Auto-complete fires at most once per lesson, and only after a real
  // scroll — merely opening a short lesson must never award XP.
  const autoCompletedRef = useRef<string | null>(null);
  const scrolledRef = useRef(false);
  const dwellTimerRef = useRef<number | null>(null);
  const [notes, setNotes] = useState(lessonState?.notes ?? "");
  const [notebook, setNotebook] = useState<NotebookMeta | null>(null);
  const [creatingNotebook, setCreatingNotebook] = useState(false);
  const documentTheme = state.settings.documentTheme ?? "classic";
  const [contentsOpen, setContentsOpen] = useState(false);
  const rightRail = useRightRail("knowly.course-lesson-rail.v1");
  // Outline (ported from the module reader): headings extracted from the
  // lesson's markdown blocks with the SAME per-block prefix the renderer
  // receives, so every outline id matches a rendered heading id exactly.
  // Only plain markdown blocks get a prefix — callout/example bodies
  // render without one, exactly like the module reader, so their headings
  // are neither extracted nor linked.
  const lessonHeadings = useMemo(
    () =>
      found
        ? found.lesson.blocks.flatMap((block) =>
            block.type === "markdown"
              ? extractModuleHeadings(
                  block.markdown ?? "",
                  `course-${courseId}-lesson-${lessonId}-block-${block.id}`,
                )
              : [],
          )
        : [],
    // found is a fresh object every render; the blocks array is the stable
    // store reference.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [found?.lesson.blocks, courseId, lessonId],
  );
  const lessonHeadingsRef = useRef(lessonHeadings);
  lessonHeadingsRef.current = lessonHeadings;
  const [activeHeadingId, setActiveHeadingId] = useState<string | null>(null);
  // Feature 134: per-section read fractions for the outline — id -> 0–1,
  // bucketed to 5% so the outline does not re-render on every pixel.
  const [headingFractions, setHeadingFractions] = useState<Record<string, number>>({});
  const headingFractionsRef = useRef<Record<string, number>>({});

  useEffect(() => {
    setNotes(lessonState?.notes ?? "");
  }, [lessonId, lessonState?.notes]);

  useEffect(() => {
    if (!found || !course) return;
    if (lessonProgress(progress, found.lesson.id).status === "not-started") {
      markCourseLesson(course.id, found.lesson.id, "in-progress");
    }
    // Only open a lesson once per lesson id.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [courseId, lessonId]);

  useEffect(() => {
    let cancelled = false;
    void listNotebooks().then((items) => {
      if (!cancelled) {
        setNotebook(items.find((item) => item.linkedLessonId === lessonId) ?? null);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [lessonId]);

  const flatLessons = useMemo(() => (course ? allLessons(course) : []), [course]);
  const currentIndex = flatLessons.findIndex((entry) => entry.lesson.id === lessonId);
  const previous = currentIndex > 0 ? flatLessons[currentIndex - 1] : null;
  const next = currentIndex >= 0 ? flatLessons[currentIndex + 1] : null;
  const completedLessons = flatLessons.filter(
    (entry) => lessonProgress(progress, entry.lesson.id).status === "completed",
  ).length;
  // courseStats percent counts in-progress reading as partial credit, so
  // this bar moves while the reader is still reading.
  const coursePercent = course ? courseStats(course, progress).percent : 0;

  /**
   * Complete this lesson. The +20 XP is awarded ONCE per lesson, ever:
   * - the persisted status blocks a second award after a reload or remount,
   * - xpAwardedLessonRef blocks a second award inside this mount (a button
   *   click landing in the same commit cycle as an auto-complete),
   * - auto-complete fires at most once per lesson (autoCompletedRef).
   * The button moves on to the next lesson; auto-complete stays put —
   * yanking the reader away the moment they reach the end would be worse
   * than the button.
   */
  const completeLesson = (source: "button" | "auto") => {
    // Lives before the early return (hooks cannot sit after it), so guard
    // here: it is only ever called when the lesson exists.
    if (!found || !course) return;
    const { lesson } = found;
    const alreadyComplete = lessonStatusRef.current === "completed";
    const alreadyAwarded = xpAwardedLessonRef.current === lesson.id;
    if (!alreadyComplete) {
      markCourseLesson(course.id, lesson.id, "completed");
    }
    if (!alreadyComplete && !alreadyAwarded && xpEnabledRef.current) {
      // Set synchronously, before the (async) state update, so a second
      // call in the same tick sees it.
      xpAwardedLessonRef.current = lesson.id;
      // Award XP without fabricating a fake answered session — xpOnly
      // grants the +20 XP and records no history, totals or streak
      // (report item #15).
      recordSession({
        mode: "study",
        deckIds: [],
        deckTitles: [`${course.title} · ${lesson.title}`],
        answered: 0,
        correct: 0,
        skipped: 0,
        durationMs: 0,
        xpEarned: 20,
        bestCombo: 0,
        masteredIds: {},
        conceptStats: {},
        xpOnly: true,
      });
    }
    if (!alreadyComplete) {
      toast.success("Lesson complete", { description: lesson.title });
    }
    if (source === "button") {
      if (next) {
        navigate({
          to: "/courses/$courseId/lessons/$lessonId",
          params: { courseId: course.id, lessonId: next.lesson.id },
        });
      } else {
        navigate({ to: "/courses/$courseId", params: { courseId: course.id } });
      }
    }
  };

  const finishLesson = () => completeLesson("button");

  // Reading progress: track scroll depth through the article, store the max
  // fraction reached (bucketed, so the store is not written per pixel), and
  // auto-complete once the reader reaches the end. A real scroll is
  // required first — except for a lesson shorter than the viewport, which
  // has no scrollbar and so can never scroll: once it has been fully
  // visible for SHORT_CONTENT_DWELL_MS it counts as read instead, so
  // merely opening it still never awards XP.
  useEffect(() => {
    if (!found || !course) return;
    autoCompletedRef.current = null;
    scrolledRef.current = false;
    const article = articleRef.current;
    if (!article) return;
    let raf = 0;
    const clearDwell = () => {
      if (dwellTimerRef.current !== null) {
        window.clearTimeout(dwellTimerRef.current);
        dwellTimerRef.current = null;
      }
    };
    const measure = () => {
      raf = 0;
      const rect = article.getBoundingClientRect();
      const top = rect.top + window.scrollY;
      const fraction = readFractionForScroll(window.scrollY + window.innerHeight, top, rect.height);
      updateLessonReadFraction(course.id, lessonId, bucketReadFraction(fraction));
      // Short lesson: no scrollbar, no scroll event — start the dwell
      // timer while the whole article fits in the viewport; a resize that
      // makes it taller again cancels it.
      if (contentFitsViewport(article.scrollHeight, window.innerHeight)) {
        if (dwellTimerRef.current === null && !scrolledRef.current) {
          dwellTimerRef.current = window.setTimeout(() => {
            dwellTimerRef.current = null;
            scrolledRef.current = true;
            schedule();
          }, SHORT_CONTENT_DWELL_MS);
        }
      } else {
        clearDwell();
      }
      if (
        fraction >= READ_COMPLETE_THRESHOLD &&
        scrolledRef.current &&
        autoCompletedRef.current !== lessonId
      ) {
        autoCompletedRef.current = lessonId;
        completeLesson("auto");
      }
      // Feature 134: per-section read fractions for the outline. A
      // section runs from its heading to the next heading (the last one
      // to the end of the article); the fractions are bucketed, and the
      // outline only re-renders when one actually changes.
      const viewportBottom = window.scrollY + window.innerHeight;
      const tops = lessonHeadingsRef.current.map((heading) => {
        const el = document.getElementById(heading.id);
        return el ? el.getBoundingClientRect().top + window.scrollY : null;
      });
      const articleBottom = rect.bottom + window.scrollY;
      const spans = lessonHeadingsRef.current.flatMap((heading, index) => {
        const top = tops[index];
        if (top === null) return [];
        const nextTop = tops.slice(index + 1).find((t): t is number => t !== null) ?? articleBottom;
        return [{ id: heading.id, top, height: Math.max(0, nextTop - top) }];
      });
      const nextFractions = computeHeadingFractions(viewportBottom, spans);
      if (JSON.stringify(nextFractions) !== JSON.stringify(headingFractionsRef.current)) {
        headingFractionsRef.current = nextFractions;
        setHeadingFractions(nextFractions);
      }
    };
    const schedule = () => {
      if (!raf) raf = requestAnimationFrame(measure);
    };
    const onScroll = () => {
      clearDwell();
      scrolledRef.current = true;
      schedule();
    };
    measure();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", schedule);
    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", schedule);
      clearDwell();
      if (raf) cancelAnimationFrame(raf);
    };
    // Only re-run per lesson; completeLesson reads the latest status and
    // settings via refs, so the stale closure is safe here.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [courseId, lessonId]);

  // Scroll-spy: highlight the outline entry for the heading nearest the top
  // of the viewport (objectives included). Same observer + margins as the
  // module reader, so the two views highlight identically.
  useEffect(() => {
    if (!found) return;
    const root = articleRef.current;
    if (!root) return;
    const targets = [
      ...(found.lesson.objectives.length > 0 ? [root.querySelector("#objectives")] : []),
      ...lessonHeadings.map((heading) => document.getElementById(heading.id)),
    ].filter((el): el is HTMLElement => el instanceof HTMLElement);
    if (targets.length === 0) return;
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) setActiveHeadingId(entry.target.id);
        }
      },
      { rootMargin: "-96px 0px -70% 0px" },
    );
    targets.forEach((target) => observer.observe(target));
    return () => observer.disconnect();
    // found is a fresh object every render; only its objectives count and
    // the headings list matter here.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lessonHeadings, found?.lesson.objectives.length]);

  if (!course || !found || !lessonState) {
    return (
      <AppPage>
        <div className="empty-state mx-auto max-w-lg">
          <span className="icon-tile size-14 bg-primary/10 text-primary">
            <BookOpenCheck className="size-6" aria-hidden />
          </span>
          <h1 className="font-display text-xl font-semibold text-foreground">Lesson not found</h1>
          <Button asChild className="mt-2 press">
            <Link to="/courses">Back to courses</Link>
          </Button>
        </div>
      </AppPage>
    );
  }

  const { module, lesson } = found;
  const showOutline = lesson.objectives.length > 0 || lessonHeadings.length > 0;
  const addHighlight = (locationId: string, anchor: ReadingHighlightAnchor) => {
    setState((current) => {
      const duplicate = current.readingHighlights.some(
        (item) =>
          item.documentType === "course" &&
          item.documentId === course.id &&
          item.locationId === locationId &&
          item.quote === anchor.quote &&
          item.prefix === anchor.prefix,
      );
      if (duplicate) return current;
      const highlight: ReadingHighlight = {
        documentType: "course",
        documentId: course.id,
        locationId,
        ...anchor,
        id: createId(),
        createdAt: Date.now(),
      };
      return { ...current, readingHighlights: [...current.readingHighlights, highlight] };
    });
  };
  const removeHighlight = (id: string) =>
    setState((current) => ({
      ...current,
      readingHighlights: current.readingHighlights.filter((item) => item.id !== id),
    }));
  const highlightsForBlock = (blockId: string) => {
    const locationId = `${lesson.id}:${blockId}`;
    return state.readingHighlights.filter(
      (item) =>
        item.documentType === "course" &&
        item.documentId === course.id &&
        item.locationId === locationId,
    );
  };
  const addBlockHighlight = (blockId: string, anchor: ReadingHighlightAnchor) =>
    addHighlight(`${lesson.id}:${blockId}`, anchor);
  const complete = lessonState.status === "completed";
  const checkpointQuestions = lesson.questions;

  const saveNotes = (value: string) => {
    setNotes(value);
    updateCourseProgress(course.id, (current) => ({
      ...current,
      lessons: {
        ...current.lessons,
        [lesson.id]: {
          ...(current.lessons[lesson.id] ?? { status: "in-progress", srs: {}, bookmarks: [] }),
          notes: value,
          openedAt: current.lessons[lesson.id]?.openedAt ?? Date.now(),
        },
      },
    }));
  };

  const createNotebook = async () => {
    setCreatingNotebook(true);
    try {
      const now = Date.now();
      const notebookId = createId();
      const page = emptyPage(notebookId, "cornell", 794, 1123);
      const meta: NotebookMeta = {
        id: notebookId,
        title: lesson.title,
        subject: course.subject,
        color: NOTE_COLORS[Math.floor(Math.random() * NOTE_COLORS.length)],
        emoji: course.emoji || "📝",
        tags: [...course.tags, "course"],
        favorite: false,
        createdAt: now,
        updatedAt: now,
        lastOpenedAt: now,
        pageIds: [page.id],
        bookmarkedPageIds: [],
        defaultTemplate: "cornell",
        width: 794,
        height: 1123,
        linkedCourseId: course.id,
        linkedLessonId: lesson.id,
      };
      await putNotebook(meta);
      await putPage(page);
      setNotebook(meta);
      navigate({ to: "/notes/$notebookId", params: { notebookId } });
    } catch {
      toast.error("Couldn't create the notebook");
    } finally {
      setCreatingNotebook(false);
    }
  };

  return (
    <AppPage>
      <div className="reader-root mx-auto w-full max-w-[1720px]">
        <header className="panel anim-fade-up mb-5 flex flex-wrap items-start justify-between gap-4 p-6 sm:p-8">
          <div className="min-w-0 flex-1 basis-72">
            <div className="eyebrow flex flex-wrap items-center gap-1.5">
              <Link
                to="/courses/$courseId"
                params={{ courseId: course.id }}
                className="press inline-flex min-h-11 items-center transition-colors hover:text-foreground"
              >
                <MathText text={course.title} />
              </Link>
              <ChevronRight className="size-3.5 shrink-0" />
              <span className="truncate">
                <MathText text={module.title} />
              </span>
            </div>
            <div className="mt-1 flex items-start gap-4">
              <span
                className="icon-tile size-14 shrink-0 border border-border text-2xl shadow-sheet"
                style={{ background: `color-mix(in oklab, ${course.color} 11%, transparent)` }}
              >
                {course.emoji || "📘"}
              </span>
              <div className="min-w-0">
                <h1 className="font-display text-3xl font-bold leading-[1.08] tracking-[-0.03em] sm:text-4xl">
                  <MathText text={lesson.title} />
                </h1>
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <Badge variant="outline">
                    Lesson {currentIndex + 1} of {flatLessons.length}
                  </Badge>
                  {lesson.estimatedMinutes ? (
                    <Badge variant="outline">
                      <Clock3 className="mr-1 size-3" /> {lesson.estimatedMinutes} min
                    </Badge>
                  ) : null}
                  {complete && <Badge className="bg-success/15 text-success">Completed</Badge>}
                  {!complete && (lessonState?.readFraction ?? 0) > 0 && (
                    <Badge variant="outline">
                      Read {Math.round((lessonState?.readFraction ?? 0) * 100)}%
                    </Badge>
                  )}
                </div>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <DocumentThemePicker
              value={documentTheme}
              onChange={(theme) => updateSettings({ documentTheme: theme })}
            />
            <ShareButton
              resourceType="lesson"
              resourceId={lesson.id}
              title={lesson.title}
              payload={buildLessonShareSnapshot(lesson, course.title, documentTheme)}
            />
            <SendToChatButton
              resourceType="lesson"
              resourceId={lesson.id}
              title={lesson.title}
              payload={buildLessonShareSnapshot(lesson, course.title, documentTheme)}
            />
            <PopoutButton />
            <Button asChild variant="ghost" size="sm">
              <Link to="/courses/$courseId/edit" params={{ courseId: course.id }}>
                <Pencil className="size-3.5" /> Edit
              </Link>
            </Button>
            {notebook ? (
              <Button asChild variant="outline" size="sm">
                <Link to="/notes/$notebookId" params={{ notebookId: notebook.id }}>
                  <NotebookPen className="size-3.5" /> Notebook
                </Link>
              </Button>
            ) : (
              <Button
                variant="outline"
                size="sm"
                onClick={createNotebook}
                disabled={creatingNotebook}
              >
                <NotebookPen className="size-3.5" />
                {creatingNotebook ? "Creating…" : "New notebook"}
              </Button>
            )}
            <Button onClick={finishLesson} size="sm">
              <CheckCircle2 className="size-3.5" />
              {complete ? "Complete again" : "Mark complete"}
            </Button>
          </div>
        </header>

        <div className="panel-quiet mb-8 flex flex-wrap items-center gap-3 p-4 sm:px-5">
          <span className="kpi-label shrink-0">Course progress</span>
          <div className="h-1.5 min-w-0 flex-1 overflow-hidden rounded-full bg-surface-2">
            <div
              className="h-full w-full origin-left rounded-full transition-transform duration-(--motion-entrance) ease-(--ease-out-paper)"
              style={{
                transform: `scaleX(${coursePercent / 100})`,
                background: course.color,
              }}
            />
          </div>
          <span className="chip shrink-0 tabular-nums">
            {completedLessons}/{flatLessons.length} lessons
          </span>
        </div>

        {/* Reading layout: sticky outline on the LEFT of the lesson content
            (Moodle-style, same grid as the module reader), with the lesson's
            existing notebook/notes/progress aside kept on the right. The
            app's universal Knowly sidebar is untouched — this outline is an
            additional in-page sidebar, so the full layout is [universal
            sidebar] [course outline sidebar] [lesson content]. */}
        <div
          className={cn(
            showOutline && "lg:grid lg:grid-cols-[13.5rem_minmax(0,1fr)] lg:items-start lg:gap-6",
          )}
        >
          {showOutline && (
            <aside className="mb-6 lg:sticky lg:top-20 lg:mb-0">
              {/* Mobile: collapsible contents above the document */}
              <div className="lg:hidden">
                <Button
                  variant="outline"
                  size="sm"
                  className="w-full justify-between"
                  onClick={() => setContentsOpen((open) => !open)}
                  aria-expanded={contentsOpen}
                >
                  <span className="inline-flex items-center gap-2">
                    <List className="size-4" /> Contents
                  </span>
                  <ChevronDown
                    className={cn("size-4 transition-transform", contentsOpen && "rotate-180")}
                  />
                </Button>
                {contentsOpen && (
                  <nav className="mt-2" aria-label="Lesson contents">
                    <OutlineList
                      headings={lessonHeadings}
                      showObjectives={lesson.objectives.length > 0}
                      activeId={activeHeadingId}
                      fractions={headingFractions}
                      onNavigate={() => setContentsOpen(false)}
                    />
                  </nav>
                )}
              </div>
              {/* Desktop: sticky outline */}
              <nav className="hidden lg:block" aria-label="Lesson contents">
                <h2 className="eyebrow mb-3 px-2">In this lesson</h2>
                <OutlineList
                  headings={lessonHeadings}
                  showObjectives={lesson.objectives.length > 0}
                  activeId={activeHeadingId}
                  fractions={headingFractions}
                />
              </nav>
            </aside>
          )}

          <div className="min-w-0">
            <div className="mb-3 flex justify-end">
              <RightRailToggle
                open={rightRail.open}
                onToggle={rightRail.toggle}
                label="lesson side panel"
                controlsId="lesson-right-rail"
              />
            </div>
            <div
              className={cn("grid gap-6", rightRail.open && "xl:grid-cols-[minmax(0,1fr)_320px]")}
            >
              <article
                ref={articleRef}
                className="document-reading min-w-0"
                data-document-theme={documentTheme}
                data-document-table-style={getDocumentThemeDesign(documentTheme).tableStyle}
                style={documentThemeStyle(documentTheme, "screen", course.color, { appDark })}
              >
                <div className="mx-auto w-full max-w-[92ch] px-5 py-8 sm:px-8 sm:py-10">
                  <div className="border-b border-border pb-8">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant="outline">Module {course.modules.indexOf(module) + 1}</Badge>
                      {lesson.objectives.length > 0 && (
                        <span className="text-xs text-muted-foreground">
                          {lesson.objectives.length} learning objectives
                        </span>
                      )}
                    </div>
                    {lesson.summary ? (
                      <p className="mt-4 max-w-[65ch] text-[15px] leading-7 text-muted-foreground">
                        <CheatSheetPointText text={lesson.summary} />
                      </p>
                    ) : (
                      <p className="mt-3 text-sm text-muted-foreground">
                        Read the lesson, check your understanding, then mark it complete.
                      </p>
                    )}
                  </div>

                  <div className="pt-8">
                    {/* Objectives — flowing section, no card (module reader parity).
                  The outline links here via #objectives. */}
                    {lesson.objectives.length > 0 && (
                      <section className="mb-10 border-l-[3px] border-primary/60 py-1 pl-5 sm:pl-6">
                        <h2
                          id="objectives"
                          className="scroll-mt-24 font-display text-xl font-semibold tracking-tight"
                        >
                          Objectives
                        </h2>
                        <ul className="mt-4 space-y-2.5 text-sm leading-6">
                          {lesson.objectives.map((objective) => (
                            <li key={objective} className="flex items-start gap-2">
                              <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-success" />
                              <span className="min-w-0">
                                <MathText text={objective} />
                              </span>
                            </li>
                          ))}
                        </ul>
                      </section>
                    )}

                    {lesson.blocks.length === 0 ? (
                      <div className="empty-state">
                        <span className="icon-tile size-14 bg-primary/10 text-primary">
                          <BookOpen className="size-6" aria-hidden />
                        </span>
                        <h2 className="font-display text-xl font-semibold text-foreground">
                          This lesson is a shell
                        </h2>
                        <p className="max-w-md text-sm leading-6">
                          Add content in the editor, or generate a lesson pack with Course Forge and
                          import it.
                        </p>
                        <Button asChild variant="outline" className="press mt-2">
                          <Link to="/courses/$courseId/edit" params={{ courseId: course.id }}>
                            Open editor
                          </Link>
                        </Button>
                      </div>
                    ) : (
                      <div className="space-y-7">
                        {lesson.blocks.map((block) => (
                          <LessonBlock
                            key={block.id}
                            block={block}
                            accent={course.color}
                            theme={documentTheme}
                            // Same per-block prefix the outline extraction uses,
                            // so rendered heading ids match the outline exactly.
                            // Callout/example bodies render without a prefix,
                            // exactly like the module reader.
                            headingPrefix={
                              block.type === "markdown"
                                ? `course-${courseId}-lesson-${lessonId}-block-${block.id}`
                                : undefined
                            }
                            highlights={highlightsForBlock(block.id)}
                            onAddHighlight={(anchor) => addBlockHighlight(block.id, anchor)}
                            onRemoveHighlight={removeHighlight}
                          />
                        ))}
                      </div>
                    )}

                    {checkpointQuestions.length > 0 && (
                      <section className="mt-12 border-t border-border pt-10">
                        <div className="mb-4 flex items-center gap-2">
                          <span className="icon-tile size-11 bg-primary/10 text-primary">
                            <ClipboardCheck className="size-4" />
                          </span>
                          <div>
                            <h2 className="font-display text-2xl font-semibold tracking-tight">
                              Check your understanding
                            </h2>
                            <p className="mt-1 text-sm text-muted-foreground">
                              Answer each checkpoint to feed your course review schedule.
                            </p>
                          </div>
                        </div>
                        <div className="space-y-4">
                          {checkpointQuestions.map((question, index) => (
                            <Checkpoint
                              key={question.id}
                              index={index}
                              question={question}
                              mathMode={Boolean(course.isSTEM || course.needsEquations)}
                              onAnswered={(correct, grade) =>
                                recordCourseQuestion(
                                  course.id,
                                  lesson.id,
                                  question.id,
                                  correct,
                                  grade,
                                )
                              }
                            />
                          ))}
                        </div>
                      </section>
                    )}

                    <div className="panel-quiet mt-12 flex flex-wrap items-center justify-between gap-3 p-4">
                      {previous ? (
                        <Button asChild variant="outline" size="sm">
                          <Link
                            to="/courses/$courseId/lessons/$lessonId"
                            params={{ courseId: course.id, lessonId: previous.lesson.id }}
                          >
                            <ArrowLeft className="size-4" />
                            <span className="max-w-[16rem] truncate">
                              <MathText text={previous.lesson.title} />
                            </span>
                          </Link>
                        </Button>
                      ) : (
                        <span className="hidden sm:block" />
                      )}
                      <Button onClick={finishLesson} size="sm">
                        {next ? "Complete & next" : "Complete lesson"}
                        <ArrowRight className="size-4" />
                      </Button>
                    </div>
                  </div>
                </div>
              </article>

              {rightRail.open && (
                <aside
                  id="lesson-right-rail"
                  aria-label="Lesson side panel"
                  className="space-y-5 xl:sticky xl:top-24 xl:self-start"
                >
                  <section className="panel p-5 sm:p-6">
                    <div className="flex items-center gap-2.5">
                      <span className="icon-tile size-9 bg-primary/10 text-primary">
                        <NotebookPen className="size-4" aria-hidden />
                      </span>
                      <h2 className="font-display text-base font-semibold">Lesson notebook</h2>
                    </div>
                    {notebook ? (
                      <>
                        <p className="mt-3 text-sm leading-6 text-muted-foreground">
                          {notebook.title} · {notebook.pageIds.length} pages
                        </p>
                        <Button asChild variant="outline" size="sm" className="mt-3 w-full">
                          <Link to="/notes/$notebookId" params={{ notebookId: notebook.id }}>
                            Open notebook <ArrowRight className="size-3.5" />
                          </Link>
                        </Button>
                      </>
                    ) : (
                      <>
                        <p className="mt-3 text-sm leading-6 text-muted-foreground">
                          Create a linked notebook for handwriting, PDFs and study pages.
                        </p>
                        <Button
                          variant="outline"
                          size="sm"
                          className="mt-3 w-full"
                          onClick={createNotebook}
                          disabled={creatingNotebook}
                        >
                          <NotebookPen className="size-3.5" />
                          {creatingNotebook ? "Creating…" : "Create notebook"}
                        </Button>
                      </>
                    )}
                  </section>

                  <section className="panel p-5 sm:p-6">
                    <h2 className="font-display text-base font-semibold">Quick notes</h2>
                    <p className="mt-3 text-sm leading-6 text-muted-foreground">
                      Saved with this lesson. Use the notebook for handwriting and pages.
                    </p>
                    <Textarea
                      value={notes}
                      onChange={(event) => saveNotes(event.target.value)}
                      placeholder="Write a summary, questions to ask, or what to review…"
                      className="mt-4 min-h-48"
                    />
                  </section>

                  <section className="panel p-5 sm:p-6">
                    <h2 className="font-display text-base font-semibold">Lesson progress</h2>
                    <div className="panel-quiet mt-4 space-y-3 p-4 text-sm">
                      <div className="flex items-center justify-between gap-3">
                        <span className="text-muted-foreground">Status</span>
                        <Badge
                          variant="outline"
                          className={cn(
                            "capitalize",
                            complete && "border-success/30 bg-success/10 text-success",
                          )}
                        >
                          {lessonState.status.replace("-", " ")}
                        </Badge>
                      </div>
                      <div className="flex justify-between gap-3">
                        <span className="text-muted-foreground">Checkpoints</span>
                        <span className="font-medium">{lesson.questions.length}</span>
                      </div>
                      <div className="flex justify-between gap-3">
                        <span className="text-muted-foreground">Module</span>
                        <span className="max-w-[11rem] truncate text-right font-medium">
                          <MathText text={module.title} />
                        </span>
                      </div>
                    </div>
                  </section>
                </aside>
              )}
            </div>
          </div>
        </div>
      </div>
    </AppPage>
  );
}

function LessonBlock({
  block,
  accent,
  theme,
  headingPrefix,
  highlights,
  onAddHighlight,
  onRemoveHighlight,
}: {
  block: CourseBlock;
  accent: string;
  theme: ExamTheme;
  /** Per-block heading prefix for plain markdown blocks; undefined for
      callout/example bodies (module reader parity). */
  headingPrefix?: string;
  highlights: ReadingHighlight[];
  onAddHighlight: (anchor: ReadingHighlightAnchor) => void;
  onRemoveHighlight: (id: string) => void;
}) {
  if (block.type === "divider") return <hr className="border-border" />;
  if (block.type === "image") {
    return (
      <figure>
        {block.url && (
          <img
            src={block.url}
            referrerPolicy="no-referrer"
            alt={block.alt ?? ""}
            className="mx-auto max-h-[520px] rounded-2xl border border-border object-contain shadow-sheet"
          />
        )}
        {block.caption && (
          <figcaption className="mt-3 text-center text-sm text-muted-foreground">
            <MathText text={block.caption} />
          </figcaption>
        )}
      </figure>
    );
  }
  if (block.type === "callout" || block.type === "example") {
    const Icon = block.type === "example" ? Lightbulb : Info;
    return (
      <div
        className={cn(
          "rounded-2xl border border-l-4 p-5 sm:p-6",
          block.type === "example"
            ? "border-success/60 bg-success/[0.06]"
            : block.tone === "warning"
              ? "border-warning/60 bg-warning/[0.08]"
              : block.tone === "definition"
                ? "border-primary/50 bg-primary/[0.05]"
                : "border-border bg-surface-2/50",
        )}
      >
        <div className="mb-2 flex items-center gap-2 text-sm font-semibold">
          <Icon className="size-4 text-primary" />
          <MathText text={block.title || (block.type === "example" ? "Example" : "Note")} />
        </div>
        <Markdown
          markdown={block.markdown ?? ""}
          accent={accent}
          theme={theme}
          highlights={highlights}
          suggestedHighlights={block.highlightedText}
          onAddHighlight={onAddHighlight}
          onRemoveHighlight={onRemoveHighlight}
        />
      </div>
    );
  }
  if (block.type === "checkpoint") return null;
  if (isContentBlockType(block.type)) return <ContentBlockView block={block} />;
  return (
    <Markdown
      markdown={block.markdown ?? ""}
      accent={accent}
      theme={theme}
      headingPrefix={headingPrefix}
      highlights={highlights}
      suggestedHighlights={block.highlightedText}
      onAddHighlight={onAddHighlight}
      onRemoveHighlight={onRemoveHighlight}
    />
  );
}

function Markdown({
  markdown,
  accent,
  theme,
  headingPrefix,
  highlights,
  suggestedHighlights,
  onAddHighlight,
  onRemoveHighlight,
}: {
  markdown: string;
  accent: string;
  theme: ExamTheme;
  headingPrefix?: string;
  highlights: ReadingHighlight[];
  suggestedHighlights?: string[];
  onAddHighlight: (anchor: ReadingHighlightAnchor) => void;
  onRemoveHighlight: (id: string) => void;
}) {
  return (
    <ModuleMarkdownText
      markdown={markdown}
      accent={accent}
      theme={theme}
      headingPrefix={headingPrefix}
      highlights={highlights}
      suggestedHighlights={suggestedHighlights}
      onAddHighlight={onAddHighlight}
      onRemoveHighlight={onRemoveHighlight}
      className="text-sm leading-7 text-foreground/90 [&_a]:text-primary [&_a]:underline [&_code]:px-1.5 [&_code]:py-0.5 [&_code]:text-xs [&_h1]:text-2xl [&_h2]:text-xl [&_h3]:mt-5 [&_h3]:text-base [&_pre]:my-3 [&_pre]:p-4 [&_pre]:text-xs [&_table]:my-4 [&_td]:p-2 [&_th]:p-2 [&_ul]:my-3 [&_ul]:pl-8 [&_ol]:my-3 [&_ol]:pl-8"
    />
  );
}

function Checkpoint({
  index,
  question,
  mathMode = false,
  onAnswered,
}: {
  index: number;
  question: Question;
  mathMode?: boolean;
  onAnswered: (correct: boolean, grade: "again" | "hard" | "good" | "easy") => void;
}) {
  const [value, setValue] = useState("");
  const [result, setResult] = useState<boolean | null>(null);
  const [revealed, setRevealed] = useState(false);
  // Self-marked types (short-response/essay/practical-task) are never
  // binary-graded at a checkpoint: submitting reveals the rubric/checklist
  // and records nothing — no SRS grade, no question stats (quiz-engine
  // treatment, CodeRabbit PR #94).
  const selfMarked = isSelfMarkedQuestionType(question.type);
  const [reviewed, setReviewed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  // Only the first submit per lesson visit is recorded (#26). "Try again"
  // re-grades locally so the learner can retry, but re-recording every
  // retry stacked SRS grades (again, then good) and inflated attempts —
  // the interval jumped as if the card had been learned first time. The
  // ref resets when the lesson is left and the checkpoint remounts.
  const recordedRef = useRef(false);
  // One shuffled display copy per checkpoint per attempt: multiple-choice
  // options render from this, and multiple-select gets the same order via
  // InteractiveQuestion. Grading is by option text (checkAnswer in
  // submit), so the display copy grades identically.
  const displayQuestion = useMemo(
    () => shuffleInteractiveDisplay(question),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [question.id, attempt],
  );
  const interactive = isInteractive(question.type);
  const feedbackExplanation =
    result === null ? undefined : questionFeedbackExplanation(question, value, result);

  const submit = (given: string, forced?: boolean) => {
    if (selfMarked) {
      setValue(given);
      setReviewed(true);
      return;
    }
    const correct = forced ?? checkAnswer(question, given);
    setResult(correct);
    if (!recordedRef.current) {
      recordedRef.current = true;
      onAnswered(correct, correct ? "good" : "again");
    }
  };

  return (
    <div className="panel-quiet p-5 first:pt-5 sm:p-6">
      <p className="eyebrow">Checkpoint {index + 1}</p>
      <div className="mt-2.5 flex flex-wrap items-center gap-2">
        <Badge variant="outline">{TYPE_LABELS[question.type]}</Badge>
        {question.concept && (
          <Badge variant="outline">
            <MathText text={question.concept} />
          </Badge>
        )}
        {question.difficulty && <Badge variant="outline">{question.difficulty}</Badge>}
      </div>
      <p className="mt-4 text-[15px] font-medium leading-7">
        <MathText text={question.question} />
      </p>

      {question.type === "multiple-choice" && (
        <div className="mt-3 grid gap-2 sm:grid-cols-2">
          {displayQuestion.options?.map((option) => (
            <button
              key={option}
              type="button"
              disabled={result !== null}
              onClick={() => {
                setValue(option);
                submit(option);
              }}
              className={cn(
                "press min-h-11 rounded-2xl border bg-surface px-4 py-3 text-left text-sm shadow-sheet transition-colors",
                result !== null && option === displayQuestion.answer
                  ? "border-success/50 bg-success/15 text-success"
                  : result !== null
                    ? "border-border opacity-60"
                    : "border-border hover:border-primary/40 hover:bg-surface-2",
              )}
            >
              <MathText text={option} />
            </button>
          ))}
        </div>
      )}

      {question.type === "true-false" && (
        <div className="mt-3 flex gap-2">
          {["true", "false"].map((option) => (
            <Button
              key={option}
              variant="outline"
              disabled={result !== null}
              onClick={() => {
                setValue(option);
                submit(option);
              }}
              className={cn(
                result !== null && option === question.answer.toLowerCase()
                  ? "border-success/50 bg-success/15 text-success"
                  : "",
              )}
            >
              {option === "true" ? "True" : "False"}
            </Button>
          ))}
        </div>
      )}

      {question.type === "flashcard" && (
        <div className="mt-3">
          {!revealed ? (
            <Button variant="outline" onClick={() => setRevealed(true)}>
              Reveal answer
            </Button>
          ) : (
            <div className="panel border-primary/25 bg-primary/5 p-5 text-sm leading-6">
              <p>
                <MathText text={displayAnswer(question)} />
              </p>
              <div className="mt-3 flex gap-2">
                <Button size="sm" variant="outline" onClick={() => submit("", false)}>
                  <X className="size-4" /> Missed it
                </Button>
                <Button size="sm" onClick={() => submit("", true)}>
                  <Check className="size-4" /> Got it
                </Button>
              </div>
            </div>
          )}
        </div>
      )}

      {!interactive && !["multiple-choice", "true-false", "flashcard"].includes(question.type) && (
        <div className="mt-3 flex flex-wrap gap-2">
          <input
            value={value}
            ref={inputRef}
            onChange={(event) => setValue(event.target.value)}
            disabled={result !== null}
            aria-label="Your answer"
            placeholder="Your answer…"
            className="min-h-11 min-w-0 flex-1 rounded-full border border-input bg-surface px-4 text-sm shadow-sheet outline-none transition-colors focus:border-primary"
            onKeyDown={(event) => {
              if (event.key === "Enter" && value.trim()) submit(value);
            }}
          />
          <Button onClick={() => submit(value)} disabled={!value.trim() || result !== null}>
            Check
          </Button>
        </div>
      )}

      {mathMode && !interactive && result === null && (
        <MathKeypad className="mt-2" target={inputRef} onValue={setValue} />
      )}

      {interactive && (
        <div className="mt-3">
          <InteractiveQuestion
            question={displayQuestion}
            value={value}
            onChange={setValue}
            disabled={result !== null || reviewed}
            revealed={result !== null || reviewed}
          />
          {!reviewed && (
            <Button
              className="mt-3"
              onClick={() => submit(value)}
              disabled={!isInteractiveComplete(displayQuestion, value) || result !== null}
            >
              {selfMarked ? "Reveal rubric" : "Check"}
            </Button>
          )}
        </div>
      )}

      {reviewed && (
        <div className="mt-4 rounded-2xl border border-border bg-surface-2/40 p-4 text-sm leading-6">
          <p className="font-display text-base font-semibold">Self-marked — not graded here</p>
          <p className="mt-1 text-muted-foreground">
            Mark your response against the rubric:{" "}
            <span className="font-medium text-foreground">
              <MathText text={displayAnswer(question)} />
            </span>
          </p>
          <Button
            size="sm"
            variant="ghost"
            className="mt-2"
            onClick={() => {
              setReviewed(false);
              setValue("");
              setAttempt((a) => a + 1);
            }}
          >
            <RotateCcw className="size-3.5" /> Try again
          </Button>
        </div>
      )}

      {result !== null && (
        <div
          className={cn(
            "mt-4 rounded-2xl border p-4 text-sm leading-6",
            result ? "border-success/30 bg-success/10" : "border-destructive/30 bg-destructive/10",
          )}
        >
          <p className="font-display text-base font-semibold">{result ? "Correct" : "Not quite"}</p>
          <p className="mt-1 text-muted-foreground">
            Answer:{" "}
            <span className="font-medium text-foreground">
              <MathText text={displayAnswer(question)} />
            </span>
          </p>
          {feedbackExplanation && (
            <p className="mt-1 text-muted-foreground">
              <MathText text={feedbackExplanation} />
            </p>
          )}
          <Button
            size="sm"
            variant="ghost"
            className="mt-2"
            onClick={() => {
              setResult(null);
              setValue("");
              setRevealed(false);
              setAttempt((a) => a + 1);
            }}
          >
            <RotateCcw className="size-3.5" /> Try again
          </Button>
        </div>
      )}
    </div>
  );
}
