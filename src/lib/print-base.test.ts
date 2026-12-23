import { beforeEach, describe, expect, it } from "vitest";
import {
  baseFieldsFrom,
  basePatchFor,
  defaultPrintBaseSettings,
  loadPrintBase,
  normalizePrintBase,
  patchPrintBase,
  STORAGE_KEY_PRINT_BASE,
} from "@/lib/print-base";

const store = new Map<string, string>();
(globalThis as { window?: unknown }).window = {
  localStorage: {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    clear: () => store.clear(),
  },
};

describe("print base layer", () => {
  beforeEach(() => store.clear());

  it("defaults to Classic Paper & Ink on A4 portrait", () => {
    expect(defaultPrintBaseSettings.theme).toBe("classic");
    expect(defaultPrintBaseSettings.paper).toBe("a4");
    expect(defaultPrintBaseSettings.orientation).toBe("portrait");
    expect(loadPrintBase()).toBeNull();
  });

  it("normalizes garbage into valid settings", () => {
    const base = normalizePrintBase({
      theme: "nope",
      paper: "tabloid-ish",
      orientation: "sideways",
      spacing: 9999,
      footerStyle: "sparkly",
      margins: { top: -5 },
    });
    // Invalid/unset fields stay unset — never default-filled.
    expect(base.theme).toBeUndefined();
    expect(base.paper).toBeUndefined();
    expect(base.orientation).toBeUndefined();
    expect(base.spacing).toBeLessThanOrEqual(150);
    expect(base.footerStyle).toBeUndefined();
    expect(base.margins?.top).toBeGreaterThanOrEqual(0);
  });

  it("persists across subdivisions: patch in one, load in another", () => {
    patchPrintBase({ theme: "blueprint", paper: "a5", includeAnswerKey: false });
    const loaded = loadPrintBase();
    expect(loaded?.theme).toBe("blueprint");
    expect(loaded?.paper).toBe("a5");
    expect(loaded?.includeAnswerKey).toBe(false);
    // Untouched fields stay unset so studio saves are never overwritten.
    expect(loaded?.printStyle).toBeUndefined();
    expect(loaded?.margins).toBeUndefined();
    expect(store.get(STORAGE_KEY_PRINT_BASE)).toContain("blueprint");
  });

  it("projects only supported fields onto a studio", () => {
    const base = normalizePrintBase({ theme: "comic", spacing: 70, includeAnswerKey: false });
    const patch = basePatchFor(base, { spacing: true });
    expect(patch.theme).toBe("comic");
    expect(patch.spacing).toBe(70);
    // Answer key not declared as a capability: left out entirely.
    expect("includeAnswerKey" in patch).toBe(false);
    expect("footerStyle" in patch).toBe(false);
  });

  it("extracts base fields from studio options, ignoring unique ones", () => {
    const fields = baseFieldsFrom({
      theme: "terminal",
      paper: "letter",
      // @ts-expect-error type-unique field must be ignored at runtime too
      cardsPerPage: 4,
    });
    expect(fields).toEqual({ theme: "terminal", paper: "letter" });
  });
});

describe("print base self-review fixes (PR #96)", () => {
  beforeEach(() => store.clear());

  it("corrupt margins/customPaper/spacing stay unset, never default-filled", () => {
    const base = normalizePrintBase({
      margins: "wide",
      customPaper: null,
      spacing: "compact",
    });
    expect(base.margins).toBeUndefined();
    expect(base.customPaper).toBeUndefined();
    expect(base.spacing).toBeUndefined();
    // A real value still normalizes.
    expect(normalizePrintBase({ margins: 10 }).margins?.top).toBe(10);
    expect(normalizePrintBase({ spacing: 70 }).spacing).toBe(70);
  });

  it("baseFieldsFrom ignores string density from deck/cheat options", () => {
    const fields = baseFieldsFrom({
      theme: "classic",
      // @ts-expect-error deck/cheat spacing is a string at runtime
      spacing: "compact",
    });
    expect(fields).toEqual({ theme: "classic" });
  });
});

describe("print base columns", () => {
  it("defaults single, persists two, rejects garbage", () => {
    expect(defaultPrintBaseSettings.columns).toBe(1);
    patchPrintBase({ columns: 2 });
    expect(loadPrintBase()?.columns).toBe(2);
    expect(normalizePrintBase({ columns: 3 }).columns).toBeUndefined();
    expect(normalizePrintBase({ columns: "2" }).columns).toBeUndefined();
  });
  it("only projects onto studios that opt in (flashcards opt out)", () => {
    expect(basePatchFor({ columns: 2 }, { columns: true }).columns).toBe(2);
    expect(basePatchFor({ columns: 2 }, { columns: false }).columns).toBeUndefined();
    expect(basePatchFor({ columns: 2 }, {}).columns).toBeUndefined();
    expect(baseFieldsFrom({ columns: 2 }).columns).toBe(2);
  });
});
