import { create } from "zustand";
import { toAppError } from "../lib/errors";
import * as ipc from "../lib/ipc/client";
import type {
  AppError,
  RecentWorkspace,
  WorkspaceInfo,
} from "../lib/ipc/types";

type Screen = "loading" | "welcome" | "workspace";

interface OpenResult {
  ok: boolean;
  code?: string;
}

interface WorkspaceStore {
  screen: Screen;
  workspace: WorkspaceInfo | null;
  recent: RecentWorkspace[];
  error: AppError | null;
  busy: boolean;
  init: () => Promise<void>;
  openWorkspace: (path: string) => Promise<OpenResult>;
  createWorkspace: (path: string, name: string) => Promise<OpenResult>;
  removeRecent: (path: string) => Promise<void>;
  switchWorkspace: () => Promise<void>;
  dismissError: () => void;
}

async function fetchRecent(): Promise<RecentWorkspace[]> {
  const state = await ipc.appStateGet();
  return state.recentWorkspaces;
}

export const useWorkspaceStore = create<WorkspaceStore>()((set, get) => ({
  screen: "loading",
  workspace: null,
  recent: [],
  error: null,
  busy: false,

  init: async () => {
    set({ screen: "loading", error: null });
    try {
      const state = await ipc.appStateGet();
      const recent = state.recentWorkspaces;
      set({ recent });
      if (state.lastWorkspace) {
        const result = await get().openWorkspace(state.lastWorkspace);
        if (result.ok) {
          return;
        }
      }
      set({ screen: "welcome" });
    } catch (error) {
      set({
        screen: "welcome",
        recent: [],
        error: toAppError(error),
      });
    }
  },

  openWorkspace: async (path) => {
    set({ busy: true });
    try {
      const workspace = await ipc.workspaceOpen(path);
      const recent = await fetchRecent();
      set({
        workspace,
        recent,
        screen: "workspace",
        error: null,
        busy: false,
      });
      return { ok: true };
    } catch (error) {
      const appError = toAppError(error);
      set({
        workspace: null,
        screen: "welcome",
        error: appError,
        busy: false,
      });
      return { ok: false, code: appError.code };
    }
  },

  createWorkspace: async (path, name) => {
    set({ busy: true });
    try {
      const workspace = await ipc.workspaceCreate(path, name);
      const recent = await fetchRecent();
      set({
        workspace,
        recent,
        screen: "workspace",
        error: null,
        busy: false,
      });
      return { ok: true };
    } catch (error) {
      const appError = toAppError(error);
      set({ error: appError, busy: false });
      return { ok: false, code: appError.code };
    }
  },

  removeRecent: async (path) => {
    try {
      await ipc.workspaceRecentRemove(path);
      const recent = await fetchRecent();
      set({ recent });
    } catch (error) {
      set({ error: toAppError(error) });
    }
  },

  switchWorkspace: async () => {
    set({ screen: "welcome", workspace: null, error: null });
    try {
      const recent = await fetchRecent();
      set({ recent });
    } catch (error) {
      set({ error: toAppError(error) });
    }
  },

  dismissError: () => {
    set({ error: null });
  },
}));

