import type {
  NotebookNode,
  PageNode,
  SectionNode,
} from "../../lib/storage";

export interface CursorPosition {
  notebook: NotebookNode;
  section: SectionNode | null;
  page: PageNode | null;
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
