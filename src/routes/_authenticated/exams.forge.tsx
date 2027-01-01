import { createFileRoute } from "@tanstack/react-router";
import { copyText } from "@/lib/clipboard";
import { Copy, FileUp } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { AppPage } from "@/components/app-page";
import { PageHeader } from "@/components/app-shell";
import { PromptStudioNav } from "@/components/prompt-studio-nav";
import { ForgeBaseFields } from "@/components/forge-base-fields";
import { PromptStudioOutput } from "@/components/prompt-studio-output";
import { useForgeBase, useForgeSource } from "@/lib/use-forge-base";
import { clampForgeNumber } from "@/lib/forge-base";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { buildExamPrompt } from "@/lib/exam-prompt";
import { clearExamPrefill, useExamPrefill } from "@/lib/exam-prefill";
import { QUESTION_TYPE_DEFS } from "@/lib/question-types";
import { openImportPanel } from "@/lib/import-panel";
import { useKnowly } from "@/store/knowly";

export const Route = createFileRoute("/_authenticated/exams/forge")({
  head: () => ({
    meta: [
      { title: "Prompt Forge — Exam | Knowly" },
      {
        name: "description",
        content:
          "Write a strict proper-exam prompt for any LLM — copy it, run it, and bring the JSON back as a simulated paper.",
      },
    ],
  }),
  component: ExamForge,
});

function ExamForge() {
  const { state } = useKnowly();
  const prefill = useExamPrefill();
  const { base, setBase } = useForgeBase();
  const forgeSource = useForgeSource(base);
  const [sections, setSections] = useState(3);
  const [passing, setPassing] = useState(60);
  const [topic, setTopic] = useState("");
  const [subject, setSubject] = useState("");
  const [count, setCount] = useState(20);
  const [minutes, setMinutes] = useState(45);
  const [types, setTypes] = useState<string[]>([]);
  const [extra, setExtra] = useState("");
  // Source descriptor, not a prebuilt prompt (finding 27): a course/module
  // prefill used to freeze the prompt, so subject/count/minutes/types/extra
  // settings were silently ignored. Keep topic/subject/source text and run
  // them through buildExamPrompt with the live settings every render.
  const [source, setSource] = useState<{
    topic: string;
    subject?: string;
    level?: string;
    sourceText: string;
  } | null>(null);

  // Cheat-sheet logic mirrored: a course/module Exam button queues a prefill,
  // the forge turns that source into the prompt, then clears the request.
  useEffect(() => {
    if (!prefill) return;
    if (prefill.sourceType === "course") {
      const course = state.courses.find((c) => c.id === prefill.sourceId);
      if (course) {
        const topics = course.modules.flatMap((m) => [m.title, ...m.lessons.map((l) => l.title)]);
        setSource({
          topic: course.title,
          subject: course.subject,
          level: course.level,
          sourceText: [
            course.description ?? "",
            "Objectives:",
            ...course.objectives.map((o) => `- ${o}`),
            "Topics:",
            ...topics.map((t) => `- ${t}`),
          ]
            .filter(Boolean)
            .join("\n"),
        });
      }
    } else {
      const mod = state.modules.find((m) => m.id === prefill.sourceId);
      if (mod) {
        setSource({
          topic: mod.title,
          subject: mod.subject,
          sourceText: [
            "Objectives:",
            ...mod.objectives.map((o) => `- ${o}`),
            ...mod.blocks.map((b) => b.markdown ?? "").filter(Boolean),
          ].join("\n"),
        });
      }
    }
    clearExamPrefill();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prefill]);

  const prompt = useMemo(
    () =>
      buildExamPrompt({
        // An explicit course/module prefill wins over stale base answers.
        topic:
          topic.trim() ||
          source?.topic ||
          base.topic.trim() ||
          base.title.trim() ||
          "the topic below",
        // A typed subject overrides the source's; blank keeps the source's.
        subject:
          subject.trim() ||
          source?.subject ||
          base.subject.trim() ||
          forgeSource?.subject ||
          undefined,
        level: source?.level || base.level.trim() || forgeSource?.level,
        questionCount: clampForgeNumber(count, 1, 200, 20),
        timeLimitMinutes:
          Number.isFinite(minutes) && minutes > 0 ? Math.min(600, Math.floor(minutes)) : undefined,
        types: types.length ? types : undefined,
        sourceText: source?.sourceText,
        extra: extra.trim() || undefined,
        sectionCount: clampForgeNumber(sections, 1, 12, 3),
        passingScore: clampForgeNumber(passing, 0, 100, 60),
        base: {
          base: {
            ...base,
            types: types as never,
            typesAuto: types.length === 0,
          },
          source: source ? null : forgeSource,
          showShapeSettings: true,
        },
      }),
    [source, topic, subject, count, minutes, types, extra, base, forgeSource, sections, passing],
  );

  const copyPrompt = async () => {
    if (await copyText(prompt)) toast.success("Exam instructions copied — paste into your AI");
    else toast.error("Couldn't copy — copy the prompt by hand");
  };

  return (
    <AppPage>
      <PageHeader
        eyebrow="Prompt Forge"
        title="Prompt Studio · Exam"
        description="Set the paper structure and question mix, copy the instructions to your AI, then import the complete exam JSON."
        action={
          <>
            <Button variant="outline" onClick={() => openImportPanel({ kind: "exam" })}>
              <FileUp className="size-4" /> Import an exam
            </Button>
            <Button onClick={() => void copyPrompt()}>
              <Copy className="size-4" /> Copy instructions
            </Button>
          </>
        }
      />
      <section className="mb-6">
        <PromptStudioNav active="exam" />
      </section>
      <div className="mb-6">
        <ForgeBaseFields base={base} setBase={setBase} source={forgeSource} />
      </div>
      <div className="grid gap-6 xl:grid-cols-2">
        <section className="panel space-y-4 p-5" aria-label="Exam settings">
          <div>
            <Label htmlFor="exam-topic">Topic</Label>
            <Input
              id="exam-topic"
              value={topic}
              onChange={(e) => {
                setTopic(e.target.value);
                setSource(null);
              }}
              placeholder="e.g. Photosynthesis and respiration"
              className="min-h-11"
            />
          </div>
          <div>
            <Label htmlFor="exam-subject">Subject</Label>
            <Input
              id="exam-subject"
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              className="min-h-11"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label htmlFor="exam-count">Questions</Label>
              <Input
                id="exam-count"
                type="number"
                min={1}
                max={200}
                value={count}
                onChange={(e) => setCount(Number(e.target.value))}
                onBlur={(e) => setCount(clampForgeNumber(Number(e.target.value), 1, 200, 20))}
                className="min-h-11"
              />
            </div>
            <div>
              <Label htmlFor="exam-minutes">Minutes</Label>
              <Input
                id="exam-minutes"
                type="number"
                min={0}
                max={600}
                value={minutes}
                onChange={(e) => setMinutes(Number(e.target.value))}
                onBlur={(e) => setMinutes(clampForgeNumber(Number(e.target.value), 0, 600, 45))}
                className="min-h-11"
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label htmlFor="exam-sections">Sections</Label>
              <Input
                id="exam-sections"
                type="number"
                min={1}
                max={12}
                value={sections}
                onChange={(e) => setSections(Number(e.target.value))}
                onBlur={(e) => setSections(clampForgeNumber(Number(e.target.value), 1, 12, 3))}
                className="min-h-11"
              />
            </div>
            <div>
              <Label htmlFor="exam-passing">Passing %</Label>
              <Input
                id="exam-passing"
                type="number"
                min={0}
                max={100}
                value={passing}
                onChange={(e) => setPassing(Number(e.target.value))}
                onBlur={(e) => setPassing(clampForgeNumber(Number(e.target.value), 0, 100, 60))}
                className="min-h-11"
              />
            </div>
          </div>
          <fieldset>
            <legend className="text-sm font-medium">Question types</legend>
            <p className="text-xs opacity-70">None ticked = every type.</p>
            <div className="mt-2 space-y-1">
              {QUESTION_TYPE_DEFS.map((d) => (
                <label key={d.id} className="flex min-h-11 items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={types.includes(d.id)}
                    onChange={(e) =>
                      setTypes((t) =>
                        e.target.checked ? [...t, d.id] : t.filter((x) => x !== d.id),
                      )
                    }
                    className="size-4"
                  />
                  {d.label}
                </label>
              ))}
            </div>
          </fieldset>
          <div>
            <Label htmlFor="exam-extra">Extra instructions</Label>
            <Textarea
              id="exam-extra"
              value={extra}
              onChange={(e) => setExtra(e.target.value)}
              rows={3}
            />
          </div>
        </section>
        <PromptStudioOutput
          prompt={prompt}
          fileName="knowly-exam-prompt.txt"
          outputFileName="knowly-exam.json"
          kind="exam"
          onCopy={() => void copyPrompt()}
        />
      </div>
    </AppPage>
  );
}
