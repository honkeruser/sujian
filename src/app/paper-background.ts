import type { WorkspaceSettings } from "../lib/ipc/types";
import type { MessageKey } from "../locales/zh-CN";

export type PaperPresetGroup = "line" | "texture" | "image";

export type PaperPresetId =
  | "none"
  | "ruled"
  | "letter"
  | "grid"
  | "grid-lg"
  | "dots"
  | "vert"
  | "kraft"
  | "rice"
  | "linen"
  | "aged"
  | "mist"
  | "dusk"
  | "custom";

export type PaperTint = "auto" | "paper" | "warm" | "grey" | "cool" | "kraft";
export type PaperScope = "full" | "sheet";

export interface PaperBackground {
  preset: PaperPresetId;
  tint: PaperTint;
  /** 线条浓度，8–60（百分比）。 */
  strength: number;
  /** 行距倍率，基于 28px 的正文行高。 */
  gapScale: number;
  scope: PaperScope;
  /** 自定义图片的工作区相对路径；空字符串表示没有图片。 */
  image: string;
}

type PaperLabelKey = Extract<MessageKey, `paper.${string}`>;

export interface PaperPreset {
  id: PaperPresetId;
  group: PaperPresetGroup;
  labelKey: PaperLabelKey;
  /** 线条类预设才可以调浓度与间距。 */
  pattern: boolean;
  baseGap?: number;
}

export const PAPER_PRESETS: readonly PaperPreset[] = [
  { id: "none", group: "line", labelKey: "paper.none", pattern: false },
  { id: "ruled", group: "line", labelKey: "paper.ruled", pattern: true },
  { id: "letter", group: "line", labelKey: "paper.letter", pattern: true },
  { id: "grid", group: "line", labelKey: "paper.grid", pattern: true },
  { id: "grid-lg", group: "line", labelKey: "paper.gridLg", pattern: true, baseGap: 44 },
  { id: "dots", group: "line", labelKey: "paper.dots", pattern: true },
  { id: "vert", group: "line", labelKey: "paper.vert", pattern: true },
  { id: "kraft", group: "texture", labelKey: "paper.kraft", pattern: false },
  { id: "rice", group: "texture", labelKey: "paper.rice", pattern: false },
  { id: "linen", group: "texture", labelKey: "paper.linen", pattern: false },
  { id: "aged", group: "texture", labelKey: "paper.aged", pattern: false },
  { id: "mist", group: "image", labelKey: "paper.mist", pattern: false },
  { id: "dusk", group: "image", labelKey: "paper.dusk", pattern: false },
  { id: "custom", group: "image", labelKey: "paper.custom", pattern: false },
];

export const PAPER_TINTS: ReadonlyArray<{
  id: PaperTint;
  labelKey: PaperLabelKey;
}> = [
  { id: "auto", labelKey: "paper.tintAuto" },
  { id: "paper", labelKey: "paper.tintPaper" },
  { id: "warm", labelKey: "paper.tintWarm" },
  { id: "grey", labelKey: "paper.tintGrey" },
  { id: "cool", labelKey: "paper.tintCool" },
  { id: "kraft", labelKey: "paper.tintKraft" },
];

export const DEFAULT_PAPER_BACKGROUND: PaperBackground = {
  preset: "none",
  tint: "auto",
  strength: 28,
  gapScale: 1,
  scope: "full",
  image: "",
};

const PRESET_IDS = new Set<string>(PAPER_PRESETS.map((preset) => preset.id));
const TINT_IDS = new Set<string>(PAPER_TINTS.map((tint) => tint.id));
function clampStrength(value: number): number {
  if (!Number.isFinite(value)) {
    return DEFAULT_PAPER_BACKGROUND.strength;
  }
  return Math.min(60, Math.max(8, Math.round(value)));
}

function normalizeGap(value: number): number {
  if (!Number.isFinite(value)) {
    return DEFAULT_PAPER_BACKGROUND.gapScale;
  }
  // 与 Rust 侧阈值保持一致，避免工作区文件被两端解释成不同档位。
  if (Math.abs(value - 0.8) < 0.1) {
    return 0.8;
  }
  if (Math.abs(value - 1.3) < 0.1) {
    return 1.3;
  }
  return 1;
}

function normalizeImage(value: string): string {
  const trimmed = value.trim();
  if (
    !trimmed.startsWith(".sujian/assets/") ||
    trimmed.includes("..") ||
    trimmed.includes("\\")
  ) {
    return "";
  }
  return trimmed;
}

export function paperBackgroundFromSettings(
  settings: Partial<WorkspaceSettings>,
): PaperBackground {
  return normalizePaperBackground({
    preset: settings.pageBackground as PaperPresetId | undefined,
    tint: settings.pageBackgroundTint as PaperTint | undefined,
    strength: settings.pageBackgroundStrength,
    gapScale: settings.pageBackgroundGap,
    scope: settings.pageBackgroundScope as PaperScope | undefined,
    image: settings.pageBackgroundImage,
  });
}

export function normalizePaperBackground(
  value: Partial<PaperBackground> | null | undefined,
): PaperBackground {
  const preset =
    typeof value?.preset === "string" && PRESET_IDS.has(value.preset)
      ? value.preset
      : DEFAULT_PAPER_BACKGROUND.preset;
  const tint =
    typeof value?.tint === "string" && TINT_IDS.has(value.tint)
      ? value.tint
      : DEFAULT_PAPER_BACKGROUND.tint;
  const scope = value?.scope === "sheet" ? "sheet" : "full";
  return {
    preset,
    tint,
    strength: clampStrength(value?.strength ?? DEFAULT_PAPER_BACKGROUND.strength),
    gapScale: normalizeGap(value?.gapScale ?? DEFAULT_PAPER_BACKGROUND.gapScale),
    scope,
    image: normalizeImage(value?.image ?? ""),
  };
}

export function paperBackgroundPatch(
  paper: PaperBackground,
): Partial<WorkspaceSettings> {
  const normalized = normalizePaperBackground(paper);
  return {
    pageBackground: normalized.preset,
    pageBackgroundTint: normalized.tint,
    pageBackgroundStrength: normalized.strength,
    pageBackgroundGap: normalized.gapScale,
    pageBackgroundScope: normalized.scope,
    pageBackgroundImage: normalized.image,
  };
}

export function paperPreset(id: PaperPresetId): PaperPreset {
  return PAPER_PRESETS.find((preset) => preset.id === id) ?? PAPER_PRESETS[0]!;
}

export function paperBaseGap(id: PaperPresetId): number {
  return paperPreset(id).baseGap ?? 28;
}

