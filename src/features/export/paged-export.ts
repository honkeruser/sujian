/**
 * 分页矢量 PDF 导出。
 *
 * 正文以手写记录里的参考宽度排版，测量顶层块和可拆分子块（表格行、列表项），
 * 由 paged-layout 计算显式页面；每页用 zoom 放进固定 A4 容器，文字仍是
 * 矢量文本。这里不能用 transform: scale()：Chromium 的打印分页在缩放后的
 * 绝对定位表格里会丢掉整页表格的最后一行；zoom 参与布局，能保留所有行。
 * 手写按页区间切片、平移并裁切，与正文处于同一缩放坐标系。
 */

import { LIGHT_INK_PALETTE } from "../../blocks/ink/ink-render";
import { INK_SVG_PADDING, inkSvgHeight, inkToSvg } from "../../blocks/ink/ink-svg";
import type { InkItem } from "../../blocks/ink/ink-model";
import type { WorkspaceSettings } from "../../lib/ipc/types";
import { t } from "../../locales/zh-CN";
import {
  buildExport,
  exportInkPageCss,
  exportPageCss,
  inkBodyWidth,
  inkTypography,
  loadPageInk,
  type ExportTypography,
} from "./page-export";
import {
  PAGED_LIMITS,
  PAGED_PAGE,
  PagedLayoutError,
  cssPx,
  inkItemsForPage,
  paginateBlocks,
  pagedPageMetrics,
  type PagedBlock,
  type PagedFragment,
  type PagedPage,
  type PagedUnit,
  type PageMetrics,
} from "./paged-layout";

const CANCEL_MESSAGE = "导出已取消";
const PAGE_SAFETY_PADDING = 8;
const UI_YIELD_EVERY = 4;

export class PagedPdfCancelledError extends Error {
  constructor() {
    super(CANCEL_MESSAGE);
    this.name = "PagedPdfCancelledError";
  }
}

export type PagedPdfErrorCode = "layout" | "print" | "render";

export class PagedPdfError extends Error {
  readonly code: PagedPdfErrorCode;

  constructor(code: PagedPdfErrorCode, message: string) {
    super(message);
    this.name = "PagedPdfError";
    this.code = code;
  }
}

export interface PagedPdfInput {
  pageRelPath: string;
  pageId: string | null;
  title: string;
  body: string;
  settings: WorkspaceSettings;
  signal?: AbortSignal;
}

export interface PagedPdfResult {
  pageCount: number;
  inkItemCount: number;
}

interface MeasuredBlock extends PagedBlock {
  element: HTMLElement;
  kind: "table" | "list" | "block";
  columnWidths?: number[];
}

interface MeasuredLayout {
  blocks: MeasuredBlock[];
  titleHeight: number;
  contentBottom: number;
}

interface PagedRootOptions {
  title: string;
  content: string;
  typography: ExportTypography;
  bodyWidth: number;
  inkItems: readonly InkItem[];
  signal?: AbortSignal;
}

interface PagedRoot {
  root: HTMLElement;
  style: HTMLStyleElement;
  pageCount: number;
  inkItemCount: number;
  metrics: PageMetrics;
  pages: PagedPage[];
}

function checkAbort(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw new PagedPdfCancelledError();
  }
}

function yieldToUi(): Promise<void> {
  return new Promise((resolve) => {
    window.setTimeout(resolve, 0);
  });
}

async function waitForAssets(root: HTMLElement): Promise<void> {
  await document.fonts?.ready;
  await Promise.all(
    Array.from(root.querySelectorAll("img")).map((image) =>
      image.decode().catch(() => undefined),
    ),
  );
  await document.fonts?.ready;
  await new Promise<void>((resolve) => {
    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => resolve());
    });
  });
}

function measurementCss(typography: ExportTypography): string {
  return `${exportPageCss(typography)}
${exportInkPageCss()}
.sujian-pdf-measure {
  left: -100000px;
  pointer-events: none;
  position: fixed;
  top: 0;
  visibility: hidden;
  z-index: -1;
}
.sujian-pdf-measure.sujian-export {
  margin: 0;
  max-width: none;
  padding: 0;
}
`;
}

/** 分页导出的打印样式：固定 A4 页面，页间强制分页，最后一页不产生空白页。 */
export function exportPagedPdfCss(typography: ExportTypography): string {
  return `${exportPageCss(typography)}
${exportInkPageCss()}
#sujian-paged-pdf-root { display: none; }
@media print {
  html, body {
    background: #fff !important;
    height: auto !important;
    margin: 0 !important;
    overflow: visible !important;
    padding: 0 !important;
  }
  body > #root { display: none !important; }
  #sujian-print-root, #sujian-ink-pdf-root { display: none !important; }
  #sujian-paged-pdf-root { display: block !important; }
  #sujian-paged-pdf-root .sujian-pdf-sheet {
    background: #fff;
    box-sizing: border-box;
    break-after: page;
    height: ${PAGED_PAGE.heightMm}mm;
    overflow: hidden;
    page-break-after: always;
    padding: ${PAGED_PAGE.marginYMm}mm ${PAGED_PAGE.marginXMm}mm;
    position: relative;
    width: ${PAGED_PAGE.widthMm}mm;
  }
  #sujian-paged-pdf-root .sujian-pdf-sheet:last-child {
    break-after: auto;
    page-break-after: auto;
  }
  #sujian-paged-pdf-root .sujian-pdf-sheet * {
    -webkit-print-color-adjust: exact;
    print-color-adjust: exact;
  }
  #sujian-paged-pdf-root .sujian-pdf-sheet a {
    color: inherit;
    text-decoration: underline;
  }
  #sujian-paged-pdf-root .sujian-pdf-viewport {
    margin: 0 auto;
    position: relative;
  }
  #sujian-paged-pdf-root .sujian-pdf-scale {
    left: 0;
    margin: 0;
    max-width: none;
    padding: 0;
    position: absolute;
    top: 0;
  }
  #sujian-paged-pdf-root .sujian-pdf-title {
    left: 0;
    margin: 0;
    position: absolute;
    top: 0;
  }
  #sujian-paged-pdf-root .sujian-pdf-body {
    left: 0;
    margin: 0;
    overflow: hidden;
    padding: 0 !important;
    position: absolute;
  }
  #sujian-paged-pdf-root .sujian-pdf-fragment {
    left: 0;
    margin: 0 !important;
    position: absolute;
  }
  #sujian-paged-pdf-root .sujian-export-ink {
    margin: 0;
    pointer-events: none;
  }
}
@page { size: A4; margin: 0; }
`;
}

function measureUnits(
  elements: readonly HTMLElement[],
  bodyRect: DOMRect,
): PagedUnit[] {
  return elements.map((element) => {
    const rect = element.getBoundingClientRect();
    return {
      top: rect.top - bodyRect.top,
      bottom: rect.bottom - bodyRect.top,
    };
  });
}

function blockLabel(element: HTMLElement): string {
  const tag = element.tagName.toLowerCase();
  if (tag === "table") {
    return t("export.paged.blockTable");
  }
  if (tag === "ul" || tag === "ol") {
    return t("export.paged.blockList");
  }
  if (tag === "pre") {
    return t("export.paged.blockCode");
  }
  if (tag === "figure" || element.classList.contains("sujian-embed")) {
    return t("export.paged.blockFigure");
  }
  if (/^h[1-6]$/.test(tag)) {
    return t("export.paged.blockHeading");
  }
  if (tag === "img") {
    return t("export.paged.blockImage");
  }
  return t("export.paged.blockParagraph");
}

function tableColumnWidths(table: HTMLTableElement): number[] {
  const firstRow = table.tHead?.rows[0] ?? table.rows[0];
  if (!firstRow) {
    return [];
  }
  return Array.from(firstRow.cells).map(
    (cell) => cell.getBoundingClientRect().width,
  );
}

function measureBlock(
  element: HTMLElement,
  bodyRect: DOMRect,
): MeasuredBlock | null {
  const rect = element.getBoundingClientRect();
  const top = rect.top - bodyRect.top;
  const bottom = rect.bottom - bodyRect.top;
  if (!Number.isFinite(top) || !Number.isFinite(bottom)) {
    return null;
  }
  if (bottom - top <= 0.5) {
    return null;
  }
  const tag = element.tagName.toLowerCase();
  if (tag === "table") {
    const table = element as HTMLTableElement;
    return {
      top,
      bottom,
      units: measureUnits(Array.from(table.rows), bodyRect),
      label: blockLabel(element),
      element,
      kind: "table",
      columnWidths: tableColumnWidths(table),
    };
  }
  if (tag === "ul" || tag === "ol") {
    const items = Array.from(element.children).filter(
      (child): child is HTMLElement =>
        child instanceof HTMLElement && child.tagName.toLowerCase() === "li",
    );
    if (items.length > 0) {
      return {
        top,
        bottom,
        units: measureUnits(items, bodyRect),
        label: blockLabel(element),
        element,
        kind: "list",
      };
    }
  }
  return {
    top,
    bottom,
    label: blockLabel(element),
    element,
    kind: "block",
  };
}

function titleBlockHeight(title: HTMLElement): number {
  const rect = title.getBoundingClientRect();
  const style = window.getComputedStyle(title);
  const marginTop = Number.parseFloat(style.marginTop);
  const marginBottom = Number.parseFloat(style.marginBottom);
  const margins =
    (Number.isFinite(marginTop) ? marginTop : 0) +
    (Number.isFinite(marginBottom) ? marginBottom : 0);
  return Math.ceil(rect.height + margins);
}

async function measureLayout(
  titleText: string,
  content: string,
  typography: ExportTypography,
  bodyWidth: number,
  inkItems: readonly InkItem[],
): Promise<MeasuredLayout> {
  const style = document.createElement("style");
  style.textContent = measurementCss(typography);

  const host = document.createElement("div");
  host.className = "sujian-pdf-measure";
  host.setAttribute("aria-hidden", "true");

  const article = document.createElement("article");
  article.className = "sujian-export sujian-export--ink";
  article.style.width = cssPx(bodyWidth);
  article.style.maxWidth = "none";
  article.style.margin = "0";
  article.style.padding = "0";

  const title = document.createElement("h1");
  title.className = "sujian-doc-title";
  title.textContent = titleText;

  const body = document.createElement("div");
  body.className = "sujian-export-body";
  body.style.width = cssPx(bodyWidth);
  body.innerHTML = content;

  article.append(title, body);
  host.append(style, article);
  document.body.append(host);

  try {
    await waitForAssets(article);
    const bodyRect = body.getBoundingClientRect();
    const blocks: MeasuredBlock[] = [];
    for (const child of Array.from(body.children)) {
      if (!(child instanceof HTMLElement)) {
        continue;
      }
      const measured = measureBlock(child, bodyRect);
      if (measured) {
        blocks.push(measured);
      }
    }
    let contentBottom = 0;
    for (const block of blocks) {
      contentBottom = Math.max(contentBottom, block.bottom);
      if (block.units) {
        for (const unit of block.units) {
          contentBottom = Math.max(contentBottom, unit.bottom);
        }
      }
    }
    contentBottom = Math.max(
      contentBottom,
      inkSvgHeight(inkItems, INK_SVG_PADDING),
    );
    return {
      blocks,
      titleHeight: titleBlockHeight(title),
      contentBottom,
    };
  } finally {
    host.remove();
  }
}

function sliceTable(
  table: HTMLTableElement,
  block: MeasuredBlock,
  fragment: PagedFragment,
): void {
  const rows = Array.from(table.rows);
  rows.forEach((row, index) => {
    if (index < fragment.unitStart || index >= fragment.unitEnd) {
      row.remove();
    }
  });
  if (table.tHead && table.tHead.rows.length === 0) {
    table.tHead.remove();
  }
  for (const body of Array.from(table.tBodies)) {
    if (body.rows.length === 0) {
      body.remove();
    }
  }
  if (block.columnWidths && block.columnWidths.length > 0) {
    table.querySelector("colgroup")?.remove();
    const colgroup = document.createElement("colgroup");
    for (const width of block.columnWidths) {
      const column = document.createElement("col");
      column.style.width = cssPx(width);
      colgroup.append(column);
    }
    table.insertBefore(colgroup, table.firstChild);
  }
}

function sliceList(
  list: HTMLElement,
  block: MeasuredBlock,
  fragment: PagedFragment,
): void {
  const items = Array.from(list.children).filter(
    (child): child is HTMLElement =>
      child instanceof HTMLElement && child.tagName.toLowerCase() === "li",
  );
  items.forEach((item, index) => {
    if (index < fragment.unitStart || index >= fragment.unitEnd) {
      item.remove();
    }
  });
  // 分页片段从第一个保留项的边框盒顶部开始定位，首个项目的上外边距会
  // 再次把它推下去；测量坐标已经包含这段外边距，因此这里清零。
  const firstKept = Array.from(list.children).find(
    (child): child is HTMLElement =>
      child instanceof HTMLElement && child.tagName.toLowerCase() === "li",
  );
  if (firstKept) {
    firstKept.style.marginTop = "0";
  }
  if (list instanceof HTMLOListElement && fragment.unitStart > 0) {
    const original = block.element instanceof HTMLOListElement
      ? block.element
      : null;
    const parsed = Number(original?.getAttribute("start") ?? "1");
    const base = Number.isFinite(parsed) ? parsed : 1;
    list.start = base + fragment.unitStart;
  }
}

function createFragment(
  block: MeasuredBlock,
  fragment: PagedFragment,
  page: PagedPage,
  bodyWidth: number,
): HTMLElement {
  const wrapper = document.createElement("div");
  wrapper.className = "sujian-pdf-fragment";
  wrapper.style.left = "0";
  wrapper.style.margin = "0";
  wrapper.style.position = "absolute";
  wrapper.style.top = cssPx(fragment.top - page.startY);
  wrapper.style.width = cssPx(bodyWidth);

  const clone = block.element.cloneNode(true) as HTMLElement;
  clone.style.margin = "0";
  if (block.units && block.units.length > 0) {
    if (block.kind === "table") {
      sliceTable(clone as HTMLTableElement, block, fragment);
    } else if (block.kind === "list") {
      sliceList(clone, block, fragment);
    }
  }
  wrapper.append(clone);
  return wrapper;
}

function buildSheet(
  pageIndex: number,
  page: PagedPage,
  pageCount: number,
  layout: MeasuredLayout,
  options: PagedRootOptions,
  metrics: PageMetrics,
): HTMLElement {
  const bodyWidth = options.bodyWidth;
  const bandHeight = Math.max(1, page.endY - page.startY);
  const first = pageIndex === 0;
  const titleInset = first ? layout.titleHeight : 0;

  const sheet = document.createElement("section");
  sheet.className = "sujian-pdf-sheet";
  sheet.setAttribute("data-page", String(pageIndex + 1));
  sheet.setAttribute("data-page-count", String(pageCount));

  const viewport = document.createElement("div");
  viewport.className = "sujian-pdf-viewport";
  viewport.style.width = cssPx(
    Math.min(metrics.printableWidth, bodyWidth * metrics.scale),
  );
  viewport.style.height = cssPx(metrics.printableHeight);

  const scale = document.createElement("div");
  scale.className = "sujian-pdf-scale sujian-export sujian-export--ink";
  scale.style.width = cssPx(bodyWidth);
  scale.style.height = cssPx(metrics.pageHeight);
  scale.style.zoom = String(metrics.scale);
  scale.style.position = "absolute";
  scale.style.left = "0";
  scale.style.top = "0";
  scale.style.margin = "0";
  scale.style.padding = "0";
  scale.style.maxWidth = "none";

  if (first) {
    const title = document.createElement("h1");
    title.className = "sujian-doc-title sujian-pdf-title";
    title.textContent = options.title;
    title.style.position = "absolute";
    title.style.left = "0";
    title.style.top = "0";
    title.style.width = cssPx(bodyWidth);
    title.style.margin = "0";
    scale.append(title);
  }

  const body = document.createElement("div");
  body.className = "sujian-export-body sujian-pdf-body";
  body.style.position = "absolute";
  body.style.left = "0";
  body.style.top = cssPx(titleInset);
  body.style.width = cssPx(bodyWidth);
  body.style.height = cssPx(bandHeight);
  body.style.padding = "0";
  body.style.margin = "0";
  body.style.overflow = "hidden";

  for (const fragment of page.fragments) {
    const block = layout.blocks[fragment.blockIndex];
    if (!block) {
      continue;
    }
    body.append(createFragment(block, fragment, page, bodyWidth));
  }

  const pageInk = inkItemsForPage(options.inkItems, page, PAGE_SAFETY_PADDING);
  if (pageInk.length > 0) {
    const svg = inkToSvg(pageInk, {
      width: bodyWidth,
      height: bandHeight,
      padding: 0,
      palette: LIGHT_INK_PALETTE,
      clip: {
        id: `sujian-paged-ink-${pageIndex + 1}`,
        width: bodyWidth,
        height: bandHeight,
      },
    });
    if (svg) {
      body.insertAdjacentHTML("beforeend", svg);
    }
  }

  scale.append(body);
  viewport.append(scale);
  sheet.append(viewport);
  return sheet;
}

function layoutError(error: PagedLayoutError): PagedPdfError {
  if (error.code === "too-many-pages") {
    return new PagedPdfError(
      "layout",
      t("export.paged.tooManyPages").replace(
        "{count}",
        String(PAGED_LIMITS.maxPages),
      ),
    );
  }
  return new PagedPdfError(
    "layout",
    t("export.paged.oversized")
      .replace("{label}", error.label ?? t("export.paged.blockGeneric"))
      .replace("{height}", String(Math.round(error.height ?? 0)))
      .replace("{page}", String(Math.round(error.capacity ?? 0))),
  );
}

async function buildPagedRoot(options: PagedRootOptions): Promise<PagedRoot> {
  const metrics = pagedPageMetrics(options.bodyWidth);
  const layout = await measureLayout(
    options.title,
    options.content,
    options.typography,
    options.bodyWidth,
    options.inkItems,
  );
  checkAbort(options.signal);

  let pages: PagedPage[];
  try {
    pages = paginateBlocks(layout.blocks, layout.contentBottom, {
      pageHeight: metrics.pageHeight,
      firstPageInset: layout.titleHeight,
    });
  } catch (error) {
    if (error instanceof PagedLayoutError) {
      throw layoutError(error);
    }
    throw error;
  }

  const root = document.createElement("div");
  root.id = "sujian-paged-pdf-root";
  root.setAttribute("aria-label", options.title);
  let pageCount = 0;

  for (let index = 0; index < pages.length; index += 1) {
    const page = pages[index];
    if (!page) {
      continue;
    }
    const hasInk =
      inkItemsForPage(options.inkItems, page, PAGE_SAFETY_PADDING).length > 0;
    if (index > 0 && page.fragments.length === 0 && !hasInk) {
      continue;
    }
    const sheet = buildSheet(index, page, pages.length, layout, options, metrics);
    root.append(sheet);
    pageCount += 1;
    if (index > 0 && index % UI_YIELD_EVERY === 0) {
      await yieldToUi();
      checkAbort(options.signal);
    }
  }

  if (pageCount === 0) {
    const emptyPage: PagedPage = { startY: 0, endY: 0, fragments: [] };
    root.append(buildSheet(0, emptyPage, 1, layout, options, metrics));
    pageCount = 1;
  }

  const style = document.createElement("style");
  style.id = "sujian-paged-pdf-style";
  style.textContent = exportPagedPdfCss(options.typography);
  return {
    root,
    style,
    pageCount,
    inkItemCount: options.inkItems.length,
    metrics,
    pages,
  };
}

/** 只构建打印根，不触发打印；保留为独立函数便于本地验证分页结构。 */
export async function buildPagedPdfPreview(
  options: PagedRootOptions,
): Promise<{
  root: HTMLElement;
  style: HTMLStyleElement;
  pageCount: number;
  pages: PagedPage[];
}> {
  const built = await buildPagedRoot(options);
  return {
    root: built.root,
    style: built.style,
    pageCount: built.pageCount,
    pages: built.pages,
  };
}

export async function printPageAsPagedPdf(
  input: PagedPdfInput,
): Promise<PagedPdfResult> {
  if (typeof window.print !== "function") {
    throw new PagedPdfError("print", t("export.printUnavailable"));
  }
  checkAbort(input.signal);

  let built: PagedRoot;
  try {
    const ink = await loadPageInk(input.pageId);
    checkAbort(input.signal);
    const { content, typography } = await buildExport(input.body, input.settings, {
      ink: true,
    });
    checkAbort(input.signal);
    built = await buildPagedRoot({
      title: input.title,
      content,
      typography: inkTypography(typography, ink.reference),
      bodyWidth: inkBodyWidth(ink.reference, input.settings),
      inkItems: ink.items,
      signal: input.signal,
    });
  } catch (error) {
    if (
      error instanceof PagedPdfError ||
      error instanceof PagedPdfCancelledError
    ) {
      throw error;
    }
    throw new PagedPdfError("render", t("export.paged.renderFailed"));
  }

  checkAbort(input.signal);
  const previousTitle = document.title;
  document.title = input.title || previousTitle;
  document.body.append(built.style, built.root);

  let timer = 0;
  let finish = (): void => {};
  const cleanup = () => {
    window.clearTimeout(timer);
    window.removeEventListener("afterprint", finish);
    built.style.remove();
    built.root.remove();
    document.title = previousTitle;
  };
  const finished = new Promise<void>((resolve) => {
    finish = () => {
      resolve();
    };
    window.addEventListener("afterprint", finish);
    timer = window.setTimeout(finish, 120_000);
  });

  try {
    await waitForAssets(built.root);
    checkAbort(input.signal);
    window.print();
  } catch (error) {
    cleanup();
    throw error;
  }
  await finished;
  cleanup();
  return {
    pageCount: built.pageCount,
    inkItemCount: built.inkItemCount,
  };
}
