import {
  createInkId,
  isInkShape,
  isInkStroke,
  parseInkDocument,
  type InkItem,
} from "../../blocks/ink/ink-model";
import { shapeLabel } from "./pdf-shape-catalog";

export type PdfTool = "select" | "pen" | "highlighter" | "eraser" | "shape" | "note";
export type PdfMarkupKind = "highlight" | "underline" | "strike";
export type PdfMarkupColor = "yellow" | "green" | "blue" | "pink";
export type PdfSidebarFilter = "all" | "ink" | "markup" | "note";

export interface PdfRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface PdfMarkup {
  id: string;
  page: number;
  kind: PdfMarkupKind;
  color: PdfMarkupColor;
  rects: PdfRect[];
  text: string;
  createdAt: string;
  resolved: boolean;
}

export interface PdfNote {
  id: string;
  page: number;
  x: number;
  y: number;
  content: string;
  quote: string;
  createdAt: string;
  updatedAt: string;
  resolved: boolean;
}

export interface PdfPageAnnotations {
  items: InkItem[];
  markups: PdfMarkup[];
  notes: PdfNote[];
}

export type PdfAnnotationPages = Record<string, PdfPageAnnotations>;

export interface ParsedAnnotationDocument {
  pages: PdfAnnotationPages;
  sha256: string | null;
  updated: string | null;
}

export const PDF_MARKUP_COLORS: readonly PdfMarkupColor[] = [
  "yellow",
  "green",
  "blue",
  "pink",
];

export const PDF_MARKUP_LABEL: Record<PdfMarkupKind, string> = {
  highlight: "高亮",
  underline: "下划线",
  strike: "删除线",
};

export const PDF_MARKUP_STROKE: Record<PdfMarkupColor, string> = {
  yellow: "var(--ink-color-yellow)",
  green: "var(--ink-color-green)",
  blue: "var(--ink-color-blue)",
  pink: "var(--ink-color-purple)",
};

export const PDF_MARKUP_FILL: Record<PdfMarkupColor, string> = {
  yellow: "var(--hl-yellow-bg)",
  green: "var(--hl-green-bg)",
  blue: "var(--hl-blue-bg)",
  pink: "var(--hl-pink-bg)",
};

export const PDF_MARKUP_PEN: Record<PdfMarkupColor, string> = {
  yellow: "var(--hl-pen-yellow)",
  green: "var(--hl-pen-green)",
  blue: "var(--hl-pen-blue)",
  pink: "var(--hl-pen-pink)",
};

export const PDF_NOTE_COLOR = "var(--ink-color-orange)";

const EMPTY_PAGE_ITEMS = Object.freeze([]) as unknown as InkItem[];
const EMPTY_PAGE_MARKUPS = Object.freeze([]) as unknown as PdfMarkup[];
const EMPTY_PAGE_NOTES = Object.freeze([]) as unknown as PdfNote[];

/**
 * 所有没有批注的页面共用同一个空对象。页面列表每次渲染都会调用
 * `pageAnnotations`，如果这里返回新对象，会让每页的 memo 失效并触发
 * 全量重渲染。
 */
export const EMPTY_PAGE: PdfPageAnnotations = Object.freeze({
  items: EMPTY_PAGE_ITEMS,
  markups: EMPTY_PAGE_MARKUPS,
  notes: EMPTY_PAGE_NOTES,
});

export function emptyPage(): PdfPageAnnotations {
  return EMPTY_PAGE;
}

export function pageAnnotations(
  pages: PdfAnnotationPages,
  page: number,
): PdfPageAnnotations {
  return pages[String(page)] ?? emptyPage();
}

export function hasPageContent(page: PdfPageAnnotations): boolean {
  return page.items.length > 0 || page.markups.length > 0 || page.notes.length > 0;
}

export interface PdfAnnotationCounts {
  ink: number;
  markup: number;
  notes: number;
}

export function countAnnotations(pages: PdfAnnotationPages): PdfAnnotationCounts {
  let ink = 0;
  let markup = 0;
  let notes = 0;
  for (const page of Object.values(pages)) {
    ink += page.items.length;
    markup += page.markups.length;
    notes += page.notes.length;
  }
  return { ink, markup, notes };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function finite(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function clamped(value: unknown, fallback: number): number {
  const number = finite(value);
  if (number === null) {
    return fallback;
  }
  return Math.min(1, Math.max(0, number));
}

function finitePositive(value: unknown): number | null {
  const number = finite(value);
  return number !== null && number > 0 ? number : null;
}

function isoOrNow(value: unknown): string {
  return typeof value === "string" && value.trim().length > 0
    ? value
    : new Date().toISOString();
}

function parseMarkup(value: unknown, page: number): PdfMarkup | null {
  if (!isRecord(value)) {
    return null;
  }
  const kind =
    value.kind === "highlight" || value.kind === "underline" || value.kind === "strike"
      ? value.kind
      : null;
  if (!kind) {
    return null;
  }
  const rawRects = Array.isArray(value.rects) ? value.rects : [];
  const rects: PdfRect[] = [];
  for (const rawRect of rawRects) {
    if (!isRecord(rawRect)) {
      continue;
    }
    const x = finite(rawRect.x);
    const y = finite(rawRect.y);
    const w = finitePositive(rawRect.w);
    const h = finitePositive(rawRect.h);
    if (x === null || y === null || w === null || h === null) {
      continue;
    }
    rects.push({
      x: Math.min(1, Math.max(0, x)),
      y: Math.min(1, Math.max(0, y)),
      w: Math.min(1, w),
      h: Math.min(1, h),
    });
    if (rects.length >= 2000) {
      break;
    }
  }
  if (rects.length === 0) {
    return null;
  }
  const color =
    value.color === "green" || value.color === "blue" || value.color === "pink"
      ? value.color
      : "yellow";
  return {
    id: typeof value.id === "string" && value.id.length <= 120 ? value.id : createInkId("mk"),
    page,
    kind,
    color,
    rects,
    text: typeof value.text === "string" ? value.text.slice(0, 5000) : "",
    createdAt: isoOrNow(value.createdAt),
    resolved: value.resolved === true,
  };
}

function parseNote(value: unknown, page: number): PdfNote | null {
  if (!isRecord(value)) {
    return null;
  }
  const content = typeof value.content === "string" ? value.content.slice(0, 10_000) : "";
  if (content.trim().length === 0) {
    return null;
  }
  return {
    id: typeof value.id === "string" && value.id.length <= 120 ? value.id : createInkId("note"),
    page,
    x: clamped(value.x, 0.5),
    y: clamped(value.y, 0.5),
    content,
    quote: typeof value.quote === "string" ? value.quote.slice(0, 2000) : "",
    createdAt: isoOrNow(value.createdAt),
    updatedAt: isoOrNow(value.updatedAt ?? value.createdAt),
    resolved: value.resolved === true,
  };
}

function clampInkItems(items: InkItem[]): InkItem[] {
  return items.map((item) => {
    if (isInkStroke(item)) {
      return {
        ...item,
        points: item.points.map((point) => [
          Math.min(1, Math.max(0, point[0])),
          Math.min(1, Math.max(0, point[1])),
          Math.min(1, Math.max(0, point[2])),
        ]),
      };
    }
    return {
      ...item,
      x1: Math.min(1, Math.max(0, item.x1)),
      y1: Math.min(1, Math.max(0, item.y1)),
      x2: Math.min(1, Math.max(0, item.x2)),
      y2: Math.min(1, Math.max(0, item.y2)),
    };
  });
}

export function parseAnnotationDocument(value: unknown): ParsedAnnotationDocument {
  if (!isRecord(value)) {
    return { pages: {}, sha256: null, updated: null };
  }
  const rawPages = isRecord(value.pages) ? value.pages : {};
  const pages: PdfAnnotationPages = {};
  for (const [key, rawPage] of Object.entries(rawPages)) {
    const page = Number(key);
    if (!Number.isInteger(page) || page < 1 || page > 10_000 || !isRecord(rawPage)) {
      continue;
    }
    const items = clampInkItems(
      parseInkDocument({ items: Array.isArray(rawPage.items) ? rawPage.items : [] }),
    );
    const markups = (Array.isArray(rawPage.markups) ? rawPage.markups : [])
      .map((entry) => parseMarkup(entry, page))
      .filter((entry): entry is PdfMarkup => entry !== null);
    const notes = (Array.isArray(rawPage.notes) ? rawPage.notes : [])
      .map((entry) => parseNote(entry, page))
      .filter((entry): entry is PdfNote => entry !== null);
    if (items.length > 0 || markups.length > 0 || notes.length > 0) {
      pages[key] = { items, markups, notes };
    }
  }
  return {
    pages,
    sha256: typeof value.sha256 === "string" ? value.sha256 : null,
    updated: typeof value.updated === "string" ? value.updated : null,
  };
}

export function serializePages(
  pages: PdfAnnotationPages,
  sha256: string,
): Record<string, unknown> {
  const clean: Record<string, unknown> = {};
  for (const [key, page] of Object.entries(pages)) {
    if (!hasPageContent(page)) {
      continue;
    }
    clean[key] = {
      items: page.items,
      markups: page.markups,
      notes: page.notes,
    };
  }
  return {
    version: 1,
    kind: "pdf-annotations",
    sha256,
    pages: clean,
  };
}

export interface PdfSidebarEntry {
  id: string;
  page: number;
  kind: "ink" | "markup" | "note";
  title: string;
  text: string;
  createdAt: string;
  resolved: boolean;
  count: number;
  markupKind?: PdfMarkupKind;
  color?: PdfMarkupColor;
}

export function sidebarEntries(pages: PdfAnnotationPages): PdfSidebarEntry[] {
  const entries: PdfSidebarEntry[] = [];
  for (const [key, page] of Object.entries(pages)) {
    const pageNumber = Number(key);
    if (!Number.isInteger(pageNumber)) {
      continue;
    }
    if (page.items.length > 0) {
      const first = page.items[0];
      const shapeCount = page.items.filter((item) => isInkShape(item)).length;
      entries.push({
        id: "ink-" + key,
        page: pageNumber,
        kind: "ink",
        title: shapeCount > 0 ? "形状" : "手写",
        text:
          first && isInkShape(first)
            ? shapeLabel(first.shape) + (page.items.length > 1 ? " 等 " + page.items.length + " 个" : "")
            : "手写笔画",
        createdAt: "",
        resolved: false,
        count: page.items.length,
      });
    }
    for (const markup of page.markups) {
      entries.push({
        id: markup.id,
        page: markup.page,
        kind: "markup",
        title: PDF_MARKUP_LABEL[markup.kind],
        text: markup.text,
        createdAt: markup.createdAt,
        resolved: markup.resolved,
        count: 1,
        markupKind: markup.kind,
        color: markup.color,
      });
    }
    for (const note of page.notes) {
      entries.push({
        id: note.id,
        page: note.page,
        kind: "note",
        title: "便签",
        text: note.content,
        createdAt: note.createdAt,
        resolved: note.resolved,
        count: 1,
      });
    }
  }
  return entries.sort((left, right) => {
    if (left.page !== right.page) {
      return left.page - right.page;
    }
    return left.createdAt.localeCompare(right.createdAt);
  });
}

function formatDate(value: Date): string {
  return value.toISOString().slice(0, 10);
}

export function buildMarkdownSummary(
  title: string,
  sourceName: string,
  pageCount: number,
  pages: PdfAnnotationPages,
): string {
  const lines: string[] = [];
  lines.push("# " + title + " · 批注摘要", "");
  lines.push(
    "> 原文件：" +
      sourceName +
      " · 共 " +
      pageCount +
      " 页 · 导出于 " +
      formatDate(new Date()),
    "",
  );
  const entries = sidebarEntries(pages);
  if (entries.length === 0) {
    lines.push("_暂无批注。_");
    return lines.join("\n") + "\n";
  }
  let lastPage = -1;
  for (const entry of entries) {
    if (entry.page !== lastPage) {
      lastPage = entry.page;
      lines.push("", "## 第 " + entry.page + " 页", "");
    }
    if (entry.kind === "ink") {
      lines.push("- **" + entry.title + "**：" + entry.count + " 个");
    } else if (entry.kind === "note") {
      lines.push("- **便签**：" + entry.text.replace(/\n+/g, " "));
    } else {
      lines.push("- **" + entry.title + "**：" + entry.text.replace(/\n+/g, " "));
    }
  }
  return lines.join("\n") + "\n";
}

