import { describe, expect, it } from "vitest";

import { highlightTerms, splitSnippet } from "./highlight";

describe("splitSnippet", () => {
  it("marks text between the FTS marker characters", () => {
    expect(splitSnippet("项目«计划»评审")).toEqual([
      { text: "项目", marked: false },
      { text: "计划", marked: true },
      { text: "评审", marked: false },
    ]);
  });

  it("returns a single plain segment without markers", () => {
    expect(splitSnippet("普通文本")).toEqual([
      { text: "普通文本", marked: false },
    ]);
  });
});

describe("highlightTerms", () => {
  it("marks every query term case-insensitively", () => {
    expect(highlightTerms("Project Plan review", "plan project")).toEqual([
      { text: "Project", marked: true },
      { text: " ", marked: false },
      { text: "Plan", marked: true },
      { text: " review", marked: false },
    ]);
  });

  it("returns one plain segment when the query is empty", () => {
    expect(highlightTerms("标题", "  ")).toEqual([
      { text: "标题", marked: false },
    ]);
  });
});

