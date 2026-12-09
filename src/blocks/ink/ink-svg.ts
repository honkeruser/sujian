import { getStroke } from "perfect-freehand";

import { itemBounds } from "./ink-geometry";
import {
  LIGHT_INK_PALETTE,
  inkArrowHeadPoints,
  inkStrokeAlpha,
  resolveInkColor,
  strokeOptions,
} from "./ink-render";
import {
  isInkShape,
  isInkStroke,
  type InkItem,
  type InkShape,
  type InkStroke,
} from "./ink-model";

/** 底部安全边距：笔尖和荧光笔边缘不能贴到裁切线。 */
export const INK_SVG_PADDING = 24;

export interface InkSvgOptions {
  /** 手写坐标对应的正文宽度（CSS 像素），SVG 按 1:1 输出。 */
  width: number;
  /** 正文已知高度；SVG 至少覆盖到这里。 */
  height?: number;
  /** 浅色导出调色板，默认固定浅色纸面调色板。 */
  palette?: Record<string, string>;
  /** 底部安全边距。 */
  padding?: number;
  /**
   * 分页导出用的精确裁切框。设置后 SVG 高度严格等于 height，
   * 超出裁切框的笔画由 clipPath 裁掉，跨页笔画因此在两页各显示一部分。
   */
  clip?: { id: string; width?: number; height: number };
}

function format(value: number): string {
  if (!Number.isFinite(value)) {
    return "0";
  }
  return String(Math.round(value * 100) / 100);
}

function escapeAttribute(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/"/g, "&quot;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function safeSize(value: number, fallback: number): number {
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

function opacityAttribute(alpha: number): string {
  return alpha >= 0.999 ? "" : ' opacity="' + format(alpha) + '"';
}

function strokePoints(stroke: InkStroke): Array<[number, number, number]> {
  const points: Array<[number, number, number]> = [];
  for (const point of stroke.points) {
    if (!Number.isFinite(point[0]) || !Number.isFinite(point[1])) {
      continue;
    }
    const pressure = Number.isFinite(point[2])
      ? Math.min(1, Math.max(0, point[2]))
      : 0.5;
    points.push([point[0], point[1], pressure]);
  }
  return points;
}

function strokePathData(stroke: InkStroke): string {
  const points = strokePoints(stroke);
  if (points.length < 2) {
    return "";
  }
  const outline = getStroke(points, strokeOptions(stroke));
  const first = outline[0];
  if (!first) {
    return "";
  }
  let data = "M " + format(first[0]) + " " + format(first[1]);
  for (let index = 1; index < outline.length; index += 1) {
    const point = outline[index];
    if (!point) {
      continue;
    }
    data += " L " + format(point[0]) + " " + format(point[1]);
  }
  return data + " Z";
}

function strokeElement(
  stroke: InkStroke,
  palette: Record<string, string>,
): string {
  const points = strokePoints(stroke);
  if (points.length === 0) {
    return "";
  }
  const color = escapeAttribute(resolveInkColor(stroke.color, palette));
  const blend =
    stroke.tool === "highlighter"
      ? ' style="mix-blend-mode:multiply"'
      : "";
  const open =
    '<g data-ink-tool="' +
    escapeAttribute(stroke.tool) +
    '"' +
    opacityAttribute(inkStrokeAlpha(stroke)) +
    blend +
    ">";
  if (points.length === 1) {
    const point = points[0];
    if (!point) {
      return "";
    }
    const radius = Math.max(0.6, safeSize(stroke.size, 3) * 0.45);
    return (
      open +
      '<circle cx="' +
      format(point[0]) +
      '" cy="' +
      format(point[1]) +
      '" r="' +
      format(radius) +
      '" fill="' +
      color +
      '"/></g>'
    );
  }
  const data = strokePathData(stroke);
  if (!data) {
    return "";
  }
  return open + '<path d="' + data + '" fill="' + color + '"/></g>';
}

function shapeElement(
  shape: InkShape,
  palette: Record<string, string>,
): string {
  const dx = shape.x2 - shape.x1;
  const dy = shape.y2 - shape.y1;
  const color = escapeAttribute(resolveInkColor(shape.color, palette));
  const width = Math.max(0.5, safeSize(shape.size, 2));
  const common =
    ' fill="none" stroke="' +
    color +
    '" stroke-width="' +
    format(width) +
    '" stroke-linecap="round" stroke-linejoin="round"';
  if (shape.shape === "line" || shape.shape === "arrow") {
    if (Math.hypot(dx, dy) < 1) {
      return "";
    }
    const line =
      '<line x1="' +
      format(shape.x1) +
      '" y1="' +
      format(shape.y1) +
      '" x2="' +
      format(shape.x2) +
      '" y2="' +
      format(shape.y2) +
      '"/>';
    if (shape.shape !== "arrow") {
      return "<g" + common + ">" + line + "</g>";
    }
    const head = inkArrowHeadPoints(shape);
    if (head.length < 3) {
      return "<g" + common + ">" + line + "</g>";
    }
    const polygon = head
      .map((point) => format(point.x) + "," + format(point.y))
      .join(" ");
    return (
      "<g" +
      common +
      ">" +
      line +
      '<polygon points="' +
      polygon +
      '" fill="' +
      color +
      '" stroke="none"/></g>'
    );
  }
  if (shape.shape === "rect") {
    const left = Math.min(shape.x1, shape.x2);
    const top = Math.min(shape.y1, shape.y2);
    const rectWidth = Math.abs(dx);
    const rectHeight = Math.abs(dy);
    if (rectWidth <= 0 || rectHeight <= 0) {
      return "";
    }
    return (
      "<g" +
      common +
      ">" +
      '<rect x="' +
      format(left) +
      '" y="' +
      format(top) +
      '" width="' +
      format(rectWidth) +
      '" height="' +
      format(rectHeight) +
      '"/></g>'
    );
  }
  const cx = (shape.x1 + shape.x2) / 2;
  const cy = (shape.y1 + shape.y2) / 2;
  const rx = Math.abs(dx) / 2;
  const ry = Math.abs(dy) / 2;
  if (rx <= 0 || ry <= 0) {
    return "";
  }
  return (
    "<g" +
    common +
    ">" +
    '<ellipse cx="' +
    format(cx) +
    '" cy="' +
    format(cy) +
    '" rx="' +
    format(rx) +
    '" ry="' +
    format(ry) +
    '"/></g>'
  );
}

/** 墨迹最低点加安全边距，用于设置导出正文的最小高度。 */
export function inkSvgHeight(
  items: readonly InkItem[],
  padding = INK_SVG_PADDING,
): number {
  let bottom = 0;
  for (const item of items) {
    const bounds = itemBounds(item);
    if (!bounds) {
      continue;
    }
    const size = Number.isFinite(item.size) ? item.size : 0;
    bottom = Math.max(bottom, bounds.maxY + size);
  }
  return Math.max(0, Math.ceil(bottom + Math.max(0, padding)));
}

/**
 * 把整页墨迹转成离线可用的 SVG。坐标与页面内容坐标 1:1，不上采样也不缩放。
 * 空墨迹返回空字符串，由调用方决定是否插入覆盖层。
 */
export function inkToSvg(
  items: readonly InkItem[],
  options: InkSvgOptions,
): string {
  if (items.length === 0) {
    return "";
  }
  const width = safeSize(options.width, 0);
  if (width <= 0) {
    return "";
  }
  const padding = options.padding ?? INK_SVG_PADDING;
  const minimum =
    options.height !== undefined && Number.isFinite(options.height)
      ? Math.max(0, options.height)
      : 0;
  const clip = options.clip;
  const clipHeight =
    clip && Number.isFinite(clip.height) && clip.height > 0
      ? Math.max(1, clip.height)
      : null;
  const height =
    clipHeight ?? Math.max(1, inkSvgHeight(items, padding), minimum);
  const clipWidth =
    clip && clip.width !== undefined && Number.isFinite(clip.width) && clip.width > 0
      ? clip.width
      : width;
  const palette = options.palette ?? LIGHT_INK_PALETTE;
  const parts: string[] = [];
  for (const item of items) {
    const rendered = isInkStroke(item)
      ? strokeElement(item, palette)
      : isInkShape(item)
        ? shapeElement(item, palette)
        : "";
    if (rendered) {
      parts.push(rendered);
    }
  }
  if (parts.length === 0) {
    return "";
  }
  const clipId = clip ? escapeAttribute(clip.id) : "";
  const defs = clip
    ? '<defs><clipPath id="' +
      clipId +
      '"><rect x="0" y="0" width="' +
      format(clipWidth) +
      '" height="' +
      format(height) +
      '"/></clipPath></defs>'
    : "";
  const content = clip
    ? '<g clip-path="url(#' + clipId + ')">' + parts.join("") + "</g>"
    : parts.join("");
  return (
    '<svg xmlns="http://www.w3.org/2000/svg" class="sujian-export-ink"' +
    ' width="' +
    format(width) +
    '" height="' +
    format(height) +
    '" viewBox="0 0 ' +
    format(width) +
    " " +
    format(height) +
    '" aria-hidden="true" data-ink-svg="true"' +
    ' style="position:absolute;left:0;top:0;pointer-events:none;mix-blend-mode:multiply">' +
    defs +
    content +
    "</svg>"
  );
}

