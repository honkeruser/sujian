import type { Node as PMNode } from "@tiptap/pm/model";
import type { MindElixirData, NodeObj } from "mind-elixir";
import { t } from "../../locales/zh-CN";

export interface DocumentHeading {
  level: number;
  text: string;
}

export interface OutlineEntry {
  depth: number;
  topic: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isNodeObj(value: unknown): value is NodeObj {
  if (!isRecord(value)) {
    return false;
  }
  if (typeof value.id !== "string" || typeof value.topic !== "string") {
    return false;
  }
  if (value.children === undefined) {
    return true;
  }
  return Array.isArray(value.children) && value.children.every(isNodeObj);
}

export function isMindmapData(value: unknown): value is MindElixirData {
  return isRecord(value) && isNodeObj(value.nodeData);
}

function randomId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return "mm-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 10);
}

export function collapseWhitespace(raw: string): string {
  return raw.replace(/\s+/g, " ").trim();
}

export function normalizeMindmapTitle(raw: string): string {
  const title = collapseWhitespace(raw);
  return title.length > 0 ? title.slice(0, 120) : t("editor.mindmap.untitled");
}

export interface MindmapCreateOptions {
  direction?: number;
  theme?: MindElixirData["theme"];
}

export function createMindmapData(
  title: string,
  options: MindmapCreateOptions = {},
): MindElixirData {
  const topic = collapseWhitespace(title).slice(0, 200) || t("editor.mindmap.defaultRoot");
  const data: MindElixirData = {
    nodeData: {
      id: randomId(),
      topic,
      children: [],
    },
  };
  if (options.direction !== undefined) {
    data.direction = options.direction;
  }
  if (options.theme) {
    data.theme = options.theme;
  }
  return data;
}

function cloneNode(node: NodeObj): NodeObj {
  const cloned: NodeObj = { ...node };
  if (node.children) {
    cloned.children = node.children.map(cloneNode);
  }
  return cloned;
}

/**
 * Rebuilds the branch tree from document headings while keeping an existing
 * root node (topic, style and id) whenever possible.
 */
export function generateFromHeadings(
  existing: MindElixirData | null,
  title: string,
  headings: DocumentHeading[],
): MindElixirData {
  const root = existing?.nodeData
    ? cloneNode(existing.nodeData)
    : createMindmapData(title).nodeData;
  const children: NodeObj[] = [];
  const stack: { level: number; node: NodeObj }[] = [];

  for (const heading of headings) {
    const topic = collapseWhitespace(heading.text).slice(0, 200);
    if (!topic) {
      continue;
    }
    const node: NodeObj = { id: randomId(), topic, children: [] };
    while (stack.length > 0) {
      const last = stack[stack.length - 1];
      if (!last || last.level < heading.level) {
        break;
      }
      stack.pop();
    }
    const parent = stack[stack.length - 1];
    if (parent) {
      parent.node.children = parent.node.children ?? [];
      parent.node.children.push(node);
    } else {
      children.push(node);
    }
    stack.push({ level: heading.level, node });
  }

  root.children = children;
  return { ...(existing ?? {}), nodeData: root };
}

export function collectDocumentHeadings(doc: PMNode): DocumentHeading[] {
  const headings: DocumentHeading[] = [];
  doc.descendants((node) => {
    if (node.type.name !== "heading") {
      return true;
    }
    const level = Number(node.attrs.level);
    const text = collapseWhitespace(node.textContent);
    if (text) {
      headings.push({ level: Number.isFinite(level) ? level : 1, text });
    }
    return false;
  });
  return headings;
}

export function countMindmapNodes(data: MindElixirData): number {
  let count = 0;
  const stack: NodeObj[] = [data.nodeData];
  while (stack.length > 0) {
    const node = stack.pop();
    if (!node) {
      continue;
    }
    count += 1;
    if (node.children) {
      stack.push(...node.children);
    }
  }
  return count;
}

export function collectOutline(data: MindElixirData): OutlineEntry[] {
  const entries: OutlineEntry[] = [];
  const walk = (node: NodeObj, depth: number): void => {
    if (depth > 0) {
      entries.push({ depth, topic: collapseWhitespace(node.topic) || t("editor.mindmap.untitled") });
    }
    if (node.children) {
      for (const child of node.children) {
        walk(child, depth + 1);
      }
    }
  };
  walk(data.nodeData, 0);
  return entries;
}

export function mindmapToMarkdown(data: MindElixirData): string {
  const root = collapseWhitespace(data.nodeData.topic) || t("editor.mindmap.untitled");
  const lines = ["# " + root];
  for (const entry of collectOutline(data)) {
    const level = Math.min(6, Math.max(2, entry.depth + 1));
    lines.push("#".repeat(level) + " " + entry.topic);
  }
  return lines.join("\n");
}

export function formatNodeCount(count: number): string {
  return t("editor.mindmap.nodeCount").replace("{count}", String(count));
}

export function formatRelativeTime(timestampMs: number): string {
  if (!Number.isFinite(timestampMs) || timestampMs <= 0) {
    return "";
  }
  const now = Date.now();
  const diff = now - timestampMs;
  if (diff < 60_000) {
    return t("editor.mindmap.justNow");
  }
  const minutes = Math.floor(diff / 60_000);
  if (minutes < 60) {
    return t("editor.mindmap.minutesAgo").replace("{count}", String(minutes));
  }
  const hours = Math.floor(minutes / 60);
  if (hours < 24) {
    return t("editor.mindmap.hoursAgo").replace("{count}", String(hours));
  }
  const date = new Date(timestampMs);
  if (date.getFullYear() === new Date(now).getFullYear()) {
    return new Intl.DateTimeFormat("zh-CN", { month: "numeric", day: "numeric" }).format(date);
  }
  return new Intl.DateTimeFormat("zh-CN", {
    year: "numeric",
    month: "numeric",
    day: "numeric",
  }).format(date);
}

export function formatMindmapMeta(count: number, mtimeMs: number): string {
  const parts = [formatNodeCount(count)];
  const time = formatRelativeTime(mtimeMs);
  if (time) {
    parts.push(t("editor.mindmap.updatedAt").replace("{time}", time));
  }
  return parts.join(" · ");
}

