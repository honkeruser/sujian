import { create } from "zustand";
import {
  ancestorsOf,
  displayTitle,
  findCursor,
  remapPath,
  remapPaths,
} from "../features/tree/tree-model";
import * as storage from "../lib/storage";
import type {
  NodeKind,
  NotebookNode,
  PageNode,
  SectionNode,
  WorkspaceSettings,
} from "../lib/storage";
import { t } from "../locales/zh-CN";
import { notifyError, notifySuccess } from "./toast-store";

export interface EditingNode {
  relPath: string;
  kind: NodeKind;
  value: string;
  original: string;
}

interface DeleteTarget {
  relPath: string;
  kind: NodeKind;
  name: string;
}

interface SelectedTarget {
  relPath: string;
  kind: NodeKind;
}

interface TreeStore {
  notebooks: NotebookNode[];
  status: "idle" | "loading" | "ready" | "error";
  expanded: ReadonlySet<string>;
  selectedPath: string | null;
  selectedKind: NodeKind | null;
  currentPagePath: string | null;
  editing: EditingNode | null;
  sidebarWidth: number;
  inspectorWidth: number;
  focusTitleToken: number;
  load: (settings: WorkspaceSettings) => Promise<void>;
  clear: () => void;
  reload: () => Promise<void>;
  select: (relPath: string, kind: NodeKind) => void;
  toggleExpanded: (relPath: string) => void;
  expandPaths: (paths: string[]) => void;
  startEditing: (relPath: string, kind: NodeKind) => void;
  cancelEditing: () => void;
  commitEditing: (value?: string) => Promise<void>;
  renamePageTitle: (relPath: string, title: string) => Promise<boolean>;
  createNotebook: () => Promise<void>;
  createSection: (notebookRelPath: string) => Promise<void>;
  createPage: (sectionRelPath: string) => Promise<void>;
  createPageForNotebook: (notebookRelPath: string) => Promise<void>;
  deleteNode: (target: DeleteTarget) => Promise<void>;
  moveNode: (
    relPath: string,
    kind: NodeKind,
    targetParentRelPath: string | null,
    targetIndex: number,
  ) => Promise<void>;
  setSidebarWidth: (width: number) => void;
  setInspectorWidth: (width: number) => void;
  requestTitleFocus: () => void;
}

const DEFAULT_SIDEBAR_WIDTH = 260;
const DEFAULT_INSPECTOR_WIDTH = 280;

function clampWidth(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, Math.round(value)));
}

function collectAllPaths(notebooks: NotebookNode[]): Set<string> {
  const paths = new Set<string>();
  for (const notebook of notebooks) {
    paths.add(notebook.relPath);
    for (const section of notebook.sections) {
      paths.add(section.relPath);
      for (const page of section.pages) {
        paths.add(page.relPath);
      }
    }
  }
  return paths;
}

function nodeDisplayName(
  notebooks: NotebookNode[],
  relPath: string,
  kind: NodeKind,
): string {
  const cursor = findCursor(notebooks, relPath);
  if (!cursor) {
    return "未命名";
  }
  if (kind === "page") {
    return cursor.page?.title ?? "未命名";
  }
  if (kind === "section") {
    return cursor.section?.name ?? "未命名";
  }
  return cursor.notebook.name;
}

function replaceNodeName(
  notebooks: NotebookNode[],
  relPath: string,
  kind: NodeKind,
  name: string,
): NotebookNode[] {
  return notebooks.map((notebook) => {
    if (kind === "notebook") {
      return notebook.relPath === relPath ? { ...notebook, name } : notebook;
    }
    return {
      ...notebook,
      sections: notebook.sections.map((section) => {
        if (kind === "section") {
          return section.relPath === relPath ? { ...section, name } : section;
        }
        return {
          ...section,
          pages: section.pages.map((page) =>
            page.relPath === relPath ? { ...page, title: name } : page,
          ),
        };
      }),
    };
  });
}

function removeNode(
  notebooks: NotebookNode[],
  relPath: string,
  kind: NodeKind,
): NotebookNode[] {
  if (kind === "notebook") {
    return notebooks.filter((notebook) => notebook.relPath !== relPath);
  }
  return notebooks.map((notebook) => {
    if (kind === "section") {
      return {
        ...notebook,
        sections: notebook.sections.filter(
          (section) => section.relPath !== relPath,
        ),
      };
    }
    return {
      ...notebook,
      sections: notebook.sections.map((section) => ({
        ...section,
        pages: section.pages.filter((page) => page.relPath !== relPath),
      })),
    };
  });
}

function findAdjacent(
  notebooks: NotebookNode[],
  relPath: string,
  kind: NodeKind,
): SelectedTarget | null {
  if (kind === "notebook") {
    const index = notebooks.findIndex((item) => item.relPath === relPath);
    if (index < 0) {
      return null;
    }
    const next = notebooks[index + 1] ?? notebooks[index - 1];
    return next ? { relPath: next.relPath, kind: "notebook" } : null;
  }

  for (const notebook of notebooks) {
    for (const section of notebook.sections) {
      if (kind === "section" && section.relPath === relPath) {
        const index = notebook.sections.findIndex(
          (item) => item.relPath === relPath,
        );
        const next =
          notebook.sections[index + 1] ?? notebook.sections[index - 1];
        return next
          ? { relPath: next.relPath, kind: "section" }
          : { relPath: notebook.relPath, kind: "notebook" };
      }
      if (kind === "page") {
        const index = section.pages.findIndex(
          (item) => item.relPath === relPath,
        );
        if (index >= 0) {
          const next = section.pages[index + 1] ?? section.pages[index - 1];
          return next
            ? { relPath: next.relPath, kind: "page" }
            : { relPath: section.relPath, kind: "section" };
        }
      }
    }
  }
  return null;
}

function renameInTree(
  notebooks: NotebookNode[],
  oldPrefix: string,
  newPrefix: string,
): NotebookNode[] {
  return notebooks.map((notebook) => {
    const nextNotebook =
      notebook.relPath === oldPrefix ||
      notebook.relPath.startsWith(oldPrefix + "/")
        ? { ...notebook, relPath: remapPath(notebook.relPath, oldPrefix, newPrefix) }
        : notebook;
    return {
      ...nextNotebook,
      sections: nextNotebook.sections.map((section) => {
        const nextSection =
          section.relPath === oldPrefix ||
          section.relPath.startsWith(oldPrefix + "/")
            ? {
                ...section,
                relPath: remapPath(section.relPath, oldPrefix, newPrefix),
              }
            : section;
        return {
          ...nextSection,
          pages: nextSection.pages.map((page) => ({
            ...page,
            relPath: remapPath(page.relPath, oldPrefix, newPrefix),
          })),
        };
      }),
    };
  });
}

function optimisticMove(
  notebooks: NotebookNode[],
  relPath: string,
  kind: NodeKind,
  targetParentRelPath: string | null,
  targetIndex: number,
): NotebookNode[] {
  if (kind === "notebook") {
    const index = notebooks.findIndex((item) => item.relPath === relPath);
    if (index < 0) {
      return notebooks;
    }
    const next = [...notebooks];
    const [item] = next.splice(index, 1);
    if (!item) {
      return notebooks;
    }
    next.splice(Math.min(targetIndex, next.length), 0, item);
    return next;
  }

  if (kind === "page") {
    if (!targetParentRelPath) {
      return notebooks;
    }
    let moving: PageNode | null = null;
    const without = notebooks.map((notebook) => ({
      ...notebook,
      sections: notebook.sections.map((section) => {
        const found = section.pages.find((page) => page.relPath === relPath);
        if (found) {
          moving = found;
        }
        return {
          ...section,
          pages: section.pages.filter((page) => page.relPath !== relPath),
        };
      }),
    }));
    if (!moving) {
      return notebooks;
    }
    const page = moving;
    return without.map((notebook) => ({
      ...notebook,
      sections: notebook.sections.map((section) => {
        if (section.relPath !== targetParentRelPath) {
          return section;
        }
        const pages = [...section.pages];
        pages.splice(Math.min(targetIndex, pages.length), 0, page);
        return { ...section, pages };
      }),
    }));
  }

  if (!targetParentRelPath) {
    return notebooks;
  }
  let moving: SectionNode | null = null;
  const without = notebooks.map((notebook) => {
    const found = notebook.sections.find(
      (section) => section.relPath === relPath,
    );
    if (found) {
      moving = found;
    }
    return {
      ...notebook,
      sections: notebook.sections.filter(
        (section) => section.relPath !== relPath,
      ),
    };
  });
  if (!moving) {
    return notebooks;
  }
  const section = moving;
  return without.map((notebook) => {
    if (notebook.relPath !== targetParentRelPath) {
      return notebook;
    }
    const sections = [...notebook.sections];
    sections.splice(Math.min(targetIndex, sections.length), 0, section);
    return { ...notebook, sections };
  });
}

export const useTreeStore = create<TreeStore>()((set, get) => ({
  notebooks: [],
  status: "idle",
  expanded: new Set<string>(),
  selectedPath: null,
  selectedKind: null,
  currentPagePath: null,
  editing: null,
  sidebarWidth: DEFAULT_SIDEBAR_WIDTH,
  inspectorWidth: DEFAULT_INSPECTOR_WIDTH,
  focusTitleToken: 0,

  load: async (settings) => {
    set({ status: "loading", editing: null });
    try {
      const notebooks = await storage.treeRead();
      const available = collectAllPaths(notebooks);
      const expanded = new Set<string>();
      for (const path of settings.expandedPaths) {
        if (available.has(path)) {
          expanded.add(path);
        }
      }

      let selectedPath: string | null = null;
      let selectedKind: NodeKind | null = null;
      let currentPagePath: string | null = null;
      if (settings.selectedPath && available.has(settings.selectedPath)) {
        const cursor = findCursor(notebooks, settings.selectedPath);
        if (cursor) {
          selectedPath = settings.selectedPath;
          selectedKind = cursor.page
            ? "page"
            : cursor.section
              ? "section"
              : "notebook";
          currentPagePath = cursor.page ? cursor.page.relPath : null;
        }
      } else if (
        settings.lastOpenPage &&
        available.has(settings.lastOpenPage)
      ) {
        selectedPath = settings.lastOpenPage;
        selectedKind = "page";
        currentPagePath = settings.lastOpenPage;
      }

      if (selectedPath) {
        for (const path of ancestorsOf(selectedPath)) {
          expanded.add(path);
        }
      }

      set({
        notebooks,
        status: "ready",
        expanded,
        selectedPath,
        selectedKind,
        currentPagePath,
        sidebarWidth: clampWidth(
          settings.sidebarWidth ?? DEFAULT_SIDEBAR_WIDTH,
          200,
          560,
        ),
        inspectorWidth: clampWidth(
          settings.inspectorWidth ?? DEFAULT_INSPECTOR_WIDTH,
          220,
          520,
        ),
      });
    } catch (error) {
      notifyError(t("tree.loadFailed"), error);
      set({ status: "error", notebooks: [] });
    }
  },

  clear: () => {
    set({
      notebooks: [],
      status: "idle",
      expanded: new Set<string>(),
      selectedPath: null,
      selectedKind: null,
      currentPagePath: null,
      editing: null,
    });
  },

  reload: async () => {
    try {
      const notebooks = await storage.treeRead();
      const available = collectAllPaths(notebooks);
      set((state) => {
        const selectedPath =
          state.selectedPath && available.has(state.selectedPath)
            ? state.selectedPath
            : null;
        const currentPagePath =
          state.currentPagePath && available.has(state.currentPagePath)
            ? state.currentPagePath
            : null;
        return {
          notebooks,
          status: "ready",
          selectedPath,
          selectedKind: selectedPath ? state.selectedKind : null,
          currentPagePath,
        };
      });
    } catch (error) {
      notifyError(t("tree.refreshFailed"), error);
    }
  },

  select: (relPath, kind) => {
    set((state) => {
      const expanded = new Set(state.expanded);
      for (const path of ancestorsOf(relPath)) {
        expanded.add(path);
      }
      return {
        selectedPath: relPath,
        selectedKind: kind,
        currentPagePath: kind === "page" ? relPath : state.currentPagePath,
        expanded,
      };
    });
  },

  toggleExpanded: (relPath) => {
    set((state) => {
      const expanded = new Set(state.expanded);
      if (expanded.has(relPath)) {
        expanded.delete(relPath);
      } else {
        expanded.add(relPath);
      }
      return { expanded };
    });
  },

  expandPaths: (paths) => {
    set((state) => {
      const expanded = new Set(state.expanded);
      for (const path of paths) {
        expanded.add(path);
      }
      return { expanded };
    });
  },

  startEditing: (relPath, kind) => {
    const original = nodeDisplayName(get().notebooks, relPath, kind);
    set({
      editing: { relPath, kind, value: original, original },
      selectedPath: relPath,
      selectedKind: kind,
    });
  },

  cancelEditing: () => set({ editing: null }),

  commitEditing: async (value) => {
    const editing = get().editing;
    if (!editing) {
      return;
    }
    const nextName = displayTitle(value ?? editing.value);
    set({ editing: null });
    if (nextName === editing.original) {
      return;
    }

    const snapshot = get().notebooks;
    set({
      notebooks: replaceNodeName(
        snapshot,
        editing.relPath,
        editing.kind,
        nextName,
      ),
    });

    try {
      const result = await storage.nodeRename(
        editing.relPath,
        editing.kind,
        nextName,
      );
      set((state) => ({
        notebooks: renameInTree(state.notebooks, editing.relPath, result.relPath),
        expanded: remapPaths(
          state.expanded,
          editing.relPath,
          result.relPath,
        ),
        selectedPath:
          state.selectedPath === editing.relPath
            ? result.relPath
            : state.selectedPath
              ? remapPath(
                  state.selectedPath,
                  editing.relPath,
                  result.relPath,
                )
              : null,
        selectedKind: editing.kind,
        currentPagePath: state.currentPagePath
          ? remapPath(
              state.currentPagePath,
              editing.relPath,
              result.relPath,
            )
          : null,
      }));
      await get().reload();
    } catch (error) {
      set({ notebooks: snapshot });
      notifyError(t("tree.renameFailed"), error);
    }
  },

  renamePageTitle: async (relPath, title) => {
    const nextTitle = displayTitle(title);
    const current = nodeDisplayName(get().notebooks, relPath, "page");
    if (nextTitle === current) {
      return true;
    }
    const snapshot = get().notebooks;
    set({
      notebooks: replaceNodeName(snapshot, relPath, "page", nextTitle),
    });
    try {
      const result = await storage.nodeRename(relPath, "page", nextTitle);
      set((state) => ({
        notebooks: renameInTree(state.notebooks, relPath, result.relPath),
        expanded: remapPaths(state.expanded, relPath, result.relPath),
        selectedPath:
          state.selectedPath === relPath
            ? result.relPath
            : state.selectedPath
              ? remapPath(state.selectedPath, relPath, result.relPath)
              : null,
        currentPagePath:
          state.currentPagePath === relPath
            ? result.relPath
            : state.currentPagePath
              ? remapPath(state.currentPagePath, relPath, result.relPath)
              : null,
      }));
      await get().reload();
      return true;
    } catch (error) {
      set({ notebooks: snapshot });
      notifyError(t("tree.renamePageFailed"), error);
      return false;
    }
  },

  createNotebook: async () => {
    set({ editing: null });
    try {
      const created = await storage.notebookCreate("未命名笔记本");
      await get().reload();
      set((state) => ({
        expanded: new Set([...state.expanded, created.relPath]),
        selectedPath: created.relPath,
        selectedKind: "notebook",
        editing: {
          relPath: created.relPath,
          kind: "notebook",
          value: created.name,
          original: created.name,
        },
      }));
    } catch (error) {
      notifyError(t("tree.createNotebookFailed"), error);
    }
  },

  createSection: async (notebookRelPath) => {
    set({ editing: null });
    try {
      const created = await storage.sectionCreate(
        notebookRelPath,
        "未命名分区",
      );
      await get().reload();
      set((state) => ({
        expanded: new Set([...state.expanded, notebookRelPath]),
        selectedPath: created.relPath,
        selectedKind: "section",
        editing: {
          relPath: created.relPath,
          kind: "section",
          value: created.name,
          original: created.name,
        },
      }));
    } catch (error) {
      notifyError(t("tree.createSectionFailed"), error);
    }
  },

  createPage: async (sectionRelPath) => {
    set({ editing: null });
    try {
      const created = await storage.pageCreate(sectionRelPath, "未命名");
      await get().reload();
      set((state) => {
        const expanded = new Set(state.expanded);
        for (const path of ancestorsOf(created.relPath)) {
          expanded.add(path);
        }
        return {
          expanded,
          selectedPath: created.relPath,
          selectedKind: "page",
          currentPagePath: created.relPath,
          focusTitleToken: state.focusTitleToken + 1,
        };
      });
    } catch (error) {
      notifyError(t("tree.createPageFailed"), error);
    }
  },

  createPageForNotebook: async (notebookRelPath) => {
    set({ editing: null });
    try {
      const notebooks = get().notebooks;
      const notebook = notebooks.find((item) => item.relPath === notebookRelPath);
      if (!notebook) {
        return;
      }
      const existing = notebook.sections.find(
        (section) => section.name === "未分区",
      );
      let sectionPath = existing?.relPath ?? null;
      if (!sectionPath) {
        const section = await storage.sectionCreate(notebookRelPath, "未分区");
        sectionPath = section.relPath;
      }
      const created = await storage.pageCreate(sectionPath, "未命名");
      await get().reload();
      set((state) => {
        const expanded = new Set(state.expanded);
        for (const path of ancestorsOf(created.relPath)) {
          expanded.add(path);
        }
        return {
          expanded,
          selectedPath: created.relPath,
          selectedKind: "page",
          currentPagePath: created.relPath,
          focusTitleToken: state.focusTitleToken + 1,
        };
      });
    } catch (error) {
      notifyError(t("tree.createPageFailed"), error);
    }
  },

  deleteNode: async (target) => {
    const state = get();
    const adjacent = findAdjacent(state.notebooks, target.relPath, target.kind);
    const snapshot = state.notebooks;
    const snapshotSelection = {
      selectedPath: state.selectedPath,
      selectedKind: state.selectedKind,
      currentPagePath: state.currentPagePath,
      expanded: state.expanded,
    };

    const nextCurrentPage =
      state.currentPagePath &&
      (state.currentPagePath === target.relPath ||
        state.currentPagePath.startsWith(target.relPath + "/"))
        ? adjacent && adjacent.kind === "page"
          ? adjacent.relPath
          : null
        : state.currentPagePath;

    set({
      notebooks: removeNode(state.notebooks, target.relPath, target.kind),
      selectedPath: adjacent?.relPath ?? null,
      selectedKind: adjacent?.kind ?? null,
      currentPagePath: nextCurrentPage,
      editing: null,
    });

    try {
      await storage.nodeDelete(target.relPath, target.kind);
      await get().reload();
      notifySuccess(t("tree.deleted"), target.name);
    } catch (error) {
      set({ notebooks: snapshot, ...snapshotSelection });
      notifyError(t("tree.deleteFailed"), error);
    }
  },

  moveNode: async (
    relPath,
    kind,
    targetParentRelPath,
    targetIndex,
  ) => {
    const state = get();
    const snapshot = state.notebooks;
    const optimistic = optimisticMove(
      state.notebooks,
      relPath,
      kind,
      targetParentRelPath,
      targetIndex,
    );
    if (optimistic === state.notebooks) {
      return;
    }
    set({
      notebooks: optimistic,
      editing: null,
      expanded: new Set([
        ...state.expanded,
        ...(targetParentRelPath ? [targetParentRelPath] : []),
      ]),
    });

    try {
      const result = await storage.nodeMove(
        relPath,
        kind,
        targetParentRelPath,
        targetIndex,
      );
      set((current) => ({
        notebooks: renameInTree(current.notebooks, relPath, result.relPath),
        expanded: remapPaths(current.expanded, relPath, result.relPath),
        selectedPath:
          current.selectedPath === relPath
            ? result.relPath
            : current.selectedPath
              ? remapPath(current.selectedPath, relPath, result.relPath)
              : null,
        currentPagePath: current.currentPagePath
          ? remapPath(current.currentPagePath, relPath, result.relPath)
          : null,
      }));
      await get().reload();
    } catch (error) {
      set({ notebooks: snapshot });
      notifyError(t("tree.moveFailed"), error);
    }
  },

  setSidebarWidth: (width) => {
    set({ sidebarWidth: clampWidth(width, 200, 560) });
  },

  setInspectorWidth: (width) => {
    set({ inspectorWidth: clampWidth(width, 220, 520) });
  },

  requestTitleFocus: () => {
    set((state) => ({ focusTitleToken: state.focusTitleToken + 1 }));
  },
}));
