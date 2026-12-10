import { describe, expect, it } from "vitest";

import { createInkShape } from "../../blocks/ink/ink-model";
import { shapePathData } from "../../blocks/ink/ink-shape";
import { inkToSvg } from "../../blocks/ink/ink-svg";
import {
  PDF_SHAPE_GROUPS,
  PDF_SHAPE_PRESETS,
  presetShapeStyle,
} from "./pdf-shape-catalog";

describe("PDF shape catalog", () => {
  it("exposes all 19 presets across the four groups", () => {
    expect(PDF_SHAPE_PRESETS).toHaveLength(19);
    expect(PDF_SHAPE_GROUPS.map((group) => group.items.length)).toEqual([4, 5, 8, 2]);
  });

  it("produces non-empty geometry and a self-contained SVG for every preset", () => {
    const items = PDF_SHAPE_PRESETS.map((preset, index) =>
      createInkShape(
        preset.kind,
        "ink",
        3,
        10 + index * 24,
        12,
        90 + index * 24,
        72,
        presetShapeStyle(preset),
      ),
    );
    for (const item of items) {
      expect(shapePathData(item)).not.toBe("");
    }
    const svg = inkToSvg(items, { width: 900, height: 600 });
    expect(svg).not.toContain("url(");
    expect(svg).not.toContain("href=");
    expect(svg).not.toContain("<image");
    expect(svg).not.toContain("<script");
  });
});
