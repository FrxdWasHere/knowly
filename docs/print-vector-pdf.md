# Vector PDF — edge-case contract

Audit (22 Dec 2026): the vector PDF option exists only in the
Flashcard studio. Deck Print, Exam Print, Cheat Sheet, Course and
Module studios use browser print (+ DOCX where offered); they have no
vector PDF path to harden. Notebook PDF export is separate.

## Flashcard vector PDF contract

Never refuse a deck, never silently garble or drop content:

- WinAnsi text: jsPDF core Helvetica, true vector.
- Math/Greek/symbols: embedded KaTeX TTFs (existing dependency),
  vector runs, only on faces that need them. LaTeX is transliterated
  to readable math text first.
- Scripts/emoji/combining marks beyond bundled fonts (CJK, ₱, IPA,
  Arabic, emoji): that face only rasterizes with device fonts via
  canvas; other faces stay vector. Counted in the result notice.
- PNG/JPEG data-URL markdown images embed; other image sources are
  labelled placeholders, counted.
- Fronts include a compact two-row, five-attempt recall tracker with a
  letter-code legend for SRS grades and mastery.
- The default classic theme adds Knowly's coral/lemon/grape stripe to
  each sheet; alternate themes and print-friendly mode omit it.
- All question payload fields print (stimulus, table, chart, parts,
  rubric, grid, checklist, tier 2, assertion/reason, diagram,
  blanks, numeric); backs use the canonical display answer.
- Long faces shrink to a legible floor, then ellipsize and count as
  clipped in the notice. Empty/invalid geometry fails loudly.
- Exact nominal paper mm (A4 = 210×297, never px-rounded), custom
  paper/margins/orientation honoured, cut guides follow the toggle,
  footer never overprints cards, papers always light.
- Huge decks generate in batches with progress and cancel; duplex
  parity is the sheet plan's, batches never split the print run.
- Output is untagged: print-optimized, not an accessible PDF. The
  HTML print path remains the accessible route.

## Verified

Unit tests (`src/lib/flashcard-vector-pdf.test.ts`) plus generated
PDF inspection: A4 portrait, Letter landscape, 100×100 custom,
2×2 multi-card duplex — exact page boxes, no blank pages, footer
absent on full-bleed grids, clipped/raster notices present.
Unverified: real printer, live browser canvas raster + KaTeX font
fetch (build emits the TTF assets), Chromium 109.

## Printer-safe flattened mode (22 Dec 2026)

Real-printer report: a 120-sheet flashcard PDF crashed every program
when printed from Chrome; converting pages to images and back to PDF
printed fine. Measured cause candidates: the vector PDF itself is
tiny (120 dense sheets ≈ 98–134 KB, zero transparency/ExtGState,
no embedded fonts for plain text), so the crash path is Chrome's
HTML print-to-PDF (styled DOM, gradients/shadows per sheet) or
print-as-image PNG pages (lossless, megabytes per sheet).

Fixes, both modes:

- PDF export mode selector: Vector (small, sharp) or Flattened
  (printer-safe) — one JPEG per sheet at capped DPI (150/200/300,
  default 200), white background, no alpha, no fonts, no per-glyph
  operators. This is Fred's images-to-PDF workaround in-app.
  Progress + cancel per batch; >60 sheets shows the hint.
- Vector: only KaTeX fonts the deck actually uses are embedded
  (jsPDF subsets their glyphs); repeated embedded images dedupe via
  jsPDF's full-data hash; script/emoji face rasters are 200 DPI
  JPEG instead of 300 DPI PNG. Flattened pages carry no embedded
  fonts, no alpha/SMask, no transparency groups.
- Flattened files are larger by design (one image per page);
  150 DPI is the lightest printer-safe choice for huge decks.
