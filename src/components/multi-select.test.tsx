/**
 * Self-review fixes for PR #97: one keyboard/screen-reader control per
 * card (the checkbox), with the full-card overlay as a mouse/touch-only
 * layer, and a toolbar that freezes while an async bulk action runs.
 */
import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { MultiSelectToolbar, SelectionCheckbox, SelectionOverlay } from "@/components/multi-select";
import type { MultiSelect } from "@/lib/use-multi-select";

const selection = {
  selecting: true,
  enter: vi.fn(),
  exit: vi.fn(),
  selected: new Set(["a"]),
  count: 1,
  isSelected: (id: string) => id === "a",
  toggle: vi.fn(),
  selectEvery: vi.fn(),
  clear: vi.fn(),
} as unknown as MultiSelect;

describe("SelectionOverlay / SelectionCheckbox", () => {
  it("overlay is hidden from AT and out of the tab order", () => {
    const html = renderToStaticMarkup(
      <SelectionOverlay selection={selection} id="a" label="Cells" />,
    );
    expect(html).toContain('aria-hidden="true"');
    // Pointer-only layer is a div now: an aria-hidden <button> stays
    // focusable and trips aria-hidden-focus.
    expect(html).not.toContain("<button");
    expect(html).not.toContain("tabindex");
    expect(html).not.toContain('role="checkbox"');
    expect(html).not.toContain("Select Cells");
  });

  it("checkbox is the single labelled checkbox control", () => {
    const html = renderToStaticMarkup(
      <SelectionCheckbox selection={selection} id="a" label="Cells" />,
    );
    expect(html).toContain('role="checkbox"');
    expect(html).toContain('aria-checked="true"');
    expect(html).toContain('aria-label="Select Cells"');
  });
});

describe("MultiSelectToolbar busy", () => {
  it("disables select-all, clear, actions and done while busy", () => {
    const html = renderToStaticMarkup(
      <MultiSelectToolbar
        selection={selection}
        noun="notebooks"
        total={3}
        busy
        actions={[{ label: "Delete", destructive: true, onClick: vi.fn() }]}
      />,
    );
    const disabled = html.match(/disabled=""/g) ?? [];
    // Select all, Clear, Delete, Done.
    expect(disabled).toHaveLength(4);
  });

  it("leaves controls enabled when not busy", () => {
    const html = renderToStaticMarkup(
      <MultiSelectToolbar
        selection={selection}
        noun="notebooks"
        total={3}
        actions={[{ label: "Delete", destructive: true, onClick: vi.fn() }]}
      />,
    );
    expect(html).not.toContain('disabled=""');
  });
});
