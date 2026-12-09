import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  Bold,
  Check,
  ChevronDown,
  Code,
  Code2,
  Eraser,
  Highlighter,
  Italic,
  List,
  ListChecks,
  ListOrdered,
  Pilcrow,
  Quote,
  Strikethrough,
  Type,
} from "lucide-react";
import { t, type MessageKey } from "../../locales/zh-CN";
import { cn } from "../../lib/format";
import { TableMenu } from "./TableMenu";
import type {
  EditorFormatCommand,
  EditorFormatState,
  HeadingLevel,
} from "./format-commands";

interface FormatToolbarProps {
  state: EditorFormatState;
  onCommand: (command: EditorFormatCommand) => void;
  className?: string;
}

interface ToolButtonProps {
  label: string;
  shortcut?: string;
  active: boolean;
  disabled: boolean;
  onClick: () => void;
  children: ReactNode;
}

const HEADING_LEVELS: HeadingLevel[] = [1, 2, 3, 4];

function headingLabel(level: HeadingLevel): string {
  return t(("editor.bubble.h" + level) as MessageKey);
}

function headingPreviewClass(level: HeadingLevel): string {
  if (level === 1) {
    return "font-serif text-[17px] font-semibold";
  }
  if (level === 2) {
    return "font-serif text-[15px] font-semibold";
  }
  if (level === 3) {
    return "text-[13px] font-semibold";
  }
  return "text-[12px] font-semibold";
}

function ToolButton({
  label,
  shortcut,
  active,
  disabled,
  onClick,
  children,
}: ToolButtonProps) {
  return (
    <button
      type="button"
      aria-label={label}
      title={shortcut ? label + " (" + shortcut + ")" : label}
      aria-pressed={active}
      disabled={disabled}
      onMouseDown={(event) => event.preventDefault()}
      onClick={onClick}
      className={cn(
        "flex h-8 w-8 shrink-0 items-center justify-center rounded-md transition-colors",
        active
          ? "bg-selected text-accent"
          : "text-secondary hover:bg-subtle hover:text-primary",
        "disabled:cursor-not-allowed disabled:opacity-35 disabled:hover:bg-transparent disabled:hover:text-secondary",
      )}
    >
      {children}
    </button>
  );
}

function Divider() {
  return (
    <span
      className="mx-0.5 h-5 w-px shrink-0 bg-line"
      aria-hidden="true"
    />
  );
}

export function FormatToolbar({
  state,
  onCommand,
  className,
}: FormatToolbarProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const disabled = !state.enabled;
  const styleLabel = state.heading ? headingLabel(state.heading) : t("editor.bubble.paragraph");

  useEffect(() => {
    if (!menuOpen) {
      return;
    }
    const handlePointerDown = (event: PointerEvent) => {
      if (
        event.target instanceof Node &&
        rootRef.current?.contains(event.target)
      ) {
        return;
      }
      setMenuOpen(false);
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setMenuOpen(false);
      }
    };
    window.addEventListener("pointerdown", handlePointerDown, true);
    window.addEventListener("keydown", handleKeyDown, true);
    return () => {
      window.removeEventListener("pointerdown", handlePointerDown, true);
      window.removeEventListener("keydown", handleKeyDown, true);
    };
  }, [menuOpen]);

  useEffect(() => {
    if (disabled) {
      setMenuOpen(false);
    }
  }, [disabled]);

  function run(command: EditorFormatCommand): void {
    setMenuOpen(false);
    onCommand(command);
  }

  function chooseStyle(heading: HeadingLevel | null): void {
    run(heading === null ? { type: "paragraph" } : { type: "heading", level: heading });
  }

  return (
    <div
      ref={rootRef}
      role="toolbar"
      aria-label={t("editor.toolbar.label")}
      className={cn("flex min-w-0 items-center gap-0.5", className)}
    >
      <div className="relative shrink-0">
        <button
          type="button"
          aria-haspopup="menu"
          aria-expanded={menuOpen}
          aria-label={t("editor.toolbar.style")}
          title={disabled ? t("editor.toolbar.disabled") : t("editor.toolbar.style")}
          disabled={disabled}
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => setMenuOpen((value) => !value)}
          className={cn(
            "flex h-8 w-[6.75rem] items-center gap-1.5 rounded-md border border-line bg-surface px-2 text-xs transition-colors",
            menuOpen ? "border-accent text-primary" : "text-secondary",
            "hover:bg-subtle hover:text-primary disabled:cursor-not-allowed disabled:opacity-35 disabled:hover:bg-surface disabled:hover:text-secondary",
          )}
        >
          <Type size={15} className="shrink-0 text-tertiary" aria-hidden="true" />
          <span className="min-w-0 flex-1 truncate text-left">{styleLabel}</span>
          <ChevronDown size={14} className="shrink-0 text-tertiary" aria-hidden="true" />
        </button>

        {menuOpen ? (
          <div
            role="menu"
            aria-label={t("editor.toolbar.style")}
            className="absolute left-0 top-9 z-40 w-44 rounded-lg border border-line bg-surface p-1 shadow-[var(--shadow-menu)]"
          >
            <button
              type="button"
              role="menuitemradio"
              aria-checked={state.heading === null}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => chooseStyle(null)}
              className={cn(
                "flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left hover:bg-subtle",
                state.heading === null ? "text-accent" : "text-secondary",
              )}
            >
              <Pilcrow size={15} className="shrink-0" aria-hidden="true" />
              <span className="flex-1 text-[13px]">{t("editor.bubble.paragraph")}</span>
              <Check
                size={14}
                className={cn(
                  "shrink-0",
                  state.heading === null ? "opacity-100" : "opacity-0",
                )}
                aria-hidden="true"
              />
            </button>

            {HEADING_LEVELS.map((level) => (
              <button
                key={level}
                type="button"
                role="menuitemradio"
                aria-checked={state.heading === level}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => chooseStyle(level)}
                className={cn(
                  "flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left hover:bg-subtle",
                  state.heading === level ? "text-accent" : "text-secondary",
                )}
              >
                <span
                  className={cn(
                    "w-4 shrink-0 text-center text-[10px] text-tertiary",
                  )}
                  aria-hidden="true"
                >
                  H{level}
                </span>
                <span className={cn("flex-1 text-left", headingPreviewClass(level))}>
                  {headingLabel(level)}
                </span>
                <Check
                  size={14}
                  className={cn(
                    "shrink-0",
                    state.heading === level ? "opacity-100" : "opacity-0",
                  )}
                  aria-hidden="true"
                />
              </button>
            ))}
          </div>
        ) : null}
      </div>

      <Divider />

      <ToolButton
        label={t("editor.bubble.bold")}
        shortcut="Ctrl+B"
        active={state.bold}
        disabled={disabled}
        onClick={() => run({ type: "bold" })}
      >
        <Bold size={16} aria-hidden="true" />
      </ToolButton>
      <ToolButton
        label={t("editor.bubble.italic")}
        shortcut="Ctrl+I"
        active={state.italic}
        disabled={disabled}
        onClick={() => run({ type: "italic" })}
      >
        <Italic size={16} aria-hidden="true" />
      </ToolButton>
      <ToolButton
        label={t("editor.bubble.strike")}
        shortcut="Ctrl+Shift+X"
        active={state.strike}
        disabled={disabled}
        onClick={() => run({ type: "strike" })}
      >
        <Strikethrough size={16} aria-hidden="true" />
      </ToolButton>
      <ToolButton
        label={t("editor.bubble.highlight")}
        shortcut="Ctrl+Shift+H"
        active={state.highlight}
        disabled={disabled}
        onClick={() => run({ type: "highlight" })}
      >
        <Highlighter size={16} aria-hidden="true" />
      </ToolButton>
      <ToolButton
        label={t("editor.bubble.code")}
        active={state.code}
        disabled={disabled}
        onClick={() => run({ type: "code" })}
      >
        <Code size={16} aria-hidden="true" />
      </ToolButton>

      <Divider />

      <ToolButton
        label={t("editor.slash.bulletList")}
        active={state.bulletList}
        disabled={disabled}
        onClick={() => run({ type: "bulletList" })}
      >
        <List size={16} aria-hidden="true" />
      </ToolButton>
      <ToolButton
        label={t("editor.slash.orderedList")}
        active={state.orderedList}
        disabled={disabled}
        onClick={() => run({ type: "orderedList" })}
      >
        <ListOrdered size={16} aria-hidden="true" />
      </ToolButton>
      <ToolButton
        label={t("editor.slash.taskList")}
        active={state.taskList}
        disabled={disabled}
        onClick={() => run({ type: "taskList" })}
      >
        <ListChecks size={16} aria-hidden="true" />
      </ToolButton>
      <ToolButton
        label={t("editor.slash.blockquote")}
        active={state.blockquote}
        disabled={disabled}
        onClick={() => run({ type: "blockquote" })}
      >
        <Quote size={16} aria-hidden="true" />
      </ToolButton>
      <ToolButton
        label={t("editor.slash.codeBlock")}
        active={state.codeBlock}
        disabled={disabled}
        onClick={() => run({ type: "codeBlock" })}
      >
        <Code2 size={16} aria-hidden="true" />
      </ToolButton>
      <ToolButton
        label={t("editor.bubble.clear")}
        active={false}
        disabled={disabled}
        onClick={() => run({ type: "clear" })}
      >
        <Eraser size={16} aria-hidden="true" />
      </ToolButton>

      {state.inTable ? (
        <>
          <Divider />
          <TableMenu state={state} onCommand={run} />
        </>
      ) : null}
    </div>
  );
}
