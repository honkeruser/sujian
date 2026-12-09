import { describe, expect, it } from "vitest";

import { inkArrowHeadPoints } from "./ink-render";
import { inkSvgHeight, inkToSvg } from "./ink-svg";
import type { InkItem, InkShape, InkStroke } from "./ink-model";

function stroke(
  tool: InkStroke["tool"],
  color: string,
  size: number,
  points: InkStroke["points"],
): InkStroke {
  return { id: "s-" + tool, type: "stroke", tool, color, size, points };
}

function shape(
  kind: InkShape["shape"],
  size: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
): InkShape {
  return {
    id: "sh-" + kind,
    type: "shape",
    shape: kind,
    color: "ink",
    size,
    x1,
    y1,
    x2,
    y2,
  };
}

function round(value: number): string {
  return String(Math.round(value * 100) / 100);
}

const line = stroke("pen", "ink", 3, [
  [0, 0, 0.6],
  [50, 20, 0.7],
  [100, 50, 0.6],
]);

describe("inkToSvg", () => {
  it("returns an empty string when there is no ink", () => {
    expect(inkToSvg([], { width: 760 })).toBe("");
  });

  it("uses the reference width as the viewBox and leaves 1:1 coordinates", () => {
    const dot = stroke("pen", "ink", 4, [[120.5, 240.25, 0.6]]);
    const svg = inkToSvg([dot], { width: 760, padding: 24 });
    expect(svg).toContain('width="760"');
    expect(svg).toContain('viewBox="0 0 760 ');
    expect(svg).toContain('<circle cx="120.5" cy="240.25" r="1.8"');
  });

  it("converts a stroke outline to a closed path in the item color", () => {
    const svg = inkToSvg([line], { width: 760 });
    expect(svg).toContain('data-ink-tool="pen"');
    expect(svg).toMatch(/<path d="M -?[\d.]+ -?[\d.]+( L -?[\d.]+ -?[\d.]+)+ Z"/);
    expect(svg).toContain('fill="#1f1f1f"');
  });

  it("applies tool opacity and the highlighter multiply blend", () => {
    const pencil = stroke("pencil", "ink", 3, [
      [10, 10, 0.6],
      [80, 30, 0.6],
    ]);
    const highlighter = stroke("highlighter", "yellow", 18, [
      [10, 40, 0.6],
      [180, 40, 0.6],
    ]);
    const ballpoint = stroke("ballpoint", "ink", 3, [
      [10, 60, 0.6],
      [80, 60, 0.6],
    ]);
    const svg = inkToSvg([pencil, highlighter, ballpoint], { width: 760 });
    expect(svg).toContain('<g data-ink-tool="pencil" opacity="0.85">');
    expect(svg).toContain('<g data-ink-tool="highlighter" opacity="0.4" style="mix-blend-mode:multiply">');
    expect(svg).toContain('<g data-ink-tool="ballpoint">');
    expect(svg).toContain('style="position:absolute;left:0;top:0;pointer-events:none;mix-blend-mode:multiply"');
  });

  it("uses the light export palette and keeps legacy hex colors", () => {
    const token = stroke("pen", "red", 3, [
      [0, 0, 0.5],
      [40, 0, 0.5],
    ]);
    const legacy = stroke("pen", "#123456", 3, [
      [0, 20, 0.5],
      [40, 20, 0.5],
    ]);
    const svg = inkToSvg([token, legacy], { width: 400 });
    expect(svg).toContain('fill="#b04a46"');
    expect(svg).toContain('fill="#123456"');
  });

  it("renders line, arrow, rect and ellipse shapes", () => {
    const items: InkItem[] = [
      shape("line", 2, 10, 10, 110, 10),
      shape("arrow", 3, 10, 80, 110, 80),
      shape("rect", 2, 20, 100, 120, 160),
      shape("ellipse", 2, 150, 100, 250, 160),
    ];
    const svg = inkToSvg(items, { width: 400 });
    expect(svg).toContain('<line x1="10" y1="10" x2="110" y2="10"/>');
    expect(svg).toContain('<rect x="20" y="100" width="100" height="60"/>');
    expect(svg).toContain('<ellipse cx="200" cy="130" rx="50" ry="30"/>');
    const arrow = shape("arrow", 3, 10, 80, 110, 80);
    const points = inkArrowHeadPoints(arrow)
      .map((point) => round(point.x) + "," + round(point.y))
      .join(" ");
    expect(svg).toContain('<polygon points="' + points + '"');
    expect(svg).toContain('stroke-width="3"');
  });

  it("skips degenerate shapes instead of emitting invalid geometry", () => {
    const items: InkItem[] = [
      shape("line", 2, 10, 10, 10, 10),
      shape("rect", 2, 10, 10, 10, 60),
      shape("ellipse", 2, 10, 10, 10, 60),
    ];
    expect(inkToSvg(items, { width: 400 })).toBe("");
  });

  it("never emits NaN for corrupt points", () => {
    const corrupt = stroke("pen", "ink", 3, [
      [Number.NaN, 10, 0.5],
      [20, Number.POSITIVE_INFINITY, 0.5],
      [40, 40, Number.NaN],
    ]);
    const svg = inkToSvg([corrupt], { width: 400 });
    expect(svg).not.toContain("NaN");
    expect(svg).not.toContain("Infinity");
  });

  it("never includes scripts, external CSS or external resources", () => {
    const svg = inkToSvg([line], { width: 760 });
    expect(svg).not.toContain("<script");
    expect(svg).not.toContain("<link");
    expect(svg).not.toContain("<image");
    expect(svg).not.toContain("href=");
    expect(svg).not.toContain("url(");
  });

  it("grows to the ink bottom plus padding, or to an explicit minimum", () => {
    const items: InkItem[] = [stroke("pen", "ink", 4, [[0, 0, 0.5], [10, 90, 0.5]])];
    expect(inkSvgHeight(items, 10)).toBe(104);
    const svg = inkToSvg(items, { width: 400, height: 500, padding: 10 });
    expect(svg).toContain('height="500"');
    expect(svg).toContain('viewBox="0 0 400 500"');
  });
});

