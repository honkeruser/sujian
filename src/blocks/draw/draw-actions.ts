import type { Editor } from "@tiptap/core";
import type { Node as PMNode } from "@tiptap/pm/model";
import { NodeSelection } from "@tiptap/pm/state";
import * as storage from "../../lib/storage";
import { t } from "../../locales/zh-CN";
import { notifyError, notifySuccess } from "../../stores/toast-store";
import { sujianExtra } from "../../editor/sujian-assets";
import { buildDrawFence, copyTextToClipboard } from "./draw-clipboard";
import {
  drawSvgToPngBlob,
  copyDrawPng,
  downloadBlob,
  downloadDrawSvg,
  safeDrawFileName,
} from "./draw-export";
import { normalizeDrawTitle } from "./draw-model";
import { updateDrawNode } from "./draw-events";

function nodeFile(node: PMNode): string {
  return typeof node.attrs.file === "string" ? node.attrs.file : "";
}

function nodeTitle(node: PMNode): string {
  return typeof node.attrs.title === "string" ? node.attrs.title : "";
}

function nodeExtra(node: PMNode): Record<string, unknown> {
  return sujianExtra(node.attrs.extra);
}

export function selectDrawBlock(editor: Editor, pos: number): void {
  const selection = NodeSelection.create(editor.state.doc, pos);
  editor.view.dispatch(editor.state.tr.setSelection(selection));
  editor.view.focus();
}

export function deleteDrawBlock(editor: Editor, pos: number): void {
  const node = editor.state.doc.nodeAt(pos);
  if (!node || node.type.name !== "drawBlock") {
    return;
  }
  const tr = editor.state.tr.delete(pos, pos + node.nodeSize);
  editor.view.dispatch(tr);
  editor.view.focus();
  notifySuccess(t("editor.draw.deleteSuccess"));
}

export async function copyDrawBlock(
  editor: Editor,
  pos: number,
): Promise<boolean> {
  const node = editor.state.doc.nodeAt(pos);
  if (!node || node.type.name !== "drawBlock") {
    return false;
  }
  selectDrawBlock(editor, pos);
  let copied = false;
  try {
    copied = document.execCommand("copy");
  } catch {
    copied = false;
  }
  if (copied) {
    notifySuccess(t("editor.draw.copySuccess"));
    return true;
  }
  const file = nodeFile(node);
  if (!file) {
    return false;
  }
  try {
    const info = await storage.drawLoad(file);
    const title = normalizeDrawTitle(nodeTitle(node) || info.title);
    if (
      await copyTextToClipboard(buildDrawFence(file, title, nodeExtra(node)))
    ) {
      notifySuccess(t("editor.draw.copySuccess"));
      return true;
    }
  } catch (error) {
    notifyError(t("editor.draw.copyFailed"), error);
  }
  return false;
}

export async function copyDrawAsMarkdown(file: string): Promise<boolean> {
  try {
    const info = await storage.drawLoad(file);
    if (await copyTextToClipboard(buildDrawFence(file, info.title))) {
      notifySuccess(t("editor.draw.copySuccess"));
      return true;
    }
  } catch (error) {
    notifyError(t("editor.draw.copyFailed"), error);
  }
  return false;
}

export async function refreshDrawBlock(
  editor: Editor,
  pos: number,
): Promise<boolean> {
  const node = editor.state.doc.nodeAt(pos);
  if (!node || node.type.name !== "drawBlock") {
    return false;
  }
  const file = nodeFile(node);
  if (!file) {
    return false;
  }
  const info = await storage.drawLoad(file);
  return updateDrawNode(editor, pos, {
    title: info.title || nodeTitle(node),
    thumbnailSvg: info.thumbnailSvg,
    mtimeMs: info.mtimeMs,
    elementCount: info.elementCount,
  });
}

async function loadThumbnail(file: string): Promise<{
  title: string;
  svg: string;
}> {
  const info = await storage.drawLoad(file);
  if (!info.thumbnailSvg) {
    throw new Error("drawing thumbnail is unavailable");
  }
  return { title: info.title, svg: info.thumbnailSvg };
}

export async function exportDrawPng(
  file: string,
  fallbackTitle: string,
): Promise<void> {
  try {
    const { title, svg } = await loadThumbnail(file);
    const blob = await drawSvgToPngBlob(svg);
    downloadBlob(blob, safeDrawFileName(title || fallbackTitle) + ".png");
    notifySuccess(t("editor.draw.exportPngSuccess"));
  } catch (error) {
    notifyError(t("editor.draw.exportFailed"), error);
  }
}

export async function exportDrawSvg(
  file: string,
  fallbackTitle: string,
): Promise<void> {
  try {
    const { title, svg } = await loadThumbnail(file);
    downloadDrawSvg(svg, title || fallbackTitle);
    notifySuccess(t("editor.draw.exportSvgSuccess"));
  } catch (error) {
    notifyError(t("editor.draw.exportFailed"), error);
  }
}

export async function copyDrawAsImage(file: string): Promise<void> {
  try {
    const { svg } = await loadThumbnail(file);
    await copyDrawPng(await drawSvgToPngBlob(svg));
    notifySuccess(t("editor.draw.copyImageSuccess"));
  } catch (error) {
    notifyError(t("editor.draw.copyImageFailed"), error);
  }
}
