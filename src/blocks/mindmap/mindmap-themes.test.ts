import { describe, expect, it } from "vitest";

import { createMindmapData } from "./mindmap-model";
import {
  MINDMAP_THEME_IDS,
  createMindmapTheme,
  layoutDirection,
  layoutFromDirection,
  resolveMindmapTheme,
} from "./mindmap-themes";

describe("mindmap layout", () => {
  it("maps layouts to mind-elixir directions", () => {
    expect(layoutDirection("left")).toBe(0);
    expect(layoutDirection("right")).toBe(1);
    expect(layoutDirection("side")).toBe(2);
  });

  it("round trips directions and defaults to side", () => {
    expect(layoutFromDirection(0)).toBe("left");
    expect(layoutFromDirection(1)).toBe("right");
    expect(layoutFromDirection(2)).toBe("side");
    expect(layoutFromDirection(undefined)).toBe("side");
    expect(layoutFromDirection(9)).toBe("side");
  });
});

describe("mindmap themes", () => {
  it("defines a distinct palette for every built-in theme", () => {
    const palettes = new Set<string>();
    for (const id of MINDMAP_THEME_IDS) {
      const theme = createMindmapTheme(id);
      expect(theme.name).toBe(id);
      expect(theme.palette.length).toBeGreaterThanOrEqual(8);
      expect(new Set(theme.palette).size).toBe(theme.palette.length);
      palettes.add(theme.palette.join(","));
    }
    expect(palettes.size).toBe(MINDMAP_THEME_IDS.length);
  });

  it("falls back to sujian for unknown or missing themes", () => {
    expect(resolveMindmapTheme(undefined).id).toBe("sujian");
    expect(resolveMindmapTheme(null).id).toBe("sujian");
    expect(
      resolveMindmapTheme({ ...createMindmapTheme("ocean"), name: "custom" }).id,
    ).toBe("sujian");
  });

  it("keeps a known saved theme", () => {
    expect(resolveMindmapTheme(createMindmapTheme("midnight")).id).toBe(
      "midnight",
    );
  });
});

describe("createMindmapData", () => {
  it("applies the chosen layout and theme", () => {
    const theme = createMindmapTheme("forest");
    const data = createMindmapData("路线图", {
      direction: layoutDirection("left"),
      theme,
    });
    expect(data.nodeData.topic).toBe("路线图");
    expect(data.direction).toBe(0);
    expect(data.theme?.name).toBe("forest");
  });

  it("omits layout and theme when not supplied", () => {
    const data = createMindmapData("");
    expect(data.nodeData.topic).toBe("中心主题");
    expect(data.direction).toBeUndefined();
    expect(data.theme).toBeUndefined();
  });
});
