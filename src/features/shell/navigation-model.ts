import type { NotebookNode, SectionNode } from "../../lib/storage";

export interface ActiveLocation {
  notebook: NotebookNode | null;
  section: SectionNode | null;
}

const SECTION_COLORS = [
  "var(--accent)",
  "var(--success)",
  "var(--warning)",
  "var(--hl-blue-fg)",
  "var(--hl-purple-fg)",
  "var(--hl-pink-fg)",
  "var(--hl-orange-fg)",
  "var(--hl-green-fg)",
] as const;

export function findNotebookByPath(
  notebooks: NotebookNode[],
  relPath: string | null,
): NotebookNode | null {
  if (!relPath) {
    return null;
  }
  return notebooks.find((notebook) => notebook.relPath === relPath) ?? null;
}

export function findSectionByPath(
  notebooks: NotebookNode[],
  relPath: string | null,
): { notebook: NotebookNode; section: SectionNode } | null {
  if (!relPath) {
    return null;
  }
  for (const notebook of notebooks) {
    const section = notebook.sections.find((item) => item.relPath === relPath);
    if (section) {
      return { notebook, section };
    }
  }
  return null;
}

export function resolveActiveLocation(
  notebooks: NotebookNode[],
  notebookPath: string | null,
  sectionPath: string | null,
): ActiveLocation {
  const notebook = findNotebookByPath(notebooks, notebookPath) ?? notebooks[0] ?? null;
  if (!notebook) {
    return { notebook: null, section: null };
  }
  const section =
    (sectionPath
      ? notebook.sections.find((item) => item.relPath === sectionPath)
      : undefined) ??
    notebook.sections[0] ??
    null;
  return { notebook, section };
}

export function notebookGlyph(notebook: NotebookNode): string {
  const icon = notebook.icon.trim();
  const source = icon.length > 0 ? icon : notebook.name.trim();
  if (source.length === 0) {
    return "书";
  }
  return Array.from(source)[0] ?? "书";
}

export function sectionColor(seed: string): string {
  let hash = 0;
  for (const char of seed) {
    hash = (hash * 31 + (char.codePointAt(0) ?? 0)) >>> 0;
  }
  return SECTION_COLORS[hash % SECTION_COLORS.length] ?? "var(--accent)";
}
