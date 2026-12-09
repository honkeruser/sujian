import { describe, expect, it } from "vitest";
import {
  DEFAULT_PAPER_BACKGROUND,
  PAPER_PRESETS,
  normalizePaperBackground,
  paperBackgroundFromSettings,
  paperBackgroundPatch,
} from "./paper-background";

describe("纸张背景设置", () => {
  it("默认不改变画布", () => {
    expect(DEFAULT_PAPER_BACKGROUND).toMatchObject({
      preset: "none",
      tint: "auto",
      strength: 28,
      gapScale: 1,
      scope: "full",
      image: "",
    });
    expect(normalizePaperBackground(undefined)).toEqual(DEFAULT_PAPER_BACKGROUND);
  });

  it("钳制浓度并归一化三档行距", () => {
    expect(normalizePaperBackground({ strength: 120 }).strength).toBe(60);
    expect(normalizePaperBackground({ strength: 1 }).strength).toBe(8);
    expect(normalizePaperBackground({ gapScale: 0.81 }).gapScale).toBe(0.8);
    expect(normalizePaperBackground({ gapScale: 1.31 }).gapScale).toBe(1.3);
    expect(normalizePaperBackground({ gapScale: 1.1 }).gapScale).toBe(1);
  });

  it("拒绝未知预设、范围与越界图片路径", () => {
    expect(
      normalizePaperBackground({
        preset: "plaid" as never,
        tint: "neon" as never,
        scope: "window" as never,
        image: "../outside.png",
      }),
    ).toMatchObject({
      preset: "none",
      tint: "auto",
      scope: "full",
      image: "",
    });
    expect(
      normalizePaperBackground({
        image: ".sujian/assets/page/images/ok.png",
      }).image,
    ).toBe(".sujian/assets/page/images/ok.png");
  });

  it("从工作区设置恢复并写回 camelCase 补丁", () => {
    const paper = paperBackgroundFromSettings({
      pageBackground: "grid",
      pageBackgroundTint: "warm",
      pageBackgroundStrength: 32,
      pageBackgroundGap: 1.3,
      pageBackgroundScope: "sheet",
      pageBackgroundImage: ".sujian/assets/paper-background/images/a.png",
    });
    expect(paper).toEqual({
      preset: "grid",
      tint: "warm",
      strength: 32,
      gapScale: 1.3,
      scope: "sheet",
      image: ".sujian/assets/paper-background/images/a.png",
    });
    expect(paperBackgroundPatch(paper)).toMatchObject({
      pageBackground: "grid",
      pageBackgroundTint: "warm",
      pageBackgroundStrength: 32,
      pageBackgroundGap: 1.3,
      pageBackgroundScope: "sheet",
      pageBackgroundImage: ".sujian/assets/paper-background/images/a.png",
    });
  });

  it("预设 id 唯一", () => {
    const ids = PAPER_PRESETS.map((preset) => preset.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toContain("custom");
  });
});

