import { describe, expect, it } from "vitest";

import type { NotebookNode } from "../../lib/storage";
import { flattenPages, rankPages } from "./page-search";

const notebooks: NotebookNode[] = [
  {
    id: "nb-1",
    name: "工作",
    icon: "",
    relPath: "工作",
    order: 0,
    broken: false,
    sections: [
      {
        id: "sec-1",
        name: "项目",
        relPath: "工作/项目",
        order: 0,
        broken: false,
        pages: [
          {
            id: "p-1",
            title: "项目计划",
            relPath: "工作/项目/项目计划.md",
            created: "2026-11-01T00:00:00Z",
            updated: "2026-12-01T00:00:00Z",
            broken: false,
            pdf: false,
          },
          {
            id: "p-2",
            title: "会议记录",
            relPath: "工作/项目/会议记录.md",
            created: "2026-11-01T00:00:00Z",
            updated: "2026-11-20T00:00:00Z",
            broken: false,
            pdf: false,
          },
        ],
      },
    ],
  },
];

describe("flattenPages", () => {
  it("keeps notebook and section names for each page", () => {
    expect(flattenPages(notebooks)).toEqual([
      expect.objectContaining({
        relPath: "工作/项目/项目计划.md",
        pathLabel: "工作 / 项目",
      }),
      expect.objectContaining({
        relPath: "工作/项目/会议记录.md",
        pathLabel: "工作 / 项目",
      }),
    ]);
  });
});

describe("rankPages", () => {
  it("ranks a title hit above a path hit", () => {
    const results = rankPages(flattenPages(notebooks), "计划");
    expect(results[0]?.relPath).toBe("工作/项目/项目计划.md");
  });

  it("matches pinyin initials", () => {
    const results = rankPages(flattenPages(notebooks), "xmjh");
    expect(results.map((page) => page.relPath)).toContain(
      "工作/项目/项目计划.md",
    );
  });

  it("returns an empty list for a blank query", () => {
    expect(rankPages(flattenPages(notebooks), "   ")).toEqual([]);
  });
});

