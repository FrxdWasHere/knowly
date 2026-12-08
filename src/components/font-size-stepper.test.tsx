/**
 * FontSizeStepper is the compact A− / A+ control in the mobile "More"
 * menu. It writes the same settings.fontScale the Settings → Appearance
 * slider writes (85%–130% in 5% steps, default 100%), so the two controls
 * can never disagree. These tests pin the rendered output: the percent
 * label, the disabled end stops, and the data-keep-menu-open marker the
 * mobile menu uses to stay open across repeated taps.
 */
import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { FontSizeStepper } from "@/components/font-size-stepper";

describe("FontSizeStepper", () => {
  it("shows the current size as a whole percent", () => {
    const html = renderToStaticMarkup(
      <FontSizeStepper value={1} onChange={vi.fn()} />,
    );
    expect(html).toContain("100%");
    const large = renderToStaticMarkup(
      <FontSizeStepper value={1.15} onChange={vi.fn()} />,
    );
    expect(large).toContain("115%");
  });

  it("labels both buttons and marks the row to keep the mobile menu open", () => {
    const html = renderToStaticMarkup(
      <FontSizeStepper value={1} onChange={vi.fn()} />,
    );
    expect(html).toContain('aria-label="Decrease text size"');
    expect(html).toContain('aria-label="Increase text size"');
    expect(html).toContain("data-keep-menu-open");
    expect(html).toContain('aria-label="Text size"');
  });

  it("enables both buttons mid-range", () => {
    const html = renderToStaticMarkup(
      <FontSizeStepper value={1} onChange={vi.fn()} />,
    );
    // No disabled attribute on either button (the class name
    // "disabled:opacity-30" still appears — that is only the styling).
    expect(html).not.toContain('disabled=""');
  });

  it("disables only the decrease button at the 85% floor", () => {
    const html = renderToStaticMarkup(
      <FontSizeStepper value={0.85} onChange={vi.fn()} />,
    );
    expect(html).toContain("85%");
    const disabledCount = (html.match(/disabled=""/g) ?? []).length;
    expect(disabledCount).toBe(1);
    expect(html.indexOf("disabled")).toBeLessThan(html.indexOf("Increase text size"));
  });

  it("disables only the increase button at the 130% ceiling", () => {
    const html = renderToStaticMarkup(
      <FontSizeStepper value={1.3} onChange={vi.fn()} />,
    );
    expect(html).toContain("130%");
    const disabledCount = (html.match(/disabled=""/g) ?? []).length;
    expect(disabledCount).toBe(1);
    expect(html.indexOf("disabled")).toBeGreaterThan(html.indexOf("Decrease text size"));
  });
});
