import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  PrintStudioHeader,
  PrintStudioNavigation,
  PrintStudioPreview,
  PrintStudioPreviewFrame,
  PrintStudioSettings,
  PrintStudioWorkspace,
} from "./print-studio-layout";

describe("Print Studio layout", () => {
  it("keeps navigation, actions and preview chrome separate from printable content", () => {
    const html = renderToStaticMarkup(
      <>
        <PrintStudioNavigation>
          <a href="/print">Deck Print</a>
        </PrintStudioNavigation>
        <PrintStudioHeader
          title="Deck Print"
          description="Print a deck"
          action={<button>Print</button>}
        />
        <PrintStudioWorkspace>
          <PrintStudioSettings>Paper settings</PrintStudioSettings>
          <PrintStudioPreview detail="20 questions">
            <PrintStudioPreviewFrame>
              <article>Document</article>
            </PrintStudioPreviewFrame>
          </PrintStudioPreview>
        </PrintStudioWorkspace>
      </>,
    );
    expect(html).toContain('aria-label="Print studios"');
    expect(html).toContain('aria-label="Document actions"');
    expect(html).toContain('aria-label="Document settings"');
    expect(html).toContain('aria-label="Live document preview"');
    expect(html).toContain("Live preview");
    expect(html).toContain("<article>Document</article>");
  });
});
