import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { FontSizeDropdown } from "./font-size-dropdown";

describe("FontSizeDropdown — Word-style point sizes", () => {
  const noop = () => {};

  it("shows the effective size of the preset when no point size is chosen", () => {
    // A normal course paper reads 12.5px, which is 9.5pt.
    const markup = renderToStaticMarkup(
      <FontSizeDropdown fontSizePt={undefined} scalePt={9.5} onPtChange={noop} />,
    );
    expect(markup).toContain("9.5 pt");
    expect(markup).toContain("Font size");
    // No custom entry until one is needed.
    expect(markup).not.toContain('aria-label="Custom font size in points"');
  });

  it("shows a chosen preset point size, with no custom entry", () => {
    const markup = renderToStaticMarkup(
      <FontSizeDropdown fontSizePt={12} scalePt={9.5} onPtChange={noop} />,
    );
    expect(markup).toContain("12 pt");
    expect(markup).not.toContain('aria-label="Custom font size in points"');
  });

  it("shows the custom entry for a non-preset point size", () => {
    // 13pt is a valid size but not one of the dropdown presets.
    const markup = renderToStaticMarkup(
      <FontSizeDropdown fontSizePt={13} scalePt={9.5} onPtChange={noop} />,
    );
    expect(markup).toContain("13 pt");
    expect(markup).toContain('aria-label="Custom font size in points"');
    expect(markup).toContain('value="13"');
    expect(markup).toContain('min="6"');
    expect(markup).toContain('max="72"');
  });

  it("renders the label it is given", () => {
    const markup = renderToStaticMarkup(
      <FontSizeDropdown
        fontSizePt={undefined}
        scalePt={10}
        onPtChange={noop}
        label="Text size"
      />,
    );
    expect(markup).toContain("Text size");
    expect(markup).toContain("10 pt");
  });

  it("accepts the callback without calling it on render", () => {
    const onPtChange = vi.fn();
    renderToStaticMarkup(
      <FontSizeDropdown fontSizePt={12} scalePt={9.5} onPtChange={onPtChange} />,
    );
    expect(onPtChange).not.toHaveBeenCalled();
  });
});
