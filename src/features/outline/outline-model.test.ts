import { describe, expect, it } from "vitest";

import {
  buildOutlineTree,
  collectParentIds,
  flattenOutline,
} from "./outline-model";

const headings = [
  { pos: 0, level: 1, text: "总览" },
  { pos: 10, level: 2, text: "背景" },
  { pos: 20, level: 3, text: "约束" },
  { pos: 30, level: 2, text: "目标" },
  { pos: 40, level: 1, text: "结论" },
];

describe("buildOutlineTree", () => {
  it("nests headings by level", () => {
    const tree = buildOutlineTree(headings);
    expect(tree.map((node) => node.text)).toEqual(["总览", "结论"]);
    expect(tree[0]?.children.map((node) => node.text)).toEqual([
      "背景",
      "目标",
    ]);
    expect(tree[0]?.children[0]?.children[0]?.text).toBe("约束");
  });
});

describe("flattenOutline", () => {
  it("hides children of collapsed headings", () => {
    const tree = buildOutlineTree(headings);
    const flat = flattenOutline(tree, new Set(["h-0"]));
    expect(flat.map((node) => node.text)).toEqual(["总览", "结论"]);
  });

  it("collects every parent id", () => {
    const tree = buildOutlineTree(headings);
    expect(collectParentIds(tree)).toEqual(["h-0", "h-10"]);
  });
});

