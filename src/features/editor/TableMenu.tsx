import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  ChevronDown,
  Table2,
  TableCellsMerge,
  TableCellsSplit,
  Trash2,
} from "lucide-react";
import { t, type MessageKey } from "../../locales/zh-CN";
import { cn } from "../../lib/format";
import {
  TABLE_BACKGROUNDS,
  type EditorFormatCommand,
  type EditorFormatState,
  type TableAlign,
  type TableBackground,
} from "./format-commands";

interface TableMenuProps {
  state: EditorFormatState;
  onCommand: (command: EditorFormatCommand) => void;
}

const ALIGNMENTS: { value: TableAlign; label: MessageKey; icon: typeof AlignLeft }[] = [
  { value: "left", label: "editor.table.alignLeft", icon: AlignLeft },
  { value: "center", label: "editor.table.alignCenter", icon: AlignCenter },
  { value: "right", label: "editor.table.alignRight", icon: AlignRight },
];

const BACKGROUND_LABELS: Record<TableBackground, MessageKey> = {
  gray: "editor.color.gray",
  yellow: "editor.color.yellow",
  blue: "editor.color.blue",
  green: "editor.color.green",
  red: "editor.color.red",
};

export function TableMenu({ state, onCommand }: TableMenuProps) {
  const [open, setOpen] = useState(false);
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

  function run(command: EditorFormatCommand) {
    setOpen(false);
    onCommand(command);
  }

  return (
    <div ref={rootRef} className="relative shrink-0">
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={t("editor.table.menu")}
        title={t("editor.table.menu")}
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => setOpen((value) => !value)}
        className={cn(
          "flex h-8 items-center gap-1 rounded-md px-2 text-xs transition-colors",
          open ? "bg-selected text-accent" : "text-secondary hover:bg-subtle hover:text-primary",
        )}
      >
        <Table2 size={16} aria-hidden="true" />
        <span>{t("editor.table.menu")}</span>
        <ChevronDown size={14} className="shrink-0 text-tertiary" aria-hidden="true" />
      </button>

      {open ? (
        <div
          role="menu"
          aria-label={t("editor.table.menu")}
          className="absolute right-0 top-9 z-50 w-[264px] rounded-lg border border-line bg-surface p-1.5 shadow-[var(--shadow-menu)]"
          onMouseDown={(event) => event.preventDefault()}
        >
          <p className="px-1.5 pb-1 text-[10px] font-medium tracking-wide text-tertiary">
            {t("editor.table.align")}
          </p>
          <div className="grid grid-cols-3 gap-1">
            {ALIGNMENTS.map(({ value, label, icon: Icon }) => (
              <button
                key={value}
                type="button"
                role="menuitemradio"
                aria-checked={state.tableAlign === value}
                aria-label={t(label)}
                title={t(label)}
                onClick={() => run({ type: "tableAlign", align: value })}
                className={cn(
                  "flex h-7 items-center justify-center rounded-md border text-xs transition-colors",
                  state.tableAlign === value
                    ? "border-accent/60 bg-selected text-accent"
                    : "border-line text-secondary hover:bg-subtle hover:text-primary",
                )}
              >
                <Icon size={15} aria-hidden="true" />
              </button>
            ))}
          </div>

          <p className="px-1.5 pb-1 pt-2.5 text-[10px] font-medium tracking-wide text-tertiary">
            {t("editor.table.background")}
          </p>
          <div className="flex items-center gap-1.5 px-1.5">
            <button
              type="button"
              role="menuitemradio"
              aria-checked={state.tableBackground === null}
              aria-label={t("editor.table.backgroundNone")}
              title={t("editor.table.backgroundNone")}
              onClick={() => run({ type: "tableBackground", background: null })}
              className={cn(
                "flex h-6 flex-1 items-center justify-center rounded-md border text-[10px] text-tertiary",
                state.tableBackground === null
                  ? "border-accent/60 bg-selected text-accent"
                  : "border-line hover:bg-subtle",
              )}
            >
              {t("editor.table.backgroundNone")}
            </button>
            {TABLE_BACKGROUNDS.map((color) => (
              <button
                key={color}
                type="button"
                role="menuitemradio"
                aria-checked={state.tableBackground === color}
                aria-label={t(BACKGROUND_LABELS[color])}
                title={t(BACKGROUND_LABELS[color])}
                onClick={() => run({ type: "tableBackground", background: color })}
                className={cn(
                  "h-6 w-6 rounded-md border transition-shadow",
                  "sujian-color-" + color,
                  state.tableBackground === color
                    ? "border-accent ring-1 ring-accent"
                    : "border-line hover:ring-1 hover:ring-line",
                )}
              />
            ))}
          </div>

          <span className="my-2 block h-px bg-line" aria-hidden="true" />

          <p className="px-1.5 pb-1 text-[10px] font-medium tracking-wide text-tertiary">
            {t("editor.table.rows")}
          </p>
          <div className="grid grid-cols-2 gap-1">
            <MenuAction
              icon={<ArrowUp size={14} aria-hidden="true" />}
              label={t("editor.table.insertRowBefore")}
              onClick={() => run({ type: "tableRow", position: "before" })}
            />
            <MenuAction
              icon={<ArrowDown size={14} aria-hidden="true" />}
              label={t("editor.table.insertRowAfter")}
              onClick={() => run({ type: "tableRow", position: "after" })}
            />
            <MenuAction
              icon={<ArrowLeft size={14} aria-hidden="true" />}
              label={t("editor.table.insertColumnBefore")}
              onClick={() => run({ type: "tableColumn", position: "before" })}
            />
            <MenuAction
              icon={<ArrowRight size={14} aria-hidden="true" />}
              label={t("editor.table.insertColumnAfter")}
              onClick={() => run({ type: "tableColumn", position: "after" })}
            />
            <MenuAction
              icon={<Trash2 size={14} aria-hidden="true" />}
              label={t("editor.table.deleteRow")}
              onClick={() => run({ type: "tableDeleteRow" })}
            />
            <MenuAction
              icon={<Trash2 size={14} aria-hidden="true" />}
              label={t("editor.table.deleteColumn")}
              onClick={() => run({ type: "tableDeleteColumn" })}
            />
          </div>

          <div className="mt-1 grid grid-cols-2 gap-1">
            <MenuAction
              icon={<TableCellsMerge size={14} aria-hidden="true" />}
              label={t("editor.table.merge")}
              disabled={!state.canMergeCells}
              onClick={() => run({ type: "tableMerge" })}
            />
            <MenuAction
              icon={<TableCellsSplit size={14} aria-hidden="true" />}
              label={t("editor.table.split")}
              disabled={!state.canSplitCell}
              onClick={() => run({ type: "tableSplit" })}
            />
          </div>

          <span className="my-1.5 block h-px bg-line" aria-hidden="true" />
          <button
            type="button"
            role="menuitem"
            onClick={() => run({ type: "tableDelete" })}
            className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs text-danger hover:bg-subtle"
          >
            <Trash2 size={14} aria-hidden="true" />
            {t("editor.table.delete")}
          </button>
        </div>
      ) : null}
    </div>
  );
}

function MenuAction({
  icon,
  label,
  disabled = false,
  onClick,
}: {
  icon: ReactNode;
  label: string;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      role="menuitem"
      disabled={disabled}
      onClick={onClick}
      className="flex h-7 items-center gap-1.5 rounded-md px-1.5 text-left text-[11px] text-secondary hover:bg-subtle hover:text-primary disabled:cursor-not-allowed disabled:opacity-35 disabled:hover:bg-transparent"
    >
      <span className="shrink-0 text-tertiary">{icon}</span>
      <span className="truncate">{label}</span>
    </button>
  );
}
