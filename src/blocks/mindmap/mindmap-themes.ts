import type { Theme } from "mind-elixir";

import { cssColor } from "../../lib/css-color";

export const MINDMAP_LAYOUT_IDS = ["side", "right", "left"] as const;

export type MindmapLayoutId = (typeof MINDMAP_LAYOUT_IDS)[number];

const LAYOUT_DIRECTIONS: Record<MindmapLayoutId, number> = {
  left: 0,
  right: 1,
  side: 2,
};

export function layoutDirection(layout: MindmapLayoutId): number {
  return LAYOUT_DIRECTIONS[layout];
}

export function layoutFromDirection(direction: unknown): MindmapLayoutId {
  if (direction === 0) {
    return "left";
  }
  if (direction === 1) {
    return "right";
  }
  return "side";
}

export const MINDMAP_THEME_IDS = [
  "sujian",
  "ocean",
  "forest",
  "sunset",
  "berry",
  "midnight",
  "mono",
] as const;

export type MindmapThemeId = (typeof MINDMAP_THEME_IDS)[number];

interface ThemeDefinition {
  type: "light" | "dark";
  palette: readonly string[];
  cssVar: Theme["cssVar"];
}

const SUJIAN_FALLBACK_PALETTE = [
  "#2563eb",
  "#0891b2",
  "#7c3aed",
  "#db2777",
  "#ea580c",
  "#ca8a04",
  "#16a34a",
  "#475569",
];

const FIXED_THEMES: Record<Exclude<MindmapThemeId, "sujian">, ThemeDefinition> = {
  ocean: {
    type: "light",
    palette: [
      "#2563eb",
      "#0891b2",
      "#0d9488",
      "#3b82f6",
      "#06b6d4",
      "#14b8a6",
      "#6366f1",
      "#0284c7",
      "#38bdf8",
      "#4f46e5",
    ],
    cssVar: {
      "--bgcolor": "#f2f8fd",
      "--root-bgcolor": "#0f3d5e",
      "--root-color": "#e0f2fe",
      "--main-bgcolor": "#ffffff",
      "--main-color": "#bae6fd",
      "--color": "#0f172a",
      "--selected": "#dbeafe",
      "--panel-bgcolor": "#ffffff",
      "--panel-color": "#0f172a",
      "--panel-border-color": "#dbeafe",
    },
  },
  forest: {
    type: "light",
    palette: [
      "#15803d",
      "#0f766e",
      "#4d7c0f",
      "#65a30d",
      "#047857",
      "#16a34a",
      "#0d9488",
      "#3f6212",
      "#22c55e",
      "#84cc16",
    ],
    cssVar: {
      "--bgcolor": "#f4f9f4",
      "--root-bgcolor": "#1f4d2e",
      "--root-color": "#ecfdf5",
      "--main-bgcolor": "#ffffff",
      "--main-color": "#bbf7d0",
      "--color": "#132a1a",
      "--selected": "#dcfce7",
      "--panel-bgcolor": "#ffffff",
      "--panel-color": "#132a1a",
      "--panel-border-color": "#dcfce7",
    },
  },
  sunset: {
    type: "light",
    palette: [
      "#c2410c",
      "#e11d48",
      "#d97706",
      "#ea580c",
      "#be123c",
      "#b45309",
      "#f97316",
      "#9a3412",
      "#f59e0b",
      "#eab308",
    ],
    cssVar: {
      "--bgcolor": "#fff8f1",
      "--root-bgcolor": "#7c2d12",
      "--root-color": "#ffedd5",
      "--main-bgcolor": "#ffffff",
      "--main-color": "#fed7aa",
      "--color": "#431407",
      "--selected": "#ffedd5",
      "--panel-bgcolor": "#ffffff",
      "--panel-color": "#431407",
      "--panel-border-color": "#ffedd5",
    },
  },
  berry: {
    type: "light",
    palette: [
      "#7e22ce",
      "#be185d",
      "#a21caf",
      "#9333ea",
      "#db2777",
      "#c026d3",
      "#6366f1",
      "#8b5cf6",
      "#ec4899",
      "#d946ef",
    ],
    cssVar: {
      "--bgcolor": "#faf5ff",
      "--root-bgcolor": "#4c1d95",
      "--root-color": "#f5f3ff",
      "--main-bgcolor": "#ffffff",
      "--main-color": "#ddd6fe",
      "--color": "#2e1065",
      "--selected": "#ede9fe",
      "--panel-bgcolor": "#ffffff",
      "--panel-color": "#2e1065",
      "--panel-border-color": "#ede9fe",
    },
  },
  midnight: {
    type: "dark",
    palette: [
      "#60a5fa",
      "#a78bfa",
      "#f472b6",
      "#34d399",
      "#fbbf24",
      "#22d3ee",
      "#fb7185",
      "#818cf8",
      "#4ade80",
      "#facc15",
    ],
    cssVar: {
      "--bgcolor": "#0f172a",
      "--root-bgcolor": "#e2e8f0",
      "--root-color": "#0f172a",
      "--main-bgcolor": "#1e293b",
      "--main-color": "#64748b",
      "--color": "#e2e8f0",
      "--selected": "#2563eb",
      "--panel-bgcolor": "#1e293b",
      "--panel-color": "#e2e8f0",
      "--panel-border-color": "#334155",
    },
  },
  mono: {
    type: "light",
    palette: [
      "#64748b",
      "#475569",
      "#94a3b8",
      "#334155",
      "#78716c",
      "#57534e",
      "#a8a29e",
      "#44403c",
      "#71717a",
      "#52525b",
    ],
    cssVar: {
      "--bgcolor": "#fafafa",
      "--root-bgcolor": "#18181b",
      "--root-color": "#fafafa",
      "--main-bgcolor": "#ffffff",
      "--main-color": "#e4e4e7",
      "--color": "#27272a",
      "--selected": "#e4e4e7",
      "--panel-bgcolor": "#ffffff",
      "--panel-color": "#27272a",
      "--panel-border-color": "#e4e4e7",
    },
  },
};

function styleToken(name: string, fallback: string): string {
  if (typeof document === "undefined") {
    return fallback;
  }
  return cssColor(name) || fallback;
}

function createSujianTheme(): Theme {
  return {
    name: "sujian",
    type:
      typeof document !== "undefined" &&
      document.documentElement.dataset.theme === "dark"
        ? "dark"
        : "light",
    palette: Array.from({ length: 8 }, (_, index) =>
      styleToken(
        "--mindmap-color-" + (index + 1),
        SUJIAN_FALLBACK_PALETTE[index] ?? "#2563eb",
      ),
    ),
    cssVar: {
      "--bgcolor": styleToken("--bg", "#ffffff"),
      "--root-bgcolor": styleToken("--text-1", "#1f2328"),
      "--root-color": styleToken("--surface", "#ffffff"),
      "--main-bgcolor": styleToken("--surface", "#ffffff"),
      "--main-color": styleToken("--border", "#d0d7de"),
      "--color": styleToken("--text-1", "#1f2328"),
      "--selected": styleToken("--accent", "#2563eb"),
      "--panel-bgcolor": styleToken("--surface", "#ffffff"),
      "--panel-color": styleToken("--text-1", "#1f2328"),
      "--panel-border-color": styleToken("--border", "#d0d7de"),
    },
  };
}

export function createMindmapTheme(id: MindmapThemeId): Theme {
  if (id === "sujian") {
    return createSujianTheme();
  }
  const definition = FIXED_THEMES[id];
  return {
    name: id,
    type: definition.type,
    palette: [...definition.palette],
    cssVar: { ...definition.cssVar },
  };
}

export function resolveMindmapTheme(theme: Theme | undefined | null): {
  id: MindmapThemeId;
  theme: Theme;
} {
  const id =
    MINDMAP_THEME_IDS.find((candidate) => candidate === theme?.name) ??
    "sujian";
  return { id, theme: createMindmapTheme(id) };
}
