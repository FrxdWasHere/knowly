/**
 * Self-review fixes for PR #96: the base panel's margin control carries
 * its own id (the legacy control below it keeps "print-margin-mm", so
 * labels focus the right input), and the font-size dropdown shows the
 * studio's real preset size via scalePt instead of a flat 10pt.
 */
import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { PrintBasePanel } from "@/components/print/print-base-panel";

describe("PrintBasePanel", () => {
  it("namespaces the margin input id and shows the studio scalePt", () => {
    const html = renderToStaticMarkup(
      <PrintBasePanel
        value={{ theme: "classic", paper: "a4", orientation: "portrait" }}
        onPatch={vi.fn()}
        scalePt={9.5}
        idPrefix="course"
      />,
    );
    expect(html).toContain('id="course-base-margin-mm"');
    expect(html).not.toContain('id="print-margin-mm"');
    expect(html).toContain("9.5 pt");
  });
});
