import { ClickableCard } from "@astryxdesign/core/ClickableCard";
import { useNavigate } from "@tanstack/react-router";

import { cn } from "@/lib/utils";

const MODES = [
  { id: "deck", label: "Deck", description: "Question bank", to: "/generate" },
  { id: "course", label: "Course", description: "Modules and lessons", to: "/courses/forge" },
  { id: "module", label: "Module", description: "One focused lesson", to: "/modules/prompter" },
  {
    id: "exam",
    label: "Exam",
    description: "Proper exam paper",
    to: "/exams/forge",
  },
  {
    id: "cheat-sheet",
    label: "Cheat Sheet",
    description: "Dense one-page revision card",
    to: "/cheat-sheets/forge",
  },
] as const;

export function PromptStudioNav({ active }: { active: (typeof MODES)[number]["id"] }) {
  const navigate = useNavigate();
  return (
    <section className="panel p-5 sm:p-6" aria-label="Prompt Studio output type">
      <p className="eyebrow px-1">What are you making?</p>
      <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-5">
        {MODES.map((mode) => (
          <ClickableCard
            key={mode.id}
            label={`${mode.label} — ${mode.description}`}
            aria-current={active === mode.id ? "page" : undefined}
            onClick={() => {
              if (active !== mode.id) void navigate({ to: mode.to });
            }}
            padding={3}
            variant={active === mode.id ? "default" : "muted"}
            className={cn("min-h-14 text-center", active === mode.id && "ring-1 ring-primary/50")}
          >
            {active === mode.id && (
              <span aria-hidden className="mx-auto mb-1.5 block h-1 w-6 rounded-full bg-primary" />
            )}
            <span className="block text-sm font-semibold">{mode.label}</span>
            <span className="mt-0.5 block text-xs leading-tight text-muted-foreground">
              {mode.description}
            </span>
          </ClickableCard>
        ))}
      </div>
    </section>
  );
}
