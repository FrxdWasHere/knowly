import { Fragment, useEffect, useMemo, useState, type ReactNode } from "react";
import { useNavigate } from "@tanstack/react-router";
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
} from "@/components/ui/command";
import { DialogTitle } from "@/components/ui/dialog";
import {
  Blocks,
  BookOpen,
  Brain,
  Compass,
  Gauge,
  GraduationCap,
  Keyboard,
  Layers,
  Moon,
  PanelLeft,
  Target,
  Upload,
  Zap,
  type LucideIcon,
} from "lucide-react";
import { openImportPanel } from "@/lib/import-panel";
import { effectiveThemeMode, nextThemeMode, themeModeLabel } from "@/lib/theme-dom";
import { useKnowly } from "@/store/knowly";
import { cn } from "@/lib/utils";

export interface PaletteTarget {
  to: string;
  label: string;
}

/**
 * One jumpable library item, normalised across decks, courses and
 * modules so the palette renders every group with the same fancy row:
 * icon tile, title over subject, subject + count chips.
 */
export interface PaletteContentItem {
  id: string;
  title: string;
  subject: string;
  /** Route to open, e.g. `/courses/<id>`. */
  to: string;
  /** Unique cmdk value (kind-qualified id) so duplicate imports stay
   * independently selectable; search text rides in `keywords`. */
  value: string;
  keywords: string[];
  /** Count chip label, e.g. `24 cards`, `6 modules`, `18 questions`. */
  meta: string;
}

export interface PaletteContentGroup {
  heading: "Decks" | "Courses" | "Modules";
  items: PaletteContentItem[];
}

interface PaletteDeckLike {
  id: string;
  title: string;
  subject: string;
  tags?: string[];
  questions: readonly unknown[];
}
interface PaletteCourseLike {
  id: string;
  title: string;
  subject: string;
  tags?: string[];
  modules: readonly unknown[];
  archived?: boolean;
}
interface PaletteModuleLike {
  id: string;
  title: string;
  subject: string;
  tags?: string[];
  questions: readonly unknown[];
  archived?: boolean;
}

/**
 * Group the library for the palette (cmdk, MIT, is the engine under
 * the existing shadcn Command primitive; the grouped layout follows
 * the 21st Command Palette id 46285 pattern, inspiration only).
 * Archived courses/modules stay out, exactly as the dashboard and
 * library treat them; empty groups are dropped so the palette never
 * shows a heading with nothing under it. Pure, so grouping is
 * unit-testable without mounting the dialog.
 */
export function buildPaletteContentGroups(
  decks: readonly PaletteDeckLike[],
  courses: readonly PaletteCourseLike[],
  modules: readonly PaletteModuleLike[],
): PaletteContentGroup[] {
  const groups: PaletteContentGroup[] = [
    {
      heading: "Decks",
      items: decks.map((deck) => ({
        id: deck.id,
        title: deck.title,
        subject: deck.subject,
        to: `/decks/${deck.id}`,
        value: `deck:${deck.id}`,
        keywords: ["deck", deck.title, deck.subject, ...(deck.tags ?? [])],
        meta: `${deck.questions.length} card${deck.questions.length === 1 ? "" : "s"}`,
      })),
    },
    {
      heading: "Courses",
      items: (courses ?? [])
        .filter((course) => !course.archived)
        .map((course) => ({
          id: course.id,
          title: course.title,
          subject: course.subject,
          to: `/courses/${course.id}`,
          value: `course:${course.id}`,
          keywords: ["course", course.title, course.subject, ...(course.tags ?? [])],
          meta: `${course.modules.length} module${course.modules.length === 1 ? "" : "s"}`,
        })),
    },
    {
      heading: "Modules",
      items: (modules ?? [])
        .filter((module) => !module.archived)
        .map((module) => ({
          id: module.id,
          title: module.title,
          subject: module.subject,
          to: `/modules/${module.id}`,
          value: `module:${module.id}`,
          keywords: ["module", module.title, module.subject, ...(module.tags ?? [])],
          meta: `${module.questions.length} question${module.questions.length === 1 ? "" : "s"}`,
        })),
    },
  ];
  return groups.filter((group) => group.items.length > 0);
}

const GROUP_ICONS: Record<PaletteContentGroup["heading"], LucideIcon> = {
  Decks: Layers,
  Courses: GraduationCap,
  Modules: Blocks,
};

/**
 * Matched-letter highlighting (21st Command Palette id 46285 pattern,
 * reimplemented): underline the characters the query matched, in
 * order, so a fuzzy result explains itself. Pure and exported for
 * tests; returns plain text when the query is empty or does not
 * subsequence-match the title (the match may live in keywords).
 */
export function highlightMatch(title: string, query: string): ReactNode {
  const q = query.trim().toLowerCase();
  if (!q) return title;
  const lower = title.toLowerCase();
  const marked = new Set<number>();
  let qi = 0;
  for (let i = 0; i < lower.length && qi < q.length; i++) {
    if (lower[i] === q[qi]) {
      marked.add(i);
      qi++;
    }
  }
  if (qi < q.length) return title;
  return [...title].map((ch, i) =>
    marked.has(i) ? (
      <mark
        key={i}
        className="bg-transparent font-bold text-primary underline decoration-primary/60 decoration-2 underline-offset-2"
      >
        {ch}
      </mark>
    ) : (
      <Fragment key={i}>{ch}</Fragment>
    ),
  );
}

/** The fancy row anatomy shared by content items and actions. */
function PaletteRow({
  icon: Icon,
  title,
  subtitle,
  chips,
}: {
  icon: LucideIcon;
  title: ReactNode;
  subtitle?: string;
  chips?: ReactNode;
}) {
  return (
    <>
      <span className="icon-tile size-9 shrink-0 bg-primary/10 text-primary" aria-hidden="true">
        <Icon />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate">{title}</span>
        {subtitle && (
          <span className="block truncate text-xs font-medium text-muted-foreground">
            {subtitle}
          </span>
        )}
      </span>
      {chips}
    </>
  );
}

function PaletteChip({
  children,
  accent = false,
  className,
}: {
  children: ReactNode;
  accent?: boolean;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "chip shrink-0 tabular-nums",
        accent && "border-primary/25 bg-primary/10 text-primary",
        className,
      )}
    >
      {children}
    </span>
  );
}

export function CommandPalette({
  open,
  onOpenChange,
  targets,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  targets: PaletteTarget[];
}) {
  const navigate = useNavigate();
  const { state, updateSettings } = useKnowly();
  const [query, setQuery] = useState("");

  const contentGroups = useMemo(
    () => buildPaletteContentGroups(state.decks, state.courses, state.modules),
    [state.decks, state.courses, state.modules],
  );
  const potatoMode = state.settings.potatoMode === true;
  const themeMode = effectiveThemeMode(state.settings);

  const go = (to: string) => {
    onOpenChange(false);
    navigate({ to: to as never });
  };

  return (
    <CommandDialog
      open={open}
      onOpenChange={(next) => {
        if (!next) setQuery("");
        onOpenChange(next);
      }}
    >
      <DialogTitle className="sr-only">Command palette</DialogTitle>
      <CommandInput
        placeholder="Jump to a page, deck, course, module or action…"
        value={query}
        onValueChange={setQuery}
      />
      <CommandList>
        <CommandEmpty>
          Nothing matches that. Try a page, deck, course, module, or action name.
        </CommandEmpty>

        <CommandGroup heading="Pages">
          {targets.map((t) => (
            <CommandItem key={t.to} value={`page ${t.label}`} onSelect={() => go(t.to)}>
              <PaletteRow icon={Compass} title={highlightMatch(t.label, query)} />
            </CommandItem>
          ))}
        </CommandGroup>

        {contentGroups.map((group) => {
          const Icon = GROUP_ICONS[group.heading];
          return (
            <Fragment key={group.heading}>
              <CommandSeparator />
              <CommandGroup heading={group.heading}>
                {group.items.map((item) => (
                  <CommandItem
                    key={item.id}
                    value={item.value}
                    keywords={item.keywords}
                    onSelect={() => go(item.to)}
                  >
                    <PaletteRow
                      icon={Icon}
                      title={highlightMatch(item.title, query)}
                      subtitle={item.subject || undefined}
                      chips={
                        <>
                          {item.subject && (
                            <PaletteChip className="hidden max-w-32 truncate sm:inline-flex">
                              {item.subject}
                            </PaletteChip>
                          )}
                          <PaletteChip>{item.meta}</PaletteChip>
                        </>
                      }
                    />
                  </CommandItem>
                ))}
              </CommandGroup>
            </Fragment>
          );
        })}

        <CommandSeparator />
        <CommandGroup heading="Actions">
          <CommandItem
            value="action import knowly deck course module notebook backup"
            onSelect={() => {
              onOpenChange(false);
              openImportPanel();
            }}
          >
            <PaletteRow icon={Upload} title="Import a Knowly file" />
          </CommandItem>
          <CommandItem value="action start daily review" onSelect={() => go("/review")}>
            <PaletteRow icon={Brain} title="Start daily review" />
          </CommandItem>
          <CommandItem value="action cram mode blitz" onSelect={() => go("/cram")}>
            <PaletteRow icon={Zap} title="Start a cram blitz" />
          </CommandItem>
          <CommandItem value="action drill weak spots" onSelect={() => go("/weak-spots")}>
            <PaletteRow icon={Target} title="Drill weak spots" />
          </CommandItem>
          <CommandItem value="action new journal entry" onSelect={() => go("/journal")}>
            <PaletteRow icon={BookOpen} title="Open study journal" />
          </CommandItem>
          <CommandItem
            value="action toggle sidebar collapse"
            onSelect={() => {
              updateSettings({ sidebarCollapsed: !state.settings.sidebarCollapsed });
              onOpenChange(false);
            }}
          >
            <PaletteRow
              icon={PanelLeft}
              title={state.settings.sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
            />
          </CommandItem>
          <CommandItem
            value="action switch theme dark light system appearance"
            onSelect={() => {
              updateSettings({ theme: nextThemeMode(themeMode) });
              onOpenChange(false);
            }}
          >
            <PaletteRow
              icon={Moon}
              title="Switch theme"
              chips={<PaletteChip>{themeModeLabel(themeMode)}</PaletteChip>}
            />
          </CommandItem>
          <CommandItem
            value="action potato mode barebones performance slow device animations off"
            onSelect={() => {
              // Potato Mode is device-local: updateSettings is the
              // existing mechanism and the store intercepts this key,
              // writing knowly.potato-mode.v1 on this device only —
              // never synced with the account (see lib/types.ts).
              updateSettings({ potatoMode: !potatoMode });
              onOpenChange(false);
            }}
          >
            <PaletteRow
              icon={Gauge}
              title={potatoMode ? "Turn Potato Mode off" : "Turn Potato Mode on"}
              subtitle="Barebones mode for this device"
              chips={
                <PaletteChip accent={potatoMode}>
                  {potatoMode ? "On" : "Off"} · this device
                </PaletteChip>
              }
            />
          </CommandItem>
          <CommandItem value="action keyboard shortcuts help" onSelect={() => go("/shortcuts")}>
            <PaletteRow icon={Keyboard} title="Keyboard shortcuts" />
          </CommandItem>
        </CommandGroup>
      </CommandList>
      <div
        aria-hidden="true"
        className="hidden items-center gap-4 border-t border-border px-5 py-2.5 text-[11px] font-medium text-muted-foreground sm:flex"
      >
        <span className="flex items-center gap-1.5">
          <kbd className="rounded-md border border-border bg-surface-2 px-1.5 py-0.5 font-mono text-[10px]">
            ↑↓
          </kbd>
          Navigate
        </span>
        <span className="flex items-center gap-1.5">
          <kbd className="rounded-md border border-border bg-surface-2 px-1.5 py-0.5 font-mono text-[10px]">
            ↵
          </kbd>
          Open
        </span>
        <span className="flex items-center gap-1.5">
          <kbd className="rounded-md border border-border bg-surface-2 px-1.5 py-0.5 font-mono text-[10px]">
            Esc
          </kbd>
          Close
        </span>
      </div>
    </CommandDialog>
  );
}

export function useCommandPalette() {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() === "k" && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        setOpen((v) => !v);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return { open, setOpen };
}
