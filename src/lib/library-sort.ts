/**
 * Course / module library sorting (item 93).
 *
 * The Deck Library sorts by recent / due / title / questions / completion
 * and stars favourites to the top; Courses and Modules were a fixed
 * insertion-order list with search only. These pure helpers give both
 * libraries the same treatment: favourites first, then the chosen sort —
 * recent, title A–Z, most progress, least progress — plus the label
 * filter both pages share with decks.
 */
import { courseStats } from "./courses";
import type { Course, CourseProgress, Module, ModuleProgress } from "./types";

export type CourseSort = "recent" | "title" | "most-progress" | "least-progress";
export type ModuleSort = "recent" | "title" | "most-progress" | "least-progress";

/** Completion percent for a course (0–100), from courseStats. */
export function courseProgressPercent(
  course: Course,
  progress: CourseProgress | undefined,
): number {
  return courseStats(course, progress).percent;
}

/**
 * Completion percent for a module (0–100). Same measure the module card
 * shows: completed is 100, otherwise the share of checkpoints answered
 * correctly (capped at 90 until the module is marked complete), with an
 * in-progress module that has no checkpoints counting 15.
 */
export function moduleProgressPercent(
  module: Module,
  progress: ModuleProgress | undefined,
): number {
  if (progress?.status === "completed") return 100;
  const stats = progress?.questionStats ?? {};
  const attempted = Object.keys(stats).length;
  if (!module.questions.length || !attempted) {
    return progress?.status === "in-progress" ? 15 : 0;
  }
  const correct = Object.values(stats).filter((s) => s.correct > 0).length;
  return Math.min(90, Math.round((correct / module.questions.length) * 100));
}

/** Favourites first, then the chosen sort. Never mutates the input. */
export function sortCourses(
  courses: Course[],
  progressById: Record<string, CourseProgress | undefined>,
  sort: CourseSort,
): Course[] {
  return [...courses].sort((a, b) => {
    if (Boolean(a.favorite) !== Boolean(b.favorite)) return a.favorite ? -1 : 1;
    switch (sort) {
      case "title":
        return a.title.localeCompare(b.title);
      case "most-progress":
        return (
          courseProgressPercent(b, progressById[b.id]) -
          courseProgressPercent(a, progressById[a.id])
        );
      case "least-progress":
        return (
          courseProgressPercent(a, progressById[a.id]) -
          courseProgressPercent(b, progressById[b.id])
        );
      default:
        return (b.updatedAt ?? b.createdAt) - (a.updatedAt ?? a.createdAt);
    }
  });
}

/** Favourites first, then the chosen sort. Never mutates the input. */
export function sortModules(
  modules: Module[],
  progressById: Record<string, ModuleProgress | undefined>,
  sort: ModuleSort,
): Module[] {
  return [...modules].sort((a, b) => {
    if (Boolean(a.favorite) !== Boolean(b.favorite)) return a.favorite ? -1 : 1;
    switch (sort) {
      case "title":
        return a.title.localeCompare(b.title);
      case "most-progress":
        return (
          moduleProgressPercent(b, progressById[b.id]) -
          moduleProgressPercent(a, progressById[a.id])
        );
      case "least-progress":
        return (
          moduleProgressPercent(a, progressById[a.id]) -
          moduleProgressPercent(b, progressById[b.id])
        );
      default:
        return (b.updatedAt ?? b.createdAt) - (a.updatedAt ?? a.createdAt);
    }
  });
}

/** Label filter shared by both pages: "all" passes everything. */
export function matchesLabelFilter(labelIds: string[] | undefined, labelFilter: string): boolean {
  return labelFilter === "all" || (labelIds ?? []).includes(labelFilter);
}
