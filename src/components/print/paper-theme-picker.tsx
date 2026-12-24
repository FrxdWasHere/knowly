import {
  EXAM_PALETTES,
  EXAM_THEMES,
  THEME_PALETTES,
  type ExamPaletteId,
  type ExamTheme,
} from "@/lib/exam-print";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { Palette } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Same document themes and palettes as the exam builder, shared with the
 * module and course print panels. A theme changes the paper, a palette changes
 * the ink; "theme" keeps the pack's own course/module colour.
 */
export function PaperThemePicker({
  theme,
  palette,
  baseAccent,
  baseLabel = "Theme default",
  onTheme,
  onPalette,
  onBrowseMarketplace,
}: {
  theme?: ExamTheme;
  palette?: ExamPaletteId | "theme";
  /** the course or module colour, shown for the unstyled option */
  baseAccent?: string;
  baseLabel?: string;
  onTheme: (theme: ExamTheme) => void;
  onPalette: (palette: ExamPaletteId | "theme") => void;
  onBrowseMarketplace?: () => void;
}) {
  const activeTheme = EXAM_THEMES.find((item) => item.id === theme) ?? EXAM_THEMES[0]!;
  const choices = EXAM_PALETTES.filter((item) => THEME_PALETTES[activeTheme.id].includes(item.id));
  const activePalette = choices.find((item) => item.id === palette);

  return (
    <div className="space-y-3">
      {/* Theme display with marketplace button */}
      <div className="flex items-center gap-2 anim-fade-in">
        <div className="flex-1 min-w-0 transition-paper duration-(--motion-standard) hover:shadow-sm">
          <div className="panel-quiet px-4 py-3">
            <p className="truncate font-display text-sm font-semibold text-foreground">
              {activeTheme.label}
            </p>
            <p className="text-xs text-muted-foreground line-clamp-1 mt-0.5">
              {activeTheme.description}
            </p>
          </div>
        </div>
        {onBrowseMarketplace && (
          <Button
            variant="outline"
            size="sm"
            onClick={onBrowseMarketplace}
            className="flex-shrink-0 transition-paper duration-(--motion-standard) active:scale-95"
          >
            <Palette className="size-4" aria-hidden />
            Browse
          </Button>
        )}
      </div>

      <Select
        value={activePalette?.id ?? "theme"}
        onValueChange={(value) => onPalette(value as ExamPaletteId | "theme")}
      >
        <SelectTrigger className="min-h-11 text-sm">
          <SelectValue />
        </SelectTrigger>
        <SelectContent className="max-h-72 anim-fade-up">
          <SelectItem value="theme">
            <span className="flex items-center gap-2">
              <span
                aria-hidden
                className="size-3 shrink-0 rounded-full border border-border transition-transform duration-(--motion-standard)"
                style={{
                  backgroundColor:
                    activeTheme.id === "classic"
                      ? activeTheme.accent
                      : baseAccent || activeTheme.accent,
                }}
              />
              {baseLabel}
            </span>
          </SelectItem>
          {choices.map((item, idx) => (
            <SelectItem key={item.id} value={item.id}>
              <span className="flex items-center gap-2">
                <span
                  aria-hidden
                  className="size-3 shrink-0 rounded-full border border-border transition-transform duration-(--motion-standard)"
                  style={{ backgroundColor: item.accent }}
                />
                {item.label}
              </span>
            </SelectItem>
          ))}
        </SelectContent>
      </Select>

      <p
        className="text-[11px] leading-4 text-muted-foreground anim-fade-in"
        style={{ animationDelay: "0.1s" }}
      >
        {activeTheme.description} · {choices.length} palettes suit this theme.
      </p>
    </div>
  );
}
