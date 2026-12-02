import { describe, expect, it } from "vitest";
import type { NotebookNode, SectionNode } from "../../lib/storage";
import {
  notebookGlyph,
  resolveActiveLocation,
  sectionColor,
} from "./navigation-model";

function section(relPath: string, name: string, pages: SectionNode["pages"] = []): SectionNode {
  return {
    id: relPath,
    relPath,
    name,
    order: 0,
    broken: false,
    pages,
  };
}

function notebook(relPath: string, name: string, sections: SectionNode[]): NotebookNode {
  return {
    id: relPath,
    relPath,
    name,
    icon: "",
    order: 0,
    broken: false,
    sections,
  };
}

describe("resolveActiveLocation", () => {
  const notebooks = [
    notebook("工作", "工作", [section("工作/项目", "项目"), section("工作/会议", "会议")]),
    notebook("阅读", "阅读", [section("阅读/摘录", "摘录")]),
  ];

  it("keeps the selected notebook and section when they still exist", () => {
    const location = resolveActiveLocation(notebooks, "工作", "工作/会议");
    expect(location.notebook?.relPath).toBe("工作");
    expect(location.section?.relPath).toBe("工作/会议");
  });

  it("falls back to the first notebook and its first section", () => {
    const location = resolveActiveLocation(notebooks, "不存在", "不存在/分区");
    expect(location.notebook?.relPath).toBe("工作");
    expect(location.section?.relPath).toBe("工作/项目");
  });

  it("returns an empty location when there are no notebooks", () => {
    expect(resolveActiveLocation([], null, null)).toEqual({
      notebook: null,
      section: null,
    });
  });
});

describe("notebookGlyph", () => {
  it("uses the icon when present, otherwise the first character of the name", () => {
    expect(notebookGlyph(notebook("工作", "工作", []))).toBe("工");
    expect(notebookGlyph({ ...notebook("工作", "工作", []), icon: "📚" })).toBe("📚");
  });

  it("falls back to a fixed glyph for empty names", () => {
    expect(notebookGlyph({ ...notebook("", "", []), name: "  " })).toBe("书");
  });
});

describe("sectionColor", () => {
  it("returns a stable color for the same seed", () => {
    expect(sectionColor("01JABCDEF")).toBe(sectionColor("01JABCDEF"));
  });
});
