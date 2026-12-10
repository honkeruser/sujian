import {
  isInkShape,
  isInkStroke,
  type InkItem,
  type InkPoint,
} from "./ink-model";
import { shapeVisualBounds } from "./ink-shape";

export interface InkBounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export interface InkPoint2D {
  x: number;
  y: number;
}

export function distanceToSegment(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
): number {
  const dx = bx - ax;
  const dy = by - ay;
  const lengthSquared = dx * dx + dy * dy;
  if (lengthSquared === 0) {
    return Math.hypot(px - ax, py - ay);
  }
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lengthSquared));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

export function itemBounds(item: InkItem): InkBounds | null {
  if (isInkStroke(item)) {
    const points = item.points;
    if (points.length === 0) {
      return null;
    }
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const point of points) {
      if (point[0] < minX) minX = point[0];
      if (point[0] > maxX) maxX = point[0];
      if (point[1] < minY) minY = point[1];
      if (point[1] > maxY) maxY = point[1];
    }
    return { minX, minY, maxX, maxY };
  }
  const box = shapeVisualBounds(item);
  return {
    minX: box.left,
    minY: box.top,
    maxX: box.right,
    maxY: box.bottom,
  };
}

export function unionBounds(items: InkItem[]): InkBounds | null {
  let bounds: InkBounds | null = null;
  for (const item of items) {
    const next = itemBounds(item);
    if (!next) {
      continue;
    }
    if (!bounds) {
      bounds = { ...next };
    } else {
      bounds.minX = Math.min(bounds.minX, next.minX);
      bounds.minY = Math.min(bounds.minY, next.minY);
      bounds.maxX = Math.max(bounds.maxX, next.maxX);
      bounds.maxY = Math.max(bounds.maxY, next.maxY);
    }
  }
  return bounds;
}

export function pointInBounds(x: number, y: number, bounds: InkBounds, padding = 0): boolean {
  return (
    x >= bounds.minX - padding &&
    x <= bounds.maxX + padding &&
    y >= bounds.minY - padding &&
    y <= bounds.maxY + padding
  );
}

export function boundsIntersect(a: InkBounds, b: InkBounds): boolean {
  return !(a.maxX < b.minX || a.minX > b.maxX || a.maxY < b.minY || a.minY > b.maxY);
}

/** 点到包围盒的最短距离；用于判断新笔画是否落在上一组的书写范围内。 */
export function distanceToBounds(x: number, y: number, bounds: InkBounds): number {
  const dx = x < bounds.minX ? bounds.minX - x : x > bounds.maxX ? x - bounds.maxX : 0;
  const dy = y < bounds.minY ? bounds.minY - y : y > bounds.maxY ? y - bounds.maxY : 0;
  return Math.hypot(dx, dy);
}

/** 把命中的任意条目扩展成它所在的整组。旧数据没有 groupId，仍按单笔处理。 */
export function expandSelectionToGroups(
  items: readonly InkItem[],
  ids: ReadonlySet<string>,
): Set<string> {
  const groupIds = new Set<string>();
  for (const item of items) {
    if (item.groupId && ids.has(item.id)) {
      groupIds.add(item.groupId);
    }
  }
  if (groupIds.size === 0) {
    return new Set(ids);
  }
  const expanded = new Set(ids);
  for (const item of items) {
    if (item.groupId && groupIds.has(item.groupId)) {
      expanded.add(item.id);
    }
  }
  return expanded;
}

/**
 * 框选：默认碰到即选。笔画按笔宽外扩，避免边缘只差一两像素就漏选。
 * 分组扩展由调用方负责，保持这里只做几何判断。
 */
export function marqueeSelect(items: readonly InkItem[], bounds: InkBounds): Set<string> {
  const selected = new Set<string>();
  for (const item of items) {
    const itemBox = itemBounds(item);
    if (!itemBox) {
      continue;
    }
    const padding = Math.max(0, item.size / 2 + 1.5);
    if (
      boundsIntersect(bounds, {
        minX: itemBox.minX - padding,
        minY: itemBox.minY - padding,
        maxX: itemBox.maxX + padding,
        maxY: itemBox.maxY + padding,
      })
    ) {
      selected.add(item.id);
    }
  }
  return selected;
}

/**
 * 平移限制在正文内，但只阻止继续越界，不把已经压边的笔画强行推回。
 * page 是正文在墨迹坐标系里的实际范围；无效时不限制。
 */
export function clampInkTranslation(
  bounds: InkBounds | null,
  dx: number,
  dy: number,
  page: InkBounds | null,
  padding = 2,
): { dx: number; dy: number } {
  if (
    !bounds ||
    !page ||
    page.maxX - page.minX < 4 ||
    page.maxY - page.minY < 4
  ) {
    return { dx, dy };
  }
  const left = page.minX + padding;
  const right = page.maxX - padding;
  const top = page.minY + padding;
  const bottom = page.maxY - padding;
  const minDx = bounds.minX < left ? 0 : left - bounds.minX;
  const maxDx = bounds.maxX > right ? 0 : right - bounds.maxX;
  const minDy = bounds.minY < top ? 0 : top - bounds.minY;
  const maxDy = bounds.maxY > bottom ? 0 : bottom - bounds.maxY;
  const clampedX = minDx > maxDx ? 0 : Math.min(maxDx, Math.max(minDx, dx));
  const clampedY = minDy > maxDy ? 0 : Math.min(maxDy, Math.max(minDy, dy));
  return { dx: clampedX, dy: clampedY };
}

function ellipseDistance(
  px: number,
  py: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
): number {
  const cx = (x1 + x2) / 2;
  const cy = (y1 + y2) / 2;
  const rx = Math.abs(x2 - x1) / 2;
  const ry = Math.abs(y2 - y1) / 2;
  if (rx < 0.5 && ry < 0.5) {
    return Math.hypot(px - cx, py - cy);
  }
  if (rx < 0.5) {
    return distanceToSegment(px, py, cx, cy - ry, cx, cy + ry);
  }
  if (ry < 0.5) {
    return distanceToSegment(px, py, cx - rx, cy, cx + rx, cy);
  }
  let best = Infinity;
  const steps = 72;
  let prevX = cx + rx;
  let prevY = cy;
  for (let index = 1; index <= steps; index += 1) {
    const angle = (index / steps) * Math.PI * 2;
    const nextX = cx + Math.cos(angle) * rx;
    const nextY = cy + Math.sin(angle) * ry;
    const distance = distanceToSegment(px, py, prevX, prevY, nextX, nextY);
    if (distance < best) {
      best = distance;
    }
    prevX = nextX;
    prevY = nextY;
  }
  return best;
}

function shapeDistance(px: number, py: number, item: InkItem): number {
  if (!isInkShape(item)) {
    return Infinity;
  }
  if (item.shape === "line" || item.shape === "arrow") {
    return distanceToSegment(px, py, item.x1, item.y1, item.x2, item.y2);
  }
  if (item.shape === "ellipse") {
    return ellipseDistance(px, py, item.x1, item.y1, item.x2, item.y2);
  }
  const left = Math.min(item.x1, item.x2);
  const right = Math.max(item.x1, item.x2);
  const top = Math.min(item.y1, item.y2);
  const bottom = Math.max(item.y1, item.y2);
  return Math.min(
    distanceToSegment(px, py, left, top, right, top),
    distanceToSegment(px, py, right, top, right, bottom),
    distanceToSegment(px, py, right, bottom, left, bottom),
    distanceToSegment(px, py, left, bottom, left, top),
  );
}

/**
 * 命中测试：tolerance 是额外容差（例如橡皮擦半径）。
 * 笔画按折线近似，形状按轮廓计算。
 */
export function hitItem(item: InkItem, x: number, y: number, tolerance = 0): boolean {
  const bounds = itemBounds(item);
  if (!bounds) {
    return false;
  }
  const radius = item.size / 2 + tolerance;
  if (!pointInBounds(x, y, bounds, radius)) {
    return false;
  }
  if (isInkShape(item)) {
    return shapeDistance(x, y, item) <= radius;
  }
  const points = item.points;
  if (points.length === 1) {
    const point = points[0];
    return point ? Math.hypot(x - point[0], y - point[1]) <= radius : false;
  }
  for (let index = 1; index < points.length; index += 1) {
    const a = points[index - 1];
    const b = points[index];
    if (!a || !b) {
      continue;
    }
    if (distanceToSegment(x, y, a[0], a[1], b[0], b[1]) <= radius) {
      return true;
    }
  }
  return false;
}

export function findErasedIds(
  items: InkItem[],
  x: number,
  y: number,
  radius: number,
): Set<string> {
  const erased = new Set<string>();
  for (const item of items) {
    if (hitItem(item, x, y, radius)) {
      erased.add(item.id);
    }
  }
  return erased;
}

export function pointInPolygon(x: number, y: number, polygon: InkPoint2D[]): boolean {
  let inside = false;
  for (let index = 0, previous = polygon.length - 1; index < polygon.length; previous = index, index += 1) {
    const current = polygon[index];
    const last = polygon[previous];
    if (!current || !last) {
      continue;
    }
    const intersects =
      (current.y > y) !== (last.y > y) &&
      x < ((last.x - current.x) * (y - current.y)) / (last.y - current.y) + current.x;
    if (intersects) {
      inside = !inside;
    }
  }
  return inside;
}

function samplePoints(item: InkItem): InkPoint2D[] {
  if (isInkShape(item)) {
    if (item.shape === "line" || item.shape === "arrow") {
      const points: InkPoint2D[] = [];
      const steps = 8;
      for (let index = 0; index <= steps; index += 1) {
        const ratio = index / steps;
        points.push({
          x: item.x1 + (item.x2 - item.x1) * ratio,
          y: item.y1 + (item.y2 - item.y1) * ratio,
        });
      }
      return points;
    }
    if (item.shape === "ellipse") {
      const cx = (item.x1 + item.x2) / 2;
      const cy = (item.y1 + item.y2) / 2;
      const rx = Math.abs(item.x2 - item.x1) / 2;
      const ry = Math.abs(item.y2 - item.y1) / 2;
      const points: InkPoint2D[] = [];
      for (let index = 0; index < 16; index += 1) {
        const angle = (index / 16) * Math.PI * 2;
        points.push({ x: cx + Math.cos(angle) * rx, y: cy + Math.sin(angle) * ry });
      }
      return points;
    }
    const midX = (item.x1 + item.x2) / 2;
    const midY = (item.y1 + item.y2) / 2;
    return [
      { x: item.x1, y: item.y1 },
      { x: midX, y: item.y1 },
      { x: item.x2, y: item.y1 },
      { x: item.x2, y: midY },
      { x: item.x2, y: item.y2 },
      { x: midX, y: item.y2 },
      { x: item.x1, y: item.y2 },
      { x: item.x1, y: midY },
    ];
  }
  const points = item.points;
  if (points.length === 0) {
    return [];
  }
  const maxSamples = 24;
  const step = Math.max(1, Math.floor(points.length / maxSamples));
  const sampled: InkPoint2D[] = [];
  for (let index = 0; index < points.length; index += step) {
    const point = points[index];
    if (point) {
      sampled.push({ x: point[0], y: point[1] });
    }
  }
  const last = points[points.length - 1];
  if (last && (!sampled.length || sampled[sampled.length - 1]?.x !== last[0] || sampled[sampled.length - 1]?.y !== last[1])) {
    sampled.push({ x: last[0], y: last[1] });
  }
  return sampled;
}

export function polygonBounds(polygon: InkPoint2D[]): InkBounds | null {
  if (polygon.length === 0) {
    return null;
  }
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const point of polygon) {
    if (point.x < minX) minX = point.x;
    if (point.x > maxX) maxX = point.x;
    if (point.y < minY) minY = point.y;
    if (point.y > maxY) maxY = point.y;
  }
  return { minX, minY, maxX, maxY };
}

/**
 * 套索选择：包围盒完全在套索内、中心在套索内，或大部分采样点在套索内。
 * 这样既能圈住长笔画，也不会因为一笔跨出套索就完全漏选。
 */
export function lassoSelect(items: InkItem[], polygon: InkPoint2D[]): Set<string> {
  const selected = new Set<string>();
  if (polygon.length < 3) {
    return selected;
  }
  const polyBounds = polygonBounds(polygon);
  if (!polyBounds) {
    return selected;
  }
  for (const item of items) {
    const bounds = itemBounds(item);
    if (!bounds || !boundsIntersect(bounds, polyBounds)) {
      continue;
    }
    const center = {
      x: (bounds.minX + bounds.maxX) / 2,
      y: (bounds.minY + bounds.maxY) / 2,
    };
    if (pointInPolygon(center.x, center.y, polygon)) {
      selected.add(item.id);
      continue;
    }
    const corners = [
      { x: bounds.minX, y: bounds.minY },
      { x: bounds.maxX, y: bounds.minY },
      { x: bounds.maxX, y: bounds.maxY },
      { x: bounds.minX, y: bounds.maxY },
    ];
    if (corners.every((corner) => pointInPolygon(corner.x, corner.y, polygon))) {
      selected.add(item.id);
      continue;
    }
    const samples = samplePoints(item);
    if (samples.length === 0) {
      continue;
    }
    let inside = 0;
    for (const sample of samples) {
      if (pointInPolygon(sample.x, sample.y, polygon)) {
        inside += 1;
      }
    }
    if (inside / samples.length >= 0.7) {
      selected.add(item.id);
    }
  }
  return selected;
}

export function translateItem(item: InkItem, dx: number, dy: number): InkItem {
  if (isInkStroke(item)) {
    const points: InkPoint[] = item.points.map((point) => [
      point[0] + dx,
      point[1] + dy,
      point[2],
    ]);
    return { ...item, points };
  }
  return {
    ...item,
    x1: item.x1 + dx,
    y1: item.y1 + dy,
    x2: item.x2 + dx,
    y2: item.y2 + dy,
  };
}

export function itemsInSelection(items: InkItem[], ids: Set<string>): InkItem[] {
  if (ids.size === 0) {
    return [];
  }
  return items.filter((item) => ids.has(item.id));
}

