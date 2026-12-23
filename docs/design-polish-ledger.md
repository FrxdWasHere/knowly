# Design polish ledger — Track A / Phase 3 (everywhere)

Base: main `c3dced5` (local worktree branched from `335828a`, the #116 head merged into it; touched files verified against main before push). Branch `feat/polish-design-system`. Status key: **done** = shipped in this PR, **inherits** = modernised via shared primitives/tokens/base layer, **exception** = deliberate, reason given.

## Library evaluation (no new dependencies)

| Candidate | Verdict | Evidence |
|---|---|---|
| shadcn/ui patterns | done — Table, SegmentedControl (toggle-group/radio), Tooltip, Checkbox, NativeSelect, Separator, Breadcrumb, Field added to `src/components/ui/` | MIT patterns reimplemented in Paper & Ink; existing Radix substrate reused |
| Radix | already in (dialog/alert/select/slider/switch/label/slot) | package.json; no duplicate primitive added where Radix exists |
| Sonner | already in, restyled previously | `ui/sonner.tsx`; no second toast system |
| cmdk | already in; match-highlighting added | `command-palette.tsx` `highlightMatch` (21st id 46285 pattern) |
| Lucide | already in | icons in all new primitives |
| 21st.dev | find-only scout used (24 searches, shortlist in evidence); patterns reimplemented, no code fetched/vendored, licences unverified | streak/bento (dashboard sparkline), field validation, cmdk highlight, empty/skeleton (existing), questionnaire/flashcard (existing study surfaces) |
| Aceternity / Magic UI | patterns only | marquee/bento already reimplemented in CSS; glow/tilt/beams rejected (Potato, off-brand) |
| Motion | deferred | CSS/tw-animate covers current motion; runtime cost vs ~2.35MB gzip budget, Potato conflict |
| Recharts | skipped | hand SVG Sparkline/heatmap/rings cover small multiples, zero deps |
| TanStack Table | only for a true grid | current tables small/read-only; semantic Table primitive instead |

## Shipped this PR (done)

- New primitives: Table, SegmentedControl, Tooltip, Checkbox, NativeSelect, Separator, Sparkline, Field, Breadcrumb (+10 tests).
- Base layer: every native select/checkbox/radio/range/summary/link app-wide inherits Paper & Ink field language (utilities still win; papers/prints excluded).
- aria-invalid dress on Input/Textarea/NativeSelect.
- Forge base layer adopts SegmentedControl + NativeSelect + Checkbox → every Prompt Forge subsection.
- Gradebook (2 tables) + Report (table + Field date range) adopt Table/Field.
- Dashboard widget chrome adopts Tooltip; Recent activity gains real-data accuracy Sparkline (hidden under 2 sessions).
- Command palette: matched-letter highlighting for pages/decks/courses/modules.
- Login: last native `window.confirm` replaced with themed ConfirmDialog (same guards/wording, re-runs checks on confirm).

## Route inventory (88 routes)

| Route file | PageHeader | Panel | Button | EmptyState | Anim | Status / reason |
|---|---|---|---|---|---|---|
| `__root.tsx` | — | — | ✓ | — | — | inherits — Shared shell/PageHeader/panel/Button + base-layer controls inherit |
| `_authenticated/achievements.tsx` | ✓ | — | — | — | — | inherits — Shared shell/PageHeader/panel/Button + base-layer controls inherit |
| `_authenticated/activity.tsx` | ✓ | — | ✓ | — | — | inherits — Shared shell/PageHeader/panel/Button + base-layer controls inherit |
| `_authenticated/arena.$deckId.tsx` | — | — | — | — | — | inherits — Focus study surface: deliberate roomy exception (DESIGN.md); primitives/tokens inherit |
| `_authenticated/bookmarks.tsx` | ✓ | — | — | — | ✓ | inherits — Shared shell/PageHeader/panel/Button + base-layer controls inherit |
| `_authenticated/cards.tsx` | ✓ | — | — | — | — | inherits — Shared shell/PageHeader/panel/Button + base-layer controls inherit |
| `_authenticated/chat.tsx` | — | — | ✓ | — | — | inherits — Full-bleed chat: shell exception; base-layer controls + tokens inherit |
| `_authenticated/cheat-sheets.$cheatSheetId.tsx` | — | — | ✓ | — | — | inherits — Shared shell/PageHeader/panel/Button + base-layer controls inherit |
| `_authenticated/cheat-sheets.forge.tsx` | ✓ | — | ✓ | — | — | inherits — Forge base layer (SegmentedControl/NativeSelect/Checkbox) propagates here |
| `_authenticated/cheat-sheets.index.tsx` | ✓ | — | ✓ | — | — | inherits — Shared shell/PageHeader/panel/Button + base-layer controls inherit |
| `_authenticated/courses.$courseId.edit.tsx` | ✓ | — | ✓ | — | — | inherits — Shared shell/PageHeader/panel/Button + base-layer controls inherit |
| `_authenticated/courses.$courseId.index.tsx` | — | — | ✓ | — | ✓ | inherits — Shared shell/PageHeader/panel/Button + base-layer controls inherit |
| `_authenticated/courses.$courseId.lessons.$lessonId.tsx` | — | — | ✓ | — | ✓ | inherits — Shared shell/PageHeader/panel/Button + base-layer controls inherit |
| `_authenticated/courses.$courseId.print.tsx` | — | — | ✓ | — | — | inherits — Paper/print surface: light-paper rule wins; chrome inherits, sheet unchanged |
| `_authenticated/courses.$courseId.quiz.tsx` | ✓ | — | ✓ | — | ✓ | inherits — Shared shell/PageHeader/panel/Button + base-layer controls inherit |
| `_authenticated/courses.$courseId.tsx` | — | — | — | — | — | inherits — Shared shell/PageHeader/panel/Button + base-layer controls inherit |
| `_authenticated/courses.forge.tsx` | ✓ | — | ✓ | — | ✓ | inherits — Forge base layer (SegmentedControl/NativeSelect/Checkbox) propagates here |
| `_authenticated/courses.import.tsx` | — | — | — | — | — | inherits — Shared shell/PageHeader/panel/Button + base-layer controls inherit |
| `_authenticated/courses.index.tsx` | ✓ | — | ✓ | — | ✓ | inherits — Shared shell/PageHeader/panel/Button + base-layer controls inherit |
| `_authenticated/cram.tsx` | ✓ | — | ✓ | — | ✓ | inherits — Focus study surface: deliberate roomy exception (DESIGN.md); primitives/tokens inherit |
| `_authenticated/dashboard.tsx` | ✓ | — | ✓ | ✓ | ✓ | inherits — Bento widgets; Tooltip + Sparkline adopted this PR |
| `_authenticated/deck-tools.tsx` | ✓ | — | ✓ | — | — | inherits — Shared shell/PageHeader/panel/Button + base-layer controls inherit |
| `_authenticated/decks.$deckId.flashcards.tsx` | — | — | ✓ | — | — | inherits — Shared shell/PageHeader/panel/Button + base-layer controls inherit |
| `_authenticated/decks.$deckId.tsx` | ✓ | — | ✓ | — | ✓ | inherits — Shared shell/PageHeader/panel/Button + base-layer controls inherit |
| `_authenticated/decks.index.tsx` | ✓ | — | ✓ | — | ✓ | inherits — Shared shell/PageHeader/panel/Button + base-layer controls inherit |
| `_authenticated/duels.$duelId.play.tsx` | ✓ | — | ✓ | — | ✓ | inherits — Shared shell/PageHeader/panel/Button + base-layer controls inherit |
| `_authenticated/duels.$duelId.tsx` | ✓ | — | ✓ | — | — | inherits — Shared shell/PageHeader/panel/Button + base-layer controls inherit |
| `_authenticated/duels.tsx` | ✓ | — | ✓ | — | — | inherits — Shared shell/PageHeader/panel/Button + base-layer controls inherit |
| `_authenticated/exam.tsx` | — | — | — | — | — | inherits — Focus study surface: deliberate roomy exception (DESIGN.md); primitives/tokens inherit |
| `_authenticated/exams.$examId.tsx` | ✓ | — | ✓ | — | — | inherits — Shared shell/PageHeader/panel/Button + base-layer controls inherit |
| `_authenticated/exams.forge.tsx` | ✓ | — | ✓ | — | — | inherits — Forge base layer (SegmentedControl/NativeSelect/Checkbox) propagates here |
| `_authenticated/exams.index.tsx` | ✓ | — | ✓ | — | — | inherits — Shared shell/PageHeader/panel/Button + base-layer controls inherit |
| `_authenticated/focus.tsx` | ✓ | — | ✓ | — | ✓ | inherits — Focus study surface: deliberate roomy exception (DESIGN.md); primitives/tokens inherit |
| `_authenticated/forge.tsx` | ✓ | — | ✓ | — | — | inherits — Forge base layer (SegmentedControl/NativeSelect/Checkbox) propagates here |
| `_authenticated/format.tsx` | ✓ | — | ✓ | — | ✓ | inherits — Paper/print surface: light-paper rule wins; chrome inherits, sheet unchanged |
| `_authenticated/friends.tsx` | ✓ | — | ✓ | — | ✓ | inherits — Shared shell/PageHeader/panel/Button + base-layer controls inherit |
| `_authenticated/generate.tsx` | ✓ | — | ✓ | — | — | inherits — Forge base layer (SegmentedControl/NativeSelect/Checkbox) propagates here |
| `_authenticated/goals.tsx` | ✓ | — | ✓ | — | — | inherits — Shared shell/PageHeader/panel/Button + base-layer controls inherit |
| `_authenticated/gradebook.tsx` | ✓ | — | ✓ | — | — | inherits — Table primitive adopted this PR |
| `_authenticated/import.tsx` | — | — | — | — | — | inherits — Shared shell/PageHeader/panel/Button + base-layer controls inherit |
| `_authenticated/journal.tsx` | ✓ | — | ✓ | — | ✓ | inherits — Shared shell/PageHeader/panel/Button + base-layer controls inherit |
| `_authenticated/labels.tsx` | ✓ | — | ✓ | — | ✓ | inherits — Shared shell/PageHeader/panel/Button + base-layer controls inherit |
| `_authenticated/leagues.tsx` | ✓ | — | ✓ | — | — | inherits — Shared shell/PageHeader/panel/Button + base-layer controls inherit |
| `_authenticated/leeches.tsx` | ✓ | — | ✓ | — | — | inherits — Shared shell/PageHeader/panel/Button + base-layer controls inherit |
| `_authenticated/library-study-ui.tsx` | — | — | — | — | — | inherits — Shared shell/PageHeader/panel/Button + base-layer controls inherit |
| `_authenticated/library.tsx` | ✓ | — | ✓ | — | ✓ | inherits — Shared shell/PageHeader/panel/Button + base-layer controls inherit |
| `_authenticated/live.$code.tsx` | — | — | ✓ | — | — | inherits — Shared shell/PageHeader/panel/Button + base-layer controls inherit |
| `_authenticated/live.tsx` | ✓ | — | ✓ | — | — | inherits — Shared shell/PageHeader/panel/Button + base-layer controls inherit |
| `_authenticated/modules.$moduleId.index.tsx` | ✓ | — | ✓ | — | — | inherits — Shared shell/PageHeader/panel/Button + base-layer controls inherit |
| `_authenticated/modules.$moduleId.print.tsx` | — | — | ✓ | — | — | inherits — Paper/print surface: light-paper rule wins; chrome inherits, sheet unchanged |
| `_authenticated/modules.$moduleId.tsx` | — | — | — | — | — | inherits — Shared shell/PageHeader/panel/Button + base-layer controls inherit |
| `_authenticated/modules.forge.tsx` | ✓ | — | ✓ | — | — | inherits — Forge base layer (SegmentedControl/NativeSelect/Checkbox) propagates here |
| `_authenticated/modules.import.tsx` | — | — | — | — | — | inherits — Shared shell/PageHeader/panel/Button + base-layer controls inherit |
| `_authenticated/modules.index.tsx` | ✓ | — | ✓ | — | ✓ | inherits — Shared shell/PageHeader/panel/Button + base-layer controls inherit |
| `_authenticated/modules.prompter.tsx` | ✓ | — | ✓ | — | — | inherits — Forge base layer (SegmentedControl/NativeSelect/Checkbox) propagates here |
| `_authenticated/notes.$notebookId.tsx` | — | — | ✓ | — | — | inherits — Shared shell/PageHeader/panel/Button + base-layer controls inherit |
| `_authenticated/notes.index.tsx` | ✓ | — | ✓ | — | ✓ | inherits — Shared shell/PageHeader/panel/Button + base-layer controls inherit |
| `_authenticated/onboarding.tsx` | — | — | ✓ | — | ✓ | inherits — First-run flow; base-layer native controls + tokens inherit |
| `_authenticated/papers.tsx` | ✓ | — | ✓ | — | — | inherits — Paper/print surface: light-paper rule wins; chrome inherits, sheet unchanged |
| `_authenticated/print.tsx` | ✓ | — | ✓ | — | — | inherits — Paper/print surface: light-paper rule wins; chrome inherits, sheet unchanged |
| `_authenticated/question-bank.index.tsx` | ✓ | — | ✓ | — | — | inherits — Shared shell/PageHeader/panel/Button + base-layer controls inherit |
| `_authenticated/question-bank.mock.tsx` | — | — | ✓ | — | — | inherits — Shared shell/PageHeader/panel/Button + base-layer controls inherit |
| `_authenticated/question-bank.tsx` | — | — | — | — | — | inherits — Shared shell/PageHeader/panel/Button + base-layer controls inherit |
| `_authenticated/quiz.tsx` | — | — | — | — | — | inherits — Focus study surface: deliberate roomy exception (DESIGN.md); primitives/tokens inherit |
| `_authenticated/report.tsx` | ✓ | — | ✓ | — | — | inherits — Table + Field adopted this PR; printable sheet stays light |
| `_authenticated/review.tsx` | — | — | ✓ | ✓ | ✓ | inherits — Focus study surface: deliberate roomy exception (DESIGN.md); primitives/tokens inherit |
| `_authenticated/route.tsx` | — | — | — | — | — | inherits — Shared shell/PageHeader/panel/Button + base-layer controls inherit |
| `_authenticated/settings.tsx` | ✓ | — | ✓ | — | ✓ | inherits — Shared shell/PageHeader/panel/Button + base-layer controls inherit |
| `_authenticated/shortcuts.tsx` | ✓ | — | — | — | — | inherits — Shared shell/PageHeader/panel/Button + base-layer controls inherit |
| `_authenticated/snapshots.tsx` | ✓ | — | ✓ | — | — | inherits — Shared shell/PageHeader/panel/Button + base-layer controls inherit |
| `_authenticated/social-profile.tsx` | ✓ | — | ✓ | — | ✓ | inherits — Shared shell/PageHeader/panel/Button + base-layer controls inherit |
| `_authenticated/stats.tsx` | ✓ | — | ✓ | — | — | inherits — Shared shell/PageHeader/panel/Button + base-layer controls inherit |
| `_authenticated/streak-races.tsx` | ✓ | — | ✓ | — | — | inherits — Shared shell/PageHeader/panel/Button + base-layer controls inherit |
| `_authenticated/study-rooms.$code.tsx` | — | — | — | — | — | inherits — Shared shell/PageHeader/panel/Button + base-layer controls inherit |
| `_authenticated/study-rooms.tsx` | — | — | — | — | — | inherits — Shared shell/PageHeader/panel/Button + base-layer controls inherit |
| `_authenticated/study.$deckId.tsx` | ✓ | — | ✓ | — | ✓ | inherits — Focus study surface: deliberate roomy exception (DESIGN.md); primitives/tokens inherit |
| `_authenticated/tags.tsx` | ✓ | — | ✓ | — | — | inherits — Shared shell/PageHeader/panel/Button + base-layer controls inherit |
| `_authenticated/timetable.tsx` | ✓ | — | ✓ | — | — | inherits — Shared shell/PageHeader/panel/Button + base-layer controls inherit |
| `_authenticated/weak-spots.tsx` | ✓ | — | ✓ | — | — | inherits — Shared shell/PageHeader/panel/Button + base-layer controls inherit |
| `account.tsx` | — | — | ✓ | — | ✓ | inherits — Shared shell/PageHeader/panel/Button + base-layer controls inherit |
| `auth.callback.tsx` | — | — | — | — | — | inherits — Shared shell/PageHeader/panel/Button + base-layer controls inherit |
| `auth.reset-password.tsx` | — | — | ✓ | — | — | inherits — Shared shell/PageHeader/panel/Button + base-layer controls inherit |
| `index.tsx` | — | — | ✓ | — | ✓ | inherits — Landing: shared tokens/primitives inherit; tilted Biology flashcard overlap left untouched per Fred |
| `login.tsx` | — | — | ✓ | — | ✓ | inherits — Split sign-in already; native confirm replaced with ConfirmDialog this PR |
| `privacy.tsx` | — | — | — | — | — | inherits — Shared shell/PageHeader/panel/Button + base-layer controls inherit |
| `share-preview.$previewId.tsx` | — | — | ✓ | — | ✓ | inherits — Shared shell/PageHeader/panel/Button + base-layer controls inherit |
| `share.$token.tsx` | — | — | ✓ | — | ✓ | inherits — Shared shell/PageHeader/panel/Button + base-layer controls inherit |
| `terms.tsx` | — | — | — | — | — | inherits — Shared shell/PageHeader/panel/Button + base-layer controls inherit |

## Unverified
- Live eyeball (landing/dashboard/library/study, dark mode, phone) — Fred.
- Real-printer output unchanged claim rests on paper exclusion + no print CSS touched; not printed.
- Chromium 109: new CSS uses existing patterns only (color-mix already in codebase, no :has/view-transitions/backdrop-blur added); not run on 109.
- Screenshots: see PR body (demo profile) or stated absence.
