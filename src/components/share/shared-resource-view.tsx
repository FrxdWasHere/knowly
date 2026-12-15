import { useNavigate } from "@tanstack/react-router";
import {
  ArrowLeft,
  BookOpen,
  BookOpenCheck,
  BrainCircuit,
  CheckCircle2,
  ChevronDown,
  Clock3,
  Download,
  FileQuestion,
  GraduationCap,
  Layers,
  Library,
  Play,
  Printer,
  Swords,
  Target,
} from "lucide-react";
import { MathText } from "@/components/math/math-text";
import { QuestionPractice } from "@/components/questions/question-practice";
import { ModuleMarkdownText } from "@/components/module-markdown-lazy";
import { ContentBlockView } from "@/components/blocks/content-block-view";
import { buildContentData, isContentBlockType } from "@/lib/content-blocks";
import type { CourseBlock } from "@/lib/types";
import { SharedThemeToggle } from "@/components/share/shared-theme-toggle";
import { AppShell, PageHeader, type SharedDeckTool } from "@/components/app-shell";
import type { SharedModuleTool } from "@/lib/shared-view-tools";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EXAM_THEMES, type ExamTheme } from "@/lib/exam-print";
import { documentThemeStyle } from "@/lib/document-themes";
import { CheatSheetPointText } from "@/components/cheat-sheet/cheat-sheet-sheet";
import {
  createViewerCheatSheetCopy,
  createViewerDeckCopy,
  createViewerModuleCopy,
  repairViewerModuleCopy,
  type SharedBlock,
  type SharedQuestion,
  type SharedResource,
} from "@/lib/share-content";
import { downloadModuleJson, markModuleComplete } from "@/lib/module-actions";
import { extractModuleHeadings } from "@/lib/module-headings";
import { toast } from "sonner";
import { useEffect, useMemo, useRef, useState } from "react";
import { useKnowly } from "@/store/knowly";
import { questionTypes } from "@/lib/schema";
import { seededShuffle, shuffleDisplayList } from "@/lib/question-display";
import type { Difficulty, Module, Question } from "@/lib/types";

function documentTheme(value?: string): ExamTheme {
  return EXAM_THEMES.find((theme) => theme.id === value)?.id ?? "classic";
}

function practiceQuestionFromShare(question: SharedQuestion): Question | null {
  const type = questionTypes.find((value) => value === question.type);
  if (!type) return null;

  const difficulty: Difficulty =
    question.difficulty === "easy" ||
    question.difficulty === "medium" ||
    question.difficulty === "hard"
      ? question.difficulty
      : "medium";
  const pairs =
    question.pairs ??
    (question.matchingLeft &&
    question.matchingRight &&
    question.matchingLeft.length === question.matchingRight.length
      ? question.matchingLeft.map((left, index) => ({
          left,
          right: question.matchingRight?.[index] ?? "",
        }))
      : undefined);

  return {
    id: question.id,
    type,
    question: question.question,
    answer: question.answer ?? "",
    options: question.options,
    correctOptions: question.correctOptions,
    items: question.items,
    pairs,
    blanks: question.blanks,
    wordBank: question.wordBank,
    explanation: question.explanation,
    incorrectExplanation: question.incorrectExplanation,
    tutor: question.tutor,
    difficulty,
    concept: question.concept,
    hint: question.hint,
    tags: question.tags,
  };
}

function QuestionList({
  questions,
  showAnswers = true,
  deckView = false,
  interactive = false,
}: {
  questions: SharedQuestion[];
  showAnswers?: boolean;
  deckView?: boolean;
  interactive?: boolean;
}) {
  if (!questions.length) {
    return <p className="text-sm text-muted-foreground">No questions in this resource.</p>;
  }

  return (
    <ol className="space-y-3">
      {questions.map((question, index) => (
        <li
          key={question.id}
          className={deckView ? "panel p-5" : "rounded-xl border border-border bg-card p-4"}
        >
          {(() => {
            const practiceQuestion = interactive ? practiceQuestionFromShare(question) : null;
            // Static preview: MC/MS options show in a seeded shuffle
            // (seed = question id) so a re-open shows the same order.
            // The answer reveal below shows answer text, so it needs
            // no change. The other lists shuffle the same way — ordering
            // items in stored order ARE the answer, and matching lefts in
            // stored order pair 1→A — so they get the same seeded shuffle
            // (matching lefts and rights independently). The pairs table
            // shows the left→right mapping itself, so only its row order
            // shuffles.
            const displayOptions =
              (question.type === "multiple-choice" ||
                question.type === "multiple-select") &&
              question.options
                ? seededShuffle(question.options, question.id)
                : question.options;
            const displayItems = question.items
              ? shuffleDisplayList(question.items, `${question.id}-order`)
              : undefined;
            const displayWordBank = question.wordBank
              ? shuffleDisplayList(question.wordBank, `${question.id}-bank`)
              : undefined;
            const displayPairs = question.pairs
              ? shuffleDisplayList(question.pairs, `${question.id}-pairs`)
              : undefined;
            const displayMatchingLeft = question.matchingLeft
              ? shuffleDisplayList(question.matchingLeft, `${question.id}-match-left`)
              : undefined;
            const displayMatchingRight = question.matchingRight
              ? shuffleDisplayList(question.matchingRight, `${question.id}-match`)
              : undefined;
            return (
              <div className="flex items-start gap-3">
                <span className="grid size-7 shrink-0 place-items-center rounded-full bg-primary/10 text-xs font-semibold text-primary">
                  {index + 1}
                </span>
                <div className="min-w-0 flex-1 space-y-3">
                  {deckView && (
                    <div className="flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
                      <Badge variant="outline" className="capitalize">
                        {question.type.replaceAll("-", " ")}
                      </Badge>
                      <Badge variant="outline" className="capitalize">
                        {question.difficulty}
                      </Badge>
                      {question.concept && <Badge variant="secondary">{question.concept}</Badge>}
                      {question.tags?.map((tag) => (
                        <Badge key={tag} variant="outline">
                          #{tag}
                        </Badge>
                      ))}
                    </div>
                  )}
                  {practiceQuestion ? (
                    <div className="space-y-3">
                      <p className="text-sm font-medium leading-6">
                        <MathText text={question.question} />
                      </p>
                      <QuestionPractice question={practiceQuestion} />
                    </div>
                  ) : (
                    <>
                      <p className="text-sm font-medium leading-6">
                        <MathText text={question.question} />
                      </p>
                      {displayOptions && (
                        <ul className="space-y-1.5 pl-1 text-sm text-muted-foreground">
                          {displayOptions.map((option, optionIndex) => (
                            <li key={`${optionIndex}-${option}`} className="flex gap-2">
                              <span className="shrink-0">
                                {question.type === "multiple-select"
                                  ? "☐"
                                  : `${String.fromCharCode(65 + optionIndex)}.`}
                              </span>
                              <MathText text={option} />
                            </li>
                          ))}
                        </ul>
                      )}
                      {question.type === "true-false" && (
                        <p className="space-x-4 text-sm text-muted-foreground">
                          <span>○ True</span>
                          <span>○ False</span>
                        </p>
                      )}
                      {displayWordBank && (
                        <p className="rounded-lg bg-muted/40 p-3 text-sm text-muted-foreground">
                          <span className="font-medium text-foreground">Word bank: </span>
                          {displayWordBank.join(" · ")}
                        </p>
                      )}
                      {displayItems && (
                        <ol className="space-y-1.5 pl-5 text-sm text-muted-foreground">
                          {displayItems.map((item, itemIndex) => (
                            <li key={`${itemIndex}-${item}`}>
                              <MathText text={item} />
                            </li>
                          ))}
                        </ol>
                      )}
                      {displayPairs && (
                        <dl className="grid gap-1 text-sm sm:grid-cols-2">
                          {displayPairs.map((pair, pairIndex) => (
                            <div
                              key={`${pairIndex}-${pair.left}`}
                              className="rounded-lg bg-muted/40 p-2"
                            >
                              <dt className="font-medium">{pair.left}</dt>
                              <dd className="text-muted-foreground">{pair.right}</dd>
                            </div>
                          ))}
                        </dl>
                      )}
                      {displayMatchingLeft && displayMatchingRight && (
                        <div className="grid gap-4 text-sm sm:grid-cols-2">
                          <ol className="space-y-1.5">
                            {displayMatchingLeft.map((item, itemIndex) => (
                              <li
                                key={`${itemIndex}-${item}`}
                                className="rounded-lg bg-muted/40 p-2"
                              >
                                {item}
                              </li>
                            ))}
                          </ol>
                          <ol className="space-y-1.5">
                            {displayMatchingRight.map((item, itemIndex) => (
                              <li
                                key={`${itemIndex}-${item}`}
                                className="rounded-lg bg-muted/40 p-2"
                              >
                                {String.fromCharCode(65 + itemIndex)}. {item}
                              </li>
                            ))}
                          </ol>
                        </div>
                      )}
                      {showAnswers && (question.answer || question.correctOptions?.length) && (
                        <details className="shared-answer-details rounded-lg bg-muted/40 px-3 py-2 text-sm">
                          <summary className="cursor-pointer font-medium">Show answer</summary>
                          <div className="mt-2 space-y-2 text-muted-foreground">
                            <p className="whitespace-pre-wrap">
                              {question.type === "multiple-select"
                                ? question.correctOptions?.join(", ")
                                : question.answer}
                            </p>
                            {question.explanation && (
                              <p className="border-t border-border pt-2">{question.explanation}</p>
                            )}
                            {question.incorrectExplanation && (
                              <p className="border-t border-border pt-2">
                                Common mistake: {question.incorrectExplanation}
                              </p>
                            )}
                            {question.tutor?.simple && (
                              <p className="border-t border-border pt-2">
                                In simple terms: {question.tutor.simple}
                              </p>
                            )}
                            {question.tutor?.mnemonic && (
                              <p className="border-t border-border pt-2">
                                Memory hook: {question.tutor.mnemonic}
                              </p>
                            )}
                            {question.tutor?.example && (
                              <p className="border-t border-border pt-2">
                                Example: {question.tutor.example}
                              </p>
                            )}
                            {question.tutor?.whyCorrect && (
                              <p className="border-t border-border pt-2">
                                Why it is correct: {question.tutor.whyCorrect}
                              </p>
                            )}
                            {question.tutor?.whyWrong?.map((entry) => (
                              <p key={entry.option} className="border-t border-border pt-2">
                                {entry.option}: {entry.why}
                              </p>
                            ))}
                          </div>
                        </details>
                      )}
                    </>
                  )}
                  {question.concept && (
                    <Badge variant="outline" className="text-[10px]">
                      {question.concept}
                    </Badge>
                  )}
                </div>
              </div>
            );
          })()}
        </li>
      ))}
    </ol>
  );
}

function ContentBlocks({
  blocks,
  theme,
  headingPrefixBase,
  accent,
}: {
  blocks: SharedBlock[];
  theme: ExamTheme;
  headingPrefixBase?: string;
  /** Resource colour, so the markdown accent matches the article chrome. */
  accent?: string;
}) {
  return (
    <div className="space-y-4">
      {blocks.map((block) => {
        if (isContentBlockType(block.type) && block.content) {
          const courseBlock: CourseBlock = {
            id: block.id,
            type: block.type,
            title: block.title,
            markdown: block.markdown,
            content: buildContentData(block.type, block.content),
          };
          return <ContentBlockView key={block.id} block={courseBlock} />;
        }
        if (block.type === "divider") {
          return <hr key={block.id} className="border-border" />;
        }
        if (block.type === "image" && block.url) {
          return (
            <figure key={block.id} className="space-y-2">
              <img
                src={block.url}
                referrerPolicy="no-referrer"
                alt={block.alt ?? ""}
                className="mx-auto max-h-[34rem] max-w-full rounded-xl object-contain"
                loading="lazy"
              />
              {block.caption && (
                <figcaption className="text-center text-xs text-muted-foreground">
                  {block.caption}
                </figcaption>
              )}
            </figure>
          );
        }
        if (block.markdown) {
          const content = (
            <ModuleMarkdownText
              markdown={block.markdown}
              accent={accent}
              theme={theme}
              headingPrefix={
                block.type === "markdown" && headingPrefixBase
                  ? `${headingPrefixBase}-block-${block.id}`
                  : undefined
              }
              suggestedHighlights={block.highlightedText}
              className="text-sm sm:text-base"
            />
          );
          if (block.type === "callout" || block.type === "example") {
            return (
              <aside key={block.id} className="border-l-4 border-primary/60 bg-primary/5 px-4 py-3 sm:px-5">
                {block.title && <h3 className="mb-2 font-semibold">{block.title}</h3>}
                {content}
              </aside>
            );
          }
          return <div key={block.id}>{content}</div>;
        }
        if (block.title) {
          return (
            <p key={block.id} className="rounded-lg bg-muted/40 p-3 text-sm text-muted-foreground">
              {block.title}
            </p>
          );
        }
        return null;
      })}
    </div>
  );
}

function useActiveSection(ids: string[]) {
  const [activeId, setActiveId] = useState<string | undefined>(undefined);
  useEffect(() => {
    if (ids.length === 0) return;
    const visible = new Set<string>();
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) visible.add(entry.target.id);
          else visible.delete(entry.target.id);
        }
        const next = ids.find((id) => visible.has(id));
        if (next) setActiveId(next);
      },
      { rootMargin: "-15% 0px -70% 0px" },
    );
    for (const id of ids) {
      const element = document.getElementById(id);
      if (element) observer.observe(element);
    }
    return () => observer.disconnect();
  }, [ids]);
  return activeId;
}

function ModuleOutline({
  headings,
  activeId,
}: {
  headings: { id: string; level: number; text: string }[];
  activeId?: string;
}) {
  return (
    <nav aria-label="Module contents">
      <h2 className="font-display text-sm font-semibold">In this module</h2>
      <ol className="mt-2 space-y-1">
        {headings.map((heading) => (
          <li
            key={heading.id}
            className={
              heading.level === 3
                ? "pl-4"
                : heading.level === 4
                  ? "pl-6"
                  : heading.level === 5
                    ? "pl-8"
                    : heading.level === 6
                      ? "pl-10"
                      : undefined
            }
          >
            <a
              href={`#${heading.id}`}
              className={
                activeId === heading.id
                  ? "text-sm font-semibold text-foreground"
                  : "text-sm text-muted-foreground hover:text-foreground"
              }
            >
              {heading.text}
            </a>
          </li>
        ))}
      </ol>
    </nav>
  );
}

/**
 * Accent as readable text: mix the course colour 65% toward the page
 * foreground, so a dark accent lightens on a dark surface (and a light
 * accent deepens on a light one). Pure CSS — it follows the shared
 * light/dark toggle with no JS, since --foreground flips with the theme.
 */
function accentText(accent: string): string {
  return `color-mix(in srgb, ${accent} 65%, var(--foreground))`;
}

function CourseOutline({
  objectives,
  modules,
  courseAccent,
  finalExamTitle,
  activeId,
}: {
  objectives: string[];
  modules: NonNullable<SharedResource["payload"]["modules"]>;
  courseAccent: string;
  finalExamTitle?: string;
  activeId?: string;
}) {
  return (
    <div className="space-y-6">
      {objectives.length > 0 && (
        <section>
          <div className="flex items-center gap-2">
            <Target className="size-4 text-primary" />
            <h2 className="font-display text-base font-semibold">What you'll learn</h2>
          </div>
          <ul className="mt-4 space-y-2.5 text-sm leading-6 text-muted-foreground">
            {objectives.map((objective, objectiveIndex) => (
              <li key={`${objectiveIndex}-${objective}`} className="flex gap-2.5">
                <CheckCircle2 className="mt-1.5 size-3.5 shrink-0 text-success" />
                <MathText text={objective} />
              </li>
            ))}
          </ul>
        </section>
      )}
      <nav aria-label="Course outline">
        <h2 className="font-display text-base font-semibold">Course outline</h2>
        <div className="mt-3 space-y-1">
          {modules.map((courseModule, moduleIndex) => {
            const id = `course-module-${moduleIndex}`;
            return (
              <a
                key={`${courseModule.title}-${moduleIndex}`}
                href={`#${id}`}
                className={`press flex items-center gap-2 rounded-xl px-2.5 py-2 text-sm transition-colors hover:bg-surface-hover ${
                  activeId === id
                    ? "font-semibold text-foreground"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                <span
                  className="grid size-6 shrink-0 place-items-center rounded-lg text-[10px] font-semibold"
                  style={{
                    background: `color-mix(in oklab, ${courseAccent} 12%, transparent)`,
                    color: accentText(courseAccent),
                  }}
                >
                  {moduleIndex + 1}
                </span>
                <span className="min-w-0 flex-1 truncate">
                  <MathText text={courseModule.title} />
                </span>
                <span className="shrink-0 text-[10px]">{courseModule.lessons.length}</span>
              </a>
            );
          })}
          {finalExamTitle && (
            <a
              href="#course-final-exam"
              className={`press mt-2 flex items-center gap-2 rounded-xl px-2.5 py-2 text-sm transition-colors hover:bg-surface-hover ${
                activeId === "course-final-exam"
                  ? "font-semibold text-foreground"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              <GraduationCap className="size-4 shrink-0 text-primary" />
              <span className="min-w-0 flex-1 truncate">
                <MathText text={finalExamTitle} />
              </span>
            </a>
          )}
        </div>
      </nav>
    </div>
  );
}

export function SharedResourceView({
  resource,
  shareId,
  previewMode = false,
  onExitPreview,
}: {
  resource: SharedResource;
  shareId: string;
  previewMode?: boolean;
  onExitPreview?: () => void;
}) {
  const { state, hydrated, addDeck, addModule, updateModule, addCheatSheet, updateModuleProgress, recordSession } = useKnowly();
  const isDeck = resource.resourceType === "deck";
  const isCourse = resource.resourceType === "course";
  const isModule = resource.resourceType === "module";
  const isLesson = resource.resourceType === "lesson";
  const isCheatSheet = resource.resourceType === "cheat_sheet";
  const navigate = useNavigate();
  const [openModules, setOpenModules] = useState<Record<number, boolean>>({});
  const hasQuestions = Boolean(resource.payload.questions?.length);
  const viewerDeckId = `shared-${shareId}`;
  const hasViewerCopy = state.decks.some((deck) => deck.id === viewerDeckId);
  const copyStarted = useRef(false);
  const ensureDeckCopy = (forTool = false) => {
    if (hasViewerCopy || copyStarted.current) return true;
    if (!hydrated) {
      toast.info("The local library is still loading. Try again in a moment.");
      return false;
    }
    const copy = createViewerDeckCopy(resource, viewerDeckId);
    if (!copy.ok) {
      toast.error("This shared deck couldn't be added to your library.", {
        description: copy.error,
      });
      return false;
    }

    copyStarted.current = true;
    addDeck(copy.deck);
    if (copy.skippedQuestionCount > 0) {
      const count = copy.skippedQuestionCount;
      toast.info(`${count} malformed question${count === 1 ? " was" : "s were"} skipped.`, {
        description: "A copy with the remaining questions was added to your library.",
      });
    } else {
      toast.success(
        forTool
          ? "A copy was added to your library to open this study tool."
          : "A copy was added to your library.",
      );
    }
    return true;
  };
  const saveDeck = () => {
    if (hasViewerCopy) {
      toast.info("This shared deck is already in your library.");
      return;
    }
    ensureDeckCopy();
  };
  const openDeckTool = (tool: SharedDeckTool) => {
    if (!ensureDeckCopy(true)) return;
    switch (tool) {
      case "details":
        void navigate({ to: "/decks/$deckId", params: { deckId: viewerDeckId } });
        break;
      case "study":
        void navigate({
          to: "/study/$deckId",
          params: { deckId: viewerDeckId },
          search: { part: undefined, stageId: undefined, activityId: undefined },
        });
        break;
      case "arena":
        void navigate({ to: "/arena/$deckId", params: { deckId: viewerDeckId } });
        break;
      case "review":
        void navigate({ to: "/review", search: { deck: viewerDeckId } });
        break;
      case "weak-spots":
        void navigate({ to: "/review", search: { deck: viewerDeckId, mode: "weak" } });
        break;
      case "cram":
        void navigate({ to: "/cram", search: { deckId: viewerDeckId } });
        break;
      case "quiz":
        void navigate({ to: "/quiz", search: { deckId: viewerDeckId } });
        break;
      case "exam":
        void navigate({ to: "/exam", search: { deckId: viewerDeckId } });
        break;
      case "print":
        void navigate({ to: "/print", search: { deckId: viewerDeckId } });
        break;
      case "cards":
        void navigate({ to: "/cards", search: { deckId: viewerDeckId } });
        break;
    }
  };

  const viewerModuleId = `shared-${shareId}`;
  const hasViewerModuleCopy = state.modules.some((m) => m.id === viewerModuleId);
  const moduleCopyStarted = useRef(false);
  const ensureModuleCopy = (forTool = false): Module | null => {
    const existing = state.modules.find((m) => m.id === viewerModuleId);
    if (existing) {
      // A copy saved by an older client may have lost structured block
      // payloads; restore them from the snapshot, keeping local edits.
      const repaired = repairViewerModuleCopy(existing, resource);
      if (repaired) {
        updateModule(viewerModuleId, { blocks: repaired.blocks, updatedAt: repaired.updatedAt });
        toast.info("Your library copy was repaired with the full block content.");
        return repaired;
      }
      return existing;
    }
    if (moduleCopyStarted.current) {
      return state.modules.find((m) => m.id === viewerModuleId) ?? null;
    }
    if (!hydrated) {
      toast.info("The local library is still loading. Try again in a moment.");
      return null;
    }
    const copy = createViewerModuleCopy(resource, viewerModuleId);
    if (!copy.ok) {
      toast.error("This shared module couldn't be added to your library.", {
        description: copy.error,
      });
      return null;
    }

    moduleCopyStarted.current = true;
    addModule(copy.module);
    if (copy.skippedQuestionCount > 0) {
      const count = copy.skippedQuestionCount;
      toast.info(`${count} malformed question${count === 1 ? " was" : "s were"} skipped.`, {
        description: "A copy with the remaining questions was added to your library.",
      });
    } else {
      toast.success(
        forTool
          ? "A copy was added to your library to open this study tool."
          : "A copy was added to your library.",
      );
    }
    return copy.module;
  };
  const saveModule = () => {
    if (hasViewerModuleCopy) {
      toast.info("This shared module is already in your library.");
      return;
    }
    ensureModuleCopy();
  };
  const openModuleTool = (tool: SharedModuleTool) => {
    const module = ensureModuleCopy(true);
    if (!module) return;
    switch (tool) {
      case "details":
        void navigate({ to: "/modules/$moduleId", params: { moduleId: viewerModuleId } });
        break;
      case "print":
        void navigate({ to: "/modules/$moduleId/print", params: { moduleId: viewerModuleId } });
        break;
      case "export":
        void downloadModuleJson(module);
        break;
      case "complete":
        markModuleComplete(module, { updateModuleProgress, recordSession });
        break;
    }
  };

  // A shared lesson has no standalone library home — it lives inside a
  // course — so lessons are view-only: no copy function, no save button.
  const viewerCheatSheetId = `shared-${shareId}`;
  const hasViewerCheatSheetCopy = state.cheatSheets.some(
    (sheet) => sheet.id === viewerCheatSheetId,
  );
  const cheatSheetCopyStarted = useRef(false);
  const saveCheatSheet = () => {
    if (hasViewerCheatSheetCopy) {
      toast.info("This shared cheat sheet is already in your library.");
      return;
    }
    if (cheatSheetCopyStarted.current) return;
    if (!hydrated) {
      toast.info("The local library is still loading. Try again in a moment.");
      return;
    }
    const copy = createViewerCheatSheetCopy(resource, viewerCheatSheetId);
    if (!copy.ok) {
      toast.error("This shared cheat sheet couldn't be added to your library.", {
        description: copy.error,
      });
      return;
    }

    cheatSheetCopyStarted.current = true;
    addCheatSheet(copy.sheet);
    toast.success("A copy was added to your library.");
  };

  const { payload } = resource;
  const theme = documentTheme(payload.theme);
  const isPrintExam = payload.resourceType === "print_exam";
  const resourceLabel = {
    deck: "Shared deck",
    module: "Shared module",
    course: "Shared course",
    practice_quiz: "Practice quiz",
    print_exam: "Print exam",
    lesson: "Shared lesson",
    cheat_sheet: "Shared cheat sheet",
  }[payload.resourceType];
  const description = isDeck
    ? [payload.subject, `${payload.questions?.length ?? 0} questions`].filter(Boolean).join(" · ")
    : isModule
      ? (payload.subject ?? "Shared learning resource")
      : isCheatSheet
        ? [
            payload.subject,
            `${payload.sections?.length ?? 0} sections`,
            `${payload.sections?.reduce((count, section) => count + section.points.length, 0) ?? 0} key points`,
          ]
            .filter(Boolean)
            .join(" · ")
        : (payload.description ??
          [payload.subject, "Shared learning resource"].filter(Boolean).join(" · "));
  const showExamAnswers = payload.examDetails?.includeAnswerKey ?? true;
  const courseModules = payload.modules ?? [];
  const courseLessonCount = courseModules.reduce(
    (count, courseModule) => count + courseModule.lessons.length,
    0,
  );
  const courseQuestionCount =
    courseModules.reduce(
      (count, courseModule) =>
        count +
        courseModule.lessons.reduce(
          (lessonCount, lesson) => lessonCount + lesson.questions.length,
          0,
        ) +
        (courseModule.quiz?.questions.length ?? 0),
      0,
    ) + (payload.finalExam?.questions.length ?? 0);
  const courseAccent = payload.color ?? "var(--primary)";
  const moduleHeadings = useMemo(
    () =>
      isModule
        ? (payload.blocks ?? []).flatMap((block) =>
            block.type === "markdown"
              ? extractModuleHeadings(block.markdown ?? "", `shared-module-block-${block.id}`)
              : [],
          )
        : [],
    [isModule, payload.blocks],
  );
  const moduleObjectives = useMemo(
    () =>
      payload.objectives ??
      (payload.description
        ? payload.description.split("\n").map((s) => s.trim()).filter(Boolean)
        : []),
    [payload.objectives, payload.description],
  );
  const moduleHeadingIds = useMemo(
    () => moduleHeadings.map((heading) => heading.id),
    [moduleHeadings],
  );
  const activeModuleHeadingId = useActiveSection(moduleHeadingIds);
  const courseSectionIds = useMemo(
    () => [
      ...courseModules.map((_, index) => `course-module-${index}`),
      ...(payload.finalExam ? ["course-final-exam"] : []),
    ],
    [courseModules, payload.finalExam],
  );
  const activeCourseSectionId = useActiveSection(courseSectionIds);
  const hasCourseOutline =
    courseModules.length > 0 ||
    Boolean(payload.finalExam) ||
    (payload.objectives?.length ?? 0) > 0;
  const printCourse = () => {
    const previousOpenModules = openModules;
    setOpenModules(Object.fromEntries(courseModules.map((_, index) => [index, true])));
    window.setTimeout(() => {
      window.print();
      setOpenModules(previousOpenModules);
    }, 0);
  };
  const stagedQuestionIds = new Set(
    payload.stages?.flatMap((stage) =>
      stage.activities.flatMap((activity) => activity.questionIds),
    ) ?? [],
  );
  const unassignedDeckQuestions =
    payload.resourceType === "deck" && payload.stages?.length
      ? (payload.questions ?? []).filter((question) => !stagedQuestionIds.has(question.id))
      : [];

  return (
    <AppShell
      sharedView={
        isDeck
          ? { kind: "deck", deckId: viewerDeckId, onNavigate: openDeckTool }
          : isModule
            ? { kind: "module", moduleId: viewerModuleId, onNavigate: openModuleTool }
            : true
      }
    >
      <div className="mx-auto w-full max-w-[1500px]">
        {!isCourse && (
          <PageHeader
            title={resource.title}
            description={description}
            action={
              <div className="print-hide flex flex-wrap items-center gap-2">
                {/* Shared views default light; the recipient picks explicitly. */}
                <SharedThemeToggle />
                {previewMode && (
                  <>
                    <Badge variant="secondary">DEV preview · link not published</Badge>
                    <Button type="button" variant="outline" onClick={onExitPreview}>
                      <ArrowLeft className="size-4" />
                      Back to content
                    </Button>
                  </>
                )}
                {isDeck && (
                  <>
                    <Button
                      type="button"
                      onClick={() => openDeckTool("study")}
                      disabled={!hasQuestions}
                    >
                      <Play className="size-4" />
                      Study
                    </Button>
                    <Button
                      type="button"
                      variant="secondary"
                      onClick={() => openDeckTool("quiz")}
                      disabled={!hasQuestions}
                    >
                      <BrainCircuit className="size-4" />
                      Quiz
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => openDeckTool("arena")}
                      disabled={!hasQuestions}
                    >
                      <Swords className="size-4" />
                      Arena
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => openDeckTool("print")}
                      disabled={!hasQuestions}
                    >
                      <Printer className="size-4" />
                      Print exam
                    </Button>
                    <Button type="button" variant="outline" onClick={() => window.print()}>
                      <Printer className="size-4" />
                      Print deck
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      onClick={saveDeck}
                      disabled={!hydrated || !hasQuestions || hasViewerCopy}
                    >
                      <Library className="size-4" />
                      {hasViewerCopy ? "In my library" : "Add to my library"}
                    </Button>
                  </>
                )}
                {isModule && (
                  <>
                    <Button type="button" variant="outline" onClick={() => openModuleTool("print")}>
                      <Printer className="size-4" />
                      Print
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => openModuleTool("export")}
                    >
                      <Download className="size-4" />
                      Export JSON
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      onClick={saveModule}
                      disabled={!hydrated || hasViewerModuleCopy}
                    >
                      <Library className="size-4" />
                      {hasViewerModuleCopy ? "In my library" : "Add to my library"}
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => openModuleTool("complete")}
                      disabled={!hydrated}
                    >
                      <CheckCircle2 className="size-4" />
                      Mark complete
                    </Button>
                  </>
                )}
                {isCheatSheet && (
                  <Button
                    type="button"
                    variant="outline"
                    onClick={saveCheatSheet}
                    disabled={!hydrated || hasViewerCheatSheetCopy}
                  >
                    <Library className="size-4" />
                    {hasViewerCheatSheetCopy ? "In my library" : "Add to my library"}
                  </Button>
                )}
                {!isDeck && !isModule && (
                  <Button type="button" variant="outline" onClick={() => window.print()}>
                    <Printer className="size-4" />
                    Print resource
                  </Button>
                )}
              </div>
            }
          />
        )}
        <article
          className={
            isDeck
              ? "shared-resource-article mx-auto max-w-5xl space-y-6"
              : isCourse
                ? "shared-resource-article w-full space-y-6"
                : isModule
                  ? "shared-resource-article mx-auto w-full max-w-6xl space-y-8"
                  : "shared-resource-article mx-auto max-w-5xl overflow-hidden rounded-[28px] border-2 border-border bg-card shadow-[5px_5px_0_var(--border)]"
          }
        >
          {isCourse ? (
            <section className="space-y-6">
              <div className="min-w-0">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <BookOpen className="size-4 text-primary" />
                      <span className="text-xs font-semibold text-muted-foreground">
                        Knowly · Shared course
                      </span>
                      {previewMode && <Badge variant="secondary">DEV preview</Badge>}
                    </div>
                    <div className="print-hide flex flex-wrap items-center gap-2">
                      {/* Shared views default light; the recipient picks explicitly. */}
                      <SharedThemeToggle size="sm" />
                      {previewMode && (
                        <Button type="button" variant="outline" size="sm" onClick={onExitPreview}>
                          <ArrowLeft className="size-4" />
                          Back to content
                        </Button>
                      )}
                      <Button type="button" variant="outline" size="sm" onClick={printCourse}>
                        <Printer className="size-4" />
                        Print course
                      </Button>
                    </div>
                  </div>

                  <div className="flex items-start gap-4">
                    <span className="grid size-16 shrink-0 place-items-center rounded-2xl bg-foreground/10 text-4xl">
                      {payload.emoji || "📘"}
                    </span>
                    <div className="min-w-0">
                      {(payload.subject || payload.level) && (
                        <p className="flex flex-wrap items-center gap-2 text-xs font-semibold text-muted-foreground">
                          {payload.subject && <span>{payload.subject}</span>}
                          {payload.subject && payload.level && <span aria-hidden>·</span>}
                          {payload.level && <span>{payload.level}</span>}
                        </p>
                      )}
                      <h1 className="mt-2 max-w-3xl font-display text-3xl font-semibold leading-tight tracking-tight sm:text-4xl">
                        <MathText text={resource.title} />
                      </h1>
                      {payload.description && (
                        <p className="mt-3 max-w-2xl text-sm leading-6 text-muted-foreground">
                          <MathText text={payload.description} />
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    {courseModules.length > 0 && (
                      <Button asChild size="lg" className="rounded-xl">
                        <a href="#course-module-0">
                          <Play className="size-4 fill-current" />
                          Start learning
                        </a>
                      </Button>
                    )}
                    {payload.tags?.map((tag) => (
                      <Badge key={tag} variant="secondary" className="self-center">
                        #{tag}
                      </Badge>
                    ))}
                  </div>

                  <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-muted-foreground">
                    <span className="inline-flex items-center gap-1.5">
                      <Layers className="size-3.5" /> {courseModules.length} modules
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <BookOpenCheck className="size-3.5" /> {courseLessonCount} lessons
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <FileQuestion className="size-3.5" /> {courseQuestionCount} questions
                    </span>
                    {payload.estimatedMinutes ? (
                      <span className="inline-flex items-center gap-1.5">
                        <Clock3 className="size-3.5" /> {payload.estimatedMinutes} min
                      </span>
                    ) : null}
                  </div>
                </div>

            </section>
          ) : (
            <header
              className={
                isDeck
                  ? "shared-resource-header panel p-5 sm:p-7"
                  : isModule
                    ? "shared-resource-header"
                    : "shared-resource-header border-b-2 border-border bg-muted/20 p-5 sm:p-9"
              }
            >
              <div className="flex flex-wrap items-center gap-2">
                <BookOpen className="size-4 text-primary" />
                <span className="text-xs font-semibold text-muted-foreground">
                  {isDeck
                    ? "Knowly · Deck preview"
                    : isModule
                      ? "Knowly · Module preview"
                      : "Knowly · Shared resource"}
                </span>
                {!isDeck && <Badge variant="outline">{resourceLabel}</Badge>}
              </div>
              {isDeck && (payload.tags?.length ?? 0) > 0 && (
                <div className="mt-4 flex flex-wrap gap-2">
                  {payload.tags?.map((tag) => (
                    <Badge key={tag} variant="secondary">
                      #{tag}
                    </Badge>
                  ))}
                </div>
              )}
              {!isDeck && payload.subject && (
                <p className="mt-2 text-xs font-semibold text-muted-foreground">
                  {payload.subject}
                </p>
              )}
              {isDeck && payload.description && (
                <p className="mt-4 max-w-3xl text-sm leading-6 text-muted-foreground">
                  {payload.description}
                </p>
              )}
            </header>
          )}

          <div
            className={
              isDeck ? "space-y-6" : isCourse ? "space-y-8" : isModule ? "space-y-8" : "space-y-8 p-5 sm:p-9"
            }
          >
            {payload.stages?.map((stage, index) => {
              const stageQuestionIds = new Set(
                stage.activities.flatMap((activity) => activity.questionIds),
              );
              const stageQuestions = (payload.questions ?? []).filter((question) =>
                stageQuestionIds.has(question.id),
              );
              return (
                <section
                  key={`${stage.title}-${index}`}
                  className={isDeck ? "panel space-y-4 p-5 sm:p-7" : "space-y-4"}
                >
                  <div>
                    <p className="text-xs font-semibold text-primary">
                      Learning Path · Stage {index + 1}
                    </p>
                    <h2 className="mt-1 font-display text-xl font-semibold">{stage.title}</h2>
                    <p className="mt-1 text-sm text-muted-foreground">{stage.purpose}</p>
                    {stage.description && (
                      <p className="mt-2 text-sm leading-6 text-muted-foreground">
                        {stage.description}
                      </p>
                    )}
                    {stage.concepts.length > 0 && (
                      <p className="mt-2 text-xs text-muted-foreground">
                        Concepts: {stage.concepts.join(" · ")}
                      </p>
                    )}
                    {stage.objectives.length > 0 && (
                      <ul className="mt-3 list-disc space-y-1 pl-5 text-sm text-muted-foreground">
                        {stage.objectives.map((objective, objectiveIndex) => (
                          <li key={`${objectiveIndex}-${objective}`}>{objective}</li>
                        ))}
                      </ul>
                    )}
                  </div>
                  {stage.activities.length > 0 && (
                    <ul className="grid gap-2 sm:grid-cols-2">
                      {stage.activities.map((activity, activityIndex) => (
                        <li
                          key={`${activity.title}-${activityIndex}`}
                          className="rounded-xl border border-border bg-card p-3"
                        >
                          <p className="text-sm font-medium">{activity.title}</p>
                          <p className="mt-1 text-xs text-muted-foreground">
                            {activity.description || activity.objective || activity.type}
                          </p>
                        </li>
                      ))}
                    </ul>
                  )}
                  {stageQuestions.length > 0 && (
                    <QuestionList questions={stageQuestions} deckView={isDeck} />
                  )}
                </section>
              );
            })}

            {unassignedDeckQuestions.length > 0 && (
              <section className={isDeck ? "panel space-y-4 p-5 sm:p-7" : "space-y-4"}>
                <h2 className="font-display text-xl font-semibold">Additional practice</h2>
                <QuestionList questions={unassignedDeckQuestions} deckView />
              </section>
            )}

            {payload.resourceType === "deck" && !payload.stages?.length && payload.questions && (
              <section className="panel space-y-4 p-5 sm:p-7">
                <h2 className="font-display text-xl font-semibold">Questions</h2>
                <QuestionList questions={payload.questions} deckView />
              </section>
            )}

            {payload.resourceType === "module" && (
              <div
                className={
                  moduleHeadings.length > 0
                    ? "lg:grid lg:grid-cols-[240px_minmax(0,1fr)] lg:gap-10"
                    : undefined
                }
              >
                {moduleHeadings.length > 0 && (
                  <>
                    <aside className="hidden lg:block">
                      <div className="sticky top-24">
                        <ModuleOutline
                          headings={moduleHeadings}
                          activeId={activeModuleHeadingId}
                        />
                      </div>
                    </aside>
                    <details className="mb-6 lg:hidden">
                      <summary className="cursor-pointer text-sm font-semibold text-primary">
                        Contents
                      </summary>
                      <div className="mt-3">
                        <ModuleOutline
                          headings={moduleHeadings}
                          activeId={activeModuleHeadingId}
                        />
                      </div>
                    </details>
                  </>
                )}
                <div className="min-w-0 space-y-8">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                    {payload.estimatedMinutes ? (
                      <span className="inline-flex items-center gap-1">
                        <Clock3 className="size-3.5" /> {payload.estimatedMinutes} min
                      </span>
                    ) : null}
                    <span className="inline-flex items-center gap-1">
                      <FileQuestion className="size-3.5" /> {payload.questions?.length ?? 0}{" "}
                      questions
                    </span>
                    <Badge variant="outline">
                      {state.moduleProgress[viewerModuleId]?.status ?? "not-started"}
                    </Badge>
                  </div>
                  {moduleObjectives.length > 0 && (
                    <section>
                      <h3 className="font-display text-sm font-semibold">Objectives</h3>
                      <ul className="mt-2 space-y-1 pl-1.5 text-sm">
                        {moduleObjectives.map((objective, objectiveIndex) => (
                          <li
                            key={`${objectiveIndex}-${objective}`}
                            className="flex items-start gap-2"
                          >
                            <CheckCircle2 className="mt-0.5 size-4 text-success" />
                            <span className="min-w-0">
                              <MathText text={objective} />
                            </span>
                          </li>
                        ))}
                      </ul>
                    </section>
                  )}
                  {payload.blocks && (
                    <ContentBlocks
                      blocks={payload.blocks}
                      theme={theme}
                      accent={payload.color}
                      headingPrefixBase="shared-module"
                    />
                  )}
                  {payload.questions && (
                    <section className="space-y-4">
                      <h2 className="font-display text-xl font-semibold">Practice</h2>
                      <QuestionList questions={payload.questions} interactive />
                    </section>
                  )}
                </div>
              </div>
            )}

            {payload.resourceType === "course" && (
              <div
                className={
                  hasCourseOutline
                    ? "lg:grid lg:grid-cols-[240px_minmax(0,1fr)] lg:gap-10"
                    : undefined
                }
              >
                {hasCourseOutline && (
                  <>
                    <aside className="hidden lg:block">
                      <div className="sticky top-24">
                        <CourseOutline
                          objectives={payload.objectives ?? []}
                          modules={courseModules}
                          courseAccent={courseAccent}
                          finalExamTitle={payload.finalExam?.title}
                          activeId={activeCourseSectionId}
                        />
                      </div>
                    </aside>
                    <details className="mb-6 lg:hidden">
                      <summary className="cursor-pointer text-sm font-semibold text-primary">
                        Contents
                      </summary>
                      <div className="mt-3">
                        <CourseOutline
                          objectives={payload.objectives ?? []}
                          modules={courseModules}
                          courseAccent={courseAccent}
                          finalExamTitle={payload.finalExam?.title}
                          activeId={activeCourseSectionId}
                        />
                      </div>
                    </details>
                  </>
                )}
                <section className="min-w-0">
                  <div className="mb-4 flex flex-wrap items-end justify-between gap-2">
                    <div>
                      <h2 className="font-display text-2xl font-semibold tracking-tight">
                        Curriculum
                      </h2>
                      <p className="mt-1 text-sm text-muted-foreground">
                        Explore each module, read the lessons, and check your understanding.
                      </p>
                    </div>
                    <Badge variant="outline">{courseModules.length} modules</Badge>
                  </div>

                  <div className="space-y-10">
                    {courseModules.map((courseModule, moduleIndex) => {
                      const open = openModules[moduleIndex] ?? moduleIndex === 0;
                      return (
                        <section
                          id={`course-module-${moduleIndex}`}
                          key={`${courseModule.title}-${moduleIndex}`}
                          className="scroll-mt-24"
                        >
                          <button
                            type="button"
                            onClick={() =>
                              setOpenModules((current) => ({
                                ...current,
                                [moduleIndex]: !open,
                              }))
                            }
                            aria-expanded={open}
                            className="press flex w-full items-center gap-3 border-b border-border pb-3 text-left"
                          >
                            <span
                              className="grid size-11 shrink-0 place-items-center rounded-2xl text-sm font-semibold"
                              style={{
                                background: `color-mix(in oklab, ${courseAccent} 12%, transparent)`,
                                color: accentText(courseAccent),
                              }}
                            >
                              {String(moduleIndex + 1).padStart(2, "0")}
                            </span>
                            <span className="min-w-0 flex-1">
                              <span className="font-display text-base font-semibold">
                                <MathText text={courseModule.title} />
                              </span>
                              <span className="mt-0.5 block text-xs text-muted-foreground">
                                {courseModule.lessons.length} lessons
                                {courseModule.quiz ? " · module quiz" : ""}
                              </span>
                            </span>
                            <ChevronDown
                              aria-hidden
                              className={`size-4 shrink-0 text-muted-foreground transition-transform ${
                                open ? "rotate-180" : ""
                              }`}
                            />
                          </button>

                          {open && (
                            <div className="mt-6 space-y-8">
                              {(courseModule.summary || courseModule.objectives.length > 0) && (
                                <div>
                                  {courseModule.summary && (
                                    <p className="text-sm leading-6 text-muted-foreground">
                                      <MathText text={courseModule.summary} />
                                    </p>
                                  )}
                                  {courseModule.objectives.length > 0 && (
                                    <ul className="mt-3 space-y-1.5 text-sm text-muted-foreground">
                                      {courseModule.objectives.map((objective, objectiveIndex) => (
                                        <li
                                          key={`${objectiveIndex}-${objective}`}
                                          className="flex gap-2"
                                        >
                                          <CheckCircle2 className="mt-1 size-3.5 shrink-0 text-success" />
                                          <MathText text={objective} />
                                        </li>
                                      ))}
                                    </ul>
                                  )}
                                </div>
                              )}
                              {courseModule.lessons.map((lesson, lessonIndex) => (
                                <article
                                  id={`course-lesson-${moduleIndex}-${lessonIndex}`}
                                  key={`${lesson.title}-${lessonIndex}`}
                                  className="document-reading scroll-mt-24"
                                  data-document-theme={theme}
                                  style={documentThemeStyle(theme, "screen", courseAccent)}
                                >
                                  <header className="document-reading-header">
                                    <div className="flex flex-wrap items-center gap-2">
                                      <Badge variant="outline">Lesson {lessonIndex + 1}</Badge>
                                      {lesson.estimatedMinutes ? (
                                        <Badge variant="outline">
                                          <Clock3 className="mr-1 size-3" />
                                          {lesson.estimatedMinutes} min
                                        </Badge>
                                      ) : null}
                                      {lesson.objectives.length > 0 && (
                                        <span className="text-xs text-muted-foreground">
                                          {lesson.objectives.length} learning objectives
                                        </span>
                                      )}
                                    </div>
                                    <h3 className="mt-3 font-display text-xl font-semibold">
                                      <MathText text={lesson.title} />
                                    </h3>
                                    {lesson.summary && (
                                      <p className="mt-2 max-w-3xl text-sm leading-7 text-muted-foreground">
                                        <MathText text={lesson.summary} />
                                      </p>
                                    )}
                                  </header>
                                  <div className="document-reading-panel mt-4 space-y-5">
                                    {lesson.objectives.length > 0 && (
                                      <ul className="space-y-1.5 text-sm text-muted-foreground">
                                        {lesson.objectives.map((objective, objectiveIndex) => (
                                          <li
                                            key={`${objectiveIndex}-${objective}`}
                                            className="flex gap-2"
                                          >
                                            <span className="mt-2 size-1.5 shrink-0 rounded-full bg-primary" />
                                            <MathText text={objective} />
                                          </li>
                                        ))}
                                      </ul>
                                    )}
                                    <ContentBlocks
                                      blocks={lesson.blocks}
                                      theme={theme}
                                      accent={courseAccent}
                                    />
                                    {lesson.questions.length > 0 && (
                                      <section className="border-t border-border pt-5">
                                        <div className="mb-4 flex items-center gap-2">
                                          <span className="grid size-8 place-items-center rounded-xl bg-primary/10 text-primary">
                                            <CheckCircle2 className="size-4" />
                                          </span>
                                          <div>
                                            <h4 className="font-display text-lg font-semibold">
                                              Check your understanding
                                            </h4>
                                            <p className="text-xs text-muted-foreground">
                                              Try the checkpoints to see what you know.
                                            </p>
                                          </div>
                                        </div>
                                        <QuestionList questions={lesson.questions} interactive />
                                      </section>
                                    )}
                                  </div>
                                </article>
                              ))}
                              {courseModule.quiz && (
                                <section
                                  id={`course-module-quiz-${moduleIndex}`}
                                  className="scroll-mt-24"
                                >
                                  <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                                    <div className="flex items-center gap-3">
                                      <span className="grid size-9 place-items-center rounded-xl bg-primary/10 text-primary">
                                        <FileQuestion className="size-4" />
                                      </span>
                                      <div>
                                        <h3 className="font-display font-semibold">
                                          <MathText text={courseModule.quiz.title} />
                                        </h3>
                                        <p className="text-xs text-muted-foreground">
                                          {courseModule.quiz.questions.length} questions
                                          {courseModule.quiz.passingScore !== undefined
                                            ? ` · pass at ${courseModule.quiz.passingScore}%`
                                            : ""}
                                        </p>
                                      </div>
                                    </div>
                                  </div>
                                  <QuestionList
                                    questions={courseModule.quiz.questions}
                                    interactive
                                  />
                                </section>
                              )}
                            </div>
                          )}
                        </section>
                      );
                    })}
                  </div>

                  {payload.finalExam && (
                    <section id="course-final-exam" className="mt-8 scroll-mt-24">
                      <div>
                        <div className="mb-4 flex items-center gap-3">
                          <span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-primary/12 text-primary">
                            <GraduationCap className="size-5" />
                          </span>
                          <div>
                            <p className="text-xs font-semibold text-primary">
                              Final assessment
                            </p>
                            <h2 className="mt-0.5 font-display text-lg font-semibold">
                              <MathText text={payload.finalExam.title} />
                            </h2>
                            <p className="mt-0.5 text-xs text-muted-foreground">
                              {payload.finalExam.questions.length} questions
                              {payload.finalExam.passingScore !== undefined
                                ? ` · pass at ${payload.finalExam.passingScore}%`
                                : ""}
                            </p>
                          </div>
                        </div>
                        <QuestionList questions={payload.finalExam.questions} interactive />
                      </div>
                    </section>
                  )}
                </section>

              </div>
            )}

            {payload.finalExam && payload.resourceType !== "course" && (
              <section className="space-y-3">
                <h2 className="font-display text-xl font-semibold">{payload.finalExam.title}</h2>
                <QuestionList questions={payload.finalExam.questions} />
              </section>
            )}

            {payload.resourceType === "practice_quiz" && (
              <section className="space-y-4">
                <h2 className="font-display text-xl font-semibold">Practice quiz</h2>
                <QuestionList questions={payload.questions ?? []} />
              </section>
            )}

            {isPrintExam && (
              <section className="space-y-4">
                {payload.examDetails?.instructions && (
                  <p className="rounded-lg border-l-2 border-primary bg-muted/30 p-3 text-sm italic">
                    {payload.examDetails.instructions}
                  </p>
                )}
                <QuestionList questions={payload.questions ?? []} showAnswers={showExamAnswers} />
              </section>
            )}

            {isLesson && (
              <article
                className="document-reading scroll-mt-24"
                data-document-theme={theme}
                style={documentThemeStyle(theme, "screen", courseAccent)}
              >
                <header className="document-reading-header">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant="outline">Lesson</Badge>
                    {payload.estimatedMinutes ? (
                      <Badge variant="outline">
                        <Clock3 className="mr-1 size-3" />
                        {payload.estimatedMinutes} min
                      </Badge>
                    ) : null}
                    {(payload.objectives?.length ?? 0) > 0 && (
                      <span className="text-xs text-muted-foreground">
                        {payload.objectives?.length} learning objectives
                      </span>
                    )}
                  </div>
                  <h2 className="mt-3 font-display text-xl font-semibold">
                    <MathText text={resource.title} />
                  </h2>
                  {payload.description && (
                    <p className="mt-2 max-w-3xl text-sm leading-7 text-muted-foreground">
                      <MathText text={payload.description} />
                    </p>
                  )}
                </header>
                <div className="document-reading-panel mt-4 space-y-5">
                  {(payload.objectives?.length ?? 0) > 0 && (
                    <ul className="space-y-1.5 text-sm text-muted-foreground">
                      {payload.objectives?.map((objective, objectiveIndex) => (
                        <li key={`${objectiveIndex}-${objective}`} className="flex gap-2">
                          <span className="mt-2 size-1.5 shrink-0 rounded-full bg-primary" />
                          <MathText text={objective} />
                        </li>
                      ))}
                    </ul>
                  )}
                  {payload.blocks && (
                    <ContentBlocks blocks={payload.blocks} theme={theme} accent={courseAccent} />
                  )}
                  {(payload.questions?.length ?? 0) > 0 && (
                    <section className="border-t border-border pt-5">
                      <div className="mb-4 flex items-center gap-2">
                        <span className="grid size-8 place-items-center rounded-xl bg-primary/10 text-primary">
                          <CheckCircle2 className="size-4" />
                        </span>
                        <div>
                          <h3 className="font-display text-lg font-semibold">
                            Check your understanding
                          </h3>
                          <p className="text-xs text-muted-foreground">
                            Try the checkpoints to see what you know.
                          </p>
                        </div>
                      </div>
                      <QuestionList questions={payload.questions ?? []} interactive />
                    </section>
                  )}
                </div>
              </article>
            )}

            {isCheatSheet && (
              <section className="space-y-4">
                <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                  <span className="inline-flex items-center gap-1">
                    <Layers className="size-3.5" /> {payload.sections?.length ?? 0} sections
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <FileQuestion className="size-3.5" />{" "}
                    {payload.sections?.reduce(
                      (count, section) => count + section.points.length,
                      0,
                    ) ?? 0}{" "}
                    key points
                  </span>
                </div>
                {(payload.sections?.length ?? 0) === 0 ? (
                  <p className="text-sm text-muted-foreground">
                    This cheat sheet has no sections.
                  </p>
                ) : (
                  <div className="grid gap-4 sm:grid-cols-2">
                    {payload.sections?.map((section, sectionIndex) => (
                      <section
                        key={section.id}
                        className="rounded-xl border border-border bg-card p-4"
                      >
                        <h3 className="flex items-baseline gap-2 font-display text-sm font-semibold">
                          <span className="text-primary">{sectionIndex + 1}.</span>
                          <span className="min-w-0">
                            {section.title || "Untitled section"}
                          </span>
                        </h3>
                        <ul className="mt-2 space-y-1.5 text-sm leading-6 text-muted-foreground">
                          {section.points.map((point) => (
                            <li key={point.id} className="flex gap-2">
                              <span className="mt-2.5 size-1.5 shrink-0 rounded-full bg-primary" />
                              <span className="min-w-0">
                                {point.text.trim() ? (
                                  <CheatSheetPointText text={point.text} />
                                ) : (
                                  <span className="italic">Empty point</span>
                                )}
                              </span>
                            </li>
                          ))}
                        </ul>
                      </section>
                    ))}
                  </div>
                )}
              </section>
            )}
          </div>
          {!isDeck && (
            <footer className="shared-resource-footer border-t border-border px-5 py-4 text-center text-xs text-muted-foreground sm:px-9">
              Shared from Knowly · The owner controls access to this link
            </footer>
          )}
        </article>
      </div>
    </AppShell>
  );
}
