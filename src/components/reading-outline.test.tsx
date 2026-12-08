import { afterEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { OutlineList, scrollToOutlineHeading } from "@/components/reading-outline";

const HEADINGS = [
  { id: "module-m1-block-b1-heading-0", level: 1, text: "Title" },
  { id: "module-m1-block-b1-heading-1", level: 2, text: "Section one" },
  { id: "module-m1-block-b1-heading-2", level: 4, text: "Deep detail" },
];

describe("OutlineList (shared reading outline)", () => {
  it("renders objectives and heading links with level indentation", () => {
    const html = renderToStaticMarkup(
      <OutlineList headings={HEADINGS} showObjectives activeId={null} />,
    );
    expect(html).toContain('href="#objectives"');
    expect(html).toContain("Objectives");
    expect(html).toContain('href="#module-m1-block-b1-heading-1"');
    expect(html).toContain("Section one");
    // h2 indents one step, h4 three steps.
    expect(html).toContain('class="pl-3"');
    expect(html).toContain('class="pl-9"');
  });

  it("highlights the active heading and shows its read fraction", () => {
    const html = renderToStaticMarkup(
      <OutlineList
        headings={HEADINGS}
        showObjectives={false}
        activeId="module-m1-block-b1-heading-1"
        fractions={{ "module-m1-block-b1-heading-1": 0.5 }}
      />,
    );
    expect(html).toContain("bg-primary/10 font-medium text-primary");
    expect(html).toContain('aria-label="Read 50% of Section one"');
    expect(html).toContain('aria-valuenow="50"');
  });

  it("renders an empty list when there is nothing to outline", () => {
    const html = renderToStaticMarkup(
      <OutlineList headings={[]} showObjectives={false} activeId={null} />,
    );
    expect(html).toBe('<ol class="space-y-0.5"></ol>');
  });
});

describe("scrollToOutlineHeading", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  function stubBrowser(lookup: (id: string) => { scrollIntoView: () => void } | null) {
    const state = { __TSR_key: "k1" };
    const replaceState = vi.fn();
    const getElementById = vi.fn(lookup);
    vi.stubGlobal("history", { state, replaceState });
    vi.stubGlobal("document", { getElementById });
    // Delegate to the (possibly faked) global timer at call time.
    vi.stubGlobal("window", {
      setTimeout: (cb: () => void, ms: number) => setTimeout(cb, ms),
    });
    return { state, replaceState, getElementById };
  }

  it("scrolls immediately when the heading exists and syncs the hash", () => {
    const el = { scrollIntoView: vi.fn() };
    const { state, replaceState, getElementById } = stubBrowser(() => el);
    scrollToOutlineHeading("module-m1-block-b1-heading-1");
    expect(getElementById).toHaveBeenCalledWith("module-m1-block-b1-heading-1");
    expect(el.scrollIntoView).toHaveBeenCalledTimes(1);
    // The hash is synced without wiping the router's history state.
    expect(replaceState).toHaveBeenCalledWith(state, "", "#module-m1-block-b1-heading-1");
  });

  it("retries briefly and scrolls once the lazy markdown chunk renders", () => {
    vi.useFakeTimers();
    const el = { scrollIntoView: vi.fn() };
    let calls = 0;
    const { getElementById } = stubBrowser(() => (++calls < 3 ? null : el));
    scrollToOutlineHeading("module-m1-block-b1-heading-1");
    expect(el.scrollIntoView).not.toHaveBeenCalled();
    vi.advanceTimersByTime(300);
    expect(el.scrollIntoView).toHaveBeenCalledTimes(1);
    expect(getElementById).toHaveBeenCalledTimes(3);
  });

  it("gives up after the retry budget instead of polling forever", () => {
    vi.useFakeTimers();
    const { getElementById } = stubBrowser(() => null);
    scrollToOutlineHeading("module-m1-block-b1-heading-1");
    vi.advanceTimersByTime(5000);
    expect(getElementById).toHaveBeenCalledTimes(20);
  });

  it("stops retrying when cancelled", () => {
    vi.useFakeTimers();
    const el = { scrollIntoView: vi.fn() };
    const { getElementById } = stubBrowser(() => null);
    const cancel = scrollToOutlineHeading("module-m1-block-b1-heading-1");
    cancel();
    vi.advanceTimersByTime(5000);
    expect(getElementById).toHaveBeenCalledTimes(1);
    expect(el.scrollIntoView).not.toHaveBeenCalled();
  });
});
