/**
 * IconSwap tests (UI/UX motion audit M4). Static markup only — the
 * crossfade itself needs a browser eyeball; what tests can pin is that
 * both icons stay mounted (no size jump), the active layer is the
 * visible one, and the swap stays out of the accessibility tree.
 */
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { IconSwap } from "./icon-swap";

describe("IconSwap", () => {
  it("keeps both icons mounted and shows the off layer when inactive", () => {
    const html = renderToStaticMarkup(
      <IconSwap active={false} on={<span>check</span>} off={<span>copy</span>} />,
    );
    expect(html).toContain("check");
    expect(html).toContain("copy");
    expect(html).toContain('data-icon-swap="off"');
    expect(html).toContain('aria-hidden="true"');
  });

  it("flips the visible layer when active", () => {
    const html = renderToStaticMarkup(
      <IconSwap active on={<span>check</span>} off={<span>copy</span>} />,
    );
    expect(html).toContain('data-icon-swap="on"');
    // Exactly one layer is fully opaque in either state.
    expect(html.match(/opacity-100/g)).toHaveLength(1);
    expect(html.match(/opacity-0/g)).toHaveLength(1);
  });
});
