import {
  BlendMode,
  LineCapStyle,
  PDFDocument,
  StandardFonts,
  rgb,
  type PDFFont,
  type PDFPage,
  type RGB,
} from "pdf-lib";
import { isInkShape, isInkStroke, type InkItem } from "../../blocks/ink/ink-model";
import {
  exportTextEntries,
  markupAnchorY,
} from "../pdf/pdf-annotation-view";
import type {
  PdfAnnotationPages,
  PdfMarkup,
  PdfMarkupColor,
  PdfPageAnnotations,
  PdfSidebarEntry,
} from "../pdf/pdf-model";

export type PdfExportMode = "original" | "combined" | "notes";
export type PdfExportRange = "all" | "current";

export interface PdfExportOptions {
  sourceBytes: Uint8Array;
  pages: PdfAnnotationPages;
  pageCount: number;
  activePage: number;
  title: string;
  sourceName: string;
  mode: PdfExportMode;
  range: PdfExportRange;
  margin: boolean;
  summary: boolean;
}

export class PdfExportError extends Error {
  constructor(
    public readonly code: "empty" | "encrypted" | "invalid",
    message: string,
  ) {
    super(message);
    this.name = "PdfExportError";
  }
}

const MARKUP_INK: Record<PdfMarkupColor, string> = {
  yellow: "#b8891f",
  green: "#4a7d5a",
  blue: "#3b6ea5",
  pink: "#7a5bb0",
};

const MARKUP_FILL: Record<PdfMarkupColor, string> = {
  yellow: "#f6e9b9",
  green: "#dcebdd",
  blue: "#dbe7f3",
  pink: "#eeddf0",
};

const INK_HEX: Record<string, string> = {
  ink: "#2b2925",
  red: "#b04a46",
  orange: "#c07a2c",
  yellow: "#b8891f",
  green: "#4a7d5a",
  blue: "#3b6ea5",
  purple: "#7a5bb0",
  gray: "#8c8981",
};
const DEFAULT_INK = "#2b2925";
const GRAY_INK = "#8c8981";

const A4_WIDTH = 595;
const A4_HEIGHT = 842;
const GUTTER_RATIO = 0.3;

interface GutterCardLayout {
  entry: PdfSidebarEntry;
  top: number;
  height: number;
}

export function safeFileBase(title: string): string {
  const trimmed = (title || "PDF 批注").trim();
  return (
    trimmed
      .replace(/[\\/:*?"<>|]+/g, "_")
      .replace(/\s+/g, " ")
      .slice(0, 96)
      .trim() || "PDF 批注"
  );
}

export function exportFileName(title: string, mode: PdfExportMode): string {
  const base = safeFileBase(title);
  if (mode === "original") {
    return base + "-原版.pdf";
  }
  if (mode === "combined") {
    return base + "-批注版.pdf";
  }
  return base + "-批注摘要.pdf";
}

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunk = 0x8000;
  for (let index = 0; index < bytes.length; index += chunk) {
    binary += String.fromCharCode(...bytes.subarray(index, index + chunk));
  }
  return btoa(binary);
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function hexToRgb(hex: string): RGB {
  const value = hex.replace("#", "");
  const full =
    value.length === 3
      ? value
          .split("")
          .map((part) => part + part)
          .join("")
      : value;
  const number = Number.parseInt(full.slice(0, 6), 16);
  if (!Number.isFinite(number)) {
    return rgb(0.2, 0.19, 0.17);
  }
  return rgb(
    ((number >> 16) & 255) / 255,
    ((number >> 8) & 255) / 255,
    (number & 255) / 255,
  );
}

function selectedIndexes(
  pageCount: number,
  range: PdfExportRange,
  activePage: number,
): number[] {
  if (pageCount <= 0) {
    return [];
  }
  if (range === "current") {
    return [clamp(activePage, 1, pageCount) - 1];
  }
  return Array.from({ length: pageCount }, (_, index) => index);
}

function dataUrlToBytes(dataUrl: string): Uint8Array {
  const base64 = dataUrl.slice(dataUrl.indexOf(",") + 1);
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes;
}

function canvasToBytes(canvas: HTMLCanvasElement): Uint8Array {
  return dataUrlToBytes(canvas.toDataURL("image/png"));
}

function drawMarkups(
  page: PDFPage,
  markups: PdfMarkup[],
  width: number,
  height: number,
): void {
  for (const markup of markups) {
    const ink = hexToRgb(MARKUP_INK[markup.color]);
    for (const rect of markup.rects) {
      const x = rect.x * width;
      const y = height - (rect.y + rect.h) * height;
      const w = rect.w * width;
      const h = rect.h * height;
      if (markup.kind === "highlight") {
        page.drawRectangle({
          x,
          y,
          width: w,
          height: h,
          color: hexToRgb(MARKUP_FILL[markup.color]),
          opacity: 0.55,
          blendMode: BlendMode.Multiply,
        });
      } else if (markup.kind === "underline") {
        page.drawLine({
          start: { x, y },
          end: { x: x + w, y },
          thickness: 1.5,
          color: ink,
          opacity: 0.92,
        });
      } else {
        const middle = y + h / 2;
        page.drawLine({
          start: { x, y: middle },
          end: { x: x + w, y: middle },
          thickness: 1.2,
          color: ink,
          opacity: 0.92,
        });
      }
    }
  }
}

function drawArrowHead(
  page: PDFPage,
  start: { x: number; y: number },
  end: { x: number; y: number },
  size: number,
  color: RGB,
  opacity: number,
): void {
  const angle = Math.atan2(end.y - start.y, end.x - start.x);
  const length = Math.max(5, size * 3.6);
  for (const offset of [0.48, -0.48]) {
    page.drawLine({
      start: end,
      end: {
        x: end.x - Math.cos(angle + offset) * length,
        y: end.y - Math.sin(angle + offset) * length,
      },
      thickness: Math.max(0.8, size * 0.9),
      color,
      opacity,
      lineCap: LineCapStyle.Round,
    });
  }
}

function drawInk(page: PDFPage, items: InkItem[], width: number, height: number): void {
  for (const item of items) {
    const color = hexToRgb(INK_HEX[item.color] ?? DEFAULT_INK);
    const size = Math.max(0.6, (item.size / 1000) * width);
    if (isInkStroke(item)) {
      const highlighter = item.tool === "highlighter";
      const opacity = highlighter ? 0.32 : 0.95;
      const blendMode = highlighter ? BlendMode.Multiply : BlendMode.Normal;
      const points = item.points;
      if (points.length === 0) {
        continue;
      }
      if (points.length === 1) {
        const point = points[0];
        if (!point) {
          continue;
        }
        page.drawCircle({
          x: point[0] * width,
          y: height - point[1] * height,
          size: Math.max(0.7, size * 0.45),
          color,
          opacity,
          blendMode,
        });
        continue;
      }
      const path = points
        .map((point, index) => {
          const command = index === 0 ? "M" : "L";
          return command + " " + point[0] * width + " " + (height - point[1] * height);
        })
        .join(" ");
      page.drawSvgPath(path, {
        borderColor: color,
        borderWidth: size,
        borderOpacity: opacity,
        borderLineCap: LineCapStyle.Round,
        blendMode,
      });
      continue;
    }
    if (!isInkShape(item)) {
      continue;
    }
    const start = { x: item.x1 * width, y: height - item.y1 * height };
    const end = { x: item.x2 * width, y: height - item.y2 * height };
    const opacity = 0.95;
    if (item.shape === "line" || item.shape === "arrow") {
      page.drawLine({
        start,
        end,
        thickness: size,
        color,
        opacity,
        lineCap: LineCapStyle.Round,
      });
      if (item.shape === "arrow") {
        drawArrowHead(page, start, end, size, color, opacity);
      }
      continue;
    }
    if (item.shape === "rect") {
      page.drawRectangle({
        x: Math.min(start.x, end.x),
        y: Math.min(start.y, end.y),
        width: Math.abs(end.x - start.x),
        height: Math.abs(end.y - start.y),
        borderColor: color,
        borderWidth: size,
        borderOpacity: opacity,
      });
      continue;
    }
    page.drawEllipse({
      x: (start.x + end.x) / 2,
      y: (start.y + end.y) / 2,
      xScale: Math.abs(end.x - start.x) / 2,
      yScale: Math.abs(end.y - start.y) / 2,
      borderColor: color,
      borderWidth: size,
      borderOpacity: opacity,
    });
  }
}

function layoutGutterCards(
  entries: PdfSidebarEntry[],
  height: number,
): GutterCardLayout[] {
  const padding = 16;
  const cardHeight = 88;
  const gap = 10;
  const cards: GutterCardLayout[] = [];
  for (let index = 0; index < entries.length; index += 1) {
    const top = padding + index * (cardHeight + gap);
    if (top + cardHeight > height - padding) {
      break;
    }
    cards.push({ entry: entries[index] as PdfSidebarEntry, top, height: cardHeight });
  }
  return cards;
}

function wrapText(
  context: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number,
): string[] {
  const normalized = text.replace(/\s+/g, " ").trim();
  if (!normalized) {
    return [];
  }
  const lines: string[] = [];
  let current = "";
  for (const char of normalized) {
    const next = current + char;
    if (context.measureText(next).width > maxWidth && current) {
      lines.push(current);
      current = char;
      if (lines.length >= maxLines) {
        break;
      }
    } else {
      current = next;
    }
  }
  if (lines.length < maxLines && current) {
    lines.push(current);
  }
  if (lines.length === maxLines && normalized.length > lines.join("").length) {
    const last = lines[lines.length - 1] ?? "";
    lines[lines.length - 1] = last.slice(0, Math.max(0, last.length - 1)) + "…";
  }
  return lines;
}

function drawGutterImage(
  layouts: GutterCardLayout[],
  width: number,
  height: number,
  numberById: Map<string, number>,
): Uint8Array {
  const scale = 2;
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const context = canvas.getContext("2d");
  if (!context) {
    throw new PdfExportError("invalid", "canvas unavailable");
  }
  context.scale(scale, scale);
  context.fillStyle = "#fbf8f2";
  context.fillRect(0, 0, width, height);
  context.strokeStyle = "#e8ded1";
  context.lineWidth = 1;
  context.beginPath();
  context.moveTo(0.5, 0);
  context.lineTo(0.5, height);
  context.stroke();

  const fontFamily = "'Microsoft YaHei UI', 'PingFang SC', 'Segoe UI', sans-serif";
  for (const card of layouts) {
    const entry = card.entry;
    const color =
      entry.kind === "note"
        ? MARKUP_INK.yellow
        : entry.kind === "markup" && entry.color
          ? MARKUP_INK[entry.color]
          : GRAY_INK;
    context.save();
    context.globalAlpha = entry.resolved ? 0.55 : 1;
    context.fillStyle = "#ffffff";
    context.fillRect(10, card.top, width - 20, card.height);
    context.strokeStyle = "#e3d9cc";
    context.lineWidth = 1;
    context.strokeRect(10.5, card.top + 0.5, width - 21, card.height - 1);
    context.fillStyle = color;
    context.fillRect(10, card.top, 3, card.height);

    const number = numberById.get(entry.id) ?? 0;
    context.beginPath();
    context.fillStyle = color;
    context.arc(29, card.top + 20, 9, 0, Math.PI * 2);
    context.fill();
    context.fillStyle = "#ffffff";
    context.font = "700 9px " + fontFamily;
    context.textAlign = "center";
    context.textBaseline = "middle";
    context.fillText(String(number), 29, card.top + 20);

    context.textAlign = "left";
    context.textBaseline = "alphabetic";
    context.fillStyle = "#5f5850";
    context.font = "600 9px " + fontFamily;
    context.fillText(
      entry.kind === "note" ? "便签" : entry.title,
      44,
      card.top + 18,
    );
    context.fillStyle = "#9a9288";
    context.font = "9px " + fontFamily;
    context.textAlign = "right";
    context.fillText("P" + entry.page, width - 16, card.top + 18);
    context.textAlign = "left";
    context.fillStyle = entry.kind === "ink" ? "#8c8981" : "#3b342c";
    context.font = "10.5px " + fontFamily;
    const text =
      entry.kind === "ink"
        ? "手写 " + entry.count + " 笔"
        : entry.text || "（未写文字）";
    const lines = wrapText(context, text, width - 58, 3);
    lines.forEach((line, index) => {
      context.fillText(line, 16, card.top + 36 + index * 13);
    });
    context.restore();
  }
  return canvasToBytes(canvas);
}

function drawSummaryHeader(
  context: CanvasRenderingContext2D,
  title: string,
  sourceName: string,
  pageCount: number,
  count: number,
  width: number,
): void {
  const fontFamily = "'Microsoft YaHei UI', 'PingFang SC', 'Segoe UI', sans-serif";
  context.fillStyle = "#fbf8f2";
  context.fillRect(0, 0, width, A4_HEIGHT);
  context.fillStyle = "#2f2a24";
  context.font = "600 20px 'Songti SC', 'SimSun', Georgia, serif";
  context.fillText(title + " · 批注摘要", 48, 58);
  context.fillStyle = "#8c857b";
  context.font = "10px " + fontFamily;
  context.fillText(
    "原文件：" + sourceName + " · 共 " + pageCount + " 页 · " + count + " 条文字批注",
    48,
    78,
  );
  context.strokeStyle = "#e3d9cc";
  context.lineWidth = 1;
  context.beginPath();
  context.moveTo(48, 92);
  context.lineTo(width - 48, 92);
  context.stroke();
}

function drawSummaryCard(
  context: CanvasRenderingContext2D,
  entry: PdfSidebarEntry,
  number: number,
  top: number,
  width: number,
): void {
  const fontFamily = "'Microsoft YaHei UI', 'PingFang SC', 'Segoe UI', sans-serif";
  const color =
    entry.kind === "note"
      ? MARKUP_INK.yellow
      : entry.kind === "markup" && entry.color
        ? MARKUP_INK[entry.color]
        : GRAY_INK;
  context.save();
  context.globalAlpha = entry.resolved ? 0.55 : 1;
  context.fillStyle = "#ffffff";
  context.fillRect(48, top, width - 96, 64);
  context.strokeStyle = "#e3d9cc";
  context.lineWidth = 1;
  context.strokeRect(48.5, top + 0.5, width - 97, 63);
  context.fillStyle = color;
  context.fillRect(48, top, 3, 64);
  context.beginPath();
  context.fillStyle = color;
  context.arc(68, top + 20, 10, 0, Math.PI * 2);
  context.fill();
  context.fillStyle = "#ffffff";
  context.font = "700 10px " + fontFamily;
  context.textAlign = "center";
  context.textBaseline = "middle";
  context.fillText(String(number), 68, top + 20);
  context.textAlign = "left";
  context.textBaseline = "alphabetic";
  context.fillStyle = "#3b342c";
  context.font = "600 10px " + fontFamily;
  context.fillText(entry.kind === "note" ? "便签" : entry.title, 86, top + 18);
  context.fillStyle = "#9a9288";
  context.font = "9px " + fontFamily;
  context.textAlign = "right";
  context.fillText("第 " + entry.page + " 页", width - 62, top + 18);
  context.textAlign = "left";
  context.fillStyle = "#3b342c";
  context.font = "11px " + fontFamily;
  const lines = wrapText(context, entry.text, width - 148, 2);
  lines.forEach((line, index) => {
    context.fillText(line, 86, top + 36 + index * 14);
  });
  context.restore();
}

function renderSummaryImages(
  entries: PdfSidebarEntry[],
  title: string,
  sourceName: string,
  pageCount: number,
  numberById: Map<string, number>,
): Uint8Array[] {
  const scale = 2;
  const pages: Uint8Array[] = [];
  let canvas = document.createElement("canvas");
  canvas.width = A4_WIDTH * scale;
  canvas.height = A4_HEIGHT * scale;
  let context = canvas.getContext("2d");
  if (!context) {
    throw new PdfExportError("invalid", "canvas unavailable");
  }
  context.scale(scale, scale);
  drawSummaryHeader(context, title, sourceName, pageCount, entries.length, A4_WIDTH);
  let y = 110;

  for (const entry of entries) {
    if (y + 64 > A4_HEIGHT - 44) {
      pages.push(canvasToBytes(canvas));
      canvas = document.createElement("canvas");
      canvas.width = A4_WIDTH * scale;
      canvas.height = A4_HEIGHT * scale;
      const next = canvas.getContext("2d");
      if (!next) {
        throw new PdfExportError("invalid", "canvas unavailable");
      }
      context = next;
      context.scale(scale, scale);
      context.fillStyle = "#fbf8f2";
      context.fillRect(0, 0, A4_WIDTH, A4_HEIGHT);
      y = 56;
    }
    drawSummaryCard(
      context,
      entry,
      numberById.get(entry.id) ?? 0,
      y,
      A4_WIDTH,
    );
    y += 76;
  }
  pages.push(canvasToBytes(canvas));
  return pages;
}

function drawMarkers(
  page: PDFPage,
  entries: PdfSidebarEntry[],
  pageData: PdfPageAnnotations | undefined,
  width: number,
  height: number,
  font: PDFFont,
  numberById: Map<string, number>,
  layouts: GutterCardLayout[],
  margin: boolean,
): void {
  const layoutById = new Map(layouts.map((card) => [card.entry.id, card]));
  for (const entry of entries) {
    const number = numberById.get(entry.id);
    if (!number) {
      continue;
    }
    const markup =
      entry.kind === "markup"
        ? pageData?.markups.find((item) => item.id === entry.id)
        : undefined;
    const note =
      entry.kind === "note"
        ? pageData?.notes.find((item) => item.id === entry.id)
        : undefined;
    if (!markup && !note) {
      continue;
    }
    const anchor = markup ? markupAnchorY(markup) : note ? note.y : 0.5;
    const x = note ? clamp(note.x * width, 12, width - 12) : width - 14;
    const y = height - anchor * height;
    const color =
      markup ? MARKUP_INK[markup.color] : note ? MARKUP_INK.yellow : GRAY_INK;
    const fill = markup ? MARKUP_FILL[markup.color] : "#f6e9b9";
    page.drawCircle({
      x,
      y,
      size: 7,
      color: hexToRgb(fill),
      borderColor: hexToRgb(color),
      borderWidth: 1,
    });
    const label = String(number);
    page.drawText(label, {
      x: x - font.widthOfTextAtSize(label, 7) / 2,
      y: y - 2.4,
      size: 7,
      font,
      color: rgb(0.2, 0.19, 0.17),
    });
    if (margin) {
      const card = layoutById.get(entry.id);
      if (card) {
        page.drawLine({
          start: { x: x + 7, y },
          end: { x: width + 10 + 28, y: height - (card.top + 20) },
          thickness: 0.8,
          color: hexToRgb(color),
          opacity: 0.5,
        });
      }
    }
  }
}

async function originalPdf(options: PdfExportOptions): Promise<Uint8Array> {
  if (options.range === "all") {
    return options.sourceBytes;
  }
  const document = await PDFDocument.load(options.sourceBytes, {
    updateMetadata: false,
  });
  const keep = clamp(options.activePage, 1, document.getPageCount()) - 1;
  for (let index = document.getPageCount() - 1; index >= 0; index -= 1) {
    if (index !== keep) {
      document.removePage(index);
    }
  }
  return document.save();
}

async function notesPdf(options: PdfExportOptions): Promise<Uint8Array> {
  const pageLimit = Math.max(1, options.pageCount);
  const activePage = clamp(options.activePage, 1, pageLimit);
  const entries = exportTextEntries(options.pages).filter(
    (entry) => options.range === "all" || entry.page === activePage,
  );
  if (entries.length === 0) {
    throw new PdfExportError("empty", "no text annotations");
  }
  const numberById = new Map(entries.map((entry, index) => [entry.id, index + 1]));
  const images = renderSummaryImages(
    entries,
    options.title,
    options.sourceName,
    options.pageCount,
    numberById,
  );
  const document = await PDFDocument.create();
  for (const image of images) {
    const png = await document.embedPng(image);
    const page = document.addPage([A4_WIDTH, A4_HEIGHT]);
    page.drawImage(png, { x: 0, y: 0, width: A4_WIDTH, height: A4_HEIGHT });
  }
  document.setTitle(options.title + " · 批注摘要");
  document.setCreator("素笺");
  document.setProducer("素笺");
  return document.save();
}

async function combinedPdf(options: PdfExportOptions): Promise<Uint8Array> {
  const document = await PDFDocument.load(options.sourceBytes, {
    updateMetadata: false,
  });
  const originalPageCount = document.getPageCount();
  if (originalPageCount === 0) {
    throw new PdfExportError("invalid", "empty pdf");
  }
  const selected = selectedIndexes(
    originalPageCount,
    options.range,
    options.activePage,
  );
  for (let index = originalPageCount - 1; index >= 0; index -= 1) {
    if (!selected.includes(index)) {
      document.removePage(index);
    }
  }
  const textEntries = exportTextEntries(options.pages).filter((entry) =>
    selected.includes(entry.page - 1),
  );
  const numberById = new Map(
    textEntries.map((entry, index) => [entry.id, index + 1]),
  );
  const font = await document.embedFont(StandardFonts.HelveticaBold);
  const remaining = document.getPageCount();
  for (let newIndex = 0; newIndex < remaining; newIndex += 1) {
    const originalIndex =
      options.range === "current" ? (selected[0] ?? 0) : newIndex;
    const page = document.getPage(remaining === 1 ? 0 : newIndex);
    const width = page.getWidth();
    const height = page.getHeight();
    const pageData = options.pages[String(originalIndex + 1)];
    const pageEntries = textEntries.filter(
      (entry) => entry.page === originalIndex + 1,
    );
    drawMarkups(page, pageData?.markups ?? [], width, height);
    drawInk(page, pageData?.items ?? [], width, height);
    if (options.margin) {
      const gutterWidth = width * GUTTER_RATIO;
      const imageWidth = Math.max(40, gutterWidth - 10);
      const layouts = layoutGutterCards(pageEntries, height);
      page.setSize(width * (1 + GUTTER_RATIO), height);
      const image = drawGutterImage(
        layouts,
        imageWidth,
        height,
        numberById,
      );
      const png = await document.embedPng(image);
      page.drawImage(png, {
        x: width + 10,
        y: 0,
        width: imageWidth,
        height,
      });
      page.drawLine({
        start: { x: width + 8, y: 0 },
        end: { x: width + 8, y: height },
        thickness: 0.8,
        color: hexToRgb("#e3d9cc"),
      });
      drawMarkers(
        page,
        pageEntries,
        pageData,
        width,
        height,
        font,
        numberById,
        layouts,
        true,
      );
    } else {
      drawMarkers(
        page,
        pageEntries,
        pageData,
        width,
        height,
        font,
        numberById,
        [],
        false,
      );
    }
  }
  if (options.summary && textEntries.length > 0) {
    const images = renderSummaryImages(
      textEntries,
      options.title,
      options.sourceName,
      options.pageCount,
      numberById,
    );
    for (const image of images) {
      const png = await document.embedPng(image);
      const page = document.addPage([A4_WIDTH, A4_HEIGHT]);
      page.drawImage(png, { x: 0, y: 0, width: A4_WIDTH, height: A4_HEIGHT });
    }
  }
  document.setTitle(options.title + " · 批注版");
  document.setCreator("素笺");
  document.setProducer("素笺");
  return document.save();
}

export async function buildPdfExport(options: PdfExportOptions): Promise<Uint8Array> {
  try {
    if (options.mode === "original") {
      return await originalPdf(options);
    }
    if (options.mode === "notes") {
      return await notesPdf(options);
    }
    return await combinedPdf(options);
  } catch (error) {
    if (error instanceof PdfExportError) {
      throw error;
    }
    const name = (error as { name?: string } | null)?.name ?? "";
    const message = (error as Error | null)?.message ?? "";
    if (/encrypted/i.test(name) || /encrypted/i.test(message)) {
      throw new PdfExportError("encrypted", message);
    }
    throw new PdfExportError("invalid", message || "pdf export failed");
  }
}
