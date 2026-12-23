# Knowly Design System — The Bound Edition

Fred's commission (15 Dec 2026): keep only the colour and the font, redo the
entire UI. This document describes the system that replaced the old
neo-brutalist / sticker language. It is the contract later surface phases
build against: if a surface needs a treatment that is not here, add it here
first, then use it.

Refreshed for 6.0 (22 Dec 2026, PR #99 + Wave D): compact density tokens,
the dark-mode box rule, and light papers are now part of the contract
below. Where this document and `src/styles.css` disagree, the stylesheet
is the implementation and this file is the bug — fix this file.

## The idea

Knowly as a **beautifully bound study book that behaves like premium SaaS**:
warm paper canvas, white sheets floating on it with soft layered shadow,
hairline rules instead of ink borders, generous margins, tight display type,
and exactly one accent doing the talking per surface. Premium here means
restraint — whitespace, hierarchy, and depth — not more decoration.

What survived the redo, by instruction: the Paper & Ink palette (warm paper,
espresso ink, Coral Ink, grape, the block tints), the three fonts
(Space Grotesk / DM Sans / JetBrains Mono), dark mode, the motion tokens,
print output, and every component's props and behaviour.

What changed: layout language, spacing rhythm, radii, elevation, borders,
surface treatment, navigation/sidebar/header/mobile composition, page
chrome, and the styling of every primitive.

## Principles

1. **Sheets on paper.** Content lives on white sheets (`panel`, `Card`)
   floating over the warm paper canvas. The header is a sheet too — inset,
   rounded, lifted. The sidebar is the exception: it stays docked flush to
   the left viewport edge, full height, hairline-separated.
2. **Hairlines, not ink rules.** Separation comes from surface steps and
   elevation. Borders are 1px warm hairlines (`--border`); field boundaries
   (`--input`) are one step stronger. Thick borders are gone.
3. **Layered elevation, never offset.** Shadows are a tight contact layer
   plus a wide warm ambient falloff (`--elevation-1/2/3/overlay`). No hard
   offset ("sticker") shadows anywhere in new work.
4. **One accent per surface.** Coral Ink is the accent: primary action,
   active tick, progress fill, focus. Grape is the secondary voice. Block
   tints appear as quiet washes (≤10% mixes) or small tiles, never as
   full-bleed loud fills behind text.
5. **Compact, rhythmic spacing (6.0).** One density rhythm from tokens
   (`--space-*`, `--card-pad`, `--section-gap`): 16px card interiors,
   20–24px section gaps, page gutters 16/20/24px at lg on the default
   density. Air still beats a box, but pages no longer spend a third of
   the viewport on chrome before content starts.
6. **Hierarchy by type and space.** Display titles are large and tight
   (−0.03em); section labels are mono eyebrows; body copy is calm
   15px/1.7 muted. Size and space separate; boxes are the last resort.
7. **Calm motion.** Transform/opacity only, timed by `--motion-*` tokens,
   exits faster than entrances, everything still under reduced motion and
   Potato Mode. Hover lifts a sheet 2px; press settles it. Nothing loops
   except live states (spinner, typing, recording) and the marquee.
8. **Accessible by construction.** 44px default touch targets (the control
   ladder's default height _is_ 44px), visible coral focus, WCAG AA text,
   keyboard paths preserved from the old shell.

## Colour (unchanged palette, new roles)

Tokens live in `src/styles.css` (`:root` = Daylight, `.dark` = Night).
Values are oklch; the hex anchors are paper `#FCF9F3`, espresso ink
`#1B1610`, Coral Ink `#C1282E`.

| Token                                       | Role                                                                                      |
| ------------------------------------------- | ----------------------------------------------------------------------------------------- |
| `--background`                              | Warm paper canvas                                                                         |
| `--foreground`                              | Espresso ink text                                                                         |
| `--surface`                                 | White sheet (cards, rail, header bar, dialogs)                                            |
| `--surface-2`                               | Warm inset: wells, segmented tracks, hover fills                                          |
| `--surface-hover`                           | One step deeper: tracks, scrollbar thumb, pressed fills                                   |
| `--primary` / `--primary-hover`             | Coral Ink, the one accent; hover moves away from the label colour                         |
| `--accent`                                  | Deep grape, secondary voice (sparingly)                                                   |
| `--muted-foreground`                        | Secondary text, AA on paper and surface                                                   |
| `--border`                                  | Hairline sheet edge (light: warm near-paper; dark: a step above the surface)              |
| `--input`                                   | Field boundary, a step stronger than `--border`                                           |
| `--ring`                                    | Focus coral                                                                               |
| `--success` / `--warning` / `--destructive` | Status, each with a `-foreground` companion                                               |
| `--block-*` + `--ink`                       | Fixed brand tints, always paired with black ink; now used as washes/tiles, not loud fills |
| `--sidebar*`                                | The docked rail (white sheet in light mode)                                               |

Rules: never hard-code a colour in a component; use tokens. Opacity
modifiers (`bg-primary/10`) are the tint mechanism. Contrast-high mode
restores full-strength `--border`/`--input`; colourblind mode remaps
success/destructive. Both keep working because they only move tokens.

## Typography (unchanged fonts, new hierarchy)

- **Display:** Space Grotesk — page titles, card titles, KPI figures,
  dialog titles. Tight tracking (−0.02 to −0.03em), line-height ≈1.05–1.15.
- **Body/UI:** DM Sans — 15px body, 14px dense UI, 13px meta. Semibold is
  the emphasis weight; bold is reserved for figures and the wordmark.
- **Mono:** JetBrains Mono — eyebrows, kbd chips, tabular meta. Eyebrows are
  12px sentence case, near-zero tracking, muted (`eyebrow` utility) —
  hierarchy from placement and colour, not shouting small caps.

Page title: 28px, 32px from `sm` (`--text-page-title`), display bold.
Section title: 18px (`--text-section`). Card title: 16px display
semibold (`--text-card-title`). Body 14px (`--text-body`), meta 12px
(`--text-meta`). Description: 15px/24px muted, max ~65ch.

## Shape, elevation, spacing

- **Radii** derive from `--radius` (the user's Corner radius setting,
  default 1rem) on a monotonic scale (6.0): `rounded-sm` −10px,
  `md` −6px, `lg` −2px (fields), `xl` +2px (cards), `2xl` +6px
  (sheets/panels), `3xl` +10px, `4xl` +14px, floored at 0. Buttons,
  badges, chips, switches, and segmented controls are full pills.
  Dialogs/sheets are 28px. Never mix a square corner into a sheet.
- **Elevation:** `shadow-sheet` (resting card/rail/header) <
  `shadow-lift` (hover, menus) < `shadow-float` (popovers, toasts, mobile
  More) < `shadow-overlay` (dialogs, sheets). Legacy `--shadow-panel` /
  `--shadow-forge` alias elevation-1/3 so untouched surfaces inherit the
  new depth automatically. Potato Mode flattens all of it; hairlines and
  surface steps carry separation there.
- **Controls:** one ladder (`--control-h-sm/h/lg` = 38/44/52px,
  `--control-px-*`, `--control-fs-*`) shared by buttons, inputs, selects.
  Settings → Button size and small screens move the whole ladder.
- **Page gutter:** density-aware shell padding; the 6.0 default rhythm
  is p-4 / sm:p-5 / lg:p-6 (spacious p-5 / sm:p-7 / lg:p-10). Content
  caps at 1440px; full-bleed routes (chat) and the dashboard opt out,
  as before.

## Shell anatomy

- **Sidebar rail:** docked flush to the left viewport edge, full height,
  hairline right border, no inset/radius/shadow; 248px wide at lg
  (288px in course mode, 72px collapsed icon rail). Content offsets by
  rail width. Brand block at top, quiet nav rows, XP card and
  collapse control in a hairline-divided footer.
- **Nav rows:** 16px-radius rows; icon in a tile that only tints
  (`bg-primary/10`, coral glyph) when active. Active row = inset fill +
  semibold label + short coral tick at the left edge. Group headings are
  mono eyebrows; the collapse chevron appears on hover/focus.
- **Header:** floating bar (sticky, 12px inset, `shadow-sheet`) holding the
  local-first status pill, a quiet command-palette trigger with kbd chip,
  streak/XP chips on inset fills, and account actions. No lemon fills, no
  offset shadows.
- **Mobile nav:** floating segmented bar under the header; the active
  destination is the one coral pill. "More" opens a floating 24px sheet
  below the bar (controlled popover, outside-tap/Escape close, text-size
  stepper keep-open — behaviour unchanged).
- **Course mode:** the rail becomes the course outline — eyebrow subject,
  display title, slim progress, module rows with number tiles, lesson rows
  with completion glyphs, Continue/Print actions in the footer. On mobile
  it collapses to a floating contents bar.
- **PageHeader:** coral rule, optional `eyebrow`, 28/32px title, calm
  description, actions wrap below the title when space is limited
  (action groups never collapse the title column), hairline close.
  This is the page chrome every route inherits; surfaces should not
  invent their own.

## Primitives (`src/components/ui/*`)

Props, variants, and exports are unchanged from the previous system; only
the dress is new.

- **Button:** pill; `default`/`destructive` solid with sheet shadow and a
  1px hover lift; `outline` white sheet with hairline; `secondary` inset
  fill; `ghost` quiet text that fills on hover; `link` coral underline.
  Loading spinner + `aria-busy` behaviour unchanged.
- **Card:** `rounded-xl` sheet, hairline, `shadow-sheet`, 16px
  interiors (20px from `sm`), display title. **Badge:** quiet pill, solid only for accent/destructive states.
- **Input / Textarea / Select:** 16px-radius fields, hairline-strong
  boundary, coral border + soft 4px coral halo on focus, 16px text on
  phones (no iOS zoom). Select menu is a floating sheet; the focused item
  is an inset fill with a coral check.
- **Dialog / AlertDialog:** 28px sheet, `shadow-overlay`, 32px interior,
  display title, left-aligned header, pill actions, round quiet close.
  Overlay is flat 40% black — no blur (Chromium 109 + old-laptop budget).
- **Sheet:** floating inset panel, 12px off every edge, 28px corners —
  a drawer that reads as a sheet of paper, not a wall.
- **Command:** 56px search row, mono group eyebrows, 44px rows, inset-fill
  selection, kbd-chip shortcuts, generous empty state.
- **Switch:** 48×28 pill, coral when on, white thumb with sheet shadow.
  **Slider:** slim track, coral fill, white thumb with coral rim.
  **Progress:** slim inset track, coral fill, transform-animated.
- **Sonner toasts:** floating sheets with pill actions. **Label:** 14px
  semibold. **IconSwap:** opacity + 0.85 scale crossfade, as before.

## Utility vocabulary for later phases

Defined in `src/styles.css`; prefer these over re-deriving treatments:

| Utility                                                                                       | Use                                                             |
| --------------------------------------------------------------------------------------------- | --------------------------------------------------------------- |
| `panel`                                                                                       | Base sheet: white, hairline, 26px, sheet shadow                 |
| `panel-quiet`                                                                                 | Recessed warm well inside a sheet                               |
| `panel-outline`                                                                               | Structure-only grouping, no fill/shadow                         |
| `block-hover`                                                                                 | Interactive sheet lift (link/button cards only)                 |
| `hover-lift`                                                                                  | Same lift for non-panel elements                                |
| `press`                                                                                       | 0.98 press settle                                               |
| `eyebrow`                                                                                     | Mono small-caps section label                                   |
| `kpi-label` / `kpi-value`                                                                     | Stat label + tabular display figure                             |
| `chip`                                                                                        | Neutral meta pill (counts, subjects, states)                    |
| `icon-tile`                                                                                   | Tinted square behind an icon                                    |
| `empty-state`                                                                                 | Dashed-hairline centred empty block                             |
| `skeleton`                                                                                    | Loading placeholder bar (opacity pulse)                         |
| `bento-grid` / `bento-cell`                                                                   | Feature/stat bento rhythm and cell                              |
| `marquee` / `marquee-track`                                                                   | Subject marquee (duplicate content once)                        |
| `dot-grid` / `dot-grid-soft`                                                                  | Faint paper texture washes                                      |
| `transition-paper`                                                                            | Colour/opacity/transform/elevation transitions on motion tokens |
| `anim-fade-up` / `anim-fade-in` / `anim-pop` / `anim-slide-left` / `anim-confirm` / `stagger` | Entrances on motion tokens                                      |
| `hit-44` / `hit-44-sm`                                                                        | Invisible 44px hit-area extension                               |
| `shadow-sheet/lift/float/overlay`                                                             | Elevation scale                                                 |

Migration checklist for a surface: replace `border-[2px]/[3px]` with
`border`, delete hard-offset `shadow-[Npx_Npx_0_0_var(--shadow-ink)]` in
favour of the elevation scale, replace lemon active fills with inset fill

- coral tick/figure, swap `font-bold` UI text for semibold, set padding
  to the density-token rhythm, and let `PageHeader` own the top of the page.

## Density tokens (6.0)

Defined in `:root` in `src/styles.css`; shared utilities consume them
(`bento-cell` padding is `--card-pad`, `empty-state` and `bento-grid`
use `--space-*`), and new surfaces should too instead of inventing
one-off spacing:

| Token               | Value   | Role                                |
| ------------------- | ------- | ----------------------------------- |
| `--space-1` … `-10` | 4–40px  | The one spacing scale               |
| `--gutter`          | 16px    | Page gutter base                    |
| `--section-gap`     | 20px    | Gap between page sections           |
| `--card-pad`        | 16px    | Card/panel interior                 |
| `--card-gap`        | 12px    | Gap inside card stacks              |
| `--row-min-h`       | 44px    | Minimum interactive row height      |
| `--text-meta/body`  | 12/14px | Meta and body type                  |
| `--text-card-title` | 16px    | Card titles                         |
| `--text-section`    | 18px    | Section titles                      |
| `--text-page-title` | 32px    | Page titles (28px on small screens) |

Deliberate exceptions stay roomy: study/review/quiz focus surfaces,
the focus timer, onboarding, and course/module reading (uncrowded by
Fred's ruling) do not compress to the default rhythm.

## Dark mode: the box rule

Fred's rule (16 Dec 2026), app-wide: **whenever anything sits inside a
box, the box either does not exist or matches the background colour
exactly** — it must never stick out as a grey rectangle. In `.dark`,
`--surface`, `--surface-2`, card/popover/sidebar tokens are the
background value itself, and panel/bento/chip borders and shadows are
removed; separation comes from spacing and hairlines. `--surface-hover`
keeps one step because hover is a state, not a static box. Deliberately
left: table/grid hairlines (structure), input borders (field
affordance), the empty-state dashed edge, skeleton bars, and overlay
shadows (floating layers).

## Papers stay light

All papers and prints — cheat sheets, exam/module/course/flashcard
previews, notebook paper — render as light paper regardless of app
mode (`.paper-skin` / `.cheat-sheet` / `.light-sheet` pin the light
tokens); only the chrome around them follows the mode. A dark-mode
user still gets a white sheet they can print.

## Motion

Tokens unchanged: `--motion-fast/standard/exit/emphasized/entrance`, each
dividing by `--speed` (Settings animation speed), with `--ease-out-paper`,
`--ease-standard`, `--ease-pop`. Transform/opacity only. Reduced motion
and Potato Mode neutralise centrally — components must not add their own
looping or layout animation. No framer-motion; no view transitions.

## Constraints honoured

- Chromium 109: no new `oklch()`/`color-mix()` beyond existing patterns
  (shadow alphas are `rgba()` literals), no `:has()` tricks, no
  backdrop-blur dependence, no view transitions.
- No new dependencies. Print styles and document themes untouched —
  printed output is byte-for-byte the old behaviour.
- Dark mode, contrast-high, colourblind, font scale, button size, corner
  radius, density, wallpaper, and Potato Mode all keep working through
  the same tokens/settings as before.

## Inspiration and licences

Structure and spacing were reimplemented from free sources; no code was
vendored. MIT sources may be adapted with notices if a later phase copies
markup; Commons Clause / proprietary sources are inspiration-only.

| Decision                                             | Source                                                                                                          | Licence note                                                                                       |
| ---------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| Premium spacing, semantic-token blocks               | MiniDev UI, Kairo Blocks Lite, themes.dev free                                                                  | MIT (themes.dev Pro extras excluded)                                                               |
| Floating inset sidebar/header, dashboard composition | shadcn/ui Blocks (sidebar/dashboard), 21st.dev Dashboard Shell #43212, Sidebar #31454, Dashboard Sidebar #14941 | shadcn MIT; 21st per-component licence unverified — inspiration/reimplement only, code not fetched |
| Bento grid + subject marquee restraint               | Magic UI (bento/marquee), 21st bento shortlist                                                                  | Magic UI MIT; marquee reimplemented in plain CSS; 21st inspiration-only                            |
| Hard-shadow cousin, softened into layered elevation  | HyperUI neobrutalism set                                                                                        | MIT                                                                                                |
| KPI label/figure vocabulary                          | Tremor                                                                                                          | Apache-2.0 components / MIT blocks; vocabulary only                                                |
| Command menu, dialog, sheet patterns                 | shadcn/ui + Radix primitives (already the substrate)                                                            | MIT                                                                                                |
| Segmented controls, quiet chips, pill actions        | Untitled UI React / HeroUI patterns                                                                             | MIT core / Apache-2.0; patterns only, restyled to Paper & Ink                                      |

Explicitly not used: React Bits, Animate UI, Canvas UI (MIT + Commons
Clause), Aceternity (proprietary), Cruip (GPL) — inspiration at most, and
nothing from them is in this system.

## App-proper revamp elements

Attribution for the app-proper revamp. Patterns and vocabulary were
reimplemented in Paper & Ink; no code was vendored beyond the libraries
already in the dependency tree.

| Element / vocabulary                                                                  | Source                       | Licence                                                                         |
| ------------------------------------------------------------------------------------- | ---------------------------- | ------------------------------------------------------------------------------- |
| Command menu                                                                          | cmdk                         | MIT                                                                             |
| Toasts                                                                                | Sonner                       | MIT                                                                             |
| Activity heatmap pattern                                                              | react-activity-calendar      | MIT — inspiration only, reimplemented                                           |
| Bento / marquee patterns                                                              | Magic UI                     | MIT                                                                             |
| Neobrutalism cousin, softened                                                         | HyperUI                      | MIT                                                                             |
| KPI / chart vocabulary                                                                | Tremor                       | Apache-2.0 components / MIT blocks — vocabulary only                            |
| Dialog, sheet, command substrate                                                      | shadcn/ui + Radix primitives | MIT                                                                             |
| Prompt transparency vocabulary ("what your AI will read", exact counts, rough tokens) | AI Elements / prompt-kit     | MIT — vocabulary only, reimplemented                                            |
| Component references by id in code comments                                           | 21st.dev                     | Inspiration only — per-component licence unverified, code not fetched or copied |

Explicitly not used: React Bits, Animate UI and Canvas UI (MIT +
Commons Clause), Aceternity (proprietary) — inspiration at most, and
nothing from them is in the app.

## Phase 3 primitives (23 Dec 2026)

Modern-element pass, everywhere via shared primitives — zero new
dependencies (Motion deferred, Recharts skipped for hand SVG,
TanStack Table only for a true grid; Aceternity/Magic/21st patterns
reimplemented, never vendored). New in `src/components/ui/`: `Table`
(semantic, mono headers, tabular numerals), `SegmentedControl`
(radiogroup, roving tabindex), `Tooltip` (hover + focus, aria-hidden
echo of the control's name), `Checkbox` / `NativeSelect` (native
semantics, Input dress), `Separator`, `Sparkline` (real values only,
renders nothing under two points), `Field` (label/hint/error with
aria-describedby + aria-invalid wiring), `Breadcrumb`. The base
layer also dresses every native select/checkbox/radio/range in the
app (utilities win; papers/prints excluded), and text-entry
primitives carry an `aria-invalid` dress. Full route-by-route ledger:
`docs/design-polish-ledger.md`.
