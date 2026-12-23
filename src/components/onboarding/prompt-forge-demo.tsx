import { useRef, useState } from "react";
import { Check, ChevronDown, ClipboardCheck, Copy, WandSparkles } from "lucide-react";
import { cn } from "@/lib/utils";
import {
  clearPromptForgeCopied,
  createPromptForgeState,
  markPromptForgeCopied,
  PROMPT_FORGE_SAMPLE_PROMPT,
  PROMPT_FORGE_STEPS,
  togglePromptForgeStep,
  validatePromptForge,
} from "@/lib/onboarding-demos";

/** Best-effort clipboard write with a textarea fallback for older contexts. */
async function copyTextToClipboard(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      const area = document.createElement("textarea");
      area.value = text;
      area.style.position = "fixed";
      area.style.opacity = "0";
      document.body.appendChild(area);
      area.select();
      const ok = document.execCommand("copy");
      document.body.removeChild(area);
      return ok;
    } catch {
      return false;
    }
  }
}

/**
 * PromptForgeDemo — the 4-step magic trick as tappable steps that expand
 * to a one-line explanation each, plus a mini prompt preview with a working
 * Copy button ("Copied ✓" state) and a Validate tap that shows the
 * "✓ Valid — 12 questions ready" line.
 */
export function PromptForgeDemo() {
  const [state, setState] = useState(createPromptForgeState);
  const copyTimer = useRef<number | null>(null);

  const handleCopy = async () => {
    const ok = await copyTextToClipboard(PROMPT_FORGE_SAMPLE_PROMPT);
    if (!ok) return;
    setState(markPromptForgeCopied);
    if (copyTimer.current !== null) window.clearTimeout(copyTimer.current);
    copyTimer.current = window.setTimeout(() => setState(clearPromptForgeCopied), 1800);
  };

  return (
    <div className="rounded-2xl border border-border bg-surface p-4">
      <div className="mb-3 flex items-center gap-2 text-sm font-semibold text-foreground">
        <WandSparkles className="size-4 text-primary" aria-hidden />
        Prompt Forge — the magic trick
      </div>

      <ol className="space-y-2">
        {PROMPT_FORGE_STEPS.map((step, index) => {
          const expanded = state.expandedStep === index;
          return (
            <li
              key={step.title}
              className="overflow-hidden rounded-xl border border-border bg-surface-2"
            >
              <button
                type="button"
                onClick={() => setState((s) => togglePromptForgeStep(s, index))}
                aria-expanded={expanded}
                className="flex w-full cursor-pointer items-center gap-2 px-3 py-2.5 text-left transition-colors hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-primary text-xs font-semibold text-primary-foreground">
                  {index + 1}
                </span>
                <span className="text-sm font-semibold text-foreground">{step.title}</span>
                <ChevronDown
                  className={cn(
                    "ml-auto size-4 shrink-0 text-muted-foreground transition-transform",
                    expanded && "rotate-180",
                  )}
                  aria-hidden
                />
              </button>
              {expanded && (
                <p className="border-t border-border px-3 py-2 pl-11 text-sm text-muted-foreground motion-safe:anim-fade-in">
                  {step.detail}
                </p>
              )}
            </li>
          );
        })}
      </ol>

      <div className="mt-3 rounded-xl border border-border bg-surface-2">
        <div className="flex items-center justify-between border-b border-border px-3 py-2">
          <span className="text-xs font-semibold text-muted-foreground">Sample prompt</span>
          <button
            type="button"
            onClick={handleCopy}
            className={cn(
              "inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              state.copied
                ? "border-success bg-success text-success-foreground"
                : "border-border bg-surface text-foreground hover:bg-surface-hover",
            )}
          >
            {state.copied ? (
              <>
                <Check className="size-3.5" aria-hidden />
                Copied ✓
              </>
            ) : (
              <>
                <Copy className="size-3.5" aria-hidden />
                Copy
              </>
            )}
          </button>
        </div>
        <pre
          tabIndex={0}
          role="region"
          aria-label="Sample prompt"
          className="overflow-x-auto px-3 py-2 font-mono text-xs leading-relaxed text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
        >
          {PROMPT_FORGE_SAMPLE_PROMPT}
        </pre>
      </div>

      <button
        type="button"
        onClick={() => setState(validatePromptForge)}
        className="mt-3 inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-full border border-border bg-surface-2 px-3 py-1.5 text-xs font-semibold text-foreground transition-colors hover:bg-surface-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <ClipboardCheck className="size-3.5" aria-hidden />
        Validate
      </button>
      {state.validated && (
        <p className="mt-2 flex w-fit items-center gap-1.5 rounded-xl bg-success px-3 py-2 text-sm font-semibold text-success-foreground motion-safe:anim-fade-in">
          <Check className="size-4" aria-hidden />✓ Valid — 12 questions ready
        </p>
      )}
    </div>
  );
}
