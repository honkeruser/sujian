import { useState, type MouseEvent } from "react";
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  BookOpen,
  FileText,
  Pencil,
  Plus,
  Trash2,
} from "lucide-react";
import { Button } from "../../components/Button";
import { ConfirmDialog } from "../../components/ConfirmDialog";
import {
  ContextMenu,
  ContextMenuItem,
  ContextMenuSeparator,
} from "../../components/ContextMenu";
import { PromptDialog } from "../../components/PromptDialog";
import { cn } from "../../lib/format";
import type { SectionNode } from "../../lib/storage";
import { t } from "../../locales/zh-CN";
import { useTreeStore } from "../../stores/tree-store";
import { resolveActiveLocation, sectionColor } from "./navigation-model";

type SectionDialog =
  | { mode: "create" }
  | { mode: "rename"; section: SectionNode }
  | null;

export function SectionTabs() {
  const notebooks = useTreeStore((state) => state.notebooks);
  const status = useTreeStore((state) => state.status);
  const activeNotebookPath = useTreeStore((state) => state.activeNotebookPath);
  const activeSectionPath = useTreeStore((state) => state.activeSectionPath);
  const selectSection = useTreeStore((state) => state.selectSection);
  const createSection = useTreeStore((state) => state.createSection);
  const createPage = useTreeStore((state) => state.createPage);
  const renameNode = useTreeStore((state) => state.renameNode);
  const deleteNode = useTreeStore((state) => state.deleteNode);
  const moveNode = useTreeStore((state) => state.moveNode);
  const reload = useTreeStore((state) => state.reload);

  const { notebook, section: activeSection } = resolveActiveLocation(
    notebooks,
    activeNotebookPath,
    activeSectionPath,
  );

  const [dialog, setDialog] = useState<SectionDialog>(null);
  const [menu, setMenu] = useState<{
    x: number;
    y: number;
    section: SectionNode;
  } | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<SectionNode | null>(null);

  const dialogSection = dialog?.mode === "rename" ? dialog.section : null;
  const sectionMenuIndex =
    menu && notebook
      ? notebook.sections.findIndex(
          (item) => item.relPath === menu.section.relPath,
        )
      : -1;
  const sectionMenuCount = notebook?.sections.length ?? 0;

  function openMenu(event: MouseEvent<HTMLButtonElement>, target: SectionNode) {
    event.preventDefault();
    event.stopPropagation();
    selectSection(target.relPath);
    setMenu({
      x: Math.min(event.clientX, window.innerWidth - 220),
      y: Math.min(event.clientY, window.innerHeight - 240),
      section: target,
    });
  }

  return (
    <div className="flex h-11 shrink-0 items-center gap-2 border-b border-line bg-surface-2 px-3">
      {status === "loading" || status === "idle" ? (
        <span className="text-xs text-tertiary">{t("tree.loading")}</span>
      ) : null}

      {status === "error" ? (
        <>
          <span className="text-xs text-tertiary">{t("tree.loadFailed")}</span>
          <Button size="sm" variant="ghost" onClick={() => void reload()}>
            {t("tree.retry")}
          </Button>
        </>
      ) : null}

      {status === "ready" && !notebook ? (
        <>
          <BookOpen size={14} className="text-tertiary" aria-hidden="true" />
          <span className="text-xs text-secondary">{t("tree.emptyNotebooks")}</span>
          <span className="text-[11px] text-tertiary">
            {t("nav.emptyNotebooksHint")}
          </span>
        </>
      ) : null}

      {status === "ready" && notebook ? (
        <>
          <div className="flex shrink-0 items-center gap-1.5 text-[11px] text-tertiary">
            <BookOpen size={14} aria-hidden="true" />
            <span className="max-w-[120px] truncate">{notebook.name}</span>
          </div>
          <div className="h-4 w-px shrink-0 bg-line" aria-hidden="true" />

          <div
            role="tablist"
            aria-label={t("nav.sections")}
            className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto py-1"
          >
            {notebook.sections.length === 0 ? (
              <span className="px-1 text-xs text-tertiary">
                {t("tree.emptySections")}
              </span>
            ) : null}

            {notebook.sections.map((item) => {
              const active = item.relPath === activeSection?.relPath;
              return (
                <button
                  key={item.relPath}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  title={item.name}
                  onClick={() => selectSection(item.relPath)}
                  onDoubleClick={() => setDialog({ mode: "rename", section: item })}
                  onContextMenu={(event) => openMenu(event, item)}
                  className={cn(
                    "relative flex h-8 shrink-0 items-center gap-2 rounded-md border px-3 text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-seal/40",
                    active
                      ? "border-line bg-surface font-medium text-primary shadow-sm"
                      : "border-transparent text-secondary hover:bg-subtle hover:text-primary",
                  )}
                >
                  <span
                    aria-hidden="true"
                    className="h-1.5 w-1.5 shrink-0 rounded-full"
                    style={{ backgroundColor: sectionColor(item.id) }}
                  />
                  <span className="max-w-[150px] truncate">{item.name}</span>
                  {item.broken ? (
                    <AlertTriangle
                      size={12}
                      aria-label={t("tree.broken")}
                      className="shrink-0 text-seal"
                    />
                  ) : null}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => setDialog({ mode: "create" })}
            title={t("tree.newSection")}
            className="flex h-8 shrink-0 items-center gap-1 rounded-md px-2 text-xs text-tertiary transition-colors hover:bg-subtle hover:text-primary"
          >
            <Plus size={15} aria-hidden="true" />
            <span>{t("tree.newSection")}</span>
          </button>
        </>
      ) : null}

      <ContextMenu
        open={menu !== null}
        position={menu ? { x: menu.x, y: menu.y } : null}
        label={menu?.section.name ?? t("nav.sections")}
        onClose={() => setMenu(null)}
      >
        {menu ? (
          <>
            <ContextMenuItem
              icon={<FileText size={16} aria-hidden="true" />}
              label={t("tree.newPage")}
              onClick={() => {
                const target = menu.section;
                setMenu(null);
                void createPage(target.relPath);
              }}
            />
            <ContextMenuItem
              icon={<Pencil size={16} aria-hidden="true" />}
              label={t("tree.rename")}
              onClick={() => {
                const target = menu.section;
                setMenu(null);
                setDialog({ mode: "rename", section: target });
              }}
            />
            <ContextMenuSeparator />
            <ContextMenuItem
              icon={<ArrowUp size={16} aria-hidden="true" />}
              label={t("common.moveUp")}
              disabled={sectionMenuIndex <= 0}
              onClick={() => {
                const target = menu.section;
                setMenu(null);
                if (notebook && sectionMenuIndex > 0) {
                  void moveNode(
                    target.relPath,
                    "section",
                    notebook.relPath,
                    sectionMenuIndex - 1,
                  );
                }
              }}
            />
            <ContextMenuItem
              icon={<ArrowDown size={16} aria-hidden="true" />}
              label={t("common.moveDown")}
              disabled={
                sectionMenuIndex < 0 || sectionMenuIndex >= sectionMenuCount - 1
              }
              onClick={() => {
                const target = menu.section;
                setMenu(null);
                if (
                  notebook &&
                  sectionMenuIndex >= 0 &&
                  sectionMenuIndex < sectionMenuCount - 1
                ) {
                  void moveNode(
                    target.relPath,
                    "section",
                    notebook.relPath,
                    sectionMenuIndex + 1,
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
                const target = menu.section;
                setMenu(null);
                setDeleteTarget(target);
              }}
            />
          </>
        ) : null}
      </ContextMenu>

      <PromptDialog
        open={dialog !== null}
        title={dialogSection ? t("nav.renameSectionTitle") : t("nav.createSectionTitle")}
        description={
          dialogSection || !notebook
            ? undefined
            : t("nav.createSectionDesc").replace("{name}", notebook.name)
        }
        label={t("nav.sectionName")}
        initialValue={dialogSection?.name ?? ""}
        placeholder={t("nav.sectionPlaceholder")}
        confirmLabel={dialogSection ? t("common.rename") : t("common.create")}
        onClose={() => setDialog(null)}
        onConfirm={(value) => {
          const current = dialog;
          setDialog(null);
          if (!current) {
            return;
          }
          if (current.mode === "create") {
            if (notebook) {
              void createSection(notebook.relPath, value);
            }
          } else {
            void renameNode(current.section.relPath, "section", value);
          }
        }}
      />

      <ConfirmDialog
        open={deleteTarget !== null}
        title={t("nav.deleteSectionTitle").replace(
          "{name}",
          deleteTarget?.name ?? "",
        )}
        description={t("nav.deleteSectionDesc")}
        confirmLabel={t("nav.deleteConfirm")}
        onClose={() => setDeleteTarget(null)}
        onConfirm={() => {
          const target = deleteTarget;
          setDeleteTarget(null);
          if (target) {
            void deleteNode({
              relPath: target.relPath,
              kind: "section",
              name: target.name,
            });
          }
        }}
      />
    </div>
  );
}
