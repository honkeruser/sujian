/**
 * 分页矢量 PDF 的纯计算逻辑。
 *
 * 这里不接触 DOM：正文块及其子块的坐标/高度由渲染层测量后传入，
 * 分页、断点选择和墨迹切片都在这个模块里完成，便于单测。
 */

import { itemBounds, translateItem } from "../../blocks/ink/ink-geometry";
import type { InkItem } from "../../blocks/ink/ink-model";

const CSS_PX_PER_MM = 96 / 25.4;

/**
 * A4 纸张与分页用的可打印区域。
 *
 * 纸张高度取 296.9mm 而不是 297mm，给浏览器打印引擎留 0.1mm 取整余量，
 * 避免固定高度的页面容器在打印时溢出到下一张空白纸。垂直内边距因此是
 * (296.9 - 260) / 2 = 18.45mm。
 */
export const PAGED_PAGE = {
  widthMm: 210,
  heightMm: 296.9,
  marginXMm: 16,
  marginYMm: 18.45,
  printableWidthMm: 178,
  printableHeightMm: 260,
  cssPxPerMm: CSS_PX_PER_MM,
} as const;

export const PAGED_LIMITS = {
  maxPages: 200,
} as const;

export interface PageMetrics {
  /** 参考坐标系到纸张坐标系的缩放比例。 */
  scale: number;
  /** 每页正文在参考坐标系下的可用高度。 */
  pageHeight: number;
  printableWidth: number;
  printableHeight: number;
  bodyWidth: number;
}

export interface PagedUnit {
  top: number;
  bottom: number;
}

export interface PagedBlock {
  top: number;
  bottom: number;
  /** 可拆分子块（表格行、列表项）；缺省表示整块不可拆。 */
  units?: PagedUnit[];
  /** 用于错误提示，例如“表格”。 */
  label?: string;
}

export interface PagedFragment {
  blockIndex: number;
  /** 子块切片，unitEnd 不包含。整块不可拆时是 0..1。 */
  unitStart: number;
  unitEnd: number;
  top: number;
  bottom: number;
}

export interface PagedPage {
  startY: number;
  endY: number;
  fragments: PagedFragment[];
}

export type PagedLayoutErrorCode = "oversized-block" | "too-many-pages";

export class PagedLayoutError extends Error {
  readonly code: PagedLayoutErrorCode;
  readonly blockIndex: number | null;
  readonly label: string | null;
  readonly height: number | null;
  readonly capacity: number | null;

  constructor(
    code: PagedLayoutErrorCode,
    message: string,
    options: {
      blockIndex?: number;
      label?: string;
      height?: number;
      capacity?: number;
    } = {},
  ) {
    super(message);
    this.name = "PagedLayoutError";
    this.code = code;
    this.blockIndex = options.blockIndex ?? null;
    this.label = options.label ?? null;
    this.height = options.height ?? null;
    this.capacity = options.capacity ?? null;
  }
}

export interface PagedLayoutOptions {
  /** 每页在参考坐标系中的正文高度（已除以缩放比例）。 */
  pageHeight: number;
  /** 首页标题占用的高度，只从第一页扣除。 */
  firstPageInset?: number;
  maxPages?: number;
}

interface FlatUnit {
  blockIndex: number;
  unitIndex: number;
  top: number;
  bottom: number;
}

function positive(value: number): boolean {
  return Number.isFinite(value) && value > 0;
}

/**
 * 把参考坐标系的正文宽度映射到 A4 可打印宽度。
 * 缩放比例上限是 1：较窄的正文不会被放大，避免字号偏离屏幕排版。
 */
export function pagedPageMetrics(bodyWidth: number): PageMetrics {
  if (!positive(bodyWidth)) {
    throw new PagedLayoutError("oversized-block", "正文宽度无效，无法生成分页 PDF。");
  }
  const printableWidth = PAGED_PAGE.printableWidthMm * CSS_PX_PER_MM;
  const printableHeight = PAGED_PAGE.printableHeightMm * CSS_PX_PER_MM;
  const scale = Math.min(1, printableWidth / bodyWidth);
  return {
    scale,
    pageHeight: printableHeight / scale,
    printableWidth,
    printableHeight,
    bodyWidth,
  };
}

function flattenUnits(blocks: readonly PagedBlock[]): FlatUnit[] {
  const units: FlatUnit[] = [];
  blocks.forEach((block, blockIndex) => {
    if (block.units && block.units.length > 0) {
      block.units.forEach((unit, unitIndex) => {
        if (unit.bottom - unit.top > 0.01) {
          units.push({ blockIndex, unitIndex, top: unit.top, bottom: unit.bottom });
        }
      });
      return;
    }
    if (block.bottom - block.top > 0.01) {
      units.push({ blockIndex, unitIndex: 0, top: block.top, bottom: block.bottom });
    }
  });
  units.sort((left, right) => left.top - right.top || left.bottom - right.bottom);
  return units;
}

function fragmentsInBand(
  blocks: readonly PagedBlock[],
  startY: number,
  endY: number,
): PagedFragment[] {
  const fragments: PagedFragment[] = [];
  blocks.forEach((block, blockIndex) => {
    if (block.units && block.units.length > 0) {
      let first = -1;
      let last = -1;
      block.units.forEach((unit, unitIndex) => {
        if (unit.bottom > startY + 0.01 && unit.top < endY - 0.01) {
          if (first < 0) {
            first = unitIndex;
          }
          last = unitIndex;
        }
      });
      if (first >= 0) {
        const firstUnit = block.units[first];
        const lastUnit = block.units[last];
        if (firstUnit && lastUnit) {
          fragments.push({
            blockIndex,
            unitStart: first,
            unitEnd: last + 1,
            top: firstUnit.top,
            bottom: lastUnit.bottom,
          });
        }
      }
      return;
    }
    if (block.bottom > startY + 0.01 && block.top < endY - 0.01) {
      fragments.push({
        blockIndex,
        unitStart: 0,
        unitEnd: 1,
        top: block.top,
        bottom: block.bottom,
      });
    }
  });
  fragments.sort(
    (left, right) => left.top - right.top || left.bottom - right.bottom,
  );
  if (fragments.some((fragment) => !Number.isFinite(fragment.top))) {
    throw new PagedLayoutError("oversized-block", "分页坐标无效，无法生成 PDF。");
  }
  return fragments;
}

function oversizedError(
  blockIndex: number,
  unit: FlatUnit,
  blocks: readonly PagedBlock[],
  capacity: number,
): PagedLayoutError {
  const label = blocks[blockIndex]?.label ?? "内容块";
  return new PagedLayoutError(
    "oversized-block",
    `${label}高度约 ${Math.round(unit.bottom - unit.top)}px，超过单页可用高度约 ${Math.round(capacity)}px。请改用图片型 PDF 导出，或拆分该内容块。`,
    {
      blockIndex,
      label,
      height: unit.bottom - unit.top,
      capacity,
    },
  );
}

/**
 * 把测量后的顶层块分配到显式页面。
 *
 * 断点只落在顶层块或可拆分子块（表格行、列表项）的顶部，因此不会把一行
 * 文字或一个表格行拦腰切断。页面区间首尾相接，页面之间没有内容的空白区也
 * 会保留下来，避免落在块间距里的手写墨迹丢失。
 */
export function paginateBlocks(
  blocks: readonly PagedBlock[],
  contentBottom: number,
  options: PagedLayoutOptions,
): PagedPage[] {
  const pageHeight = options.pageHeight;
  if (!positive(pageHeight)) {
    throw new PagedLayoutError("oversized-block", "页面高度无效，无法生成分页 PDF。");
  }
  const bottom = Math.max(0, Number.isFinite(contentBottom) ? contentBottom : 0);
  if (bottom <= 0) {
    return [{ startY: 0, endY: 0, fragments: [] }];
  }

  const firstInset = Math.max(0, options.firstPageInset ?? 0);
  const maxPages = Math.max(1, options.maxPages ?? PAGED_LIMITS.maxPages);
  const units = flattenUnits(blocks);
  const pages: PagedPage[] = [];
  let start = 0;

  while (pages.length < maxPages) {
    const capacity =
      pages.length === 0 ? Math.max(1, pageHeight - firstInset) : pageHeight;
    const target = start + capacity;

    if (target >= bottom - 0.01) {
      pages.push({
        startY: start,
        endY: bottom,
        fragments: fragmentsInBand(blocks, start, bottom),
      });
      return pages;
    }

    const firstUnit =
      units.find((unit) => unit.bottom > start + 0.01) ?? null;

    // 只有在整个块比一页还高，或首页剩余空间已经装不下它时，才允许在
    // 表格行/列表项之间切开。否则优先把整块移到下一页，避免普通表格
    // 被硬切在两页之间。
    const canSplit = (blockIndex: number): boolean => {
      const block = blocks[blockIndex];
      if (!block || !block.units || block.units.length === 0) {
        return false;
      }
      const height = block.bottom - block.top;
      return (
        height > pageHeight + 0.01 ||
        (block.top <= start + 0.01 && height > capacity + 0.01)
      );
    };

    let cut: number | null = null;
    for (let blockIndex = 0; blockIndex < blocks.length; blockIndex += 1) {
      const block = blocks[blockIndex];
      if (!block || block.bottom <= start + 0.01) {
        continue;
      }
      const candidates = [block.top, block.bottom];
      if (canSplit(blockIndex) && block.units) {
        for (const unit of block.units) {
          candidates.push(unit.top);
        }
      }
      for (const candidate of candidates) {
        if (candidate <= start + 0.01 || candidate > target + 0.01) {
          continue;
        }
        if (cut === null || candidate > cut) {
          cut = candidate;
        }
      }
    }

    if (firstUnit && firstUnit.bottom - firstUnit.top > pageHeight + 0.01) {
      throw oversizedError(firstUnit.blockIndex, firstUnit, blocks, pageHeight);
    }
    if (
      firstUnit &&
      firstUnit.top <= start + 0.01 &&
      firstUnit.bottom - start > capacity + 0.01
    ) {
      const block = blocks[firstUnit.blockIndex];
      const splittable = Boolean(block?.units && block.units.length > 0);
      if (!splittable || firstUnit.bottom - firstUnit.top > pageHeight + 0.01) {
        throw oversizedError(firstUnit.blockIndex, firstUnit, blocks, capacity);
      }
    }

    if (cut === null || cut <= start + 0.01) {
      // 当前页区间里没有子块边界：要么是只有墨迹的空白区，要么是一个无法
      // 放下的块。前者按目标高度推进，后者已经在上面明确报错。
      cut = Math.min(target, bottom);
    }

    const end = Math.min(cut, bottom);
    pages.push({
      startY: start,
      endY: end,
      fragments: fragmentsInBand(blocks, start, end),
    });
    start = end;
    if (start >= bottom - 0.01) {
      return pages;
    }
  }

  throw new PagedLayoutError(
    "too-many-pages",
    `内容超过 ${maxPages} 页，已停止分页。请拆分页面后重试。`,
  );
}

/** 页面没有任何分页内容；仅含手写的页面不算空白。 */
export function isPageBlank(page: PagedPage): boolean {
  return page.fragments.every(
    (fragment) => fragment.bottom - fragment.top <= 0.5,
  );
}

/**
 * 选出与 [startY, endY) 相交的墨迹。
 * 安全边距按整笔宽度计算，避免笔迹边缘在裁切线上被削掉。
 */
export function inkItemsInBand(
  items: readonly InkItem[],
  startY: number,
  endY: number,
  safety = 4,
): InkItem[] {
  if (!(endY > startY)) {
    return [];
  }
  return items.filter((item) => {
    const bounds = itemBounds(item);
    if (!bounds) {
      return false;
    }
    const size = Number.isFinite(item.size) ? Math.max(0, item.size) : 0;
    // 笔画轮廓可能超出采样点包围盒；箭头头部最远约为笔宽的 3.6 倍。
    const pad = size * 4 + Math.max(0, safety);
    return bounds.maxY + pad > startY + 0.01 && bounds.minY - pad < endY - 0.01;
  });
}

/** 把整页墨迹平移到页面坐标系（页面顶部为 0）。 */
export function translateInkForBand(
  items: readonly InkItem[],
  startY: number,
): InkItem[] {
  if (!Number.isFinite(startY) || startY === 0) {
    return [...items];
  }
  return items.map((item) => translateItem(item, 0, -startY));
}

export function inkItemsForPage(
  items: readonly InkItem[],
  page: PagedPage,
  safety = 4,
): InkItem[] {
  return translateInkForBand(
    inkItemsInBand(items, page.startY, page.endY, safety),
    page.startY,
  );
}

/** 参考坐标系下的样式数值（CSS 像素）转成窗口内容可用的字符串。 */
export function cssPx(value: number): string {
  const rounded = Math.round(value * 100) / 100;
  return String(Number.isFinite(rounded) ? rounded : 0) + "px";
}
