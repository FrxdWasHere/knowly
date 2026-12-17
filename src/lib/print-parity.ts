/**
 * Print / DOCX parity dashboard (feature 135, dev-only).
 *
 * Print and DOCX diverge repeatedly — a unit present in one output is
 * missing in another, and each divergence used to be found by a one-off
 * audit. This module turns the class into a regression check: it
 * extracts the *unit inventory* of a course (objectives, lessons,
 * checkpoints, activity decks, images, assessments), renders the same
 * course through course print, module print and DOCX, and diffs which
 * units appear in each output's text. The dashboard in the dev hatch
 * runs it; the pure functions here are unit-tested without rendering.
 *
 * Matching is by label text, not by id: an output either prints the
 * unit's title/question or it does not. Labels are normalised (case,
 * whitespace, markdown) so a bold title still matches.
 */
import JSZip from "jszip";
import { markdownImages } from "@/components/module-markdown";
import type { Course, Deck, Module } from "./types";

export type ParityUnitKind =
  "objective" | "module" | "lesson" | "checkpoint" | "activity-deck" | "image" | "assessment";

export interface ParityUnit {
  kind: ParityUnitKind;
  /** Searchable label — the title / objective / question text. */
  label: string;
  /** Where the unit came from, for the report. */
  ref: string;
}

export interface ParityInventory {
  courseTitle: string;
  units: ParityUnit[];
}

/** Normalise a label for matching: lowercase, collapse whitespace, strip markdown. */
export function normalizeParityLabel(raw: string): string {
  return raw
    .replace(/[*_`$#>()!]/g, " ")
    .replace(/[[\]]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

/** The searchable text of a unit: its label, truncated so a long question still matches. */
function unitSearchText(unit: ParityUnit): string {
  return normalizeParityLabel(unit.label).slice(0, 120);
}

function objectiveUnits(objectives: string[], ref: string): ParityUnit[] {
  return objectives
    .map((objective) => objective.trim())
    .filter(Boolean)
    .map((objective) => ({ kind: "objective" as const, label: objective, ref }));
}

function imageUnitsFromMarkdown(markdown: string, ref: string): ParityUnit[] {
  // Only images the renderer will actually emit: a blocked external
  // image degrades to its alt text, and counting that prose as a
  // present image would report parity for a picture that never prints.
  return markdownImages(markdown).map(({ alt, url }) => ({
    kind: "image" as const,
    label: alt || (url.split("/").pop() ?? url),
    ref,
  }));
}

/** Every unit a course *contains*, in reading order. */
export function courseUnitInventory(course: Course, decks: Deck[] = []): ParityInventory {
  const units: ParityUnit[] = [];
  const deckById = new Map(decks.map((deck) => [deck.id, deck]));
  units.push(...objectiveUnits(course.objectives, `${course.title} (course objectives)`));
  for (const module of course.modules ?? []) {
    units.push({ kind: "module", label: module.title, ref: `Module: ${module.title}` });
    units.push(...objectiveUnits(module.objectives, `Module: ${module.title}`));
    for (const deckId of module.linkedDeckIds ?? []) {
      const deck = deckById.get(deckId);
      if (deck) {
        units.push({ kind: "activity-deck", label: deck.title, ref: `Module: ${module.title}` });
      }
    }
    if (module.quiz) {
      units.push({ kind: "assessment", label: module.quiz.title, ref: `Module: ${module.title}` });
    }
    for (const lesson of module.lessons ?? []) {
      units.push({ kind: "lesson", label: lesson.title, ref: `Lesson: ${lesson.title}` });
      units.push(...objectiveUnits(lesson.objectives, `Lesson: ${lesson.title}`));
      for (const deckId of lesson.linkedDeckIds ?? []) {
        const deck = deckById.get(deckId);
        if (deck) {
          units.push({ kind: "activity-deck", label: deck.title, ref: `Lesson: ${lesson.title}` });
        }
      }
      for (const question of lesson.questions ?? []) {
        units.push({
          kind: "checkpoint",
          label: question.question,
          ref: `Lesson: ${lesson.title}`,
        });
      }
      for (const block of lesson.blocks ?? []) {
        if (block.type === "image") {
          const label = (block.alt ?? block.caption ?? block.url ?? "").trim();
          if (label) units.push({ kind: "image", label, ref: `Lesson: ${lesson.title}` });
        }
        if (block.markdown) {
          units.push(...imageUnitsFromMarkdown(block.markdown, `Lesson: ${lesson.title}`));
        }
      }
    }
  }
  if (course.finalExam) {
    units.push({
      kind: "assessment",
      label: course.finalExam.title,
      ref: `${course.title} (final exam)`,
    });
  }
  return { courseTitle: course.title, units };
}

/** Every unit a standalone module *contains*, in reading order. */
export function moduleUnitInventory(module: Module, decks: Deck[] = []): ParityInventory {
  const units: ParityUnit[] = [];
  const deckById = new Map(decks.map((deck) => [deck.id, deck]));
  units.push(...objectiveUnits(module.objectives, `${module.title} (objectives)`));
  for (const deckId of module.linkedDeckIds ?? []) {
    const deck = deckById.get(deckId);
    if (deck) units.push({ kind: "activity-deck", label: deck.title, ref: module.title });
  }
  for (const question of module.questions ?? []) {
    units.push({ kind: "checkpoint", label: question.question, ref: module.title });
  }
  for (const block of module.blocks ?? []) {
    if (block.type === "image") {
      const label = (block.alt ?? block.caption ?? block.url ?? "").trim();
      if (label) units.push({ kind: "image", label, ref: module.title });
    }
    if (block.markdown) {
      units.push(...imageUnitsFromMarkdown(block.markdown, module.title));
    }
  }
  return { courseTitle: module.title, units };
}

export interface ParityOutputDiff {
  output: string;
  present: ParityUnit[];
  missing: ParityUnit[];
}

/**
 * Which inventory units appear in one output's text, and which are
 * missing. A unit counts as present when its (normalised, truncated)
 * label appears in the output text. Units with an empty label after
 * normalisation are skipped — they cannot be matched either way.
 */
export function diffParityOutput(
  inventory: ParityInventory,
  output: string,
  text: string,
): ParityOutputDiff {
  const haystack = normalizeParityLabel(stripMarkup(text));
  const present: ParityUnit[] = [];
  const missing: ParityUnit[] = [];
  for (const unit of inventory.units) {
    const needle = unitSearchText(unit);
    if (!needle) continue;
    (haystack.includes(needle) ? present : missing).push(unit);
  }
  return { output, present, missing };
}

/** Strip HTML / XML tags from rendered output text before matching. */
export function stripMarkup(text: string): string {
  return text
    .replace(/<[^>]+>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">");
}

export interface ParityReport {
  courseTitle: string;
  totalUnits: number;
  outputs: ParityOutputDiff[];
  /** True when every output contains every unit. */
  inSync: boolean;
}

/** Diff one inventory against every output at once. */
export function diffParityReport(
  inventory: ParityInventory,
  outputs: Record<string, string>,
): ParityReport {
  const diffs = Object.entries(outputs).map(([output, text]) =>
    diffParityOutput(inventory, output, text),
  );
  return {
    courseTitle: inventory.courseTitle,
    totalUnits: inventory.units.length,
    outputs: diffs,
    inSync: diffs.every((diff) => diff.missing.length === 0),
  };
}

/**
 * Extract the readable text of a .docx blob: unzip, read
 * word/document.xml, strip the tags. Used for the DOCX side of the
 * parity check — the DOCX builder's output is a zip, so its text has to
 * be unpacked before it can be diffed against the print outputs.
 */
export async function docxBlobText(blob: Blob): Promise<string> {
  const zip = await JSZip.loadAsync(blob);
  const doc = zip.file("word/document.xml");
  if (!doc) return "";
  const xml = await doc.async("string");
  return stripMarkup(xml);
}
