import { invoke } from "@tauri-apps/api/core";
import type { AppStateView, WorkspaceInfo } from "./types";

export function appStateGet(): Promise<AppStateView> {
  return invoke<AppStateView>("app_state_get");
}

export function workspaceOpen(path: string): Promise<WorkspaceInfo> {
  return invoke<WorkspaceInfo>("workspace_open", { path });
}

export function workspaceCreate(
  path: string,
  name: string,
): Promise<WorkspaceInfo> {
  return invoke<WorkspaceInfo>("workspace_create", { path, name });
}

export function workspaceRecentRemove(path: string): Promise<void> {
  return invoke<void>("workspace_recent_remove", { path });
}

