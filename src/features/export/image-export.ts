import { save } from "@tauri-apps/plugin-dialog";
import { toCanvas } from "html-to-image";

import { itemBounds } from "../../blocks/ink/ink-geometry";
import { LIGHT_INK_PALETTE, renderInkImage } from "../../blocks/ink/ink-render";
import { parseInkDocument, type InkItem } from "../../blocks/ink/ink-model";
import type { WorkspaceSettings } from "../../lib/ipc/types";
import * as storage from "../../lib/storage";
import { t } from "../../locales/zh-CN";
import {
  buildExport,
  exportPageCss,
  safeFileBase,
} from "./page-export";
import {
  ExportLayoutError,
  filterBlankSlices,
  mergeBands,
  pdfPageHeightForWidth,
  planRasterSize,
  planSlices,
  type VerticalBand,
} from "./pdf-layout";

const PAGE_ID = /^[A-Za-z0-9_-]{1,64}$/;
const SIDE_PADDING = 28;
const MAX_BODY_WIDTH = 1200;
const MIN_BODY_WIDTH = 320;
const MAX_PNG_BYTES = 48 * 1024 * 1024;
/** 手写可能落在正文末尾之外，导出页至少要留出这一段空白。 */
const INK_BOTTOM_PADDING = 48;

export class ImageExportError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ImageExportError";
  }
}

export interface PageImageInput {
  pageRelPath: string;
  pageId: string;
  title: string;
  body: string;
  settings: WorkspaceSettings;
  /** 当前打开的页面可以量到编辑器实际宽度，墨迹对齐更准。 */
  isCurrentPage: boolean;
}

export interface PngExportResult {
  path: string | null;
  inkItemCount: number;
}

export interface PdfInkExportResult {
  inkItemCount: number;
  pageCount: number;
}

interface RasterResult {
  canvas: HTMLCanvasElement;
  cssWidth: number;
  cssHeight: number;
  scale: number;
  bands: VerticalBand[];
  inkItemCount: number;
}

function fallbackBodyWidth(settings: WorkspaceSettings): number {
  const width = settings.editorLineWidth || 760;
  return Math.min(MAX_BODY_WIDTH, Math.max(MIN_BODY_WIDTH, width));
}

function measureEditorWidth(): number | null {
  if (typeof document === "undefined") {
    return null;
  }
  const editors = document.querySelectorAll<HTMLElement>(".sujian-editor");
  for (const editor of editors) {
    if (editor.closest(".history-preview")) {
      continue;
    }
    const width = editor.clientWidth;
    if (width > 0) {
      return width;
    }
  }
  return null;
}

async function loadInkItems(pageId: string): Promise<InkItem[]> {
  if (!PAGE_ID.test(pageId)) {
    return [];
  }
  try {
    const file = await storage.inkLoad(pageId);
    return file ? parseInkDocument(file.data) : [];
  } catch {
    // A missing or unreadable ink file must not block exporting the text.
    return [];
  }
}

/** 墨迹最低点（CSS 像素，已包含笔迹粗细）。 */
function inkBottomCss(items: readonly InkItem[]): number {
  let bottom = 0;
  for (const item of items) {
    const bounds = itemBounds(item);
    if (bounds) {
      bottom = Math.max(bottom, bounds.maxY + item.size);
    }
  }
  return bottom;
}

async function waitForRender(root: HTMLElement): Promise<void> {
  await document.fonts?.ready;
  await Promise.all(
    Array.from(root.querySelectorAll("img")).map((image) =>
      image.decode().catch(() => undefined),
    ),
  );
  await new Promise<void>((resolve) => {
    requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
  });
  await document.fonts?.ready;
}

function collectBands(
  article: HTMLElement,
  title: HTMLElement,
  body: HTMLElement,
  items: readonly InkItem[],
  bodyOffsetY: number,
  cssHeight: number,
): VerticalBand[] {
  const articleTop = article.getBoundingClientRect().top;
  const bands: VerticalBand[] = [];
  const push = (rect: DOMRect, pad = 0) => {
    if (rect.height <= 0) {
      return;
    }
    bands.push({
      top: rect.top - articleTop - pad,
      bottom: rect.bottom - articleTop + pad,
    });
  };

  // 标题在正文容器之外，也要算作内容，避免只有标题的一页被当成空白页删掉。
  push(title.getBoundingClientRect());

  for (const child of Array.from(body.children)) {
    push(child.getBoundingClientRect());
  }

  // Text line boxes make the cut land between lines instead of through glyphs.
  const walker = document.createTreeWalker(body, NodeFilter.SHOW_TEXT);
  let rectCount = 0;
  for (let node = walker.nextNode(); node && rectCount < 4000; node = walker.nextNode()) {
    const text = node.nodeValue ?? "";
    if (!text.trim()) {
      continue;
    }
    const range = document.createRange();
    range.selectNodeContents(node);
    for (const rect of Array.from(range.getClientRects())) {
      if (rect.width <= 0 || rect.height <= 0) {
        continue;
      }
      push(rect);
      rectCount += 1;
    }
  }

  for (const item of items) {
    const bounds = itemBounds(item);
    if (!bounds) {
      continue;
    }
    const pad = item.size + 8;
    bands.push({
      top: bodyOffsetY + bounds.minY - pad,
      bottom: bodyOffsetY + bounds.maxY + pad,
    });
  }
  return mergeBands(bands)
    .map((band) => ({
      top: Math.max(0, Math.min(cssHeight, band.top)),
      bottom: Math.max(0, Math.min(cssHeight, band.bottom)),
    }))
    .filter((band) => band.bottom - band.top > 0.5);
}

function paintInk(
  canvas: HTMLCanvasElement,
  items: readonly InkItem[],
  offsetX: number,
  offsetY: number,
  cssWidth: number,
  cssHeight: number,
  scale: number,
): void {
  const inkLayer = document.createElement("canvas");
  renderInkImage(inkLayer, items, {
    width: cssWidth,
    height: cssHeight,
    dpr: scale,
    offsetX,
    offsetY,
    palette: LIGHT_INK_PALETTE,
  });
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new ImageExportError(t("export.ink.renderFailed"));
  }
  ctx.save();
  ctx.globalCompositeOperation = "multiply";
  ctx.drawImage(inkLayer, 0, 0, canvas.width, canvas.height);
  ctx.restore();
}

async function renderRaster(input: PageImageInput): Promise<RasterResult> {
  const inkItems = await loadInkItems(input.pageId);
  const { content, typography } = await buildExport(input.body, input.settings);
  const measured = input.isCurrentPage ? measureEditorWidth() : null;
  const bodyWidth = Math.min(
    MAX_BODY_WIDTH,
    Math.max(MIN_BODY_WIDTH, measured ?? fallbackBodyWidth(input.settings)),
  );
  const articleWidth = bodyWidth + SIDE_PADDING * 2;

  const host = document.createElement("div");
  host.setAttribute("aria-hidden", "true");
  host.style.cssText =
    "position:fixed;left:-100000px;top:0;z-index:-1;pointer-events:none;";
  const style = document.createElement("style");
  style.textContent = `${exportPageCss(typography)}
.sujian-export.sujian-export--ink {
  margin: 0;
  max-width: none;
  padding: 48px ${SIDE_PADDING}px 64px;
}
.sujian-export .sujian-export-body { margin: 0; }
.sujian-export .sujian-export-body > :first-child { margin-top: 0; }
`;
  const article = document.createElement("article");
  article.className = "sujian-export sujian-export--ink";
  article.style.width = `${articleWidth}px`;
  article.style.maxWidth = "none";
  article.style.margin = "0";
  article.style.background = "#ffffff";
  const title = document.createElement("h1");
  title.className = "sujian-doc-title";
  title.textContent = input.title;
  const body = document.createElement("div");
  body.className = "sujian-export-body";
  body.innerHTML = content;
  // 空白页上的手写往往比正文更长，撑高导出页避免底部墨迹被裁掉。
  const inkBottom = inkBottomCss(inkItems);
  if (inkBottom > 0) {
    body.style.minHeight = `${Math.ceil(inkBottom + INK_BOTTOM_PADDING)}px`;
  }
  article.append(title, body);
  host.append(style, article);
  document.body.append(host);

  try {
    await waitForRender(article);
    const articleRect = article.getBoundingClientRect();
    const bodyRect = body.getBoundingClientRect();
    const cssWidth = Math.max(1, Math.ceil(articleRect.width));
    const cssHeight = Math.max(1, Math.ceil(articleRect.height));
    const plan = planRasterSize(cssWidth, cssHeight);
    const canvas = await toCanvas(article, {
      width: cssWidth,
      height: cssHeight,
      canvasWidth: plan.width,
      canvasHeight: plan.height,
      pixelRatio: 1,
      skipAutoScale: true,
      backgroundColor: "#ffffff",
      fontEmbedCSS: "",
      style: { margin: "0", transform: "none" },
    });
    const offsetX = bodyRect.left - articleRect.left;
    const offsetY = bodyRect.top - articleRect.top;
    const bands = collectBands(article, title, body, inkItems, offsetY, cssHeight);
    if (inkItems.length > 0) {
      paintInk(canvas, inkItems, offsetX, offsetY, cssWidth, cssHeight, plan.scale);
    }
    return {
      canvas,
      cssWidth,
      cssHeight,
      scale: plan.scale,
      bands,
      inkItemCount: inkItems.length,
    };
  } finally {
    host.remove();
  }
}

function canvasToPngBytes(canvas: HTMLCanvasElement): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (!blob) {
        reject(new ImageExportError(t("export.ink.renderFailed")));
        return;
      }
      if (blob.size > MAX_PNG_BYTES) {
        reject(new ImageExportError(t("export.ink.pngTooLarge")));
        return;
      }
      blob
        .arrayBuffer()
        .then((buffer) => resolve(new Uint8Array(buffer)))
        .catch(() => reject(new ImageExportError(t("export.ink.renderFailed"))));
    }, "image/png");
  });
}

function bytesToBase64(bytes: Uint8Array): string {
  const chunkSize = 0x8000;
  let binary = "";
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    binary += String.fromCharCode(
      ...bytes.subarray(offset, offset + chunkSize),
    );
  }
  return btoa(binary);
}

export async function exportPageAsPng(
  input: PageImageInput,
): Promise<PngExportResult> {
  const selected = await save({
    defaultPath: `${safeFileBase(input.title)}.png`,
    filters: [{ name: t("export.pngFilter"), extensions: ["png"] }],
  });
  if (!selected) {
    return { path: null, inkItemCount: 0 };
  }
  try {
    const raster = await renderRaster(input);
    const bytes = await canvasToPngBytes(raster.canvas);
    const path = await storage.pageExportPng(
      input.pageRelPath,
      selected,
      bytesToBase64(bytes),
    );
    return { path, inkItemCount: raster.inkItemCount };
  } catch (error) {
    if (error instanceof ImageExportError) {
      throw error;
    }
    if (error instanceof ExportLayoutError) {
      throw new ImageExportError(error.message);
    }
    throw new ImageExportError(t("export.ink.renderFailed"));
  }
}

function cropSlice(
  canvas: HTMLCanvasElement,
  top: number,
  height: number,
  scale: number,
): string {
  const sourceY = Math.max(0, Math.floor(top * scale));
  const sourceHeight = Math.min(
    canvas.height - sourceY,
    Math.max(1, Math.ceil(height * scale)),
  );
  const slice = document.createElement("canvas");
  slice.width = canvas.width;
  slice.height = Math.max(1, sourceHeight);
  const ctx = slice.getContext("2d");
  if (!ctx) {
    throw new ImageExportError(t("export.ink.renderFailed"));
  }
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, slice.width, slice.height);
  ctx.drawImage(
    canvas,
    0,
    sourceY,
    canvas.width,
    slice.height,
    0,
    0,
    canvas.width,
    slice.height,
  );
  return slice.toDataURL("image/png");
}

async function printImagePages(images: string[]): Promise<void> {
  if (typeof window.print !== "function") {
    throw new ImageExportError(t("export.printUnavailable"));
  }
  const root = document.createElement("div");
  root.id = "sujian-ink-pdf-root";
  for (const source of images) {
    const page = document.createElement("div");
    page.className = "sujian-pdf-page";
    const image = document.createElement("img");
    image.src = source;
    image.alt = "";
    page.append(image);
    root.append(page);
  }
  const style = document.createElement("style");
  style.id = "sujian-ink-pdf-style";
  style.textContent = `#sujian-ink-pdf-root { display: none; }
@media print {
  html, body { background: #fff !important; height: auto !important; overflow: visible !important; }
  body > #root { display: none !important; }
  #sujian-ink-pdf-root { display: block !important; }
  #sujian-ink-pdf-root .sujian-pdf-page {
    break-after: page;
    height: 260mm;
    margin: 0 auto;
    overflow: hidden;
    page-break-after: always;
    width: 178mm;
  }
  #sujian-ink-pdf-root .sujian-pdf-page:last-child {
    break-after: auto;
    page-break-after: auto;
  }
  #sujian-ink-pdf-root .sujian-pdf-page img {
    display: block;
    height: auto;
    max-width: 100%;
    width: 100%;
  }
}
@page { size: A4; margin: 18mm 16mm; }
`;

  document.body.append(style, root);
  let timer = 0;
  let finish = (): void => {};
  const cleanup = () => {
    window.clearTimeout(timer);
    window.removeEventListener("afterprint", finish);
    style.remove();
    root.remove();
  };
  const finished = new Promise<void>((resolve) => {
    finish = () => {
      resolve();
    };
    window.addEventListener("afterprint", finish);
    timer = window.setTimeout(finish, 120_000);
  });

  try {
    await document.fonts?.ready;
    await Promise.all(
      Array.from(root.querySelectorAll("img")).map((image) =>
        image.decode().catch(() => undefined),
      ),
    );
    window.print();
  } catch (error) {
    cleanup();
    if (error instanceof ImageExportError) {
      throw error;
    }
    throw new ImageExportError(t("export.ink.renderFailed"));
  }
  await finished;
  cleanup();
}

export async function printPageAsPdfWithInk(
  input: PageImageInput,
): Promise<PdfInkExportResult> {
  try {
    const raster = await renderRaster(input);
    const pageHeight = pdfPageHeightForWidth(raster.cssWidth);
    const ranges = filterBlankSlices(
      planSlices(raster.cssHeight, raster.bands, { pageHeight }),
      raster.bands,
    );
    const images = ranges.map((range) =>
      cropSlice(raster.canvas, range.top, range.height, raster.scale),
    );
    await printImagePages(images);
    return { inkItemCount: raster.inkItemCount, pageCount: images.length };
  } catch (error) {
    if (error instanceof ImageExportError) {
      throw error;
    }
    if (error instanceof ExportLayoutError) {
      throw new ImageExportError(error.message);
    }
    throw new ImageExportError(t("export.ink.renderFailed"));
  }
}

