import { describe, expect, it } from "vitest";

import {
  INK_SHAPE_KINDS,
  createInkShape,
  defaultShapeStyle,
  type InkShapeKind,
} from "./ink-model";
import {
  constrainShapePoint,
  resizeShapePixels,
  shapeCapPaint,
  shapeHandles,
  shapePathData,
  shapeVisualBounds,
  translateShape,
} from "./ink-shape";
import {
  PDF_SHAPE_PRESETS,
  presetShapeStyle,
} from "../../features/pdf/pdf-shape-catalog";

function shape(kind: InkShapeKind, x2 = 220, y2 = 160) {
  return createInkShape(kind, "ink", 3, 80, 80, x2, y2, defaultShapeStyle(kind));
}

describe("shape geometry", () => {
  it("returns a non-empty path for all 18 kinds", () => {
    expect(INK_SHAPE_KINDS).toHaveLength(18);
    for (const kind of INK_SHAPE_KINDS) {
      expect(shapePathData(shape(kind)), kind).not.toBe("");
    }
  });

  it("returns empty geometry for degenerate shapes", () => {
    expect(shapePathData(shape("line", 80, 80))).toBe("");
    expect(shapePathData(shape("rect", 80, 160))).toBe("");
    expect(shapePathData(shape("ellipse", 220, 80))).toBe("");
    expect(shapePathData(shape("callout", 80, 160))).toBe("");
  });

  it("keeps the callout tail inside the visual bounds", () => {
    const callout = shape("callout");
    const box = shapeVisualBounds(callout);
    expect(box.bottom).toBeGreaterThan(Math.max(callout.y1, callout.y2));
  });

  it("snaps open shapes to 45 degrees with shift", () => {
    const constrained = constrainShapePoint(
      "arrow",
      { x: 100, y: 100 },
      { x: 200, y: 130 },
      true,
      false,
    );
    expect(constrained.y2).toBeCloseTo(100, 5);
  });

  it("squares closed shapes and mirrors alt drags from the center", () => {
    const squared = constrainShapePoint(
      "rect",
      { x: 100, y: 100 },
      { x: 200, y: 130 },
      true,
      false,
    );
    expect(squared.x2 - squared.x1).toBeCloseTo(squared.y2 - squared.y1, 5);
    const centered = constrainShapePoint(
      "rect",
      { x: 100, y: 100 },
      { x: 150, y: 140 },
      false,
      true,
    );
    expect(centered.x1).toBe(50);
    expect(centered.y1).toBe(60);
    expect(centered.x2).toBe(150);
    expect(centered.y2).toBe(140);
  });

  it("moves and resizes from the same handles used on screen", () => {
    const rect = shape("rect");
    const moved = translateShape(rect, 10, 20);
    expect(moved.x1).toBeCloseTo(rect.x1 + 10, 5);
    expect(moved.y1).toBeCloseTo(rect.y1 + 20, 5);
    const resized = resizeShapePixels(rect, "se", { x: 300, y: 260 }, false);
    expect(resized.x2).toBe(300);
    expect(resized.y2).toBe(260);
    expect(shapeHandles(rect)).toHaveLength(8);
    expect(shapeHandles(shape("arrow"))).toHaveLength(2);
  });

  it("paints arrow, open and dot caps differently", () => {
    const arrow = shape("arrow");
    expect(shapeCapPaint(arrow, "none", false)).toBeNull();
    expect(shapeCapPaint(arrow, "arrow", false)?.fill).toBe(true);
    expect(shapeCapPaint(arrow, "open", false)?.fill).toBe(false);
    expect(shapeCapPaint(arrow, "dot", true)?.data).toContain("A ");
  });
});

describe("shape catalog", () => {
  it("exposes 19 presets across 18 kinds with stable ids", () => {
    expect(PDF_SHAPE_PRESETS).toHaveLength(19);
    expect(new Set(PDF_SHAPE_PRESETS.map((preset) => preset.id)).size).toBe(19);
    expect(new Set(PDF_SHAPE_PRESETS.map((preset) => preset.kind)).size).toBe(18);
  });

  it("applies preset caps, fills and callout text", () => {
    const arrow = PDF_SHAPE_PRESETS.find((preset) => preset.id === "arrow");
    const highlight = PDF_SHAPE_PRESETS.find((preset) => preset.id === "highlight-box");
    const callout = PDF_SHAPE_PRESETS.find((preset) => preset.id === "callout");
    expect(arrow && presetShapeStyle(arrow).endCap).toBe("arrow");
    expect(highlight && presetShapeStyle(highlight).fill).toBe("soft");
    expect(callout && presetShapeStyle(callout).text).toBe("标注文字");
  });
});
