import { getStroke } from "perfect-freehand";

import type {
  ImageElement,
  NoteElement,
  NotePage,
  NotePaperMode,
  PageTemplate,
  ShapeElement,
  StrokeElement,
  TextElement,
} from "./types";
import { NOTE_PAPER_PAIR, clampTemplateOpacity, hexLuminance, pagePaperMode } from "./types";
import { readableOn } from "@/lib/themes";
import {
  downloadDataUrlBlob,
  downloadOrShare,
  type DownloadResult,
} from "@/lib/download-or-share";

const imageCache = new Map<string, HTMLImageElement>();

/** Read a themed CSS variable (scene canvases must follow the active theme). */
function themeVar(name: string) {
  if (typeof document === "undefined") return "";
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

/**
 * Resolve an arbitrary CSS color (including color-mix / var references) into a
 * concrete canvas color by round-tripping it through fillStyle. If the browser
 * can't parse it, the fallback stays in place and is returned instead.
 */
function canvasColor(ctx: CanvasRenderingContext2D, raw: string, fallback: string) {
  ctx.fillStyle = fallback;
  if (raw) ctx.fillStyle = raw;
  return String(ctx.fillStyle);
}

function hexToRgba(hex: string, alpha: number): string {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
}

export function loadImage(src: string): Promise<HTMLImageElement> {
  const cached = imageCache.get(src);
  if (cached?.complete) return Promise.resolve(cached);
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => {
      imageCache.set(src, image);
      resolve(image);
    };
    image.onerror = reject;
    image.src = src;
  });
}

/**
 * Longest side an inserted image is stored at. A phone photo is 4000px+
 * across; storing the original data URL puts ~5–10 MB of base64 into
 * IndexedDB per photo, and every thumbnail, export and cloud-sync copy
 * pays for it again. 1600px is plenty for a notebook page.
 */
export const MAX_STORED_IMAGE_DIMENSION = 1600;

/** Scale a natural size down to the storage cap, preserving aspect ratio. */
export function scaledDimensions(
  width: number,
  height: number,
  maxDimension = MAX_STORED_IMAGE_DIMENSION,
): { width: number; height: number } {
  const longest = Math.max(width, height);
  if (!Number.isFinite(longest) || longest <= maxDimension) return { width, height };
  const scale = maxDimension / longest;
  return { width: Math.round(width * scale), height: Math.round(height * scale) };
}

/**
 * Re-encode an image data URL at the storage cap. Images already within
 * the cap pass through untouched. PNGs stay PNG (transparency survives);
 * anything else is re-encoded as JPEG, which is far smaller for photos.
 */
export async function downscaleImageDataUrl(src: string): Promise<string> {
  const image = await loadImage(src);
  const { width, height } = scaledDimensions(image.naturalWidth, image.naturalHeight);
  if (width === image.naturalWidth && height === image.naturalHeight) return src;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return src;
  ctx.drawImage(image, 0, 0, width, height);
  const isPng = src.startsWith("data:image/png");
  return canvas.toDataURL(isPng ? "image/png" : "image/jpeg", 0.85);
}

/**
 * Draw the ruled/grid template. The paper and ruled-line ink come from the
 * page's recorded paper mode — never from the live app theme — so a dark
 * page stays dark when the app is light (and vice versa), and a thumbnail
 * or export taken in either theme shows the same sheet.
 */
export function drawTemplate(
  ctx: CanvasRenderingContext2D,
  template: PageTemplate,
  width: number,
  height: number,
  opacity = 1,
  paperMode: NotePaperMode = "light",
) {
  const { paper: paperHex, ink } = NOTE_PAPER_PAIR[paperMode];
  const paper = canvasColor(ctx, paperHex, "#fffefa");
  ctx.fillStyle = paper;
  ctx.fillRect(0, 0, width, height);
  ctx.save();
  ctx.globalAlpha = Math.min(1, Math.max(0, opacity));
  const inkFaint = canvasColor(
    ctx,
    `color-mix(in oklab, ${ink} 62%, transparent)`,
    hexToRgba(ink, 0.62),
  );
  const inkStrong = canvasColor(
    ctx,
    `color-mix(in oklab, ${ink} 88%, transparent)`,
    hexToRgba(ink, 0.88),
  );
  const inkLabel = canvasColor(
    ctx,
    `color-mix(in oklab, ${ink} 55%, ${paperHex})`,
    hexToRgba(ink, 0.55),
  );
  ctx.strokeStyle = inkFaint;
  ctx.fillStyle = inkFaint;
  ctx.lineWidth = 1;

  const margin = 64;
  const line = 34;

  if (template === "lined" || template === "cornell") {
    for (let y = margin + 48; y < height - margin; y += line) {
      ctx.beginPath();
      ctx.moveTo(margin, y);
      ctx.lineTo(width - margin, y);
      ctx.stroke();
    }
    if (template === "cornell") {
      ctx.beginPath();
      ctx.moveTo(width * 0.3, margin);
      ctx.lineTo(width * 0.3, height - margin);
      ctx.moveTo(margin, height * 0.72);
      ctx.lineTo(width - margin, height * 0.72);
      ctx.stroke();
      ctx.font = "600 13px system-ui, sans-serif";
      ctx.fillStyle = inkLabel;
      ctx.fillText("CUES", margin + 10, margin + 22);
      ctx.fillText("NOTES", width * 0.3 + 16, margin + 22);
      ctx.fillText("SUMMARY", margin + 10, height * 0.72 + 22);
      ctx.fillStyle = inkFaint;
    }
  } else if (template === "grid" || template === "graph") {
    const step = template === "graph" ? 24 : 32;
    for (let x = margin; x < width - margin; x += step) {
      ctx.beginPath();
      ctx.moveTo(x, margin);
      ctx.lineTo(x, height - margin);
      ctx.stroke();
    }
    for (let y = margin; y < height - margin; y += step) {
      ctx.beginPath();
      ctx.moveTo(margin, y);
      ctx.lineTo(width - margin, y);
      ctx.stroke();
    }
    if (template === "graph") {
      ctx.strokeStyle = inkStrong;
      ctx.lineWidth = 1.4;
      for (let x = margin; x < width - margin; x += step * 5) {
        ctx.beginPath();
        ctx.moveTo(x, margin);
        ctx.lineTo(x, height - margin);
        ctx.stroke();
      }
      for (let y = margin; y < height - margin; y += step * 5) {
        ctx.beginPath();
        ctx.moveTo(margin, y);
        ctx.lineTo(width - margin, y);
        ctx.stroke();
      }
    }
  } else if (template === "dotted") {
    for (let x = margin; x < width - margin; x += 28) {
      for (let y = margin; y < height - margin; y += 28) {
        ctx.beginPath();
        ctx.arc(x, y, 1.2, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  } else if (template === "checklist") {
    for (let y = margin + 34; y < height - margin; y += 44) {
      ctx.strokeRect(margin, y - 11, 16, 16);
      ctx.beginPath();
      ctx.moveTo(margin + 36, y);
      ctx.lineTo(width - margin, y);
      ctx.stroke();
    }
  } else if (template === "music") {
    for (let y = margin + 48; y < height - margin; y += 52) {
      for (let i = 0; i < 5; i += 1) {
        ctx.beginPath();
        ctx.moveTo(margin, y + i * 10);
        ctx.lineTo(width - margin, y + i * 10);
        ctx.stroke();
      }
    }
  }
  ctx.restore();
}

function drawStroke(
  ctx: CanvasRenderingContext2D,
  stroke: StrokeElement,
  paperMode: NotePaperMode = "light",
) {
  if (stroke.points.length < 6) return;
  const points: [number, number, number][] = [];
  for (let i = 0; i < stroke.points.length; i += 3) {
    points.push([stroke.points[i], stroke.points[i + 1], stroke.points[i + 2] ?? 0.5]);
  }
  const outline = getStroke(points, {
    size: stroke.width,
    thinning: stroke.tool === "highlighter" ? 0 : 0.55,
    smoothing: 0.55,
    streamline: 0.5,
    simulatePressure: stroke.tool !== "highlighter",
    last: true,
  });
  if (outline.length < 3) return;
  ctx.save();
  ctx.globalAlpha = stroke.opacity;
  ctx.fillStyle = stroke.color;
  // Highlighter "multiply" darkens ink — right on light paper, invisible
  // on dark paper. On dark paper the highlight lightens instead ("screen").
  if (stroke.tool === "highlighter") {
    ctx.globalCompositeOperation = paperMode === "dark" ? "screen" : "multiply";
  }
  ctx.beginPath();
  ctx.moveTo(outline[0][0], outline[0][1]);
  for (let i = 1; i < outline.length; i += 1) {
    ctx.lineTo(outline[i][0], outline[i][1]);
  }
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  radius: number,
) {
  const r = Math.min(radius, width / 2, height / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + width, y, x + width, y + height, r);
  ctx.arcTo(x + width, y + height, x, y + height, r);
  ctx.arcTo(x, y + height, x, y, r);
  ctx.arcTo(x, y, x + width, y, r);
  ctx.closePath();
}

function drawText(ctx: CanvasRenderingContext2D, element: TextElement) {
  ctx.save();
  // Clip to the box: the editor overlay hides overflow, and an export or
  // thumbnail must show the same text, not spill it over the notes below.
  ctx.beginPath();
  ctx.rect(element.x, element.y, element.width, element.height);
  ctx.clip();
  ctx.fillStyle = element.color;
  ctx.font = `${element.italic ? "italic " : ""}${element.bold ? "700 " : "400 "}${element.fontSize}px system-ui, sans-serif`;
  ctx.textAlign = element.align ?? "left";
  const x =
    element.align === "center"
      ? element.x + element.width / 2
      : element.align === "right"
        ? element.x + element.width
        : element.x;
  const lineHeight = element.fontSize * 1.42;
  let y = element.y + element.fontSize;
  for (const paragraph of element.text.split("\n")) {
    const words = paragraph.split(/\s+/);
    let line = "";
    for (const word of words) {
      const next = line ? `${line} ${word}` : word;
      if (ctx.measureText(next).width > element.width && line) {
        ctx.fillText(line, x, y);
        y += lineHeight;
        line = word;
      } else {
        line = next;
      }
    }
    ctx.fillText(line, x, y);
    y += lineHeight;
  }
  ctx.restore();
}

function drawElement(
  ctx: CanvasRenderingContext2D,
  element: NoteElement,
  paperMode: NotePaperMode = "light",
) {
  if (element.type === "stroke") {
    drawStroke(ctx, element, paperMode);
  } else if (element.type === "text") {
    drawText(ctx, element);
  } else if (element.type === "sticky") {
    const { ink } = NOTE_PAPER_PAIR[paperMode];
    ctx.save();
    ctx.fillStyle = element.color;
    ctx.shadowColor = canvasColor(
      ctx,
      `color-mix(in oklab, ${ink} 18%, transparent)`,
      hexToRgba(ink, 0.18),
    );
    ctx.shadowBlur = 10;
    ctx.shadowOffsetY = 4;
    roundRect(ctx, element.x, element.y, element.width, element.height, 8);
    ctx.fill();
    ctx.shadowColor = "transparent";
    // Clip the text to the note, like the editor overlay does.
    ctx.beginPath();
    ctx.rect(element.x + 4, element.y + 4, element.width - 8, element.height - 8);
    ctx.clip();
    ctx.fillStyle = readableOn(element.color);
    ctx.font = "500 16px system-ui, sans-serif";
    const words = element.text.split(/\s+/);
    let line = "";
    let y = element.y + 26;
    for (const word of words) {
      const next = line ? `${line} ${word}` : word;
      if (ctx.measureText(next).width > element.width - 24 && line) {
        ctx.fillText(line, element.x + 12, y);
        y += 21;
        line = word;
      } else {
        line = next;
      }
    }
    ctx.fillText(line, element.x + 12, y);
    ctx.restore();
  } else if (element.type === "tape") {
    ctx.save();
    ctx.globalAlpha = element.revealed ? 0.28 : 0.94;
    ctx.fillStyle = element.color;
    roundRect(ctx, element.x, element.y, element.width, element.height, 6);
    ctx.fill();
    ctx.globalAlpha = 1;
    if (element.revealed) {
      ctx.fillStyle = readableOn(element.color);
      ctx.font = "600 12px system-ui, sans-serif";
      ctx.fillText("revealed", element.x + 8, element.y + 18);
    }
    ctx.restore();
  } else if (element.type === "shape") {
    drawShape(ctx, element);
  } else if (element.type === "image") {
    const image = imageCache.get(element.src);
    if (image?.complete) {
      ctx.drawImage(image, element.x, element.y, element.width, element.height);
    }
  } else if (element.type === "audio") {
    // The chip tint follows the live app primary (a decorative UI tint),
    // but it is mixed over the page's own paper and its label is the
    // page's ink, so the chip reads on either paper.
    const { paper: paperHex, ink } = NOTE_PAPER_PAIR[paperMode];
    const primary = canvasColor(ctx, themeVar("--primary"), "#c1282e");
    ctx.save();
    ctx.fillStyle = canvasColor(
      ctx,
      `color-mix(in oklab, ${primary} 14%, ${paperHex})`,
      paperHex,
    );
    ctx.strokeStyle = canvasColor(
      ctx,
      `color-mix(in oklab, ${primary} 45%, ${paperHex})`,
      hexToRgba(ink, 0.45),
    );
    roundRect(ctx, element.x, element.y, element.width, element.height, 10);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = ink;
    ctx.font = "600 13px system-ui, sans-serif";
    ctx.fillText(`♪ ${element.label}`, element.x + 12, element.y + 26);
    ctx.restore();
  }
}

function drawShape(ctx: CanvasRenderingContext2D, element: ShapeElement) {
  ctx.save();
  ctx.strokeStyle = element.stroke;
  ctx.fillStyle = element.fill ?? "transparent";
  ctx.lineWidth = element.strokeWidth;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  if (element.shape === "rect") {
    ctx.beginPath();
    ctx.rect(element.x, element.y, element.width, element.height);
    if (element.fill) ctx.fill();
    ctx.stroke();
  } else if (element.shape === "ellipse") {
    ctx.beginPath();
    ctx.ellipse(
      element.x + element.width / 2,
      element.y + element.height / 2,
      Math.abs(element.width / 2),
      Math.abs(element.height / 2),
      0,
      0,
      Math.PI * 2,
    );
    if (element.fill) ctx.fill();
    ctx.stroke();
  } else {
    ctx.beginPath();
    ctx.moveTo(element.x, element.y);
    const x2 = element.x + element.width;
    const y2 = element.y + element.height;
    ctx.lineTo(x2, y2);
    ctx.stroke();
    if (element.shape === "arrow") {
      const angle = Math.atan2(y2 - element.y, x2 - element.x);
      const size = 14;
      ctx.beginPath();
      ctx.moveTo(x2, y2);
      ctx.lineTo(
        x2 - size * Math.cos(angle - Math.PI / 6),
        y2 - size * Math.sin(angle - Math.PI / 6),
      );
      ctx.lineTo(
        x2 - size * Math.cos(angle + Math.PI / 6),
        y2 - size * Math.sin(angle + Math.PI / 6),
      );
      ctx.closePath();
      ctx.fillStyle = element.stroke;
      ctx.fill();
    }
  }
  ctx.restore();
}

/**
 * Render a page to a canvas. Renders in the page's recorded paper mode
 * unless an explicit mode is passed (export uses the light pair).
 */
export async function renderPageToCanvas(
  page: NotePage,
  scale = 2,
  paperMode?: NotePaperMode,
): Promise<HTMLCanvasElement> {
  const mode = paperMode ?? pagePaperMode(page);
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(page.width * scale);
  canvas.height = Math.round(page.height * scale);
  const ctx = canvas.getContext("2d");
  if (!ctx) return canvas;
  ctx.scale(scale, scale);
  drawTemplate(
    ctx,
    page.template,
    page.width,
    page.height,
    clampTemplateOpacity(page.templateOpacity) / 100,
    mode,
  );

  if (page.background) {
    try {
      const image = await loadImage(page.background);
      ctx.drawImage(image, 0, 0, page.width, page.height);
    } catch {
      // ignore a broken background
    }
  }

  for (const element of page.elements) {
    if (element.type === "image") {
      try {
        await loadImage(element.src);
      } catch {
        // ignore a broken image
      }
    }
  }

  const highlighter = page.elements.filter(
    (element) => element.type === "stroke" && element.tool === "highlighter",
  );
  const rest = page.elements.filter(
    (element) => !(element.type === "stroke" && element.tool === "highlighter"),
  );
  for (const element of highlighter) drawElement(ctx, element, mode);
  for (const element of rest) drawElement(ctx, element, mode);
  return canvas;
}

export async function renderPageToDataUrl(
  page: NotePage,
  scale = 2,
  type: "image/png" | "image/jpeg" = "image/png",
  paperMode?: NotePaperMode,
): Promise<string> {
  const canvas = await renderPageToCanvas(page, scale, paperMode);
  return canvas.toDataURL(type, 0.9);
}

function hexToHsl(hex: string): { h: number; s: number; l: number } | null {
  const short = /^#([0-9a-f]{3})$/i.exec(hex.trim());
  const long = /^#([0-9a-f]{6})$/i.exec(hex.trim());
  let r: number;
  let g: number;
  let b: number;
  if (short) {
    [r, g, b] = short[1]!.split("").map((c) => parseInt(c + c, 16) / 255);
  } else if (long) {
    const n = parseInt(long[1]!, 16);
    r = ((n >> 16) & 255) / 255;
    g = ((n >> 8) & 255) / 255;
    b = (n & 255) / 255;
  } else {
    return null;
  }
  const max = Math.max(r!, g!, b!);
  const min = Math.min(r!, g!, b!);
  const l = (max + min) / 2;
  if (max === min) return { h: 0, s: 0, l };
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h: number;
  if (max === r) h = (g! - b!) / d + (g! < b! ? 6 : 0);
  else if (max === g) h = (b! - r!) / d + 2;
  else h = (r! - g!) / d + 4;
  return { h: h * 60, s, l };
}

function hslToHex(h: number, s: number, l: number): string {
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l - c / 2;
  let r = 0;
  let g = 0;
  let b = 0;
  if (h < 60) [r, g, b] = [c, x, 0];
  else if (h < 120) [r, g, b] = [x, c, 0];
  else if (h < 180) [r, g, b] = [0, c, x];
  else if (h < 240) [r, g, b] = [0, x, c];
  else if (h < 300) [r, g, b] = [x, 0, c];
  else [r, g, b] = [c, 0, x];
  const toHex = (v: number) =>
    Math.round((v + m) * 255)
      .toString(16)
      .padStart(2, "0");
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

/**
 * Remap one stored ink colour for a light-paper export. Ink written on a
 * dark page is light by necessity; printed on light paper it would be
 * invisible. Only ink that reads below 3:1 on light paper (near-white,
 * light grey) is darkened — to L 0.18, keeping its hue. Mid-tone pens
 * (blue, red, purple, green, amber) already read 3:1 or better there and
 * keep their exact colour. Dark ink and non-hex colours pass through.
 */
export function remapInkForLightExport(color: string): string {
  const luminance = hexLuminance(color);
  if (luminance === null) return color;
  const paperLuminance = hexLuminance(NOTE_PAPER_PAIR.light.paper) ?? 1;
  const contrast =
    (Math.max(luminance, paperLuminance) + 0.05) /
    (Math.min(luminance, paperLuminance) + 0.05);
  if (contrast >= 3) return color;
  const hsl = hexToHsl(color);
  if (!hsl) return color;
  return hslToHex(hsl.h, hsl.s, 0.18);
}

function remapElementForLightExport(element: NoteElement): NoteElement {
  if (element.type === "stroke") {
    return { ...element, color: remapInkForLightExport(element.color) };
  }
  if (element.type === "text") {
    return { ...element, color: remapInkForLightExport(element.color) };
  }
  if (element.type === "shape") {
    return {
      ...element,
      stroke: remapInkForLightExport(element.stroke),
      fill: element.fill ? remapInkForLightExport(element.fill) : element.fill,
    };
  }
  // Sticky/tape/audio colours are fixed light-safe fills; images are
  // unchanged. A page background image (imported PDF) already is light.
  return element;
}

/**
 * Render a page for PNG/PDF export: always on the light pair, so an
 * exported file is a white sheet whatever the app theme is. A dark page's
 * light ink is remapped dark first, so every stroke stays visible on the
 * light sheet.
 */
export async function renderPageForExport(
  page: NotePage,
  scale = 2,
  type: "image/png" | "image/jpeg" = "image/png",
): Promise<string> {
  if (pagePaperMode(page) === "light") {
    return renderPageToDataUrl(page, scale, type, "light");
  }
  const lightPage: NotePage = {
    ...page,
    paperMode: "light",
    elements: page.elements.map(remapElementForLightExport),
  };
  return renderPageToDataUrl(lightPage, scale, type, "light");
}

export async function exportNotebookPdf(
  notebookTitle: string,
  pages: NotePage[],
  onProgress?: (done: number, total: number) => void,
): Promise<DownloadResult | undefined> {
  if (!pages.length) return undefined;
  // jsPDF (plus html2canvas/canvg) is a large bundle — load it only when a
  // PDF is actually exported, not when the notebook opens.
  const { jsPDF } = await import("jspdf");
  const first = pages[0];
  const orientation = first.width > first.height ? "landscape" : "portrait";
  const doc = new jsPDF({
    orientation,
    unit: "pt",
    format: [first.width * 0.75, first.height * 0.75],
  });
  for (let index = 0; index < pages.length; index += 1) {
    const page = pages[index];
    if (index > 0) {
      doc.addPage(
        [page.width * 0.75, page.height * 0.75],
        page.width > page.height ? "landscape" : "portrait",
      );
    }
    const image = await renderPageForExport(page, 2, "image/jpeg");
    doc.addImage(image, "JPEG", 0, 0, page.width * 0.75, page.height * 0.75);
    // Report after each page and yield, so the caller's progress text
    // ("Rendering page 12 of 60…") actually paints between pages instead
    // of the whole export looking frozen until `save()` at the end.
    onProgress?.(index + 1, pages.length);
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
  }
  // jsPDF's `save()` uses the same anchor download iOS Safari ignores, so
  // hand the blob to the share-or-download helper instead.
  const filename = `${notebookTitle.replace(/[^a-z0-9-_ ]/gi, "").trim() || "notebook"}.pdf`;
  return downloadOrShare(doc.output("blob"), filename);
}

export function downloadDataUrl(dataUrl: string, filename: string): Promise<DownloadResult> {
  return downloadDataUrlBlob(dataUrl, filename);
}

export function downloadText(
  text: string,
  filename: string,
  type = "application/json",
): Promise<DownloadResult> {
  return downloadOrShare(new Blob([text], { type }), filename);
}

export interface Bounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

export function elementBounds(element: NoteElement): Bounds {
  if (element.type === "stroke") {
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (let i = 0; i < element.points.length; i += 3) {
      const x = element.points[i];
      const y = element.points[i + 1];
      minX = Math.min(minX, x);
      minY = Math.min(minY, y);
      maxX = Math.max(maxX, x);
      maxY = Math.max(maxY, y);
    }
    return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
  }
  return {
    x: element.width < 0 ? element.x + element.width : element.x,
    y: element.height < 0 ? element.y + element.height : element.y,
    width: Math.abs(element.width),
    height: Math.abs(element.height),
  };
}

export function hitElement(element: NoteElement, x: number, y: number, tolerance = 10): boolean {
  if (element.type === "stroke") {
    for (let i = 0; i < element.points.length - 3; i += 3) {
      const x1 = element.points[i];
      const y1 = element.points[i + 1];
      const x2 = element.points[i + 3];
      const y2 = element.points[i + 4];
      if (distanceToSegment(x, y, x1, y1, x2, y2) <= tolerance + element.width / 2) return true;
    }
    return false;
  }
  const bounds = elementBounds(element);
  if (element.type === "shape" && (element.shape === "line" || element.shape === "arrow")) {
    return (
      distanceToSegment(
        x,
        y,
        element.x,
        element.y,
        element.x + element.width,
        element.y + element.height,
      ) <=
      tolerance + element.strokeWidth / 2
    );
  }
  return (
    x >= bounds.x - tolerance &&
    x <= bounds.x + bounds.width + tolerance &&
    y >= bounds.y - tolerance &&
    y <= bounds.y + bounds.height + tolerance
  );
}

function distanceToSegment(px: number, py: number, x1: number, y1: number, x2: number, y2: number) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  if (dx === 0 && dy === 0) return Math.hypot(px - x1, py - y1);
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

export function pointInPolygon(x: number, y: number, polygon: { x: number; y: number }[]) {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const xi = polygon[i].x;
    const yi = polygon[i].y;
    const xj = polygon[j].x;
    const yj = polygon[j].y;
    const intersect = yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi || 1e-9) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

export function moveElement(element: NoteElement, dx: number, dy: number): NoteElement {
  if (element.type === "stroke") {
    const points = [...element.points];
    for (let i = 0; i < points.length; i += 3) {
      points[i] += dx;
      points[i + 1] += dy;
    }
    return { ...element, points };
  }
  return { ...element, x: element.x + dx, y: element.y + dy };
}

/** Scale any selected object to a new rectangle, including every point in ink strokes. */
export function resizeElementToBounds(
  element: NoteElement,
  source: Bounds,
  target: Bounds,
): NoteElement {
  const scaleX = target.width / Math.max(1, source.width);
  const scaleY = target.height / Math.max(1, source.height);
  if (element.type === "stroke") {
    const points = [...element.points];
    for (let i = 0; i < points.length; i += 3) {
      points[i] = target.x + (points[i]! - source.x) * scaleX;
      points[i + 1] = target.y + (points[i + 1]! - source.y) * scaleY;
    }
    return { ...element, points };
  }
  if (element.type === "shape" && (element.shape === "line" || element.shape === "arrow")) {
    const mapX = (value: number) => target.x + (value - source.x) * scaleX;
    const mapY = (value: number) => target.y + (value - source.y) * scaleY;
    return {
      ...element,
      x: mapX(element.x),
      y: mapY(element.y),
      width: mapX(element.x + element.width) - mapX(element.x),
      height: mapY(element.y + element.height) - mapY(element.y),
    };
  }
  const bounds = elementBounds(element);
  return {
    ...element,
    x: target.x + (bounds.x - source.x) * scaleX,
    y: target.y + (bounds.y - source.y) * scaleY,
    width: bounds.width * scaleX,
    height: bounds.height * scaleY,
  };
}

export function cloneElement(element: NoteElement): NoteElement {
  const id = `el_${Math.random().toString(36).slice(2, 10)}_${Date.now().toString(36)}`;
  if (element.type === "stroke") return { ...element, id, points: [...element.points] };
  return { ...element, id };
}
