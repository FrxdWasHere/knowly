/**
 * Fixture tests for the DOCX import path (`extractFromDOCX`).
 *
 * Every fixture is a small .docx built in-memory with JSZip — no checked-in
 * binary fixtures — so each finding from the import audit has a regression
 * test that fails on the old regex-only extractor.
 */
import JSZip from "jszip";
import { describe, expect, it, vi } from "vitest";
import { extractDocument, extractFromDOCX, extractFromText } from "./document-extraction";

// These tests load mammoth (~2 MB) and JSZip on first use; under a loaded
// machine that import alone can exceed vitest's 5 s default timeout even
// though a single extraction takes ~200 ms.
vi.setConfig({ testTimeout: 15000 });

const W = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
const R = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const WP = "http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing";
const M = "http://schemas.openxmlformats.org/officeDocument/2006/math";

const PNG_1PX = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

function contentTypes(extra = ""): string {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/><Override PartName="/word/footnotes.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footnotes+xml"/><Override PartName="/word/endnotes.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.endnotes+xml"/><Override PartName="/word/comments.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.comments+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/><Override PartName="/word/_rels/document.xml.rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/word/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>${extra}</Types>`;
}

const STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="${W}"><w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:pPr><w:outlineLvl w:val="0"/></w:pPr></w:style><w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/><w:pPr><w:outlineLvl w:val="1"/></w:pPr></w:style><w:style w:type="paragraph" w:styleId="Heading3"><w:name w:val="heading 3"/><w:pPr><w:outlineLvl w:val="2"/></w:pPr></w:style></w:styles>`;

const NUMBERING = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:numbering xmlns:w="${W}"><w:abstractNum w:abstractNumId="0"><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="decimal"/><w:lvlText w:val="%1."/></w:lvl><w:lvl w:ilvl="1"><w:start w:val="1"/><w:numFmt w:val="decimal"/><w:lvlText w:val="%2."/></w:lvl></w:abstractNum><w:abstractNum w:abstractNumId="1"><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="bullet"/><w:lvlText w:val="•"/></w:lvl></w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num><w:num w:numId="2"><w:abstractNumId w:val="1"/></w:num></w:numbering>`;

// Letter/roman numbering: mammoth flattens these to decimal, so documents
// using them are routed to the patched hand-rolled fallback — fixtures
// built with this numbering exercise the fallback path.
export const NUMBERING_WITH_LETTERS = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:numbering xmlns:w="${W}"><w:abstractNum w:abstractNumId="0"><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="decimal"/><w:lvlText w:val="%1."/></w:lvl><w:lvl w:ilvl="1"><w:start w:val="1"/><w:numFmt w:val="lowerLetter"/><w:lvlText w:val="%2)"/></w:lvl></w:abstractNum><w:abstractNum w:abstractNumId="1"><w:lvl w:ilvl="0"><w:start w:val="1"/><w:numFmt w:val="bullet"/><w:lvlText w:val="•"/></w:lvl></w:abstractNum><w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num><w:num w:numId="2"><w:abstractNumId w:val="1"/></w:num></w:numbering>`;

function rels(extra = ""): string {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/numbering" Target="numbering.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footnotes" Target="footnotes.xml"/><Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/comments" Target="comments.xml"/><Relationship Id="rId6" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="https://example.org/citation" TargetMode="External"/><Relationship Id="rId7" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/pic.png"/>${extra}</Relationships>`;
}

function docXml(body: string): string {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="${W}" xmlns:r="${R}" xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math"><w:body>${body}</w:body></w:document>`;
}

export const p = (inner: string, props = "") =>
  `<w:p>${props ? `<w:pPr>${props}</w:pPr>` : ""}<w:r><w:t>${inner}</w:t></w:r></w:p>`;
export const heading = (level: number, text: string) =>
  p(text, `<w:pStyle w:val="Heading${level}"/>`);
export const listItem = (numId: number, ilvl: number, text: string) =>
  p(text, `<w:numPr><w:ilvl w:val="${ilvl}"/><w:numId w:val="${numId}"/></w:numPr>`);

interface DocxParts {
  body?: string;
  /** Full document.xml, for fixtures that rebind a namespace prefix. */
  documentXml?: string;
  footnotes?: string;
  endnotes?: string;
  comments?: string;
  core?: string;
  header?: string;
  footer?: string;
  withImage?: boolean;
  /** Numbering XML to include; defaults to decimal/bullet numbering. Pass
   * NUMBERING_WITH_LETTERS to route the fixture through the fallback path. */
  numbering?: string;
  name?: string;
}

export async function makeDocx(parts: DocxParts = {}): Promise<File> {
  const zip = new JSZip();
  zip.file("[Content_Types].xml", contentTypes());
  zip
    .folder("_rels")!
    .file(
      ".rels",
      `<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`,
    );
  zip
    .folder("word")!
    .file("document.xml", parts.documentXml ?? docXml(parts.body ?? p("Hello world")));
  zip.folder("word/_rels")!.file("document.xml.rels", rels());
  zip.folder("word")!.file("styles.xml", STYLES);
  if (parts.numbering !== null) {
    zip.folder("word")!.file("numbering.xml", parts.numbering ?? NUMBERING);
  }
  if (parts.footnotes) zip.folder("word")!.file("footnotes.xml", parts.footnotes);
  if (parts.endnotes) zip.folder("word")!.file("endnotes.xml", parts.endnotes);
  if (parts.comments) zip.folder("word")!.file("comments.xml", parts.comments);
  if (parts.core) zip.folder("word/docProps")!.file("core.xml", parts.core);
  if (parts.header) zip.folder("word")!.file("header1.xml", parts.header);
  if (parts.footer) zip.folder("word")!.file("footer1.xml", parts.footer);
  if (parts.withImage) {
    zip.folder("word/media")!.file("pic.png", PNG_1PX);
  }
  const buffer = await zip.generateAsync({ type: "arraybuffer" });
  return new File([buffer], parts.name ?? "test.docx", {
    type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  });
}

export const FOOTNOTES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:footnotes xmlns:w="${W}"><w:footnote w:id="0" w:type="separator"/><w:footnote w:id="1"><w:p><w:r><w:t>Footnote text here.</w:t></w:r></w:p></w:footnote></w:footnotes>`;

export const ENDNOTES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:endnotes xmlns:w="${W}"><w:endnote w:id="0" w:type="separator"/><w:endnote w:id="1"><w:p><w:r><w:t>Endnote text here.</w:t></w:r></w:p></w:endnote></w:endnotes>`;

export const COMMENTS = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:comments xmlns:w="${W}"><w:comment w:id="0" w:author="Teacher" w:date="2026-01-01T00:00:00Z"><w:p><w:r><w:t>Great point, expand this.</w:t></w:r></w:p></w:comment></w:comments>`;

const CORE = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/"><dc:title>Real Doc Title</dc:title><dc:creator>Jane Teacher</dc:creator><dcterms:modified>2026-11-20T10:00:00Z</dcterms:modified></cp:coreProperties>`;

const DRAWING = (descr: string | null) =>
  `<w:p><w:r><w:drawing><wp:inline><wp:extent cx="100000" cy="100000"/><wp:docPr id="1" name="Picture 1"${descr === null ? "" : ` descr="${descr}"`}/><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:blipFill><a:blip r:embed="rId7"/></pic:blipFill></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>`;

describe("extractFromDOCX — wrong-content bugs (audit findings 1, 2, 7)", () => {
  it("strips tracked deletions (finding 1)", async () => {
    const file = await makeDocx({
      body: `<w:p><w:r><w:t>Kept text</w:t></w:r><w:del><w:r><w:delText>deleted words</w:delText></w:r></w:del><w:r><w:t> after deletion</w:t></w:r></w:p>`,
    });
    const { text } = await extractFromDOCX(file);
    expect(text).toContain("Kept text");
    expect(text).toContain("after deletion");
    expect(text).not.toContain("deleted words");
  });

  it("strips tracked insertions' moveFrom blocks (finding 1)", async () => {
    const file = await makeDocx({
      body: `<w:p><w:r><w:t>Kept</w:t></w:r><w:moveFrom><w:r><w:t>moved away</w:t></w:r></w:moveFrom></w:p>`,
    });
    const { text } = await extractFromDOCX(file);
    expect(text).not.toContain("moved away");
    expect(text).toContain("Kept");
  });

  it("strips field instruction codes (finding 2)", async () => {
    const file = await makeDocx({
      body: `<w:p><w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText> TOC \\o "1-3" \\h \\z \\u </w:instrText></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r><w:r><w:t>Field after</w:t></w:r></w:p>`,
    });
    const { text } = await extractFromDOCX(file);
    expect(text).toContain("Field after");
    expect(text).not.toContain("TOC");
    expect(text).not.toContain("\\o");
  });

  it("strips hidden / vanished runs (finding 7)", async () => {
    const file = await makeDocx({
      body: `<w:p><w:r><w:rPr><w:vanish/></w:rPr><w:t>hidden answer</w:t></w:r><w:r><w:t>visible</w:t></w:r></w:p>`,
    });
    const { text } = await extractFromDOCX(file);
    expect(text).toContain("visible");
    expect(text).not.toContain("hidden answer");
  });
});

describe("extractFromDOCX — text boxes, images, headings, lists (findings 3–5, 8)", () => {
  it("does not duplicate text-box content (finding 3)", async () => {
    const file = await makeDocx({
      body: `<w:p><mc:AlternateContent><mc:Choice Requires="wps"><w:r><w:t>Textbox content</w:t></w:r></mc:Choice><mc:Fallback><w:r><w:t>Textbox content</w:t></w:r></mc:Fallback></mc:AlternateContent></w:p>`,
    });
    const { text } = await extractFromDOCX(file);
    expect(text.match(/Textbox content/g)?.length).toBe(1);
  });

  it("emits an image placeholder with alt text (finding 4)", async () => {
    const file = await makeDocx({
      body: `${p("Before image")}${DRAWING("A diagram of a cell")}${p("After image")}`,
      withImage: true,
    });
    const { text } = await extractFromDOCX(file);
    expect(text).toContain("[Image: A diagram of a cell]");
    expect(text.indexOf("Before image")).toBeLessThan(text.indexOf("[Image:"));
    expect(text.indexOf("[Image:")).toBeLessThan(text.indexOf("After image"));
  });

  it("emits a bare [Image] placeholder with no alt text (finding 4)", async () => {
    // Surrounding text so this is not an image-only document (which is
    // rejected with the image message — see the test below it).
    const file = await makeDocx({
      body: `${p("Before image")}${DRAWING(null)}${p("After image")}`,
      withImage: true,
    });
    const { text } = await extractFromDOCX(file);
    expect(text).toContain("[Image]");
    expect(text).not.toContain("[Image: ");
  });

  it("rejects an image-only document with a clear message (finding 4)", async () => {
    const file = await makeDocx({ body: DRAWING("Scanned worksheet"), withImage: true });
    await expect(extractFromDOCX(file)).rejects.toThrow(/image/i);
  });

  it("builds sections from real heading styles, with real levels (finding 8)", async () => {
    const file = await makeDocx({
      body: `${heading(1, "Real Heading One")}${p("Body one.")}${heading(2, "Sub Heading?")}${p("Body two.")}${heading(1, "A very long heading that is far more than nine words long and ends without punctuation")}${p("Body three.")}${p("Short fragment")}`,
    });
    const { text, sections } = await extractFromDOCX(file);
    expect(text).toContain("Real Heading One");
    const titles = (sections ?? []).map((s) => s.title);
    expect(titles).toContain("Real Heading One");
    expect(titles).toContain("Sub Heading?");
    expect(titles).toContain(
      "A very long heading that is far more than nine words long and ends without punctuation",
    );
    expect(titles).not.toContain("Short fragment");
    expect(sections?.find((s) => s.title === "Real Heading One")?.level).toBe(1);
    expect(sections?.find((s) => s.title === "Sub Heading?")?.level).toBe(2);
  });

  it("prefixes numbered and bulleted list items (finding 5)", async () => {
    // Letter numbering routes this fixture through the fallback, which
    // keeps the real `a)` format mammoth would flatten to `1.`.
    const file = await makeDocx({
      body: `${listItem(1, 0, "First step")}${listItem(1, 0, "Second step")}${listItem(1, 1, "Nested point")}${listItem(2, 0, "Bullet item")}`,
      numbering: NUMBERING_WITH_LETTERS,
    });
    const { text } = await extractFromDOCX(file);
    expect(text).toContain("1. First step");
    expect(text).toContain("2. Second step");
    expect(text).toMatch(/a\) Nested point/);
    expect(text).toContain("• Bullet item");
  });
});

describe("extractFromDOCX — footnotes, comments, headers (findings 6, 9)", () => {
  it("links footnotes inline and appends a numbered notes block (finding 9)", async () => {
    const file = await makeDocx({
      body: `<w:p><w:r><w:t>Body with footnote</w:t></w:r><w:r><w:footnoteReference w:id="1"/></w:r></w:p>`,
      footnotes: FOOTNOTES,
    });
    const { text } = await extractFromDOCX(file);
    expect(text).toContain("[^1]");
    expect(text).toContain("Footnote text here.");
    expect(text.indexOf("[^1]")).toBeLessThan(text.indexOf("Footnote text here."));
  });

  it("links endnotes the same way as footnotes (finding 9)", async () => {
    const file = await makeDocx({
      body: `<w:p><w:r><w:t>Body with endnote</w:t></w:r><w:r><w:endnoteReference w:id="1"/></w:r></w:p>`,
      endnotes: ENDNOTES,
    });
    const { text } = await extractFromDOCX(file);
    expect(text).toContain("[^1]");
    expect(text).toContain("Endnote text here.");
    expect(text.indexOf("[^1]")).toBeLessThan(text.indexOf("Endnote text here."));
  });

  it("appends comments as a labelled block (finding 6)", async () => {
    const file = await makeDocx({
      body: `<w:p><w:r><w:t>Commented</w:t></w:r><w:commentRangeStart w:id="0"/><w:r><w:t> text</w:t></w:r><w:commentRangeEnd w:id="0"/><w:r><w:commentReference w:id="0"/></w:r></w:p>`,
      comments: COMMENTS,
    });
    const { text } = await extractFromDOCX(file);
    expect(text).toContain("Commented text");
    expect(text).toContain("Great point, expand this.");
    expect(text).toMatch(/\[Comments\]/i);
  });

  it("emits header text first and footer text last (finding 9)", async () => {
    const file = await makeDocx({
      body: p("Body text"),
      header: `<?xml version="1.0"?><w:hdr xmlns:w="${W}"><w:p><w:r><w:t>Running Header</w:t></w:r></w:p></w:hdr>`,
      footer: `<?xml version="1.0"?><w:ftr xmlns:w="${W}"><w:p><w:r><w:t>Page Footer</w:t></w:r></w:p></w:ftr>`,
    });
    const { text } = await extractFromDOCX(file);
    expect(text.indexOf("Running Header")).toBeLessThan(text.indexOf("Body text"));
    expect(text.indexOf("Page Footer")).toBeGreaterThan(text.indexOf("Body text"));
  });
});

describe("extractFromDOCX — links, math, breaks, entities, tables, metadata (findings 10, 13, 14, 17, 19, 20)", () => {
  it("keeps hyperlink URLs in parentheses (finding 20)", async () => {
    const file = await makeDocx({
      body: `<w:p><w:hyperlink r:id="rId6"><w:r><w:t>link text</w:t></w:r></w:hyperlink></w:p>`,
    });
    const { text } = await extractFromDOCX(file);
    expect(text).toContain("link text (https://example.org/citation)");
  });

  it("renders equations as readable linear text (finding 10)", async () => {
    const file = await makeDocx({
      body: `<w:p><w:r><w:t>Math: </w:t></w:r><m:oMath><m:r><m:t>x</m:t></m:r><m:r><m:t>+</m:t></m:r><m:r><m:t>1</m:t></m:r></m:oMath></w:p>`,
    });
    const { text } = await extractFromDOCX(file);
    expect(text).toContain("x + 1");
  });

  it("turns w:cr into a break and w:noBreakHyphen into a hyphen (finding 13)", async () => {
    const file = await makeDocx({
      body: `<w:p><w:r><w:t>first</w:t><w:cr/><w:t>second</w:t></w:r><w:r><w:t> well</w:t><w:noBreakHyphen/><w:t>known</w:t></w:r></w:p>`,
    });
    const { text } = await extractFromDOCX(file);
    expect(text).not.toContain("firstsecond");
    expect(text).toContain("well-known");
  });

  it("decodes astral-plane numeric entities (finding 14)", async () => {
    const file = await makeDocx({
      body: `<w:p><w:r><w:t>Smile &#128512; done</w:t></w:r></w:p>`,
    });
    const { text } = await extractFromDOCX(file);
    expect(text).toContain("😀");
  });

  it("joins table cells without a trailing separator (finding 19)", async () => {
    const file = await makeDocx({
      body: `<w:tbl><w:tr><w:tc><w:p><w:r><w:t>Revenue</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>2024</w:t></w:r></w:p></w:tc></w:tr><w:tr><w:tc><w:p><w:r><w:t>Alpha</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>Beta</w:t></w:r></w:p></w:tc></w:tr></w:tbl>`,
    });
    const { text } = await extractFromDOCX(file);
    expect(text).toContain("Revenue | 2024");
    expect(text).toContain("Alpha | Beta");
    expect(text).not.toContain(" | \n");
    expect(text).not.toMatch(/\|\s*$/);
  });

  it("reads title and author from docProps/core.xml (finding 17)", async () => {
    const file = await makeDocx({ body: p("Body"), core: CORE });
    const result = await extractFromDOCX(file);
    expect(result.metadata.title).toBe("Real Doc Title");
    expect(result.metadata.author).toBe("Jane Teacher");
  });

  it("falls back to the filename title when core.xml is absent (finding 17)", async () => {
    const file = await makeDocx({ body: p("Body"), name: "my-notes.docx" });
    const result = await extractFromDOCX(file);
    expect(result.metadata.title).toBe("my notes");
  });
});

describe("extractFromDOCX — fallback path (letter numbering routes here)", () => {
  it("handles headings, footnotes, comments, deletions and hidden text without mammoth", async () => {
    const file = await makeDocx({
      body:
        `${heading(2, "Legacy Heading?")}` +
        `<w:p><w:r><w:t>Kept text</w:t></w:r><w:del><w:r><w:delText>deleted words</w:delText></w:r></w:del><w:r><w:rPr><w:vanish/></w:rPr><w:t>hidden answer</w:t></w:r></w:p>` +
        `<w:p><w:r><w:t>Body with footnote</w:t></w:r><w:r><w:footnoteReference w:id="1"/></w:r></w:p>` +
        `<w:p><w:r><w:t>Commented</w:t></w:r><w:commentRangeStart w:id="0"/><w:r><w:t> text</w:t></w:r><w:commentRangeEnd w:id="0"/><w:r><w:commentReference w:id="0"/></w:r></w:p>`,
      footnotes: FOOTNOTES,
      comments: COMMENTS,
      numbering: NUMBERING_WITH_LETTERS,
    });
    const { text, sections } = await extractFromDOCX(file);
    expect(text).not.toContain("deleted words");
    expect(text).not.toContain("hidden answer");
    expect(text).toContain("Kept text");
    expect(text).toContain("[^1]");
    expect(text).toContain("Footnote text here.");
    expect(text).toContain("Great point, expand this.");
    expect(sections?.find((s) => s.title === "Legacy Heading?")?.level).toBe(2);
  });
});

describe("extractFromDOCX — corrupt, encrypted, oversize (findings 11, 12)", () => {
  it("rejects a non-zip file with a friendly corrupt-file message (finding 12)", async () => {
    const file = new File(["this is not a zip file at all"], "broken.docx", {
      type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    });
    await expect(extractFromDOCX(file)).rejects.toThrow(/corrupt|valid Word|not a valid/i);
    await expect(extractFromDOCX(file)).rejects.not.toThrow(/Invalid signature/);
  });

  it("recognises OLE magic bytes as password-protected / legacy (finding 12)", async () => {
    const ole = new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0, 0, 0, 0]);
    const file = new File([ole], "protected.docx", {
      type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    });
    await expect(extractFromDOCX(file)).rejects.toThrow(/password|protected|legacy/i);
  });

  it("rejects a truncated zip with a friendly message (finding 12)", async () => {
    const good = await makeDocx({ body: p("Hello") });
    const bytes = new Uint8Array(await good.arrayBuffer());
    const truncated = new File([bytes.slice(0, 40)], "truncated.docx", {
      type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    });
    await expect(extractFromDOCX(truncated)).rejects.toThrow(/corrupt|truncated/i);
    await expect(extractFromDOCX(truncated)).rejects.not.toThrow(/central directory/);
  });

  it("rejects an oversize file before reading its bytes (finding 11)", async () => {
    const big = new File([new ArrayBuffer(26 * 1024 * 1024)], "huge.docx", {
      type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    });
    await expect(extractFromDOCX(big)).rejects.toThrow(/too large|25 MB/i);
  });

  it("rejects a .docx with no document body (finding 12)", async () => {
    const zip = new JSZip();
    zip.file("[Content_Types].xml", contentTypes());
    const buffer = await zip.generateAsync({ type: "arraybuffer" });
    const file = new File([buffer], "empty.docx", {
      type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    });
    await expect(extractFromDOCX(file)).rejects.toThrow(/no readable document body/i);
  });
});

describe("extractDocument — legacy formats (finding 12, 16)", () => {
  it("rejects legacy .doc with a save-as-.docx message", async () => {
    const file = new File(["fake"], "old.doc", { type: "application/msword" });
    await expect(extractDocument(file)).rejects.toThrow(/save them as \.docx/i);
  });
});

describe("buildSections — endIndex off-by-one (finding 21)", () => {
  it("ends the last section exactly at the end of the text", async () => {
    const file = await makeDocx({
      body: `${heading(1, "Only Heading")}${p("Trailing body text here.")}`,
    });
    const { text, sections } = await extractFromDOCX(file);
    expect(sections).toHaveLength(1);
    expect(sections![0].endIndex).toBe(text.length);
  });
});

describe("extractFromDOCX — non-w: namespace prefix (item 49)", () => {
  /** A .docx whose WordprocessingML namespace is bound to `x:` instead of `w:`. */
  async function makePrefixedDocx(): Promise<File> {
    const xp = (text: string) => `<x:p><x:r><x:t>${text}</x:t></x:r></x:p>`;
    const xListItem = (numId: number, ilvl: number, text: string) =>
      `<x:p><x:pPr><x:numPr><x:ilvl x:val="${ilvl}"/><x:numId x:val="${numId}"/></x:numPr></x:pPr><x:r><x:t>${text}</x:t></x:r></x:p>`;
    const zip = new JSZip();
    zip.file("[Content_Types].xml", contentTypes());
    zip
      .folder("_rels")!
      .file(
        ".rels",
        `<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`,
      );
    zip
      .folder("word")!
      .file(
        "document.xml",
        `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<x:document xmlns:x="${W}" xmlns:r="${R}"><x:body>${xp("First paragraph")}${xp("Second paragraph")}${xListItem(1, 1, "Nested point")}</x:body></x:document>`,
      );
    zip.folder("word/_rels")!.file("document.xml.rels", rels());
    zip.folder("word")!.file("styles.xml", STYLES);
    // Same letter numbering as NUMBERING_WITH_LETTERS, rebound to `x:` —
    // tags and attributes via the `w:` replace, plus the declaration
    // itself (`xmlns:w=` has no `w:` substring, so it needs its own).
    zip
      .folder("word")!
      .file(
        "numbering.xml",
        NUMBERING_WITH_LETTERS.replace(/w:/g, "x:").replace("xmlns:w=", "xmlns:x="),
      );
    const buffer = await zip.generateAsync({ type: "arraybuffer" });
    return new File([buffer], "prefixed.docx", {
      type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    });
  }

  it("keeps paragraph breaks and letter numbering on the fallback path", async () => {
    const file = await makePrefixedDocx();
    const { text } = await extractFromDOCX(file);
    // Paragraphs stay separate lines (the old code lost the breaks and
    // returned one wall of text: "First paragraph Second paragraph").
    expect(text).toContain("First paragraph\nSecond paragraph");
    expect(text).not.toContain("First paragraph Second paragraph");
    // `a)` is the fallback's real letter format — mammoth would flatten
    // it to `1.`, so this also proves the fallback path ran, not mammoth.
    expect(text).toMatch(/a\) Nested point/);
  });
});

describe("tidy() — intentional multiple spaces survive import (item 50)", () => {
  it("keeps double spaces and indentation in plain-text imports", async () => {
    const file = new File(["def  f(x):\n    return  x  +  1\n"], "code.txt", {
      type: "text/plain",
    });
    const { text } = await extractDocument(file);
    expect(text).toContain("def  f(x):");
    expect(text).toContain("    return  x  +  1");
  });

  it("keeps double spaces in .docx imports (mammoth path)", async () => {
    const file = await makeDocx({ body: p("aligned  text  here") });
    const { text } = await extractFromDOCX(file);
    expect(text).toContain("aligned  text  here");
  });

  it("keeps double spaces in .docx imports (fallback path)", async () => {
    const file = await makeDocx({
      body: p("aligned  text  here"),
      numbering: NUMBERING_WITH_LETTERS,
    });
    const { text } = await extractFromDOCX(file);
    expect(text).toContain("aligned  text  here");
  });
});

describe("buildSections — 200-section cap (fix 59)", () => {
  const longMarkdown = (headings: number) =>
    Array.from({ length: headings }, (_, i) => `# Chapter ${i + 1}\n\nBody text here.\n`).join(
      "\n",
    );

  it("keeps 200 sections from a 250-heading document and reports the 50 dropped", async () => {
    const file = new File([longMarkdown(250)], "long.md", { type: "text/markdown" });
    const { sections, truncatedSections, text } = await extractFromText(file);
    expect(sections).toHaveLength(200);
    expect(sections![0].title).toBe("Chapter 1");
    expect(sections![199].title).toBe("Chapter 200");
    expect(truncatedSections).toBe(50);
    // The tail's text is still there — only its headings were dropped.
    expect(text).toContain("Chapter 250");
  });

  it("keeps every section under the cap and reports nothing dropped", async () => {
    const file = new File([longMarkdown(40)], "short.md", { type: "text/markdown" });
    const { sections, truncatedSections } = await extractFromText(file);
    expect(sections).toHaveLength(40);
    expect(truncatedSections).toBeUndefined();
  });
});

describe("extractFromDOCX — math scripts and roots (finding 10)", () => {
  const supSubBody = `<w:p><w:r><w:t>Formula: </w:t></w:r><m:oMath><m:sSup><m:sup><m:r><m:t>2</m:t></m:r></m:sup><m:e><m:r><m:t>x</m:t></m:r></m:e></m:sSup><m:r><m:t>+</m:t></m:r><m:sSub><m:sub><m:r><m:t>i</m:t></m:r></m:sub><m:e><m:r><m:t>y</m:t></m:r></m:e></m:sSub></m:oMath></w:p>`;
  const rootBody = `<w:p><w:r><w:t>Root: </w:t></w:r><m:oMath><m:rad><m:radPr><m:degHide m:val="1"/></m:radPr><m:deg><m:r><m:t></m:t></m:r></m:deg><m:e><m:r><m:t>x + 1</m:t></m:r></m:e></m:rad></m:oMath></w:p>`;

  it("renders superscripts and subscripts as x^{2} / y_{i} (mammoth path)", async () => {
    const file = await makeDocx({ body: supSubBody });
    const { text } = await extractFromDOCX(file);
    expect(text).toContain("x^{2} + y_{i}");
    expect(text).not.toContain("2 x");
  });

  it("renders superscripts and subscripts as x^{2} / y_{i} (fallback path)", async () => {
    const file = await makeDocx({ body: supSubBody, numbering: NUMBERING_WITH_LETTERS });
    const { text } = await extractFromDOCX(file);
    expect(text).toContain("x^{2} + y_{i}");
  });

  it("renders a square root as √(…) (mammoth path)", async () => {
    const file = await makeDocx({ body: rootBody });
    const { text } = await extractFromDOCX(file);
    expect(text).toContain("√(x + 1)");
  });

  it("renders a square root as √(…) (fallback path)", async () => {
    const file = await makeDocx({ body: rootBody, numbering: NUMBERING_WITH_LETTERS });
    const { text } = await extractFromDOCX(file);
    expect(text).toContain("√(x + 1)");
  });
});

describe("extractFromDOCX — merged table cells (finding 19)", () => {
  const vmergeTable = `<w:tbl><w:tr><w:tc><w:tcPr><w:vMerge w:val="restart"/></w:tcPr><w:p><w:r><w:t>Merged</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>Right1</w:t></w:r></w:p></w:tc></w:tr><w:tr><w:tc><w:tcPr><w:vMerge/></w:tcPr><w:p><w:r><w:t></w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>Right2</w:t></w:r></w:p></w:tc></w:tr></w:tbl>`;

  it("drops vertical-merge continuation cells instead of leaving phantom gaps (mammoth path)", async () => {
    const file = await makeDocx({ body: vmergeTable });
    const { text } = await extractFromDOCX(file);
    expect(text).toContain("Merged | Right1");
    expect(text).toContain("Right2");
    expect(text).not.toContain("|  |");
    expect(text).not.toMatch(/(^|\n) \| Right2/);
  });

  it("drops vertical-merge continuation cells instead of leaving phantom gaps (fallback path)", async () => {
    const file = await makeDocx({ body: vmergeTable, numbering: NUMBERING_WITH_LETTERS });
    const { text } = await extractFromDOCX(file);
    expect(text).toContain("Merged | Right1");
    expect(text).toContain("Right2");
    expect(text).not.toContain("|  |");
    expect(text).not.toMatch(/(^|\n) \| Right2/);
  });
});

describe("extractFromDOCX — ZipCrypto-encrypted entries (finding 12)", () => {
  /** A .docx whose document.xml entry carries the zip "encrypted" flag,
   * as a ZipCrypto-encrypted entry would — JSZip throws
   * "Encrypted zip are not supported" when the entry is read. */
  async function makeEncryptedEntryDocx(): Promise<File> {
    const good = await makeDocx({ body: p("Hello") });
    const bytes = new Uint8Array(await good.arrayBuffer());
    const name = new TextEncoder().encode("word/document.xml");
    outer: for (let i = 0; i <= bytes.length - name.length; i++) {
      for (let j = 0; j < name.length; j++) {
        if (bytes[i + j] !== name[j]) continue outer;
      }
      // Local header: signature 30 bytes before the name, flags at +6.
      if (
        i >= 30 &&
        bytes[i - 30] === 0x50 &&
        bytes[i - 29] === 0x4b &&
        bytes[i - 28] === 0x03 &&
        bytes[i - 27] === 0x04
      ) {
        bytes[i - 24] |= 0x01;
      }
      // Central-directory header: signature 46 bytes before the name,
      // flags at +8 (version made by + version needed precede them).
      if (
        i >= 46 &&
        bytes[i - 46] === 0x50 &&
        bytes[i - 45] === 0x4b &&
        bytes[i - 44] === 0x01 &&
        bytes[i - 43] === 0x02
      ) {
        bytes[i - 38] |= 0x01;
      }
    }
    return new File([bytes], "encrypted.docx", {
      type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    });
  }

  it("reports an encrypted entry as password-protected, not a raw JSZip error", async () => {
    const file = await makeEncryptedEntryDocx();
    await expect(extractFromDOCX(file)).rejects.toThrow(/password|protected|legacy/i);
    await expect(extractFromDOCX(file)).rejects.not.toThrow(/Encrypted zip/);
  });
});

describe("extractFromDOCX — fallback path images and text boxes (findings 3, 4)", () => {
  it("emits an image placeholder with alt text without mammoth", async () => {
    const file = await makeDocx({
      body: `${p("Before image")}${DRAWING("A diagram of a cell")}${p("After image")}`,
      withImage: true,
      numbering: NUMBERING_WITH_LETTERS,
    });
    const { text } = await extractFromDOCX(file);
    expect(text).toContain("[Image: A diagram of a cell]");
    expect(text.indexOf("Before image")).toBeLessThan(text.indexOf("[Image:"));
    expect(text.indexOf("[Image:")).toBeLessThan(text.indexOf("After image"));
  });

  it("does not duplicate text-box content without mammoth", async () => {
    const file = await makeDocx({
      body: `<w:p><mc:AlternateContent><mc:Choice Requires="wps"><w:r><w:t>Textbox content</w:t></w:r></mc:Choice><mc:Fallback><w:r><w:t>Textbox content</w:t></w:r></mc:Fallback></mc:AlternateContent></w:p>`,
      numbering: NUMBERING_WITH_LETTERS,
    });
    const { text } = await extractFromDOCX(file);
    expect(text.match(/Textbox content/g)?.length).toBe(1);
  });
});

describe("extractFromDOCX — non-wp: / non-m: namespace prefixes (finding 15)", () => {
  it("still reads image alt text when the drawing namespace is bound to another prefix (fallback path)", async () => {
    const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="${W}" xmlns:r="${R}" xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006" xmlns:dp="${WP}" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:m="${M}"><w:body>${p("Before image")}${DRAWING("A diagram of a cell").replace(/wp:/g, "dp:")}${p("After image")}</w:body></w:document>`;
    const file = await makeDocx({
      documentXml,
      withImage: true,
      numbering: NUMBERING_WITH_LETTERS,
    });
    const { text } = await extractFromDOCX(file);
    expect(text).toContain("[Image: A diagram of a cell]");
  });

  it("still linearises math when the math namespace is bound to another prefix (fallback path)", async () => {
    const mathBody = `<w:p><w:r><w:t>Formula: </w:t></w:r><om:oMath><om:sSup><om:sup><om:r><om:t>2</om:t></om:r></om:sup><om:e><om:r><om:t>x</om:t></om:r></om:e></om:sSup></om:oMath></w:p>`;
    const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="${W}" xmlns:r="${R}" xmlns:om="${M}"><w:body>${mathBody}</w:body></w:document>`;
    const file = await makeDocx({
      documentXml,
      numbering: NUMBERING_WITH_LETTERS,
    });
    const { text } = await extractFromDOCX(file);
    expect(text).toContain("x^{2}");
  });
});
