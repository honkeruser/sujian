import type { Editor } from "@tiptap/core";
import type { Node as PMNode } from "@tiptap/pm/model";

export interface MindmapAssetStats {
  file: string;
  title: string;
  thumbnailSvg: string | null;
  mtimeMs: number;
  nodeCount: number;
}

export interface MindmapNodeLocation {
  node: PMNode;
  pos: number;
}

type SavedListener = (stats: MindmapAssetStats) => void;

const listeners = new Set<SavedListener>();

export function subscribeMindmapSaved(listener: SavedListener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function emitMindmapSaved(stats: MindmapAssetStats): void {
  for (const listener of listeners) {
    listener(stats);
  }
}

export function findMindmapNode(
  doc: PMNode,
  file: string,
): MindmapNodeLocation | null {
  if (!file) {
    return null;
  }
  let found: MindmapNodeLocation | null = null;
  doc.descendants((node, pos) => {
    if (found) {
      return false;
    }
    if (node.type.name === "mindmapBlock" && node.attrs.file === file) {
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
export function applyMindmapStats(
  editor: Editor,
  stats: MindmapAssetStats,
): boolean {
  const { state } = editor;
  const tr = state.tr;
  let changed = false;
  state.doc.descendants((node, pos) => {
    if (node.type.name !== "mindmapBlock" || node.attrs.file !== stats.file) {
      return true;
    }
    tr.setNodeMarkup(pos, undefined, {
      ...node.attrs,
      file: stats.file,
      title: stats.title || node.attrs.title,
      thumbnailSvg: stats.thumbnailSvg,
      mtimeMs: stats.mtimeMs,
      nodeCount: stats.nodeCount,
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

export interface MindmapNodePatch {
  file?: string;
  title?: string;
  thumbnailSvg?: string | null;
  mtimeMs?: number;
  nodeCount?: number;
}

/**
 * Updates one card by document position. Used when a legacy card had no file
 * yet and the editor just created one, so a file-based lookup cannot find it.
 */
export function updateMindmapNode(
  editor: Editor,
  pos: number,
  patch: MindmapNodePatch,
): boolean {
  const node = editor.state.doc.nodeAt(pos);
  if (!node || node.type.name !== "mindmapBlock") {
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

