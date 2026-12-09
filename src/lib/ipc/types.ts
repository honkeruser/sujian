export type StorageErrorCode =
  | "WORKSPACE_NOT_FOUND"
  | "WORKSPACE_NOT_WRITABLE"
  | "WORKSPACE_VERSION_TOO_NEW"
  | "INVALID_PATH"
  | "RESERVED_NAME"
  | "CONFLICT"
  | "PERMISSION"
  | "NOT_FOUND"
  | "ALREADY_EXISTS"
  | "IO"
  | "DB_ERROR"
  | "PARSE_ERROR"
  | "INVALID_FRONTMATTER"
  | "ASSET_NOT_FOUND"
  | "ASSET_TOO_LARGE"
  | "UNSUPPORTED_FORMAT"
  | "CONFLICT_EXTERNAL_CHANGE"
  | "TRASH_ENTRY_MISSING"
  | "EXPORT_FAILED"
  | "INTERNAL";

export interface StorageErrorPayload {
  code: StorageErrorCode;
  message: string;
  path: string | null;
}

export interface AppError extends StorageErrorPayload {
  userMessage: string;
}

export interface WorkspaceSettings {
  theme: string;
  editorFontSize: number;
  accentColor: string;
  readingFont: string;
  editorLineWidth: number;
  pageWidth: string;
  pageBackground: string;
  pageBackgroundTint: string;
  pageBackgroundStrength: number;
  pageBackgroundGap: number;
  pageBackgroundScope: string;
  pageBackgroundImage: string;
  editorLineHeight: number;
  uiDensity: string;
  cornerRadius: number;
  autoSaveDelayMs: number;
  defaultNotebookId: string | null;
  lastOpenPage: string | null;
  expandedPaths: string[];
  selectedPath: string | null;
  sidebarWidth: number | null;
  inspectorWidth: number | null;
  sectionSidebarCollapsed: boolean;
}

export interface WorkspaceInfo {
  path: string;
  name: string;
  id: string;
  createdAt: string;
  settings: WorkspaceSettings;
}

export interface RecentWorkspace {
  path: string;
  name: string;
  lastOpened: string;
  exists: boolean;
}

export interface AppStateView {
  recentWorkspaces: RecentWorkspace[];
  lastWorkspace: string | null;
}

export interface AppSettings {
  minimizeToTray: boolean;
}

export interface AppInfo {
  version: string;
  name: string;
  identifier: string;
  license: string;
  workspacePath: string | null;
  dataDir: string | null;
  logDir: string | null;
  configDir: string;
}

export type NodeKind = "notebook" | "section" | "page";

export interface NodeRef {
  relPath: string;
  name: string;
  kind: NodeKind;
  id: string;
}

export type IndexState = "ready" | "rebuilding" | "unavailable";

export interface IndexStatusView {
  state: IndexState;
  done: number;
  total: number;
  pageCount: number;
  message: string | null;
}

export interface PageNode {
  id: string;
  title: string;
  relPath: string;
  created: string;
  updated: string;
  broken: boolean;
  pdf: boolean;
}

export interface PdfDocumentInfo {
  asset: string;
  sha256: string;
  sourceName: string;
  importedAt: string;
}

export interface SectionNode {
  id: string;
  name: string;
  relPath: string;
  order: number;
  broken: boolean;
  pages: PageNode[];
}

export interface NotebookNode {
  id: string;
  name: string;
  icon: string;
  relPath: string;
  order: number;
  broken: boolean;
  sections: SectionNode[];
}

export type WorkspaceSettingsPatch = Partial<
  Pick<
    WorkspaceSettings,
    | "theme"
    | "editorFontSize"
    | "accentColor"
    | "readingFont"
    | "editorLineWidth"
    | "pageWidth"
    | "pageBackground"
    | "pageBackgroundTint"
    | "pageBackgroundStrength"
    | "pageBackgroundGap"
    | "pageBackgroundScope"
    | "pageBackgroundImage"
    | "editorLineHeight"
    | "uiDensity"
    | "cornerRadius"
    | "autoSaveDelayMs"
    | "defaultNotebookId"
    | "lastOpenPage"
    | "expandedPaths"
    | "selectedPath"
    | "sidebarWidth"
    | "inspectorWidth"
    | "sectionSidebarCollapsed"
  >
>;

export interface MindmapSaved {
  file: string;
  title: string;
  updated: string;
  mtimeMs: number;
  nodeCount: number;
}

export interface MindmapFile {
  file: string;
  title: string;
  data: unknown;
  updated: string | null;
  mtimeMs: number;
  nodeCount: number;
  thumbnailSvg: string | null;
}

export interface DrawSaved {
  file: string;
  title: string;
  updated: string;
  mtimeMs: number;
  elementCount: number;
}

export interface DrawFile {
  file: string;
  title: string;
  scene: unknown;
  updated: string | null;
  mtimeMs: number;
  elementCount: number;
  thumbnailSvg: string | null;
}

export interface InkSaved {
  file: string;
  pageId: string;
  updated: string;
  mtimeMs: number;
  itemCount: number;
}

export interface InkFile {
  file: string;
  pageId: string;
  data: unknown;
  updated: string | null;
  mtimeMs: number;
  itemCount: number;
}

export interface PdfAnnotationsFile {
  file: string;
  pageId: string;
  data: unknown;
  updated: string | null;
  mtimeMs: number;
  itemCount: number;
}

export interface PdfAnnotationsSaved {
  file: string;
  pageId: string;
  updated: string;
  mtimeMs: number;
  itemCount: number;
}

