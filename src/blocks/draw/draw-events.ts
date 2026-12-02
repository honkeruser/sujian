import type { Editor } from "@tiptap/core";
import type { Node as PMNode } from "@tiptap/pm/model";

export interface DrawAssetStats {
  file: string;
  title: string;
  thumbnailSvg: string | null;
  mtimeMs: number;
  elementCount: number;
}

export interface DrawNodeLocation {
  node: PMNode;
  pos: number;
}

type SavedListener = (stats: DrawAssetStats) => void;

const listeners = new Set<SavedListener>();

export function subscribeDrawSaved(listener: SavedListener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function emitDrawSaved(stats: DrawAssetStats): void {
  for (const listener of listeners) {
    listener(stats);
  }
}

export function findDrawNode(
  doc: PMNode,
  file: string,
): DrawNodeLocation | null {
  if (!file) {
    return null;
  }
  let found: DrawNodeLocation | null = null;
  doc.descendants((node, pos) => {
    if (found) {
      return false;
    }
    if (node.type.name === "drawBlock" && node.attrs.file === file) {
      found = { node, pos };
      return false;
    }
    return true;
  });
  return found;
}

/**
 * Refreshes the cached card attributes without touching the Markdown fence.
 * The transaction is kept out of undo history.
 */
export function applyDrawStats(
  editor: Editor,
  stats: DrawAssetStats,
): boolean {
  const { state } = editor;
  const tr = state.tr;
  let changed = false;
  state.doc.descendants((node, pos) => {
    if (node.type.name !== "drawBlock" || node.attrs.file !== stats.file) {
      return true;
    }
    tr.setNodeMarkup(pos, undefined, {
      ...node.attrs,
      file: stats.file,
      title: stats.title || node.attrs.title,
      thumbnailSvg:
        typeof stats.thumbnailSvg === "string"
          ? stats.thumbnailSvg
          : node.attrs.thumbnailSvg,
      mtimeMs: stats.mtimeMs,
      elementCount: stats.elementCount,
    });
    changed = true;
    return true;
  });
  if (changed) {
    tr.setMeta("addToHistory", false);
    editor.view.dispatch(tr);
  }
  return changed;
}

export interface DrawNodePatch {
  file?: string;
  title?: string;
  thumbnailSvg?: string | null;
  mtimeMs?: number;
  elementCount?: number;
}

export function updateDrawNode(
  editor: Editor,
  pos: number,
  patch: DrawNodePatch,
): boolean {
  const node = editor.state.doc.nodeAt(pos);
  if (!node || node.type.name !== "drawBlock") {
    return false;
  }
  const tr = editor.state.tr.setNodeMarkup(pos, undefined, {
    ...node.attrs,
    ...patch,
  });
  tr.setMeta("addToHistory", false);
  editor.view.dispatch(tr);
  return true;
}
