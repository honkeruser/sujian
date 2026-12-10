import { invoke } from "@tauri-apps/api/core";

import type {
  AppInfo,
  AppSettings,
  AppStateView,
  DrawFile,
  DrawSaved,
  InkFile,
  InkSaved,
  IndexStatusView,
  MindmapFile,
  MindmapSaved,
  NodeKind,
  NodeRef,
  NotebookNode,
  PdfAnnotationsFile,
  PdfAnnotationsSaved,
  PdfDocumentInfo,
  StorageErrorPayload,
  WorkspaceInfo,
  WorkspaceSettings,
  WorkspaceSettingsPatch,
} from "./ipc/types";

export type {
  AppInfo,
  AppSettings,
  AppStateView,
  DrawFile,
  DrawSaved,
  InkFile,
  InkSaved,
  IndexState,
  IndexStatusView,
  MindmapFile,
  MindmapSaved,
  NodeKind,
  NodeRef,
  NotebookNode,
  PdfAnnotationsFile,
  PdfAnnotationsSaved,
  PdfDocumentInfo,
  PageNode,
  RecentWorkspace,
  SectionNode,
  WorkspaceInfo,
  WorkspaceSettings,
  WorkspaceSettingsPatch,
} from "./ipc/types";

/**
 * Structured error returned by every storage command.
 *
 * The backend never returns a bare string: failures are serialized as
 * { code, message, path }, so UI code can branch on code instead of parsing
 * messages.
 */
export type StorageError = StorageErrorPayload;

/** Runtime guard for values rejected by a storage command. */
export function isStorageError(value: unknown): value is StorageError {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const candidate = value as Record<string, unknown>;
  return (
    typeof candidate.code === "string" &&
    typeof candidate.message === "string" &&
    (candidate.path === null || typeof candidate.path === "string")
  );
}

export interface PageMeta {
  id: string;
  title: string;
  relPath: string;
  notebook: string;
  section: string;
  created: string;
  updated: string;
  tags: string[];
}

export interface PageContent {
  meta: PageMeta;
  body: string;
  pdf: PdfDocumentInfo | null;
}

export interface TrashEntry {
  id: string;
  kind: NodeKind;
  title: string;
  originalRelPath: string;
  deletedAt: string;
  broken: boolean;
}

export interface HistoryEntry {
  versionId: string;
  createdAt: string;
  sizeBytes: number;
  wordCount: number;
  charCount: number;
}

export interface HistoryPreview {
  versionId: string;
  createdAt: string;
  title: string;
  body: string;
}

export interface SearchHit {
  id: string;
  relPath: string;
  title: string;
  excerpt: string;
  updated: string;
  score: number;
  notebookRelPath: string;
  sectionRelPath: string;
  titleHit: boolean;
}

export interface SearchResult {
  hits: SearchHit[];
  total: number;
  mode: string;
}

export interface SearchFilters {
  notebook?: string | null;
  section?: string | null;
  tag?: string | null;
  titleOnly?: boolean;
}

export interface SearchOptions {
  limit?: number;
  offset?: number;
  filters?: SearchFilters;
}

function normalizeError(error: unknown): StorageError {
  if (isStorageError(error)) {
    return error;
  }
  if (error instanceof Error) {
    return { code: "INTERNAL", message: error.message, path: null };
  }
  return {
    code: "INTERNAL",
    message: typeof error === "string" ? error : "Unknown storage error",
    path: null,
  };
}

async function call<T>(
  command: string,
  args?: Record<string, unknown>,
): Promise<T> {
  try {
    return await invoke<T>(command, args);
  } catch (error) {
    throw normalizeError(error);
  }
}

/**
 * Storage API. Paths are workspace-relative POSIX paths, e.g.
 * "工作/项目/需求评审.md"; the UI must treat them as opaque handles.
 */
export function notebookCreate(name: string): Promise<NodeRef> {
  return call<NodeRef>("notebook_create", { name });
}

export function treeRead(): Promise<NotebookNode[]> {
  return call<NotebookNode[]>("tree_read");
}

export function sectionCreate(
  notebookRelPath: string,
  name: string,
): Promise<NodeRef> {
  return call<NodeRef>("section_create", { notebookRelPath, name });
}

export function pageCreate(
  sectionRelPath: string,
  title?: string,
): Promise<PageMeta> {
  return call<PageMeta>("page_create", { sectionRelPath, title: title ?? null });
}

export function pageRead(relPath: string): Promise<PageContent> {
  return call<PageContent>("page_read", { relPath });
}

export function pageSave(relPath: string, body: string): Promise<PageMeta> {
  return call<PageMeta>("page_save", { relPath, body });
}

export function pageTagsUpdate(
  relPath: string,
  tags: string[],
): Promise<PageMeta> {
  return call<PageMeta>("page_tags_update", { relPath, tags });
}

export function historyList(pageId: string): Promise<HistoryEntry[]> {
  return call<HistoryEntry[]>("history_list", { pageId });
}

export function historyRead(
  pageId: string,
  versionId: string,
): Promise<HistoryPreview> {
  return call<HistoryPreview>("history_read", { pageId, versionId });
}

export function historySnapshotCreate(
  relPath: string,
): Promise<HistoryEntry | null> {
  return call<HistoryEntry | null>("history_snapshot_create", { relPath });
}

export function historyRestore(
  relPath: string,
  versionId: string,
): Promise<PageMeta> {
  return call<PageMeta>("history_restore", { relPath, versionId });
}

export function trashList(): Promise<TrashEntry[]> {
  return call<TrashEntry[]>("trash_list");
}

export function trashRestore(entryId: string): Promise<string> {
  return call<string>("trash_restore", { entryId });
}

export function trashPurge(entryId: string): Promise<void> {
  return call<void>("trash_purge", { entryId });
}

export function trashEmpty(): Promise<void> {
  return call<void>("trash_empty");
}

export function imageSave(
  pageId: string,
  bytes: number[],
  ext: string,
): Promise<string> {
  return call<string>("image_save", { pageId, bytes, ext });
}

export function imageRead(relPath: string): Promise<ArrayBuffer> {
  return call<ArrayBuffer>("image_read", { relPath });
}

export function mindmapSave(
  pageId: string,
  file: string,
  data: unknown,
  title: string,
  thumbnailSvg: string | null,
): Promise<MindmapSaved> {
  return call<MindmapSaved>("mindmap_save", {
    pageId,
    file,
    data,
    title,
    thumbnailSvg,
  });
}

export function mindmapLoad(file: string): Promise<MindmapFile> {
  return call<MindmapFile>("mindmap_load", { file });
}

export function mindmapDuplicate(
  sourceFile: string,
  targetPageId: string,
): Promise<string> {
  return call<string>("mindmap_duplicate", { sourceFile, targetPageId });
}

export function drawSave(
  pageId: string,
  file: string,
  scene: unknown,
  title: string,
  thumbnailSvg: string | null,
): Promise<DrawSaved> {
  return call<DrawSaved>("draw_save", {
    pageId,
    file,
    scene,
    title,
    thumbnailSvg,
  });
}

export function drawLoad(file: string): Promise<DrawFile> {
  return call<DrawFile>("draw_load", { file });
}

export function inkSave(pageId: string, document: unknown): Promise<InkSaved> {
  return call<InkSaved>("ink_save", { pageId, document });
}

export function inkLoad(pageId: string): Promise<InkFile | null> {
  return call<InkFile | null>("ink_load", { pageId });
}

export function pdfImport(
  sectionRelPath: string,
  sourcePath: string,
): Promise<PageMeta> {
  return call<PageMeta>("pdf_import", { sectionRelPath, sourcePath });
}

export function pdfRead(relPath: string): Promise<ArrayBuffer> {
  return call<ArrayBuffer>("pdf_read", { relPath });
}

export function pdfAnnotationsLoad(
  relPath: string,
): Promise<PdfAnnotationsFile | null> {
  return call<PdfAnnotationsFile | null>("pdf_annotations_load", {
    relPath,
  });
}

export function pdfAnnotationsSave(
  relPath: string,
  document: unknown,
): Promise<PdfAnnotationsSaved> {
  return call<PdfAnnotationsSaved>("pdf_annotations_save", {
    relPath,
    document,
  });
}

export function pdfSummaryExport(
  relPath: string,
  destPath: string,
  markdown: string,
): Promise<string> {
  return call<string>("pdf_summary_export", {
    relPath,
    destPath,
    markdown,
  });
}

export function pdfExport(
  relPath: string,
  destPath: string,
  dataBase64: string,
): Promise<string> {
  return call<string>("pdf_export", {
    relPath,
    destPath,
    dataBase64,
  });
}

export function nodeRename(
  relPath: string,
  kind: NodeKind,
  newName: string,
): Promise<NodeRef> {
  return call<NodeRef>("node_rename", { relPath, kind, newName });
}

export function nodeDelete(
  relPath: string,
  kind: NodeKind,
): Promise<TrashEntry> {
  return call<TrashEntry>("node_delete", { relPath, kind });
}

export function nodeMove(
  relPath: string,
  kind: NodeKind,
  targetParentRelPath: string | null,
  targetIndex: number,
): Promise<NodeRef> {
  return call<NodeRef>("node_move", {
    relPath,
    kind,
    targetParentRelPath,
    targetIndex,
  });
}

export function pageMove(
  relPath: string,
  targetSectionRelPath: string,
): Promise<PageMeta> {
  return call<PageMeta>("page_move", { relPath, targetSectionRelPath });
}

export function search(
  query: string,
  options: SearchOptions = {},
): Promise<SearchResult> {
  const filters = options.filters ?? {};
  return call<SearchResult>("search", {
    query,
    limit: options.limit ?? null,
    offset: options.offset ?? null,
    filters: {
      notebook: filters.notebook ?? null,
      section: filters.section ?? null,
      tag: filters.tag ?? null,
      titleOnly: filters.titleOnly ?? false,
    },
  });
}

export function indexRebuild(): Promise<number> {
  return call<number>("index_rebuild");
}

export function indexStatus(): Promise<IndexStatusView> {
  return call<IndexStatusView>("index_status");
}

export function indexTags(): Promise<string[]> {
  return call<string[]>("index_tags");
}

export function exportPage(
  relPath: string,
  destDir: string,
): Promise<string[]> {
  return call<string[]>("export_page", { relPath, destDir });
}

export function pageExportHtml(
  relPath: string,
  destPath: string,
  html: string,
): Promise<string> {
  return call<string>("page_export_html", { relPath, destPath, html });
}

export function pageExportPng(
  relPath: string,
  destPath: string,
  dataBase64: string,
): Promise<string> {
  return call<string>("page_export_png", { relPath, destPath, dataBase64 });
}

export function assetSvgRead(relPath: string): Promise<string> {
  return call<string>("asset_svg_read", { relPath });
}

export function backupExport(destDir: string): Promise<string> {
  return call<string>("backup_export", { destDir });
}

export function backupRestore(
  zipPath: string,
  destDir: string,
): Promise<WorkspaceInfo> {
  return call<WorkspaceInfo>("backup_restore", { zipPath, destDir });
}

export function appSettingsGet(): Promise<AppSettings> {
  return call<AppSettings>("app_settings_get");
}

export function appSettingsUpdate(
  patch: Partial<AppSettings>,
): Promise<AppSettings> {
  return call<AppSettings>("app_settings_update", {
    minimizeToTray: patch.minimizeToTray ?? null,
  });
}

export function appInfo(): Promise<AppInfo> {
  return call<AppInfo>("app_info");
}

export function openDataDir(): Promise<void> {
  return call<void>("open_data_dir");
}

export function openLogDir(): Promise<void> {
  return call<void>("open_log_dir");
}

export function windowHideToTray(): Promise<void> {
  return call<void>("window_hide_to_tray");
}

export function windowShow(): Promise<void> {
  return call<void>("window_show");
}

export function appExit(): Promise<void> {
  return call<void>("app_exit");
}

export function appStateGet(): Promise<AppStateView> {
  return call<AppStateView>("app_state_get");
}

export function workspaceOpen(path: string): Promise<WorkspaceInfo> {
  return call<WorkspaceInfo>("workspace_open", { path });
}

export function workspaceCreate(
  path: string,
  name: string,
): Promise<WorkspaceInfo> {
  return call<WorkspaceInfo>("workspace_create", { path, name });
}

export function workspaceRecentRemove(path: string): Promise<void> {
  return call<void>("workspace_recent_remove", { path });
}

export function workspaceSettingsUpdate(
  patch: WorkspaceSettingsPatch,
): Promise<WorkspaceSettings> {
  return call<WorkspaceSettings>("workspace_settings_update", { patch });
}

