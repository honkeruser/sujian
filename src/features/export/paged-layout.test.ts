import { describe, expect, it } from "vitest";

import type { InkItem, InkShape, InkStroke } from "../../blocks/ink/ink-model";
import { inkToSvg } from "../../blocks/ink/ink-svg";
import {
  PagedLayoutError,
  inkItemsForPage,
  inkItemsInBand,
  isPageBlank,
  paginateBlocks,
  pagedPageMetrics,
  type PagedBlock,
  type PagedPage,
} from "./paged-layout";

function block(top: number, bottom: number, units?: PagedBlock["units"]): PagedBlock {
  return { top, bottom, units, label: "段落" };
}

function stroke(y1: number, y2: number, size = 3): InkStroke {
  return {
    id: "s1",
    type: "stroke",
    tool: "pen",
    color: "ink",
    size,
    points: [
      [10, y1, 0.6],
      [40, (y1 + y2) / 2, 0.6],
      [70, y2, 0.6],
    ],
  };
}

function shape(y1: number, y2: number): InkShape {
  return {
    id: "sh1",
    type: "shape",
    shape: "line",
    color: "red",
    size: 2,
    x1: 10,
    y1,
    x2: 200,
    y2,
  };
}

describe("pagedPageMetrics", () => {
  it("fits the reference width into the A4 printable area", () => {
    const metrics = pagedPageMetrics(760);
    expect(metrics.scale).toBeCloseTo(672.7559 / 760, 3);
    expect(metrics.pageHeight).toBeCloseTo(982.6772 / metrics.scale, 3);
    expect(metrics.printableWidth).toBeCloseTo(672.7559, 3);
  });

  it("never upscales a narrow page", () => {
    const metrics = pagedPageMetrics(320);
    expect(metrics.scale).toBe(1);
    expect(metrics.pageHeight).toBeCloseTo(982.6772, 3);
  });

  it("rejects invalid widths", () => {
    expect(() => pagedPageMetrics(0)).toThrow(PagedLayoutError);
  });
});

describe("paginateBlocks", () => {
  it("returns one empty page for empty content", () => {
    expect(paginateBlocks([], 0, { pageHeight: 1000 })).toEqual([
      { startY: 0, endY: 0, fragments: [] },
    ]);
  });

  it("keeps blocks that fit on one page", () => {
    const pages = paginateBlocks(
      [block(28, 200), block(220, 500), block(520, 800)],
      800,
      { pageHeight: 1000 },
    );
    expect(pages).toHaveLength(1);
    expect(pages[0]?.fragments).toHaveLength(3);
    expect(pages[0]?.endY).toBe(800);
  });

  it("cuts at block boundaries and tiles page ranges without gaps", () => {
    const pages = paginateBlocks(
      [block(28, 628), block(648, 1248), block(1268, 1868)],
      1868,
      { pageHeight: 1000 },
    );
    expect(pages.map((page) => [page.startY, page.endY])).toEqual([
      [0, 648],
      [648, 1268],
      [1268, 1868],
    ]);
    expect(pages.every((page) => page.fragments.length === 1)).toBe(true);
  });

  it("does not add a trailing blank page at an exact page boundary", () => {
    const pages = paginateBlocks(
      [block(0, 1000), block(1000, 2000)],
      2000,
      { pageHeight: 1000 },
    );
    expect(pages).toHaveLength(2);
    expect(pages[1]).toMatchObject({ startY: 1000, endY: 2000 });
  });

  it("splits a table by rows and never cuts a row in half", () => {
    const units = Array.from({ length: 10 }, (_, index) => ({
      top: 100 + index * 100,
      bottom: 200 + index * 100,
    }));
    const pages = paginateBlocks([block(100, 1100, units)], 1100, {
      pageHeight: 450,
    });
    expect(pages.map((page) => page.fragments.map((f) => [f.unitStart, f.unitEnd]))).toEqual([
      [[0, 3]],
      [[3, 7]],
      [[7, 10]],
    ]);
    for (const page of pages) {
      for (const fragment of page.fragments) {
        expect(fragment.top).toBe(units[fragment.unitStart]?.top);
        expect(fragment.bottom).toBe(units[fragment.unitEnd - 1]?.bottom);
      }
    }
  });

  it("moves a table that fits one page to the next page instead of splitting it", () => {
    const units = Array.from({ length: 10 }, (_, index) => ({
      top: 700 + index * 100,
      bottom: 800 + index * 100,
    }));
    const pages = paginateBlocks(
      [block(0, 650), block(700, 1700, units), block(1720, 1800)],
      1800,
      { pageHeight: 1100 },
    );
    expect(pages.map((page) => [page.startY, page.endY])).toEqual([
      [0, 700],
      [700, 1800],
    ]);
    expect(pages[0]?.fragments.map((fragment) => fragment.blockIndex)).toEqual([0]);
    const tableFragment = pages[1]?.fragments.find(
      (fragment) => fragment.blockIndex === 1,
    );
    expect(tableFragment).toMatchObject({ unitStart: 0, unitEnd: 10 });
  });

  it("reduces only the first page by the title inset", () => {
    const pages = paginateBlocks(
      [block(28, 300), block(320, 700)],
      700,
      { pageHeight: 1000, firstPageInset: 200 },
    );
    expect(pages).toHaveLength(1);
    expect(pages[0]?.endY).toBe(700);
    expect(pages[0]?.fragments).toHaveLength(2);
  });

  it("fails clearly for an unsplittable block taller than one page", () => {
    let error: unknown;
    try {
      paginateBlocks([block(28, 2028)], 2028, { pageHeight: 1000 });
    } catch (caught) {
      error = caught;
    }
    expect(error).toBeInstanceOf(PagedLayoutError);
    expect((error as PagedLayoutError).code).toBe("oversized-block");
    expect((error as PagedLayoutError).label).toBe("段落");
    expect((error as PagedLayoutError).height).toBe(2000);
    expect((error as PagedLayoutError).capacity).toBe(1000);
  });

  it("fails clearly when a single table row is taller than a page", () => {
    expect(() =>
      paginateBlocks([block(0, 1200, [{ top: 0, bottom: 1200 }])], 1200, {
        pageHeight: 1000,
      }),
    ).toThrow(/超过单页可用高度/);
  });

  it("stops after the configured page limit", () => {
    const blocks = Array.from({ length: 10 }, (_, index) =>
      block(index * 100, (index + 1) * 100),
    );
    expect(() =>
      paginateBlocks(blocks, 1000, {
        pageHeight: 100,
        maxPages: 5,
      }),
    ).toThrow(/超过 5 页/);
  });
});

describe("isPageBlank", () => {
  it("detects pages without any content fragment", () => {
    const page: PagedPage = { startY: 0, endY: 100, fragments: [] };
    expect(isPageBlank(page)).toBe(true);
    expect(
      isPageBlank({
        ...page,
        fragments: [
          { blockIndex: 0, unitStart: 0, unitEnd: 1, top: 10, bottom: 20 },
        ],
      }),
    ).toBe(false);
  });
});

describe("ink slicing", () => {
  const items: InkItem[] = [stroke(900, 1200), shape(1500, 1500)];

  it("includes an item in every page band it crosses", () => {
    expect(inkItemsInBand(items, 0, 1000)).toHaveLength(1);
    expect(inkItemsInBand(items, 1000, 2000)).toHaveLength(2);
  });

  it("excludes items outside the band after applying the stroke width margin", () => {
    expect(inkItemsInBand([stroke(2000, 2100)], 0, 1000)).toHaveLength(0);
    // 笔宽 40 的笔画边缘仍然会和上一页相交。
    expect(inkItemsInBand([stroke(1020, 1200, 40)], 0, 1000)).toHaveLength(1);
  });

  it("translates the same stroke into each page's local coordinates", () => {
    const first = inkItemsForPage(items, { startY: 0, endY: 1000, fragments: [] });
    const second = inkItemsForPage(items, {
      startY: 1000,
      endY: 2000,
      fragments: [],
    });
    const firstStroke = first[0] as InkStroke;
    const secondStroke = second[0] as InkStroke;
    expect(firstStroke.points[0]?.[1]).toBe(900);
    expect(secondStroke.points[0]?.[1]).toBe(-100);
    expect(secondStroke.points[2]?.[1]).toBe(200);
  });

  it("clips both copies of a cross-page stroke to their own page box", () => {
    const first = inkItemsForPage(items, {
      startY: 0,
      endY: 1000,
      fragments: [],
    });
    const svg = inkToSvg(first, {
      width: 760,
      height: 1000,
      padding: 0,
      clip: { id: "page-1-ink", width: 760, height: 1000 },
    });
    expect(svg).toContain('height="1000"');
    expect(svg).toContain('<clipPath id="page-1-ink">');
    expect(svg).toContain('<rect x="0" y="0" width="760" height="1000"/>');
    expect(svg).toContain('<g clip-path="url(#page-1-ink)">');
  });
});
