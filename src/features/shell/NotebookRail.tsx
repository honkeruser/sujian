import { useState, type MouseEvent, type ReactNode } from "react";
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Files,
  FolderPlus,
  Pencil,
  Plus,
  Search,
  Settings,
  Trash2,
} from "lucide-react";
import { BrandMark } from "../../components/BrandMark";
import { ConfirmDialog } from "../../components/ConfirmDialog";
import {
  ContextMenu,
  ContextMenuItem,
  ContextMenuSeparator,
} from "../../components/ContextMenu";
import { PromptDialog } from "../../components/PromptDialog";
import { cn } from "../../lib/format";
import type { NotebookNode } from "../../lib/storage";
import { t } from "../../locales/zh-CN";
import { useTreeStore } from "../../stores/tree-store";
import { notebookGlyph } from "./navigation-model";

interface NotebookRailProps {
  workspaceName: string;
  onOpenSearch: () => void;
  onOpenPalette: () => void;
  onOpenSettings: () => void;
  onOpenTrash: () => void;
}

type NotebookDialog =
  | { mode: "create" }
  | { mode: "rename"; notebook: NotebookNode }
  | null;

interface RailActionProps {
  label: string;
  shortcut?: string;
  icon: ReactNode;
  onClick: () => void;
}

function RailAction({ label, shortcut, icon, onClick }: RailActionProps) {
  const title = shortcut ? label + "（" + shortcut + "）" : label;
  return (
    <button
      type="button"
      onClick={onClick}
      title={title}
      aria-label={title}
      className="flex h-9 w-9 items-center justify-center rounded-lg text-tertiary transition-colors hover:bg-subtle hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-seal/40"
    >
      {icon}
    </button>
  );
}

export function NotebookRail({
  workspaceName,
  onOpenSearch,
  onOpenPalette,
  onOpenSettings,
  onOpenTrash,
}: NotebookRailProps) {
  const notebooks = useTreeStore((state) => state.notebooks);
  const status = useTreeStore((state) => state.status);
  const activeNotebookPath = useTreeStore((state) => state.activeNotebookPath);
  const selectNotebook = useTreeStore((state) => state.selectNotebook);
  const createNotebook = useTreeStore((state) => state.createNotebook);
  const createSection = useTreeStore((state) => state.createSection);
  const createPageForNotebook = useTreeStore((state) => state.createPageForNotebook);
  const renameNode = useTreeStore((state) => state.renameNode);
  const deleteNode = useTreeStore((state) => state.deleteNode);
  const moveNode = useTreeStore((state) => state.moveNode);

  const [dialog, setDialog] = useState<NotebookDialog>(null);
  const [sectionTarget, setSectionTarget] = useState<NotebookNode | null>(null);
  const [menu, setMenu] = useState<{
    x: number;
    y: number;
    notebook: NotebookNode;
  } | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<NotebookNode | null>(null);

  const dialogNotebook = dialog?.mode === "rename" ? dialog.notebook : null;
  const busy = status === "loading";
  const menuIndex = menu
    ? notebooks.findIndex((item) => item.relPath === menu.notebook.relPath)
    : -1;

  function openMenu(event: MouseEvent<HTMLButtonElement>, notebook: NotebookNode) {
    event.preventDefault();
    event.stopPropagation();
    selectNotebook(notebook.relPath);
    setMenu({
      x: Math.min(event.clientX, window.innerWidth - 220),
      y: Math.min(event.clientY, window.innerHeight - 280),
      notebook,
    });
  }

  return (
    <aside
      aria-label={t("nav.notebooks")}
      className="flex h-full w-16 shrink-0 flex-col items-center border-r border-line bg-surface-2 py-2.5"
    >
      <div title={workspaceName} className="mb-2 shrink-0">
        <BrandMark size="sm" />
      </div>

      <div className="flex min-h-0 flex-1 flex-col items-center gap-1 overflow-y-auto px-1 pb-2">
        {notebooks.map((notebook) => {
          const active = notebook.relPath === activeNotebookPath;
          const pageCount = notebook.sections.reduce(
            (total, section) => total + section.pages.length,
            0,
          );
          const label = t("nav.notebookWithPages")
            .replace("{name}", notebook.name)
            .replace("{count}", String(pageCount));
          return (
            <button
              key={notebook.relPath}
              type="button"
              title={label}
              aria-label={label}
              aria-current={active ? "true" : undefined}
              onClick={() => selectNotebook(notebook.relPath)}
              onDoubleClick={() => setDialog({ mode: "rename", notebook })}
              onContextMenu={(event) => openMenu(event, notebook)}
              className={cn(
                "relative flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border text-[17px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-seal/40",
                active
                  ? "border-seal/40 bg-surface text-primary shadow-sm"
                  : "border-transparent text-secondary hover:border-line hover:bg-subtle hover:text-primary",
              )}
            >
              {active ? (
                <span
                  aria-hidden="true"
                  className="absolute left-0.5 h-5 w-0.5 rounded-full bg-seal"
                />
              ) : null}
              <span className="max-w-full select-none truncate">
                {notebookGlyph(notebook)}
              </span>
              {notebook.broken ? (
                <AlertTriangle
                  size={11}
                  aria-label={t("tree.broken")}
                  className="absolute right-1 top-1 text-seal"
                />
              ) : null}
              {pageCount > 0 ? (
                <span
                  aria-hidden="true"
                  className="absolute -bottom-0.5 -right-0.5 min-w-4 rounded-full border border-line bg-surface px-1 text-[9px] font-normal leading-4 text-tertiary"
                >
                  {pageCount > 99 ? "99+" : pageCount}
                </span>
              ) : null}
            </button>
          );
        })}

        <button
          type="button"
          title={t("nav.newNotebook")}
          aria-label={t("nav.newNotebook")}
          disabled={busy}
          onClick={() => setDialog({ mode: "create" })}
          className="mt-0.5 flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-dashed border-line text-tertiary transition-colors hover:border-seal/40 hover:bg-subtle hover:text-primary disabled:cursor-not-allowed disabled:opacity-40"
        >
          <Plus size={18} aria-hidden="true" />
        </button>
      </div>

      <div className="flex shrink-0 flex-col items-center gap-0.5 border-t border-line pt-2">
        <RailAction
          label={t("layout.search")}
          shortcut="Ctrl Shift F"
          icon={<Search size={17} aria-hidden="true" />}
          onClick={onOpenSearch}
        />
        <RailAction
          label={t("layout.quickSwitch")}
          shortcut="Ctrl K"
          icon={<Files size={17} aria-hidden="true" />}
          onClick={onOpenPalette}
        />
        <RailAction
          label={t("trash.title")}
          icon={<Trash2 size={17} aria-hidden="true" />}
          onClick={onOpenTrash}
        />
        <RailAction
          label={t("layout.settings")}
          icon={<Settings size={17} aria-hidden="true" />}
          onClick={onOpenSettings}
        />
      </div>

      <ContextMenu
        open={menu !== null}
        position={menu ? { x: menu.x, y: menu.y } : null}
        label={menu?.notebook.name ?? t("nav.notebooks")}
        onClose={() => setMenu(null)}
      >
        {menu ? (
          <>
            <ContextMenuItem
              icon={<FolderPlus size={16} aria-hidden="true" />}
              label={t("tree.newSection")}
              onClick={() => {
                const notebook = menu.notebook;
                setMenu(null);
                setSectionTarget(notebook);
              }}
            />
            <ContextMenuItem
              icon={<Plus size={16} aria-hidden="true" />}
              label={t("tree.newPage")}
              onClick={() => {
                const notebook = menu.notebook;
                setMenu(null);
                void createPageForNotebook(notebook.relPath);
              }}
            />
            <ContextMenuItem
              icon={<Pencil size={16} aria-hidden="true" />}
              label={t("tree.rename")}
              onClick={() => {
                const notebook = menu.notebook;
                setMenu(null);
                setDialog({ mode: "rename", notebook });
              }}
            />
            <ContextMenuSeparator />
            <ContextMenuItem
              icon={<ArrowUp size={16} aria-hidden="true" />}
              label={t("common.moveUp")}
              disabled={menuIndex <= 0}
              onClick={() => {
                const notebook = menu.notebook;
                setMenu(null);
                if (menuIndex > 0) {
                  void moveNode(
                    notebook.relPath,
                    "notebook",
                    null,
                    menuIndex - 1,
                  );
                }
              }}
            />
            <ContextMenuItem
              icon={<ArrowDown size={16} aria-hidden="true" />}
              label={t("common.moveDown")}
              disabled={menuIndex < 0 || menuIndex >= notebooks.length - 1}
              onClick={() => {
                const notebook = menu.notebook;
                setMenu(null);
                if (menuIndex >= 0 && menuIndex < notebooks.length - 1) {
                  void moveNode(
                    notebook.relPath,
                    "notebook",
                    null,
                    menuIndex + 1,
                  );
                }
              }}
            />
            <ContextMenuSeparator />
            <ContextMenuItem
              icon={<Trash2 size={16} aria-hidden="true" />}
              label={t("tree.delete")}
              danger
              onClick={() => {
                const notebook = menu.notebook;
                setMenu(null);
                setDeleteTarget(notebook);
              }}
            />
          </>
        ) : null}
      </ContextMenu>

      <PromptDialog
        open={dialog !== null}
        title={dialogNotebook ? t("nav.renameNotebookTitle") : t("nav.createNotebookTitle")}
        description={dialogNotebook ? undefined : t("nav.createNotebookDesc")}
        label={t("nav.notebookName")}
        initialValue={dialogNotebook?.name ?? ""}
        placeholder={t("nav.notebookPlaceholder")}
        confirmLabel={dialogNotebook ? t("common.rename") : t("common.create")}
        onClose={() => setDialog(null)}
        onConfirm={(value) => {
          const current = dialog;
          setDialog(null);
          if (!current) {
            return;
          }
          if (current.mode === "create") {
            void createNotebook(value);
          } else {
            void renameNode(current.notebook.relPath, "notebook", value);
          }
        }}
      />

      <PromptDialog
        open={sectionTarget !== null}
        title={t("nav.createSectionTitle")}
        description={
          sectionTarget
            ? t("nav.createSectionDesc").replace("{name}", sectionTarget.name)
            : undefined
        }
        label={t("nav.sectionName")}
        initialValue=""
        placeholder={t("nav.sectionPlaceholder")}
        confirmLabel={t("common.create")}
        onClose={() => setSectionTarget(null)}
        onConfirm={(value) => {
          const notebook = sectionTarget;
          setSectionTarget(null);
          if (notebook) {
            void createSection(notebook.relPath, value);
          }
        }}
      />

      <ConfirmDialog
        open={deleteTarget !== null}
        title={t("nav.deleteNotebookTitle").replace(
          "{name}",
          deleteTarget?.name ?? "",
        )}
        description={t("nav.deleteNotebookDesc")}
        confirmLabel={t("nav.deleteConfirm")}
        onClose={() => setDeleteTarget(null)}
        onConfirm={() => {
          const notebook = deleteTarget;
          setDeleteTarget(null);
          if (notebook) {
            void deleteNode({
              relPath: notebook.relPath,
              kind: "notebook",
              name: notebook.name,
            });
          }
        }}
      />
    </aside>
  );
}
