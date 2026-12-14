import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type MouseEvent,
  type KeyboardEvent,
} from "react";
import {
  DndContext,
  DragOverlay,
  PointerSensor,
  pointerWithin,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Copy,
  Download,
  FileCode2,
  FileImage,
  FileText,
  ImageDown,
  Loader2,
  MoreHorizontal,
  Pencil,
  Plus,
  Printer,
  Search,
  Trash2,
  Upload,
  X,
  ArrowRightLeft,
} from "lucide-react";
import { open } from "@tauri-apps/plugin-dialog";
import { Button } from "../../components/Button";
import { ConfirmDialog } from "../../components/ConfirmDialog";
import {
  ContextMenu,
  ContextMenuItem,
  ContextMenuSeparator,
} from "../../components/ContextMenu";
import { Dialog } from "../../components/Dialog";
import { EmptyStateIllustration } from "../../components/EmptyStateIllustration";
import { flushRegisteredChanges } from "../../lib/app-lifecycle";
import { cn } from "../../lib/format";
import * as storage from "../../lib/storage";
import type { PageNode } from "../../lib/storage";
import { t } from "../../locales/zh-CN";
import { useAppearanceStore } from "../../stores/appearance-store";
import { useTreeStore } from "../../stores/tree-store";
import { notifyError, notifyInfo, notifySuccess, useToastStore } from "../../stores/toast-store";
import { useWorkspaceStore } from "../../stores/workspace-store";
import { exportPageAsHtml, printPageAsPdf } from "../export/page-export";
import {
  ImageExportError,
  exportPageAsPng,
  printPageAsPdfWithInk,
} from "../export/image-export";
import {
  PagedPdfCancelledError,
  PagedPdfError,
  printPageAsPagedPdf,
} from "../export/paged-export";
import { displayTitle, formatTreeTime } from "../tree/tree-model";
import { resolveActiveLocation, sectionColor } from "./navigation-model";

async function writeClipboard(text: string): Promise<void> {
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return;
    } catch {
      // Fall through to the selection-based copy path.
    }
  }
  const area = document.createElement("textarea");
  area.value = text;
  area.setAttribute("readonly", "");
  area.style.position = "fixed";
  area.style.opacity = "0";
  document.body.appendChild(area);
  area.select();
  const copied = document.execCommand("copy");
  document.body.removeChild(area);
  if (!copied) {
    throw new Error("clipboard is unavailable");
  }
}

function InlinePageTitle({
  initial,
  onCommit,
  onCancel,
}: {
  initial: string;
  onCommit: (value: string) => void;
  onCancel: () => void;
}) {
  const [value, setValue] = useState(initial);
  const inputRef = useRef<HTMLInputElement>(null);
  const finishedRef = useRef(false);

  useEffect(() => {
    const input = inputRef.current;
    if (!input) {
      return;
    }
    input.focus();
    input.select();
  }, []);

  function finish(action: () => void) {
    if (finishedRef.current) {
      return;
    }
    finishedRef.current = true;
    action();
  }

  return (
    <input
      ref={inputRef}
      value={value}
      maxLength={120}
      spellCheck={false}
      aria-label={t("pageList.rename")}
      onChange={(event) => setValue(event.currentTarget.value)}
      onClick={(event) => event.stopPropagation()}
      onPointerDown={(event) => event.stopPropagation()}
      onKeyDown={(event) => {
        if (event.nativeEvent.isComposing) {
          return;
        }
        event.stopPropagation();
        if (event.key === "Enter") {
          event.preventDefault();
          finish(() => onCommit(event.currentTarget.value));
        } else if (event.key === "Escape") {
          event.preventDefault();
          finish(onCancel);
        }
      }}
      onBlur={(event) => finish(() => onCommit(event.currentTarget.value))}
      className="min-w-0 flex-1 rounded border border-seal bg-surface px-1 py-0.5 text-[13px] text-primary outline-none ring-2 ring-seal/20"
    />
  );
}

function PageRow({
  page,
  selected,
  editing,
  dragDisabled,
  compact,
  onSelect,
  onStartEdit,
  onCommitEdit,
  onCancelEdit,
  onContextMenu,
  onOpenMenu,
}: {
  page: PageNode;
  selected: boolean;
  editing: boolean;
  dragDisabled: boolean;
  compact: boolean;
  onSelect: () => void;
  onStartEdit: () => void;
  onCommitEdit: (value: string) => void;
  onCancelEdit: () => void;
  onContextMenu: (event: MouseEvent<HTMLDivElement>) => void;
  onOpenMenu: (event: MouseEvent<HTMLButtonElement>) => void;
}) {
  const { setNodeRef: setDragRef, listeners, isDragging } = useDraggable({
    id: page.relPath,
    disabled: dragDisabled,
  });
  const { setNodeRef: setDropRef, isOver } = useDroppable({
    id: page.relPath,
    disabled: dragDisabled,
  });
  const setRef = useCallback(
    (node: HTMLDivElement | null) => {
      setDragRef(node);
      setDropRef(node);
    },
    [setDragRef, setDropRef],
  );

  return (
    <div
      ref={setRef}
      role="option"
      aria-selected={selected}
      data-page-path={page.relPath}
      {...listeners}
      onClick={() => {
        if (!editing) {
          onSelect();
        }
      }}
      onDoubleClick={() => {
        if (!editing) {
          onStartEdit();
        }
      }}
      onContextMenu={onContextMenu}
      className={cn(
        "group relative mb-1 flex cursor-default select-none items-center gap-2 rounded-lg border px-2.5 text-[13px] transition-colors",
        compact ? "h-8" : "h-9",
        selected
          ? "border-seal/30 bg-selected text-primary"
          : "border-transparent text-secondary hover:bg-subtle hover:text-primary",
        isDragging && "z-10 opacity-40",
        isOver && !isDragging && "ring-1 ring-inset ring-seal/30",
      )}
    >
      {selected ? (
        <span
          aria-hidden="true"
          className="absolute left-0 top-1/2 h-4 w-0.5 -translate-y-1/2 rounded-full bg-seal"
        />
      ) : null}

      {editing ? (
        <InlinePageTitle
          initial={page.title}
          onCommit={onCommitEdit}
          onCancel={onCancelEdit}
        />
      ) : (
        <span
          className={cn(
            "min-w-0 flex-1 truncate",
            selected ? "font-medium" : "",
          )}
        >
          {displayTitle(page.title)}
        </span>
      )}

      {page.broken ? (
        <AlertTriangle
          size={12}
          aria-label={t("tree.broken")}
          className="shrink-0 text-seal"
        />
      ) : null}

      {!editing ? (
        <>
          {page.pdf ? (
            <span className="shrink-0 rounded border border-line bg-surface-2 px-1 py-0.5 text-[9px] font-semibold tracking-wide text-tertiary">
              PDF
            </span>
          ) : null}
          <span className="shrink-0 text-[10px] text-tertiary group-hover:hidden">
            {formatTreeTime(page.updated)}
          </span>
          <button
            type="button"
            aria-label={t("pageList.more")}
            title={t("pageList.more")}
            onPointerDown={(event) => event.stopPropagation()}
            onDoubleClick={(event) => event.stopPropagation()}
            onClick={(event) => {
              event.stopPropagation();
              onOpenMenu(event);
            }}
            className="hidden h-5 w-5 shrink-0 items-center justify-center rounded text-tertiary hover:bg-line/60 hover:text-primary group-hover:flex"
          >
            <MoreHorizontal size={14} aria-hidden="true" />
          </button>
        </>
      ) : null}
    </div>
  );
}

interface PageListProps {
  onSelectPage?: () => void;
}

export function PageList({ onSelectPage }: PageListProps) {
  const notebooks = useTreeStore((state) => state.notebooks);
  const status = useTreeStore((state) => state.status);
  const activeNotebookPath = useTreeStore((state) => state.activeNotebookPath);
  const activeSectionPath = useTreeStore((state) => state.activeSectionPath);
  const currentPagePath = useTreeStore((state) => state.currentPagePath);
  const select = useTreeStore((state) => state.select);
  const createPage = useTreeStore((state) => state.createPage);
  const renamePageTitle = useTreeStore((state) => state.renamePageTitle);
  const deleteNode = useTreeStore((state) => state.deleteNode);
  const moveNode = useTreeStore((state) => state.moveNode);
  const reload = useTreeStore((state) => state.reload);
  const workspace = useWorkspaceStore((state) => state.workspace);
  const density = useAppearanceStore((state) => state.settings.density);
  const [pdfImporting, setPdfImporting] = useState(false);
  const [exportBusy, setExportBusy] = useState(false);
  const exportBusyRef = useRef(false);

  const { notebook, section } = resolveActiveLocation(
    notebooks,
    activeNotebookPath,
    activeSectionPath,
  );

  const [filter, setFilter] = useState("");
  const [editingPath, setEditingPath] = useState<string | null>(null);
  const [dragPage, setDragPage] = useState<PageNode | null>(null);
  const [menu, setMenu] = useState<{
    x: number;
    y: number;
    page: PageNode;
  } | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<PageNode | null>(null);
  const [moveTarget, setMoveTarget] = useState<PageNode | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const uploadTipId = useId();
  const moveTitleId = useId();
  const pageMenuIndex =
    menu && section
      ? section.pages.findIndex(
          (item) => item.relPath === menu.page.relPath,
        )
      : -1;
  const pageMenuCount = section?.pages.length ?? 0;
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
  );

  useEffect(() => {
    setFilter("");
    setEditingPath(null);
    setDragPage(null);
  }, [activeSectionPath]);

  const filtered = useMemo(() => {
    const source = section?.pages ?? [];
    const term = filter.trim().toLowerCase();
    if (!term) {
      return source;
    }
    return source.filter((page) => page.title.toLowerCase().includes(term));
  }, [filter, section]);

  useEffect(() => {
    if (!currentPagePath || !listRef.current) {
      return;
    }
    const node = listRef.current.querySelector<HTMLElement>(
      `[data-page-path="${CSS.escape(currentPagePath)}"]`,
    );
    node?.scrollIntoView({ block: "nearest" });
  }, [currentPagePath, filtered]);

  const moveGroups = useMemo(
    () =>
      notebooks
        .map((item) => ({
          notebook: item,
          sections: item.sections.filter(
            (candidate) => candidate.relPath !== section?.relPath,
          ),
        }))
        .filter((group) => group.sections.length > 0),
    [notebooks, section],
  );

  function absolutePath(relPath: string): string {
    if (!workspace) {
      return relPath;
    }
    return (
      workspace.path.replace(/[\\/]+$/, "") +
      "\\" +
      relPath.split("/").join("\\")
    );
  }

  function selectPage(page: PageNode) {
    select(page.relPath, "page");
    listRef.current?.focus();
    onSelectPage?.();
  }

  function openMenuAt(x: number, y: number, page: PageNode) {
    setMenu({
      x: Math.min(x, window.innerWidth - 220),
      y: Math.min(y, window.innerHeight - 380),
      page,
    });
  }

  function requestDelete(page: PageNode) {
    setDeleteTarget(page);
  }

  async function copyPath(page: PageNode) {
    try {
      await writeClipboard(absolutePath(page.relPath));
      notifySuccess(t("tree.copySuccess"));
    } catch (error) {
      notifyError(t("tree.copyFailed"), error);
    }
  }

  async function exportPage(page: PageNode) {
    try {
      if (!(await flushRegisteredChanges())) {
        return;
      }
      const selected = await open({
        directory: true,
        multiple: false,
        title: t("tree.exportChoose"),
      });
      if (typeof selected !== "string") {
        return;
      }
      const files = await storage.exportPage(page.relPath, selected);
      notifySuccess(t("tree.exportSuccess"), files[0] ?? selected);
    } catch (error) {
      notifyError(t("tree.exportFailed"), error);
    }
  }

  async function exportPageHtml(page: PageNode) {
    if (!workspace) {
      return;
    }
    try {
      if (!(await flushRegisteredChanges())) {
        return;
      }
      const content = await storage.pageRead(page.relPath);
      const path = await exportPageAsHtml(
        page.relPath,
        content.meta.id,
        content.meta.title || displayTitle(page.title),
        content.body,
        workspace.settings,
      );
      if (path) {
        notifySuccess(t("tree.exportHtmlSuccess"), path);
      }
    } catch (error) {
      notifyError(t("tree.exportHtmlFailed"), error);
    }
  }

  async function exportPagePdf(page: PageNode) {
    if (!workspace) {
      return;
    }
    try {
      if (!(await flushRegisteredChanges())) {
        return;
      }
      const content = await storage.pageRead(page.relPath);
      await printPageAsPdf(
        content.meta.title || displayTitle(page.title),
        content.body,
        workspace.settings,
      );
      notifySuccess(t("tree.exportPdfSuccess"));
    } catch (error) {
      notifyError(t("tree.exportPdfFailed"), error);
    }
  }

  async function runWithExportProgress(
    task: () => Promise<void>,
    title = t("tree.exportInkRunning"),
  ): Promise<void> {
    if (exportBusyRef.current) {
      return;
    }
    exportBusyRef.current = true;
    setExportBusy(true);
    const toastId = useToastStore.getState().push({
      tone: "info",
      title,
      detail: null,
    });
    try {
      await task();
    } finally {
      useToastStore.getState().dismiss(toastId);
      exportBusyRef.current = false;
      setExportBusy(false);
    }
  }

  async function exportPagePng(page: PageNode) {
    if (!workspace) {
      return;
    }
    try {
      await runWithExportProgress(async () => {
        if (!(await flushRegisteredChanges())) {
          return;
        }
        const content = await storage.pageRead(page.relPath);
        const result = await exportPageAsPng({
          pageRelPath: page.relPath,
          pageId: page.id,
          title: content.meta.title || displayTitle(page.title),
          body: content.body,
          settings: workspace.settings,
          isCurrentPage: currentPagePath === page.relPath,
        });
        if (result.path) {
          notifySuccess(
            t("tree.exportPngSuccess"),
            result.inkItemCount === 0 ? t("export.ink.noInk") : result.path,
          );
        }
      });
    } catch (error) {
      notifyError(
        t("tree.exportPngFailed"),
        error,
        error instanceof ImageExportError ? error.message : undefined,
      );
    }
  }

  async function exportPageInkPdf(page: PageNode) {
    if (!workspace) {
      return;
    }
    try {
      await runWithExportProgress(async () => {
        if (!(await flushRegisteredChanges())) {
          return;
        }
        const content = await storage.pageRead(page.relPath);
        const result = await printPageAsPdfWithInk({
          pageRelPath: page.relPath,
          pageId: page.id,
          title: content.meta.title || displayTitle(page.title),
          body: content.body,
          settings: workspace.settings,
          isCurrentPage: currentPagePath === page.relPath,
        });
        notifySuccess(
          t("tree.exportInkPdfSuccess"),
          result.inkItemCount === 0 ? t("export.ink.noInk") : undefined,
        );
      });
    } catch (error) {
      notifyError(
        t("tree.exportInkPdfFailed"),
        error,
        error instanceof ImageExportError ? error.message : undefined,
      );
    }
  }

  async function exportPagePagedPdf(page: PageNode) {
    if (!workspace) {
      return;
    }
    try {
      await runWithExportProgress(async () => {
        if (!(await flushRegisteredChanges())) {
          return;
        }
        const content = await storage.pageRead(page.relPath);
        const controller = new AbortController();
        const onKeyDown = (event: globalThis.KeyboardEvent) => {
          if (event.key === "Escape") {
            event.preventDefault();
            controller.abort();
          }
        };
        window.addEventListener("keydown", onKeyDown);
        try {
          const result = await printPageAsPagedPdf({
            pageRelPath: page.relPath,
            pageId: content.meta.id,
            title: content.meta.title || displayTitle(page.title),
            body: content.body,
            settings: workspace.settings,
            signal: controller.signal,
          });
          notifySuccess(
            t("tree.exportPagedPdfSuccess"),
            t("export.paged.pageCount").replace(
              "{count}",
              String(result.pageCount),
            ),
          );
        } finally {
          window.removeEventListener("keydown", onKeyDown);
        }
      }, t("tree.exportPagedPdfRunning"));
    } catch (error) {
      if (error instanceof PagedPdfCancelledError) {
        notifyInfo(t("tree.exportPagedPdfCancelled"));
        return;
      }
      notifyError(
        t("tree.exportPagedPdfFailed"),
        error,
        error instanceof PagedPdfError ? error.message : undefined,
      );
    }
  }

  function handleDragEnd(event: DragEndEvent) {
    if (!section || filter.trim().length > 0 || editingPath) {
      return;
    }
    const over = event.over;
    if (!over) {
      return;
    }
    const overId = String(over.id);
    const activeId = String(event.active.id);
    if (activeId === overId) {
      return;
    }
    const from = section.pages.findIndex((page) => page.relPath === activeId);
    const overIndex = section.pages.findIndex((page) => page.relPath === overId);
    if (from < 0 || overIndex < 0) {
      return;
    }
    const activeRect = event.active.rect.current.translated;
    const after = activeRect
      ? activeRect.top + activeRect.height / 2 >
        over.rect.top + over.rect.height / 2
      : false;
    let targetIndex = overIndex + (after ? 1 : 0);
    if (from < targetIndex) {
      targetIndex -= 1;
    }
    if (targetIndex === from) {
      return;
    }
    void moveNode(activeId, "page", section.relPath, targetIndex);
  }

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.target !== event.currentTarget || editingPath) {
      return;
    }
    const currentIndex = filtered.findIndex(
      (page) => page.relPath === currentPagePath,
    );
    const current = currentIndex >= 0 ? filtered[currentIndex] : undefined;

    if (event.key === "ArrowDown") {
      event.preventDefault();
      const next = filtered[Math.min(currentIndex + 1, filtered.length - 1)];
      if (next) {
        selectPage(next);
      }
      return;
    }
    if (event.key === "ArrowUp") {
      event.preventDefault();
      const next = filtered[Math.max(currentIndex - 1, 0)];
      if (next) {
        selectPage(next);
      }
      return;
    }
    if (event.key === "Home") {
      event.preventDefault();
      const first = filtered[0];
      if (first) {
        selectPage(first);
      }
      return;
    }
    if (event.key === "End") {
      event.preventDefault();
      const last = filtered[filtered.length - 1];
      if (last) {
        selectPage(last);
      }
      return;
    }
    if (!current) {
      return;
    }
    if (event.key === "F2") {
      event.preventDefault();
      setEditingPath(current.relPath);
      return;
    }
    if (event.key === "Delete") {
      event.preventDefault();
      requestDelete(current);
    }
  }

  const hasFilter = filter.trim().length > 0;

  const importPdf = useCallback(async () => {
    if (!section || pdfImporting) {
      if (!section) {
        notifyError(t("pdf.importFailed"), new Error(t("pdf.selectSectionHint")));
      }
      return;
    }
    const selected = await open({
      multiple: false,
      directory: false,
      filters: [{ name: "PDF", extensions: ["pdf"] }],
    });
    if (!selected || Array.isArray(selected)) {
      return;
    }
    setPdfImporting(true);
    try {
      const created = await storage.pdfImport(section.relPath, selected);
      await reload();
      select(created.relPath, "page");
      notifySuccess(t("pdf.imported"), created.title);
    } catch (error: unknown) {
      notifyError(t("pdf.importFailed"), error);
    } finally {
      setPdfImporting(false);
    }
  }, [pdfImporting, reload, section, select]);

  return (
    <div className="flex h-full min-h-0 min-w-0 flex-1 flex-col">
      <div className="relative flex h-11 shrink-0 items-center justify-between border-b border-line px-3">
        <div className="flex min-w-0 items-center gap-2">
          <FileText size={14} className="shrink-0 text-tertiary" aria-hidden="true" />
          <span className="truncate text-xs font-medium text-secondary">
            {section?.name ?? t("pageList.title")}
          </span>
          {section ? (
            <span className="shrink-0 rounded-full bg-surface-2 px-1.5 py-0.5 text-[10px] text-tertiary">
              {section.pages.length}
            </span>
          ) : null}
        </div>
        <div className="flex shrink-0 items-center gap-0.5">
          <div className="pagelist-upload">
            <button
              type="button"
              aria-label={t("pdf.uploadTitle")}
              aria-describedby={uploadTipId}
              disabled={!section || pdfImporting}
              onClick={() => void importPdf()}
              className="flex h-7 items-center gap-1 rounded-md px-1.5 text-[11px] text-tertiary transition-colors hover:bg-subtle hover:text-primary disabled:cursor-not-allowed disabled:opacity-40"
            >
              {pdfImporting ? (
                <Loader2 size={14} className="animate-spin" aria-hidden="true" />
              ) : (
                <Upload size={14} aria-hidden="true" />
              )}
              <span className="whitespace-nowrap">{t("pdf.upload")}</span>
            </button>
            <div
              id={uploadTipId}
              role="tooltip"
              className="pagelist-upload-tip"
            >
              <b>{t("pdf.uploadTitle")}</b>
              <span>{t("pdf.uploadHint")}</span>
            </div>
          </div>
          <button
            type="button"
            title={t("pageList.addPage")}
            aria-label={t("pageList.addPage")}
            disabled={!section}
            onClick={() => {
              if (section) {
                void createPage(section.relPath);
              }
            }}
            className="flex h-7 shrink-0 items-center gap-1 rounded-md px-1.5 text-[11px] text-tertiary transition-colors hover:bg-subtle hover:text-primary disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Plus size={14} aria-hidden="true" />
            <span>{t("pageList.addPage")}</span>
          </button>
        </div>
      </div>

      <div className="shrink-0 px-2 pt-2">
        <div className="flex h-7 items-center gap-1.5 rounded-md bg-surface-2 px-2 text-tertiary focus-within:ring-1 focus-within:ring-seal/30">
          <Search size={13} aria-hidden="true" />
          <input
            value={filter}
            onChange={(event) => setFilter(event.currentTarget.value)}
            onKeyDown={(event) => {
              if (event.key === "Escape" && filter.length > 0) {
                event.stopPropagation();
                setFilter("");
              }
            }}
            placeholder={t("pageList.filter")}
            aria-label={t("pageList.filter")}
            spellCheck={false}
            className="min-w-0 flex-1 bg-transparent text-xs text-primary outline-none placeholder:text-tertiary"
          />
          {filter.length > 0 ? (
            <button
              type="button"
              aria-label={t("pageList.clearFilter")}
              title={t("pageList.clearFilter")}
              onClick={() => setFilter("")}
              className="flex h-4 w-4 items-center justify-center rounded text-tertiary hover:bg-line/60 hover:text-primary"
            >
              <X size={12} aria-hidden="true" />
            </button>
          ) : null}
        </div>
      </div>

      {status === "loading" || status === "idle" ? (
        <div className="flex flex-1 items-center justify-center px-3 text-xs text-tertiary">
          {t("tree.loading")}
        </div>
      ) : null}

      {status === "error" ? (
        <div className="flex flex-1 flex-col items-center justify-center px-4 text-center">
          <p className="text-xs text-tertiary">{t("tree.loadFailed")}</p>
          <Button size="sm" className="mt-3" onClick={() => void reload()}>
            {t("tree.retry")}
          </Button>
        </div>
      ) : null}

      {status === "ready" && !notebook ? (
        <div className="flex flex-1 flex-col items-center justify-center px-4 text-center">
          <EmptyStateIllustration
            variant="notebook"
            size={72}
            className="mb-2 text-tertiary"
          />
          <p className="text-xs font-medium text-secondary">
            {t("tree.emptyNotebooks")}
          </p>
          <p className="mt-1 text-[11px] leading-5 text-tertiary">
            {t("nav.emptyNotebooksHint")}
          </p>
        </div>
      ) : null}

      {status === "ready" && notebook && !section ? (
        <div className="flex flex-1 flex-col items-center justify-center px-4 text-center">
          <EmptyStateIllustration
            variant="section"
            size={72}
            className="mb-2 text-tertiary"
          />
          <p className="text-xs font-medium text-secondary">
            {t("tree.emptySections")}
          </p>
          <p className="mt-1 text-[11px] leading-5 text-tertiary">
            {t("nav.emptySectionsHint")}
          </p>
        </div>
      ) : null}

      {status === "ready" && section ? (
        <>
          {filtered.length > 0 ? (
            <DndContext
              sensors={sensors}
              collisionDetection={pointerWithin}
              onDragStart={(event: DragStartEvent) => {
                const id = String(event.active.id);
                setDragPage(
                  section.pages.find((page) => page.relPath === id) ?? null,
                );
              }}
              onDragEnd={(event) => {
                setDragPage(null);
                handleDragEnd(event);
              }}
              onDragCancel={() => setDragPage(null)}
            >
              <div
                ref={listRef}
                role="listbox"
                aria-label={t("pageList.title")}
                tabIndex={0}
                onKeyDown={handleKeyDown}
                onPointerDown={(event) => {
                  if (event.target === event.currentTarget) {
                    event.currentTarget.focus();
                  }
                }}
                className="min-h-0 flex-1 overflow-y-auto px-2 pb-2 pt-2 outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-seal/20"
              >
                {filtered.map((page) => (
                  <PageRow
                    key={page.relPath}
                    page={page}
                    selected={page.relPath === currentPagePath}
                    editing={editingPath === page.relPath}
                    dragDisabled={hasFilter || editingPath !== null}
                    compact={density === "compact"}
                    onSelect={() => selectPage(page)}
                    onStartEdit={() => setEditingPath(page.relPath)}
                    onCommitEdit={(value) => {
                      setEditingPath(null);
                      void renamePageTitle(page.relPath, value);
                    }}
                    onCancelEdit={() => setEditingPath(null)}
                    onContextMenu={(event) => {
                      event.preventDefault();
                      event.stopPropagation();
                      select(page.relPath, "page");
                      openMenuAt(event.clientX, event.clientY, page);
                    }}
                    onOpenMenu={(event) => {
                      const rect = event.currentTarget.getBoundingClientRect();
                      openMenuAt(rect.right - 192, rect.bottom + 4, page);
                    }}
                  />
                ))}
              </div>
              <DragOverlay dropAnimation={null}>
                {dragPage ? (
                  <div
                    className={cn(
                      "flex w-56 items-center gap-2 rounded-lg border border-seal/30 bg-surface px-2.5 text-[13px] text-primary shadow-[var(--shadow-menu)]",
                      density === "compact" ? "h-8" : "h-9",
                    )}
                  >
                    <FileText
                      size={13}
                      className="shrink-0 text-tertiary"
                      aria-hidden="true"
                    />
                    <span className="min-w-0 flex-1 truncate">
                      {displayTitle(dragPage.title)}
                    </span>
                  </div>
                ) : null}
              </DragOverlay>
            </DndContext>
          ) : (
            <div className="flex flex-1 flex-col items-center justify-center px-4 text-center">
              {section.pages.length === 0 ? (
                <>
                  <EmptyStateIllustration
                    variant="section"
                    size={72}
                    className="mb-2 text-tertiary"
                  />
                  <p className="text-xs font-medium text-secondary">
                    {t("tree.emptyPages")}
                  </p>
                  <p className="mt-1 text-[11px] leading-5 text-tertiary">
                    {t("nav.emptyPagesHint")}
                  </p>
                  <Button
                    size="sm"
                    className="mt-3"
                    leadingIcon={<Plus size={15} aria-hidden="true" />}
                    onClick={() => void createPage(section.relPath)}
                  >
                    {t("tree.newPage")}
                  </Button>
                  <Button
                    size="sm"
                    className="mt-2"
                    leadingIcon={<Upload size={15} aria-hidden="true" />}
                    onClick={() => void importPdf()}
                  >
                    {t("pdf.upload")}
                  </Button>
                </>
              ) : (
                <>
                  <p className="text-xs font-medium text-secondary">
                    {t("pageList.noMatch")}
                  </p>
                  <button
                    type="button"
                    onClick={() => setFilter("")}
                    className="mt-2 text-[11px] text-accent hover:underline"
                  >
                    {t("pageList.clearFilter")}
                  </button>
                </>
              )}
            </div>
          )}
        </>
      ) : null}

      <ContextMenu
        open={menu !== null}
        position={menu ? { x: menu.x, y: menu.y } : null}
        label={menu ? displayTitle(menu.page.title) : t("pageList.title")}
        onClose={() => setMenu(null)}
      >
        {menu ? (
          <>
            <ContextMenuItem
              icon={<Pencil size={16} aria-hidden="true" />}
              label={t("tree.rename")}
              onClick={() => {
                setEditingPath(menu.page.relPath);
                setMenu(null);
              }}
            />
            <ContextMenuItem
              icon={<ArrowUp size={16} aria-hidden="true" />}
              label={t("common.moveUp")}
              disabled={hasFilter || pageMenuIndex <= 0}
              onClick={() => {
                const page = menu.page;
                setMenu(null);
                if (section && pageMenuIndex > 0) {
                  void moveNode(
                    page.relPath,
                    "page",
                    section.relPath,
                    pageMenuIndex - 1,
                  );
                }
              }}
            />
            <ContextMenuItem
              icon={<ArrowDown size={16} aria-hidden="true" />}
              label={t("common.moveDown")}
              disabled={
                hasFilter ||
                pageMenuIndex < 0 ||
                pageMenuIndex >= pageMenuCount - 1
              }
              onClick={() => {
                const page = menu.page;
                setMenu(null);
                if (
                  section &&
                  pageMenuIndex >= 0 &&
                  pageMenuIndex < pageMenuCount - 1
                ) {
                  void moveNode(
                    page.relPath,
                    "page",
                    section.relPath,
                    pageMenuIndex + 1,
                  );
                }
              }}
            />
            <ContextMenuSeparator />
            <ContextMenuItem
              icon={<ArrowRightLeft size={16} aria-hidden="true" />}
              label={t("pageList.moveToSection")}
              onClick={() => {
                setMoveTarget(menu.page);
                setMenu(null);
              }}
            />
            <ContextMenuItem
              icon={<Copy size={16} aria-hidden="true" />}
              label={t("tree.copyPath")}
              onClick={() => {
                const page = menu.page;
                setMenu(null);
                void copyPath(page);
              }}
            />
            <ContextMenuSeparator />
            <ContextMenuItem
              icon={<Download size={16} aria-hidden="true" />}
              label={t("tree.exportMarkdown")}
              onClick={() => {
                const page = menu.page;
                setMenu(null);
                void exportPage(page);
              }}
            />
            <ContextMenuItem
              icon={<FileCode2 size={16} aria-hidden="true" />}
              label={t("tree.exportHtml")}
              onClick={() => {
                const page = menu.page;
                setMenu(null);
                void exportPageHtml(page);
              }}
            />
            <ContextMenuItem
              icon={<Printer size={16} aria-hidden="true" />}
              label={t("tree.exportPdf")}
              onClick={() => {
                const page = menu.page;
                setMenu(null);
                void exportPagePdf(page);
              }}
            />
            <ContextMenuItem
              icon={<ImageDown size={16} aria-hidden="true" />}
              label={t("tree.exportPng")}
              disabled={exportBusy}
              onClick={() => {
                const page = menu.page;
                setMenu(null);
                void exportPagePng(page);
              }}
            />
            <ContextMenuItem
              icon={<FileImage size={16} aria-hidden="true" />}
              label={t("tree.exportInkPdf")}
              disabled={exportBusy}
              onClick={() => {
                const page = menu.page;
                setMenu(null);
                void exportPageInkPdf(page);
              }}
            />
            <ContextMenuItem
              icon={<FileText size={16} aria-hidden="true" />}
              label={t("tree.exportPagedPdf")}
              disabled={exportBusy}
              onClick={() => {
                const page = menu.page;
                setMenu(null);
                void exportPagePagedPdf(page);
              }}
            />
            <ContextMenuSeparator />
            <ContextMenuItem
              icon={<Trash2 size={16} aria-hidden="true" />}
              label={t("tree.delete")}
              danger
              onClick={() => {
                const page = menu.page;
                setMenu(null);
                requestDelete(page);
              }}
            />
          </>
        ) : null}
      </ContextMenu>

      <Dialog
        open={moveTarget !== null}
        onClose={() => setMoveTarget(null)}
        labelledBy={moveTitleId}
        className="max-w-[460px] p-5"
      >
        <h2 id={moveTitleId} className="text-base font-semibold text-primary">
          {t("pageList.moveTitle")}
        </h2>
        <p className="mt-1.5 text-xs leading-5 text-tertiary">
          {t("pageList.moveDesc").replace(
            "{name}",
            moveTarget ? displayTitle(moveTarget.title) : "",
          )}
        </p>
        <div className="mt-4 max-h-[320px] space-y-4 overflow-y-auto pr-1">
          {moveGroups.length === 0 ? (
            <p className="text-xs text-tertiary">{t("pageList.moveEmpty")}</p>
          ) : null}
          {moveGroups.map((group) => (
            <div key={group.notebook.relPath}>
              <p className="mb-1.5 text-[10px] font-medium uppercase tracking-wide text-tertiary">
                {group.notebook.name}
              </p>
              <div className="space-y-0.5">
                {group.sections.map((candidate) => (
                  <button
                    key={candidate.relPath}
                    type="button"
                    onClick={() => {
                      const page = moveTarget;
                      setMoveTarget(null);
                      if (page) {
                        void moveNode(
                          page.relPath,
                          "page",
                          candidate.relPath,
                          candidate.pages.length,
                        );
                      }
                    }}
                    className="flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left text-xs text-secondary hover:bg-subtle hover:text-primary"
                  >
                    <span
                      aria-hidden="true"
                      className="h-1.5 w-1.5 shrink-0 rounded-full"
                      style={{ backgroundColor: sectionColor(candidate.id) }}
                    />
                    <span className="min-w-0 flex-1 truncate">{candidate.name}</span>
                    <span className="shrink-0 text-[10px] text-tertiary">
                      {candidate.pages.length}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          ))}
        </div>
        <div className="mt-5 flex justify-end">
          <Button size="sm" variant="ghost" onClick={() => setMoveTarget(null)}>
            {t("common.cancel")}
          </Button>
        </div>
      </Dialog>

      <ConfirmDialog
        open={deleteTarget !== null}
        title={t("pageList.deleteTitle").replace(
          "{name}",
          deleteTarget ? displayTitle(deleteTarget.title) : "",
        )}
        description={t("pageList.deleteDesc")}
        confirmLabel={t("pageList.deleteConfirm")}
        onClose={() => setDeleteTarget(null)}
        onConfirm={() => {
          const page = deleteTarget;
          setDeleteTarget(null);
          if (page) {
            void deleteNode({
              relPath: page.relPath,
              kind: "page",
              name: displayTitle(page.title),
            });
          }
        }}
      />
    </div>
  );
}
