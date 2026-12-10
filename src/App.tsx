import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";
import { open } from "@tauri-apps/plugin-dialog";
import { useGlobalShortcuts } from "./app/shortcuts";
import { useAppLifecycle } from "./app/use-app-lifecycle";
import { pageWidthFromSettings, type PageWidth } from "./app/page-width";
import {
  applyAppearance,
  appearanceFromSettings,
  appearancePatch,
} from "./app/appearance";
import { useWindowSizeMemory } from "./app/use-window-size";
import { usePreventBrowserZoom, useWheelZoom } from "./app/use-wheel-zoom";
import { LoadingScreen } from "./components/LoadingScreen";
import { SettingsDialog } from "./components/SettingsDialog";
import { Toaster } from "./components/Toaster";
import { IndexStatusBar } from "./features/search/IndexStatusBar";
import { QuickSwitcher } from "./features/search/QuickSwitcher";
import { SearchPanel } from "./features/search/SearchPanel";
import { rememberRecentPage } from "./features/search/recent-pages";
import type { RevealRequest } from "./features/search/search-types";
import { useIndexSync } from "./features/search/use-index-sync";
import type { OutlineHeading } from "./features/outline/outline-model";
import { Inspector, type InspectorTab } from "./features/shell/Inspector";
import { PageView } from "./features/shell/PageView";
import { PageList } from "./features/shell/PageList";
import { PaperBackgroundPanel } from "./features/shell/PaperBackgroundPanel";
import { SectionSidebar } from "./features/shell/SectionSidebar";
import { TopBar } from "./features/shell/TopBar";
import {
  SECTION_RAIL_WIDTH,
  SECTION_HANDLE_WIDTH,
  SECTION_SIDEBAR_WIDTH,
  computeAdaptiveLayout,
  computeAnnotationFocusLayout,
  computeManualLayout,
} from "./features/shell/adaptive-layout";
import {
  readPdfReadingPreferences,
  writePdfReadingPreferences,
  type PdfLeaderLines,
  type PdfReadingPreferences,
} from "./features/pdf/pdf-preferences";
import {
  EMPTY_FORMAT_STATE,
  type EditorFormatCommand,
  type EditorFormatState,
} from "./features/editor/format-commands";
import { resolveActiveLocation } from "./features/shell/navigation-model";
import { TrashDialog } from "./features/trash/TrashDialog";
import { WelcomeScreen } from "./features/workspace/WelcomeScreen";
import { findCursor } from "./features/tree/tree-model";
import { basename } from "./lib/format";
import { registerFlushHandler } from "./lib/app-lifecycle";
import * as storage from "./lib/storage";
import type { SearchHit, WorkspaceInfo } from "./lib/storage";
import { t } from "./locales/zh-CN";
import { useAppearanceStore } from "./stores/appearance-store";
import { useTreeStore } from "./stores/tree-store";
import { notifyError } from "./stores/toast-store";
import { useWorkspaceStore } from "./stores/workspace-store";

export function App() {
  const screen = useWorkspaceStore((state) => state.screen);
  const workspace = useWorkspaceStore((state) => state.workspace);
  const init = useWorkspaceStore((state) => state.init);

  useAppLifecycle();

  useEffect(() => {
    void init();
  }, [init]);

  if (screen === "loading") {
    return <LoadingScreen />;
  }

  if (screen === "welcome" || !workspace) {
    return <WelcomeFlow />;
  }

  return <WorkspaceLayout key={workspace.path} workspace={workspace} />;
}

function WelcomeFlow() {
  const recent = useWorkspaceStore((state) => state.recent);
  const busy = useWorkspaceStore((state) => state.busy);
  const error = useWorkspaceStore((state) => state.error);
  const openWorkspace = useWorkspaceStore((state) => state.openWorkspace);
  const createWorkspace = useWorkspaceStore((state) => state.createWorkspace);
  const removeRecent = useWorkspaceStore((state) => state.removeRecent);
  const dismissError = useWorkspaceStore((state) => state.dismissError);

  async function chooseFolder(): Promise<string | null> {
    try {
      const selected = await open({
        directory: true,
        multiple: false,
        title: t("welcome.openFolder"),
      });
      return typeof selected === "string" ? selected : null;
    } catch (cause) {
      notifyError(t("error.title"), cause);
      return null;
    }
  }

  async function handleNewWorkspace() {
    const selected = await chooseFolder();
    if (!selected) {
      return;
    }
    await createWorkspace(selected, basename(selected) || t("welcome.newWorkspace"));
  }

  async function handleOpenFolder() {
    const selected = await chooseFolder();
    if (!selected) {
      return;
    }
    await openWorkspace(selected);
  }

  return (
    <>
      <WelcomeScreen
        recent={recent}
        busy={busy}
        error={error}
        onNewWorkspace={() => void handleNewWorkspace()}
        onOpenFolder={() => void handleOpenFolder()}
        onOpenRecent={(path) => void openWorkspace(path)}
        onRemoveRecent={(path) => void removeRecent(path)}
        onDismissError={dismissError}
      />
      <Toaster />
    </>
  );
}

function paperImageMime(path: string): string {
  const extension = path.split(".").pop()?.toLowerCase();
  if (extension === "jpg" || extension === "jpeg") {
    return "image/jpeg";
  }
  if (extension === "webp") {
    return "image/webp";
  }
  if (extension === "gif") {
    return "image/gif";
  }
  return "image/png";
}

function ResizeHandle({
  label,
  edge,
  width,
  onChange,
}: {
  label: string;
  edge: "left" | "right";
  width: number;
  onChange: (width: number) => void;
}) {
  function handlePointerDown(event: ReactPointerEvent<HTMLDivElement>) {
    event.preventDefault();
    const startX = event.clientX;
    const startWidth = width;
    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";

    function handleMove(moveEvent: PointerEvent) {
      const delta =
        edge === "left"
          ? moveEvent.clientX - startX
          : startX - moveEvent.clientX;
      onChange(startWidth + delta);
    }
    function handleUp() {
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
      window.removeEventListener("pointermove", handleMove);
      window.removeEventListener("pointerup", handleUp);
    }
    window.addEventListener("pointermove", handleMove);
    window.addEventListener("pointerup", handleUp);
  }

  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      onPointerDown={handlePointerDown}
      className="group relative z-10 -mx-px w-1.5 shrink-0 cursor-col-resize"
    >
      <div className="absolute inset-y-0 left-1/2 w-px -translate-x-1/2 bg-transparent transition-colors group-hover:bg-seal/50" />
    </div>
  );
}

function PageZoomFrame({
  zoom,
  children,
}: {
  zoom: number;
  children: ReactNode;
}) {
  if (zoom === 1) {
    return <>{children}</>;
  }
  // 该 Chromium 版的 zoom 只缩放内容、不缩放盒子：盒子保持 100%，
  // 放大时正文按缩放后的布局宽度重新排版，缩小时页面仍然居中。
  return (
    <div
      className="sujian-page-zoom"
      style={{
        zoom,
        width: "100%",
        height: "100%",
      }}
    >
      {children}
    </div>
  );
}

function WorkspaceLayout({ workspace }: { workspace: WorkspaceInfo }) {
  const treeStatus = useTreeStore((state) => state.status);
  const notebooks = useTreeStore((state) => state.notebooks);
  const expanded = useTreeStore((state) => state.expanded);
  const selectedPath = useTreeStore((state) => state.selectedPath);
  const currentPagePath = useTreeStore((state) => state.currentPagePath);
  const activeNotebookPath = useTreeStore((state) => state.activeNotebookPath);
  const activeSectionPath = useTreeStore((state) => state.activeSectionPath);
  const sidebarWidth = useTreeStore((state) => state.sidebarWidth);
  const inspectorWidth = useTreeStore((state) => state.inspectorWidth);
  const sectionSidebarCollapsed = useTreeStore(
    (state) => state.sectionSidebarCollapsed,
  );
  const focusTitleToken = useTreeStore((state) => state.focusTitleToken);
  const load = useTreeStore((state) => state.load);
  const reload = useTreeStore((state) => state.reload);
  const clear = useTreeStore((state) => state.clear);
  const setSidebarWidth = useTreeStore((state) => state.setSidebarWidth);
  const setInspectorWidth = useTreeStore((state) => state.setInspectorWidth);
  const setSectionSidebarCollapsed = useTreeStore(
    (state) => state.setSectionSidebarCollapsed,
  );
  const renamePageTitle = useTreeStore((state) => state.renamePageTitle);
  const createPage = useTreeStore((state) => state.createPage);
  const createPageForNotebook = useTreeStore(
    (state) => state.createPageForNotebook,
  );
  const select = useTreeStore((state) => state.select);
  const openWorkspace = useWorkspaceStore((state) => state.openWorkspace);

  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [sectionPreviewOpen, setSectionPreviewOpen] = useState(false);
  const [inspectorOpen, setInspectorOpen] = useState(true);
  const [focusMode, setFocusMode] = useState(false);
  const [pageWidth, setPageWidth] = useState<PageWidth>(() =>
    pageWidthFromSettings(workspace.settings.pageWidth),
  );
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [trashOpen, setTrashOpen] = useState(false);
  const [paperPanelOpen, setPaperPanelOpen] = useState(false);
  const [paperImageUrl, setPaperImageUrl] = useState("");
  const [pageReloadToken, setPageReloadToken] = useState(0);
  const pageFlushRef = useRef<(() => Promise<boolean>) | null>(null);
  const pageInsertMindmapRef = useRef<(() => Promise<void>) | null>(null);
  const pageInsertDrawRef = useRef<(() => Promise<void>) | null>(null);
  const pagePickImageRef = useRef<(() => void) | null>(null);
  const outlineJumpRef = useRef<((pos: number) => void) | null>(null);
  const revealNonceRef = useRef(0);
  const appearance = useAppearanceStore((state) => state.settings);
  const replaceAppearance = useAppearanceStore((state) => state.replace);
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>("outline");
  const [revealRequest, setRevealRequest] = useState<RevealRequest | null>(null);
  const [outlineHeadings, setOutlineHeadings] = useState<OutlineHeading[]>([]);
  const [activeOutlinePos, setActiveOutlinePos] = useState<number | null>(null);
  const [formatState, setFormatState] = useState<EditorFormatState>(
    EMPTY_FORMAT_STATE,
  );
  const formatApplyRef = useRef<
    ((command: EditorFormatCommand) => void) | null
  >(null);
  const [viewportWidth, setViewportWidth] = useState(() =>
    typeof window === "undefined" ? 1280 : window.innerWidth,
  );
  const [annotationFocus, setAnnotationFocus] = useState(false);
  const [pageListOpen, setPageListOpen] = useState(true);
  const [sectionsDrawerOpen, setSectionsDrawerOpen] = useState(false);
  const [pageListDrawerOpen, setPageListDrawerOpen] = useState(false);
  const [inspectorDrawerOpen, setInspectorDrawerOpen] = useState(false);
  const [pdfSidebarOpen, setPdfSidebarOpen] = useState(true);
  const [pdfSidebarDrawerOpen, setPdfSidebarDrawerOpen] = useState(false);
  const [pdfPreferences, setPdfPreferences] = useState<PdfReadingPreferences>(
    () => readPdfReadingPreferences(),
  );
  const [pageZoom, setPageZoom] = useState(1);
  const [mainEl, setMainEl] = useState<HTMLElement | null>(null);

  useWindowSizeMemory();
  useIndexSync();

  useEffect(() => {
    let frame = 0;
    const handleResize = () => {
      window.cancelAnimationFrame(frame);
      frame = window.requestAnimationFrame(() =>
        setViewportWidth(window.innerWidth),
      );
    };
    window.addEventListener("resize", handleResize);
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener("resize", handleResize);
    };
  }, []);

  useEffect(() => {
    writePdfReadingPreferences(pdfPreferences);
  }, [pdfPreferences]);

  useEffect(
    () =>
      registerFlushHandler(
        () => pageFlushRef.current?.() ?? Promise.resolve(true),
      ),
    [],
  );

  useEffect(() => {
    void load(workspace.settings);
    return () => clear();
  }, [clear, load, workspace.settings]);

  useEffect(() => {
    replaceAppearance(appearanceFromSettings(workspace.settings));
  }, [replaceAppearance, workspace.settings]);

  useEffect(() => {
    if (appearance.theme !== "system") {
      return;
    }
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const handleChange = () => applyAppearance(appearance);
    media.addEventListener("change", handleChange);
    return () => media.removeEventListener("change", handleChange);
  }, [appearance]);

  useEffect(() => {
    const relPath = appearance.paper.image;
    if (!relPath) {
      setPaperImageUrl("");
      return;
    }
    let cancelled = false;
    let objectUrl = "";
    void storage
      .imageRead(relPath)
      .then((buffer) => {
        if (cancelled) {
          return;
        }
        objectUrl = URL.createObjectURL(
          new Blob([buffer], { type: paperImageMime(relPath) }),
        );
        setPaperImageUrl(objectUrl);
      })
      .catch((error) => {
        if (cancelled) {
          return;
        }
        setPaperImageUrl("");
        notifyError(t("paper.imageLoadFailed"), error);
      });
    return () => {
      cancelled = true;
      if (objectUrl) {
        URL.revokeObjectURL(objectUrl);
      }
    };
  }, [appearance.paper.image]);

  useEffect(() => {
    if (currentPagePath) {
      rememberRecentPage(workspace.id, currentPagePath);
    }
  }, [currentPagePath, workspace.id]);

  useEffect(() => {
    setOutlineHeadings([]);
    setActiveOutlinePos(null);
  }, [currentPagePath]);

  useEffect(() => {
    if (revealRequest && revealRequest.relPath !== currentPagePath) {
      setRevealRequest(null);
    }
  }, [currentPagePath, revealRequest]);

  const expandedKey = useMemo(
    () => [...expanded].sort().join("\n"),
    [expanded],
  );

  useEffect(() => {
    if (treeStatus !== "ready") {
      return;
    }
    const timer = window.setTimeout(() => {
      void storage
        .workspaceSettingsUpdate({
          ...appearancePatch(appearance),
          pageWidth,
          expandedPaths: expandedKey.length > 0 ? expandedKey.split("\n") : [],
          selectedPath: selectedPath ?? "",
          lastOpenPage: currentPagePath ?? "",
          sidebarWidth,
          inspectorWidth,
          sectionSidebarCollapsed,
        })
        .catch((error) => notifyError("保存界面状态失败", error));
    }, 450);
    return () => window.clearTimeout(timer);
  }, [
    currentPagePath,
    appearance,
    expandedKey,
    inspectorWidth,
    pageWidth,
    selectedPath,
    sidebarWidth,
    sectionSidebarCollapsed,
    treeStatus,
  ]);

  const location = useMemo(
    () => (currentPagePath ? findCursor(notebooks, currentPagePath) : null),
    [currentPagePath, notebooks],
  );
  const activeLocation = useMemo(
    () =>
      resolveActiveLocation(notebooks, activeNotebookPath, activeSectionPath),
    [activeNotebookPath, activeSectionPath, notebooks],
  );
  const page = location?.page ?? null;
  const pageNotebookName = location?.notebook.name ?? null;
  const pageSectionName = location?.section?.name ?? null;

  const isPdfPage = Boolean(page?.pdf);

  const resolvePageZoomAnchor = useCallback((target: EventTarget | null) => {
    if (!(target instanceof Element)) {
      return null;
    }
    return target.closest<HTMLElement>(".sujian-page");
  }, []);

  useWheelZoom({
    scroller: mainEl,
    zoom: pageZoom,
    enabled: Boolean(page) && !isPdfPage,
    onZoom: setPageZoom,
    resolveAnchor: resolvePageZoomAnchor,
  });
  usePreventBrowserZoom();

  const layout = useMemo(() => {
    const widths = {
      width: viewportWidth,
      hasPdf: isPdfPage,
      pageListWidth: sidebarWidth,
      inspectorWidth,
    };
    if (annotationFocus) {
      return computeAnnotationFocusLayout(widths);
    }
    if (pdfPreferences.manualLayout) {
      return computeManualLayout({
        ...widths,
        sectionsCollapsed: sectionSidebarCollapsed,
      });
    }
    return computeAdaptiveLayout(widths);
  }, [
    annotationFocus,
    inspectorWidth,
    isPdfPage,
    pdfPreferences.manualLayout,
    sectionSidebarCollapsed,
    sidebarWidth,
    viewportWidth,
  ]);

  const showSidebar = sidebarOpen && !focusMode;
  const showInspector = inspectorOpen && !focusMode;
  const sectionsDocked = showSidebar && layout.sections !== "hidden";
  const sectionsHandleVisible = layout.sections === "hidden";
  const sectionsCollapsed =
    layout.sections === "rail" || sectionSidebarCollapsed;
  const sectionDockedWidth = sectionsDocked
    ? sectionsCollapsed
      ? SECTION_RAIL_WIDTH
      : SECTION_SIDEBAR_WIDTH
    : 0;
  const pageListDockedVisible =
    showSidebar && layout.pageList === "docked" && pageListOpen;
  const pageListDrawerVisible =
    showSidebar &&
    layout.pageList === "overlay" &&
    pageListDrawerOpen &&
    pageListOpen;
  const pageListVisible = pageListDockedVisible || pageListDrawerVisible;
  const pageListDockedWidth = pageListDockedVisible ? sidebarWidth + 6 : 0;
  const sectionsHandleWidth = sectionsHandleVisible ? SECTION_HANDLE_WIDTH : 0;
  const leftDocked = showSidebar && (sectionsDocked || pageListDockedVisible);
  const leftDockedWidth =
    sectionDockedWidth +
    pageListDockedWidth +
    (sectionDockedWidth + pageListDockedWidth > 0 ? 1 : 0) +
    (leftDocked ? sectionsHandleWidth : 0);
  const inspectorDocked = showInspector && layout.inspector === "docked";
  const inspectorDrawerVisible =
    showInspector && layout.inspector === "overlay" && inspectorDrawerOpen;
  const inspectorVisible = inspectorDocked || inspectorDrawerVisible;
  const pdfSidebarVisible =
    isPdfPage &&
    pdfSidebarOpen &&
    (layout.pdfSidebar === "docked" || pdfSidebarDrawerOpen);
  const anyDrawerOpen =
    sectionsDrawerOpen ||
    pageListDrawerVisible ||
    inspectorDrawerVisible ||
    (isPdfPage && layout.pdfSidebar === "overlay" && pdfSidebarDrawerOpen);

  useEffect(() => {
    setAnnotationFocus(false);
    setSectionsDrawerOpen(false);
    setPageListDrawerOpen(false);
    setInspectorDrawerOpen(false);
    setPdfSidebarDrawerOpen(false);
  }, [currentPagePath]);

  useEffect(() => {
    setSectionsDrawerOpen(false);
    setPageListDrawerOpen(false);
    setInspectorDrawerOpen(false);
    setPdfSidebarDrawerOpen(false);
  }, [
    layout.inspector,
    layout.pageList,
    layout.pdfSidebar,
    layout.sections,
    viewportWidth,
  ]);

  const handlePageWidthChange = useCallback((value: PageWidth) => {
    setPageWidth(value);
  }, []);

  const handleNewPage = useCallback(() => {
    if (activeLocation.section) {
      void createPage(activeLocation.section.relPath);
      return;
    }
    if (activeLocation.notebook) {
      void createPageForNotebook(activeLocation.notebook.relPath);
    }
  }, [activeLocation, createPage, createPageForNotebook]);

  const closeAllDrawers = useCallback(() => {
    setSectionsDrawerOpen(false);
    setPageListDrawerOpen(false);
    setInspectorDrawerOpen(false);
    setPdfSidebarDrawerOpen(false);
  }, []);

  const toggleSidebar = useCallback(() => {
    setSectionPreviewOpen(false);
    if (focusMode) {
      setFocusMode(false);
      setSidebarOpen(true);
      closeAllDrawers();
      return;
    }
    if (sidebarOpen) {
      setSidebarOpen(false);
      return;
    }
    setSidebarOpen(true);
    closeAllDrawers();
  }, [closeAllDrawers, focusMode, sidebarOpen]);

  const handleSectionPreviewOpen = useCallback(() => {
    setSectionPreviewOpen(true);
  }, []);

  const handleSectionPreviewClose = useCallback(() => {
    setSectionPreviewOpen(false);
  }, []);

  const openSectionsDrawer = useCallback(() => {
    closeAllDrawers();
    setSectionsDrawerOpen(true);
  }, [closeAllDrawers]);

  const toggleSectionsDrawer = useCallback(() => {
    if (sectionsDrawerOpen) {
      setSectionsDrawerOpen(false);
      return;
    }
    openSectionsDrawer();
  }, [openSectionsDrawer, sectionsDrawerOpen]);

  const collapseSectionSidebar = useCallback(() => {
    setSectionPreviewOpen(false);
    setSectionsDrawerOpen(false);
    setSectionSidebarCollapsed(true);
  }, [setSectionSidebarCollapsed]);

  const expandSectionSidebar = useCallback(() => {
    setSectionPreviewOpen(false);
    if (layout.sections !== "expanded") {
      openSectionsDrawer();
      return;
    }
    setSectionSidebarCollapsed(false);
  }, [layout.sections, openSectionsDrawer, setSectionSidebarCollapsed]);

  const toggleSectionSidebar = useCallback(() => {
    setSectionPreviewOpen(false);
    if (layout.sections !== "expanded") {
      toggleSectionsDrawer();
      return;
    }
    setSectionSidebarCollapsed(!sectionSidebarCollapsed);
  }, [
    layout.sections,
    sectionSidebarCollapsed,
    setSectionSidebarCollapsed,
    toggleSectionsDrawer,
  ]);

  const openPalette = useCallback(() => {
    setPaperPanelOpen(false);
    setSettingsOpen(false);
    setSearchOpen(false);
    setPaletteOpen(true);
  }, []);

  const openSearch = useCallback(() => {
    setPaperPanelOpen(false);
    setSettingsOpen(false);
    setPaletteOpen(false);
    setTrashOpen(false);
    setSearchOpen(true);
  }, []);

  const openSettings = useCallback(() => {
    setPaperPanelOpen(false);
    setPaletteOpen(false);
    setSearchOpen(false);
    setSettingsOpen(true);
  }, []);

  const closeOverlays = useCallback(() => {
    setPaperPanelOpen(false);
    setPaletteOpen(false);
    setSearchOpen(false);
    setSettingsOpen(false);
    setSectionPreviewOpen(false);
    setSectionsDrawerOpen(false);
    setPageListDrawerOpen(false);
    setInspectorDrawerOpen(false);
    setPdfSidebarDrawerOpen(false);
    setAnnotationFocus(false);
  }, []);

  const handleToggleInspector = useCallback(() => {
    if (focusMode) {
      setInspectorOpen(true);
      setFocusMode(false);
      return;
    }
    if (layout.inspector === "overlay") {
      if (inspectorDrawerOpen) {
        setInspectorDrawerOpen(false);
        return;
      }
      setInspectorOpen(true);
      closeAllDrawers();
      setInspectorDrawerOpen(true);
      return;
    }
    setInspectorOpen((value) => !value);
  }, [closeAllDrawers, focusMode, inspectorDrawerOpen, layout.inspector]);

  const togglePageList = useCallback(() => {
    if (!showSidebar) {
      setFocusMode(false);
      setSidebarOpen(true);
      setPageListOpen(true);
      closeAllDrawers();
      if (layout.pageList === "overlay") {
        setPageListDrawerOpen(true);
      }
      return;
    }
    if (layout.pageList === "overlay") {
      if (pageListDrawerOpen) {
        setPageListDrawerOpen(false);
        return;
      }
      closeAllDrawers();
      setPageListOpen(true);
      setPageListDrawerOpen(true);
      return;
    }
    setPageListOpen((value) => !value);
  }, [closeAllDrawers, layout.pageList, pageListDrawerOpen, showSidebar]);

  const togglePdfSidebar = useCallback(() => {
    if (layout.pdfSidebar === "overlay") {
      if (pdfSidebarDrawerOpen) {
        setPdfSidebarDrawerOpen(false);
        return;
      }
      closeAllDrawers();
      setPdfSidebarOpen(true);
      setPdfSidebarDrawerOpen(true);
      return;
    }
    setPdfSidebarOpen((value) => !value);
  }, [closeAllDrawers, layout.pdfSidebar, pdfSidebarDrawerOpen]);

  const closePdfSidebar = useCallback(() => {
    if (layout.pdfSidebar === "overlay") {
      setPdfSidebarDrawerOpen(false);
      return;
    }
    setPdfSidebarOpen(false);
  }, [layout.pdfSidebar]);

  const handleAnnotationFocusChange = useCallback(
    (value: boolean) => {
      setAnnotationFocus(value);
      if (value) {
        closeAllDrawers();
      }
    },
    [closeAllDrawers],
  );

  const handleAutoFocusStrokesChange = useCallback((value: boolean) => {
    setPdfPreferences((current) => ({ ...current, autoFocus: value }));
  }, []);

  const handleManualLayoutChange = useCallback((value: boolean) => {
    setPdfPreferences((current) => ({ ...current, manualLayout: value }));
  }, []);

  const handleInlineNumbersChange = useCallback((value: boolean) => {
    setPdfPreferences((current) => ({ ...current, inlineNumbers: value }));
  }, []);

  const handlePageNumbersChange = useCallback((value: boolean) => {
    setPdfPreferences((current) => ({ ...current, pageNumbers: value }));
  }, []);

  const handleLeaderLinesChange = useCallback((value: PdfLeaderLines) => {
    setPdfPreferences((current) => ({ ...current, leaderLines: value }));
  }, []);

  const toggleFocusMode = useCallback(() => {
    setSectionPreviewOpen(false);
    closeAllDrawers();
    setFocusMode((value) => !value);
  }, [closeAllDrawers]);

  const handlePageRestored = useCallback(async () => {
    await reload();
    setPageReloadToken((value) => value + 1);
  }, [reload]);

  const registerPageFlush = useCallback(
    (flush: (() => Promise<boolean>) | null) => {
      pageFlushRef.current = flush;
    },
    [],
  );

  const registerPageInsertMindmap = useCallback(
    (insert: (() => Promise<void>) | null) => {
      pageInsertMindmapRef.current = insert;
    },
    [],
  );

  const registerPageInsertDraw = useCallback(
    (insert: (() => Promise<void>) | null) => {
      pageInsertDrawRef.current = insert;
    },
    [],
  );

  const registerPagePickImage = useCallback(
    (pick: (() => void) | null) => {
      pagePickImageRef.current = pick;
    },
    [],
  );

  const registerPageFormat = useCallback(
    (apply: ((command: EditorFormatCommand) => void) | null) => {
      formatApplyRef.current = apply;
    },
    [],
  );

  const handleFormatStateChange = useCallback((state: EditorFormatState) => {
    setFormatState(state);
  }, []);

  const handleFormatCommand = useCallback((command: EditorFormatCommand) => {
    formatApplyRef.current?.(command);
  }, []);

  const registerOutlineJump = useCallback(
    (jump: ((pos: number) => void) | null) => {
      outlineJumpRef.current = jump;
    },
    [],
  );

  const handleOutlineJump = useCallback((pos: number) => {
    outlineJumpRef.current?.(pos);
  }, []);

  const handleOutlineChange = useCallback((headings: OutlineHeading[]) => {
    setOutlineHeadings(headings);
  }, []);

  const handleActiveHeadingChange = useCallback((pos: number | null) => {
    setActiveOutlinePos(pos);
  }, []);

  const handleOpenSearchHit = useCallback(
    (hit: SearchHit, term: string) => {
      setSearchOpen(false);
      setInspectorOpen(true);
      select(hit.relPath, "page");
      revealNonceRef.current += 1;
      setRevealRequest({
        relPath: hit.relPath,
        term,
        nonce: revealNonceRef.current,
      });
    },
    [select],
  );

  const handleOpenQuickPage = useCallback(
    (relPath: string) => {
      setPaletteOpen(false);
      setRevealRequest(null);
      select(relPath, "page");
    },
    [select],
  );

  const handleInsertMindmap = useCallback(() => {
    const insert = pageInsertMindmapRef.current;
    if (insert) {
      void insert();
    }
  }, []);

  const handleInsertDraw = useCallback(() => {
    const insert = pageInsertDrawRef.current;
    if (insert) {
      void insert();
    }
  }, []);

  const handleInsertImage = useCallback(() => {
    pagePickImageRef.current?.();
  }, []);

  const handleBeforeRestore = useCallback(async (): Promise<boolean> => {
    const flush = pageFlushRef.current;
    return flush ? await flush() : true;
  }, []);

  useGlobalShortcuts({
    onNewPage: handleNewPage,
    onToggleSidebar: toggleSidebar,
    onToggleSectionSidebar: toggleSectionSidebar,
    onOpenSearch: openSearch,
    onOpenPalette: openPalette,
    onCloseOverlay: closeOverlays,
  });

  return (
    <div
      className="flex h-screen w-screen flex-col overflow-hidden bg-app text-primary"
      data-view-width={pageWidth}
    >
      <TopBar
        canInsert={Boolean(page)}
        onInsertImage={handleInsertImage}
        canInsertMindmap={Boolean(page)}
        onInsertMindmap={handleInsertMindmap}
        canInsertDraw={Boolean(page)}
        onInsertDraw={handleInsertDraw}
        focusMode={focusMode}
        isPdf={isPdfPage}
        pageListOpen={pageListVisible}
        onTogglePageList={togglePageList}
        pageWidth={pageWidth}
        onPageWidthChange={handlePageWidthChange}
        paperBackgroundOpen={paperPanelOpen}
        onTogglePaperBackground={() => setPaperPanelOpen((value) => !value)}
        onToggleFocus={toggleFocusMode}
        inspectorOpen={inspectorVisible}
        onToggleInspector={handleToggleInspector}
        onOpenSearch={openSearch}
        onOpenPalette={openPalette}
        onOpenSettings={openSettings}
        onOpenTrash={() => setTrashOpen(true)}
        formatState={formatState}
        onFormatCommand={handleFormatCommand}
      />

      <div className="sujian-workspace relative flex min-h-0 flex-1">
        {layout.sections === "hidden" ? (
          <button
            type="button"
            className="sujian-section-handle"
            title={t("layout.sectionsHandleHint")}
            aria-label={t("layout.sectionsHandle")}
            aria-expanded={sectionsDrawerOpen}
            onClick={openSectionsDrawer}
          >
            <span>{t("layout.sectionsHandle")}</span>
            <b aria-hidden="true">›</b>
          </button>
        ) : null}

        <div
          aria-hidden={!leftDocked}
          className={
            "flex h-full shrink-0 bg-app transition-[width,opacity] duration-[240ms] ease-[cubic-bezier(0.22,0.61,0.36,1)] " +
            (leftDocked
              ? "border-r border-line opacity-100"
              : "pointer-events-none border-transparent opacity-0")
          }
          style={{ width: leftDockedWidth }}
        >
          <div
            className="flex h-full transition-[width] duration-[240ms] ease-[cubic-bezier(0.22,0.61,0.36,1)]"
            style={{ width: Math.max(0, leftDockedWidth - 1) }}
          >
            {sectionsHandleVisible && leftDocked ? (
              <div
                className="h-full shrink-0"
                style={{ width: SECTION_HANDLE_WIDTH }}
                aria-hidden="true"
              />
            ) : null}
            {sectionsDocked ? (
              <SectionSidebar
                collapsed={sectionsCollapsed}
                previewOpen={sectionPreviewOpen}
                onCollapse={collapseSectionSidebar}
                onExpand={expandSectionSidebar}
                onPreviewOpen={handleSectionPreviewOpen}
                onPreviewClose={handleSectionPreviewClose}
                onSectionSelect={closeAllDrawers}
              />
            ) : null}
            {pageListDockedVisible ? (
              <PageList onSelectPage={closeAllDrawers} />
            ) : null}
            {pageListDockedVisible ? (
              <ResizeHandle
                label={t("layout.pageListResize")}
                edge="left"
                width={sidebarWidth}
                onChange={setSidebarWidth}
              />
            ) : null}
          </div>
        </div>

        <main
          ref={setMainEl}
          className="paper-surface min-w-0 flex-1 overflow-y-auto"
          data-paper={appearance.paper.preset}
          data-paper-tint={appearance.paper.tint}
          data-paper-scope={appearance.paper.scope}
          style={
            {
              "--paper-strength": appearance.paper.strength + "%",
              "--paper-gap-scale": appearance.paper.gapScale,
              "--paper-custom-url": paperImageUrl
                ? 'url("' + paperImageUrl + '")'
                : "none",
            } as CSSProperties
          }
        >
          <PageZoomFrame zoom={isPdfPage ? 1 : pageZoom}>
            <PageView
              page={page}
              focusToken={focusTitleToken}
              reloadToken={pageReloadToken}
              registerFlush={registerPageFlush}
              registerInsertMindmap={registerPageInsertMindmap}
              registerInsertDraw={registerPageInsertDraw}
              registerPickImage={registerPagePickImage}
              registerFormat={registerPageFormat}
              registerOutlineJump={registerOutlineJump}
              revealRequest={revealRequest}
              onOutlineChange={handleOutlineChange}
              onActiveHeadingChange={handleActiveHeadingChange}
              onFormatStateChange={handleFormatStateChange}
              onRename={renamePageTitle}
              pdfSidebarMode={layout.pdfSidebar}
              pdfSidebarOpen={pdfSidebarVisible}
              onTogglePdfSidebar={togglePdfSidebar}
              onClosePdfSidebar={closePdfSidebar}
              annotationFocus={annotationFocus}
              onAnnotationFocusChange={handleAnnotationFocusChange}
              autoFocusStrokes={pdfPreferences.autoFocus}
              onAutoFocusStrokesChange={handleAutoFocusStrokesChange}
              manualLayout={pdfPreferences.manualLayout}
              onManualLayoutChange={handleManualLayoutChange}
              inlineNumbers={pdfPreferences.inlineNumbers}
              onInlineNumbersChange={handleInlineNumbersChange}
              pageNumbers={pdfPreferences.pageNumbers}
              onPageNumbersChange={handlePageNumbersChange}
              leaderLines={pdfPreferences.leaderLines}
              onLeaderLinesChange={handleLeaderLinesChange}
            />
          </PageZoomFrame>
        </main>

        {inspectorDocked ? (
          <div className="flex h-full" style={{ width: inspectorWidth + 6 }}>
            <ResizeHandle
              label={t("layout.inspectorResize")}
              edge="right"
              width={inspectorWidth}
              onChange={setInspectorWidth}
            />
            <Inspector
              page={page}
              notebookName={pageNotebookName}
              sectionName={pageSectionName}
              width={inspectorWidth}
              tab={inspectorTab}
              onTabChange={setInspectorTab}
              onClose={() => setInspectorOpen(false)}
              onChanged={reload}
              onBeforeRestore={handleBeforeRestore}
              onPageRestored={handlePageRestored}
              outlineHeadings={outlineHeadings}
              activeOutlinePos={activeOutlinePos}
              onOutlineJump={handleOutlineJump}
            />
          </div>
        ) : null}

        {pageListDrawerVisible ? (
          <div
            className="sujian-pagelist-drawer"
            style={{
              left: sectionDockedWidth + sectionsHandleWidth,
              width: sidebarWidth,
            }}
            role="dialog"
            aria-label={t("layout.pageList")}
          >
            <PageList onSelectPage={closeAllDrawers} />
          </div>
        ) : null}

        {inspectorDrawerVisible ? (
          <div
            className="sujian-inspector-drawer"
            style={{ width: inspectorWidth }}
            role="dialog"
            aria-label={t("layout.properties")}
          >
            <Inspector
              page={page}
              notebookName={pageNotebookName}
              sectionName={pageSectionName}
              width={inspectorWidth}
              tab={inspectorTab}
              onTabChange={setInspectorTab}
              onClose={() => setInspectorDrawerOpen(false)}
              onChanged={reload}
              onBeforeRestore={handleBeforeRestore}
              onPageRestored={handlePageRestored}
              outlineHeadings={outlineHeadings}
              activeOutlinePos={activeOutlinePos}
              onOutlineJump={handleOutlineJump}
            />
          </div>
        ) : null}

        {layout.sections !== "expanded" && sectionsDrawerOpen ? (
          <div
            className="sujian-sections-drawer"
            style={{
              left:
                layout.sections === "rail"
                  ? SECTION_RAIL_WIDTH
                  : SECTION_HANDLE_WIDTH,
            }}
            role="dialog"
            aria-label={t("nav.sections")}
          >
            <SectionSidebar
              collapsed={false}
              previewOpen={false}
              onCollapse={collapseSectionSidebar}
              onExpand={expandSectionSidebar}
              onPreviewOpen={handleSectionPreviewOpen}
              onPreviewClose={handleSectionPreviewClose}
              onSectionSelect={closeAllDrawers}
            />
          </div>
        ) : null}

        {anyDrawerOpen ? (
          <div
            className="sujian-drawer-scrim"
            aria-hidden="true"
            onClick={closeAllDrawers}
          />
        ) : null}
      </div>

      <IndexStatusBar />

      <SearchPanel
        open={searchOpen}
        onClose={() => setSearchOpen(false)}
        onOpenHit={handleOpenSearchHit}
      />
      <QuickSwitcher
        open={paletteOpen}
        workspaceId={workspace.id}
        onClose={() => setPaletteOpen(false)}
        onOpenPage={handleOpenQuickPage}
      />
      <SettingsDialog
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        onWorkspaceRestored={(info) => {
          setSettingsOpen(false);
          void openWorkspace(info.path);
        }}
      />
      <PaperBackgroundPanel
        open={paperPanelOpen}
        onClose={() => setPaperPanelOpen(false)}
        customImageUrl={paperImageUrl}
      />
      <TrashDialog
        open={trashOpen}
        onClose={() => setTrashOpen(false)}
        onRestored={handlePageRestored}
      />
      <Toaster />
    </div>
  );
}
