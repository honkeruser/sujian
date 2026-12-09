/**
 * 图片型导出（PNG / PDF）的纯计算逻辑。
 *
 * 这里不接触 DOM 或 Canvas：只负责像素密度保护、A4 切片高度
 * 以及把切口吸附到近似空白行，便于单测。
 */

export interface VerticalBand {
  top: number;
  bottom: number;
}

export interface SliceRange {
  top: number;
  height: number;
}

export interface RasterPlan {
  width: number;
  height: number;
  scale: number;
}

export interface RasterSizeOptions {
  maxScale?: number;
  maxEdge?: number;
  maxPixels?: number;
}

export type ExportLayoutErrorCode = "too-large" | "too-many-pages";

export class ExportLayoutError extends Error {
  readonly code: ExportLayoutErrorCode;

  constructor(code: ExportLayoutErrorCode, message: string) {
    super(message);
    this.name = "ExportLayoutError";
    this.code = code;
  }
}

/** A4 纵向，边距与打印 CSS 保持一致。 */
export const A4_PAGE = {
  widthMm: 210,
  heightMm: 297,
  marginXMm: 16,
  marginYMm: 18,
  printableWidthMm: 178,
  printableHeightMm: 261,
  /** 实际页面容器高度，略小于可打印区域，避免取整后多出一张空白页。 */
  safeHeightMm: 260,
} as const;

export const PDF_SLICE_LIMITS = {
  maxSlices: 60,
  snapRatio: 0.1,
  minSliceRatio: 0.35,
} as const;

const DEFAULT_MAX_SCALE = 2;
const DEFAULT_MAX_EDGE = 16000;
const DEFAULT_MAX_PIXELS = 24_000_000;

function positive(value: number): boolean {
  return Number.isFinite(value) && value > 0;
}

/**
 * 在 2 倍像素密度与画布上限之间取一个安全比例。
 * 页面过长时降低比例；低于 1 倍仍放不下则明确失败，不做静默截断。
 */
export function planRasterSize(
  cssWidth: number,
  cssHeight: number,
  options: RasterSizeOptions = {},
): RasterPlan {
  if (!positive(cssWidth) || !positive(cssHeight)) {
    throw new ExportLayoutError("too-large", "页面尺寸无效，无法生成图片。");
  }
  const maxScale = options.maxScale ?? DEFAULT_MAX_SCALE;
  const maxEdge = options.maxEdge ?? DEFAULT_MAX_EDGE;
  const maxPixels = options.maxPixels ?? DEFAULT_MAX_PIXELS;
  const scaleByEdge = maxEdge / Math.max(cssWidth, cssHeight);
  const scaleByPixels = Math.sqrt(maxPixels / (cssWidth * cssHeight));
  let scale = Math.floor(Math.min(maxScale, scaleByEdge, scaleByPixels) * 100) / 100;
  if (scale < 1) {
    throw new ExportLayoutError(
      "too-large",
      "页面过长，超出图片导出的安全尺寸，请拆分页面后重试。",
    );
  }
  let width = Math.max(1, Math.round(cssWidth * scale));
  let height = Math.max(1, Math.round(cssHeight * scale));
  while (width > maxEdge || height > maxEdge || width * height > maxPixels) {
    scale = Math.floor((scale - 0.01) * 100) / 100;
    if (scale < 1) {
      throw new ExportLayoutError(
        "too-large",
        "页面过长，超出图片导出的安全尺寸，请拆分页面后重试。",
      );
    }
    width = Math.max(1, Math.round(cssWidth * scale));
    height = Math.max(1, Math.round(cssHeight * scale));
  }
  return { width, height, scale };
}

/** 让整页图片宽度铺满 A4 可打印宽度时，一页对应的 CSS 像素高度。 */
export function pdfPageHeightForWidth(cssWidth: number): number {
  if (!positive(cssWidth)) {
    return 0;
  }
  return (A4_PAGE.safeHeightMm * cssWidth) / A4_PAGE.printableWidthMm;
}

/** 合并重叠或相邻的垂直区间，便于判断某一行是否还有内容。 */
export function mergeBands(bands: readonly VerticalBand[]): VerticalBand[] {
  const sorted = bands
    .filter((band) => Number.isFinite(band.top) && Number.isFinite(band.bottom))
    .map((band) =>
      band.top <= band.bottom
        ? { top: band.top, bottom: band.bottom }
        : { top: band.bottom, bottom: band.top },
    )
    .sort((left, right) => left.top - right.top);
  const merged: VerticalBand[] = [];
  for (const band of sorted) {
    const last = merged[merged.length - 1];
    if (last && band.top <= last.bottom + 0.5) {
      last.bottom = Math.max(last.bottom, band.bottom);
      continue;
    }
    merged.push({ ...band });
  }
  return merged;
}

export function isRowBlank(row: number, bands: readonly VerticalBand[]): boolean {
  for (const band of bands) {
    if (row > band.top && row < band.bottom) {
      return false;
    }
  }
  return true;
}

function blankIntervals(
  height: number,
  bands: readonly VerticalBand[],
): VerticalBand[] {
  const intervals: VerticalBand[] = [];
  let cursor = 0;
  for (const band of bands) {
    if (band.top > cursor) {
      intervals.push({ top: cursor, bottom: Math.min(band.top, height) });
    }
    cursor = Math.max(cursor, band.bottom);
    if (cursor >= height) {
      break;
    }
  }
  if (cursor < height) {
    intervals.push({ top: cursor, bottom: height });
  }
  return intervals.filter((interval) => interval.bottom - interval.top > 0.5);
}

/**
 * 在 [min, max] 内找最接近 target 的空白行。找不到返回 null，
 * 调用方应回退到 target 直接切。
 */
export function findSnapCut(
  target: number,
  min: number,
  max: number,
  height: number,
  bands: readonly VerticalBand[],
): number | null {
  if (max <= min) {
    return null;
  }
  let best: number | null = null;
  let bestDistance = Infinity;
  for (const interval of blankIntervals(height, bands)) {
    const start = Math.max(min, interval.top);
    const end = Math.min(max, interval.bottom);
    if (end <= start) {
      continue;
    }
    const candidate = Math.min(end, Math.max(start, target));
    const distance = Math.abs(candidate - target);
    if (distance < bestDistance) {
      bestDistance = distance;
      best = candidate;
    }
  }
  return best;
}

export interface SlicePlanOptions {
  /** 每页可容纳的内容高度（CSS 像素，与页面宽度同一坐标系）。 */
  pageHeight: number;
  snapRatio?: number;
  minSliceRatio?: number;
  maxSlices?: number;
}

/**
 * 按 A4 高度切分整页长图，优先落在空白行附近，找不到则按目标高度切。
 *
 * 目标高度取页面容量的 1/(1+snapRatio)，这样即使向后吸附 10% 也不会超过
 * 实际可打印高度；每页因此始终保留一点底部安全边距。
 */
export function planSlices(
  height: number,
  bands: readonly VerticalBand[],
  options: SlicePlanOptions,
): SliceRange[] {
  const pageHeight = options.pageHeight;
  if (!positive(height) || !positive(pageHeight)) {
    return [];
  }
  const snapRatio = options.snapRatio ?? PDF_SLICE_LIMITS.snapRatio;
  const minSlice = pageHeight * (options.minSliceRatio ?? PDF_SLICE_LIMITS.minSliceRatio);
  const maxSlices = options.maxSlices ?? PDF_SLICE_LIMITS.maxSlices;
  const merged = mergeBands(bands);
  const ranges: SliceRange[] = [];
  let top = 0;
  while (height - top > pageHeight + 0.5) {
    if (ranges.length >= maxSlices) {
      throw new ExportLayoutError(
        "too-many-pages",
        `页面过长，PDF 将超过 ${maxSlices} 页，请拆分页面后重试。`,
      );
    }
    const target = top + pageHeight / (1 + snapRatio);
    const min = Math.max(top + minSlice, target - pageHeight * snapRatio);
    const max = Math.min(height, top + pageHeight, target + pageHeight * snapRatio);
    const snapped = findSnapCut(target, min, max, height, merged);
    const cut = Math.min(height, Math.max(top + 1, snapped ?? target));
    ranges.push({ top, height: cut - top });
    top = cut;
  }
  if (height - top > 0.01) {
    ranges.push({ top, height: height - top });
  }
  if (ranges.length > maxSlices) {
    throw new ExportLayoutError(
      "too-many-pages",
      `页面过长，PDF 将超过 ${maxSlices} 页，请拆分页面后重试。`,
    );
  }
  return ranges;
}

/** 去掉完全空白的分页，避免 PDF 出现空白页。 */
export function filterBlankSlices(
  ranges: readonly SliceRange[],
  bands: readonly VerticalBand[],
): SliceRange[] {
  if (ranges.length === 0) {
    return [];
  }
  const merged = mergeBands(bands);
  const content = ranges.filter((range) => {
    const start = range.top;
    const end = range.top + range.height;
    return merged.some((band) => band.bottom > start + 0.5 && band.top < end - 0.5);
  });
  return content.length > 0 ? content : [ranges[0] as SliceRange];
}

