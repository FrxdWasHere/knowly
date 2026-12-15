import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { ContentBlockEditor } from "./content-block-editor";
import { defaultContentFor } from "@/lib/content-blocks";
import type { CourseBlock } from "@/lib/types";

function htmlFor(type: CourseBlock["type"]): string {
  return renderToStaticMarkup(
    <ContentBlockEditor
      block={{ id: "b", type, content: defaultContentFor(type as never) }}
      onChange={() => {}}
    />,
  );
}

describe("ContentBlockEditor accessible names", () => {
  it("every label is associated with a control id", () => {
    for (const type of [
      "timeline",
      "flowchart",
      "chart",
      "scenario",
      "comparison-table",
    ] as const) {
      const html = htmlFor(type);
      const labelFors = [...html.matchAll(/<label[^>]*\sfor="([^"]+)"/g)].map((m) => m[1]);
      expect(labelFors.length, type).toBeGreaterThan(0);
      for (const id of labelFors) {
        expect(html, `${type} label for=${id}`).toContain(`id="${id}"`);
      }
      // no unassociated labels remain
      const labels = [...html.matchAll(/<label[^>]*>/g)].map((m) => m[0]);
      expect(
        labels.every((label) => label.includes("for=")),
        type,
      ).toBe(true);
    }
  });

  it("comparison columns have explicit add/remove controls, not a heading textarea", () => {
    const html = htmlFor("comparison-table");
    expect(html).toContain("Column 1 heading");
    expect(html).toContain("Add column");
    expect(html).not.toContain("one per line, 2–5");
  });
});
