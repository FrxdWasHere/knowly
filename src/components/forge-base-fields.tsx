import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  FORGE_SOURCE_KINDS,
  FORGE_SOURCE_PRIVACY_NOTE,
  type ForgeBaseState,
  type ForgeSourceKind,
  type ResolvedForgeSource,
} from "@/lib/forge-base";
import { useKnowly } from "@/store/knowly";

/**
 * The shared base layer panel, identical in every Prompt Forge
 * subsection. Type-unique settings live below it in each route.
 */
export function ForgeBaseFields({
  base,
  setBase,
  source,
}: {
  base: ForgeBaseState;
  setBase: (patch: Partial<ForgeBaseState>) => void;
  source: ResolvedForgeSource | null;
}) {
  const { state } = useKnowly();
  const itemsFor = (kind: ForgeSourceKind) => {
    switch (kind) {
      case "deck":
        return state.decks;
      case "course":
        return state.courses;
      case "module":
        return state.modules;
      case "exam":
        return state.exams;
      case "cheat-sheet":
        return state.cheatSheets;
      default:
        return [];
    }
  };
  const items = itemsFor(base.sourceKind);

  const pickKind = (kind: ForgeSourceKind) => {
    if (kind === base.sourceKind) return;
    const first = itemsFor(kind)[0];
    setBase({ sourceKind: kind, sourceId: first?.id ?? "" });
  };

  const textField = (
    id: string,
    label: string,
    key: keyof ForgeBaseState,
    placeholder?: string,
  ) => (
    <div className="space-y-2">
      <Label htmlFor={id}>{label}</Label>
      <Input
        id={id}
        value={String(base[key] ?? "")}
        onChange={(e) => setBase({ [key]: e.target.value } as Partial<ForgeBaseState>)}
        placeholder={placeholder}
        className="min-h-11"
      />
    </div>
  );

  return (
    <section className="panel space-y-4 p-5" aria-labelledby="forge-base-heading">
      <div>
        <h2 id="forge-base-heading" className="font-display text-base font-semibold">
          Shared brief
        </h2>
        <p className="text-xs leading-5 text-muted-foreground">
          The same base layer in every Prompt Forge subsection. Switch type above and these answers
          stay; type-specific settings are below.
        </p>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {textField("forge-base-title", "Title", "title", "e.g. Cell Energy")}
        {textField("forge-base-subject", "Subject", "subject", "e.g. Biology")}
        {textField("forge-base-topic", "Topic / scope", "topic", "What this covers")}
        {textField("forge-base-level", "Learner level", "level", "e.g. Grade 10")}
        {textField("forge-base-language", "Output language", "language", "e.g. English, Filipino")}
        {textField("forge-base-purpose", "Study goal", "purpose", "e.g. Entrance exam")}
        {textField("forge-base-tone", "Tone / style", "tone", "e.g. Warm and direct")}
        {textField("forge-base-tags", "Tags", "tags", "comma, separated")}
      </div>

      <fieldset className="space-y-2">
        <legend className="text-sm font-medium">Source</legend>
        <SegmentedControl
          ariaLabel="Source kind"
          options={FORGE_SOURCE_KINDS.map((kind) => ({ value: kind.id, label: kind.label }))}
          value={base.sourceKind}
          onValueChange={pickKind}
        />
        {base.sourceKind === "paste" ? (
          <Textarea
            value={base.pastedSource}
            onChange={(e) => setBase({ pastedSource: e.target.value })}
            placeholder="Paste your own source material here…"
            rows={6}
            aria-label="Pasted source material"
          />
        ) : items.length ? (
          <NativeSelect
            value={
              items.some((item) => item.id === base.sourceId) ? base.sourceId : (items[0]?.id ?? "")
            }
            onChange={(e) => setBase({ sourceId: e.target.value })}
            aria-label={`Source ${base.sourceKind}`}
          >
            {items.map((item) => (
              <option key={item.id} value={item.id}>
                {item.title}
              </option>
            ))}
          </NativeSelect>
        ) : (
          <p className="text-xs text-muted-foreground">
            No {base.sourceKind.replace("-", " ")}s in your library yet — paste your own source
            instead.
          </p>
        )}
        {source && (
          <p className="text-xs text-muted-foreground" aria-live="polite">
            Source: {source.label} · {source.originalChars.toLocaleString()} characters
            {source.truncated ? " — truncated in the prompt, and the prompt says so honestly" : ""}
          </p>
        )}
        <p className="text-[11px] leading-4 text-muted-foreground">{FORGE_SOURCE_PRIVACY_NOTE}</p>
      </fieldset>

      <label className="flex min-h-11 items-center gap-2 text-sm">
        <Checkbox
          checked={base.includeTraps}
          onChange={(e) => setBase({ includeTraps: e.target.checked })}
        />
        Call out exam traps and mind tricks
      </label>

      <div className="space-y-2">
        <Label htmlFor="forge-base-extra">Extra instructions</Label>
        <Textarea
          id="forge-base-extra"
          value={base.extra}
          onChange={(e) => setBase({ extra: e.target.value })}
          rows={2}
          placeholder="Anything else every type should honour…"
        />
      </div>
    </section>
  );
}
