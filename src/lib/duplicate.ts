import { createId } from "@/lib/id";
import type { CheatSheet } from "@/lib/cheat-sheets";
import type { Exam } from "@/lib/exams";
import type { Course, Deck, Module } from "@/lib/types";

/**
 * Deep-duplicate helpers for bulk Duplicate. Every nested `id` is
 * regenerated and every id reference that pointed inside the copy is
 * remapped to the fresh id, so copies never share identity with the
 * original (bulk-import's "fresh ids everywhere" convention).
 */
const REF_FIELDS = new Set([
  "questionId",
  "deckId",
  "moduleId",
  "lessonId",
  "courseId",
  "examId",
  "sectionId",
  "blockId",
  "sourceId",
  "linkedDeckId",
  "linkedModuleId",
  "linkedCourseId",
]);
const REF_LIST_FIELDS = new Set([
  "questionIds",
  "deckIds",
  "moduleIds",
  "lessonIds",
  "pageIds",
  "linkedDeckIds",
  "linkedModuleIds",
  "linkedCourseIds",
  "masteredIds",
  "bookmarks",
  "suspended",
]);

export function freshIdsDeep<T>(value: T): T {
  const copy = structuredClone(value);
  const idMap = new Map<string, string>();
  const collect = (node: unknown): void => {
    if (Array.isArray(node)) return node.forEach(collect);
    if (!node || typeof node !== "object") return;
    const record = node as Record<string, unknown>;
    if (typeof record.id === "string" && record.id) {
      if (!idMap.has(record.id)) idMap.set(record.id, createId());
      record.id = idMap.get(record.id);
    }
    Object.values(record).forEach(collect);
  };
  collect(copy);
  const remap = (node: unknown): void => {
    if (Array.isArray(node)) return node.forEach(remap);
    if (!node || typeof node !== "object") return;
    const record = node as Record<string, unknown>;
    for (const [key, val] of Object.entries(record)) {
      if (REF_FIELDS.has(key) && typeof val === "string" && idMap.has(val)) {
        record[key] = idMap.get(val);
      } else if (REF_LIST_FIELDS.has(key) && Array.isArray(val)) {
        record[key] = val.map((v) => (typeof v === "string" && idMap.has(v) ? idMap.get(v) : v));
      } else {
        remap(val);
      }
    }
  };
  remap(copy);
  return copy;
}

const copyTitle = (title: string) => `${title} (copy)`;

export function duplicateDeck(deck: Deck): Deck {
  const copy = freshIdsDeep(deck);
  copy.title = copyTitle(deck.title);
  copy.favorite = false;
  copy.masteredIds = [];
  copy.bookmarks = [];
  copy.notes = {};
  copy.srs = undefined;
  copy.suspended = [];
  copy.linkedModuleIds = [];
  // The cloned path references the original deck/questions; dropping it
  // lets the store build a fresh path for the copy.
  copy.learningPath = undefined;
  copy.createdAt = Date.now();
  copy.lastStudiedAt = undefined;
  return copy;
}

export function duplicateCourse(course: Course): Course {
  const copy = freshIdsDeep(course);
  copy.title = copyTitle(course.title);
  copy.favorite = false;
  copy.archived = false;
  copy.createdAt = Date.now();
  copy.updatedAt = Date.now();
  return copy;
}

export function duplicateModule(module: Module): Module {
  const copy = freshIdsDeep(module);
  copy.title = copyTitle(module.title);
  copy.favorite = false;
  copy.archived = false;
  copy.notebookId = undefined;
  copy.createdAt = Date.now();
  copy.updatedAt = Date.now();
  return copy;
}

export function duplicateExam(exam: Exam): Exam {
  const copy = freshIdsDeep(exam);
  // source.id points OUTSIDE the exam (the deck/course/module it was
  // built from); freshIdsDeep remapped it like an owned id, which
  // would strand the copy's provenance on a nonexistent item.
  if (exam.source) copy.source = { ...exam.source };
  copy.title = copyTitle(exam.title);
  copy.favorite = false;
  copy.archived = false;
  copy.createdAt = Date.now();
  copy.updatedAt = Date.now();
  return copy;
}

export function duplicateCheatSheet(sheet: CheatSheet): CheatSheet {
  const copy = freshIdsDeep(sheet);
  copy.title = copyTitle(sheet.title);
  copy.createdAt = Date.now();
  copy.updatedAt = Date.now();
  return copy;
}

/** Shareable deck export: content only, no study progress or private notes. */
export function exportableDeck(deck: Deck): Deck {
  return {
    ...structuredClone(deck),
    masteredIds: [],
    bookmarks: [],
    notes: {},
    srs: undefined,
    suspended: [],
    learningPath: undefined,
    labelIds: [],
    linkedModuleIds: [],
    lastStudiedAt: undefined,
  };
}
