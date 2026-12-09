import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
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

const SECTION_SIDEBAR_WIDTH = 208;
const SECTION_SIDEBAR_RAIL_WIDTH = 44;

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

  useWindowSizeMemory();
  useIndexSync();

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

  const toggleSidebar = useCallback(() => {
    setSectionPreviewOpen(false);
    if (focusMode) {
      setFocusMode(false);
      setSidebarOpen(true);
      return;
    }
    setSidebarOpen((value) => !value);
  }, [focusMode]);

  const handleSectionPreviewOpen = useCallback(() => {
    setSectionPreviewOpen(true);
  }, []);

  const handleSectionPreviewClose = useCallback(() => {
    setSectionPreviewOpen(false);
  }, []);

  const collapseSectionSidebar = useCallback(() => {
    setSectionPreviewOpen(false);
    setSectionSidebarCollapsed(true);
  }, [setSectionSidebarCollapsed]);

  const expandSectionSidebar = useCallback(() => {
    setSectionPreviewOpen(false);
    setSectionSidebarCollapsed(false);
  }, [setSectionSidebarCollapsed]);

  const toggleSectionSidebar = useCallback(() => {
    setSectionPreviewOpen(false);
    setSectionSidebarCollapsed(!sectionSidebarCollapsed);
  }, [sectionSidebarCollapsed, setSectionSidebarCollapsed]);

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
  }, []);

  const handleToggleInspector = useCallback(() => {
    if (!inspectorOpen || focusMode) {
      setInspectorOpen(true);
      setFocusMode(false);
      return;
    }
    setInspectorOpen(false);
  }, [focusMode, inspectorOpen]);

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

  const showSidebar = sidebarOpen && !focusMode;
  const showInspector = inspectorOpen && !focusMode;
  const sectionSidebarWidth = sectionSidebarCollapsed
    ? SECTION_SIDEBAR_RAIL_WIDTH
    : SECTION_SIDEBAR_WIDTH;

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
        pageWidth={pageWidth}
        onPageWidthChange={handlePageWidthChange}
        paperBackgroundOpen={paperPanelOpen}
        onTogglePaperBackground={() => setPaperPanelOpen((value) => !value)}
        onToggleFocus={() => {
          setSectionPreviewOpen(false);
          setFocusMode((value) => !value);
        }}
        inspectorOpen={showInspector}
        onToggleInspector={handleToggleInspector}
        onOpenSearch={openSearch}
        onOpenPalette={openPalette}
        onOpenSettings={openSettings}
        onOpenTrash={() => setTrashOpen(true)}
        formatState={formatState}
        onFormatCommand={handleFormatCommand}
      />

      <div className="flex min-h-0 flex-1">
        <div
          aria-hidden={!showSidebar}
          className={
            "flex h-full shrink-0 bg-app transition-[width,opacity] duration-[240ms] ease-[cubic-bezier(0.22,0.61,0.36,1)] " +
            (showSidebar
              ? "border-r border-line opacity-100"
              : "pointer-events-none border-transparent opacity-0")
          }
          style={{
            width: showSidebar
              ? sidebarWidth + sectionSidebarWidth + 6 + 1
              : 0,
          }}
        >
          <div
            className="flex h-full transition-[width] duration-[240ms] ease-[cubic-bezier(0.22,0.61,0.36,1)]"
            style={{ width: sidebarWidth + sectionSidebarWidth + 6 }}
          >
            {showSidebar ? (
              <>
                <SectionSidebar
                  collapsed={sectionSidebarCollapsed}
                  previewOpen={sectionPreviewOpen}
                  onCollapse={collapseSectionSidebar}
                  onExpand={expandSectionSidebar}
                  onPreviewOpen={handleSectionPreviewOpen}
                  onPreviewClose={handleSectionPreviewClose}
                />
                <PageList />
                <ResizeHandle
                  label={t("layout.pageListResize")}
                  edge="left"
                  width={sidebarWidth}
                  onChange={setSidebarWidth}
                />
              </>
            ) : null}
          </div>
        </div>

        <main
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
          />
        </main>

        <div
          aria-hidden={!showInspector}
          className={
            "flex h-full shrink-0 overflow-hidden transition-[width,opacity] duration-150 ease-out " +
            (showInspector ? "opacity-100" : "pointer-events-none opacity-0")
          }
          style={{ width: showInspector ? inspectorWidth + 6 : 0 }}
        >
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
        </div>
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
