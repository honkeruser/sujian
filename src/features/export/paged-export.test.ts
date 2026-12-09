import { describe, expect, it } from "vitest";

import type { ExportTypography } from "./page-export";
import { exportPagedPdfCss } from "./paged-export";

const typography: ExportTypography = {
  fontFamily: "serif",
  fontSize: 16,
  lineHeight: 1.75,
  accent: "#8a5a3c",
};

describe("exportPagedPdfCss", () => {
  const css = exportPagedPdfCss(typography);

  it("prints A4 sheets without relying on automatic page breaks", () => {
    expect(css).toContain("@page { size: A4; margin: 0; }");
    expect(css).toContain("height: 296.9mm;");
    expect(css).toContain("width: 210mm;");
    expect(css).toContain("break-after: page;");
    expect(css).toContain("page-break-after: always;");
  });

  it("removes the extra break after the last sheet", () => {
    expect(css).toContain(".sujian-pdf-sheet:last-child");
    expect(css).toContain("page-break-after: auto;");
  });

  it("hides the app and the old print roots while printing", () => {
    expect(css).toContain("#sujian-paged-pdf-root { display: none; }");
    expect(css).toContain("body > #root { display: none !important; }");
    expect(css).toContain("#sujian-print-root, #sujian-ink-pdf-root");
  });

  it("keeps ink out of hit testing and clips it to the page", () => {
    expect(css).toContain("pointer-events: none;");
    expect(css).toContain("overflow: hidden;");
    expect(css).toContain("padding: 0 !important;");
  });
});
