import { useEffect, useRef, useState } from "react";
import {
  ChevronDown,
  Image as ImageIcon,
  Lightbulb,
  Network,
  PenTool,
  Plus,
} from "lucide-react";
import { t } from "../../locales/zh-CN";
import { cn } from "../../lib/format";

interface InsertMenuProps {
  disabled: boolean;
  onInsertTable: (rows: number, cols: number) => void;
  onInsertHighlightBlock: () => void;
  onInsertImage: () => void;
  onInsertMindmap: () => void;
  onInsertDraw: () => void;
}

const GRID_ROWS = 6;
const GRID_COLS = 8;
const DEFAULT_SIZE = { rows: 3, cols: 3 };

export function InsertMenu({
  disabled,
  onInsertTable,
  onInsertHighlightBlock,
  onInsertImage,
  onInsertMindmap,
  onInsertDraw,
}: InsertMenuProps) {
  const [open, setOpen] = useState(false);
  const [size, setSize] = useState(DEFAULT_SIZE);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) {
      return;
    }
    const handlePointerDown = (event: PointerEvent) => {
      if (
        event.target instanceof Node &&
        rootRef.current?.contains(event.target)
      ) {
        return;
      }
      setOpen(false);
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
      }
    };
    window.addEventListener("pointerdown", handlePointerDown, true);
    window.addEventListener("keydown", handleKeyDown, true);
    return () => {
      window.removeEventListener("pointerdown", handlePointerDown, true);
      window.removeEventListener("keydown", handleKeyDown, true);
    };
  }, [open]);

  useEffect(() => {
    if (disabled) {
      setOpen(false);
    }
  }, [disabled]);

  function run(action: () => void) {
    setOpen(false);
    action();
  }

  return (
    <div ref={rootRef} className="relative shrink-0">
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={t("editor.insert.menu")}
        title={disabled ? t("editor.insert.disabled") : t("editor.insert.menu")}
        disabled={disabled}
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => {
          setOpen((value) => !value);
          setSize(DEFAULT_SIZE);
        }}
        className={cn(
          "flex h-8 items-center gap-1 rounded-md px-2 text-xs transition-colors",
          open ? "bg-subtle text-primary" : "text-secondary hover:bg-subtle hover:text-primary",
          "disabled:cursor-not-allowed disabled:opacity-35 disabled:hover:bg-transparent disabled:hover:text-secondary",
        )}
      >
        <Plus size={15} className="shrink-0" aria-hidden="true" />
        <span>{t("editor.insert.menu")}</span>
        <ChevronDown size={14} className="shrink-0 text-tertiary" aria-hidden="true" />
      </button>

      {open ? (
        <div
          role="menu"
          aria-label={t("editor.insert.menu")}
          className="absolute left-0 top-9 z-50 w-[268px] rounded-lg border border-line bg-surface p-1.5 shadow-[var(--shadow-menu)]"
          onMouseDown={(event) => event.preventDefault()}
        >
          <p className="px-1.5 pb-1 text-[10px] font-medium tracking-wide text-tertiary">
            {t("editor.insert.table")}
          </p>
          <div
            className="px-1.5"
            onMouseLeave={() => setSize(DEFAULT_SIZE)}
          >
            <div
              className="grid gap-1"
              style={{ gridTemplateColumns: "repeat(" + GRID_COLS + ", 1fr)" }}
            >
              {Array.from({ length: GRID_ROWS * GRID_COLS }, (_, index) => {
                const rows = Math.floor(index / GRID_COLS) + 1;
                const cols = (index % GRID_COLS) + 1;
                const active = rows <= size.rows && cols <= size.cols;
                return (
                  <button
                    key={index}
                    type="button"
                    aria-label={rows + " × " + cols}
                    title={rows + " × " + cols}
                    onMouseEnter={() => setSize({ rows, cols })}
                    onClick={() => run(() => onInsertTable(rows, cols))}
                    className={cn(
                      "h-4 rounded-[3px] border transition-colors",
                      active
                        ? "border-accent/70 bg-selected"
                        : "border-line bg-app hover:border-accent/50",
                    )}
                  />
                );
              })}
            </div>
            <p className="mt-1.5 text-center text-[11px] text-tertiary">
              {size.rows} × {size.cols}
            </p>
          </div>

          <span className="my-1.5 block h-px bg-line" aria-hidden="true" />

          <button
            type="button"
            role="menuitem"
            onClick={() => run(onInsertHighlightBlock)}
            className="flex w-full items-center gap-2.5 rounded-md px-2 py-1.5 text-left text-xs text-secondary hover:bg-subtle hover:text-primary"
          >
            <Lightbulb size={16} className="shrink-0 text-tertiary" aria-hidden="true" />
            <span className="flex-1">{t("editor.insert.highlightBlock")}</span>
            <span className="text-[10px] text-tertiary">
              {t("editor.insert.highlightBlockHint")}
            </span>
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => run(onInsertImage)}
            className="flex w-full items-center gap-2.5 rounded-md px-2 py-1.5 text-left text-xs text-secondary hover:bg-subtle hover:text-primary"
          >
            <ImageIcon size={16} className="shrink-0 text-tertiary" aria-hidden="true" />
            <span className="flex-1">{t("editor.insert.image")}</span>
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => run(onInsertMindmap)}
            className="flex w-full items-center gap-2.5 rounded-md px-2 py-1.5 text-left text-xs text-secondary hover:bg-subtle hover:text-primary"
          >
            <Network size={16} className="shrink-0 text-tertiary" aria-hidden="true" />
            <span className="flex-1">{t("editor.insert.mindmap")}</span>
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => run(onInsertDraw)}
            className="flex w-full items-center gap-2.5 rounded-md px-2 py-1.5 text-left text-xs text-secondary hover:bg-subtle hover:text-primary"
          >
            <PenTool size={16} className="shrink-0 text-tertiary" aria-hidden="true" />
            <span className="flex-1">{t("editor.insert.draw")}</span>
          </button>
        </div>
      ) : null}
    </div>
  );
}
