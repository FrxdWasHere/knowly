import { Copy, ExternalLink, FileUp, Wand2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { downloadOrShare } from "@/lib/download-or-share";
import { type ImportKind } from "@/lib/import-detect";
import { openImportPanel } from "@/lib/import-panel";

const OUTPUT_LABELS: Record<ImportKind, string> = {
  deck: "deck",
  questions: "questions",
  course: "course",
  module: "module",
  "cheat-sheet": "cheat sheet",
  exam: "exam",
  notebook: "notebook",
  backup: "backup",
};

const AI_LINKS = [
  { label: "ChatGPT", url: "https://chat.openai.com" },
  { label: "Claude", url: "https://claude.ai" },
  { label: "Gemini", url: "https://gemini.google.com" },
] as const;

export function PromptStudioOutput({
  prompt,
  fileName,
  outputFileName,
  kind,
  disabled = false,
  onCopy,
}: {
  prompt: string;
  fileName: string;
  outputFileName: string;
  kind: ImportKind;
  disabled?: boolean;
  onCopy: () => void;
}) {
  const label = OUTPUT_LABELS[kind];
  const words = prompt.trim() ? prompt.trim().split(/\s+/).length : 0;
  const roughTokens = Math.ceil(prompt.length / 4);

  return (
    <section
      className="panel flex h-fit flex-col border-t-4 border-t-primary/50 p-6 xl:sticky xl:top-24"
      aria-label="Generated prompt"
    >
      <header className="mb-4">
        <h2 className="flex items-center gap-2.5 font-display text-lg font-semibold tracking-[-0.01em]">
          <Wand2 className="size-4 text-primary" aria-hidden /> Your instructions, ready to copy
        </h2>
        <p className="mt-1 max-w-[52ch] text-xs leading-5 text-muted-foreground">
          What your AI will read — exactly this text, nothing hidden. Knowly doesn&apos;t send it
          anywhere; you copy or download it for the AI you already use.
        </p>
        <p className="mt-2.5 flex flex-wrap items-center gap-1.5" aria-label="Prompt size">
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
        </p>
      </header>
      <pre className="dot-grid-soft max-h-160 min-h-80 overflow-auto whitespace-pre-wrap break-words rounded-3xl border border-border bg-surface-2/60 p-5 font-mono text-xs leading-6 text-muted-foreground">
        {prompt || "Complete the brief to compose the prompt."}
      </pre>
      <nav className="mt-4 flex flex-wrap gap-2" aria-label="Prompt actions">
        <Button onClick={onCopy} disabled={disabled || !prompt}>
          <Copy /> Copy instructions
        </Button>
        <Button
          variant="outline"
          disabled={disabled || !prompt}
          onClick={async () => {
            const result = await downloadOrShare(
              new Blob([prompt], { type: "text/plain" }),
              fileName,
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
          Download .txt
        </Button>
        <Button variant="outline" disabled={disabled} onClick={() => openImportPanel({ kind })}>
          <FileUp /> Import {label}
        </Button>
        {AI_LINKS.map((item) => (
          <Button key={item.label} variant="outline" size="sm" asChild>
            <a href={item.url} target="_blank" rel="noreferrer noopener">
              {item.label} <ExternalLink />
            </a>
          </Button>
        ))}
      </nav>
      <p className="mt-4 text-[11px] leading-5 text-muted-foreground">
        Save the AI&apos;s answer as{" "}
        <code className="rounded bg-surface-2/70 px-1 py-0.5 font-mono">{outputFileName}</code> and
        use Import {label} to bring it into Knowly.
      </p>
    </section>
  );
}
