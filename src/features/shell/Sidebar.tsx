import { useEffect, useRef, useState } from "react";
import {
  FileText,
  Files,
  FolderPlus,
  Plus,
  Search,
  Settings,
  Trash2,
} from "lucide-react";
import { cn } from "../../lib/format";
import { t } from "../../locales/zh-CN";
import { useTreeStore } from "../../stores/tree-store";
import { findCursor } from "../tree/tree-model";
import { TreeView } from "../tree/TreeView";

interface SidebarProps {
  workspaceName: string;
  width: number;
  onOpenSearch: () => void;
  onOpenPalette: () => void;
  onOpenSettings: () => void;
  onOpenTrash: () => void;
}

export function Sidebar({
  workspaceName,
  width,
  onOpenSearch,
  onOpenPalette,
  onOpenSettings,
  onOpenTrash,
}: SidebarProps) {
  const notebooks = useTreeStore((state) => state.notebooks);
  const selectedPath = useTreeStore((state) => state.selectedPath);
  const createNotebook = useTreeStore((state) => state.createNotebook);
  const createSection = useTreeStore((state) => state.createSection);
  const createPage = useTreeStore((state) => state.createPage);
  const createPageForNotebook = useTreeStore((state) => state.createPageForNotebook);

  const [menuOpen, setMenuOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menuOpen) {
      return;
    }
    function onPointerDown(event: PointerEvent) {
      const target = event.target;
      if (target instanceof Node && !rootRef.current?.contains(target)) {
        setMenuOpen(false);
      }
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setMenuOpen(false);
      }
    }
    window.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [menuOpen]);

  const cursor = selectedPath ? findCursor(notebooks, selectedPath) : null;
  const targetNotebook = cursor?.notebook ?? notebooks[0] ?? null;
  const targetSection = cursor?.section ?? targetNotebook?.sections[0] ?? null;

  function closeMenu() {
    setMenuOpen(false);
  }

  return (
    <aside
      aria-label={t("tree.notebooks")}
      style={{ width }}
      className="flex h-full shrink-0 flex-col border-r border-line bg-surface"
    >
      <div ref={rootRef} className="relative border-b border-line">
        <div className="flex h-14 items-center gap-2 px-3">
          <div
            aria-hidden="true"
            className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-accent font-serif text-sm text-on-accent"
          >
            {t("app.mark")}
          </div>
          <div className="min-w-0 flex-1">
            <p className="truncate text-[13px] font-semibold leading-tight text-primary">
              {workspaceName}
            </p>
            <p className="mt-0.5 text-[10px] leading-tight text-tertiary">
              {t("layout.workspaceHint")}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setMenuOpen((value) => !value)}
            title={t("tree.new")}
            aria-label={t("tree.new")}
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            className={cn(
              "flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-secondary hover:bg-subtle hover:text-primary",
              menuOpen && "bg-selected text-accent",
            )}
          >
            <Plus size={16} aria-hidden="true" />
          </button>
        </div>

        {menuOpen ? (
          <div
            role="menu"
            aria-label={t("tree.new")}
            className="absolute right-2 top-[52px] z-40 w-52 rounded-xl border border-line bg-surface p-1.5 shadow-[var(--shadow-menu)]"
          >
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                closeMenu();
                void createNotebook();
              }}
              className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-xs text-secondary hover:bg-subtle hover:text-primary"
            >
              <FolderPlus size={16} aria-hidden="true" />
              {t("tree.newNotebook")}
            </button>
            <button
              type="button"
              role="menuitem"
              disabled={!targetNotebook}
              onClick={() => {
                closeMenu();
                if (targetNotebook) {
                  void createSection(targetNotebook.relPath);
                }
              }}
              className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-xs text-secondary hover:bg-subtle hover:text-primary disabled:cursor-not-allowed disabled:opacity-40"
            >
              <FolderPlus size={16} aria-hidden="true" />
              {t("tree.newSection")}
            </button>
            <button
              type="button"
              role="menuitem"
              disabled={!targetNotebook}
              onClick={() => {
                closeMenu();
                if (cursor?.section) {
                  void createPage(cursor.section.relPath);
                } else if (targetNotebook) {
                  void createPageForNotebook(targetNotebook.relPath);
                }
              }}
              className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-xs text-secondary hover:bg-subtle hover:text-primary disabled:cursor-not-allowed disabled:opacity-40"
            >
              <FileText size={16} aria-hidden="true" />
              {t("tree.newPage")}
            </button>
            {targetSection ? (
              <p className="px-2.5 pb-1 pt-1 text-[10px] text-tertiary">
                {targetSection.name}
              </p>
            ) : null}
          </div>
        ) : null}
      </div>

      <TreeView />

      <div className="shrink-0 space-y-1 border-t border-line p-2">
        <button
          type="button"
          onClick={onOpenTrash}
          className="flex h-8 w-full items-center gap-2 rounded-md px-2 text-xs text-secondary hover:bg-subtle hover:text-primary"
        >
          <Trash2 size={16} aria-hidden="true" />
          <span>{t("trash.title")}</span>
        </button>
        <button
          type="button"
          onClick={onOpenSearch}
          className="flex h-8 w-full items-center gap-2 rounded-md px-2 text-xs text-secondary hover:bg-subtle hover:text-primary"
        >
          <Search size={16} aria-hidden="true" />
          <span>{t("layout.search")}</span>
          <kbd className="ml-auto rounded border border-line bg-app px-1.5 py-0.5 text-[10px] text-tertiary">
            Ctrl Shift F
          </kbd>
        </button>
        <button
          type="button"
          onClick={onOpenPalette}
          className="flex h-8 w-full items-center gap-2 rounded-md px-2 text-xs text-secondary hover:bg-subtle hover:text-primary"
        >
          <Files size={16} aria-hidden="true" />
          <span>{t("layout.quickSwitch")}</span>
          <kbd className="ml-auto rounded border border-line bg-app px-1.5 py-0.5 text-[10px] text-tertiary">
            Ctrl K
          </kbd>
        </button>
        <button
          type="button"
          onClick={onOpenSettings}
          className="flex h-8 w-full items-center gap-2 rounded-md px-2 text-xs text-secondary hover:bg-subtle hover:text-primary"
        >
          <Settings size={16} aria-hidden="true" />
          <span>{t("layout.settings")}</span>
        </button>
      </div>
    </aside>
  );
}
