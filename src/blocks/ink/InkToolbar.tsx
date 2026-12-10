import { useEffect, useState, type ReactNode } from "react";
import {
  ArrowUpRight,
  Check,
  ChevronDown,
  Circle,
  Eraser,
  Highlighter,
  Lasso,
  Loader2,
  Minus,
  Move,
  MousePointer2,
  Pen,
  PenLine,
  Pencil,
  Redo2,
  Shapes,
  Square,
  Trash2,
  Undo2,
} from "lucide-react";

import { t } from "../../locales/zh-CN";
import { INK_COLORS, type InkColor, type InkShapeKind } from "./ink-model";

export type InkTool =
  | "move"
  | "pen"
  | "ballpoint"
  | "pencil"
  | "highlighter"
  | "eraser"
  | "lasso"
  | "shape";

export type InkPenKind = "pen" | "ballpoint" | "pencil";

export interface InkToolbarProps {
  active: boolean;
  interactive: boolean;
  loading: boolean;
  tool: InkTool;
  penKind: InkPenKind;
  shapeKind: InkShapeKind;
  color: string;
  size: number;
  sizePresets: number[];
  canUndo: boolean;
  canRedo: boolean;
  selectionCount: number;
  onEnter: () => void;
  onExit: () => void;
  onTool: (tool: InkTool) => void;
  onPenKind: (kind: InkPenKind) => void;
  onShapeKind: (kind: InkShapeKind) => void;
  onColor: (color: InkColor) => void;
  onSize: (size: number) => void;
  onUndo: () => void;
  onRedo: () => void;
  onClear: () => void;
}

interface ToolButtonProps {
  label: string;
  active?: boolean;
  disabled?: boolean;
  danger?: boolean;
  onClick: () => void;
  children: ReactNode;
}

function ToolButton({
  label,
  active = false,
  disabled = false,
  danger = false,
  onClick,
  children,
}: ToolButtonProps) {
  return (
    <button
      type="button"
      className={
        "sujian-ink-tool" +
        (active ? " is-active" : "") +
        (danger ? " is-danger" : "")
      }
      title={label}
      aria-label={label}
      aria-pressed={active}
      disabled={disabled}
      onClick={onClick}
    >
      {children}
    </button>
  );
}

function penIcon(kind: InkPenKind) {
  if (kind === "ballpoint") {
    return <PenLine size={17} aria-hidden="true" />;
  }
  if (kind === "pencil") {
    return <Pencil size={17} aria-hidden="true" />;
  }
  return <Pen size={17} aria-hidden="true" />;
}

function shapeIcon(kind: InkShapeKind) {
  if (kind === "arrow") {
    return <ArrowUpRight size={17} aria-hidden="true" />;
  }
  if (kind === "rect") {
    return <Square size={17} aria-hidden="true" />;
  }
  if (kind === "ellipse") {
    return <Circle size={17} aria-hidden="true" />;
  }
  return <Minus size={17} aria-hidden="true" />;
}

function penLabel(kind: InkPenKind): string {
  if (kind === "ballpoint") {
    return t("editor.ink.ballpoint");
  }
  if (kind === "pencil") {
    return t("editor.ink.pencil");
  }
  return t("editor.ink.pen");
}

function shapeLabel(kind: InkShapeKind): string {
  if (kind === "arrow") {
    return t("editor.ink.arrow");
  }
  if (kind === "rect") {
    return t("editor.ink.rect");
  }
  if (kind === "ellipse") {
    return t("editor.ink.ellipse");
  }
  return t("editor.ink.line");
}

function MenuItem({
  label,
  active,
  onClick,
  children,
}: {
  label: string;
  active: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      className={"sujian-ink-menu-item" + (active ? " is-active" : "")}
      onClick={onClick}
      aria-pressed={active}
    >
      <span className="sujian-ink-menu-icon">{children}</span>
      <span>{label}</span>
      {active ? <Check size={13} className="sujian-ink-menu-check" aria-hidden="true" /> : null}
    </button>
  );
}

export function InkToolbar(props: InkToolbarProps) {
  const [menu, setMenu] = useState<"pen" | "shape" | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);

  useEffect(() => {
    if (!menu) {
      return;
    }
    const close = (event: PointerEvent) => {
      const target = event.target;
      if (target instanceof Element && target.closest(".sujian-ink-menu-wrap")) {
        return;
      }
      setMenu(null);
    };
    document.addEventListener("pointerdown", close);
    return () => document.removeEventListener("pointerdown", close);
  }, [menu]);

  useEffect(() => {
    if (!confirmClear) {
      return;
    }
    const timer = window.setTimeout(() => setConfirmClear(false), 3000);
    return () => window.clearTimeout(timer);
  }, [confirmClear]);

  useEffect(() => {
    if (!props.active) {
      setMenu(null);
      setConfirmClear(false);
    }
  }, [props.active]);

  if (!props.active) {
    if (!props.interactive) {
      return null;
    }
    return (
      <button
        type="button"
        className="sujian-ink-trigger"
        onClick={props.onEnter}
        disabled={props.loading}
        title={t("editor.ink.enter")}
      >
        {props.loading ? (
          <Loader2 size={15} className="sujian-ink-spin" aria-hidden="true" />
        ) : (
          <PenLine size={15} aria-hidden="true" />
        )}
        <span>{props.loading ? t("editor.ink.loadShort") : t("editor.ink.enter")}</span>
      </button>
    );
  }

  const penActive =
    props.tool === "pen" || props.tool === "ballpoint" || props.tool === "pencil";
  const hint =
    props.selectionCount > 0
      ? t("editor.ink.selected")
      : props.tool === "move"
        ? t("editor.ink.moveHint")
        : props.tool === "eraser"
          ? t("editor.ink.eraserHint")
          : props.tool === "lasso"
            ? t("editor.ink.lassoHint")
            : t("editor.ink.hint");

  return (
    <div className="sujian-ink-toolbar" role="toolbar" aria-label={t("editor.ink.active")}>
      <div className="sujian-ink-row">
        <button
          type="button"
          className="sujian-ink-exit"
          onClick={props.onExit}
          title={t("editor.ink.done")}
        >
          <MousePointer2 size={15} aria-hidden="true" />
          <span>{t("editor.ink.done")}</span>
        </button>
        <span className="sujian-ink-divider" />
        <ToolButton
          label={t("editor.ink.move")}
          active={props.tool === "move"}
          onClick={() => props.onTool("move")}
        >
          <Move size={17} aria-hidden="true" />
        </ToolButton>
        <div className="sujian-ink-menu-wrap">
          <ToolButton
            label={penLabel(props.penKind)}
            active={penActive}
            onClick={() => {
              props.onTool(props.penKind);
              setMenu(menu === "pen" ? null : "pen");
            }}
          >
            {penIcon(props.penKind)}
            <ChevronDown size={10} className="sujian-ink-chevron" aria-hidden="true" />
          </ToolButton>
          {menu === "pen" ? (
            <div className="sujian-ink-menu">
              <MenuItem
                label={t("editor.ink.pen")}
                active={props.penKind === "pen"}
                onClick={() => {
                  props.onPenKind("pen");
                  props.onTool("pen");
                  setMenu(null);
                }}
              >
                <Pen size={16} aria-hidden="true" />
              </MenuItem>
              <MenuItem
                label={t("editor.ink.ballpoint")}
                active={props.penKind === "ballpoint"}
                onClick={() => {
                  props.onPenKind("ballpoint");
                  props.onTool("ballpoint");
                  setMenu(null);
                }}
              >
                <PenLine size={16} aria-hidden="true" />
              </MenuItem>
              <MenuItem
                label={t("editor.ink.pencil")}
                active={props.penKind === "pencil"}
                onClick={() => {
                  props.onPenKind("pencil");
                  props.onTool("pencil");
                  setMenu(null);
                }}
              >
                <Pencil size={16} aria-hidden="true" />
              </MenuItem>
            </div>
          ) : null}
        </div>
        <ToolButton
          label={t("editor.ink.highlighter")}
          active={props.tool === "highlighter"}
          onClick={() => props.onTool("highlighter")}
        >
          <Highlighter size={17} aria-hidden="true" />
        </ToolButton>
        <ToolButton
          label={t("editor.ink.eraser")}
          active={props.tool === "eraser"}
          onClick={() => props.onTool("eraser")}
        >
          <Eraser size={17} aria-hidden="true" />
        </ToolButton>
        <ToolButton
          label={t("editor.ink.lasso")}
          active={props.tool === "lasso"}
          onClick={() => props.onTool("lasso")}
        >
          <Lasso size={17} aria-hidden="true" />
        </ToolButton>
        <div className="sujian-ink-menu-wrap">
          <ToolButton
            label={t("editor.ink.shapes")}
            active={props.tool === "shape"}
            onClick={() => {
              props.onTool("shape");
              setMenu(menu === "shape" ? null : "shape");
            }}
          >
            <Shapes size={17} aria-hidden="true" />
            <ChevronDown size={10} className="sujian-ink-chevron" aria-hidden="true" />
          </ToolButton>
          {menu === "shape" ? (
            <div className="sujian-ink-menu">
              {(["line", "arrow", "rect", "ellipse"] as const).map((kind) => (
                <MenuItem
                  key={kind}
                  label={shapeLabel(kind)}
                  active={props.shapeKind === kind}
                  onClick={() => {
                    props.onShapeKind(kind);
                    props.onTool("shape");
                    setMenu(null);
                  }}
                >
                  {shapeIcon(kind)}
                </MenuItem>
              ))}
            </div>
          ) : null}
        </div>
        <span className="sujian-ink-divider" />
        <ToolButton
          label={t("editor.ink.undo")}
          disabled={!props.canUndo}
          onClick={props.onUndo}
        >
          <Undo2 size={17} aria-hidden="true" />
        </ToolButton>
        <ToolButton
          label={t("editor.ink.redo")}
          disabled={!props.canRedo}
          onClick={props.onRedo}
        >
          <Redo2 size={17} aria-hidden="true" />
        </ToolButton>
        <ToolButton
          label={confirmClear ? t("editor.ink.clearConfirm") : t("editor.ink.clear")}
          danger={confirmClear}
          onClick={() => {
            if (confirmClear) {
              props.onClear();
              setConfirmClear(false);
            } else {
              setConfirmClear(true);
            }
          }}
        >
          <Trash2 size={16} aria-hidden="true" />
        </ToolButton>
      </div>

      <div className="sujian-ink-row sujian-ink-row-secondary">
        <span className="sujian-ink-label">{t("editor.ink.color")}</span>
        <div className="sujian-ink-colors" role="group" aria-label={t("editor.ink.color")}>
          {INK_COLORS.map((color) => (
            <button
              key={color.id}
              type="button"
              className={
                "sujian-ink-swatch" +
                (props.color === color.id ? " is-active" : "")
              }
              style={{ backgroundColor: "var(" + color.cssVar + ")" }}
              title={t(color.labelKey)}
              aria-label={t(color.labelKey)}
              aria-pressed={props.color === color.id}
              onClick={() => props.onColor(color.id)}
            />
          ))}
        </div>
        <span className="sujian-ink-divider" />
        <span className="sujian-ink-label">{t("editor.ink.size")}</span>
        <div className="sujian-ink-sizes" role="group" aria-label={t("editor.ink.size")}>
          {props.sizePresets.map((preset) => (
            <button
              key={preset}
              type="button"
              className={
                "sujian-ink-size" +
                (Math.abs(props.size - preset) < 0.01 ? " is-active" : "")
              }
              onClick={() => props.onSize(preset)}
              title={String(preset)}
              aria-label={String(preset)}
              aria-pressed={Math.abs(props.size - preset) < 0.01}
            >
              <span
                className="sujian-ink-size-dot"
                style={{ width: Math.min(12, 3 + preset * 0.8), height: Math.min(12, 3 + preset * 0.8) }}
              />
            </button>
          ))}
        </div>
        <span className="sujian-ink-hint">{hint}</span>
      </div>
    </div>
  );
}

