import { describe, expect, it } from "vitest";
import { docxImageType } from "./docx-export";

describe("bug bash 2 — #32 DOCX export declares the real image type", () => {
  it("maps JPEG, PNG, GIF and BMP to their docx types", () => {
    expect(docxImageType("image/jpeg")).toBe("jpg");
    expect(docxImageType("image/png")).toBe("png");
    expect(docxImageType("image/gif")).toBe("gif");
    expect(docxImageType("image/bmp")).toBe("bmp");
  });

  it("returns undefined for types the docx library cannot embed, so they fall back to the placeholder", () => {
    expect(docxImageType("image/webp")).toBeUndefined();
    expect(docxImageType("image/svg+xml")).toBeUndefined();
    expect(docxImageType("image/tiff")).toBeUndefined();
    expect(docxImageType("")).toBeUndefined();
  });
});
