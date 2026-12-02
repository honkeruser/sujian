import { cssColor } from "../../lib/css-color";
import { t } from "../../locales/zh-CN";
import { formatTimestamp } from "../../lib/format";

export type DrawTemplateId = "blank" | "flowchart" | "mindmap";

export interface DrawAppState {
  viewBackgroundColor: string;
  gridSize: number;
}

export interface DrawScene {
  type: "excalidraw";
  version: number;
  source: string;
  elements: unknown[];
  appState: DrawAppState;
  files: Record<string, unknown>;
}

export const DRAW_TEMPLATE_IDS: readonly DrawTemplateId[] = [
  "blank",
  "flowchart",
  "mindmap",
];

export function isDrawTemplateId(value: string): value is DrawTemplateId {
  return (DRAW_TEMPLATE_IDS as readonly string[]).includes(value);
}

export function createEmptyDrawScene(
  background = cssColor("--draw-canvas-bg"),
): DrawScene {
  return {
    type: "excalidraw",
    version: 2,
    source: "sujian",
    elements: [],
    appState: {
      viewBackgroundColor: background,
      gridSize: 20,
    },
    files: {},
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function isDrawScene(value: unknown): value is DrawScene {
  if (!isRecord(value)) {
    return false;
  }
  return Array.isArray(value.elements) && isRecord(value.appState);
}

export function collapseDrawWhitespace(raw: string): string {
  return raw.replace(/\s+/g, " ").trim();
}

export function normalizeDrawTitle(raw: string): string {
  const title = collapseDrawWhitespace(raw);
  return title.length > 0 ? title.slice(0, 120) : t("editor.draw.untitled");
}

export function formatDrawElementCount(count: number): string {
  return t("editor.draw.elementCount").replace("{count}", String(count));
}

export function formatDrawTime(timestampMs: number): string {
  if (!Number.isFinite(timestampMs) || timestampMs <= 0) {
    return "";
  }
  return formatTimestamp(new Date(timestampMs).toISOString());
}

export function formatDrawMeta(count: number, mtimeMs: number): string {
  const parts = [formatDrawElementCount(count)];
  const time = formatDrawTime(mtimeMs);
  if (time) {
    parts.push(t("editor.draw.updatedAt").replace("{time}", time));
  }
  return parts.join(" · ");
}

export function drawTemplateLabel(template: DrawTemplateId): string {
  return t(("editor.draw.template." + template) as
    | "editor.draw.template.blank"
    | "editor.draw.template.flowchart"
    | "editor.draw.template.mindmap");
}

