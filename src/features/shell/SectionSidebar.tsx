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

export function SectionSidebar() {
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
    <aside
      aria-label={t("nav.sections")}
      className="flex h-full w-52 shrink-0 flex-col border-r border-line bg-surface-2"
    >
      <div className="flex h-11 shrink-0 items-center justify-between border-b border-line px-3">
        <span className="text-[11px] font-medium uppercase tracking-wide text-tertiary">
          {t("nav.sections")}
        </span>
        <button
          type="button"
          title={t("tree.newSection")}
          aria-label={t("tree.newSection")}
          disabled={!notebook || status !== "ready"}
          onClick={() => setDialog({ mode: "create" })}
          className="flex h-6 w-6 items-center justify-center rounded text-tertiary transition-colors hover:bg-subtle hover:text-primary disabled:cursor-not-allowed disabled:opacity-40"
        >
          <Plus size={15} aria-hidden="true" />
        </button>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto p-2">
        {status === "loading" || status === "idle" ? (
          <p className="px-2 py-3 text-[11px] text-tertiary">{t("tree.loading")}</p>
        ) : null}

        {status === "error" ? (
          <div className="flex flex-col items-center px-2 py-4 text-center">
            <p className="text-[11px] leading-5 text-tertiary">
              {t("tree.loadFailed")}
            </p>
            <button
              type="button"
              onClick={() => void reload()}
              className="mt-2 rounded-md border border-line px-2 py-1 text-[11px] text-secondary hover:bg-subtle hover:text-primary"
            >
              {t("tree.retry")}
            </button>
          </div>
        ) : null}

        {status === "ready" && !notebook ? (
          <div className="flex flex-col items-center px-2 py-6 text-center">
            <BookOpen size={20} className="text-tertiary" aria-hidden="true" />
            <p className="mt-2 text-[11px] leading-5 text-tertiary">
              {t("tree.emptyNotebooks")}
            </p>
          </div>
        ) : null}

        {status === "ready" && notebook ? (
          <>
            {notebook.sections.length === 0 ? (
              <p className="px-2 py-3 text-center text-[11px] leading-5 text-tertiary">
                {t("tree.emptySections")}
              </p>
            ) : null}

            {notebook.sections.map((item) => {
              const active = item.relPath === activeSection?.relPath;
              return (
                <button
                  key={item.relPath}
                  type="button"
                  aria-current={active ? "true" : undefined}
                  title={item.name}
                  onClick={() => selectSection(item.relPath)}
                  onDoubleClick={() =>
                    setDialog({ mode: "rename", section: item })
                  }
                  onContextMenu={(event) => openMenu(event, item)}
                  className={cn(
                    "relative mb-0.5 flex h-9 w-full items-center gap-2 rounded-lg border px-2.5 text-left text-[13px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-seal/40",
                    active
                      ? "border-seal/30 bg-surface text-primary shadow-sm"
                      : "border-transparent text-secondary hover:bg-subtle hover:text-primary",
                  )}
                >
                  {active ? (
                    <span
                      aria-hidden="true"
                      className="absolute left-0 top-1/2 h-4 w-0.5 -translate-y-1/2 rounded-full bg-seal"
                    />
                  ) : null}
                  <span
                    aria-hidden="true"
                    className="h-1.5 w-1.5 shrink-0 rounded-full"
                    style={{ backgroundColor: sectionColor(item.id) }}
                  />
                  <span className="min-w-0 flex-1 truncate">{item.name}</span>
                  {item.broken ? (
                    <AlertTriangle
                      size={12}
                      aria-label={t("tree.broken")}
                      className="shrink-0 text-seal"
                    />
                  ) : null}
                  <span className="shrink-0 text-[10px] text-tertiary">
                    {item.pages.length}
                  </span>
                </button>
              );
            })}

            <button
              type="button"
              onClick={() => setDialog({ mode: "create" })}
              className="mt-1 flex h-9 w-full items-center gap-2 rounded-lg border border-dashed border-line px-2.5 text-left text-xs text-tertiary transition-colors hover:border-seal/40 hover:bg-subtle hover:text-primary"
            >
              <Plus size={15} aria-hidden="true" />
              <span>{t("tree.newSection")}</span>
            </button>
          </>
        ) : null}
      </div>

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
        title={
          dialogSection
            ? t("nav.renameSectionTitle")
            : t("nav.createSectionTitle")
        }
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
    </aside>
  );
}

