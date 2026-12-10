import { describe, expect, it } from "vitest";

import {
  clampInkTranslation,
  distanceToBounds,
  expandSelectionToGroups,
  marqueeSelect,
  type InkBounds,
} from "./ink-geometry";
import type { InkStroke } from "./ink-model";

function stroke(id: string, x: number, y: number, groupId?: string): InkStroke {
  return {
    id,
    type: "stroke",
    tool: "pen",
    color: "ink",
    size: 3,
    points: [
      [x, y, 0.6],
      [x + 20, y + 20, 0.6],
    ],
    ...(groupId ? { groupId } : {}),
  };
}

describe("marqueeSelect", () => {
  it("selects items whose painted edge touches the marquee", () => {
    const items = [stroke("near", 10, 10), stroke("far", 120, 120)];
    expect(
      marqueeSelect(items, { minX: 30, minY: 30, maxX: 40, maxY: 40 }),
    ).toEqual(new Set(["near"]));
  });

  it("selects a stroke fully covered by the marquee and ignores the outside", () => {
    const items = [stroke("inside", 50, 50), stroke("outside", 300, 300)];
    expect(
      marqueeSelect(items, { minX: 40, minY: 40, maxX: 100, maxY: 100 }),
    ).toEqual(new Set(["inside"]));
  });
});

describe("expandSelectionToGroups", () => {
  const items = [
    stroke("a", 0, 0, "g-1"),
    stroke("b", 100, 0, "g-1"),
    stroke("c", 200, 0),
    stroke("d", 300, 0, "g-2"),
  ];

  it("pulls in every item of the touched group", () => {
    expect(expandSelectionToGroups(items, new Set(["a"]))).toEqual(
      new Set(["a", "b"]),
    );
  });

  it("keeps ungrouped items and unrelated groups untouched", () => {
    expect(expandSelectionToGroups(items, new Set(["c"]))).toEqual(new Set(["c"]));
    expect(expandSelectionToGroups(items, new Set(["c", "d"]))).toEqual(
      new Set(["c", "d"]),
    );
  });
});

describe("clampInkTranslation", () => {
  const bounds: InkBounds = { minX: 10, minY: 10, maxX: 100, maxY: 80 };
  const page: InkBounds = { minX: 0, minY: 0, maxX: 500, maxY: 500 };

  it("allows movement while the selection stays inside the page", () => {
    expect(clampInkTranslation(bounds, 5, -6, page)).toEqual({ dx: 5, dy: -6 });
  });

  it("stops at the page edge without pushing a selection that already overflows", () => {
    const leftEdge = { minX: 0, minY: 10, maxX: 100, maxY: 80 };
    expect(clampInkTranslation(leftEdge, -5, 0, page)).toEqual({ dx: 0, dy: 0 });
    expect(clampInkTranslation(leftEdge, 5, 0, page)).toEqual({ dx: 5, dy: 0 });

    const rightEdge = { minX: 400, minY: 10, maxX: 500, maxY: 80 };
    expect(clampInkTranslation(rightEdge, 5, 0, page)).toEqual({ dx: 0, dy: 0 });
    expect(clampInkTranslation(rightEdge, -5, 0, page)).toEqual({ dx: -5, dy: 0 });

    const overflowing = { minX: -20, minY: 10, maxX: 100, maxY: 80 };
    expect(clampInkTranslation(overflowing, 5, 0, page)).toEqual({ dx: 5, dy: 0 });
    expect(clampInkTranslation(overflowing, -5, 0, page)).toEqual({ dx: 0, dy: 0 });
  });

  it("does not clamp when the content size is unknown", () => {
    expect(clampInkTranslation(bounds, 20, -20, null)).toEqual({ dx: 20, dy: -20 });
    expect(clampInkTranslation(null, 20, -20, page)).toEqual({ dx: 20, dy: -20 });
  });

  it("uses the content's real left and right edges instead of a zero origin", () => {
    const centered: InkBounds = { minX: 120, minY: 10, maxX: 200, maxY: 80 };
    const centeredPage: InkBounds = { minX: 100, minY: 0, maxX: 600, maxY: 300 };
    expect(clampInkTranslation(centered, -50, 0, centeredPage)).toEqual({ dx: -18, dy: 0 });
    expect(clampInkTranslation(centered, 50, 0, centeredPage)).toEqual({ dx: 50, dy: 0 });
  });
});

describe("distanceToBounds", () => {
  const bounds: InkBounds = { minX: 10, minY: 10, maxX: 30, maxY: 30 };

  it("returns zero inside and the shortest gap outside", () => {
    expect(distanceToBounds(20, 20, bounds)).toBe(0);
    expect(distanceToBounds(40, 20, bounds)).toBe(10);
    expect(distanceToBounds(40, 40, bounds)).toBeCloseTo(Math.hypot(10, 10));
  });
});
