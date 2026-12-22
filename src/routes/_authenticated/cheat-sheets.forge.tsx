import { createFileRoute, Link } from "@tanstack/react-router";
import { copyText } from "@/lib/clipboard";
import { useEffect, useMemo, useRef, useState } from "react";
import { Copy, Download, ExternalLink, LayoutGrid, Sparkles, Wand2 } from "lucide-react";
import { toast } from "sonner";
import { AppPage } from "@/components/app-page";
import { PromptStudioNav } from "@/components/prompt-studio-nav";
import { ForgeBaseFields } from "@/components/forge-base-fields";
import { useForgeBase, useForgeSource } from "@/lib/use-forge-base";

import { PageHeader } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Slider } from "@/components/ui/slider";
import { Textarea } from "@/components/ui/textarea";
import {
  buildCheatSheetPrompt,
  cheatSheetSourceFromCourse,
  cheatSheetSourceFromModule,
  CHEAT_SHEET_DEFAULT_DETAIL,
  CHEAT_SHEET_DEFAULT_POINTS_PER_SECTION,
  CHEAT_SHEET_DEFAULT_SECTIONS,
  CHEAT_SHEET_DETAIL_OPTIONS,
  CHEAT_SHEET_POINTS_MAX,
  CHEAT_SHEET_POINTS_MIN,
  CHEAT_SHEET_SECTIONS_MAX,
  CHEAT_SHEET_SECTIONS_MIN,
  type CheatSheetDetail,
} from "@/lib/cheat-sheet-prompt";
import { clearCheatSheetPrefill, useCheatSheetPrefill } from "@/lib/cheat-sheet-prefill";
import { openImportPanel } from "@/lib/import-panel";
import { downloadOrShare } from "@/lib/download-or-share";
import { useKnowly } from "@/store/knowly";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/cheat-sheets/forge")({
  head: () => ({
    meta: [
      { title: "Prompt Forge — Cheat Sheet | Knowly" },
      {
        name: "description",
        content:
          "Turn a module or course into a strict cheat-sheet prompt for any LLM — copy it, run it, and bring the JSON back to print as a one-page revision card.",
      },
    ],
  }),
  component: CheatSheetForge,
});

function CheatSheetForge() {
  const { state } = useKnowly();
  const prefill = useCheatSheetPrefill();
  const { base, setBase } = useForgeBase();
  const forgeSource = useForgeSource(base);
  const [sourceType, setSourceType] = useState<"module" | "course">("module");
  const [sourceId, setSourceId] = useState(state.modules[0]?.id ?? "");
  const [sections, setSections] = useState(CHEAT_SHEET_DEFAULT_SECTIONS);
  const [pointsPerSection, setPointsPerSection] = useState(CHEAT_SHEET_DEFAULT_POINTS_PER_SECTION);
  // Length/detail: how much each point carries. Distinct from the counts,
  // and it applies in both modes — auto still decides the counts, but the
  // chosen detail level is always honoured.
  const [detail, setDetail] = useState<CheatSheetDetail>(CHEAT_SHEET_DEFAULT_DETAIL);
  // "Whatever you see fit": the model decides the shape — density, scope,
  // what to include and emphasise, and the layout. The manual controls
  // below stay in state (toggling back restores them) but are ignored
  // while this is on.
  const [auto, setAuto] = useState(false);
  const [selectedModuleIds, setSelectedModuleIds] = useState<string[] | null>(null);
  const [extra, setExtra] = useState("");

  // Mounts before hydration, so the initial source can seed empty.
  useEffect(() => {
    if (!sourceId && state.modules[0]) setSourceId(state.modules[0].id);
  }, [sourceId, state.modules]);

  // A module/course page asked for a cheat sheet from one specific item:
  // pre-select it once, then clear the request so later visits start clean.
  const prefillApplied = useRef(false);
  useEffect(() => {
    if (!prefill || prefillApplied.current) return;
    prefillApplied.current = true;
    const exists =
      prefill.sourceType === "module"
        ? state.modules.some((item) => item.id === prefill.sourceId)
        : state.courses.some((item) => item.id === prefill.sourceId);
    if (exists) {
      setSourceType(prefill.sourceType);
      setSourceId(prefill.sourceId);
      // A null scope means "every module" — no explicit pick needed.
      setSelectedModuleIds(null);
    }
    clearCheatSheetPrefill();
    // The store is read once; the lists below are only for the existence check.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prefill]);

  const sourceModule =
    sourceType === "module" ? state.modules.find((m) => m.id === sourceId) : undefined;
  const sourceCourse =
    sourceType === "course" ? state.courses.find((c) => c.id === sourceId) : undefined;

  // Course scope: null means "every module" (the default); an explicit
  // empty list is a warning, not a silent "all". In auto mode the model
  // picks the scope, so the whole course is the source.
  const courseModuleIds = sourceCourse?.modules.map((item) => item.id) ?? [];
  const effectiveModuleIds = auto ? courseModuleIds : (selectedModuleIds ?? courseModuleIds);
  const scopeEmpty =
    !auto &&
    sourceType === "course" &&
    selectedModuleIds !== null &&
    selectedModuleIds.length === 0 &&
    courseModuleIds.length > 0;

  const baseSource = useMemo(() => {
    // An explicit module/course prefill wins over a stale base source.
    if (prefillApplied.current && (sourceModule || sourceCourse)) return undefined;
    if (!forgeSource || !forgeSource.text.trim()) return undefined;
    if (forgeSource.kind === "module" || forgeSource.kind === "course") return undefined;
    return {
      kind: forgeSource.kind,
      title: forgeSource.title || base.title.trim() || "Pasted source",
      subject: forgeSource.subject || base.subject.trim() || "General",
      level: forgeSource.level || base.level.trim() || state.settings.gradeLevel || "Core",
      objectives: [] as string[],
      topics: [] as string[],
      material: forgeSource.text,
    };
  }, [
    forgeSource,
    base.title,
    base.subject,
    base.level,
    state.settings.gradeLevel,
    sourceModule,
    sourceCourse,
  ]);

  const { source, scopeNote } = useMemo(() => {
    if (baseSource) return { source: baseSource, scopeNote: undefined };
    if (sourceModule)
      return { source: cheatSheetSourceFromModule(sourceModule), scopeNote: undefined };
    if (sourceCourse) {
      const built = cheatSheetSourceFromCourse(sourceCourse, effectiveModuleIds);
      return { source: built.source, scopeNote: built.scopeNote };
    }
    return { source: undefined, scopeNote: undefined };
    // effectiveModuleIds is derived from the selection above.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [baseSource, sourceModule, sourceCourse, selectedModuleIds]);

  const prompt = useMemo(
    () =>
      source
        ? buildCheatSheetPrompt({
            source,
            sections,
            pointsPerSection,
            scopeNote,
            extra,
            auto,
            detail,
            audience: base.level.trim() || state.settings.gradeLevel,
            purpose: base.purpose.trim() || state.settings.studyReason,
            base: {
              base,
              source: baseSource ? forgeSource : null,
              sourceEmbeddedElsewhere: true,
            },
          })
        : "",
    [
      source,
      sections,
      pointsPerSection,
      scopeNote,
      extra,
      auto,
      detail,
      state.settings.gradeLevel,
      state.settings.studyReason,
      base,
      forgeSource,
      baseSource,
    ],
  );

  const pickSourceType = (next: "module" | "course") => {
    setSourceType(next);
    setSelectedModuleIds(null);
    if (next === "module") {
      setSourceId(state.modules[0]?.id ?? "");
    } else {
      setSourceId(state.courses[0]?.id ?? "");
    }
  };

  const copy = async () => {
    if (!prompt || scopeEmpty) return;
    if (await copyText(prompt)) {
      toast.success("Cheat-sheet instructions copied", {
        description: "Paste them into the AI you already use, then bring the JSON back here.",
      });
    } else {
      toast.error("Couldn't copy — copy the prompt by hand");
    }
  };

  const hasAnySource =
    state.modules.length > 0 ||
    state.courses.length > 0 ||
    state.decks.length > 0 ||
    state.exams.length > 0 ||
    state.cheatSheets.length > 0 ||
    base.pastedSource.trim().length > 0;

  return (
    <AppPage>
      <PageHeader
        eyebrow="Prompt Forge"
        title="Prompt Studio · Cheat Sheet"
        description="Pick a module or course — the prompt is composed from its own topics, level and writing. Copy it into your AI, then bring the JSON file back through Import."
        action={
          <div className="flex gap-2">
            <Button variant="outline" onClick={() => openImportPanel({ kind: "cheat-sheet" })}>
              <Download /> Import a cheat sheet
            </Button>
            <Button onClick={copy} disabled={!prompt || scopeEmpty}>
              <Copy /> Copy instructions
            </Button>
          </div>
        }
      />

      <div className="mb-6">
        <PromptStudioNav active="cheat-sheet" />
      </div>
      <div className="mb-6">
        <ForgeBaseFields base={base} setBase={setBase} source={forgeSource} />
      </div>

      {!hasAnySource ? (
        <div className="panel p-6 text-center">
          <LayoutGrid className="mx-auto size-8 text-muted-foreground" />
          <h2 className="mt-4 font-display text-lg font-semibold">Nothing to distil yet</h2>
          <p className="mx-auto mt-1 max-w-md text-sm text-muted-foreground">
            A cheat sheet is distilled from a module or course you already have. Make one first — or
            hand-write a sheet on the Cheat Sheets page.
          </p>
          <div className="mt-5 flex flex-wrap justify-center gap-2">
            <Button asChild>
              <Link to="/modules/prompter">Make a module</Link>
            </Button>
            <Button asChild variant="outline">
              <Link to="/cheat-sheets">Cheat Sheets</Link>
            </Button>
          </div>
        </div>
      ) : (
        <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
          <div className="space-y-6">
            <section className="panel space-y-4 p-6">
              <div className="space-y-2">
                <Label>Source</Label>
                <div className="flex gap-2">
                  {(
                    [
                      ["module", "Module"],
                      ["course", "Course"],
                    ] as const
                  ).map(([type, label]) => (
                    <button
                      key={type}
                      type="button"
                      onClick={() => pickSourceType(type)}
                      className={cn(
                        "press min-h-11 rounded-full border border-border bg-surface px-4 py-1.5 text-[13px] font-semibold transition-paper hover:border-primary/40",
                        sourceType === type
                          ? "border-primary bg-primary text-primary-foreground shadow-sheet"
                          : "text-muted-foreground hover:text-foreground",
                      )}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                <select
                  value={sourceId}
                  onChange={(e) => {
                    setSourceId(e.target.value);
                    // A new course starts scoped to every module.
                    setSelectedModuleIds(null);
                  }}
                  className="min-h-11 w-full rounded-xl border border-input bg-surface px-3.5 text-sm"
                  aria-label={sourceType === "module" ? "Module" : "Course"}
                >
                  {(sourceType === "module" ? state.modules : state.courses).map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.title}
                    </option>
                  ))}
                </select>
                {source && (
                  <p className="text-xs text-muted-foreground">
                    Level: <span className="font-medium text-foreground">{source.level}</span>
                    {" · "}
                    {source.topics.length} topic{source.topics.length === 1 ? "" : "s"} in the
                    outline
                    {" · "}
                    {(source.material.length / 1000).toFixed(1)}k characters of source writing
                  </p>
                )}
              </div>

              {sourceCourse && (
                <div className="space-y-2">
                  <Label>Modules in scope</Label>
                  {auto && (
                    <p className="text-[11px] leading-4 text-muted-foreground">
                      Ignored while “Whatever you see fit” is on — the model picks the scope.
                    </p>
                  )}
                  <div className="space-y-1.5">
                    {sourceCourse.modules.map((item) => (
                      <label
                        key={item.id}
                        className={cn(
                          "flex items-center gap-2.5 rounded-lg border border-border bg-surface-2/50 px-3 py-2 text-sm",
                          auto && "opacity-50",
                        )}
                      >
                        <input
                          type="checkbox"
                          checked={effectiveModuleIds.includes(item.id)}
                          disabled={auto}
                          onChange={(event) =>
                            setSelectedModuleIds((current) => {
                              const base = current ?? courseModuleIds;
                              return event.target.checked
                                ? [...base, item.id]
                                : base.filter((id) => id !== item.id);
                            })
                          }
                          className="size-4 accent-[var(--primary)]"
                        />
                        <span className="min-w-0">
                          <span className="block truncate font-medium">{item.title}</span>
                          <span className="block text-[11px] text-muted-foreground">
                            {item.lessons.length} lesson{item.lessons.length === 1 ? "" : "s"}
                          </span>
                        </span>
                      </label>
                    ))}
                  </div>
                  {scopeEmpty && (
                    <p className="text-xs text-warning">
                      Pick at least one module — an empty scope has nothing to distil.
                    </p>
                  )}
                </div>
              )}

              {source && source.topics.length > 0 && (
                <details className="rounded-xl border border-border bg-surface-2/50 px-3 py-2">
                  <summary className="cursor-pointer text-xs font-medium">
                    Outline — {source.topics.length} topics
                  </summary>
                  <ul className="mt-2 max-h-48 space-y-1 overflow-auto text-xs leading-5 text-muted-foreground">
                    {source.topics.map((topic, index) => (
                      <li key={index} className="truncate">
                        {topic}
                      </li>
                    ))}
                  </ul>
                </details>
              )}

              <div className="space-y-4">
                <div className="space-y-2">
                  <Label>Length &amp; detail</Label>
                  <div className="flex gap-2">
                    {CHEAT_SHEET_DETAIL_OPTIONS.map((option) => (
                      <button
                        key={option.id}
                        type="button"
                        onClick={() => setDetail(option.id)}
                        aria-pressed={detail === option.id}
                        className={cn(
                          "press min-h-11 rounded-full border border-border bg-surface px-4 py-1.5 text-[13px] font-semibold transition-paper hover:border-primary/40",
                          detail === option.id
                            ? "border-primary bg-primary text-primary-foreground shadow-sheet"
                            : "text-muted-foreground hover:text-foreground",
                        )}
                      >
                        {option.label}
                      </button>
                    ))}
                  </div>
                  <p className="text-[11px] leading-4 text-muted-foreground">
                    {CHEAT_SHEET_DETAIL_OPTIONS.find((option) => option.id === detail)?.hint}
                    {auto &&
                      " Applies in “Whatever you see fit” too — the model still picks the counts."}
                  </p>
                </div>
                <div className="space-y-2">
                  <Button
                    type="button"
                    variant={auto ? "default" : "outline"}
                    onClick={() => setAuto((current) => !current)}
                    className="w-full justify-start"
                    aria-pressed={auto}
                  >
                    <Sparkles /> Whatever you see fit
                  </Button>
                  <p className="text-[11px] leading-4 text-muted-foreground">
                    {auto
                      ? "On — the model decides the shape: how many sections and points, and the layout — and the whole course is the source. The content rules are the same as the manual prompt: it still previews the material in its own terms. Your slider and scope picks are ignored for this prompt; toggle off to get them back."
                      : "Skip the fiddling — let the model decide the shape of the sheet itself."}
                  </p>
                </div>
                <div className={cn("space-y-2", auto && "opacity-50")}>
                  <div className="flex items-center justify-between text-xs">
                    <Label>Sections</Label>
                    <span className="font-medium tabular-nums">{sections}</span>
                  </div>
                  <Slider
                    value={[sections]}
                    min={CHEAT_SHEET_SECTIONS_MIN}
                    max={CHEAT_SHEET_SECTIONS_MAX}
                    step={1}
                    disabled={auto}
                    onValueChange={([value]) => setSections(value ?? sections)}
                    aria-label="Sections"
                  />
                  <p className="text-[11px] leading-4 text-muted-foreground">
                    One section per topic — the model merges or splits topics to hit this count.
                  </p>
                </div>
                <div className={cn("space-y-2", auto && "opacity-50")}>
                  <div className="flex items-center justify-between text-xs">
                    <Label>Key points per section</Label>
                    <span className="font-medium tabular-nums">{pointsPerSection}</span>
                  </div>
                  <Slider
                    value={[pointsPerSection]}
                    min={CHEAT_SHEET_POINTS_MIN}
                    max={CHEAT_SHEET_POINTS_MAX}
                    step={1}
                    disabled={auto}
                    onValueChange={([value]) => setPointsPerSection(value ?? pointsPerSection)}
                    aria-label="Key points per section"
                  />
                  <p className="text-[11px] leading-4 text-muted-foreground">
                    One tight line per point — a fact, definition, step or formula, never a
                    paragraph.
                  </p>
                </div>
              </div>

              <div className="space-y-2">
                <Label htmlFor="cheat-extra">Extra instructions</Label>
                <Textarea
                  id="cheat-extra"
                  value={extra}
                  onChange={(e) => setExtra(e.target.value)}
                  placeholder="Emphasise the exam traps. Skip the history section."
                  className="min-h-20"
                />
              </div>
            </section>
          </div>

          <section className="panel flex h-fit flex-col border-t-4 border-t-primary/50 p-6 xl:sticky xl:top-24">
            <div className="mb-4">
              <h2 className="flex items-center gap-2.5 font-display text-lg font-semibold tracking-[-0.01em]">
                <Wand2 className="size-4 text-primary" aria-hidden /> Your instructions, ready to
                copy
              </h2>
              <p className="mt-1 max-w-[52ch] text-xs leading-5 text-muted-foreground">
                What your AI will read — exactly this text, nothing hidden. Knowly doesn&apos;t send
                it anywhere; you copy or download it for the AI you already use.
              </p>
              <div className="mt-2.5">
                <PromptTransparency prompt={prompt} />
              </div>
            </div>
            <pre className="dot-grid-soft max-h-[60vh] overflow-auto whitespace-pre-wrap rounded-3xl border border-border bg-surface-2/60 p-5 font-mono text-xs leading-6 text-muted-foreground">
              {prompt || "Pick a module or course to compose the prompt."}
            </pre>
            <div className="mt-4 flex flex-wrap gap-2">
              <Button onClick={copy} disabled={!prompt || scopeEmpty}>
                <Copy /> Copy instructions
              </Button>
              <Button
                variant="outline"
                disabled={!prompt || scopeEmpty}
                onClick={async () => {
                  const result = await downloadOrShare(
                    new Blob([prompt], { type: "text/plain" }),
                    "knowly-cheat-sheet-prompt.txt",
                  );
                  if (result !== "cancelled")
                    toast.success(
                      result === "shared"
                        ? "Prompt file shared"
                        : result === "downloaded"
                          ? "Prompt file downloaded"
                          : "Download requested — if no file saved, use Copy instead",
                    );
                }}
              >
                <Download /> Download .txt
              </Button>
              {[
                { label: "ChatGPT", url: "https://chat.openai.com" },
                { label: "Claude", url: "https://claude.ai" },
                { label: "Gemini", url: "https://gemini.google.com" },
              ].map((p) => (
                <Button key={p.label} variant="outline" size="sm" asChild>
                  <a href={p.url} target="_blank" rel="noreferrer noopener">
                    {p.label} <ExternalLink />
                  </a>
                </Button>
              ))}
            </div>
            <p className="mt-4 text-[11px] leading-5 text-muted-foreground">
              How it comes back: save the AI&apos;s answer as{" "}
              <code className="rounded bg-surface-2/70 px-1 py-0.5 font-mono">
                knowly-cheat-sheet.json
              </code>{" "}
              and bring it in with “Import a cheat sheet” above — it lands on the Cheat Sheets page,
              ready to print.
            </p>
          </section>
        </div>
      )}
    </AppPage>
  );
}

/**
 * Prompt transparency strip (AI Elements / prompt-kit vocabulary,
 * reimplemented; 21st AI Composer 52982 "what the model will read"
 * pattern): honest counts only — characters and words are exact, the
 * token figure is labelled a rough estimate. No generation happens
 * here; the learner copies or downloads the text for their own AI.
 */
function PromptTransparency({ prompt }: { prompt: string }) {
  const words = prompt.trim() ? prompt.trim().split(/\s+/).length : 0;
  const roughTokens = Math.ceil(prompt.length / 4);
  return (
    <div className="flex flex-wrap items-center gap-1.5" aria-label="Prompt size">
      <span className="chip font-mono tabular-nums">
        {prompt.length.toLocaleString()} characters
      </span>
      <span className="chip font-mono tabular-nums">{words.toLocaleString()} words</span>
      <span
        className="chip font-mono tabular-nums"
        title="Rough estimate only — every model counts differently"
      >
        ~{roughTokens.toLocaleString()} tokens (rough)
      </span>
    </div>
  );
}
