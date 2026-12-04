/**
 * 手写批注的数据模型。
 *
 * 墨迹以矢量笔画为唯一来源：坐标存放在页面内容坐标系里，与滚动位置、
 * 画布分辨率无关。渲染、缩略图和导出都从这些数据重新绘制。
 */

export const INK_VERSION = 1;

export const INK_COLORS = [
  { id: "ink", cssVar: "--ink-color-ink", labelKey: "editor.ink.colorInk" },
  { id: "red", cssVar: "--ink-color-red", labelKey: "editor.ink.colorRed" },
  { id: "orange", cssVar: "--ink-color-orange", labelKey: "editor.ink.colorOrange" },
  { id: "yellow", cssVar: "--ink-color-yellow", labelKey: "editor.ink.colorYellow" },
  { id: "green", cssVar: "--ink-color-green", labelKey: "editor.ink.colorGreen" },
  { id: "blue", cssVar: "--ink-color-blue", labelKey: "editor.ink.colorBlue" },
  { id: "purple", cssVar: "--ink-color-purple", labelKey: "editor.ink.colorPurple" },
  { id: "gray", cssVar: "--ink-color-gray", labelKey: "editor.ink.colorGray" },
] as const;

export type InkColor = (typeof INK_COLORS)[number]["id"];

export const INK_COLOR_IDS = new Set<string>(INK_COLORS.map((color) => color.id));

export type InkStrokeTool = "pen" | "ballpoint" | "pencil" | "highlighter";
export type InkShapeKind = "line" | "arrow" | "rect" | "ellipse";

/** [x, y, pressure]，pressure 取 0..1。 */
export type InkPoint = [number, number, number];

export interface InkStroke {
  id: string;
  type: "stroke";
  tool: InkStrokeTool;
  color: string;
  size: number;
  points: InkPoint[];
}

export interface InkShape {
  id: string;
  type: "shape";
  shape: InkShapeKind;
  color: string;
  size: number;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export type InkItem = InkStroke | InkShape;

export interface InkDocument {
  version: number;
  items: InkItem[];
}

export interface InkEditorDocument extends InkDocument {
  pageId: string;
  updated: string;
}

export const INK_LIMITS = {
  maxItems: 5000,
  maxPoints: 20000,
  maxCoordinate: 1_000_000,
  minSize: 0.5,
  maxSize: 80,
} as const;

const STROKE_TOOLS: ReadonlySet<string> = new Set(["pen", "ballpoint", "pencil", "highlighter"]);
const SHAPE_KINDS: ReadonlySet<string> = new Set(["line", "arrow", "rect", "ellipse"]);
const HEX_COLOR = /^#[0-9a-f]{3,8}$/i;

let idCounter = 0;

export function createInkId(prefix = "ink"): string {
  idCounter += 1;
  const uuid = globalThis.crypto?.randomUUID?.();
  if (uuid) {
    return prefix + "-" + uuid;
  }
  return prefix + "-" + Date.now().toString(36) + "-" + idCounter.toString(36);
}

export function isInkColor(value: unknown): value is InkColor {
  return typeof value === "string" && INK_COLOR_IDS.has(value);
}

/** 颜色既支持设计令牌名，也向后兼容旧数据里的十六进制值。 */
export function normalizeInkColor(value: unknown): string {
  if (isInkColor(value)) {
    return value;
  }
  if (typeof value === "string" && HEX_COLOR.test(value)) {
    return value;
  }
  return "ink";
}

export function isInkStroke(item: InkItem): item is InkStroke {
  return item.type === "stroke";
}

export function isInkShape(item: InkItem): item is InkShape {
  return item.type === "shape";
}

export function createInkStroke(
  tool: InkStrokeTool,
  color: string,
  size: number,
  points: InkPoint[],
): InkStroke {
  return {
    id: createInkId(tool === "highlighter" ? "hl" : "s"),
    type: "stroke",
    tool,
    color: normalizeInkColor(color),
    size: clampNumber(size, INK_LIMITS.minSize, INK_LIMITS.maxSize, 3),
    points,
  };
}

export function createInkShape(
  shape: InkShapeKind,
  color: string,
  size: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
): InkShape {
  return {
    id: createInkId("sh"),
    type: "shape",
    shape,
    color: normalizeInkColor(color),
    size: clampNumber(size, INK_LIMITS.minSize, INK_LIMITS.maxSize, 2),
    x1,
    y1,
    x2,
    y2,
  };
}

export function countInkItems(items: InkItem[]): number {
  return items.length;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function finite(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function clampNumber(value: number, min: number, max: number, fallback: number): number {
  if (!Number.isFinite(value)) {
    return fallback;
  }
  return Math.min(max, Math.max(min, value));
}

function normalizeCoordinate(value: unknown): number | null {
  const number = finite(value);
  if (number === null) {
    return null;
  }
  return Math.max(-INK_LIMITS.maxCoordinate, Math.min(INK_LIMITS.maxCoordinate, number));
}

function normalizePoint(value: unknown): InkPoint | null {
  if (Array.isArray(value)) {
    if (value.length < 2) {
      return null;
    }
    const x = normalizeCoordinate(value[0]);
    const y = normalizeCoordinate(value[1]);
    if (x === null || y === null) {
      return null;
    }
    const pressure = finite(value[2]);
    return [x, y, clampNumber(pressure ?? 0.5, 0, 1, 0.5)];
  }
  if (isRecord(value)) {
    const x = normalizeCoordinate(value.x);
    const y = normalizeCoordinate(value.y);
    if (x === null || y === null) {
      return null;
    }
    const pressure = finite(value.p);
    return [x, y, clampNumber(pressure ?? 0.5, 0, 1, 0.5)];
  }
  return null;
}

function normalizeId(value: unknown, used: Set<string>): string {
  const raw = typeof value === "string" ? value.trim() : "";
  let id = raw.length > 0 && raw.length <= 120 ? raw : createInkId("i");
  while (used.has(id)) {
    id = createInkId("i");
  }
  used.add(id);
  return id;
}

function parseStroke(record: Record<string, unknown>, used: Set<string>): InkStroke | null {
  const rawPoints = record.points;
  if (!Array.isArray(rawPoints) || rawPoints.length === 0) {
    return null;
  }
  const points: InkPoint[] = [];
  for (const rawPoint of rawPoints) {
    if (points.length >= INK_LIMITS.maxPoints) {
      break;
    }
    const point = normalizePoint(rawPoint);
    if (point) {
      points.push(point);
    }
  }
  if (points.length === 0) {
    return null;
  }
  const tool =
    typeof record.tool === "string" && STROKE_TOOLS.has(record.tool)
      ? (record.tool as InkStrokeTool)
      : "pen";
  const size = finite(record.size);
  return {
    id: normalizeId(record.id, used),
    type: "stroke",
    tool,
    color: normalizeInkColor(record.color),
    size: clampNumber(size ?? 3, INK_LIMITS.minSize, INK_LIMITS.maxSize, 3),
    points,
  };
}

function parseShape(record: Record<string, unknown>, used: Set<string>): InkShape | null {
  if (typeof record.shape !== "string" || !SHAPE_KINDS.has(record.shape)) {
    return null;
  }
  const x1 = normalizeCoordinate(record.x1);
  const y1 = normalizeCoordinate(record.y1);
  const x2 = normalizeCoordinate(record.x2);
  const y2 = normalizeCoordinate(record.y2);
  if (x1 === null || y1 === null || x2 === null || y2 === null) {
    return null;
  }
  const size = finite(record.size);
  return {
    id: normalizeId(record.id, used),
    type: "shape",
    shape: record.shape as InkShapeKind,
    color: normalizeInkColor(record.color),
    size: clampNumber(size ?? 2, INK_LIMITS.minSize, INK_LIMITS.maxSize, 2),
    x1,
    y1,
    x2,
    y2,
  };
}

/**
 * 从磁盘数据恢复笔画。无效条目会被跳过，而不是让整页批注消失。
 */
export function parseInkDocument(value: unknown): InkItem[] {
  let rawItems: unknown[] | null = null;
  if (Array.isArray(value)) {
    rawItems = value;
  } else if (isRecord(value) && Array.isArray(value.items)) {
    rawItems = value.items;
  }
  if (!rawItems) {
    return [];
  }
  const items: InkItem[] = [];
  const usedIds = new Set<string>();
  for (const entry of rawItems) {
    if (items.length >= INK_LIMITS.maxItems) {
      break;
    }
    if (!isRecord(entry)) {
      continue;
    }
    if (entry.type === "shape" || (entry.type === undefined && entry.shape !== undefined)) {
      const shape = parseShape(entry, usedIds);
      if (shape) {
        items.push(shape);
      }
      continue;
    }
    if (Array.isArray(entry.points) || entry.type === "stroke") {
      const stroke = parseStroke(entry, usedIds);
      if (stroke) {
        items.push(stroke);
      }
    }
  }
  return items;
}

function round(value: number, digits: number): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

function serializeItem(item: InkItem): InkItem {
  if (isInkStroke(item)) {
    const points: InkPoint[] = item.points.map((point) => [
      round(point[0], 1),
      round(point[1], 1),
      round(point[2], 2),
    ]);
    return { ...item, size: round(item.size, 1), points };
  }
  return {
    ...item,
    size: round(item.size, 1),
    x1: round(item.x1, 1),
    y1: round(item.y1, 1),
    x2: round(item.x2, 1),
    y2: round(item.y2, 1),
  };
}

/** 写入磁盘前压缩坐标精度，避免高频采样让 ink.json 迅速膨胀。 */
export function serializeInkDocument(items: InkItem[]): InkDocument {
  return {
    version: INK_VERSION,
    items: items.map(serializeItem),
  };
}

