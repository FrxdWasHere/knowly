import type { NotebookBundle } from "./notes/types";

const DAY = 86_400_000;
const HOUR = 3_600_000;

/**
 * Demo notebooks — Alex's own notebooks (Dec 2026).
 *
 * Notebooks live in IndexedDB, not AppState, so this export is a set of
 * NotebookBundle objects the dev hatch seeds through loadSampleNotebook()
 * (src/lib/sample-notes.ts) next to the generic "Developer sandbox"
 * notebook. Pages are plain text / sticky / shape elements on A4
 * (794 × 1123); coordinates stay inside the page. Each notebook links
 * to the deck it belongs with through linkedDeckId.
 */
export function buildSampleNotebooks(now = Date.now()): NotebookBundle[] {
  const section = (id: string, name: string, color: string, daysAgo: number) => ({
    id,
    name,
    color,
    createdAt: now - daysAgo * DAY,
  });

  return [
    {
      format: "knowly-notebook",
      version: 1,
      exportedAt: now,
      notebook: {
        id: "nb-bio-lab",
        title: "Biology — Lab notebook",
        subject: "Biology",
        color: "#35c2a1",
        emoji: "🔬",
        tags: ["biology", "lab", "unit-2"],
        favorite: true,
        createdAt: now - 30 * DAY,
        updatedAt: now - DAY,
        lastOpenedAt: now - HOUR,
        pageIds: ["pg-bio-1", "pg-bio-2"],
        bookmarkedPageIds: ["pg-bio-1"],
        defaultTemplate: "lined",
        width: 794,
        height: 1123,
        sections: [section("sc-bio-1", "Unit 2", "#35c2a1", 30)],
        type: "notebook",
        linkedDeckId: "deck-bio",
      },
      pages: [
        {
          id: "pg-bio-1",
          notebookId: "nb-bio-lab",
          template: "lined",
          width: 794,
          height: 1123,
          paperMode: "light",
          templateOpacity: 100,
          sectionId: "sc-bio-1",
          elements: [
            { id: "el-bio-1-title", type: "text", x: 64, y: 64, width: 620, height: 72, text: "Osmosis lab — potato cylinders", fontSize: 28, color: "#24324A", bold: true },
            { id: "el-bio-1-body", type: "text", x: 68, y: 156, width: 590, height: 380, text: "Method: 5 cylinders, 3 cm each. Soaked 30 min in sucrose: 0.0, 0.2, 0.5, 0.8, 1.0 mol/dm³. Blotted dry, weighed before and after.\n\nResults: 0.0 gained 0.4 g (water in), 0.2 gained 0.1 g, 0.5 lost 0.2 g, 0.8 lost 0.5 g, 1.0 lost 0.7 g.\n\nConclusion: water moves to the stronger solution. The point where mass does not change is where the potato's water potential equals the solution's — about 0.3 mol/dm³.", fontSize: 18, color: "#334155" },
            { id: "el-bio-1-sticky", type: "sticky", x: 72, y: 580, width: 240, height: 150, text: "Exam: osmosis = WATER only, high → low water potential. Say 'water potential', not 'concentration', for the marks.", color: "#FDE68A" },
          ],
          createdAt: now - 6 * DAY,
          updatedAt: now - DAY,
        },
        {
          id: "pg-bio-2",
          notebookId: "nb-bio-lab",
          template: "lined",
          width: 794,
          height: 1123,
          paperMode: "light",
          templateOpacity: 100,
          sectionId: "sc-bio-1",
          elements: [
            { id: "el-bio-2-title", type: "text", x: 64, y: 64, width: 620, height: 72, text: "Mitosis — PMAT", fontSize: 28, color: "#24324A", bold: true },
            { id: "el-bio-2-body", type: "text", x: 68, y: 156, width: 590, height: 300, text: "P — Prophase: chromosomes condense, become visible. Nucleus breaks down.\nM — Metaphase: chromosomes line up on the equator.\nA — Anaphase: chromatids pulled APART to opposite ends.\nT — Telophase: new nuclei form. Then cytokinesis splits the cell.\n\nResult: two identical diploid cells. Growth + repair, NOT variation.", fontSize: 18, color: "#334155" },
            { id: "el-bio-2-frame", type: "shape", shape: "rect", x: 72, y: 500, width: 460, height: 220, stroke: "#7C3AED", fill: "#EDE9FE", strokeWidth: 3 },
            { id: "el-bio-2-note", type: "text", x: 88, y: 516, width: 428, height: 180, text: "Draw the four phases here — one box each, in order. Label the chromosomes in anaphase.", fontSize: 16, color: "#334155" },
          ],
          createdAt: now - 5 * DAY,
          updatedAt: now - 2 * DAY,
        },
      ],
    },
    {
      format: "knowly-notebook",
      version: 1,
      exportedAt: now,
      notebook: {
        id: "nb-math",
        title: "Maths — Problem book",
        subject: "Mathematics",
        color: "#f2a65a",
        emoji: "📐",
        tags: ["maths", "suvat", "quadratics"],
        favorite: false,
        createdAt: now - 26 * DAY,
        updatedAt: now - 2 * DAY,
        lastOpenedAt: now - 5 * HOUR,
        pageIds: ["pg-math-1", "pg-math-2"],
        bookmarkedPageIds: [],
        defaultTemplate: "grid",
        width: 794,
        height: 1123,
        sections: [section("sc-math-1", "Mechanics", "#f2a65a", 26)],
        type: "notebook",
        linkedDeckId: "deck-algebra2",
      },
      pages: [
        {
          id: "pg-math-1",
          notebookId: "nb-math",
          template: "grid",
          width: 794,
          height: 1123,
          paperMode: "light",
          templateOpacity: 100,
          sectionId: "sc-math-1",
          elements: [
            { id: "el-math-1-title", type: "text", x: 64, y: 64, width: 620, height: 72, text: "SUVAT — worked example", fontSize: 28, color: "#24324A", bold: true },
            { id: "el-math-1-body", type: "text", x: 68, y: 156, width: 590, height: 340, text: "A ball is dropped from rest. Find v and s after 3 s. (g = 9.81)\n\nKnown: u = 0, a = 9.81, t = 3. Missing: s.\nPick v = u + at (has u, a, t — not s).\nv = 0 + 9.81 × 3 = 29.4 m/s.\nThen s = ut + ½at² = 0 + ½ × 9.81 × 9 = 44.1 m.\n\nCheck: s = ½(u + v)t = ½ × 29.4 × 3 = 44.1 m. Same. Good.", fontSize: 18, color: "#334155" },
          ],
          createdAt: now - 4 * DAY,
          updatedAt: now - DAY,
        },
      ],
    },
  ];
}