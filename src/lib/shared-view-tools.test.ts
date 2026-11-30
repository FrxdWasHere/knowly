import { describe, expect, it } from "vitest";
import { getSharedDeckActiveTool, getSharedModuleActiveTool } from "./shared-view-tools";

describe("getSharedDeckActiveTool", () => {
  it("returns details for a deck page", () => {
    expect(getSharedDeckActiveTool("/decks/abc", "")).toBe("details");
  });

  it("returns study for a study page", () => {
    expect(getSharedDeckActiveTool("/study/abc", "")).toBe("study");
  });

  it("returns arena for an arena page", () => {
    expect(getSharedDeckActiveTool("/arena/abc", "")).toBe("arena");
  });

  it("returns review for the review page", () => {
    expect(getSharedDeckActiveTool("/review", "")).toBe("review");
  });

  it("returns weak-spots for the review page in weak mode", () => {
    expect(getSharedDeckActiveTool("/review", "?mode=weak")).toBe("weak-spots");
  });

  it("returns cram for the cram page", () => {
    expect(getSharedDeckActiveTool("/cram", "")).toBe("cram");
  });

  it("returns quiz for the quiz page", () => {
    expect(getSharedDeckActiveTool("/quiz", "")).toBe("quiz");
  });

  it("returns exam for the exam page", () => {
    expect(getSharedDeckActiveTool("/exam", "")).toBe("exam");
  });

  it("returns print for the print page", () => {
    expect(getSharedDeckActiveTool("/print", "")).toBe("print");
  });

  it("returns cards for the card browser", () => {
    expect(getSharedDeckActiveTool("/cards", "")).toBe("cards");
  });

  it("returns undefined for unrelated routes", () => {
    expect(getSharedDeckActiveTool("/dashboard", "")).toBeUndefined();
  });
});

describe("getSharedModuleActiveTool", () => {
  it("returns details for a module page", () => {
    expect(getSharedModuleActiveTool("/modules/abc")).toBe("details");
  });

  it("returns details for a module page with a trailing slash", () => {
    expect(getSharedModuleActiveTool("/modules/abc/")).toBe("details");
  });

  it("returns print for a module print page", () => {
    expect(getSharedModuleActiveTool("/modules/abc/print")).toBe("print");
  });

  it("returns print for a module print page with a trailing slash", () => {
    expect(getSharedModuleActiveTool("/modules/abc/print/")).toBe("print");
  });

  it("returns undefined for the modules index", () => {
    expect(getSharedModuleActiveTool("/modules")).toBeUndefined();
    expect(getSharedModuleActiveTool("/modules/")).toBeUndefined();
  });

  it("returns undefined for a module edit page", () => {
    expect(getSharedModuleActiveTool("/modules/abc/edit")).toBeUndefined();
  });

  it("returns undefined for non-module routes", () => {
    expect(getSharedModuleActiveTool("/decks/abc")).toBeUndefined();
    expect(getSharedModuleActiveTool("/dashboard")).toBeUndefined();
  });
});
