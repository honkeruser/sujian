import { create } from "zustand";
import {
  ancestorsOf,
  displayTitle,
  findCursor,
  remapPath,
  remapPaths,
} from "../features/tree/tree-model";
import * as storage from "../lib/storage";
import { flushRegisteredChanges } from "../lib/app-lifecycle";
import type {
  NodeKind,
  NotebookNode,
  PageNode,
  SectionNode,
  WorkspaceSettings,
} from "../lib/storage";
import { t } from "../locales/zh-CN";
import { notifyError, notifySuccess } from "./toast-store";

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
  activeNotebookPath: string | null;
  activeSectionPath: string | null;
  lastSectionByNotebook: Record<string, string>;
  lastPageBySection: Record<string, string>;
  sidebarWidth: number;
  inspectorWidth: number;
  sectionSidebarCollapsed: boolean;
  focusTitleToken: number;
  load: (settings: WorkspaceSettings) => Promise<void>;
  clear: () => void;
  reload: () => Promise<void>;
  select: (relPath: string, kind: NodeKind) => void;
  selectNotebook: (relPath: string) => void;
  selectSection: (relPath: string) => void;
  toggleExpanded: (relPath: string) => void;
  expandPaths: (paths: string[]) => void;
  renameNode: (relPath: string, kind: NodeKind, name: string) => Promise<boolean>;
  renamePageTitle: (relPath: string, title: string) => Promise<boolean>;
  createNotebook: (name?: string) => Promise<void>;
  createSection: (notebookRelPath: string, name?: string) => Promise<void>;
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
  setSectionSidebarCollapsed: (collapsed: boolean) => void;
}

const DEFAULT_SIDEBAR_WIDTH = 260;
const DEFAULT_INSPECTOR_WIDTH = 280;

interface NavigationSnapshot {
  activeNotebookPath: string | null;
  activeSectionPath: string | null;
  selectedPath: string | null;
  selectedKind: NodeKind | null;
  currentPagePath: string | null;
  lastSectionByNotebook: Record<string, string>;
  lastPageBySection: Record<string, string>;
}

function emptyNavigation(): NavigationSnapshot {
  return {
    activeNotebookPath: null,
    activeSectionPath: null,
    selectedPath: null,
    selectedKind: null,
    currentPagePath: null,
    lastSectionByNotebook: {},
    lastPageBySection: {},
  };
}

function findNotebook(
  notebooks: NotebookNode[],
  relPath: string | null,
): NotebookNode | null {
  if (!relPath) {
    return null;
  }
  return notebooks.find((notebook) => notebook.relPath === relPath) ?? null;
}

function findSection(
  notebooks: NotebookNode[],
  relPath: string | null,
): { notebook: NotebookNode; section: SectionNode } | null {
  if (!relPath) {
    return null;
  }
  for (const notebook of notebooks) {
    const section = notebook.sections.find((item) => item.relPath === relPath);
    if (section) {
      return { notebook, section };
    }
  }
  return null;
}

function chooseSection(
  notebook: NotebookNode,
  preferredRelPath: string | null,
): SectionNode | null {
  const preferred =
    preferredRelPath === null
      ? undefined
      : notebook.sections.find((section) => section.relPath === preferredRelPath);
  return preferred ?? notebook.sections[0] ?? null;
}

function findPage(section: SectionNode, relPath: string | null): PageNode | null {
  if (!relPath) {
    return null;
  }
  return section.pages.find((page) => page.relPath === relPath) ?? null;
}

function firstPage(section: SectionNode): PageNode | null {
  return section.pages[0] ?? null;
}

function snapshotFor(
  notebook: NotebookNode,
  section: SectionNode | null,
  page: PageNode | null,
  state: NavigationSnapshot,
): NavigationSnapshot {
  return {
    activeNotebookPath: notebook.relPath,
    activeSectionPath: section?.relPath ?? null,
    selectedPath: page?.relPath ?? section?.relPath ?? notebook.relPath,
    selectedKind: page ? "page" : section ? "section" : "notebook",
    currentPagePath: page?.relPath ?? null,
    lastSectionByNotebook: section
      ? { ...state.lastSectionByNotebook, [notebook.relPath]: section.relPath }
      : { ...state.lastSectionByNotebook },
    lastPageBySection:
      page && section
        ? { ...state.lastPageBySection, [section.relPath]: page.relPath }
        : { ...state.lastPageBySection },
  };
}

function restoreNavigation(
  notebooks: NotebookNode[],
  settings: WorkspaceSettings,
): NavigationSnapshot & { expanded: Set<string> } {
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
      selectedKind = cursor.page ? "page" : cursor.section ? "section" : "notebook";
      currentPagePath = cursor.page?.relPath ?? null;
    }
  } else if (settings.lastOpenPage && available.has(settings.lastOpenPage)) {
    selectedPath = settings.lastOpenPage;
    selectedKind = "page";
    currentPagePath = settings.lastOpenPage;
  }

  let notebook: NotebookNode | null = null;
  let section: SectionNode | null = null;
  if (selectedPath) {
    const cursor = findCursor(notebooks, selectedPath);
    if (cursor) {
      notebook = cursor.notebook;
      section = cursor.section ?? chooseSection(cursor.notebook, null);
    }
  }
  if (!notebook) {
    notebook = notebooks[0] ?? null;
  }
  if (notebook && !section) {
    section = chooseSection(notebook, null);
  }
  if (!selectedPath && notebook) {
    selectedPath = section?.relPath ?? notebook.relPath;
    selectedKind = section ? "section" : "notebook";
  }

  if (selectedPath) {
    for (const path of ancestorsOf(selectedPath)) {
      expanded.add(path);
    }
  } else if (notebook && section) {
    expanded.add(notebook.relPath);
    expanded.add(section.relPath);
  }

  if (!notebook) {
    return { ...emptyNavigation(), expanded };
  }

  const lastSectionByNotebook: Record<string, string> = {};
  const lastPageBySection: Record<string, string> = {};
  if (section) {
    lastSectionByNotebook[notebook.relPath] = section.relPath;
    if (currentPagePath) {
      lastPageBySection[section.relPath] = currentPagePath;
    }
  }

  return {
    activeNotebookPath: notebook.relPath,
    activeSectionPath: section?.relPath ?? null,
    selectedPath,
    selectedKind,
    currentPagePath,
    lastSectionByNotebook,
    lastPageBySection,
    expanded,
  };
}

function reconcileNavigation(
  notebooks: NotebookNode[],
  state: NavigationSnapshot,
): NavigationSnapshot {
  if (notebooks.length === 0) {
    return emptyNavigation();
  }

  const available = collectAllPaths(notebooks);
  let selectedPath =
    state.selectedPath && available.has(state.selectedPath) ? state.selectedPath : null;
  let selectedKind: NodeKind | null = null;
  let currentPagePath =
    state.currentPagePath && available.has(state.currentPagePath)
      ? state.currentPagePath
      : null;
  let notebook: NotebookNode | null = null;
  let section: SectionNode | null = null;

  if (selectedPath) {
    const cursor = findCursor(notebooks, selectedPath);
    if (cursor) {
      notebook = cursor.notebook;
      section = cursor.section ?? chooseSection(cursor.notebook, null);
      selectedKind = cursor.page ? "page" : cursor.section ? "section" : "notebook";
    } else {
      selectedPath = null;
    }
  }

  if (!notebook) {
    notebook =
      findNotebook(notebooks, state.activeNotebookPath) ?? notebooks[0] ?? null;
  }
  if (notebook && !section) {
    section =
      chooseSection(notebook, state.activeSectionPath) ??
      chooseSection(notebook, null);
  }
  if (!selectedPath && notebook) {
    selectedPath = section?.relPath ?? notebook.relPath;
    selectedKind = section ? "section" : "notebook";
  }

  if (currentPagePath) {
    const pageCursor = findCursor(notebooks, currentPagePath);
    if (
      !pageCursor?.page ||
      !pageCursor.section ||
      !section ||
      pageCursor.section.relPath !== section.relPath
    ) {
      currentPagePath = null;
    }
  }

  const lastSectionByNotebook = { ...state.lastSectionByNotebook };
  const lastPageBySection = { ...state.lastPageBySection };
  if (notebook && section) {
    lastSectionByNotebook[notebook.relPath] = section.relPath;
    if (currentPagePath) {
      lastPageBySection[section.relPath] = currentPagePath;
    }
  }

  return {
    activeNotebookPath: notebook?.relPath ?? null,
    activeSectionPath: section?.relPath ?? null,
    selectedPath,
    selectedKind,
    currentPagePath,
    lastSectionByNotebook,
    lastPageBySection,
  };
}

function navigateToNotebook(
  notebook: NotebookNode,
  state: NavigationSnapshot,
): NavigationSnapshot {
  const remembered = notebook.sections
    .map((section) => ({
      section,
      page: findPage(section, state.lastPageBySection[section.relPath] ?? null),
    }))
    .find((entry) => entry.page !== null);

  let section: SectionNode | null;
  let page: PageNode | null;
  if (remembered?.page) {
    section = remembered.section;
    page = remembered.page;
  } else {
    section =
      chooseSection(notebook, state.lastSectionByNotebook[notebook.relPath] ?? null) ??
      chooseSection(notebook, null);
    page = section ? firstPage(section) : null;
  }
  return snapshotFor(notebook, section, page, state);
}

function navigateToSection(
  notebook: NotebookNode,
  section: SectionNode,
  state: NavigationSnapshot,
): NavigationSnapshot {
  const page =
    findPage(section, state.lastPageBySection[section.relPath] ?? null) ??
    firstPage(section);
  return snapshotFor(notebook, section, page, state);
}

function remapRecord(
  record: Record<string, string>,
  oldPrefix: string,
  newPrefix: string,
): Record<string, string> {
  const next: Record<string, string> = {};
  for (const [key, value] of Object.entries(record)) {
    next[remapPath(key, oldPrefix, newPrefix)] = remapPath(
      value,
      oldPrefix,
      newPrefix,
    );
  }
  return next;
}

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
  activeNotebookPath: null,
  activeSectionPath: null,
  lastSectionByNotebook: {},
  lastPageBySection: {},
  sidebarWidth: DEFAULT_SIDEBAR_WIDTH,
  inspectorWidth: DEFAULT_INSPECTOR_WIDTH,
  sectionSidebarCollapsed: false,
  focusTitleToken: 0,

  load: async (settings) => {
    set({ status: "loading" });
    try {
      const notebooks = await storage.treeRead();
      const navigation = restoreNavigation(notebooks, settings);

      set({
        notebooks,
        status: "ready",
        expanded: navigation.expanded,
        activeNotebookPath: navigation.activeNotebookPath,
        activeSectionPath: navigation.activeSectionPath,
        selectedPath: navigation.selectedPath,
        selectedKind: navigation.selectedKind,
        currentPagePath: navigation.currentPagePath,
        lastSectionByNotebook: navigation.lastSectionByNotebook,
        lastPageBySection: navigation.lastPageBySection,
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
        sectionSidebarCollapsed: settings.sectionSidebarCollapsed ?? false,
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
      activeNotebookPath: null,
      activeSectionPath: null,
      lastSectionByNotebook: {},
      lastPageBySection: {},
    });
  },

  reload: async () => {
    try {
      const notebooks = await storage.treeRead();
      set((state) => {
        return {
          notebooks,
          status: "ready",
          ...reconcileNavigation(notebooks, state),
        };
      });
    } catch (error) {
      notifyError(t("tree.refreshFailed"), error);
    }
  },

  select: (relPath, kind) => {
    if (kind === "notebook") {
      get().selectNotebook(relPath);
      return;
    }
    if (kind === "section") {
      get().selectSection(relPath);
      return;
    }
    const cursor = findCursor(get().notebooks, relPath);
    if (!cursor?.page || !cursor.section) {
      return;
    }
    const section = cursor.section;
    set((state) => {
      const expanded = new Set(state.expanded);
      for (const path of ancestorsOf(relPath)) {
        expanded.add(path);
      }
      return {
        selectedPath: relPath,
        selectedKind: "page",
        currentPagePath: relPath,
        activeNotebookPath: cursor.notebook.relPath,
        activeSectionPath: section.relPath,
        lastSectionByNotebook: {
          ...state.lastSectionByNotebook,
          [cursor.notebook.relPath]: section.relPath,
        },
        lastPageBySection: {
          ...state.lastPageBySection,
          [section.relPath]: relPath,
        },
        expanded,
      };
    });
  },

  selectNotebook: (relPath) => {
    const notebook = findNotebook(get().notebooks, relPath);
    if (!notebook) {
      return;
    }
    set((state) => {
      const next = navigateToNotebook(notebook, state);
      const expanded = new Set(state.expanded);
      expanded.add(notebook.relPath);
      if (next.activeSectionPath) {
        expanded.add(next.activeSectionPath);
      }
      return { ...next, expanded };
    });
  },

  selectSection: (relPath) => {
    const found = findSection(get().notebooks, relPath);
    if (!found) {
      return;
    }
    set((state) => {
      const next = navigateToSection(found.notebook, found.section, state);
      const expanded = new Set(state.expanded);
      expanded.add(found.notebook.relPath);
      expanded.add(found.section.relPath);
      return { ...next, expanded };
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

  renameNode: async (relPath, kind, name) => {
    const nextName = displayTitle(name);
    const current = nodeDisplayName(get().notebooks, relPath, kind);
    if (nextName === current) {
      return true;
    }
    if (!(await flushRegisteredChanges())) {
      return false;
    }
    const state = get();
    const snapshot = state.notebooks;
    const snapshotNavigation: NavigationSnapshot = {
      activeNotebookPath: state.activeNotebookPath,
      activeSectionPath: state.activeSectionPath,
      selectedPath: state.selectedPath,
      selectedKind: state.selectedKind,
      currentPagePath: state.currentPagePath,
      lastSectionByNotebook: state.lastSectionByNotebook,
      lastPageBySection: state.lastPageBySection,
    };
    set({
      notebooks: replaceNodeName(snapshot, relPath, kind, nextName),
    });
    try {
      const result = await storage.nodeRename(relPath, kind, nextName);
      set((state) => ({
        notebooks: renameInTree(state.notebooks, relPath, result.relPath),
        expanded: remapPaths(state.expanded, relPath, result.relPath),
        selectedPath:
          state.selectedPath === relPath
            ? result.relPath
            : state.selectedPath
              ? remapPath(state.selectedPath, relPath, result.relPath)
              : null,
        selectedKind:
          state.selectedPath === relPath ? kind : state.selectedKind,
        currentPagePath:
          state.currentPagePath
            ? remapPath(state.currentPagePath, relPath, result.relPath)
            : null,
        activeNotebookPath: state.activeNotebookPath
          ? remapPath(state.activeNotebookPath, relPath, result.relPath)
          : null,
        activeSectionPath: state.activeSectionPath
          ? remapPath(state.activeSectionPath, relPath, result.relPath)
          : null,
        lastSectionByNotebook: remapRecord(
          state.lastSectionByNotebook,
          relPath,
          result.relPath,
        ),
        lastPageBySection: remapRecord(
          state.lastPageBySection,
          relPath,
          result.relPath,
        ),
      }));
      await get().reload();
      return true;
    } catch (error) {
      set({ notebooks: snapshot, ...snapshotNavigation });
      notifyError(
        kind === "page" ? t("tree.renamePageFailed") : t("tree.renameFailed"),
        error,
      );
      return false;
    }
  },

  renamePageTitle: async (relPath, title) => {
    return get().renameNode(relPath, "page", title);
  },

  createNotebook: async (name) => {
    try {
      const created = await storage.notebookCreate(
        name?.trim() || t("tree.untitledNotebook"),
      );
      await get().reload();
      get().selectNotebook(created.relPath);
    } catch (error) {
      notifyError(t("tree.createNotebookFailed"), error);
    }
  },

  createSection: async (notebookRelPath, name) => {
    try {
      const created = await storage.sectionCreate(
        notebookRelPath,
        name?.trim() || t("tree.untitledSection"),
      );
      await get().reload();
      get().selectSection(created.relPath);
    } catch (error) {
      notifyError(t("tree.createSectionFailed"), error);
    }
  },

  createPage: async (sectionRelPath) => {
    try {
      const created = await storage.pageCreate(sectionRelPath, "未命名");
      await get().reload();
      get().select(created.relPath, "page");
      set((state) => {
        return {
          focusTitleToken: state.focusTitleToken + 1,
        };
      });
    } catch (error) {
      notifyError(t("tree.createPageFailed"), error);
    }
  },

  createPageForNotebook: async (notebookRelPath) => {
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
      get().select(created.relPath, "page");
      set((state) => {
        return {
          focusTitleToken: state.focusTitleToken + 1,
        };
      });
    } catch (error) {
      notifyError(t("tree.createPageFailed"), error);
    }
  },

  deleteNode: async (target) => {
    if (!(await flushRegisteredChanges())) {
      return;
    }
    const state = get();
    const adjacent = findAdjacent(state.notebooks, target.relPath, target.kind);
    const snapshotNavigation: NavigationSnapshot = {
      activeNotebookPath: state.activeNotebookPath,
      activeSectionPath: state.activeSectionPath,
      selectedPath: state.selectedPath,
      selectedKind: state.selectedKind,
      currentPagePath: state.currentPagePath,
      lastSectionByNotebook: state.lastSectionByNotebook,
      lastPageBySection: state.lastPageBySection,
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
      selectedPath: adjacent?.relPath ?? null,
      selectedKind: adjacent?.kind ?? null,
      currentPagePath: nextCurrentPage,
    });

    try {
      await storage.nodeDelete(target.relPath, target.kind);
      await get().reload();
      notifySuccess(t("tree.deleted"), target.name);
    } catch (error) {
      set(snapshotNavigation);
      notifyError(t("tree.deleteFailed"), error);
    }
  },

  moveNode: async (
    relPath,
    kind,
    targetParentRelPath,
    targetIndex,
  ) => {
    if (!(await flushRegisteredChanges())) {
      return;
    }
    const state = get();
    const snapshot = state.notebooks;
    const snapshotNavigation: NavigationSnapshot = {
      activeNotebookPath: state.activeNotebookPath,
      activeSectionPath: state.activeSectionPath,
      selectedPath: state.selectedPath,
      selectedKind: state.selectedKind,
      currentPagePath: state.currentPagePath,
      lastSectionByNotebook: state.lastSectionByNotebook,
      lastPageBySection: state.lastPageBySection,
    };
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
        activeNotebookPath: current.activeNotebookPath
          ? remapPath(current.activeNotebookPath, relPath, result.relPath)
          : null,
        activeSectionPath: current.activeSectionPath
          ? remapPath(current.activeSectionPath, relPath, result.relPath)
          : null,
        lastSectionByNotebook: remapRecord(
          current.lastSectionByNotebook,
          relPath,
          result.relPath,
        ),
        lastPageBySection: remapRecord(
          current.lastPageBySection,
          relPath,
          result.relPath,
        ),
      }));
      await get().reload();
    } catch (error) {
      set({ notebooks: snapshot, ...snapshotNavigation });
      notifyError(t("tree.moveFailed"), error);
    }
  },

  setSidebarWidth: (width) => {
    set({ sidebarWidth: clampWidth(width, 200, 560) });
  },

  setInspectorWidth: (width) => {
    set({ inspectorWidth: clampWidth(width, 220, 520) });
  },

  setSectionSidebarCollapsed: (collapsed) => {
    set({ sectionSidebarCollapsed: collapsed });
  },

}));
