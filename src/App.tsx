import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from "react";
import { open } from "@tauri-apps/plugin-dialog";
import { useGlobalShortcuts } from "./app/shortcuts";
import { useAppLifecycle } from "./app/use-app-lifecycle";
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
import { NotebookRail } from "./features/shell/NotebookRail";
import { PageView } from "./features/shell/PageView";
import { PageList } from "./features/shell/PageList";
import { SectionTabs } from "./features/shell/SectionTabs";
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
  const focusTitleToken = useTreeStore((state) => state.focusTitleToken);
  const load = useTreeStore((state) => state.load);
  const reload = useTreeStore((state) => state.reload);
  const clear = useTreeStore((state) => state.clear);
  const setSidebarWidth = useTreeStore((state) => state.setSidebarWidth);
  const setInspectorWidth = useTreeStore((state) => state.setInspectorWidth);
  const renamePageTitle = useTreeStore((state) => state.renamePageTitle);
  const createPage = useTreeStore((state) => state.createPage);
  const createPageForNotebook = useTreeStore(
    (state) => state.createPageForNotebook,
  );
  const select = useTreeStore((state) => state.select);
  const openWorkspace = useWorkspaceStore((state) => state.openWorkspace);

  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [inspectorOpen, setInspectorOpen] = useState(true);
  const [focusMode, setFocusMode] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [trashOpen, setTrashOpen] = useState(false);
  const [pageReloadToken, setPageReloadToken] = useState(0);
  const pageFlushRef = useRef<(() => Promise<boolean>) | null>(null);
  const pageInsertMindmapRef = useRef<(() => Promise<void>) | null>(null);
  const pageInsertDrawRef = useRef<(() => Promise<void>) | null>(null);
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
          expandedPaths: expandedKey.length > 0 ? expandedKey.split("\n") : [],
          selectedPath: selectedPath ?? "",
          lastOpenPage: currentPagePath ?? "",
          sidebarWidth,
          inspectorWidth,
        })
        .catch((error) => notifyError("保存界面状态失败", error));
    }, 450);
    return () => window.clearTimeout(timer);
  }, [
    currentPagePath,
    appearance,
    expandedKey,
    inspectorWidth,
    selectedPath,
    sidebarWidth,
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
  const activeNotebookName = activeLocation.notebook?.name ?? null;
  const activeSectionName = activeLocation.section?.name ?? null;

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
    if (focusMode) {
      setFocusMode(false);
      setSidebarOpen(true);
      return;
    }
    setSidebarOpen((value) => !value);
  }, [focusMode]);

  const openPalette = useCallback(() => {
    setSettingsOpen(false);
    setSearchOpen(false);
    setPaletteOpen(true);
  }, []);

  const openSearch = useCallback(() => {
    setSettingsOpen(false);
    setPaletteOpen(false);
    setTrashOpen(false);
    setSearchOpen(true);
  }, []);

  const openSettings = useCallback(() => {
    setPaletteOpen(false);
    setSearchOpen(false);
    setSettingsOpen(true);
  }, []);

  const closeOverlays = useCallback(() => {
    setPaletteOpen(false);
    setSearchOpen(false);
    setSettingsOpen(false);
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

  const handleBeforeRestore = useCallback(async (): Promise<boolean> => {
    const flush = pageFlushRef.current;
    return flush ? await flush() : true;
  }, []);

  useGlobalShortcuts({
    onNewPage: handleNewPage,
    onToggleSidebar: toggleSidebar,
    onOpenSearch: openSearch,
    onOpenPalette: openPalette,
    onCloseOverlay: closeOverlays,
  });

  const showSidebar = sidebarOpen && !focusMode;
  const showInspector = inspectorOpen && !focusMode;

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-app text-primary">
      <TopBar
        notebookName={activeNotebookName}
        sectionName={activeSectionName}
        pageTitle={page?.title ?? null}
        canInsertMindmap={Boolean(page)}
        onInsertMindmap={handleInsertMindmap}
        canInsertDraw={Boolean(page)}
        onInsertDraw={handleInsertDraw}
        focusMode={focusMode}
        onToggleFocus={() => setFocusMode((value) => !value)}
        inspectorOpen={showInspector}
        onToggleInspector={handleToggleInspector}
        onOpenSettings={openSettings}
        formatState={formatState}
        onFormatCommand={handleFormatCommand}
      />

      <div className="flex min-h-0 flex-1">
        <div
          aria-hidden={!showSidebar}
          className={
            "flex h-full shrink-0 overflow-hidden transition-[width,opacity] duration-150 ease-out " +
            (showSidebar ? "opacity-100" : "pointer-events-none opacity-0")
          }
          style={{ width: showSidebar ? sidebarWidth + 6 : 0 }}
        >
          <div className="flex h-full" style={{ width: sidebarWidth + 6 }}>
            <Sidebar
              workspaceName={workspace.name}
              width={sidebarWidth}
              onOpenSearch={openSearch}
              onOpenPalette={openPalette}
              onOpenSettings={openSettings}
              onOpenTrash={() => setTrashOpen(true)}
            />
            <ResizeHandle
              label={t("layout.sidebarResize")}
              edge="left"
              width={sidebarWidth}
              onChange={setSidebarWidth}
            />
          </div>
        </div>

        <main className="min-w-0 flex-1 overflow-y-auto">
          <PageView
            page={page}
            notebookName={notebookName}
            sectionName={sectionName}
            focusToken={focusTitleToken}
            reloadToken={pageReloadToken}
            registerFlush={registerPageFlush}
            registerInsertMindmap={registerPageInsertMindmap}
            registerInsertDraw={registerPageInsertDraw}
            registerFormat={registerPageFormat}
            registerOutlineJump={registerOutlineJump}
            revealRequest={revealRequest}
            onOutlineChange={handleOutlineChange}
            onActiveHeadingChange={handleActiveHeadingChange}
            onFormatStateChange={handleFormatStateChange}
            onRename={renamePageTitle}
        {focusMode ? null : (
          <NotebookRail
            workspaceName={workspace.name}
            onOpenSearch={openSearch}
            onOpenPalette={openPalette}
            onOpenSettings={openSettings}
            onOpenTrash={() => setTrashOpen(true)}
          />
        )}

        <div className="flex min-w-0 flex-1 flex-col">
          {focusMode ? null : <SectionTabs />}

          <div className="flex min-h-0 flex-1">
            <div
              aria-hidden={!showSidebar}
              className={
                "flex h-full shrink-0 overflow-hidden border-r border-line bg-surface transition-[width,opacity] duration-150 ease-out " +
                (showSidebar
                  ? "opacity-100"
                  : "pointer-events-none border-transparent opacity-0")
              }
              style={{ width: showSidebar ? sidebarWidth + 6 : 0 }}
            >
              <div className="flex h-full" style={{ width: sidebarWidth + 6 }}>
                {showSidebar ? (
                  <>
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

            <main className="min-w-0 flex-1 overflow-y-auto">
              <PageView
                page={page}
                notebookName={pageNotebookName}
                sectionName={pageSectionName}
                focusToken={focusTitleToken}
                reloadToken={pageReloadToken}
                registerFlush={registerPageFlush}
                registerInsertMindmap={registerPageInsertMindmap}
                registerInsertDraw={registerPageInsertDraw}
                registerOutlineJump={registerOutlineJump}
                revealRequest={revealRequest}
                onOutlineChange={handleOutlineChange}
                onActiveHeadingChange={handleActiveHeadingChange}
                onRename={renamePageTitle}
              />
            </main>

            <div
              aria-hidden={!showInspector}
              className={
                "flex h-full shrink-0 overflow-hidden transition-[width,opacity] duration-150 ease-out " +
                (showInspector
                  ? "opacity-100"
                  : "pointer-events-none opacity-0")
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
      <TrashDialog
        open={trashOpen}
        onClose={() => setTrashOpen(false)}
        onRestored={handlePageRestored}
      />
      <Toaster />
    </div>
  );
}
