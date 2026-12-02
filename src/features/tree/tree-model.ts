import type {
  NodeKind,
  NotebookNode,
  PageNode,
  SectionNode,
} from "../../lib/storage";
import type { UiDensity } from "../../app/appearance";

export type TreeRowKind = NodeKind | "empty-sections" | "empty-pages";

export interface TreeRowData {
  key: string;
  kind: TreeRowKind;
  level: 1 | 2 | 3;
  relPath: string;
  name: string;
  icon: string;
  broken: boolean;
  expanded: boolean;
  pageCount: number;
  height: number;
  notebook: NotebookNode;
  section: SectionNode | null;
  page: PageNode | null;
}

export interface CursorPosition {
  notebook: NotebookNode;
  section: SectionNode | null;
  page: PageNode | null;
}

export function collectVisibleRows(
  notebooks: NotebookNode[],
  expanded: ReadonlySet<string>,
  density: UiDensity = "comfortable",
): TreeRowData[] {
  const rows: TreeRowData[] = [];
  const rowHeight = density === "compact" ? 26 : 30;
  const emptyHeight = density === "compact" ? 48 : 56;
  for (const notebook of notebooks) {
    const notebookOpen = expanded.has(notebook.relPath);
    const pageCount = notebook.sections.reduce(
      (total, section) => total + section.pages.length,
      0,
    );
    rows.push({
      key: notebook.relPath,
      kind: "notebook",
      level: 1,
      relPath: notebook.relPath,
      name: notebook.name,
      icon: notebook.icon,
      broken: notebook.broken,
      expanded: notebookOpen,
      pageCount,
      height: rowHeight,
      notebook,
      section: null,
      page: null,
    });
    if (!notebookOpen) {
      continue;
    }
    if (notebook.sections.length === 0) {
      rows.push({
        key: "empty-sections:" + notebook.relPath,
        kind: "empty-sections",
        level: 2,
        relPath: notebook.relPath,
        name: "",
        icon: "",
        broken: false,
        expanded: false,
        pageCount: 0,
        height: emptyHeight,
        notebook,
        section: null,
        page: null,
      });
    }
    for (const section of notebook.sections) {
      const sectionOpen = expanded.has(section.relPath);
      rows.push({
        key: section.relPath,
        kind: "section",
        level: 2,
        relPath: section.relPath,
        name: section.name,
        icon: "",
        broken: section.broken,
        expanded: sectionOpen,
        pageCount: section.pages.length,
        height: rowHeight,
        notebook,
        section,
        page: null,
      });
      if (!sectionOpen) {
        continue;
      }
      if (section.pages.length === 0) {
        rows.push({
          key: "empty-pages:" + section.relPath,
          kind: "empty-pages",
          level: 3,
          relPath: section.relPath,
          name: "",
          icon: "",
          broken: false,
          expanded: false,
          pageCount: 0,
          height: emptyHeight,
          notebook,
          section,
          page: null,
        });
      }
      for (const page of section.pages) {
        rows.push({
          key: page.relPath,
          kind: "page",
          level: 3,
          relPath: page.relPath,
          name: page.title,
          icon: "",
          broken: page.broken,
          expanded: false,
          pageCount: 0,
          height: rowHeight,
          notebook,
          section,
          page,
        });
      }
    }
  }
  return rows;
}

export function findCursor(
  notebooks: NotebookNode[],
  relPath: string,
): CursorPosition | null {
  for (const notebook of notebooks) {
    if (notebook.relPath === relPath) {
      return { notebook, section: null, page: null };
    }
    for (const section of notebook.sections) {
      if (section.relPath === relPath) {
        return { notebook, section, page: null };
      }
      for (const page of section.pages) {
        if (page.relPath === relPath) {
          return { notebook, section, page };
        }
      }
    }
  }
  return null;
}

export function ancestorsOf(relPath: string): string[] {
  const parts = relPath.split("/");
  const ancestors: string[] = [];
  for (let index = 1; index < parts.length; index += 1) {
    ancestors.push(parts.slice(0, index).join("/"));
  }
  return ancestors;
}

export function remapPath(path: string, oldPrefix: string, newPrefix: string): string {
  if (path === oldPrefix) {
    return newPrefix;
  }
  if (path.startsWith(oldPrefix + "/")) {
    return newPrefix + path.slice(oldPrefix.length);
  }
  return path;
}

export function remapPaths(
  paths: ReadonlySet<string>,
  oldPrefix: string,
  newPrefix: string,
): Set<string> {
  const next = new Set<string>();
  for (const path of paths) {
    next.add(remapPath(path, oldPrefix, newPrefix));
  }
  return next;
}

export function formatTreeTime(iso: string, now = new Date()): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return "";
  }
  const pad = (value: number) => String(value).padStart(2, "0");
  const sameDay =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate();
  if (sameDay) {
    return pad(date.getHours()) + ":" + pad(date.getMinutes());
  }
  if (date.getFullYear() === now.getFullYear()) {
    return pad(date.getMonth() + 1) + "-" + pad(date.getDate());
  }
  return (
    date.getFullYear() +
    "-" +
    pad(date.getMonth() + 1) +
    "-" +
    pad(date.getDate())
  );
}

export function displayTitle(value: string): string {
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : "未命名";
}
