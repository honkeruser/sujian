import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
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
  type DragOverEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import {
  AlertTriangle,
  BookOpen,
  ChevronDown,
  ChevronRight,
  Copy,
  Download,
  FileText,
  Folder,
  Pencil,
  Plus,
  Trash2,
} from "lucide-react";
import { open } from "@tauri-apps/plugin-dialog";
import { Button } from "../../components/Button";
import { Dialog } from "../../components/Dialog";
import { EmptyStateIllustration } from "../../components/EmptyStateIllustration";
import { cn } from "../../lib/format";
import * as storage from "../../lib/storage";
import { t } from "../../locales/zh-CN";
import { useTreeStore } from "../../stores/tree-store";
import { useAppearanceStore } from "../../stores/appearance-store";
import { notifyError, notifySuccess } from "../../stores/toast-store";
import { useWorkspaceStore } from "../../stores/workspace-store";
import {
  collectVisibleRows,
  displayTitle,
  formatTreeTime,
  type TreeRowData,
} from "./tree-model";

interface DropPlan {
  parentRelPath: string | null;
  index: number;
}

interface DropPreview {
  plan: DropPlan;
  overKey: string;
  after: boolean;
  inside: boolean;
}

interface ContextMenuState {
  x: number;
  y: number;
  row: TreeRowData;
}

interface DeleteTarget {
  relPath: string;
  kind: "notebook" | "section" | "page";
  name: string;
}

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

function isTreeKind(kind: TreeRowData["kind"]): kind is "notebook" | "section" | "page" {
  return kind === "notebook" || kind === "section" || kind === "page";
}

function isNodeRow(row: TreeRowData): row is TreeRowData & { kind: "notebook" | "section" | "page" } {
  return isTreeKind(row.kind);
}

function notebookIndex(row: TreeRowData, notebooks: TreeRowData["notebook"][]): number {
  return notebooks.findIndex((item) => item.relPath === row.relPath);
}

function sectionIndex(row: TreeRowData): number {
  return row.notebook.sections.findIndex((item) => item.relPath === row.relPath);
}

function pageIndex(row: TreeRowData): number {
  if (!row.section) {
    return -1;
  }
  return row.section.pages.findIndex((item) => item.relPath === row.relPath);
}

function computeDropPlan(
  active: TreeRowData,
  over: TreeRowData,
  after: boolean,
  notebooks: TreeRowData["notebook"][],
): DropPlan | null {
  if (active.relPath === over.relPath) {
    return null;
  }

  if (active.kind === "notebook") {
    if (over.kind !== "notebook") {
      return null;
    }
    const source = notebookIndex(active, notebooks);
    let target = notebookIndex(over, notebooks) + (after ? 1 : 0);
    if (source >= 0 && source < target) {
      target -= 1;
    }
    if (source === target) {
      return null;
    }
    return { parentRelPath: null, index: target };
  }

  if (active.kind === "section") {
    if (over.kind === "notebook") {
      if (active.notebook.relPath === over.relPath) {
        return null;
      }
      return {
        parentRelPath: over.relPath,
        index: over.notebook.sections.length,
      };
    }
    if (over.kind !== "section") {
      return null;
    }
    const parent = over.notebook.relPath;
    let target = sectionIndex(over) + (after ? 1 : 0);
    if (active.notebook.relPath === parent) {
      const source = sectionIndex(active);
      if (source >= 0 && source < target) {
        target -= 1;
      }
      if (source === target) {
        return null;
      }
    }
    return { parentRelPath: parent, index: target };
  }

  if (active.kind !== "page") {
    return null;
  }

  if (over.kind === "section") {
    return { parentRelPath: over.relPath, index: over.section?.pages.length ?? 0 };
  }
  if (over.kind !== "page" && over.kind !== "empty-pages") {
    return null;
  }
  if (!over.section) {
    return null;
  }
  const parent = over.section.relPath;
  let target =
    over.kind === "empty-pages" ? 0 : pageIndex(over) + (after ? 1 : 0);
  if (active.section?.relPath === parent) {
    const source = pageIndex(active);
    if (source >= 0 && source < target) {
      target -= 1;
    }
    if (source === target) {
      return null;
    }
  }
  return { parentRelPath: parent, index: target };
}

function InlineEditor({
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
      onChange={(event) => setValue(event.currentTarget.value)}
      onClick={(event) => event.stopPropagation()}
      onPointerDown={(event) => event.stopPropagation()}
      onKeyDown={(event) => {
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
      aria-label={t("tree.rename")}
      className="min-w-0 flex-1 rounded border border-seal bg-surface px-1 py-0.5 text-[13px] text-primary outline-none ring-2 ring-seal/20"
    />
  );
}

function TreeRow({
  row,
  offset,
  selected,
  editing,
  onSelect,
  onToggle,
  onContextMenu,
  onNewSection,
  onNewPage,
  onStartEdit,
  onCommitEdit,
  onCancelEdit,
}: {
  row: TreeRowData;
  offset: number;
  selected: boolean;
  editing: boolean;
  onSelect: () => void;
  onToggle: () => void;
  onContextMenu: (event: MouseEvent<HTMLDivElement>) => void;
  onNewSection: () => void;
  onNewPage: () => void;
  onStartEdit: () => void;
  onCommitEdit: (value: string) => void;
  onCancelEdit: () => void;
}) {
  const dragDisabled =
    editing || row.kind === "empty-sections" || row.kind === "empty-pages";
  const { setNodeRef: setDragRef, listeners, isDragging } = useDraggable({
    id: row.key,
    data: { row },
    disabled: dragDisabled,
  });
  const { setNodeRef: setDropRef, isOver } = useDroppable({
    id: row.key,
    data: { row },
  });
  const setRef = useCallback(
    (node: HTMLDivElement | null) => {
      setDragRef(node);
      setDropRef(node);
    },
    [setDragRef, setDropRef],
  );

  if (row.kind === "empty-sections" || row.kind === "empty-pages") {
    const isSection = row.kind === "empty-sections";
    return (
      <div
        className="absolute left-0 right-0 flex items-center"
        style={{
          top: offset,
          height: row.height,
          paddingLeft: 14 + (row.level - 1) * 16,
        }}
      >
        <EmptyStateIllustration
          variant="section"
          size={26}
          className="mr-2"
        />
        <div className="mr-2 min-w-0 flex-1 truncate text-[11px] text-tertiary">
          {isSection
            ? t("tree.emptySections")
            : t("tree.emptyPages")}
        </div>
        <button
          type="button"
          onClick={(event) => {
            event.stopPropagation();
            if (isSection) {
              onNewSection();
            } else {
              onNewPage();
            }
          }}
          className="mr-2 inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-secondary hover:bg-subtle hover:text-primary"
        >
          <Plus size={16} aria-hidden="true" />
          {isSection ? t("tree.newSection") : t("tree.newPage")}
        </button>
      </div>
    );
  }

  const isContainer = row.kind === "notebook" || row.kind === "section";
  const Icon =
    row.kind === "notebook" ? BookOpen : row.kind === "section" ? Folder : FileText;
  const label = displayTitle(row.name);

  return (
    <div
      ref={setRef}
      role="treeitem"
      aria-level={row.level}
      aria-selected={selected}
      aria-expanded={isContainer ? row.expanded : undefined}
      data-tree-key={row.key}
      {...listeners}
      onClick={() => {
        if (editing) {
          return;
        }
        onSelect();
        if (isContainer) {
          onToggle();
        }
      }}
      onDoubleClick={() => {
        if (row.kind === "page") {
          onStartEdit();
        }
      }}
      onContextMenu={onContextMenu}
      className={cn(
        "group absolute left-0 right-0 flex cursor-default select-none items-center rounded-md pr-1.5 text-[13px] outline-none",
        selected
          ? "bg-selected text-primary"
          : "text-secondary hover:bg-subtle hover:text-primary",
        isDragging && "opacity-40",
        isOver && !isDragging && "ring-1 ring-inset ring-seal/30",
      )}
      style={{
        top: offset,
        height: row.height,
        paddingLeft: 6 + (row.level - 1) * 16,
      }}
    >
      {isContainer ? (
        <span className="flex w-4 shrink-0 justify-center text-tertiary">
          {row.expanded ? (
            <ChevronDown size={16} aria-hidden="true" />
          ) : (
            <ChevronRight size={16} aria-hidden="true" />
          )}
        </span>
      ) : (
        <span className="w-4 shrink-0" aria-hidden="true" />
      )}

      <Icon
        size={row.kind === "notebook" ? 14 : 13}
        className={cn(
          "mx-1 shrink-0",
          selected ? "text-accent" : "text-tertiary",
        )}
        aria-hidden="true"
      />

      {row.kind === "notebook" && row.icon ? (
        <span aria-hidden="true" className="mr-1 text-xs">
          {row.icon}
        </span>
      ) : null}

      {editing ? (
        <InlineEditor
          initial={row.name}
          onCommit={onCommitEdit}
          onCancel={onCancelEdit}
        />
      ) : (
        <>
          <span className="min-w-0 flex-1 truncate">{label}</span>
          {row.broken ? (
            <AlertTriangle
              size={16}
              className="ml-1 shrink-0 text-seal"
              aria-label={t("tree.broken")}
            />
          ) : null}
          {row.kind === "page" && row.page ? (
            <span className="ml-1.5 shrink-0 text-[10px] text-tertiary">
              {formatTreeTime(row.page.updated)}
            </span>
          ) : (
            <span className="ml-1.5 shrink-0 text-[10px] text-tertiary">
              {row.pageCount}
            </span>
          )}
          {row.kind !== "page" ? (
            <button
              type="button"
              aria-label={
                row.kind === "notebook"
                  ? t("tree.addSection").replace("{name}", label)
                  : t("tree.addPage").replace("{name}", label)
              }
              title={
                row.kind === "notebook"
                  ? t("tree.addSection").replace("{name}", label)
                  : t("tree.addPage").replace("{name}", label)
              }
              onPointerDown={(event) => event.stopPropagation()}
              onClick={(event) => {
                event.stopPropagation();
                if (row.kind === "notebook") {
                  onNewSection();
                } else {
                  onNewPage();
                }
              }}
              className="ml-1 flex h-5 w-5 shrink-0 items-center justify-center rounded text-tertiary opacity-0 hover:bg-line/60 hover:text-primary focus-visible:opacity-100 group-hover:opacity-100"
            >
              <Plus size={16} aria-hidden="true" />
            </button>
          ) : null}
        </>
      )}
    </div>
  );
}

function MenuItem({
  icon,
  label,
  danger,
  onClick,
}: {
  icon: ReactNode;
  label: string;
  danger?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      role="menuitem"
      onClick={onClick}
      className={cn(
        "flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-xs",
        danger
          ? "text-seal hover:bg-seal/10"
          : "text-secondary hover:bg-subtle hover:text-primary",
      )}
    >
      {icon}
      <span>{label}</span>
    </button>
  );
}

export function TreeView() {
  const notebooks = useTreeStore((state) => state.notebooks);
  const status = useTreeStore((state) => state.status);
  const expanded = useTreeStore((state) => state.expanded);
  const selectedPath = useTreeStore((state) => state.selectedPath);
  const editing = useTreeStore((state) => state.editing);
  const select = useTreeStore((state) => state.select);
  const toggleExpanded = useTreeStore((state) => state.toggleExpanded);
  const startEditing = useTreeStore((state) => state.startEditing);
  const cancelEditing = useTreeStore((state) => state.cancelEditing);
  const commitEditing = useTreeStore((state) => state.commitEditing);
  const createNotebook = useTreeStore((state) => state.createNotebook);
  const createSection = useTreeStore((state) => state.createSection);
  const createPage = useTreeStore((state) => state.createPage);
  const createPageForNotebook = useTreeStore((state) => state.createPageForNotebook);
  const deleteNode = useTreeStore((state) => state.deleteNode);
  const moveNode = useTreeStore((state) => state.moveNode);
  const reload = useTreeStore((state) => state.reload);
  const workspace = useWorkspaceStore((state) => state.workspace);
  const density = useAppearanceStore((state) => state.settings.density);

  const rows = useMemo(
    () => collectVisibleRows(notebooks, expanded, density),
    [notebooks, expanded, density],
  );
  const offsets = useMemo(() => {
    let top = 0;
    return rows.map((row) => {
      const current = top;
      top += row.height;
      return current;
    });
  }, [rows]);
  const totalHeight = offsets.length
    ? (offsets[offsets.length - 1] ?? 0) + (rows[rows.length - 1]?.height ?? 0)
    : 0;

  const scrollRef = useRef<HTMLDivElement>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const [viewportHeight, setViewportHeight] = useState(600);
  const [activeRow, setActiveRow] = useState<TreeRowData | null>(null);
  const [preview, setPreview] = useState<DropPreview | null>(null);
  const previewRef = useRef<DropPreview | null>(null);
  const [menu, setMenu] = useState<ContextMenuState | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<DeleteTarget | null>(null);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
  );

  useEffect(() => {
    const element = scrollRef.current;
    if (!element) {
      return;
    }
    const update = () => setViewportHeight(element.clientHeight);
    update();
    const observer = new ResizeObserver(update);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!menu) {
      return;
    }
    function close(event: PointerEvent) {
      const target = event.target;
      if (target instanceof Node && document.getElementById("tree-context-menu")?.contains(target)) {
        return;
      }
      setMenu(null);
    }
    function onKey(event: globalThis.KeyboardEvent) {
      if (event.key === "Escape") {
        setMenu(null);
      }
    }
    window.addEventListener("pointerdown", close);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("pointerdown", close);
      window.removeEventListener("keydown", onKey);
    };
  }, [menu]);

  useEffect(() => {
    if (!selectedPath) {
      return;
    }
    const index = rows.findIndex(
      (row) => row.relPath === selectedPath && row.kind !== "empty-sections" && row.kind !== "empty-pages",
    );
    if (index < 0) {
      return;
    }
    const element = scrollRef.current;
    const top = offsets[index] ?? 0;
    const height = rows[index]?.height ?? 28;
    if (!element) {
      return;
    }
    if (top < element.scrollTop + 8) {
      element.scrollTop = Math.max(0, top - 8);
    } else if (top + height > element.scrollTop + element.clientHeight - 8) {
      element.scrollTop = top + height - element.clientHeight + 8;
    }
  }, [offsets, rows, selectedPath]);

  const visible = useMemo(() => {
    const startBuffer = scrollTop - 160;
    const endBuffer = scrollTop + viewportHeight + 160;
    let start = 0;
    while (start < rows.length && (offsets[start] ?? 0) + (rows[start]?.height ?? 0) < startBuffer) {
      start += 1;
    }
    let end = Math.min(rows.length, start + 1);
    while (end < rows.length && (offsets[end] ?? 0) < endBuffer) {
      end += 1;
    }
    return { start, end };
  }, [offsets, rows, scrollTop, viewportHeight]);

  function absolutePath(relPath: string): string {
    if (!workspace) {
      return relPath;
    }
    return workspace.path.replace(/[\\/]+$/, "") + "\\" + relPath.split("/").join("\\");
  }

  function requestDelete(row: TreeRowData) {
    if (row.kind === "empty-pages" || row.kind === "empty-sections") {
      return;
    }
    setDeleteTarget({
      relPath: row.relPath,
      kind: row.kind,
      name: displayTitle(row.name),
    });
  }

  async function copyPath(row: TreeRowData) {
    try {
      await writeClipboard(absolutePath(row.relPath));
      notifySuccess(t("tree.copySuccess"));
    } catch (error) {
      notifyError(t("tree.copyFailed"), error);
    }
  }

  async function exportPage(row: TreeRowData) {
    if (row.kind !== "page") {
      return;
    }
    try {
      const selected = await open({
        directory: true,
        multiple: false,
        title: t("tree.exportChoose"),
      });
      if (typeof selected !== "string") {
        return;
      }
      const files = await storage.exportPage(row.relPath, selected);
      notifySuccess(t("tree.exportSuccess"), files[0] ?? selected);
    } catch (error) {
      notifyError(t("tree.exportFailed"), error);
    }
  }

  function handleDragStart(event: DragStartEvent) {
    const row = event.active.data.current?.row as TreeRowData | undefined;
    setActiveRow(row ?? null);
  }

  function handleDragOver(event: DragOverEvent) {
    const active = event.active.data.current?.row as TreeRowData | undefined;
    const over = event.over?.data.current?.row as TreeRowData | undefined;
    if (!active || !over || !event.over) {
      setPreview(null);
      previewRef.current = null;
      return;
    }
    let pointerY = 0;
    if (event.activatorEvent instanceof MouseEvent) {
      pointerY = event.activatorEvent.clientY + event.delta.y;
    }
    const after = pointerY > event.over.rect.top + event.over.rect.height / 2;
    const plan = computeDropPlan(active, over, after, notebooks);
    if (!plan) {
      setPreview(null);
      previewRef.current = null;
      return;
    }
    const inside =
      (active.kind === "section" && over.kind === "notebook") ||
      (active.kind === "page" && (over.kind === "section" || over.kind === "empty-pages"));
    const next = { plan, overKey: over.key, after, inside };
    previewRef.current = next;
    setPreview(next);
  }

  function clearDrag() {
    setActiveRow(null);
    setPreview(null);
    previewRef.current = null;
  }

  function handleDragEnd(event: DragEndEvent) {
    const active = event.active.data.current?.row as TreeRowData | undefined;
    const current = previewRef.current;
    clearDrag();
    if (!active || !current || !isTreeKind(active.kind)) {
      return;
    }
    void moveNode(
      active.relPath,
      active.kind,
      current.plan.parentRelPath,
      current.plan.index,
    );
  }

  const navigable = rows.filter(
    isNodeRow,
  );

  function selectRow(row: TreeRowData | undefined) {
    if (!row || !isTreeKind(row.kind)) {
      return;
    }
    select(row.relPath, row.kind);
  }

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (editing) {
      return;
    }
    const target = event.target;
    if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) {
      return;
    }
    const currentIndex = navigable.findIndex((row) => row.relPath === selectedPath);
    const current = currentIndex >= 0 ? navigable[currentIndex] : undefined;

    if (event.key === "ArrowDown") {
      event.preventDefault();
      selectRow(navigable[Math.min(currentIndex + 1, navigable.length - 1)]);
      return;
    }
    if (event.key === "ArrowUp") {
      event.preventDefault();
      selectRow(navigable[Math.max(currentIndex - 1, 0)]);
      return;
    }
    if (event.key === "Home") {
      event.preventDefault();
      selectRow(navigable[0]);
      return;
    }
    if (event.key === "End") {
      event.preventDefault();
      selectRow(navigable[navigable.length - 1]);
      return;
    }
    if (!current) {
      return;
    }
    if (event.key === "ArrowRight") {
      event.preventDefault();
      if (current.kind !== "page" && !current.expanded) {
        toggleExpanded(current.relPath);
      } else {
        selectRow(navigable[currentIndex + 1]);
      }
      return;
    }
    if (event.key === "ArrowLeft") {
      event.preventDefault();
      if (current.kind !== "page" && current.expanded) {
        toggleExpanded(current.relPath);
      } else {
        const parentPath = current.relPath.split("/").slice(0, -1).join("/");
        const parent = navigable.find((row) => row.relPath === parentPath);
        selectRow(parent);
      }
      return;
    }
    if (event.key === "F2") {
      event.preventDefault();
      startEditing(current.relPath, current.kind);
      return;
    }
    if (event.key === "Delete") {
      event.preventDefault();
      requestDelete(current);
      return;
    }
    if (event.key === "Enter") {
      event.preventDefault();
      if (current.kind !== "page") {
        toggleExpanded(current.relPath);
      }
    }
  }

  if (status === "loading" || status === "idle") {
    return (
      <div className="px-3 py-8 text-center text-xs text-tertiary">
        {t("tree.loading")}
      </div>
    );
  }

  if (status === "error") {
    return (
      <div className="px-3 py-8 text-center">
        <p className="text-xs text-tertiary">{t("tree.loadFailed")}</p>
        <Button size="sm" className="mt-3" onClick={() => void reload()}>
          {t("tree.retry")}
        </Button>
      </div>
    );
  }

  if (notebooks.length === 0) {
    return (
      <div className="px-3 py-8 text-center">
        <EmptyStateIllustration
          variant="notebook"
          size={88}
          className="mx-auto mb-3"
        />
        <p className="text-sm font-medium text-secondary">
          {t("tree.emptyNotebooks")}
        </p>
        <p className="mt-1 text-xs leading-5 text-tertiary">
          {t("tree.emptyNotebooksDesc")}
        </p>
        <Button
          size="sm"
          className="mt-4"
          leadingIcon={<Plus size={16} aria-hidden="true" />}
          onClick={() => void createNotebook()}
        >
          {t("tree.newNotebook")}
        </Button>
      </div>
    );
  }

  const previewIndex = preview
    ? rows.findIndex((row) => row.key === preview.overKey)
    : -1;
  const previewRow = previewIndex >= 0 ? rows[previewIndex] : undefined;
  const lineTop =
    previewRow && preview
      ? (offsets[previewIndex] ?? 0) +
        (preview.inside || preview.after ? previewRow.height : 0)
      : 0;
  const lineLeft = 12 + Math.max(0, (previewRow?.level ?? 1) - 1) * 16;

  const menuRow = menu?.row;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <DndContext
        sensors={sensors}
        collisionDetection={pointerWithin}
        onDragStart={handleDragStart}
        onDragMove={handleDragOver}
        onDragOver={handleDragOver}
        onDragCancel={clearDrag}
        onDragEnd={handleDragEnd}
      >
        <div
          ref={scrollRef}
          role="tree"
          aria-label={t("tree.notebooks")}
          tabIndex={0}
          onScroll={(event) => setScrollTop(event.currentTarget.scrollTop)}
          onKeyDown={handleKeyDown}
          className="relative min-h-0 flex-1 overflow-y-auto px-1.5 pb-2 outline-none"
        >
          <div className="relative" style={{ height: totalHeight }}>
            {rows.slice(visible.start, visible.end).map((row, index) => {
              const rowIndex = visible.start + index;
              return (
                <TreeRow
                  key={row.key}
                  row={row}
                  offset={offsets[rowIndex] ?? 0}
                  selected={row.relPath === selectedPath}
                  editing={editing?.relPath === row.relPath}
                  onSelect={() => {
                    if (isTreeKind(row.kind)) {
                      select(row.relPath, row.kind);
                    }
                  }}
                  onToggle={() => toggleExpanded(row.relPath)}
                  onContextMenu={(event) => {
                    event.preventDefault();
                    event.stopPropagation();
                    if (isTreeKind(row.kind)) {
                      select(row.relPath, row.kind);
                    }
                    setMenu({
                      x: Math.min(event.clientX, window.innerWidth - 220),
                      y: Math.min(event.clientY, window.innerHeight - 260),
                      row,
                    });
                  }}
                  onNewSection={() => {
                    if (row.kind === "notebook") {
                      void createSection(row.relPath);
                    }
                  }}
                  onNewPage={() => {
                    if (row.kind === "notebook") {
                      void createPageForNotebook(row.relPath);
                    } else if (row.kind === "section") {
                      void createPage(row.relPath);
                    }
                  }}
                  onStartEdit={() => {
                    if (isTreeKind(row.kind)) {
                      startEditing(row.relPath, row.kind);
                    }
                  }}
                  onCommitEdit={(value) => {
                    void commitEditing(value);
                  }}
                  onCancelEdit={cancelEditing}
                />
              );
            })}
            {previewRow ? (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute right-2 z-20 h-0.5 bg-seal"
                style={{ top: lineTop, left: lineLeft }}
              />
            ) : null}
          </div>
        </div>

        <DragOverlay dropAnimation={null}>
          {activeRow ? (
            <div className="max-w-[220px] truncate rounded-md border border-line bg-surface px-2 py-1 text-xs text-primary shadow-[var(--shadow-menu)]">
              {displayTitle(activeRow.name)}
            </div>
          ) : null}
        </DragOverlay>
      </DndContext>

      {menu && menuRow
        ? createPortal(
            <div
              id="tree-context-menu"
              role="menu"
              aria-label={t("tree.rename")}
              style={{ left: menu.x, top: menu.y } as CSSProperties}
              className="fixed z-[80] w-48 rounded-xl border border-line bg-surface p-1.5 shadow-[var(--shadow-menu)]"
            >
              {menuRow.kind === "notebook" ? (
                <>
                  <MenuItem
                    icon={<Folder size={16} aria-hidden="true" />}
                    label={t("tree.newSection")}
                    onClick={() => {
                      setMenu(null);
                      void createSection(menuRow.relPath);
                    }}
                  />
                  <MenuItem
                    icon={<FileText size={16} aria-hidden="true" />}
                    label={t("tree.newPage")}
                    onClick={() => {
                      setMenu(null);
                      void createPageForNotebook(menuRow.relPath);
                    }}
                  />
                </>
              ) : null}
              {menuRow.kind === "section" ? (
                <MenuItem
                  icon={<FileText size={16} aria-hidden="true" />}
                  label={t("tree.newPage")}
                  onClick={() => {
                    setMenu(null);
                    void createPage(menuRow.relPath);
                  }}
                />
              ) : null}
              <MenuItem
                icon={<Pencil size={16} aria-hidden="true" />}
                label={t("tree.rename")}
                onClick={() => {
                  setMenu(null);
                  if (isTreeKind(menuRow.kind)) {
                    startEditing(menuRow.relPath, menuRow.kind);
                  }
                }}
              />
              <MenuItem
                icon={<Copy size={16} aria-hidden="true" />}
                label={t("tree.copyPath")}
                onClick={() => {
                  setMenu(null);
                  void copyPath(menuRow);
                }}
              />
              {menuRow.kind === "page" ? (
                <MenuItem
                  icon={<Download size={16} aria-hidden="true" />}
                  label={t("tree.exportMarkdown")}
                  onClick={() => {
                    setMenu(null);
                    void exportPage(menuRow);
                  }}
                />
              ) : null}
              <div className="my-1 h-px bg-line" />
              <MenuItem
                icon={<Trash2 size={16} aria-hidden="true" />}
                label={t("tree.delete")}
                danger
                onClick={() => {
                  setMenu(null);
                  requestDelete(menuRow);
                }}
              />
            </div>,
            document.body,
          )
        : null}

      <Dialog
        open={deleteTarget !== null}
        onClose={() => setDeleteTarget(null)}
        labelledBy="tree-delete-title"
        className="max-w-[420px] p-5"
      >
        <h2 id="tree-delete-title" className="text-base font-semibold text-primary">
          {t("tree.deleteTitle")}
        </h2>
        <p className="mt-2 text-sm leading-6 text-secondary">
          {t("tree.deleteDesc").replace("{name}", deleteTarget?.name ?? "")}
        </p>
        <div className="mt-5 flex justify-end gap-2">
          <Button size="sm" variant="ghost" onClick={() => setDeleteTarget(null)}>
            {t("common.cancel")}
          </Button>
          <Button
            size="sm"
            variant="danger"
            onClick={() => {
              const target = deleteTarget;
              setDeleteTarget(null);
              if (target) {
                void deleteNode(target);
              }
            }}
          >
            {t("tree.deleteConfirm")}
          </Button>
        </div>
      </Dialog>
    </div>
  );
}
