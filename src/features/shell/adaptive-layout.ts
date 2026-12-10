/**
 * 窗口自适应布局的纯计算部分。
 *
 * 阅读区至少要保留 {@link MIN_DOC_WIDTH} 像素，空间不足时按
 * 检查器 → 批注栏 → 页面列表 → 分区栏的顺序让位。
 * 被让位的面板在界面上改为浮层抽屉，而不是继续挤压正文。
 */

export const MIN_DOC_WIDTH = 620;
export const SECTION_SIDEBAR_WIDTH = 208;
export const SECTION_RAIL_WIDTH = 44;
export const SECTION_HANDLE_WIDTH = 16;
export const DEFAULT_PAGE_LIST_WIDTH = 260;
export const DEFAULT_INSPECTOR_WIDTH = 280;
export const PDF_SIDEBAR_WIDTH = 304;

/** 分区栏的三种形态：展开、44px 图标栏、完全隐藏。 */
export type SectionsMode = "expanded" | "rail" | "hidden";

/** 停靠或浮层。 */
export type DockedMode = "docked" | "overlay";

export interface AdaptiveLayout {
  sections: SectionsMode;
  pageList: DockedMode;
  inspector: DockedMode;
  pdfSidebar: DockedMode;
  /** 扣除所有停靠栏后的估算正文宽度，仅用于判断断点。 */
  documentWidth: number;
}

export interface LayoutWidths {
  width: number;
  /** 当前页是否为 PDF；非 PDF 页不预留批注栏。 */
  hasPdf?: boolean;
  /** 分区栏展开时的宽度。 */
  sectionWidth?: number;
  pageListWidth?: number;
  inspectorWidth?: number;
  pdfSidebarWidth?: number;
}

interface NormalizedWidths {
  width: number;
  hasPdf: boolean;
  sectionWidth: number;
  pageListWidth: number;
  inspectorWidth: number;
  pdfSidebarWidth: number;
}

function normalize(input: LayoutWidths): NormalizedWidths {
  return {
    width: Math.max(0, input.width),
    hasPdf: input.hasPdf ?? true,
    sectionWidth: Math.max(0, input.sectionWidth ?? SECTION_SIDEBAR_WIDTH),
    pageListWidth: Math.max(0, input.pageListWidth ?? DEFAULT_PAGE_LIST_WIDTH),
    inspectorWidth: Math.max(0, input.inspectorWidth ?? DEFAULT_INSPECTOR_WIDTH),
    pdfSidebarWidth: Math.max(0, input.pdfSidebarWidth ?? PDF_SIDEBAR_WIDTH),
  };
}

function availableWidth(widths: NormalizedWidths, extra: number): number {
  return (
    widths.width -
    widths.sectionWidth -
    widths.pageListWidth -
    widths.inspectorWidth -
    (widths.hasPdf ? widths.pdfSidebarWidth : 0) -
    extra
  );
}

/**
 * 常规阅读：让位顺序为检查器 → 批注栏 → 页面列表 → 分区栏。
 * 每收起一个面板，正文就多出它占用的宽度，直到达到最小阅读宽度。
 */
export function computeAdaptiveLayout(input: LayoutWidths): AdaptiveLayout {
  const widths = normalize(input);
  let sections: SectionsMode = "expanded";
  let pageList: DockedMode = "docked";
  let inspector: DockedMode = "docked";
  let pdfSidebar: DockedMode = "docked";
  let documentWidth = availableWidth(widths, 4);

  if (documentWidth < MIN_DOC_WIDTH) {
    inspector = "overlay";
    documentWidth += widths.inspectorWidth;
  }
  if (documentWidth < MIN_DOC_WIDTH && widths.hasPdf) {
    pdfSidebar = "overlay";
    documentWidth += widths.pdfSidebarWidth;
  }
  if (documentWidth < MIN_DOC_WIDTH) {
    pageList = "overlay";
    documentWidth += widths.pageListWidth;
  }
  if (documentWidth < MIN_DOC_WIDTH) {
    sections = "rail";
    documentWidth += widths.sectionWidth - SECTION_RAIL_WIDTH;
  }

  return { sections, pageList, inspector, pdfSidebar, documentWidth };
}

/**
 * 批注专注：分区栏整条隐藏，检查器默认浮层，
 * 优先保住批注栏；只有极窄窗口才把页面列表或批注栏也改成浮层。
 */
export function computeAnnotationFocusLayout(
  input: LayoutWidths,
): AdaptiveLayout {
  const widths = normalize(input);
  let pageList: DockedMode = "docked";
  let pdfSidebar: DockedMode = "docked";
  let documentWidth =
    widths.width -
    widths.pageListWidth -
    (widths.hasPdf ? widths.pdfSidebarWidth : 0) -
    4;

  if (documentWidth < MIN_DOC_WIDTH) {
    pageList = "overlay";
    documentWidth += widths.pageListWidth;
  }
  if (documentWidth < MIN_DOC_WIDTH && widths.hasPdf) {
    pdfSidebar = "overlay";
    documentWidth += widths.pdfSidebarWidth;
  }

  return {
    sections: "hidden",
    pageList,
    inspector: "overlay",
    pdfSidebar,
    documentWidth,
  };
}

/**
 * 保持手动布局：四栏始终停靠，只有分区栏沿用用户自己的折叠状态。
 */
export function computeManualLayout(
  input: LayoutWidths & { sectionsCollapsed?: boolean },
): AdaptiveLayout {
  const widths = normalize(input);
  const sectionsCollapsed = input.sectionsCollapsed === true;
  const sectionWidth = sectionsCollapsed
    ? SECTION_RAIL_WIDTH
    : widths.sectionWidth;

  return {
    sections: sectionsCollapsed ? "rail" : "expanded",
    pageList: "docked",
    inspector: "docked",
    pdfSidebar: "docked",
    documentWidth:
      widths.width -
      sectionWidth -
      widths.pageListWidth -
      widths.inspectorWidth -
      (widths.hasPdf ? widths.pdfSidebarWidth : 0) -
      4,
  };
}
