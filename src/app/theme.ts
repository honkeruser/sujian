export type ThemeMode = "system" | "light" | "dark";

export function applyTheme(mode: ThemeMode): void {
  document.documentElement.dataset.theme = mode;
}
