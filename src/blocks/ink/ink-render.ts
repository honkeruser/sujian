import { getStroke, type StrokeOptions } from "perfect-freehand";

import type { InkPoint2D } from "./ink-geometry";
import { itemBounds, unionBounds, type InkBounds } from "./ink-geometry";
import {
  isOpenShapeKind,
  shapeBox,
  shapeCapPaint,
  shapeHandles,
  shapePathData,
  shapeVisualBounds,
  supportsShapeCaps,
  supportsShapeDouble,
} from "./ink-shape";
import {
  INK_COLORS,
  isInkShape,
  isInkStroke,
  type InkItem,
  type InkShape,
  type InkStroke,
} from "./ink-model";

export interface InkCanvasGeometry {
  width: number;
  height: number;
  /** 画布顶部对应的页面内容坐标。 */
  originY: number;
  dpr: number;
}

export interface InkOverlayOptions extends InkCanvasGeometry {
  items: InkItem[];
  selectedIds: Set<string>;
  lasso: InkPoint2D[] | null;
  /** 移动工具在空白处拖出的框选区域。 */
  marquee?: InkBounds | null;
  eraser: InkPoint2D | null;
  eraserRadius: number;
  accent: string;
}

const PATH_CACHE = new Map<string, Path2D>();
const FALLBACK_COLORS: Record<string, string> = {
  ink: "#1f1f1f",
  red: "#b04a46",
  orange: "#c07a2c",
  yellow: "#c79a1b",
  green: "#4a7d5a",
  blue: "#3b6ea5",
  purple: "#7a5bb0",
  gray: "#8c8981",
};

let paletteSignature = "";
let paletteCache: Record<string, string> = {};

function cssVar(name: string, fallback: string): string {
  if (typeof document === "undefined") {
    return fallback;
  }
  const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return value || fallback;
}

/** 读取当前主题下的墨迹调色板。颜色令牌让墨迹在深色主题下也能看清。 */
export function readInkPalette(): Record<string, string> {
  if (typeof document === "undefined") {
    return FALLBACK_COLORS;
  }
  const root = document.documentElement;
  const signature = (root.dataset.theme ?? "") + "|" + (root.dataset.style ?? "");
  if (signature === paletteSignature && Object.keys(paletteCache).length > 0) {
    return paletteCache;
  }
  const next: Record<string, string> = {};
  for (const color of INK_COLORS) {
    next[color.id] = cssVar(
      color.cssVar,
      FALLBACK_COLORS[color.id] ?? FALLBACK_COLORS.ink ?? "#1f1f1f",
    );
  }
  paletteSignature = signature;
  paletteCache = next;
  return next;
}

export function resolveInkColor(color: string, palette: Record<string, string>): string {
  return (
    palette[color] ??
    (color.startsWith("#")
      ? color
      : FALLBACK_COLORS[color] ?? FALLBACK_COLORS.ink ?? "#1f1f1f")
  );
}

export function readAccentColor(): string {
  return cssVar("--accent", "#8a5a4a");
}

export function inkBlendMode(): "multiply" | "screen" {
  return document.documentElement.dataset.theme === "dark" ? "screen" : "multiply";
}

export function invalidateInkPaths(ids?: Iterable<string>): void {
  if (!ids) {
    PATH_CACHE.clear();
    return;
  }
  for (const id of ids) {
    const prefix = id + "~";
    for (const key of PATH_CACHE.keys()) {
      if (key.startsWith(prefix)) {
        PATH_CACHE.delete(key);
      }
    }
  }
}

/** Canvas 与 SVG 导出共用同一套笔触参数，避免两边画得不一样。 */
export function strokeOptions(stroke: InkStroke): StrokeOptions {
  const rawSize = Number.isFinite(stroke.size) ? stroke.size : 3;
  const size = Math.max(0.5, rawSize);
  const start = { cap: true, taper: 0 };
  const end = { cap: true, taper: 0 };
  if (stroke.tool === "highlighter") {
    return {
      size,
      thinning: 0,
      smoothing: 0.5,
      streamline: 0.35,
      simulatePressure: false,
      last: true,
      start,
      end,
    };
  }
  if (stroke.tool === "pencil") {
    return {
      size: size * 0.85,
      thinning: 0.3,
      smoothing: 0.55,
      streamline: 0.45,
      simulatePressure: false,
      last: true,
      start,
      end,
    };
  }
  if (stroke.tool === "ballpoint") {
    return {
      size: size * 0.9,
      thinning: 0.22,
      smoothing: 0.55,
      streamline: 0.5,
      simulatePressure: false,
      last: true,
      start,
      end,
    };
  }
  return {
    size,
    thinning: 0.62,
    smoothing: 0.55,
    streamline: 0.5,
    simulatePressure: false,
    last: true,
    start,
    end,
  };
}

function strokeCacheKey(stroke: InkStroke): string {
  const points = stroke.points;
  const first = points[0];
  const last = points[points.length - 1];
  return [
    stroke.id,
    points.length,
    stroke.tool,
    stroke.size,
    first?.[0] ?? 0,
    first?.[1] ?? 0,
    last?.[0] ?? 0,
    last?.[1] ?? 0,
  ].join("~");
}

function buildStrokePath(stroke: InkStroke): Path2D {
  const key = strokeCacheKey(stroke);
  const cached = PATH_CACHE.get(key);
  if (cached) {
    return cached;
  }
  const path = new Path2D();
  const points = stroke.points;
  if (points.length > 1) {
    const outline = getStroke(
      points.map((point) => [point[0], point[1], point[2]]),
      strokeOptions(stroke),
    );
    const first = outline[0];
    if (first) {
      path.moveTo(first[0], first[1]);
      for (let index = 1; index < outline.length; index += 1) {
        const point = outline[index];
        if (point) {
          path.lineTo(point[0], point[1]);
        }
      }
      path.closePath();
    }
  }
  if (PATH_CACHE.size > 8000) {
    PATH_CACHE.clear();
  }
  PATH_CACHE.set(key, path);
  return path;
}

/** 不同笔种的固定不透明度；图片和 SVG 导出都以此为准。 */
export function inkStrokeAlpha(stroke: InkStroke): number {
  if (stroke.tool === "highlighter") {
    return 0.4;
  }
  if (stroke.tool === "pencil") {
    return 0.85;
  }
  return 1;
}

function drawStroke(
  ctx: CanvasRenderingContext2D,
  stroke: InkStroke,
  palette: Record<string, string>,
): void {
  const color = resolveInkColor(stroke.color, palette);
  ctx.save();
  ctx.globalAlpha = inkStrokeAlpha(stroke);
  ctx.fillStyle = color;
  if (stroke.points.length === 1) {
    const point = stroke.points[0];
    if (point) {
      ctx.beginPath();
      ctx.arc(point[0], point[1], Math.max(0.6, stroke.size * 0.45), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
    return;
  }
  const path = buildStrokePath(stroke);
  ctx.fill(path);
  ctx.restore();
}

/** 箭头头部的三个顶点；线段过短时返回空数组，Canvas 和 SVG 共用。 */
export function inkArrowHeadPoints(shape: InkShape): InkPoint2D[] {
  const dx = shape.x2 - shape.x1;
  const dy = shape.y2 - shape.y1;
  const length = Math.hypot(dx, dy);
  if (length < 1) {
    return [];
  }
  const angle = Math.atan2(dy, dx);
  const head = Math.max(9, shape.size * 3.6);
  const wing = 0.48;
  return [
    { x: shape.x2, y: shape.y2 },
    {
      x: shape.x2 - head * Math.cos(angle - wing),
      y: shape.y2 - head * Math.sin(angle - wing),
    },
    {
      x: shape.x2 - head * Math.cos(angle + wing),
      y: shape.y2 - head * Math.sin(angle + wing),
    },
  ];
}

function drawShape(
  ctx: CanvasRenderingContext2D,
  shape: InkShape,
  palette: Record<string, string>,
): void {
  const data = shapePathData(shape);
  if (!data) {
    return;
  }
  const color = resolveInkColor(shape.color, palette);
  ctx.save();
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = Math.max(0.5, shape.size);
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  const path = new Path2D(data);
  applyShapeDash(ctx, shape);
  if (isOpenShapeKind(shape.shape)) {
    ctx.stroke(path);
    if (supportsShapeCaps(shape.shape)) {
      for (const atStart of [true, false]) {
        const cap = shapeCapPaint(shape, atStart ? shape.startCap : shape.endCap, atStart);
        if (!cap) {
          continue;
        }
        const capPath = new Path2D(cap.data);
        if (cap.fill) {
          ctx.fill(capPath);
        } else {
          ctx.stroke(capPath);
        }
      }
    }
  } else {
    if (shape.shape === "highlight-box") {
      ctx.globalAlpha *= 0.34;
      ctx.fill(path);
      ctx.restore();
      return;
    }
    if (shape.fill === "soft") {
      ctx.save();
      ctx.globalAlpha *= 0.14;
      ctx.fill(path);
      ctx.restore();
    } else if (shape.fill === "hatch") {
      ctx.save();
      ctx.globalAlpha *= 0.24;
      ctx.fillStyle = hatchPattern(ctx, color);
      ctx.fill(path);
      ctx.restore();
    }
    ctx.stroke(path);
    if (shape.double && supportsShapeDouble(shape.shape)) {
      drawInnerStroke(ctx, shape, path);
    }
  }
  if (shape.shape === "callout") {
    drawCalloutText(ctx, shape, color);
  }
  ctx.restore();
}

function applyShapeDash(ctx: CanvasRenderingContext2D, shape: InkShape): void {
  const width = Math.max(0.5, shape.size);
  if (shape.dash === "dashed") {
    ctx.setLineDash([Math.max(4, width * 3.4), Math.max(3, width * 2.2)]);
  } else if (shape.dash === "dotted") {
    ctx.setLineDash([Math.max(0.8, width * 0.6), Math.max(3, width * 2.2)]);
    ctx.lineCap = "round";
  } else {
    ctx.setLineDash([]);
  }
}

function drawInnerStroke(
  ctx: CanvasRenderingContext2D,
  shape: InkShape,
  path: Path2D,
): void {
  const box = shapeBox(shape);
  if (box.width < 6 || box.height < 6) {
    return;
  }
  const gap = Math.max(1.6, shape.size * 1.5);
  const sx = Math.max(0.2, 1 - (gap * 2) / box.width);
  const sy = Math.max(0.2, 1 - (gap * 2) / box.height);
  ctx.save();
  ctx.translate(box.cx, box.cy);
  ctx.scale(sx, sy);
  ctx.translate(-box.cx, -box.cy);
  ctx.stroke(path);
  ctx.restore();
}

function hatchPattern(ctx: CanvasRenderingContext2D, color: string): CanvasPattern | string {
  if (typeof document === "undefined") {
    return color;
  }
  const size = 8;
  const tile = document.createElement("canvas");
  tile.width = size;
  tile.height = size;
  const patternContext = tile.getContext("2d");
  if (!patternContext) {
    return color;
  }
  patternContext.strokeStyle = color;
  patternContext.globalAlpha = 0.55;
  patternContext.lineWidth = 1;
  patternContext.beginPath();
  patternContext.moveTo(-2, size + 2);
  patternContext.lineTo(size + 2, -2);
  patternContext.stroke();
  return ctx.createPattern(tile, "repeat") ?? color;
}

function drawCalloutText(
  ctx: CanvasRenderingContext2D,
  shape: InkShape,
  color: string,
): void {
  const box = shapeBox(shape);
  const text = shape.text || "标注文字";
  const padding = 14;
  const maxWidth = Math.max(10, box.width - padding * 2);
  ctx.save();
  ctx.font = '13px "Segoe UI", "Microsoft YaHei UI", "PingFang SC", sans-serif';
  ctx.fillStyle = color;
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  const lines: string[] = [];
  let current = "";
  for (const char of Array.from(text)) {
    const test = current + char;
    if (ctx.measureText(test).width > maxWidth && current) {
      lines.push(current);
      current = char;
    } else {
      current = test;
    }
  }
  if (current) {
    lines.push(current);
  }
  if (lines.length === 0) {
    lines.push("");
  }
  const lineHeight = 19;
  const startY = box.top + (box.height - lines.length * lineHeight) / 2 + lineHeight / 2;
  ctx.beginPath();
  ctx.rect(box.left + 2, box.top + 2, Math.max(1, box.width - 4), Math.max(1, box.height - 4));
  ctx.clip();
  for (let index = 0; index < lines.length; index += 1) {
    ctx.fillText(lines[index] ?? "", box.left + padding, startY + index * lineHeight);
  }
  ctx.restore();
}

function drawItem(
  ctx: CanvasRenderingContext2D,
  item: InkItem,
  palette: Record<string, string>,
): void {
  if (isInkStroke(item)) {
    drawStroke(ctx, item, palette);
  } else if (isInkShape(item)) {
    drawShape(ctx, item, palette);
  }
}

function prepareCanvas(
  canvas: HTMLCanvasElement,
  width: number,
  height: number,
  dpr: number,
): CanvasRenderingContext2D | null {
  const ratio = Math.min(2.5, Math.max(1, dpr || 1));
  const pixelWidth = Math.max(1, Math.round(width * ratio));
  const pixelHeight = Math.max(1, Math.round(height * ratio));
  if (canvas.width !== pixelWidth) {
    canvas.width = pixelWidth;
  }
  if (canvas.height !== pixelHeight) {
    canvas.height = pixelHeight;
  }
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    return null;
  }
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  ctx.clearRect(0, 0, width, height);
  return ctx;
}

function isCulled(item: InkItem, originY: number, height: number, width: number): boolean {
  const bounds = itemBounds(item);
  if (!bounds) {
    return true;
  }
  const pad = item.size + 8;
  return (
    bounds.maxY < originY - pad ||
    bounds.minY > originY + height + pad ||
    bounds.maxX < -pad ||
    bounds.minX > width + pad
  );
}

export function renderInkLayer(
  canvas: HTMLCanvasElement | null,
  items: InkItem[],
  geometry: InkCanvasGeometry,
  layer: "pen" | "highlighter",
): void {
  if (!canvas || geometry.width < 1 || geometry.height < 1) {
    return;
  }
  const ctx = prepareCanvas(canvas, geometry.width, geometry.height, geometry.dpr);
  if (!ctx) {
    return;
  }
  const palette = readInkPalette();
  ctx.save();
  ctx.translate(0, -geometry.originY);
  for (const item of items) {
    const highlighter = isInkStroke(item) && item.tool === "highlighter";
    if (layer === "highlighter" ? !highlighter : highlighter) {
      continue;
    }
    if (isCulled(item, geometry.originY, geometry.height, geometry.width)) {
      continue;
    }
    drawItem(ctx, item, palette);
  }
  ctx.restore();
}

export function renderLiveLayer(
  canvas: HTMLCanvasElement | null,
  item: InkItem | null,
  geometry: InkCanvasGeometry,
): void {
  if (!canvas || geometry.width < 1 || geometry.height < 1) {
    return;
  }
  const ctx = prepareCanvas(canvas, geometry.width, geometry.height, geometry.dpr);
  if (!ctx || !item) {
    return;
  }
  const palette = readInkPalette();
  ctx.save();
  ctx.translate(0, -geometry.originY);
  drawItem(ctx, item, palette);
  ctx.restore();
}

export interface InkSelectionLayerOptions extends InkCanvasGeometry {
  item: InkItem | null;
  accent?: string;
  label?: string;
}

/** PDF 页面上的形状选中框：虚线圈选、八个缩放点和尺寸标签。 */
export function renderSelectionLayer(
  canvas: HTMLCanvasElement | null,
  options: InkSelectionLayerOptions,
): void {
  if (!canvas || options.width < 1 || options.height < 1) {
    return;
  }
  const ctx = prepareCanvas(canvas, options.width, options.height, options.dpr);
  if (!ctx) {
    return;
  }
  const item = options.item;
  if (!item) {
    return;
  }
  const shapeBounds = isInkShape(item) ? shapeVisualBounds(item) : null;
  const bounds = shapeBounds
    ? {
        minX: shapeBounds.left,
        minY: shapeBounds.top,
        maxX: shapeBounds.right,
        maxY: shapeBounds.bottom,
      }
    : itemBounds(item);
  if (!bounds) {
    return;
  }
  const accent = options.accent ?? readAccentColor();
  const pad = 6;
  ctx.save();
  ctx.translate(0, -options.originY);
  ctx.strokeStyle = accent;
  ctx.lineWidth = 1;
  ctx.setLineDash([4, 3]);
  ctx.globalAlpha = 0.8;
  ctx.strokeRect(
    bounds.minX - pad,
    bounds.minY - pad,
    Math.max(1, bounds.maxX - bounds.minX + pad * 2),
    Math.max(1, bounds.maxY - bounds.minY + pad * 2),
  );
  ctx.setLineDash([]);
  if (isInkShape(item)) {
    for (const handle of shapeHandles(item)) {
      ctx.beginPath();
      ctx.arc(handle.x, handle.y, 4, 0, Math.PI * 2);
      ctx.fillStyle = "#ffffff";
      ctx.fill();
      ctx.strokeStyle = accent;
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }
  }
  const width = Math.max(1, bounds.maxX - bounds.minX);
  const height = Math.max(1, bounds.maxY - bounds.minY);
  const label =
    options.label ??
    (isInkShape(item) && isOpenShapeKind(item.shape)
      ? "形状 · " + Math.round(Math.hypot(item.x2 - item.x1, item.y2 - item.y1)) + "px"
      : "形状 · " + Math.round(width) + "×" + Math.round(height));
  ctx.font = '10px "Segoe UI", "Microsoft YaHei UI", sans-serif';
  const textWidth = ctx.measureText(label).width;
  const labelX = Math.min(
    Math.max(bounds.minX - pad, 4),
    Math.max(4, options.width - textWidth - 18),
  );
  let labelY = bounds.minY - pad - 22;
  if (labelY < 4) {
    labelY = bounds.maxY + pad + 6;
  }
  ctx.globalAlpha = 0.94;
  ctx.fillStyle = accent;
  ctx.fillRect(labelX, labelY, textWidth + 14, 18);
  ctx.fillStyle = "#ffffff";
  ctx.textBaseline = "middle";
  ctx.fillText(label, labelX + 7, labelY + 9);
  ctx.restore();
}

export function renderOverlayLayer(
  canvas: HTMLCanvasElement | null,
  options: InkOverlayOptions,
): void {
  if (!canvas || options.width < 1 || options.height < 1) {
    return;
  }
  const ctx = prepareCanvas(canvas, options.width, options.height, options.dpr);
  if (!ctx) {
    return;
  }
  ctx.save();
  ctx.translate(0, -options.originY);

  if (options.selectedIds.size > 0) {
    const selected = options.items.filter((item) => options.selectedIds.has(item.id));
    const singles: InkItem[] = [];
    const groups = new Map<string, InkItem[]>();
    for (const item of selected) {
      if (item.groupId) {
        const group = groups.get(item.groupId);
        if (group) {
          group.push(item);
        } else {
          groups.set(item.groupId, [item]);
        }
      } else {
        singles.push(item);
      }
    }
    const boxes: InkBounds[] = [];
    for (const item of singles) {
      const bounds = itemBounds(item);
      if (bounds) {
        boxes.push({
          minX: bounds.minX - 4,
          minY: bounds.minY - 4,
          maxX: bounds.maxX + 4,
          maxY: bounds.maxY + 4,
        });
      }
    }
    for (const group of groups.values()) {
      const bounds = unionBounds(group);
      if (bounds) {
        boxes.push({
          minX: bounds.minX - 4,
          minY: bounds.minY - 4,
          maxX: bounds.maxX + 4,
          maxY: bounds.maxY + 4,
        });
      }
    }
    ctx.save();
    ctx.strokeStyle = options.accent;
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 3]);
    ctx.globalAlpha = 0.55;
    for (const bounds of boxes) {
      ctx.strokeRect(
        bounds.minX,
        bounds.minY,
        Math.max(1, bounds.maxX - bounds.minX),
        Math.max(1, bounds.maxY - bounds.minY),
      );
    }
    const all = unionBounds(selected);
    if (all && boxes.length > 1) {
      ctx.globalAlpha = 0.9;
      ctx.lineWidth = 1.5;
      ctx.setLineDash([6, 4]);
      ctx.strokeRect(
        all.minX - 6,
        all.minY - 6,
        Math.max(1, all.maxX - all.minX + 12),
        Math.max(1, all.maxY - all.minY + 12),
      );
    }
    ctx.restore();
  }

  if (options.lasso && options.lasso.length > 1) {
    const first = options.lasso[0];
    if (first) {
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(first.x, first.y);
      for (let index = 1; index < options.lasso.length; index += 1) {
        const point = options.lasso[index];
        if (point) {
          ctx.lineTo(point.x, point.y);
        }
      }
      ctx.closePath();
      ctx.globalAlpha = 0.1;
      ctx.fillStyle = options.accent;
      ctx.fill();
      ctx.globalAlpha = 0.9;
      ctx.strokeStyle = options.accent;
      ctx.lineWidth = 1.5;
      ctx.setLineDash([5, 4]);
      ctx.stroke();
      ctx.restore();
    }
  }

  if (options.marquee) {
    const bounds = options.marquee;
    if (bounds.maxX - bounds.minX >= 1 && bounds.maxY - bounds.minY >= 1) {
      ctx.save();
      ctx.fillStyle = options.accent;
      ctx.strokeStyle = options.accent;
      ctx.globalAlpha = 0.08;
      ctx.fillRect(bounds.minX, bounds.minY, bounds.maxX - bounds.minX, bounds.maxY - bounds.minY);
      ctx.globalAlpha = 0.85;
      ctx.lineWidth = 1.2;
      ctx.setLineDash([5, 4]);
      ctx.strokeRect(bounds.minX, bounds.minY, bounds.maxX - bounds.minX, bounds.maxY - bounds.minY);
      ctx.restore();
    }
  }

  if (options.eraser) {
    ctx.save();
    ctx.strokeStyle = options.accent;
    ctx.globalAlpha = 0.7;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.arc(options.eraser.x, options.eraser.y, Math.max(2, options.eraserRadius), 0, Math.PI * 2);
    ctx.stroke();
    ctx.globalAlpha = 0.12;
    ctx.fillStyle = options.accent;
    ctx.fill();
    ctx.restore();
  }

  ctx.restore();
}

/** 导出到浅色纸张时使用的固定墨迹调色板，不跟随深色主题。 */
export const LIGHT_INK_PALETTE: Record<string, string> = {
  ink: "#1f1f1f",
  red: "#b04a46",
  orange: "#c07a2c",
  yellow: "#c79a1b",
  green: "#4a7d5a",
  blue: "#3b6ea5",
  purple: "#7a5bb0",
  gray: "#8c8981",
};

export interface InkImageOptions {
  width: number;
  height: number;
  dpr: number;
  /** 当前页内容容器左上角在输出画布中的位置（CSS 像素）。 */
  offsetX?: number;
  offsetY?: number;
  palette?: Record<string, string>;
  blendMode?: GlobalCompositeOperation;
}

/**
 * 把整页墨迹画到一张透明画布上，用于图片/PDF 导出。
 * 与编辑器的分块渲染不同，这里一次绘完，不画选中框、套索和橡皮擦光标。
 */
export function renderInkImage(
  canvas: HTMLCanvasElement,
  items: readonly InkItem[],
  options: InkImageOptions,
): void {
  if (options.width < 1 || options.height < 1) {
    return;
  }
  const ctx = prepareCanvas(canvas, options.width, options.height, options.dpr);
  if (!ctx) {
    return;
  }
  const offsetX = options.offsetX ?? 0;
  const offsetY = options.offsetY ?? 0;
  const palette = options.palette ?? LIGHT_INK_PALETTE;
  ctx.save();
  ctx.translate(offsetX, offsetY);
  if (options.blendMode) {
    ctx.globalCompositeOperation = options.blendMode;
  }
  for (const item of items) {
    if (isCulled(item, -offsetY, options.height, options.width)) {
      continue;
    }
    drawItem(ctx, item, palette);
  }
  ctx.restore();
}

