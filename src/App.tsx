import { useCallback, useEffect, useMemo, useState } from "react";
import { useGlobalShortcuts } from "./app/shortcuts";
import { applyTheme, type ThemeMode } from "./app/theme";
import { useWindowSizeMemory } from "./app/use-window-size";
import { CommandPalette } from "./components/CommandPalette";
import { SettingsDialog } from "./components/SettingsDialog";
import {
  INITIAL_PAGE_ID,
  MOCK_NOTEBOOKS,
  collectExpandableIds,
  findPageLocation,
  type MockNotebook,
  type MockPage,
} from "./fixtures/mock-data";
import { Inspector, type InspectorTab } from "./features/shell/Inspector";
import { PageView } from "./features/shell/PageView";
import { Sidebar } from "./features/shell/Sidebar";
import { TopBar } from "./features/shell/TopBar";

export function App() {
  const [notebooks, setNotebooks] = useState<MockNotebook[]>(MOCK_NOTEBOOKS);
  const [currentPageId, setCurrentPageId] = useState(INITIAL_PAGE_ID);
  const [expandedIds, setExpandedIds] = useState<ReadonlySet<string>>(
    () => new Set(collectExpandableIds(MOCK_NOTEBOOKS)),
  );
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [inspectorOpen, setInspectorOpen] = useState(true);
  const [focusMode, setFocusMode] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [theme, setTheme] = useState<ThemeMode>("system");
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>("outline");

  useWindowSizeMemory();

  useEffect(() => {
    applyTheme(theme);
  }, [theme]);

  const location = useMemo(
    () => findPageLocation(notebooks, currentPageId),
    [currentPageId, notebooks],
  );

  const toggleExpanded = useCallback((id: string) => {
    setExpandedIds((current) => {
      const next = new Set(current);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  }, []);

  const handleSelectPage = useCallback((pageId: string) => {
    setCurrentPageId(pageId);
  }, []);

  const handleNewPage = useCallback(() => {
    const target = findPageLocation(notebooks, currentPageId);
    const notebook = target?.notebook ?? notebooks[0];
    const section = target?.section ?? notebook?.sections[0];
    if (!notebook || !section) {
      return;
    }

    const now = new Date().toISOString();
    const newPage: MockPage = {
      id: "page-new-" + Date.now().toString(36),
      title: "",
      createdAt: now,
      updatedAt: now,
      tags: [],
      wordCount: 0,
      outline: [],
    };

    setNotebooks((current) =>
      current.map((item) =>
        item.id === notebook.id
          ? {
              ...item,
              sections: item.sections.map((candidate) =>
                candidate.id === section.id
                  ? { ...candidate, pages: [...candidate.pages, newPage] }
                  : candidate,
              ),
            }
          : item,
      ),
    );
    setExpandedIds((current) => new Set([...current, notebook.id, section.id]));
    setCurrentPageId(newPage.id);
  }, [currentPageId, notebooks]);

  const handleTitleChange = useCallback(
    (title: string) => {
      const now = new Date().toISOString();
      setNotebooks((current) =>
        current.map((notebook) => ({
          ...notebook,
          sections: notebook.sections.map((section) => ({
            ...section,
            pages: section.pages.map((page) =>
              page.id === currentPageId
                ? { ...page, title, updatedAt: now }
                : page,
            ),
          })),
        })),
      );
    },
    [currentPageId],
  );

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
    setPaletteOpen(true);
  }, []);

  const openSettings = useCallback(() => {
    setPaletteOpen(false);
    setSettingsOpen(true);
  }, []);

  const closeOverlays = useCallback(() => {
    setPaletteOpen(false);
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

  useGlobalShortcuts({
    onToggleSidebar: toggleSidebar,
    onOpenPalette: openPalette,
    onCloseOverlay: closeOverlays,
  });

  const showSidebar = sidebarOpen && !focusMode;
  const showInspector = inspectorOpen && !focusMode;

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-app text-primary">
      <TopBar
        location={location}
        focusMode={focusMode}
        onToggleFocus={() => setFocusMode((value) => !value)}
        theme={theme}
        onThemeChange={setTheme}
        inspectorOpen={showInspector}
        onToggleInspector={handleToggleInspector}
        onOpenSettings={openSettings}
      />

      <div className="flex min-h-0 flex-1">
        {showSidebar ? (
          <Sidebar
            notebooks={notebooks}
            currentPageId={currentPageId}
            expandedIds={expandedIds}
            onToggleExpanded={toggleExpanded}
            onSelectPage={handleSelectPage}
            onNewPage={handleNewPage}
            onOpenPalette={openPalette}
            onOpenSettings={openSettings}
          />
        ) : null}

        <main className="min-w-0 flex-1 overflow-y-auto">
          <PageView location={location} onTitleChange={handleTitleChange} />
        </main>

        {showInspector ? (
          <Inspector
            location={location}
            tab={inspectorTab}
            onTabChange={setInspectorTab}
            onClose={() => setInspectorOpen(false)}
          />
        ) : null}
      </div>

      <CommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
      />
      <SettingsDialog
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        theme={theme}
        onThemeChange={setTheme}
      />
    </div>
  );
}
