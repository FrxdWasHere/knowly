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
