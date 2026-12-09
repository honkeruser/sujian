import { describe, expect, it } from "vitest";

import type { WorkspaceSettings } from "../../lib/ipc/types";
import { buildExport, exportInkPageCss } from "./page-export";

const settings = {
  readingFont: "system",
  accentColor: "#4f6572",
  editorFontSize: 16,
  editorLineHeight: 1.75,
  editorLineWidth: 760,
} as WorkspaceSettings;

const markdown = "第一行\n第二行\n\n> [!TIP]\n> 提示内容";

describe("buildExport", () => {
  it("keeps the existing rendering when ink is disabled", async () => {
    const { content } = await buildExport(markdown, settings);
    expect(content).not.toContain("<br>");
    expect(content).not.toContain("sujian-callout");
  });

  it("matches editor line breaks and callouts when ink is enabled", async () => {
    const { content } = await buildExport(markdown, settings, { ink: true });
    expect(content).toContain("<br>");
    expect(content).toContain('<div class="sujian-callout">');
  });
});

describe("exportInkPageCss", () => {
  it("keeps the ink overlay out of document flow", () => {
    const css = exportInkPageCss();
    expect(css).toContain(".sujian-export-ink");
    expect(css).toContain("margin: 0;");
    expect(css).toContain("padding-top: 28px;");
  });
});

