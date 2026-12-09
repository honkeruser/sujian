import type { WorkspaceSettings } from "../lib/ipc/types";
import {
  DEFAULT_PAPER_BACKGROUND,
  normalizePaperBackground,
  paperBackgroundFromSettings,
  paperBackgroundPatch,
  type PaperBackground,
} from "./paper-background";

export type AppearanceTheme = "plain" | "ink" | "paper" | "system";
export type ReadingFont = "system" | "serif" | "song" | "mono";
export type UiDensity = "compact" | "comfortable";

export interface AppearanceSettings {
  theme: AppearanceTheme;
  accentColor: string;
  readingFont: ReadingFont;
  fontSize: number;
  lineWidth: number;
  lineHeight: number;
  density: UiDensity;
  radius: number;
  paper: PaperBackground;
}

export interface AccentPreset {
  name: string;
  value: string;
}

/** 低饱和的八色，避免界面出现荧光色。 */
export const ACCENT_PRESETS: readonly AccentPreset[] = [
  { name: "赭", value: "#8a5a4a" },
  { name: "黛", value: "#4f6572" },
  { name: "松", value: "#5f705c" },
  { name: "茶", value: "#8a6a3c" },
  { name: "绛", value: "#8c4a5a" },
  { name: "靛", value: "#56627a" },
  { name: "墨", value: "#4a4a48" },
  { name: "紫", value: "#745e7a" },
];

export const THEME_OPTIONS: ReadonlyArray<{
  value: AppearanceTheme;
  labelKey:
    | "settings.themeSystem"
    | "settings.themePlain"
    | "settings.themeInk"
    | "settings.themePaper";
}> = [
  { value: "plain", labelKey: "settings.themePlain" },
  { value: "ink", labelKey: "settings.themeInk" },
  { value: "paper", labelKey: "settings.themePaper" },
  { value: "system", labelKey: "settings.themeSystem" },
];

export const FONT_OPTIONS: ReadonlyArray<{
  value: ReadingFont;
  labelKey:
    | "settings.fontSystem"
    | "settings.fontSerif"
    | "settings.fontSong"
    | "settings.fontMono";
}> = [
  { value: "system", labelKey: "settings.fontSystem" },
  { value: "serif", labelKey: "settings.fontSerif" },
  { value: "song", labelKey: "settings.fontSong" },
  { value: "mono", labelKey: "settings.fontMono" },
];

export const DEFAULT_APPEARANCE: AppearanceSettings = {
  theme: "system",
  accentColor: "",
  readingFont: "system",
  fontSize: 16,
  lineWidth: 760,
  lineHeight: 1.75,
  density: "comfortable",
  radius: 12,
  paper: DEFAULT_PAPER_BACKGROUND,
};

const CACHE_KEY = "sujian.appearance.v1";
const THEMES: readonly AppearanceTheme[] = ["plain", "ink", "paper", "system"];
const FONTS: readonly ReadingFont[] = ["system", "serif", "song", "mono"];

function clamp(value: number, min: number, max: number, fallback: number): number {
  if (!Number.isFinite(value)) {
    return fallback;
  }
  return Math.min(max, Math.max(min, value));
}

export function normalizeTheme(value: string): AppearanceTheme {
  if (value === "light") {
    return "plain";
  }
  if (value === "dark") {
    return "ink";
  }
  return (THEMES as readonly string[]).includes(value)
    ? (value as AppearanceTheme)
    : "system";
}

function normalizeFont(value: string): ReadingFont {
  return (FONTS as readonly string[]).includes(value)
    ? (value as ReadingFont)
    : "system";
}

function normalizeAccent(value: string): string {
  return /^#[0-9a-fA-F]{6}$/.test(value) ? value.toLowerCase() : "";
}

function normalizeDensity(value: string): UiDensity {
  return value === "compact" ? "compact" : "comfortable";
}

export function appearanceFromSettings(
  settings: Partial<WorkspaceSettings>,
): AppearanceSettings {
  return {
    theme: normalizeTheme(settings.theme ?? DEFAULT_APPEARANCE.theme),
    accentColor: normalizeAccent(settings.accentColor ?? ""),
    readingFont: normalizeFont(settings.readingFont ?? "system"),
    fontSize: clamp(settings.editorFontSize ?? 16, 14, 20, 16),
    lineWidth: clamp(settings.editorLineWidth ?? 760, 640, 900, 760),
    lineHeight: clamp(settings.editorLineHeight ?? 1.75, 1.4, 2, 1.75),
    density: normalizeDensity(settings.uiDensity ?? "comfortable"),
    radius: clamp(settings.cornerRadius ?? 12, 0, 16, 12),
    paper: paperBackgroundFromSettings(settings),
  };
}

export function updatedAppearance(
  current: AppearanceSettings,
  patch: Partial<AppearanceSettings>,
): AppearanceSettings {
  const next = { ...current, ...patch };
  return {
    theme: normalizeTheme(next.theme),
    accentColor: normalizeAccent(next.accentColor),
    readingFont: normalizeFont(next.readingFont),
    fontSize: clamp(next.fontSize, 14, 20, current.fontSize),
    lineWidth: clamp(next.lineWidth, 640, 900, current.lineWidth),
    lineHeight: clamp(next.lineHeight, 1.4, 2, current.lineHeight),
    density: normalizeDensity(next.density),
    radius: clamp(next.radius, 0, 16, current.radius),
    paper: normalizePaperBackground({
      ...current.paper,
      ...(patch.paper ?? {}),
    }),
  };
}

export function appearancePatch(settings: AppearanceSettings): Partial<WorkspaceSettings> {
  return {
    theme: settings.theme,
    accentColor: settings.accentColor,
    readingFont: settings.readingFont,
    editorFontSize: settings.fontSize,
    editorLineWidth: settings.lineWidth,
    editorLineHeight: settings.lineHeight,
    uiDensity: settings.density,
    cornerRadius: settings.radius,
    ...paperBackgroundPatch(settings.paper),
  };
}

function resolveTheme(theme: AppearanceTheme): "light" | "dark" {
  if (theme === "ink") {
    return "dark";
  }
  if (theme === "paper" || theme === "plain") {
    return "light";
  }
  return window.matchMedia("(prefers-color-scheme: dark)").matches
    ? "dark"
    : "light";
}

function parseHex(hex: string): { r: number; g: number; b: number } | null {
  if (!/^#[0-9a-fA-F]{6}$/.test(hex)) {
    return null;
  }
  return {
    r: Number.parseInt(hex.slice(1, 3), 16),
    g: Number.parseInt(hex.slice(3, 5), 16),
    b: Number.parseInt(hex.slice(5, 7), 16),
  };
}

function mixChannel(channel: number, target: number, amount: number): number {
  return Math.round(channel + (target - channel) * amount);
}

function mixHex(hex: string, target: string, amount: number): string {
  const source = parseHex(hex);
  const destination = parseHex(target);
  if (!source || !destination) {
    return hex;
  }
  const toHex = (value: number) => value.toString(16).padStart(2, "0");
  return (
    "#" +
    toHex(mixChannel(source.r, destination.r, amount)) +
    toHex(mixChannel(source.g, destination.g, amount)) +
    toHex(mixChannel(source.b, destination.b, amount))
  );
}

function channelLuminance(channel: number): number {
  const value = channel / 255;
  return value <= 0.03928
    ? value / 12.92
    : Math.pow((value + 0.055) / 1.055, 2.4);
}

function luminance(hex: string): number {
  const color = parseHex(hex);
  if (!color) {
    return 0;
  }
  return (
    0.2126 * channelLuminance(color.r) +
    0.7152 * channelLuminance(color.g) +
    0.0722 * channelLuminance(color.b)
  );
}

function contrastRatio(left: string, right: string): number {
  const a = luminance(left);
  const b = luminance(right);
  const lighter = Math.max(a, b);
  const darker = Math.min(a, b);
  return (lighter + 0.05) / (darker + 0.05);
}

function readableInk(background: string, dark: string, light: string): string {
  return contrastRatio(background, dark) >= contrastRatio(background, light)
    ? dark
    : light;
}

export function currentAccent(): string {
  return getComputedStyle(document.documentElement)
    .getPropertyValue("--accent")
    .trim();
}

export function applyAppearance(settings: AppearanceSettings): void {
  const root = document.documentElement;
  const resolved = resolveTheme(settings.theme);
  root.dataset.theme = resolved;
  root.dataset.style = settings.theme;
  root.dataset.density = settings.density;
  root.style.setProperty("--editor-font-size", settings.fontSize + "px");
  root.style.setProperty("--editor-line-height", String(settings.lineHeight));
  root.style.setProperty("--line-width", settings.lineWidth + "px");
  root.style.setProperty(
    "--content-width",
    "calc(var(--line-width) + 48px)",
  );
  root.style.setProperty("--radius-sm", Math.max(2, settings.radius - 8) + "px");
  root.style.setProperty("--radius-md", Math.max(4, settings.radius - 4) + "px");
  root.style.setProperty("--radius-lg", settings.radius + "px");
  root.style.setProperty("--radius-xl", settings.radius + 4 + "px");

  if (settings.readingFont === "system") {
    root.style.setProperty("--font-reading", "var(--font-ui)");
  } else if (settings.readingFont === "serif") {
    root.style.setProperty("--font-reading", "var(--font-serif)");
  } else if (settings.readingFont === "song") {
    root.style.setProperty(
      "--font-reading",
      'SimSun, "Songti SC", "Noto Serif SC", serif',
    );
  } else {
    root.style.setProperty("--font-reading", "var(--font-mono)");
  }

  if (settings.accentColor) {
    const strongTarget = resolved === "dark" ? "#ffffff" : "#000000";
    // Keep custom accents legible on the dark canvas without changing them in light themes.
    const accent =
      resolved === "dark"
        ? mixHex(settings.accentColor, "#ffffff", 0.32)
        : settings.accentColor;
    const onAccent = readableInk(
      accent,
      "#1f1f1f",
      "#ffffff",
    );
    root.style.setProperty("--accent", accent);
    root.style.setProperty(
      "--accent-strong",
      mixHex(accent, strongTarget, 0.18),
    );
    root.style.setProperty("--on-accent", onAccent);
  } else {
    root.style.removeProperty("--accent");
    root.style.removeProperty("--accent-strong");
    root.style.removeProperty("--on-accent");
  }
}

export function cacheAppearance(settings: AppearanceSettings): void {
  try {
    window.localStorage.setItem(CACHE_KEY, JSON.stringify(settings));
  } catch {
    // A failed cache only means the next launch may paint one frame later.
  }
}

export function loadCachedAppearance(): AppearanceSettings {
  try {
    const text = window.localStorage.getItem(CACHE_KEY);
    if (!text) {
      return DEFAULT_APPEARANCE;
    }
    const raw: unknown = JSON.parse(text);
    if (typeof raw !== "object" || raw === null) {
      return DEFAULT_APPEARANCE;
    }
    return updatedAppearance(DEFAULT_APPEARANCE, raw as Partial<AppearanceSettings>);
  } catch {
    return DEFAULT_APPEARANCE;
  }
}

