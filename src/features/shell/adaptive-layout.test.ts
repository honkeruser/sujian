import { describe, expect, it } from "vitest";
import {
  computeAdaptiveLayout,
  computeAnnotationFocusLayout,
  computeManualLayout,
} from "./adaptive-layout";

const WIDTHS = {
  sectionWidth: 208,
  pageListWidth: 260,
  inspectorWidth: 280,
  pdfSidebarWidth: 304,
};

describe("自适应阅读布局", () => {
  it("1524 宽只把检查器让成浮层", () => {
    expect(computeAdaptiveLayout({ width: 1524, hasPdf: true, ...WIDTHS })).toEqual({
      sections: "expanded",
      pageList: "docked",
      inspector: "overlay",
      pdfSidebar: "docked",
      documentWidth: 748,
    });
  });

  it("1280 宽让出检查器和批注栏", () => {
    expect(computeAdaptiveLayout({ width: 1280, hasPdf: true, ...WIDTHS })).toEqual({
      sections: "expanded",
      pageList: "docked",
      inspector: "overlay",
      pdfSidebar: "overlay",
      documentWidth: 808,
    });
  });

  it("1100 宽仍保留页面列表", () => {
    expect(computeAdaptiveLayout({ width: 1100, hasPdf: true, ...WIDTHS })).toMatchObject({
      sections: "expanded",
      pageList: "docked",
      inspector: "overlay",
      pdfSidebar: "overlay",
      documentWidth: 628,
    });
  });

  it("960 宽把页面列表也改成浮层", () => {
    expect(computeAdaptiveLayout({ width: 960, hasPdf: true, ...WIDTHS })).toMatchObject({
      sections: "expanded",
      pageList: "overlay",
      inspector: "overlay",
      pdfSidebar: "overlay",
      documentWidth: 748,
    });
  });

  it("800 宽把分区栏收成图标栏", () => {
    expect(computeAdaptiveLayout({ width: 800, hasPdf: true, ...WIDTHS })).toMatchObject({
      sections: "rail",
      pageList: "overlay",
      inspector: "overlay",
      pdfSidebar: "overlay",
      documentWidth: 752,
    });
  });

  it("非 PDF 页不预留批注栏", () => {
    expect(computeAdaptiveLayout({ width: 1100, hasPdf: false, ...WIDTHS })).toMatchObject({
      pdfSidebar: "docked",
      documentWidth: 628,
    });
  });
});

describe("批注专注布局", () => {
  it("宽窗口隐藏分区栏，页面列表与批注栏保持停靠", () => {
    expect(
      computeAnnotationFocusLayout({ width: 1524, hasPdf: true, ...WIDTHS }),
    ).toMatchObject({
      sections: "hidden",
      pageList: "docked",
      inspector: "overlay",
      pdfSidebar: "docked",
      documentWidth: 956,
    });
  });

  it("1100 宽把页面列表改成浮层，仍保住批注栏", () => {
    expect(
      computeAnnotationFocusLayout({ width: 1100, hasPdf: true, ...WIDTHS }),
    ).toMatchObject({
      pageList: "overlay",
      pdfSidebar: "docked",
      documentWidth: 792,
    });
  });

  it("800 宽连批注栏也改成浮层", () => {
    expect(
      computeAnnotationFocusLayout({ width: 800, hasPdf: true, ...WIDTHS }),
    ).toMatchObject({
      sections: "hidden",
      pageList: "overlay",
      inspector: "overlay",
      pdfSidebar: "overlay",
      documentWidth: 796,
    });
  });
});

describe("手动布局", () => {
  it("四栏始终停靠", () => {
    expect(
      computeManualLayout({ width: 800, hasPdf: true, ...WIDTHS }),
    ).toMatchObject({
      sections: "expanded",
      pageList: "docked",
      inspector: "docked",
      pdfSidebar: "docked",
      documentWidth: -256,
    });
  });

  it("沿用分区栏的折叠状态", () => {
    expect(
      computeManualLayout({
        width: 1280,
        hasPdf: true,
        sectionsCollapsed: true,
        ...WIDTHS,
      }),
    ).toMatchObject({
      sections: "rail",
      documentWidth: 388,
    });
  });
});
