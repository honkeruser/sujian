import { describe, expect, it } from "vitest";

import {
  INK_VERSION,
  createInkShape,
  defaultShapeStyle,
  parseInkDocument,
  parseInkReference,
  serializeInkDocument,
  type InkItem,
  type InkShape,
  type InkStroke,
} from "./ink-model";

function stroke(): InkStroke {
  return {
    id: "s-1",
    type: "stroke",
    tool: "pen",
    color: "ink",
    size: 3,
    points: [
      [10, 20, 0.6],
      [30, 40, 0.8],
    ],
  };
}

describe("ink document reference", () => {
  it("keeps version 1 and omits reference fields for old documents", () => {
    const document = serializeInkDocument([stroke()]);
    expect(document.version).toBe(INK_VERSION);
    expect(document.items).toHaveLength(1);
    expect(document).not.toHaveProperty("width");
    expect(document).not.toHaveProperty("fontSize");
    expect(document).not.toHaveProperty("lineHeight");
    expect(document).not.toHaveProperty("fontFamily");
  });

  it("round-trips width, font size, line height and font family", () => {
    const document = serializeInkDocument([stroke()], {
      width: 760.456,
      fontSize: 16.333,
      lineHeight: 1.756,
      fontFamily: '"Segoe UI", "Microsoft YaHei UI", sans-serif',
    });
    expect(document.version).toBe(INK_VERSION);
    expect(document.width).toBe(760.5);
    expect(document.fontSize).toBe(16.33);
    expect(document.lineHeight).toBe(1.76);
    const reference = parseInkReference(document);
    expect(reference).toEqual({
      width: 760.5,
      fontSize: 16.33,
      lineHeight: 1.76,
      fontFamily: '"Segoe UI", "Microsoft YaHei UI", sans-serif',
    });
  });

  it("reads old ink files without reference fields", () => {
    const old = { version: 1, items: [stroke()] };
    expect(parseInkReference(old)).toEqual({});
    const items = parseInkDocument(old);
    expect(items).toHaveLength(1);
    expect(items[0]?.type).toBe("stroke");
  });

  it("rejects implausible reference values instead of trusting the file", () => {
    expect(
      parseInkReference({
        width: Number.NaN,
        fontSize: 500,
        lineHeight: 20,
        fontFamily: "",
      }),
    ).toEqual({});
    expect(parseInkReference({ width: 0 })).toEqual({});
    expect(parseInkReference({ width: -10 })).toEqual({});
  });

  it("sanitizes a font stack that could break out of the CSS declaration", () => {
    const reference = parseInkReference({
      fontFamily: 'Segoe UI; } body { color: red } <script>',
    });
    expect(reference.fontFamily).toBe("Segoe UI body color: red script");
    expect(reference.fontFamily).not.toContain(";");
    expect(reference.fontFamily).not.toContain("<");
  });

  it("keeps items intact when a reference is attached", () => {
    const items: InkItem[] = [stroke()];
    const document = serializeInkDocument(items, { width: 700 });
    expect(document.width).toBe(700);
    expect(parseInkDocument(document)).toHaveLength(1);
    expect(parseInkReference(document).width).toBe(700);
  });
});

describe("ink grouping", () => {
  it("round-trips groupId on strokes and shapes", () => {
    const groupedStroke: InkStroke = { ...stroke(), groupId: "g-abc_1" };
    const shape: InkShape = {
      id: "sh-1",
      groupId: "g-abc_1",
      type: "shape",
      shape: "arrow",
      color: "red",
      size: 2,
      x1: 10,
      y1: 20,
      x2: 40,
      y2: 60,
    };
    const document = serializeInkDocument([groupedStroke, shape]);
    expect(document.items[0]).toMatchObject({ groupId: "g-abc_1" });
    expect(document.items[1]).toMatchObject({ groupId: "g-abc_1" });
    const parsed = parseInkDocument(document);
    expect(parsed[0]?.groupId).toBe("g-abc_1");
    expect(parsed[1]?.groupId).toBe("g-abc_1");
  });

  it("drops invalid group ids instead of trusting the file", () => {
    const raw = (groupId: unknown) => ({
      version: 1,
      items: [{ ...stroke(), groupId }],
    });
    for (const value of [42, "", "contains space", "x".repeat(121)]) {
      const [item] = parseInkDocument(raw(value));
      expect(item).not.toHaveProperty("groupId");
    }
describe("ink shapes", () => {
  it("stores and round-trips the optional shape style", () => {
    const shape = createInkShape("callout", "red", 2.55, 10, 20, 110, 80, {
      ...defaultShapeStyle("callout"),
      dash: "dashed",
      double: true,
      fill: "hatch",
      startCap: "dot",
      endCap: "open",
      radius: 18.34,
      text: "  标注  ",
    });
    const document = serializeInkDocument([shape]);
    const parsed = parseInkDocument(document);
    expect(parsed[0]).toMatchObject({
      type: "shape",
      shape: "callout",
      dash: "dashed",
      double: true,
      fill: "hatch",
      startCap: "dot",
      endCap: "open",
      radius: 18.3,
      text: "  标注  ",
    });
  });

  it("skips unknown shape kinds and invalid styles", () => {
    const items = parseInkDocument({
      version: 1,
      items: [
        {
          id: "sh-future",
          type: "shape",
          shape: "hexagon",
          color: "ink",
          size: 2,
          x1: 0,
          y1: 0,
          x2: 10,
          y2: 10,
        },
        {
          id: "sh-rect",
          type: "shape",
          shape: "rect",
          color: "ink",
          size: 2,
          x1: 0,
          y1: 0,
          x2: 10,
          y2: 10,
          dash: "wavy",
          fill: "solid",
          startCap: "square",
          endCap: "triangle",
        },
      ],
    });
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      shape: "rect",
      dash: "solid",
      fill: "none",
      startCap: "none",
      endCap: "none",
    });
  });
});

describe("ink shapes", () => {
  it("stores and round-trips the optional shape style", () => {
    const shape = createInkShape("callout", "red", 2.55, 10, 20, 110, 80, {
      ...defaultShapeStyle("callout"),
      dash: "dashed",
      double: true,
      fill: "hatch",
      startCap: "dot",
      endCap: "open",
      radius: 18.34,
      text: "  标注  ",
    });
    const document = serializeInkDocument([shape]);
    const parsed = parseInkDocument(document);
    expect(parsed[0]).toMatchObject({
      type: "shape",
      shape: "callout",
      dash: "dashed",
      double: true,
      fill: "hatch",
      startCap: "dot",
      endCap: "open",
      radius: 18.3,
      text: "  标注  ",
    });
  });

  it("skips unknown shape kinds and invalid styles", () => {
    const items = parseInkDocument({
      version: 1,
      items: [
        {
          id: "sh-future",
          type: "shape",
          shape: "hexagon",
          color: "ink",
          size: 2,
          x1: 0,
          y1: 0,
          x2: 10,
          y2: 10,
        },
        {
          id: "sh-rect",
          type: "shape",
          shape: "rect",
          color: "ink",
          size: 2,
          x1: 0,
          y1: 0,
          x2: 10,
          y2: 10,
          dash: "wavy",
          fill: "solid",
          startCap: "square",
          endCap: "triangle",
        },
      ],
    });
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      shape: "rect",
      dash: "solid",
      fill: "none",
      startCap: "none",
      endCap: "none",
    });
  });
});

