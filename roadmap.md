# App design continuity

- [x] Promote homepage Ocean Deep tokens across all app screens and overlays.
- [x] Refine shared navigation, page headings, panels, and workspace presentation.
- [x] Verify study pages and theme rendering.
- [x] Remove every warm accent and legacy warm-theme reference.
- [x] Verify Ocean Deep across public and study screens.
- [x] Audit theme coverage across public pages, onboarding, workspace screens, overlays, charts, and print previews.
- [x] Remove fixed Ocean Deep page scopes and make pre-load/error states reuse the selected palette.

# Spaced repetition

- [x] SRS scheduler, Daily Review session, dashboard widget, deck due rings.
- [x] Verified with sample data: review grading, XP, forecast and due counts all render correctly.

# Branding

- [x] Use src-tauri/icons artwork as the single app logo everywhere.

# Responsive widget layouts

- [x] Reflow widget-heavy views across phone, tablet, landscape, and wide desktop sizes.
- [x] Make the Spaced Repetition dashboard widget full-width and use its horizontal space efficiently.
- [x] Verify no overflow, overlap, or stranded grid space at representative viewports.

# 15 new sidebar features (all fully offline — no network calls, no accounts)

Built one at a time, in this order:

1. [x] Weak Spots — drill the cards and concepts you keep getting wrong.
2. [x] Cram Mode — rapid-fire pre-exam blitz that ignores the SRS schedule.
3. [x] Goals & Streaks — daily goal tracker, calendar, milestones.
4. [x] Exam Simulator — timed, mixed-deck mock exams with a report.
5. [x] Card Browser — searchable/filterable table of every card across all decks.
6. [x] Bookmarks & Notes — one hub for starred cards and personal notes.
7. [x] Focus Timer — offline pomodoro tied to study sessions. (verified in browser)
8. [x] Leech Manager — cards that keep lapsing: suspend, reset or rewrite. (verified in browser)
9. [x] Tag & Concept Explorer — browse the whole library by tag/concept.
10. [x] Study Journal — per-session notes log, searchable.
11. [x] Command Palette — Cmd/Ctrl-K jump to anything.
12. [x] Snapshots & Backup — local state snapshots with restore.
13. [x] Progress Report — printable/exportable summary of a date range.
14. [x] Deck Merge & Split — reorganise decks without re-importing.
15. [x] Keyboard Shortcuts & Help — in-app reference for every shortcut.
