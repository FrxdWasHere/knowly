# Print Studio parity

Every print subdivision asks the same base layer first, then its own
type-unique options — the same pattern as Prompt Forge parity.

## Subdivisions

Deck Print, Exam Print (Proper Exams), Module Print, Course Print,
Cheat Sheet Print, Flashcard Print. Notebook printing lives in the
notebook editor (canvas pages), not the Print Studio hub, and DOCX
export rides each studio's own export button using that studio's
options — both inherit the base fields already set in the studio.

## Base layer (shared, persisted)

Saved under `knowly.print-base.v1` (`src/lib/print-base.ts`), rendered
by `PrintBasePanel`, synced by `usePrintBaseSync`: a change in one
subdivision applies when another mounts, so switching tabs never
resets the paper setup.

| Base field                                  | Deck         | Exam | Module | Course | Cheat        | Flashcard            |
| ------------------------------------------- | ------------ | ---- | ------ | ------ | ------------ | -------------------- |
| Doc theme (35, Classic Paper & Ink default) | ✓            | ✓    | ✓      | ✓      | ✓            | ✓                    |
| Palette                                     | ✓            | —§   | ✓      | ✓      | ✓            | ✓                    |
| Print style (full design / print friendly)  | ✓            | —§   | ✓      | ✓      | ✓            | ✓                    |
| Paper size + custom                         | ✓            | ✓    | ✓      | ✓      | ✓            | card/sheet geometry* |
| Orientation                                 | ✓            | ✓    | ✓      | ✓      | ✓            | card geometry*       |
| Margins (per side)                          | ✓            | ✓    | ✓      | ✓      | ✓            | ✓                    |
| Font size (pt)                              | ✓            | ✓    | ✓      | ✓      | ✓            | ✓                    |
| Density (spacing %)                         | type-unique† | ✓    | ✓      | ✓      | type-unique† | —                    |
| Page footer                                 | —            | —    | ✓      | ✓      | —            | —                    |
| Running header                              | —            | —    | ✓      | ✓      | —            | —                    |
| Answer key                                  | ✓            | ✓    | ✓      | ✓      | —            | backs‡               |
| Columns (1 / 2)                             | ✓            | ✓    | ✓      | ✓      | ✓            | —¶                   |

\* Flashcard paper/orientation are card geometry (A7–A4 cards, N-up
sheets, duplex), so they stay type-unique rather than inheriting an
A4 document setup that would resize every card.
† Deck Print density is compact/roomy and Cheat Sheet density is
compact/roomy + auto-scale; both keep their native control.
‡ Flashcards print fronts/backs; there is no separate key.
¶ Flashcards are cut cards on an N-up grid — the grid is their column
layout, so the flowing-document columns field does not apply (browser
print and vector PDF both use the grid). Every flowing subdivision
honours two columns: section headings/covers stay full-width, questions
and lesson flow run newspaper-style, answer keys column too, and Word
export uses a continuous two-column section after the cover/title
(Deck Print DOCX already paired questions in a two-column table).
Proper Exam Print has no DOCX export; its two columns are print/PDF.
§ ExamPaper does not support palette/print-style, so Exam Print hides
both rather than offering controls that do nothing.

Theme on open: Exam Print keeps the exam's own theme, and
Module/Course/Flashcard follow `settings.documentTheme`; the stored
base theme applies on open in Deck and Cheat Sheet Print. Picking a
theme in any studio's base panel or legacy picker still writes the
shared base (and, in Module/Course/Flashcard, `documentTheme`), so a
pick propagates — opening a studio never silently overwrites it.

Source selection is already parity-shaped: every subdivision picks
its source first (deck/course/module/exam/cheat sheet picker in the
rail; Deck Print also accepts pasted JSON).

Legacy per-studio Columns controls (Deck/Cheat/Course/Module) remain
below the base panel and stay in sync with the base field both ways —
same duplicate-but-synced pattern as the other base fields.
Proper Exam Print keeps its per-exam column override; choosing "Use
shared setting" follows the shared base field instead.

The default Paper & Ink theme shares the landing page's warm paper,
quiet dot grid, and coral/lemon/grape block stripe across paper and
Word exports; alternate themes remain unchanged.

## Type-unique layer (unchanged, below the base panel)

- **Deck Print:** source decks/JSON, question count/types/difficulty,
  shuffle, bulk papers, title/subject/name lines, answer lines.
- **Exam Print:** sections/marks from the exam, answer shuffle seed,
  optional per-exam column override.
- **Module/Course:** cover, hero layout, TOC, breaks, notes.
- **Cheat Sheet:** compact/auto-scale fit.
- **Flashcard:** N-up, card size, sides, cut guides, duplex flip, DPI.
  Fronts include a five-attempt recall tracker using the app's Again /
  Hard / Good / Easy grades and its Solid (mastered) stage.

## Print safety

Papers stay light in every app mode; print-friendly strips ink-heavy
fills; Exam Print sets `@page` size from the base paper and pads with
the base margins.
