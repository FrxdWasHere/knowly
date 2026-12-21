import { jsonFileRule, mathPromptSection, SAMPLE_NOTE, STRICT_FORMAT_RULES } from "./prompt";
import { contentBlockPlainText, isContentBlockType } from "./content-blocks";
import type { Course, CourseBlock, Module } from "./types";
import { forgeBaseSection, type ForgeBaseInput } from "./forge-base";
import { CHEAT_SHEET_MAX_POINTS_PER_SECTION, CHEAT_SHEET_MAX_SECTIONS } from "./cheat-sheets";

/* ------------------------------------------------------------------ *
 * Cheat-sheet prompts — Prompt Forge output #4.
 *
 * A cheat sheet is generated the same way every other Knowly artifact is:
 * Prompt Forge writes a strict prompt, the learner runs it through their
 * own LLM, and the JSON file comes back through the import panel
 * ("cheat-sheet" kind). Knowly never calls an AI service itself.
 *
 * The preset prompt is composed from the source module or course: its
 * topics/lessons, its difficulty/level, its objectives, and its own
 * writing as the source material. The full source text goes into the
 * prompt — no truncation, the learner's token budget is their own
 * (Fred: "assume i have infinite tokens"). The only sheet-specific
 * settings are density (how many sections, how many points per section),
 * scope (which course modules to include — a module is always whole),
 * and extra instructions. "Whatever you see fit" (`auto`) hands all of
 * those choices to the model instead.
 * ------------------------------------------------------------------ */

/** A cheat sheet as the LLM must return it. */
export const CHEAT_SHEET_SCHEMA_TEXT = `{
  "title": string,                 // required — the sheet's title, e.g. "Photosynthesis"
  "subject": string,               // required — subject area, e.g. "Biology"
  "color": string,                 // required — hex accent, e.g. "#5fd38a"
  "sections": [                    // required — one entry per topic below
    {
      "title": string,             // required — short section heading, no numbering
      "points": string[]           // required — tight key points, one fact each
    }
  ]
}`;

/** Short shape reference: keys and value types only, content is the model's own. */
export const SAMPLE_CHEAT_SHEET_JSON = `{
  "title": "Cell membranes",
  "subject": "Biology",
  "color": "#6d8cff",
  "sections": [
    {
      "title": "Fluid mosaic model",
      "points": [
        "The membrane is a **phospholipid bilayer** — heads out, tails in.",
        "**Cholesterol** stiffens the bilayer when warm, keeps it flexible when cold.",
        "Proteins drift sideways because the bilayer is **fluid**, not rigid."
      ]
    },
    {
      "title": "Moving things across",
      "points": [
        "**Diffusion**: down the gradient, no energy, small/nonpolar only.",
        "**Active transport**: against the gradient, needs **ATP** and a pump.",
        "**Osmosis** is water diffusing toward the saltier side."
      ]
    }
  ]
}`;

/** Density bounds for the forge sliders. The maxima are generous on
 * purpose: a long module can need twenty sections, and a dense topic
 * fifteen points — the prompt clamp, the sliders and the import
 * validation (which trims past these caps with a warning) all agree on
 * these numbers. The caps live in `cheat-sheets.ts`; these names stay
 * so existing imports keep working. */
export const CHEAT_SHEET_SECTIONS_MIN = 3;
export const CHEAT_SHEET_SECTIONS_MAX = CHEAT_SHEET_MAX_SECTIONS;
export const CHEAT_SHEET_POINTS_MIN = 2;
export const CHEAT_SHEET_POINTS_MAX = CHEAT_SHEET_MAX_POINTS_PER_SECTION;
export const CHEAT_SHEET_DEFAULT_SECTIONS = 6;
export const CHEAT_SHEET_DEFAULT_POINTS_PER_SECTION = 4;

/** Length/detail levels for the forge selector. Detail controls how much
 * each point carries (and therefore overall length); sections/points
 * control how many. Default is Standard. */
export type CheatSheetDetail = "brief" | "standard" | "detailed";

export const CHEAT_SHEET_DETAIL_OPTIONS: {
  id: CheatSheetDetail;
  label: string;
  hint: string;
}[] = [
  {
    id: "brief",
    label: "Brief",
    hint: "The tightest preview — one short line per point, examples only where the example is the point.",
  },
  {
    id: "standard",
    label: "Standard",
    hint: "One tight line per point at surface level — what it is, what it covers, or its own example.",
  },
  {
    id: "detailed",
    label: "Detailed",
    hint: "Fuller points — up to two tight lines each, with the material's own examples inline.",
  },
];

export const CHEAT_SHEET_DEFAULT_DETAIL: CheatSheetDetail = "standard";

/**
 * The per-level depth instructions. Shared by manual and auto mode: the
 * detail level always applies, even when the model picks the counts.
 * Exported so tests can assert on the exact wording the prompt carries.
 */
export const CHEAT_SHEET_DETAIL_BLOCKS: Record<CheatSheetDetail, string> = {
  brief: `DETAIL — brief
- The tightest surface preview: one short line per point — a phrase or a single clause.
- Include the material's own example only where the example IS the point; otherwise leave examples out.`,
  standard: `DETAIL — standard
- One tight line per point at surface level: what the topic is, what it covers, or the material's own example for it.`,
  detailed: `DETAIL — detailed
- Fuller points: one or two tight lines each, carrying more of the material's own wording.
- Put the material's own examples inline where the material gives them.`,
};

/**
 * The let-the-model-decide instruction for "Whatever you see fit".
 * Structure only: the model picks the counts and the layout. Content
 * follows the same objective rules as the manual prompt — it does not
 * rank content by importance. Exported so tests can assert on the exact
 * wording the prompt carries.
 */
export const CHEAT_SHEET_AUTO_DENSITY = `DENSITY — your call, not ours
- You decide how many sections this sheet needs and how many key points go in each section — pick the counts that fit the material's own outline.
- You decide how the sections lay out as a two-column card.
- There are no section or point counts to hit in this brief — the shape of the sheet is yours to choose.`;

export interface CheatSheetPromptSource {
  kind: "module" | "course" | "deck" | "exam" | "cheat-sheet" | "paste";
  title: string;
  subject: string;
  /** "Core (2)" for a module, the course level ("Grade 11") for a course. */
  level: string;
  description?: string;
  objectives: string[];
  /** Outline in reading order: chapter/section headings or module/lesson titles. */
  topics: string[];
  /** Condensed source writing the model must preview — never its own invention. */
  material: string;
  isSTEM?: boolean;
  needsEquations?: boolean;
  needsGraphs?: boolean;
}

export interface CheatSheetPromptOptions {
  source: CheatSheetPromptSource;
  /** how many sections the sheet should have */
  sections: number;
  /** how many key points per section */
  pointsPerSection: number;
  /** which parts were included, e.g. "Modules 1–2 of 4" — printed in the brief */
  scopeNote?: string;
  extra?: string;
  /** length/detail level — how much each point carries; default Standard */
  detail?: CheatSheetDetail;
  /**
   * "Whatever you see fit": the model decides the shape only — how many
   * sections, how many key points per section, and the tile layout. The
   * content rules are the same as in manual mode; the manual
   * section/point counts and the scope note are NOT embedded in the prompt.
   */
  auto?: boolean;
  /** learner level, from the profile */
  audience?: string;
  /** why the learner is studying, from the profile */
  purpose?: string;
  /** shared Prompt Forge base layer (parity across subsections) */
  base?: ForgeBaseInput;
}

const clamp = (value: number, min: number, max: number) =>
  Math.min(max, Math.max(min, Math.floor(value) || min));

export function buildCheatSheetPrompt(o: CheatSheetPromptOptions): string {
  const source = o.source;
  const auto = o.auto === true;
  const sections = clamp(o.sections, CHEAT_SHEET_SECTIONS_MIN, CHEAT_SHEET_SECTIONS_MAX);
  const points = clamp(o.pointsPerSection, CHEAT_SHEET_POINTS_MIN, CHEAT_SHEET_POINTS_MAX);
  const detail: CheatSheetDetail =
    o.detail === "brief" || o.detail === "detailed" ? o.detail : "standard";
  const detailBlock = CHEAT_SHEET_DETAIL_BLOCKS[detail];
  const topicList = source.topics.length
    ? source.topics.map((topic) => `  - ${topic}`).join("\n")
    : "  - (no outline — build the sections from the material below, in its own order)";
  const objectiveList = source.objectives.length
    ? source.objectives.map((objective) => `  - ${objective}`).join("\n")
    : "  - (no objectives listed — cover the material's own topics in its own order)";

  // Manual mode pins the shape with exact counts; auto mode hands the
  // whole shape to the model and embeds no counts at all. Both share the
  // same content rules below, and the chosen detail level always applies.
  const shortRule =
    detail === "detailed"
      ? "Keep each point tight: two short lines at most, never a paragraph."
      : "Short is the point: if a line needs two sentences, it is two points or it is cut.";
  const densityBlock = auto
    ? CHEAT_SHEET_AUTO_DENSITY
    : `DENSITY — the shape of this sheet
- Write exactly ${sections} sections, one per topic in the outline below (merge or split topics only if the outline has far more or fewer than ${sections}).
- Each section has exactly ${points} key points.
- Mark the one key term in each point in **bold** (one bold span per point, at most).
- ${shortRule}`;

  return `You are an expert study coach. Turn the ${source.kind} below into a Knowly cheat sheet: a one-page surface-level preview of the whole material — an overview someone can skim to see what it covers before reading it in full.

OUTPUT RULES
${jsonFileRule("knowly-cheat-sheet.json")}

SCHEMA — the complete cheat-sheet object
${CHEAT_SHEET_SCHEMA_TEXT}

FULL SAMPLE REFERENCE — a complete cheat sheet
${SAMPLE_NOTE}
${SAMPLE_CHEAT_SHEET_JSON}

FORMAT ADHERENCE — CRITICAL
${STRICT_FORMAT_RULES}

${densityBlock}

${detailBlock}

${o.base ? `${forgeBaseSection(o.base, "cheat sheet")}\n\n` : ""}SOURCE — ${source.kind} "${source.title}"
- Subject: ${source.subject || "General"}
- Level: ${source.level}
${source.description ? `- About: ${source.description}` : ""}
${!auto && o.scopeNote ? `- Scope: ${o.scopeNote}` : ""}
- Learning objectives:
${objectiveList}
- Topics, in order:
${topicList}
${o.audience ? `- Learner level: ${o.audience} — pitch wording and depth accordingly` : ""}
${o.purpose ? `- Study goal: ${o.purpose} — bias the points toward this goal` : ""}
${mathPromptSection(source)}

CONTENT — preview the material, don't distil it
- Every point comes from the source material below, in the material's own terms. Where the material gives an example, use that example — an example from the material beats a general restatement. Never invent an example, and never generalise one beyond what the material says.
- Sections follow the material's own order and structure: the outline above is the material's order, and the sheet reads in that order from first topic to last.
- Each point previews its topic at surface level: what it is, what it covers, the material's own example for it. The sheet is an overview a reader can skim to preview the whole material, not a crib of hard facts.
- Keep every claim accurate to the source material below. Do not invent facts, dates, numbers or examples that are not in it; if the source is thin on a topic, write fewer points for it rather than padding.
- Section titles are short noun phrases ("Fluid mosaic model"), never questions and never numbered.
${o.extra ? `\nADDITIONAL INSTRUCTIONS\n${o.extra}\n` : ""}
SOURCE MATERIAL — the sheet previews ONLY this; the outline above is the structure
"""
${source.material || "(no source text — build the sheet from the outline and objectives above, using accurate, well-established knowledge)"}
"""`;
}

/* ------------------------------------------------------------------ *
 * Composing a source from a module or course already in the library.
 * ------------------------------------------------------------------ */

const DIFFICULTY_LABEL: Record<number, string> = { 1: "Intro", 2: "Core", 3: "Advanced" };

/** Headings (`## ` / `### `) inside markdown blocks, in reading order. */
export function headingsFromBlocks(blocks: CourseBlock[]): string[] {
  const topics: string[] = [];
  for (const block of blocks) {
    if (block.type !== "markdown" || !block.markdown) continue;
    for (const line of block.markdown.split("\n")) {
      const match = /^(#{2,3})\s+(.+)$/.exec(line.trim());
      if (match) topics.push(match[2].trim().replace(/\*\*/g, ""));
    }
  }
  return topics;
}

/** Prose, callouts and examples as plain source text for the model. */
export function materialFromBlocks(blocks: CourseBlock[]): string {
  const parts: string[] = [];
  for (const block of blocks) {
    if (block.type === "markdown" || block.type === "callout" || block.type === "example") {
      const head = block.title ? `${block.title}: ` : "";
      if (block.markdown?.trim()) parts.push(`${head}${block.markdown.trim()}`);
    } else if (isContentBlockType(block.type)) {
      const text = contentBlockPlainText(block);
      if (text.trim()) parts.push(text);
    }
  }
  return parts.join("\n\n");
}

/** The whole module as a cheat-sheet source: its headings are the outline. */
export function cheatSheetSourceFromModule(module: Module): CheatSheetPromptSource {
  const topics = headingsFromBlocks(module.blocks);
  const questions = module.questions
    .map((question) => question.question)
    .filter(Boolean)
    .slice(0, 40);
  const material = [
    materialFromBlocks(module.blocks),
    questions.length
      ? `Checkpoint questions covered:\n${questions.map((q) => `- ${q}`).join("\n")}`
      : "",
  ]
    .filter(Boolean)
    .join("\n\n");
  return {
    kind: "module",
    title: module.title,
    subject: module.subject,
    level: `${DIFFICULTY_LABEL[module.difficulty] ?? "Core"} (${module.difficulty})`,
    description: module.notes,
    objectives: module.objectives ?? [],
    topics,
    material,
    isSTEM: module.isSTEM,
    needsEquations: module.needsEquations,
    needsGraphs: module.needsGraphs,
  };
}

/**
 * A course as a cheat-sheet source. `moduleIds` scopes it to the chosen
 * modules (default: every module); the scope note names what was left out.
 */
export function cheatSheetSourceFromCourse(
  course: Course,
  moduleIds?: string[],
): { source: CheatSheetPromptSource; scopeNote: string | undefined } {
  const included = moduleIds?.length
    ? course.modules.filter((module) => moduleIds.includes(module.id))
    : course.modules;
  const topics: string[] = [];
  const materialParts: string[] = [];
  for (const module of included) {
    topics.push(module.title);
    if (module.summary) materialParts.push(`${module.title}: ${module.summary}`);
    for (const lesson of module.lessons) {
      topics.push(`  ${lesson.title}`);
      const text = materialFromBlocks(lesson.blocks);
      if (text) materialParts.push(`## ${lesson.title}\n${text}`);
      if (lesson.objectives.length) {
        materialParts.push(`${lesson.title} — objectives: ${lesson.objectives.join("; ")}`);
      }
    }
  }
  const leftOut = course.modules.length - included.length;
  const scopeNote =
    leftOut > 0
      ? `Modules ${included.map((m) => m.title).join(", ")} of ${course.modules.length} — the other ${leftOut} module${leftOut === 1 ? " is" : "s are"} out of scope for this sheet`
      : undefined;
  return {
    source: {
      kind: "course",
      title: course.title,
      subject: course.subject,
      level: course.level ?? "General",
      description: course.description,
      objectives: course.objectives ?? [],
      topics,
      material: materialParts.join("\n\n"),
      isSTEM: course.isSTEM,
      needsEquations: course.needsEquations,
      needsGraphs: course.needsGraphs,
    },
    scopeNote,
  };
}
