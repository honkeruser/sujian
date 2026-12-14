import { unionBounds } from "../../blocks/ink/ink-geometry";
import type { InkItem } from "../../blocks/ink/ink-model";
import {
  sidebarEntries,
  type PdfAnnotationPages,
  type PdfMarkup,
  type PdfNote,
  type PdfPageAnnotations,
  type PdfSidebarEntry,
  type PdfSidebarFilter,
} from "./pdf-model";

/** 只有写了文字的批注才进入侧栏；纯高亮、纯划线、纯手写只留在页面上。 */
export function entryHasText(entry: PdfSidebarEntry): boolean {
  if (entry.kind === "ink") {
    return false;
  }
  return entry.text.trim().length > 0;
}

export function filterSidebarEntries(
  entries: readonly PdfSidebarEntry[],
  filter: PdfSidebarFilter,
  showPure: boolean,
): PdfSidebarEntry[] {
  return entries.filter(
    (entry) =>
      (showPure || entryHasText(entry)) &&
      (filter === "all" || entry.kind === filter),
  );
}

export interface PdfSidebarStats {
  total: number;
  withText: number;
  pure: number;
  ink: number;
  markup: number;
  notes: number;
  textMarkup: number;
  textNotes: number;
  pureMarkup: number;
}

export function sidebarStats(entries: readonly PdfSidebarEntry[]): PdfSidebarStats {
  let withText = 0;
  let ink = 0;
  let markup = 0;
  let notes = 0;
  let textMarkup = 0;
  let textNotes = 0;
  for (const entry of entries) {
    const hasText = entryHasText(entry);
    if (hasText) {
      withText += 1;
    }
    if (entry.kind === "ink") {
      ink += 1;
    } else if (entry.kind === "markup") {
      markup += 1;
      if (hasText) {
        textMarkup += 1;
      }
    } else {
      notes += 1;
      if (hasText) {
        textNotes += 1;
      }
    }
  }
  return {
    total: entries.length,
    withText,
    pure: entries.length - withText,
    ink,
    markup,
    notes,
    textMarkup,
    textNotes,
    pureMarkup: markup - textMarkup,
  };
}

/** 编号只由“当前是否显示纯标注”决定，不随筛选页签变化，保证卡片与页面角标一致。 */
export function annotationNumbers(
  entries: readonly PdfSidebarEntry[],
): Map<string, number> {
  const numbers = new Map<string, number>();
  entries.forEach((entry, index) => {
    numbers.set(entry.id, index + 1);
  });
  return numbers;
}

/** 导出与摘要只整理写了文字的批注；便签本身一定有文字。 */
export function exportTextEntries(pages: PdfAnnotationPages): PdfSidebarEntry[] {
  return sidebarEntries(pages).filter(entryHasText);
}

/** 高亮/划线取最后一段矩形作为页面锚点，定位到该段末尾。 */
export function markupAnchorPoint(
  markup: PdfMarkup,
): { x: number; y: number } | null {
  const rect = markup.rects[markup.rects.length - 1];
  return rect ? { x: rect.x + rect.w, y: rect.y + rect.h / 2 } : null;
}

export function markupAnchorY(markup: PdfMarkup): number {
  return markupAnchorPoint(markup)?.y ?? 0.5;
}

export function inkAnchorY(items: readonly InkItem[]): number {
  const bounds = unionBounds([...items]);
  return bounds ? (bounds.minY + bounds.maxY) / 2 : 0.5;
}

export function noteAnchorY(note: PdfNote): number {
  return note.y;
}

export function pageAnchorY(
  entry: PdfSidebarEntry,
  pages: PdfAnnotationPages,
): number {
  const page = pages[String(entry.page)];
  if (!page) {
    return 0.5;
  }
  if (entry.kind === "markup") {
    const markup = page.markups.find((item) => item.id === entry.id);
    return markup ? markupAnchorY(markup) : 0.5;
  }
  if (entry.kind === "note") {
    const note = page.notes.find((item) => item.id === entry.id);
    return note ? noteAnchorY(note) : 0.5;
  }
  return inkAnchorY(page.items);
}

/**
 * 页面右侧编号列的纵向排布：手写、高亮/划线、便签都参与排序，
 * 相邻编号至少错开 27px，避免重叠。
 */
export function pageBadgeTops(
  annotations: PdfPageAnnotations,
  numbers: ReadonlyMap<string, number>,
  pageNumber: number,
  pageHeight: number,
): Map<string, number> {
  const items: { id: string; y: number }[] = [];
  const inkId = "ink-" + pageNumber;
  if (annotations.items.length > 0 && numbers.get(inkId)) {
    items.push({ id: inkId, y: inkAnchorY(annotations.items) * pageHeight });
  }
  for (const markup of annotations.markups) {
    if (!numbers.get(markup.id)) {
      continue;
    }
    items.push({ id: markup.id, y: markupAnchorY(markup) * pageHeight });
  }
  // 便签同样需要页边序号，否则引线会退回页内图钉。
  for (const note of annotations.notes) {
    if (!numbers.get(note.id)) {
      continue;
    }
    items.push({ id: note.id, y: noteAnchorY(note) * pageHeight });
  }
  items.sort((left, right) => left.y - right.y);
  const tops = new Map<string, number>();
  let previous = -100;
  for (const item of items) {
    let top = Math.max(14, Math.min(pageHeight - 14, item.y));
    if (top < previous + 27) {
      top = previous + 27;
    }
    previous = top;
    tops.set(item.id, top);
  }
  return tops;
}
