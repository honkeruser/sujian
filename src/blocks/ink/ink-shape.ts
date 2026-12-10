import type {
  InkShape,
  InkShapeCap,
  InkShapeKind,
} from "./ink-model";

export interface InkShapeBox {
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
  cx: number;
  cy: number;
}

export interface InkShapeHandle {
  id: string;
  x: number;
  y: number;
  cursor: string;
}

export interface InkShapeCapPaint {
  data: string;
  fill: boolean;
}

const OPEN_KINDS: ReadonlySet<InkShapeKind> = new Set([
  "line",
  "double-line",
  "wavy",
  "arrow",
  "arrow-open",
  "arrow-double",
  "arrow-elbow",
  "arrow-curve",
]);

const CAP_KINDS: ReadonlySet<InkShapeKind> = new Set([
  "line",
  "arrow",
  "arrow-open",
  "arrow-double",
  "arrow-elbow",
  "arrow-curve",
]);

const FILL_KINDS: ReadonlySet<InkShapeKind> = new Set([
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
]);

const DOUBLE_KINDS: ReadonlySet<InkShapeKind> = new Set([
  "line",
  "rect",
  "square",
  "round-rect",
  "ellipse",
  "circle",
  "triangle",
  "diamond",
  "star",
  "callout",
]);

const MIN_SHAPE_SIZE = 2;

function num(value: number): string {
  if (!Number.isFinite(value)) {
    return "0";
  }
  return String(Math.round(value * 100) / 100);
}

export function isOpenShapeKind(kind: InkShapeKind): boolean {
  return OPEN_KINDS.has(kind);
}

export function supportsShapeCaps(kind: InkShapeKind): boolean {
  return CAP_KINDS.has(kind);
}

export function supportsShapeFill(kind: InkShapeKind): boolean {
  return FILL_KINDS.has(kind);
}

export function supportsShapeDouble(kind: InkShapeKind): boolean {
  return DOUBLE_KINDS.has(kind);
}

export function shapeBox(shape: InkShape): InkShapeBox {
  const left = Math.min(shape.x1, shape.x2);
  const top = Math.min(shape.y1, shape.y2);
  const right = Math.max(shape.x1, shape.x2);
  const bottom = Math.max(shape.y1, shape.y2);
  return {
    left,
    top,
    right,
    bottom,
    width: right - left,
    height: bottom - top,
    cx: (left + right) / 2,
    cy: (top + bottom) / 2,
  };
}

/** 标注框的尾巴会伸到包围盒下方，命中与导出的安全边距要算上。 */
export function shapeVisualBounds(shape: InkShape): InkShapeBox {
  const box = shapeBox(shape);
  if (shape.shape !== "callout") {
    return box;
  }
  const bottom = Math.max(box.bottom, box.bottom + Math.min(18, Math.max(10, box.height * 0.28)));
  return { ...box, bottom, height: bottom - box.top };
}

function roundRectPath(x: number, y: number, width: number, height: number, radius: number): string {
  const r = Math.max(0, Math.min(radius, width / 2, height / 2));
  const right = x + width;
  const bottom = y + height;
  return (
    "M " + num(x + r) + " " + num(y) +
    " L " + num(right - r) + " " + num(y) +
    " Q " + num(right) + " " + num(y) + " " + num(right) + " " + num(y + r) +
    " L " + num(right) + " " + num(bottom - r) +
    " Q " + num(right) + " " + num(bottom) + " " + num(right - r) + " " + num(bottom) +
    " L " + num(x + r) + " " + num(bottom) +
    " Q " + num(x) + " " + num(bottom) + " " + num(x) + " " + num(bottom - r) +
    " L " + num(x) + " " + num(y + r) +
    " Q " + num(x) + " " + num(y) + " " + num(x + r) + " " + num(y) +
    " Z"
  );
}

function ellipsePath(cx: number, cy: number, rx: number, ry: number): string {
  const k = 0.5522847498307936;
  const ox = rx * k;
  const oy = ry * k;
  return (
    "M " + num(cx - rx) + " " + num(cy) +
    " C " + num(cx - rx) + " " + num(cy - oy) + " " + num(cx - ox) + " " + num(cy - ry) + " " + num(cx) + " " + num(cy - ry) +
    " C " + num(cx + ox) + " " + num(cy - ry) + " " + num(cx + rx) + " " + num(cy - oy) + " " + num(cx + rx) + " " + num(cy) +
    " C " + num(cx + rx) + " " + num(cy + oy) + " " + num(cx + ox) + " " + num(cy + ry) + " " + num(cx) + " " + num(cy + ry) +
    " C " + num(cx - ox) + " " + num(cy + ry) + " " + num(cx - rx) + " " + num(cy + oy) + " " + num(cx - rx) + " " + num(cy) +
    " Z"
  );
}

function curveControl(shape: InkShape): { x: number; y: number } {
  const dx = shape.x2 - shape.x1;
  const dy = shape.y2 - shape.y1;
  const length = Math.hypot(dx, dy) || 1;
  const offset = Math.min(120, length * 0.28);
  return {
    x: (shape.x1 + shape.x2) / 2 - (dy / length) * offset,
    y: (shape.y1 + shape.y2) / 2 + (dx / length) * offset,
  };
}

/**
 * 19 种预设共用这一份路径数据：Canvas 用 Path2D 读取，SVG 直接写 d 属性，
 * 命中测试也用同一个 Path2D，三个位置不会再各画各的。
 */
export function shapePathData(shape: InkShape): string {
  const box = shapeBox(shape);
  const width = Math.max(0.01, box.width);
  const height = Math.max(0.01, box.height);
  const size = Math.max(0.5, Number.isFinite(shape.size) ? shape.size : 2);
  switch (shape.shape) {
    case "line":
    case "arrow":
    case "arrow-open":
    case "arrow-double":
      if (Math.hypot(shape.x2 - shape.x1, shape.y2 - shape.y1) < 1) {
        return "";
      }
      return "M " + num(shape.x1) + " " + num(shape.y1) + " L " + num(shape.x2) + " " + num(shape.y2);
    case "double-line": {
      const length = Math.hypot(shape.x2 - shape.x1, shape.y2 - shape.y1);
      if (length < 1) {
        return "";
      }
      const gap = Math.max(1.6, size * 1.5);
      const nx = (-(shape.y2 - shape.y1) / length) * gap;
      const ny = ((shape.x2 - shape.x1) / length) * gap;
      return (
        "M " + num(shape.x1 + nx) + " " + num(shape.y1 + ny) +
        " L " + num(shape.x2 + nx) + " " + num(shape.y2 + ny) +
        " M " + num(shape.x1 - nx) + " " + num(shape.y1 - ny) +
        " L " + num(shape.x2 - nx) + " " + num(shape.y2 - ny)
      );
    }
    case "wavy": {
      const length = Math.hypot(shape.x2 - shape.x1, shape.y2 - shape.y1);
      if (length < 1) {
        return "";
      }
      const ux = (shape.x2 - shape.x1) / length;
      const uy = (shape.y2 - shape.y1) / length;
      const px = -uy;
      const py = ux;
      const amplitude = Math.max(2, size * 1.2);
      const period = 16;
      const steps = Math.max(10, Math.ceil(length / 3));
      const parts: string[] = [];
      for (let index = 0; index <= steps; index += 1) {
        const t = index / steps;
        const wave =
          Math.sin((t * length / period) * Math.PI * 2) * amplitude * Math.sin(Math.PI * t);
        const x = shape.x1 + (shape.x2 - shape.x1) * t + px * wave;
        const y = shape.y1 + (shape.y2 - shape.y1) * t + py * wave;
        parts.push((index === 0 ? "M " : "L ") + num(x) + " " + num(y));
      }
      return parts.join(" ");
    }
    case "arrow-elbow": {
      const useX = Math.abs(shape.x2 - shape.x1) >= Math.abs(shape.y2 - shape.y1);
      const cx = useX ? shape.x2 : shape.x1;
      const cy = useX ? shape.y1 : shape.y2;
      return (
        "M " + num(shape.x1) + " " + num(shape.y1) +
        " L " + num(cx) + " " + num(cy) +
        " L " + num(shape.x2) + " " + num(shape.y2)
      );
    }
    case "arrow-curve": {
      if (Math.hypot(shape.x2 - shape.x1, shape.y2 - shape.y1) < 1) {
        return "";
      }
      const control = curveControl(shape);
      return (
        "M " + num(shape.x1) + " " + num(shape.y1) +
        " Q " + num(control.x) + " " + num(control.y) + " " + num(shape.x2) + " " + num(shape.y2)
      );
    }
    case "rect":
    case "square":
    case "highlight-box":
      if (box.width <= 0 || box.height <= 0) {
        return "";
      }
      return (
        "M " + num(box.left) + " " + num(box.top) +
        " L " + num(box.right) + " " + num(box.top) +
        " L " + num(box.right) + " " + num(box.bottom) +
        " L " + num(box.left) + " " + num(box.bottom) +
        " Z"
      );
    case "round-rect":
      if (box.width <= 0 || box.height <= 0) {
        return "";
      }
      return roundRectPath(box.left, box.top, width, height, shape.radius ?? 12);
    case "ellipse":
    case "circle":
      if (box.width <= 0 || box.height <= 0) {
        return "";
      }
      return ellipsePath(box.cx, box.cy, box.width / 2, box.height / 2);
    case "triangle":
      if (box.width <= 0 || box.height <= 0) {
        return "";
      }
      return (
        "M " + num(box.cx) + " " + num(box.top) +
        " L " + num(box.right) + " " + num(box.bottom) +
        " L " + num(box.left) + " " + num(box.bottom) +
        " Z"
      );
    case "diamond":
      if (box.width <= 0 || box.height <= 0) {
        return "";
      }
      return (
        "M " + num(box.cx) + " " + num(box.top) +
        " L " + num(box.right) + " " + num(box.cy) +
        " L " + num(box.cx) + " " + num(box.bottom) +
        " L " + num(box.left) + " " + num(box.cy) +
        " Z"
      );
    case "star": {
      if (box.width <= 0 || box.height <= 0) {
        return "";
      }
      const outer = Math.min(box.width, box.height) / 2;
      const inner = outer * 0.42;
      const parts: string[] = [];
      for (let index = 0; index < 10; index += 1) {
        const angle = -Math.PI / 2 + (index * Math.PI) / 5;
        const radius = index % 2 === 0 ? outer : inner;
        const x = box.cx + Math.cos(angle) * radius;
        const y = box.cy + Math.sin(angle) * radius;
        parts.push((index === 0 ? "M " : "L ") + num(x) + " " + num(y));
      }
      return parts.join(" ") + " Z";
    }
    case "callout": {
      if (box.width <= 0 || box.height <= 0) {
        return "";
      }
      const radius = Math.min(shape.radius ?? 12, Math.min(box.width, box.height) / 2, 18);
      const tailX = box.left + Math.min(26, Math.max(16, box.width * 0.16));
      const tailBottom = box.bottom + Math.min(18, Math.max(10, box.height * 0.28));
      return (
        roundRectPath(box.left, box.top, width, height, radius) +
        " M " + num(tailX) + " " + num(box.bottom - 1) +
        " L " + num(box.left + 8) + " " + num(tailBottom) +
        " L " + num(tailX + 14) + " " + num(box.bottom - 1) +
        " Z"
      );
    }
    default:
      return "M " + num(shape.x1) + " " + num(shape.y1) + " L " + num(shape.x2) + " " + num(shape.y2);
  }
}

export function shapeEndpointInfo(shape: InkShape): {
  start: { x: number; y: number };
  end: { x: number; y: number };
  startAngle: number;
  endAngle: number;
} {
  if (shape.shape === "arrow-elbow") {
    const useX = Math.abs(shape.x2 - shape.x1) >= Math.abs(shape.y2 - shape.y1);
    const cx = useX ? shape.x2 : shape.x1;
    const cy = useX ? shape.y1 : shape.y2;
    return {
      start: { x: shape.x1, y: shape.y1 },
      end: { x: shape.x2, y: shape.y2 },
      startAngle: Math.atan2(cy - shape.y1, cx - shape.x1),
      endAngle: Math.atan2(shape.y2 - cy, shape.x2 - cx),
    };
  }
  if (shape.shape === "arrow-curve") {
    const control = curveControl(shape);
    return {
      start: { x: shape.x1, y: shape.y1 },
      end: { x: shape.x2, y: shape.y2 },
      startAngle: Math.atan2(control.y - shape.y1, control.x - shape.x1),
      endAngle: Math.atan2(shape.y2 - control.y, shape.x2 - control.x),
    };
  }
  const angle = Math.atan2(shape.y2 - shape.y1, shape.x2 - shape.x1);
  return {
    start: { x: shape.x1, y: shape.y1 },
    end: { x: shape.x2, y: shape.y2 },
    startAngle: angle,
    endAngle: angle,
  };
}

export function shapeCapPaint(
  shape: InkShape,
  cap: InkShapeCap | undefined,
  atStart: boolean,
): InkShapeCapPaint | null {
  if (!cap || cap === "none") {
    return null;
  }
  const info = shapeEndpointInfo(shape);
  const point = atStart ? info.start : info.end;
  const angle = atStart ? info.startAngle + Math.PI : info.endAngle;
  const size = Math.max(9, shape.size * 4);
  if (cap === "dot") {
    const radius = Math.max(2.4, shape.size * 1.4);
    return {
      data:
        "M " + num(point.x + radius) + " " + num(point.y) +
        " A " + num(radius) + " " + num(radius) + " 0 1 0 " + num(point.x - radius) + " " + num(point.y) +
        " A " + num(radius) + " " + num(radius) + " 0 1 0 " + num(point.x + radius) + " " + num(point.y) +
        " Z",
      fill: true,
    };
  }
  const wing = 0.44;
  const p1x = point.x - size * Math.cos(angle - wing);
  const p1y = point.y - size * Math.sin(angle - wing);
  const p2x = point.x - size * Math.cos(angle + wing);
  const p2y = point.y - size * Math.sin(angle + wing);
  if (cap === "open") {
    return {
      data:
        "M " + num(p1x) + " " + num(p1y) +
        " L " + num(point.x) + " " + num(point.y) +
        " L " + num(p2x) + " " + num(p2y),
      fill: false,
    };
  }
  return {
    data:
      "M " + num(point.x) + " " + num(point.y) +
      " L " + num(p1x) + " " + num(p1y) +
      " L " + num(p2x) + " " + num(p2y) +
      " Z",
    fill: true,
  };
}

export function shapeHandles(shape: InkShape): InkShapeHandle[] {
  if (isOpenShapeKind(shape.shape)) {
    return [
      { id: "start", x: shape.x1, y: shape.y1, cursor: "crosshair" },
      { id: "end", x: shape.x2, y: shape.y2, cursor: "crosshair" },
    ];
  }
  const box = shapeBox(shape);
  return [
    { id: "nw", x: box.left, y: box.top, cursor: "nwse-resize" },
    { id: "n", x: box.cx, y: box.top, cursor: "ns-resize" },
    { id: "ne", x: box.right, y: box.top, cursor: "nesw-resize" },
    { id: "e", x: box.right, y: box.cy, cursor: "ew-resize" },
    { id: "se", x: box.right, y: box.bottom, cursor: "nwse-resize" },
    { id: "s", x: box.cx, y: box.bottom, cursor: "ns-resize" },
    { id: "sw", x: box.left, y: box.bottom, cursor: "nesw-resize" },
    { id: "w", x: box.left, y: box.cy, cursor: "ew-resize" },
  ];
}

export function constrainShapePoint(
  kind: InkShapeKind,
  start: { x: number; y: number },
  point: { x: number; y: number },
  shift: boolean,
  alt: boolean,
): { x1: number; y1: number; x2: number; y2: number } {
  let dx = point.x - start.x;
  let dy = point.y - start.y;
  if (shift) {
    if (isOpenShapeKind(kind)) {
      const length = Math.hypot(dx, dy);
      const angle = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4);
      dx = Math.cos(angle) * length;
      dy = Math.sin(angle) * length;
    } else {
      const side = Math.max(Math.abs(dx), Math.abs(dy));
      dx = (dx < 0 ? -1 : 1) * side;
      dy = (dy < 0 ? -1 : 1) * side;
    }
  }
  if (kind === "square" || kind === "circle") {
    const side = Math.max(Math.abs(dx), Math.abs(dy));
    dx = (dx < 0 ? -1 : 1) * side;
    dy = (dy < 0 ? -1 : 1) * side;
  }
  if (alt) {
    return { x1: start.x - dx, y1: start.y - dy, x2: start.x + dx, y2: start.y + dy };
  }
  return { x1: start.x, y1: start.y, x2: start.x + dx, y2: start.y + dy };
}

/** 像素坐标下按八个控制点缩放；返回新的像素坐标形状。 */
export function resizeShapePixels(
  origin: InkShape,
  handle: string,
  point: { x: number; y: number },
  shift: boolean,
): InkShape {
  if (isOpenShapeKind(origin.shape)) {
    let x1 = origin.x1;
    let y1 = origin.y1;
    let x2 = origin.x2;
    let y2 = origin.y2;
    if (handle === "start") {
      x1 = point.x;
      y1 = point.y;
    } else {
      x2 = point.x;
      y2 = point.y;
    }
    if (shift) {
      const anchorX = handle === "start" ? x2 : x1;
      const anchorY = handle === "start" ? y2 : y1;
      const dx = (handle === "start" ? x1 : x2) - anchorX;
      const dy = (handle === "start" ? y1 : y2) - anchorY;
      const length = Math.hypot(dx, dy) || 1;
      const angle = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4);
      const nextX = anchorX + Math.cos(angle) * length;
      const nextY = anchorY + Math.sin(angle) * length;
      if (handle === "start") {
        x1 = nextX;
        y1 = nextY;
      } else {
        x2 = nextX;
        y2 = nextY;
      }
    }
    return { ...origin, x1, y1, x2, y2 };
  }

  const box = shapeBox(origin);
  let left = box.left;
  let right = box.right;
  let top = box.top;
  let bottom = box.bottom;
  if (handle.includes("w")) {
    left = point.x;
  }
  if (handle.includes("e")) {
    right = point.x;
  }
  if (handle.includes("n")) {
    top = point.y;
  }
  if (handle.includes("s")) {
    bottom = point.y;
  }
  if (shift && (handle === "nw" || handle === "ne" || handle === "sw" || handle === "se")) {
    const aspect = box.width / Math.max(1, box.height);
    let width = right - left;
    let height = bottom - top;
    if (width / Math.max(1, height) > aspect) {
      height = width / aspect;
    } else {
      width = height * aspect;
    }
    if (handle.includes("w")) {
      left = right - width;
    } else {
      right = left + width;
    }
    if (handle.includes("n")) {
      top = bottom - height;
    } else {
      bottom = top + height;
    }
  }
  if (origin.shape === "square" || origin.shape === "circle") {
    const side = Math.max(right - left, bottom - top);
    if (handle === "n" || handle === "s") {
      const cx = (left + right) / 2;
      left = cx - side / 2;
      right = cx + side / 2;
    } else if (handle === "e" || handle === "w") {
      const cy = (top + bottom) / 2;
      top = cy - side / 2;
      bottom = cy + side / 2;
    } else {
      left = handle.includes("w") ? right - side : left;
      right = handle.includes("e") ? left + side : right;
      top = handle.includes("n") ? bottom - side : top;
      bottom = handle.includes("s") ? top + side : bottom;
    }
  }
  if (right - left < MIN_SHAPE_SIZE) {
    if (handle.includes("w")) {
      left = right - MIN_SHAPE_SIZE;
    } else {
      right = left + MIN_SHAPE_SIZE;
    }
  }
  if (bottom - top < MIN_SHAPE_SIZE) {
    if (handle.includes("n")) {
      top = bottom - MIN_SHAPE_SIZE;
    } else {
      bottom = top + MIN_SHAPE_SIZE;
    }
  }
  return { ...origin, x1: left, y1: top, x2: right, y2: bottom };
}

export function translateShape(shape: InkShape, dx: number, dy: number): InkShape {
  return {
    ...shape,
    x1: shape.x1 + dx,
    y1: shape.y1 + dy,
    x2: shape.x2 + dx,
    y2: shape.y2 + dy,
  };
}
