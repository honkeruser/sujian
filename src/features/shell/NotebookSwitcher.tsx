import { useEffect, useRef, useState } from "react";
import {
  Check,
  ChevronDown,
  FolderPlus,
  Pencil,
  Trash2,
} from "lucide-react";
import { ConfirmDialog } from "../../components/ConfirmDialog";
import { PromptDialog } from "../../components/PromptDialog";
import { cn } from "../../lib/format";
import type { NotebookNode } from "../../lib/storage";
import { t } from "../../locales/zh-CN";
import { useTreeStore } from "../../stores/tree-store";
import { notebookGlyph } from "./navigation-model";

type NotebookDialog =
  | { mode: "create" }
  | { mode: "rename"; notebook: NotebookNode }
  | null;

export function NotebookSwitcher() {
  const notebooks = useTreeStore((state) => state.notebooks);
  const status = useTreeStore((state) => state.status);
  const activeNotebookPath = useTreeStore((state) => state.activeNotebookPath);
  const selectNotebook = useTreeStore((state) => state.selectNotebook);
  const createNotebook = useTreeStore((state) => state.createNotebook);
  const renameNode = useTreeStore((state) => state.renameNode);
  const deleteNode = useTreeStore((state) => state.deleteNode);

  const [open, setOpen] = useState(false);
  const [dialog, setDialog] = useState<NotebookDialog>(null);
  const [deleteTarget, setDeleteTarget] = useState<NotebookNode | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);

  const active =
    notebooks.find((notebook) => notebook.relPath === activeNotebookPath) ??
    notebooks[0] ??
    null;
  const dialogNotebook = dialog?.mode === "rename" ? dialog.notebook : null;
  const busy = status === "loading" || status === "idle";

  useEffect(() => {
    if (!open) {
      return;
    }

    function handlePointerDown(event: PointerEvent) {
      const target = event.target;
      if (target instanceof Node && !rootRef.current?.contains(target)) {
        setOpen(false);
      }
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setOpen(false);
      }
    }

    window.addEventListener("pointerdown", handlePointerDown);
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("pointerdown", handlePointerDown);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  return (
    <div ref={rootRef} className="relative flex h-full min-w-0 items-center">
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        title={t("nav.switchNotebook")}
        onClick={() => setOpen((value) => !value)}
        className="flex h-8 min-w-0 max-w-[220px] items-center gap-1.5 rounded-md px-1.5 text-[13px] text-secondary transition-colors hover:bg-subtle hover:text-primary"
      >
        <span
          aria-hidden="true"
          className="flex h-5 w-5 shrink-0 items-center justify-center rounded bg-surface-2 text-[12px] font-medium text-accent"
        >
          {active ? notebookGlyph(active) : "书"}
        </span>
        <span className="min-w-0 truncate font-medium text-primary">
          {active?.name ?? t("nav.notebooks")}
        </span>
        <ChevronDown
          size={14}
          className="shrink-0 text-tertiary"
          aria-hidden="true"
        />
      </button>

      {open ? (
        <div
          role="menu"
          aria-label={t("nav.switchNotebook")}
          className="absolute left-0 top-full z-50 mt-1.5 w-64 rounded-xl border border-line bg-surface p-1.5 shadow-[var(--shadow-menu)]"
        >
          <p className="px-2.5 pb-1 pt-1 text-[11px] text-tertiary">
            {t("nav.switchNotebook")}
          </p>

          {busy ? (
            <p className="px-2.5 py-2 text-xs text-tertiary">
              {t("tree.loading")}
            </p>
          ) : null}

          {!busy && notebooks.length === 0 ? (
            <p className="px-2.5 py-2 text-xs leading-5 text-tertiary">
              {t("tree.emptyNotebooks")}
            </p>
          ) : null}

          <div className="max-h-[280px] overflow-y-auto">
            {notebooks.map((notebook) => {
              const selected = notebook.relPath === active?.relPath;
              const pageCount = notebook.sections.reduce(
                (total, section) => total + section.pages.length,
                0,
              );
              return (
                <button
                  key={notebook.relPath}
                  type="button"
                  role="menuitemradio"
                  aria-checked={selected}
                  onClick={() => {
                    setOpen(false);
                    selectNotebook(notebook.relPath);
                  }}
                  className={cn(
                    "flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-xs",
                    selected
                      ? "bg-selected text-accent"
                      : "text-secondary hover:bg-subtle hover:text-primary",
                  )}
                >
                  <span className="flex w-4 justify-center">
                    {selected ? (
                      <Check size={16} aria-hidden="true" />
                    ) : null}
                  </span>
                  <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded bg-surface-2 text-[11px] font-medium">
                    {notebookGlyph(notebook)}
                  </span>
                  <span className="min-w-0 flex-1 truncate">
                    {notebook.name}
                  </span>
                  <span className="shrink-0 text-[10px] text-tertiary">
                    {t("tree.pageCount").replace(
                      "{count}",
                      String(pageCount),
                    )}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="my-1 h-px bg-line" role="separator" />

          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setOpen(false);
              setDialog({ mode: "create" });
            }}
            className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-xs text-secondary hover:bg-subtle hover:text-primary"
          >
            <FolderPlus size={16} aria-hidden="true" />
            <span>{t("nav.newNotebook")}</span>
          </button>
          <button
            type="button"
            role="menuitem"
            disabled={!active}
            onClick={() => {
              if (!active) {
                return;
              }
              setOpen(false);
              setDialog({ mode: "rename", notebook: active });
            }}
            className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-xs text-secondary hover:bg-subtle hover:text-primary disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Pencil size={16} aria-hidden="true" />
            <span>{t("nav.renameNotebookTitle")}</span>
          </button>
          <button
            type="button"
            role="menuitem"
            disabled={!active}
            onClick={() => {
              if (!active) {
                return;
              }
              setOpen(false);
              setDeleteTarget(active);
            }}
            className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-xs text-seal hover:bg-seal/10 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Trash2 size={16} aria-hidden="true" />
            <span>{t("nav.deleteNotebook")}</span>
          </button>
        </div>
      ) : null}

      <PromptDialog
        open={dialog !== null}
        title={
          dialogNotebook
            ? t("nav.renameNotebookTitle")
            : t("nav.createNotebookTitle")
        }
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
    </div>
  );
}

