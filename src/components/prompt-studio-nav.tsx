import { Link } from "@tanstack/react-router";
import { cn } from "@/lib/utils";

const MODES = [
  { id: "deck", label: "Deck", description: "Question bank", to: "/generate" },
  { id: "course", label: "Course", description: "Modules and lessons", to: "/courses/forge" },
  { id: "module", label: "Module", description: "One focused lesson", to: "/modules/prompter" },
  {
    id: "cheat-sheet",
    label: "Cheat Sheet",
    description: "Dense one-page revision card",
    to: "/cheat-sheets/forge",
  },
] as const;

export function PromptStudioNav({ active }: { active: (typeof MODES)[number]["id"] }) {
  return (
    <section className="panel p-5 sm:p-6" aria-label="Prompt Studio output type">
      <p className="eyebrow px-1">What are you making?</p>
      <div className="mt-3 grid grid-cols-2 gap-2 rounded-3xl border border-border bg-surface-2 p-2 sm:grid-cols-4">
        {MODES.map((mode) => (
          <Link
            key={mode.id}
            to={mode.to}
            aria-current={active === mode.id ? "page" : undefined}
            className={cn(
              "press relative flex min-h-14 flex-col items-center justify-center rounded-2xl border px-3 py-2.5 text-center transition-paper",
              active === mode.id
                ? "border-border bg-surface text-foreground shadow-sheet"
                : "border-transparent text-muted-foreground hover:bg-surface/70 hover:text-foreground",
            )}
          >
            {active === mode.id && (
              <span aria-hidden className="mb-1.5 h-1 w-6 rounded-full bg-primary" />
            )}
            <span className="block text-sm font-semibold">{mode.label}</span>
            <span className="mt-0.5 block text-[11px] leading-tight text-muted-foreground">
              {mode.description}
            </span>
          </Link>
        ))}
      </div>
    </section>
  );
}
