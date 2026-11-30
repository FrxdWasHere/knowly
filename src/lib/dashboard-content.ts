/**
 * Pure helpers behind the dashboard: which content the user actually has,
 * and how to surface it. The dashboard used to assume decks — it returned
 * the empty state whenever `decks` was empty, even for a user with courses,
 * modules, papers, a timetable or notebooks. These helpers work off every
 * content type in AppState (plus the notebook count, which lives in
 * IndexedDB and is loaded async by the component).
 */
import { courseStats, nextLesson } from "./courses";
import { pathStats } from "./learning-paths";
import { mondayIndex, slotsForDay, sortSlots } from "./timetable";
import type {
  AppState,
  Course,
  CourseProgress,
  Deck,
  Module,
  ModuleProgress,
  TimetableSlot,
} from "./types";
import type { PaperRecord } from "./papers";
import type { NotebookMeta } from "./notes/types";

export type LibraryState = Pick<
  AppState,
  | "decks"
  | "courses"
  | "modules"
  | "papers"
  | "timetable"
  | "journal"
  | "savedQuizSessions"
  | "history"
  | "results"
>;

/** True when the user has anything worth showing on the dashboard. */
export function hasLibraryContent(state: LibraryState, notebookCount = 0): boolean {
  return (
    state.decks.length > 0 ||
    state.courses.length > 0 ||
    state.modules.length > 0 ||
    state.papers.length > 0 ||
    state.timetable.length > 0 ||
    state.journal.length > 0 ||
    state.savedQuizSessions.length > 0 ||
    state.history.length > 0 ||
    state.results.length > 0 ||
    notebookCount > 0
  );
}

/** Non-archived courses, most recently updated first. */
export function recentCourses(courses: Course[], limit = 4): Course[] {
  return [...courses]
    .filter((c) => !c.archived)
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .slice(0, limit);
}

/** Non-archived standalone modules, most recently updated first. */
export function recentModules(modules: Module[], limit = 4): Module[] {
  return [...modules]
    .filter((m) => !m.archived)
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .slice(0, limit);
}

/** Papers, most recently created first. */
export function recentPapers(papers: PaperRecord[], limit = 4): PaperRecord[] {
  return [...papers].sort((a, b) => b.createdAt - a.createdAt).slice(0, limit);
}

/** Notebooks, most recently opened first. */
export function recentNotebooks(notebooks: NotebookMeta[], limit = 4): NotebookMeta[] {
  return [...notebooks].sort((a, b) => b.lastOpenedAt - a.lastOpenedAt).slice(0, limit);
}

/** Today's timetable slots, in time order. `now` is injectable for tests. */
export function todaysSlots(slots: TimetableSlot[], now: Date = new Date()): TimetableSlot[] {
  return sortSlots(slotsForDay(slots, mondayIndex(now)));
}

export type ContinueTarget =
  | {
      kind: "deck";
      deckId: string;
      title: string;
      subtitle: string;
      stageId?: string;
      progress: { done: number; total: number };
    }
  | {
      kind: "course";
      courseId: string;
      title: string;
      subtitle: string;
      progress: { done: number; total: number };
    }
  | {
      kind: "module";
      moduleId: string;
      title: string;
      subtitle: string;
      progress: null;
    };

/**
 * What "Continue studying" should point at. Decks keep their existing
 * priority; without one, the most recently touched in-progress course
 * wins, then the most recently opened module. Returns undefined when
 * there is nothing to continue.
 */
export function continueTarget(
  state: Pick<AppState, "decks" | "courses" | "modules" | "courseProgress" | "moduleProgress">,
): ContinueTarget | undefined {
  const { decks, courses, modules, courseProgress, moduleProgress } = state;

  const recentDeck = [...decks].sort((a, b) => (b.lastStudiedAt ?? 0) - (a.lastStudiedAt ?? 0))[0];
  if (recentDeck) {
    return {
      kind: "deck",
      deckId: recentDeck.id,
      title: recentDeck.title,
      subtitle: `${recentDeck.masteredIds.length}/${recentDeck.questions.length} mastered · ${recentDeck.subject}`,
      stageId: recentDeck.learningPath
        ? pathStats(recentDeck.learningPath).currentStage?.id
        : undefined,
      progress: {
        done: recentDeck.masteredIds.length,
        total: recentDeck.questions.length,
      },
    };
  }

  const rankedCourses = [...courses]
    .filter((c) => !c.archived)
    .map((course) => {
      const progress = courseProgress[course.id];
      const stats = courseStats(course, progress);
      const touched = stats.lastStudiedAt ?? course.updatedAt;
      return { course, progress, stats, touched };
    })
    .sort((a, b) => b.touched - a.touched);
  // Prefer a course with a next lesson over one that is fully done.
  const next = rankedCourses.find((c) => nextLesson(c.course, c.progress) !== null);
  const picked = next ?? rankedCourses[0];
  if (picked) {
    const { course, stats } = picked;
    const started = stats.completedLessons > 0 || stats.answered > 0;
    return {
      kind: "course",
      courseId: course.id,
      title: course.title,
      subtitle: started
        ? `${stats.completedLessons}/${stats.lessons} lessons complete · ${course.subject}`
        : `Not started yet · ${course.subject}`,
      progress: { done: stats.completedLessons, total: stats.lessons },
    };
  }

  const recentModule = [...modules]
    .filter((m) => !m.archived)
    .sort((a, b) => {
      const aOpened = moduleProgress[a.id]?.openedAt ?? a.updatedAt;
      const bOpened = moduleProgress[b.id]?.openedAt ?? b.updatedAt;
      return bOpened - aOpened;
    })[0];
  if (recentModule) {
    return {
      kind: "module",
      moduleId: recentModule.id,
      title: recentModule.title,
      subtitle: `${recentModule.questions.length} questions · ${recentModule.subject}`,
      progress: null,
    };
  }

  return undefined;
}

export interface SubjectRow {
  subject: string;
  deckCount: number;
  courseCount: number;
  /** deck questions in this subject */
  total: number;
  /** deck questions mastered in this subject */
  mastered: number;
  /** course lessons in this subject */
  courseLessons: number;
  /** course lessons completed in this subject */
  courseCompleted: number;
}

/**
 * One row per focus subject, counting decks and courses together.
 * Progress is deck-question based when the subject has decks, and
 * lesson based when it only has courses.
 */
export function subjectRows(
  focusSubjects: string[],
  decks: Deck[],
  courses: Course[],
  courseProgress: Record<string, CourseProgress>,
): SubjectRow[] {
  return focusSubjects.map((subject) => {
    const mine = decks.filter((d) => d.subject.toLowerCase() === subject.toLowerCase());
    const myCourses = courses.filter(
      (c) => !c.archived && c.subject.toLowerCase() === subject.toLowerCase(),
    );
    let courseLessons = 0;
    let courseCompleted = 0;
    for (const course of myCourses) {
      const stats = courseStats(course, courseProgress[course.id]);
      courseLessons += stats.lessons;
      courseCompleted += stats.completedLessons;
    }
    return {
      subject,
      deckCount: mine.length,
      courseCount: myCourses.length,
      total: mine.reduce((n, d) => n + d.questions.length, 0),
      mastered: mine.reduce((n, d) => n + d.masteredIds.length, 0),
      courseLessons,
      courseCompleted,
    };
  });
}

/** The one-line summary under a subject row. */
export function subjectRowLabel(row: SubjectRow): string {
  if (row.deckCount > 0) {
    const decks = `${row.deckCount} deck${row.deckCount === 1 ? "" : "s"}`;
    const courses =
      row.courseCount > 0 ? ` · ${row.courseCount} course${row.courseCount === 1 ? "" : "s"}` : "";
    return `${decks}${courses} · ${row.mastered}/${row.total} mastered`;
  }
  if (row.courseCount > 0) {
    return (
      `${row.courseCount} course${row.courseCount === 1 ? "" : "s"} · ` +
      `${row.courseCompleted}/${row.courseLessons} lessons complete`
    );
  }
  return "Nothing here yet";
}

/** Progress bar value for a subject row, or null when there is nothing to show. */
export function subjectRowProgress(row: SubjectRow): { done: number; total: number } | null {
  if (row.total > 0) return { done: row.mastered, total: row.total };
  if (row.courseLessons > 0) return { done: row.courseCompleted, total: row.courseLessons };
  return null;
}

export type { CourseProgress, ModuleProgress };
