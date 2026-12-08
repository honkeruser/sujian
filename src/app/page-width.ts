export type PageWidth = "standard" | "wide";

export function pageWidthFromSettings(value: unknown): PageWidth {
  return value === "wide" ? "wide" : "standard";
}
