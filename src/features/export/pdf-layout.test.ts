import { describe, expect, it } from "vitest";

import {
  ExportLayoutError,
  filterBlankSlices,
  findSnapCut,
  mergeBands,
  pdfPageHeightForWidth,
  planRasterSize,
  planSlices,
} from "./pdf-layout";

describe("planRasterSize", () => {
  it("uses two times density for a normal page", () => {
    expect(planRasterSize(816, 5000)).toEqual({
      width: 1632,
      height: 10000,
      scale: 2,
    });
  });

  it("lowers the scale for a very tall page", () => {
    const plan = planRasterSize(816, 12000);
    expect(plan.scale).toBeLessThan(2);
    expect(plan.scale).toBeGreaterThanOrEqual(1);
    expect(plan.height).toBeLessThanOrEqual(16000);
    expect(plan.width * plan.height).toBeLessThanOrEqual(24_000_000);
  });

  it("fails clearly instead of truncating when even 1x is too large", () => {
    expect(() => planRasterSize(816, 20000)).toThrow(ExportLayoutError);
    expect(() => planRasterSize(816, 20000)).toThrow(/拆分页面/);
  });

  it("rejects invalid sizes", () => {
    expect(() => planRasterSize(0, 100)).toThrow(ExportLayoutError);
  });
});

describe("pdfPageHeightForWidth", () => {
  it("maps the printable width to the safe A4 height", () => {
    expect(pdfPageHeightForWidth(178)).toBeCloseTo(260, 5);
    expect(pdfPageHeightForWidth(816)).toBeCloseTo((260 * 816) / 178, 5);
  });
});

describe("mergeBands", () => {
  it("sorts and merges overlapping or touching bands", () => {
    expect(
      mergeBands([
        { top: 30, bottom: 50 },
        { top: 10, bottom: 20 },
        { top: 19, bottom: 32 },
      ]),
    ).toEqual([{ top: 10, bottom: 50 }]);
  });
});

describe("findSnapCut", () => {
  const bands = [
    { top: 0, bottom: 900 },
    { top: 950, bottom: 1100 },
  ];

  it("picks the nearest blank row inside the window", () => {
    expect(findSnapCut(1000, 900, 1100, 3000, bands)).toBe(950);
    expect(findSnapCut(880, 800, 1000, 3000, bands)).toBe(900);
  });

  it("returns null when the window is entirely covered", () => {
    expect(
      findSnapCut(1000, 950, 1040, 3000, [{ top: 0, bottom: 1200 }]),
    ).toBeNull();
  });
});

describe("planSlices", () => {
  it("cuts near blank rows and never exceeds the page height", () => {
    const ranges = planSlices(
      3300,
      [
        { top: 0, bottom: 920 },
        { top: 940, bottom: 3300 },
      ],
      { pageHeight: 1000 },
    );
    expect(ranges[0]).toEqual({ top: 0, height: 920 });
    expect(ranges.every((range) => range.height <= 1000.5)).toBe(true);
    expect(ranges[ranges.length - 1]!.top + ranges[ranges.length - 1]!.height).toBeCloseTo(
      3300,
      5,
    );
  });

  it("falls back to the target height when no blank row is available", () => {
    const ranges = planSlices(2500, [{ top: 0, bottom: 2500 }], {
      pageHeight: 1000,
    });
    expect(ranges).toHaveLength(3);
    expect(ranges.every((range) => range.height <= 1000)).toBe(true);
    expect(
      ranges.reduce((sum, range) => sum + range.height, 0),
    ).toBeCloseTo(2500, 5);
  });

  it("fails instead of emitting an unbounded number of pages", () => {
    expect(() =>
      planSlices(100000, [], { pageHeight: 100, maxSlices: 5 }),
    ).toThrow(/超过 5 页/);
  });
});

describe("filterBlankSlices", () => {
  it("drops pages with no text or ink", () => {
    expect(
      filterBlankSlices(
        [
          { top: 0, height: 1000 },
          { top: 1000, height: 1000 },
        ],
        [{ top: 100, bottom: 200 }],
      ),
    ).toEqual([{ top: 0, height: 1000 }]);
  });

  it("keeps one slice when every range looks blank", () => {
    const ranges = [{ top: 0, height: 1000 }];
    expect(filterBlankSlices(ranges, [])).toEqual(ranges);
  });
});

