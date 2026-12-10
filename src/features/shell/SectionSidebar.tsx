import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type MouseEvent,
} from "react";
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  BookOpen,
  FileText,
  PanelLeftClose,
  PanelLeftOpen,
  Pencil,
  Pin,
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

const PREVIEW_OPEN_DELAY_MS = 220;
const PREVIEW_CLOSE_DELAY_MS = 180;

type SectionDialog =
  | { mode: "create" }
  | { mode: "rename"; section: SectionNode }
  | null;

interface SectionSidebarProps {
  collapsed: boolean;
  previewOpen: boolean;
  onCollapse: () => void;
  onExpand: () => void;
  onPreviewOpen: () => void;
  onPreviewClose: () => void;
  onSectionSelect?: () => void;
}

export function SectionSidebar({
  collapsed,
  previewOpen,
  onCollapse,
  onExpand,
  onPreviewOpen,
  onPreviewClose,
  onSectionSelect,
}: SectionSidebarProps) {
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

  const openTimerRef = useRef<number | null>(null);
  const closeTimerRef = useRef<number | null>(null);
  const pointerInsideRef = useRef(false);
  const keepOpenRef = useRef(false);

  useEffect(() => {
    keepOpenRef.current =
      menu !== null || dialog !== null || deleteTarget !== null;
  }, [deleteTarget, dialog, menu]);

  const clearOpenTimer = useCallback(() => {
    if (openTimerRef.current !== null) {
      window.clearTimeout(openTimerRef.current);
      openTimerRef.current = null;
    }
  }, []);

  const clearCloseTimer = useCallback(() => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  }, []);

  const schedulePreviewClose = useCallback(() => {
    clearCloseTimer();
    closeTimerRef.current = window.setTimeout(() => {
      closeTimerRef.current = null;
      if (keepOpenRef.current) {
        return;
      }
      onPreviewClose();
    }, PREVIEW_CLOSE_DELAY_MS);
  }, [clearCloseTimer, onPreviewClose]);

  useEffect(
    () => () => {
      clearOpenTimer();
      clearCloseTimer();
    },
    [clearCloseTimer, clearOpenTimer],
  );

  useEffect(() => {
    if (collapsed) {
      return;
    }
    clearOpenTimer();
    clearCloseTimer();
    onPreviewClose();
  }, [clearCloseTimer, clearOpenTimer, collapsed, onPreviewClose]);

  useEffect(() => {
    if (!collapsed || !previewOpen) {
      return;
    }
    if (menu || dialog || deleteTarget || pointerInsideRef.current) {
      return;
    }
    schedulePreviewClose();
  }, [collapsed, deleteTarget, dialog, menu, previewOpen, schedulePreviewClose]);

  function handleMouseEnter() {
    pointerInsideRef.current = true;
    if (!collapsed) {
      return;
    }
    clearCloseTimer();
    clearOpenTimer();
    openTimerRef.current = window.setTimeout(() => {
      openTimerRef.current = null;
      onPreviewOpen();
    }, PREVIEW_OPEN_DELAY_MS);
  }

  function handleMouseLeave() {
    pointerInsideRef.current = false;
    clearOpenTimer();
    if (previewOpen) {
      schedulePreviewClose();
    }
  }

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

  function renderSectionList(showCreate: boolean) {
    return (
      <>
        {status === "loading" || status === "idle" ? (
          <p className="px-2 py-3 text-[11px] text-tertiary">
            {t("tree.loading")}
          </p>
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
                  onClick={() => {
                    selectSection(item.relPath);
                    onSectionSelect?.();
                  }}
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

            {showCreate ? (
              <button
                type="button"
                onClick={() => setDialog({ mode: "create" })}
                className="mt-1 flex h-9 w-full items-center gap-2 rounded-lg border border-dashed border-line px-2.5 text-left text-xs text-tertiary transition-colors hover:border-seal/40 hover:bg-subtle hover:text-primary"
              >
                <Plus size={15} aria-hidden="true" />
                <span>{t("tree.newSection")}</span>
              </button>
            ) : null}
          </>
        ) : null}
      </>
    );
  }

  return (
    <aside
      aria-label={t("nav.sections")}
      onMouseEnter={handleMouseEnter}
      onMouseLeave={handleMouseLeave}
      className="relative z-20 flex h-full shrink-0 flex-col border-r border-line bg-rail transition-[width] duration-[240ms] ease-[cubic-bezier(0.22,0.61,0.36,1)]"
      style={{ width: collapsed ? 44 : 208 }}
    >
      <div
        aria-hidden={collapsed}
        className={cn(
          "absolute inset-0 flex flex-col transition-[opacity,visibility] duration-[130ms] ease-out",
          collapsed ? "invisible opacity-0" : "visible opacity-100",
        )}
      >
        <div className="flex h-11 shrink-0 items-center justify-between border-b border-line px-3">
          <span className="text-[11px] font-medium uppercase tracking-wide text-tertiary">
            {t("nav.sections")}
          </span>
          <div className="flex items-center gap-0.5">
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
            <button
              type="button"
              title={t("nav.collapseSections")}
              aria-label={t("nav.collapseSections")}
              aria-expanded="true"
              onClick={onCollapse}
              className="flex h-6 w-6 items-center justify-center rounded text-tertiary transition-colors hover:bg-subtle hover:text-primary"
            >
              <PanelLeftClose size={15} aria-hidden="true" />
            </button>
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto p-2">
          {renderSectionList(true)}
        </div>
      </div>

      <div
        aria-hidden={!collapsed}
        className={cn(
          "absolute inset-0 flex flex-col items-center transition-[opacity,visibility] duration-[130ms] ease-out",
          collapsed ? "visible opacity-100" : "invisible opacity-0",
        )}
      >
        <div className="flex h-11 shrink-0 items-center justify-center">
          <button
            type="button"
            title={t("nav.expandSections")}
            aria-label={t("nav.expandSections")}
            aria-expanded="false"
            onClick={onExpand}
            className="flex h-7 w-7 items-center justify-center rounded-md text-tertiary transition-colors hover:bg-subtle hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-seal/40"
          >
            <PanelLeftOpen size={15} aria-hidden="true" />
          </button>
        </div>
        <div className="my-0.5 h-px w-5 shrink-0 bg-line" aria-hidden="true" />
        <div className="min-h-0 w-full flex-1 overflow-y-auto px-1 py-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          <div className="flex flex-col items-center gap-0.5">
            {notebook?.sections.map((item) => {
              const active = item.relPath === activeSection?.relPath;
              return (
                <button
                  key={item.relPath}
                  type="button"
                  title={item.name}
                  aria-label={item.name}
                  aria-current={active ? "true" : undefined}
                  onClick={() => {
                    selectSection(item.relPath);
                    onSectionSelect?.();
                  }}
                  className={cn(
                    "group relative flex h-8 w-8 items-center justify-center rounded-lg transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-seal/40",
                    active ? "bg-selected" : "hover:bg-subtle",
                  )}
                >
                  {active ? (
                    <span
                      aria-hidden="true"
                      className="absolute -left-1.5 top-1/2 h-3.5 w-0.5 -translate-y-1/2 rounded-full bg-seal"
                    />
                  ) : null}
                  <span
                    aria-hidden="true"
                    className="h-2 w-2 rounded-full transition-transform group-hover:scale-125"
                    style={{ backgroundColor: sectionColor(item.id) }}
                  />
                </button>
              );
            })}
          </div>
        </div>
        <span
          aria-hidden="true"
          className="mb-2 mt-1 select-none text-[9.5px] tracking-[0.18em] text-tertiary opacity-70"
          style={{ writingMode: "vertical-rl" }}
        >
          {t("nav.sectionRailHint")}
        </span>
      </div>

      <div
        role="group"
        aria-label={t("nav.sectionPreview")}
        aria-hidden={!previewOpen}
        className={cn(
          "absolute bottom-0 left-full top-0 z-40 flex w-[216px] flex-col rounded-r-lg border border-l-0 border-line bg-surface shadow-[var(--shadow-menu)] [transition:opacity_0.16s_ease,transform_0.18s_cubic-bezier(0.22,0.61,0.36,1),visibility_0.16s]",
          previewOpen
            ? "visible translate-x-0 opacity-100"
            : "invisible -translate-x-2 opacity-0",
        )}
      >
        <div className="flex h-11 shrink-0 items-center justify-between rounded-tr-lg border-b border-line bg-surface-2 px-3">
          <span className="text-[11px] font-medium uppercase tracking-wide text-tertiary">
            {t("nav.sections")}
          </span>
          <div className="flex items-center gap-0.5">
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
            <button
              type="button"
              title={t("nav.pinSections")}
              aria-label={t("nav.pinSections")}
              onClick={onExpand}
              className="flex h-6 w-6 items-center justify-center rounded text-tertiary transition-colors hover:bg-subtle hover:text-primary"
            >
              <Pin size={14} aria-hidden="true" />
            </button>
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto p-2">
          {renderSectionList(false)}
        </div>

        <div className="shrink-0 border-t border-line px-3 py-2 text-center text-[10.5px] text-tertiary">
          {t("nav.sectionPreviewHint")}
        </div>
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

