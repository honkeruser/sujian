export type StorageErrorCode =
  | "WORKSPACE_NOT_FOUND"
  | "WORKSPACE_NOT_WRITABLE"
  | "WORKSPACE_VERSION_TOO_NEW"
  | "INVALID_PATH"
  | "RESERVED_NAME"
  | "NAME_CONFLICT"
  | "NOT_FOUND"
  | "ALREADY_EXISTS"
  | "IO_ERROR"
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

export interface WorkspaceInfo {
  path: string;
  name: string;
  id: string;
  createdAt: string;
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

