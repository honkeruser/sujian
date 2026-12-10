import {
  createInkShape,
  createInkStroke,
  isInkStroke,
  type InkItem,
  type InkPoint,
  type InkShape,
  type InkShapeKind,
  type InkShapeStyle,
  type InkStroke,
  type InkStrokeTool,
} from "../../blocks/ink/ink-model";
import { distanceToSegment } from "../../blocks/ink/ink-geometry";
import {
  isOpenShapeKind,
  shapeBox,
  shapeEndpointInfo,
  shapePathData,
} from "../../blocks/ink/ink-shape";

/** Ink size is stored in per-mille of page width, not CSS pixels. */
export function inkSizeFromScreen(
  screenPx: number,
  zoom: number,
  baseWidth: number,
): number {
  if (!(zoom > 0) || !(baseWidth > 0)) {
    return 4;
  }
  return Math.min(80, Math.max(1, (screenPx * 1000) / (zoom * baseWidth)));
}

export function toPixelItem(item: InkItem, width: number, height: number): InkItem {
  const scale = width / 1000;
  if (isInkStroke(item)) {
    return {
      ...item,
      size: Math.max(0.5, item.size * scale),
      points: item.points.map((point) => [
        point[0] * width,
        point[1] * height,
        point[2],
      ]),
    };
  }
  return {
    ...item,
    size: Math.max(0.5, item.size * scale),
    x1: item.x1 * width,
    y1: item.y1 * height,
    x2: item.x2 * width,
    y2: item.y2 * height,
    radius:
      typeof item.radius === "number" ? Math.max(0, item.radius * scale) : item.radius,
  };
}

export function toPixelItems(
  items: InkItem[],
  width: number,
  height: number,
): InkItem[] {
  return items.map((item) => toPixelItem(item, width, height));
}

export function normalizedPoint(
  box: DOMRect,
  clientX: number,
  clientY: number,
): { x: number; y: number } {
  return {
    x: Math.min(1, Math.max(0, (clientX - box.left) / box.width)),
    y: Math.min(1, Math.max(0, (clientY - box.top) / box.height)),
  };
}

export function makeStroke(
  tool: InkStrokeTool,
  color: string,
  size: number,
  first: InkPoint,
): InkStroke {
  return createInkStroke(tool, color, size, [first]);
}

export function makeArrow(
  color: string,
  size: number,
  start: { x: number; y: number },
  end: { x: number; y: number },
): InkShape {
  return makeShape("arrow", color, size, start, end, {});
}

export function makeShape(
  kind: InkShapeKind,
  color: string,
  size: number,
  start: { x: number; y: number },
  end: { x: number; y: number },
  style: Partial<InkShapeStyle>,
): InkShape {
  return createInkShape(kind, color, size, start.x, start.y, end.x, end.y, style);
}

function strokeHit(
  stroke: InkStroke,
  x: number,
  y: number,
  radius: number,
  width: number,
  height: number,
): boolean {
  const points = stroke.points.map(
    (point) => [point[0] * width, point[1] * height] as const,
  );
  const threshold = radius + (stroke.size / 1000) * width * 0.5;
  if (points.length === 1) {
    const first = points[0];
    return first ? Math.hypot(x - first[0], y - first[1]) <= threshold : false;
  }
  for (let index = 1; index < points.length; index += 1) {
    const previous = points[index - 1];
    const current = points[index];
    if (!previous || !current) {
      continue;
    }
    if (
      distanceToSegment(x, y, previous[0], previous[1], current[0], current[1]) <=
      threshold
    ) {
      return true;
    }
  }
  return false;
}

function shapeHit(
  shape: InkShape,
  x: number,
  y: number,
  radius: number,
  width: number,
  height: number,
): boolean {
  const pixel = toPixelItem(shape, width, height);
  if (isInkStroke(pixel)) {
    return false;
  }
  const data = shapePathData(pixel);
  if (!data) {
    return false;
  }
  const threshold = radius + pixel.size * 0.5;
  const context = hitContext();
  if (context && typeof Path2D !== "undefined") {
    const path = new Path2D(data);
    context.lineWidth = Math.max(6, pixel.size + 8 + radius * 2);
    if (isOpenShapeKind(pixel.shape)) {
      return context.isPointInStroke(path, x, y);
    }
    if (
      pixel.fill !== "none" ||
      pixel.shape === "callout" ||
      pixel.shape === "highlight-box"
    ) {
      if (context.isPointInPath(path, x, y)) {
        return true;
      }
    }
    if (context.isPointInStroke(path, x, y)) {
      return true;
    }
  }
  if (isOpenShapeKind(pixel.shape)) {
    const info = shapeEndpointInfo(pixel);
    const slack = Math.max(10, threshold);
    return (
      Math.hypot(x - info.start.x, y - info.start.y) <= slack ||
      Math.hypot(x - info.end.x, y - info.end.y) <= slack
    );
  }
  const box = shapeBox(pixel);
  return (
    x >= box.left - threshold &&
    x <= box.right + threshold &&
    y >= box.top - threshold &&
    y <= box.bottom + threshold
  );
}

let hitCanvas: HTMLCanvasElement | null = null;

function hitContext(): CanvasRenderingContext2D | null {
  if (typeof document === "undefined") {
    return null;
  }
  if (!hitCanvas) {
    hitCanvas = document.createElement("canvas");
  }
  return hitCanvas.getContext("2d");
}

export function hitTestItems(
  items: InkItem[],
  x: number,
  y: number,
  radius: number,
  width: number,
  height: number,
): string[] {
  const hits: string[] = [];
  for (const item of items) {
    const hit = isInkStroke(item)
      ? strokeHit(item, x, y, radius, width, height)
      : shapeHit(item, x, y, radius, width, height);
    if (hit) {
      hits.push(item.id);
    }
  }
  return hits;
}

/** 形状工具点击时取最上层命中项。 */
export function hitTestTopItem(
  items: InkItem[],
  x: number,
  y: number,
  radius: number,
  width: number,
  height: number,
): InkItem | null {
  const hits = hitTestItems(items, x, y, radius, width, height);
  return hits.length > 0 ? items.find((item) => item.id === hits[hits.length - 1]) ?? null : null;
}

export function removeItems(items: InkItem[], ids: ReadonlySet<string>): InkItem[] {
  if (ids.size === 0) {
    return items;
  }
  return items.filter((item) => !ids.has(item.id));
}

export function noteNumbers(notes: { id: string; createdAt: string }[]): Map<string, number> {
  const sorted = [...notes].sort((left, right) =>
    left.createdAt.localeCompare(right.createdAt),
  );
  const result = new Map<string, number>();
  sorted.forEach((note, index) => {
    result.set(note.id, index + 1);
  });
  return result;
}

export function pageLabel(page: number, total: number): string {
  return "第 " + page + " 页 / 共 " + total + " 页";
}

