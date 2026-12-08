/**
 * Sheet primitive tests (chat member sheet on mobile).
 *
 * No jsdom / Testing Library in this repo (vitest runs in node), so
 * components render with react-dom/server's renderToStaticMarkup. The
 * sheet panel itself renders through a Radix Portal, which renders
 * nothing server-side (it only mounts after a layout effect), so static
 * tests can only assert the trigger and the `sheetVariants` class
 * strings — the panel's live open/close behaviour needs a real phone
 * or browser eyeball, like the dialog it is built on.
 */
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { Sheet, SheetContent, SheetTrigger, sheetVariants } from "./sheet";

describe("Sheet", () => {
  it("renders its trigger", () => {
    const html = renderToStaticMarkup(
      <Sheet>
        <SheetTrigger>Open members</SheetTrigger>
        <SheetContent>Members go here</SheetContent>
      </Sheet>,
    );
    expect(html).toContain("Open members");
  });

  it("keeps the panel out of static markup — the Radix Portal renders nothing server-side", () => {
    const html = renderToStaticMarkup(
      <Sheet open>
        <SheetTrigger>Open members</SheetTrigger>
        <SheetContent>Members go here</SheetContent>
      </Sheet>,
    );
    expect(html).toContain("Open members");
    expect(html).not.toContain("Members go here");
  });

  it("slides the right-side sheet in from the right edge, full height", () => {
    const classes = sheetVariants({ side: "right" });
    expect(classes).toContain("inset-y-0 right-0");
    expect(classes).toContain("slide-in-from-right");
    expect(classes).toContain("w-full max-w-sm");
  });

  it("slides the left, top and bottom sheets in from their edges", () => {
    expect(sheetVariants({ side: "left" })).toContain("slide-in-from-left");
    expect(sheetVariants({ side: "top" })).toContain("slide-in-from-top");
    expect(sheetVariants({ side: "bottom" })).toContain("slide-in-from-bottom");
  });
});
