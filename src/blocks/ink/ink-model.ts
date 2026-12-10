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

/** PDF 批注支持的全部形状。虚线是 line + dash 的预设，不单独占一种几何。 */
export const INK_SHAPE_KINDS = [
  "line",
  "double-line",
  "wavy",
  "arrow",
  "arrow-open",
  "arrow-double",
  "arrow-elbow",
  "arrow-curve",
  "rect",
  "square",
  "round-rect",
  "ellipse",
  "circle",
  "triangle",
  "diamond",
  "star",
  "callout",
  "highlight-box",
] as const;

export type InkShapeKind = (typeof INK_SHAPE_KINDS)[number];
export type InkShapeDash = "solid" | "dashed" | "dotted";
export type InkShapeFill = "none" | "soft" | "hatch";
export type InkShapeCap = "none" | "arrow" | "open" | "dot";

export interface InkShapeStyle {
  dash: InkShapeDash;
  double: boolean;
  fill: InkShapeFill;
  startCap: InkShapeCap;
  endCap: InkShapeCap;
  /** 与 size 相同的页面宽度口径（千分之一页宽）。 */
  radius: number;
  text?: string;
}

/** [x, y, pressure]，pressure 取 0..1。 */
export type InkPoint = [number, number, number];

export interface InkStroke {
  id: string;
  /** 同一次连续书写产生的笔画共享分组 id；旧文件没有这个字段。 */
  groupId?: string;
  type: "stroke";
  tool: InkStrokeTool;
  color: string;
  size: number;
  points: InkPoint[];
}

export interface InkShape {
  id: string;
  /** 形状也可参与整组移动；没有分组时视为独立对象。 */
  groupId?: string;
  type: "shape";
  shape: InkShapeKind;
  color: string;
  size: number;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  dash?: InkShapeDash;
  double?: boolean;
  fill?: InkShapeFill;
  startCap?: InkShapeCap;
  endCap?: InkShapeCap;
  radius?: number;
  text?: string;
}

export type InkItem = InkStroke | InkShape;

/**
 * 手写落笔时正文的排版参考。导出 HTML 时用同一组宽度、字号和行高重新排版，
 * 手写坐标才能继续落在原来的文字上。旧文件没有这些字段。
 */
export interface InkDocumentReference {
  width?: number;
  fontSize?: number;
  lineHeight?: number;
  fontFamily?: string;
}

export interface InkDocument extends InkDocumentReference {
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
const SHAPE_KINDS: ReadonlySet<string> = new Set(INK_SHAPE_KINDS);
const SHAPE_DASHES: ReadonlySet<string> = new Set(["solid", "dashed", "dotted"]);
const SHAPE_FILLS: ReadonlySet<string> = new Set(["none", "soft", "hatch"]);
const SHAPE_CAPS: ReadonlySet<string> = new Set(["none", "arrow", "open", "dot"]);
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
  groupId?: string,
): InkStroke {
  return {
    id: createInkId(tool === "highlighter" ? "hl" : "s"),
    type: "stroke",
    tool,
    color: normalizeInkColor(color),
    size: clampNumber(size, INK_LIMITS.minSize, INK_LIMITS.maxSize, 3),
    points,
    ...(groupId ? { groupId } : {}),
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
  style: Partial<InkShapeStyle> = {},
  groupId?: string,
  style: Partial<InkShapeStyle> = {},
): InkShape {
  const merged: InkShapeStyle = { ...defaultShapeStyle(shape), ...style };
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
    ...(groupId ? { groupId } : {}),
    dash: merged.dash,
    double: merged.double,
    fill: merged.fill,
    startCap: merged.startCap,
    endCap: merged.endCap,
    radius: clampNumber(merged.radius, 0, 1000, 12),
    ...(shape === "callout"
      ? { text: (merged.text ?? "").slice(0, 500) || "标注文字" }
      : {}),
  };
}

/** 新建形状时按形状类型带入的默认样式，和原型里的 presetStyle 一致。 */
export function defaultShapeStyle(shape: InkShapeKind): InkShapeStyle {
  const arrowCap: InkShapeCap =
    shape === "arrow-open"
      ? "open"
      : shape === "arrow" ||
          shape === "arrow-double" ||
          shape === "arrow-elbow" ||
          shape === "arrow-curve"
        ? "arrow"
        : "none";
  return {
    dash: "solid",
    double: false,
    fill: shape === "highlight-box" ? "soft" : "none",
    startCap: shape === "arrow-double" ? "arrow" : "none",
    endCap: arrowCap,
    radius: 12,
    ...(shape === "callout" ? { text: "标注文字" } : {}),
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

/** 分组 id 只作为同组条目的键，不允许空值或任意长文本。 */
function normalizeGroupId(value: unknown): string | undefined {
  if (typeof value !== "string") {
    return undefined;
  }
  const id = value.trim();
  if (id.length === 0 || id.length > 120 || !/^[A-Za-z0-9_-]+$/.test(id)) {
    return undefined;
  }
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
  const groupId = normalizeGroupId(record.groupId);
  return {
    id: normalizeId(record.id, used),
    type: "stroke",
    tool,
    color: normalizeInkColor(record.color),
    size: clampNumber(size ?? 3, INK_LIMITS.minSize, INK_LIMITS.maxSize, 3),
    points,
    ...(groupId ? { groupId } : {}),
  };
}

function parseShape(record: Record<string, unknown>, used: Set<string>): InkShape | null {
  if (typeof record.shape !== "string" || !SHAPE_KINDS.has(record.shape)) {
    return null;
  }
  const shape = record.shape as InkShapeKind;
  const x1 = normalizeCoordinate(record.x1);
  const y1 = normalizeCoordinate(record.y1);
  const x2 = normalizeCoordinate(record.x2);
  const y2 = normalizeCoordinate(record.y2);
  if (x1 === null || y1 === null || x2 === null || y2 === null) {
    return null;
  }
  const size = finite(record.size);
  const groupId = normalizeGroupId(record.groupId);
  const defaults = defaultShapeStyle(shape);
  const dash =
    typeof record.dash === "string" && SHAPE_DASHES.has(record.dash)
      ? (record.dash as InkShapeDash)
      : defaults.dash;
  const fill =
    typeof record.fill === "string" && SHAPE_FILLS.has(record.fill)
      ? (record.fill as InkShapeFill)
      : defaults.fill;
  const startCap =
    typeof record.startCap === "string" && SHAPE_CAPS.has(record.startCap)
      ? (record.startCap as InkShapeCap)
      : defaults.startCap;
  const endCap =
    typeof record.endCap === "string" && SHAPE_CAPS.has(record.endCap)
      ? (record.endCap as InkShapeCap)
      : defaults.endCap;
  const radius = finite(record.radius);
  const text = typeof record.text === "string" ? record.text.slice(0, 500) : defaults.text;
  return {
    id: normalizeId(record.id, used),
    type: "shape",
    shape,
    color: normalizeInkColor(record.color),
    size: clampNumber(size ?? 2, INK_LIMITS.minSize, INK_LIMITS.maxSize, 2),
    x1,
    y1,
    x2,
    y2,
    ...(groupId ? { groupId } : {}),
    dash,
    double: record.double === true,
    fill,
    startCap,
    endCap,
    radius: clampNumber(radius ?? defaults.radius, 0, 1000, defaults.radius),
    ...(typeof text === "string" && text.length > 0 ? { text } : {}),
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

const MAX_FONT_FAMILY_LENGTH = 300;

/** 只保留能安全写进 CSS 的字体栈字符，避免旧数据破坏导出样式。 */
function normalizeFontFamily(value: unknown): string | undefined {
  if (typeof value !== "string") {
    return undefined;
  }
  const cleaned = value
    .replace(/[;{}<>\\\r\n\t]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, MAX_FONT_FAMILY_LENGTH);
  return cleaned || undefined;
}

/** 读取旧版没有排版参考的手写文档时返回空对象，调用方自行兜底。 */
export function parseInkReference(value: unknown): InkDocumentReference {
  if (!isRecord(value)) {
    return {};
  }
  const reference: InkDocumentReference = {};
  const width = finite(value.width);
  if (width !== null && width >= 1 && width <= 20_000) {
    reference.width = width;
  }
  const fontSize = finite(value.fontSize);
  if (fontSize !== null && fontSize >= 1 && fontSize <= 200) {
    reference.fontSize = fontSize;
  }
  const lineHeight = finite(value.lineHeight);
  if (lineHeight !== null && lineHeight >= 0.5 && lineHeight <= 5) {
    reference.lineHeight = lineHeight;
  }
  const fontFamily = normalizeFontFamily(value.fontFamily);
  if (fontFamily) {
    reference.fontFamily = fontFamily;
  }
  return reference;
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
  const next: InkShape = {
    ...item,
    size: round(item.size, 1),
    x1: round(item.x1, 1),
    y1: round(item.y1, 1),
    x2: round(item.x2, 1),
    y2: round(item.y2, 1),
  };
  if (typeof next.radius === "number") {
    next.radius = round(next.radius, 1);
  }
  if (typeof next.text === "string") {
    next.text = next.text.slice(0, 500);
  }
  return next;
}

/** 写入磁盘前压缩坐标精度，避免高频采样让 ink.json 迅速膨胀。 */
export function serializeInkDocument(
  items: InkItem[],
  reference: InkDocumentReference = {},
): InkDocument {
  const document: InkDocument = {
    version: INK_VERSION,
    items: items.map(serializeItem),
  };
  const width = finite(reference.width);
  if (width !== null) {
    document.width = round(width, 1);
  }
  const fontSize = finite(reference.fontSize);
  if (fontSize !== null) {
    document.fontSize = round(fontSize, 2);
  }
  const lineHeight = finite(reference.lineHeight);
  if (lineHeight !== null) {
    document.lineHeight = round(lineHeight, 2);
  }
  const fontFamily = normalizeFontFamily(reference.fontFamily);
  if (fontFamily) {
    document.fontFamily = fontFamily;
  }
  return document;
}

