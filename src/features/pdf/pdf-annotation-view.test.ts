import { describe, expect, it } from "vitest";

import { createInkStroke } from "../../blocks/ink/ink-model";
import {
  annotationNumbers,
  entryHasText,
  exportTextEntries,
  filterSidebarEntries,
  markupAnchorPoint,
  markupAnchorY,
  pageBadgeTops,
  pageAnchorY,
  sidebarStats,
} from "./pdf-annotation-view";
import { sidebarEntries, type PdfAnnotationPages } from "./pdf-model";

const pages: PdfAnnotationPages = {
  "1": {
    items: [
      createInkStroke("pen", "ink", 3, [
        [0.1, 0.2, 0.5],
        [0.3, 0.4, 0.5],
      ]),
    ],
    markups: [
      {
        id: "markup-text",
        page: 1,
        kind: "highlight",
        color: "yellow",
        rects: [
          { x: 0.1, y: 0.2, w: 0.3, h: 0.04 },
          { x: 0.1, y: 0.24, w: 0.3, h: 0.04 },
        ],
        text: "需要复核的条款",
        createdAt: "2026-12-10T08:00:00.000Z",
        resolved: false,
      },
      {
        id: "markup-pure",
        page: 1,
        kind: "underline",
        color: "blue",
        rects: [{ x: 0.1, y: 0.4, w: 0.3, h: 0.03 }],
        text: "   ",
        createdAt: "2026-12-10T08:01:00.000Z",
        resolved: false,
      },
    ],
    notes: [
      {
        id: "note-1",
        page: 1,
        x: 0.8,
        y: 0.62,
        content: "和同事确认付款节点",
        quote: "付款",
        createdAt: "2026-12-10T08:02:00.000Z",
        updatedAt: "2026-12-10T08:02:00.000Z",
        resolved: false,
      },
    ],
  },
};

describe("pdf annotation sidebar", () => {
  it("只把写了文字的批注放进默认侧栏", () => {
    const entries = sidebarEntries(pages);
    const visible = filterSidebarEntries(entries, "all", false);

    expect(visible.map((entry) => entry.id)).toEqual(["markup-text", "note-1"]);
    expect(visible.every(entryHasText)).toBe(true);
  });

  it("打开纯标注后保留手写与纯划线", () => {
    const entries = sidebarEntries(pages);
    const visible = filterSidebarEntries(entries, "all", true);

    expect(visible.map((entry) => entry.id)).toEqual([
      "ink-1",
      "markup-text",
      "markup-pure",
      "note-1",
    ]);
  });

  it("编号只由显示纯标注决定，不随筛选页签变化", () => {
    const entries = sidebarEntries(pages);
    const textOnly = annotationNumbers(filterSidebarEntries(entries, "all", false));
    const withPure = annotationNumbers(filterSidebarEntries(entries, "all", true));

    expect(textOnly.get("markup-text")).toBe(1);
    expect(textOnly.get("note-1")).toBe(2);
    expect(textOnly.get("ink-1")).toBeUndefined();
    expect(withPure.get("ink-1")).toBe(1);
    expect(withPure.get("markup-text")).toBe(2);
    expect(withPure.get("markup-pure")).toBe(3);
    expect(withPure.get("note-1")).toBe(4);
  });

  it("统计区分有文字批注和纯标注", () => {
    expect(sidebarStats(sidebarEntries(pages))).toEqual({
      total: 4,
      withText: 2,
      pure: 2,
      ink: 1,
      markup: 2,
      notes: 1,
      textMarkup: 1,
      textNotes: 1,
      pureMarkup: 1,
    });
  });

  it("导出只整理文字批注", () => {
    expect(exportTextEntries(pages).map((entry) => entry.id)).toEqual([
      "markup-text",
      "note-1",
    ]);
  });

  it("锚点取最后一段高亮矩形或便签坐标", () => {
    const entries = sidebarEntries(pages);
    const markup = entries.find((entry) => entry.id === "markup-text");
    const note = entries.find((entry) => entry.id === "note-1");

    expect(markup).toBeDefined();
    expect(note).toBeDefined();
    expect(pageAnchorY(markup!, pages)).toBeCloseTo(0.26);
    expect(pageAnchorY(note!, pages)).toBeCloseTo(0.62);
    expect(
      markupAnchorPoint({
        id: "point",
        page: 1,
        kind: "highlight",
        color: "yellow",
        rects: [
          { x: 0.1, y: 0.2, w: 0.2, h: 0.04 },
          { x: 0.4, y: 0.3, w: 0.25, h: 0.04 },
        ],
        text: "",
        createdAt: "",
        resolved: false,
      }),
    ).toEqual({ x: 0.65, y: 0.32 });
    expect(
      markupAnchorY({
        id: "empty",
        page: 1,
        kind: "highlight",
        color: "yellow",
        rects: [],
        text: "",
        createdAt: "",
        resolved: false,
      }),
    ).toBe(0.5);
  });

  it("页边序号也包含便签，引线才能从页面边缘出发", () => {
    const entries = sidebarEntries(pages);
    const numbers = annotationNumbers(filterSidebarEntries(entries, "all", false));
    const tops = pageBadgeTops(pages["1"]!, numbers, 1, 1000);

    expect([...tops.keys()]).toEqual(["markup-text", "note-1"]);
    expect(tops.get("note-1")).toBeCloseTo(620);
  });
});
