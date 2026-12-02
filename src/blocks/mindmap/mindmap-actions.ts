import type { Editor } from "@tiptap/core";
import type { Node as PMNode } from "@tiptap/pm/model";
import { NodeSelection } from "@tiptap/pm/state";
import * as storage from "../../lib/storage";
import { t } from "../../locales/zh-CN";
import { notifyError, notifySuccess } from "../../stores/toast-store";
import { copyTextToClipboard, buildMindmapFence } from "./mindmap-clipboard";
import { sujianExtra } from "../../editor/sujian-assets";
import {
  isMindmapData,
  mindmapToMarkdown,
  normalizeMindmapTitle,
} from "./mindmap-model";
import { findMindmapNode } from "./mindmap-events";

function nodeFile(node: PMNode): string {
  return typeof node.attrs.file === "string" ? node.attrs.file : "";
}

function nodeTitle(node: PMNode): string {
  return typeof node.attrs.title === "string" ? node.attrs.title : "";
}

function nodeExtra(node: PMNode): Record<string, unknown> {
  return sujianExtra(node.attrs.extra);
}

export function selectMindmapBlock(editor: Editor, pos: number): void {
  const selection = NodeSelection.create(editor.state.doc, pos);
  editor.view.dispatch(editor.state.tr.setSelection(selection));
  editor.view.focus();
}

export function deleteMindmapBlock(editor: Editor, pos: number): void {
  const node = editor.state.doc.nodeAt(pos);
  if (!node || node.type.name !== "mindmapBlock") {
    return;
  }
  const tr = editor.state.tr.delete(pos, pos + node.nodeSize);
  editor.view.dispatch(tr);
  editor.view.focus();
  notifySuccess(t("editor.mindmap.deleteSuccess"));
}

export async function copyMindmapBlock(
  editor: Editor,
  pos: number,
): Promise<boolean> {
  const node = editor.state.doc.nodeAt(pos);
  if (!node || node.type.name !== "mindmapBlock") {
    return false;
  }
  selectMindmapBlock(editor, pos);
  let copied = false;
  try {
    copied = document.execCommand("copy");
  } catch {
    copied = false;
  }
  if (copied) {
    notifySuccess(t("editor.mindmap.copySuccess"));
    return true;
  }
  const file = nodeFile(node);
  if (!file) {
    return false;
  }
  try {
    const info = await storage.mindmapLoad(file);
    const title = normalizeMindmapTitle(nodeTitle(node) || info.title);
    if (
      await copyTextToClipboard(
        buildMindmapFence(file, title, nodeExtra(node)),
      )
    ) {
      notifySuccess(t("editor.mindmap.copySuccess"));
      return true;
    }
  } catch (error) {
    notifyError(t("editor.mindmap.copyFailed"), error);
  }
  return false;
}

export async function copyMindmapAsMarkdown(
  file: string,
): Promise<boolean> {
  try {
    const info = await storage.mindmapLoad(file);
    if (!isMindmapData(info.data)) {
      throw new Error("invalid mindmap data");
    }
    if (await copyTextToClipboard(mindmapToMarkdown(info.data))) {
      notifySuccess(t("editor.mindmap.copyOutlineSuccess"));
      return true;
    }
  } catch (error) {
    notifyError(t("editor.mindmap.copyFailed"), error);
  }
  return false;
}

export { findMindmapNode };

