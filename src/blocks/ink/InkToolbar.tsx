import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";
import {
  ArrowUpRight,
  Check,
  ChevronDown,
  ChevronUp,
  Circle,
  Eraser,
  GripVertical,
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

interface Point {
  x: number;
  y: number;
}

interface Bounds {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

interface DragState {
  pointerId: number;
  startX: number;
  startY: number;
  originX: number;
  originY: number;
  width: number;
  height: number;
  moved: boolean;
}

const FAB_SIZE = 36;
const EDGE_PAD = 8;
const DRAG_THRESHOLD = 3;

function clampPoint(
  x: number,
  y: number,
  width: number,
  height: number,
  bounds: Bounds,
): Point {
  const minX = bounds.left + EDGE_PAD;
  const minY = bounds.top + EDGE_PAD;
  const maxX = Math.max(minX, bounds.right - width - EDGE_PAD);
  const maxY = Math.max(minY, bounds.bottom - height - EDGE_PAD);
  return {
    x: Math.round(Math.min(maxX, Math.max(minX, x))),
    y: Math.round(Math.min(maxY, Math.max(minY, y))),
  };
}

function samePoint(a: Point | null, b: Point): boolean {
  return a !== null && a.x === b.x && a.y === b.y;
}

function boundsOf(element: Element | null): Bounds {
  const target =
    element?.closest("main") ??
    document.scrollingElement ??
    document.documentElement;
  const rect = target.getBoundingClientRect();
  // 用 client 区域排除滚动条，工具栏不能压在编辑器滚动条上。
  const left = rect.left + target.clientLeft;
  const top = rect.top + target.clientTop;
  return {
    left,
    top,
    right: left + target.clientWidth,
    bottom: top + target.clientHeight,
  };
}

function maxWidthOf(bounds: Bounds): number {
  return Math.max(160, bounds.right - bounds.left - EDGE_PAD * 2);
}

function toolIcon(tool: InkTool, penKind: InkPenKind, shapeKind: InkShapeKind) {
  if (tool === "highlighter") {
    return <Highlighter size={17} aria-hidden="true" />;
  }
  if (tool === "eraser") {
    return <Eraser size={17} aria-hidden="true" />;
  }
  if (tool === "lasso") {
    return <Lasso size={17} aria-hidden="true" />;
  }
  if (tool === "shape") {
    return shapeIcon(shapeKind);
  }
  return penIcon(penKind);
}

function toolLabel(tool: InkTool, penKind: InkPenKind, shapeKind: InkShapeKind): string {
  if (tool === "highlighter") {
    return t("editor.ink.highlighter");
  }
  if (tool === "eraser") {
    return t("editor.ink.eraser");
  }
  if (tool === "lasso") {
    return t("editor.ink.lasso");
  }
  if (tool === "shape") {
    return shapeLabel(shapeKind);
  }
  return penLabel(penKind);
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
  const [collapsed, setCollapsed] = useState(false);
  const [toolbarPos, setToolbarPos] = useState<Point | null>(null);
  const [fabPos, setFabPos] = useState<Point | null>(null);
  const [dragging, setDragging] = useState<"toolbar" | "fab" | null>(null);
  const [menuUp, setMenuUp] = useState(false);
  const [menuRight, setMenuRight] = useState(false);
  const [maxWidth, setMaxWidth] = useState<number | null>(null);

  const toolbarRef = useRef<HTMLDivElement>(null);
  const fabRef = useRef<HTMLButtonElement>(null);
  const toolbarSizeRef = useRef({ width: 0, height: 0 });
  const toolbarDragRef = useRef<DragState | null>(null);
  const fabDragRef = useRef<DragState | null>(null);
  const fabMovedRef = useRef(false);

  const measureBounds = useCallback((): Bounds => {
    const element = collapsed ? fabRef.current : toolbarRef.current;
    return boundsOf(element);
  }, [collapsed]);

  const defaultToolbarPoint = useCallback((): Point | null => {
    const toolbar = toolbarRef.current;
    if (!toolbar) {
      return null;
    }
    const bounds = measureBounds();
    const host = toolbar.closest(".sujian-ink-host");
    const editor =
      host?.parentElement?.querySelector<HTMLElement>(".sujian-editor") ?? null;
    const anchor = editor?.getBoundingClientRect() ?? null;
    const width = toolbar.offsetWidth;
    const height = toolbar.offsetHeight;
    if (width < 1 || height < 1) {
      return null;
    }
    return clampPoint(
      (anchor?.right ?? bounds.right) - width - EDGE_PAD,
      (anchor?.top ?? bounds.top) + 4,
      width,
      height,
      bounds,
    );
  }, [measureBounds]);

  useLayoutEffect(() => {
    if (!props.active || collapsed) {
      return;
    }
    const toolbar = toolbarRef.current;
    if (!toolbar) {
      return;
    }
    setMaxWidth(maxWidthOf(measureBounds()));
    const width = toolbar.offsetWidth;
    const height = toolbar.offsetHeight;
    if (width > 0 && height > 0) {
      toolbarSizeRef.current = { width, height };
    }
    if (toolbarPos) {
      return;
    }
    const next = defaultToolbarPoint();
    if (next) {
      setToolbarPos(next);
      return;
    }
    const frame = window.requestAnimationFrame(() => {
      const retry = defaultToolbarPoint();
      if (retry) {
        setToolbarPos(retry);
      }
    });
    return () => window.cancelAnimationFrame(frame);
  }, [collapsed, defaultToolbarPoint, props.active, toolbarPos]);

  useLayoutEffect(() => {
    if (!props.active || !collapsed || fabPos) {
      return;
    }
    const bounds = measureBounds();
    const base = toolbarPos ?? {
      x: bounds.right - FAB_SIZE - EDGE_PAD,
      y: bounds.top + EDGE_PAD,
    };
    setFabPos(
      clampPoint(
        base.x + Math.max(0, toolbarSizeRef.current.width - FAB_SIZE),
        base.y,
        FAB_SIZE,
        FAB_SIZE,
        bounds,
      ),
    );
  }, [collapsed, fabPos, measureBounds, props.active, toolbarPos]);

  useEffect(() => {
    if (!props.active) {
      return;
    }
    const element = collapsed ? fabRef.current : toolbarRef.current;
    if (!element) {
      return;
    }
    const clamp = () => {
      const bounds = measureBounds();
      setMaxWidth((previous) => {
        const next = maxWidthOf(bounds);
        return previous === next ? previous : next;
      });
      if (collapsed) {
        setFabPos((previous) => {
          if (!previous) {
            return previous;
          }
          const next = clampPoint(previous.x, previous.y, FAB_SIZE, FAB_SIZE, bounds);
          return samePoint(previous, next) ? previous : next;
        });
        return;
      }
      const width = element.offsetWidth;
      const height = element.offsetHeight;
      if (width > 0 && height > 0) {
        toolbarSizeRef.current = { width, height };
      }
      setToolbarPos((previous) => {
        if (!previous) {
          return previous;
        }
        const next = clampPoint(previous.x, previous.y, width, height, bounds);
        return samePoint(previous, next) ? previous : next;
      });
    };
    clamp();
    const observer =
      typeof ResizeObserver === "undefined" ? null : new ResizeObserver(clamp);
    observer?.observe(element);
    const boundsElement = element.closest("main");
    if (boundsElement) {
      observer?.observe(boundsElement);
    }
    window.addEventListener("resize", clamp);
    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", clamp);
    };
  }, [collapsed, measureBounds, props.active]);

  useLayoutEffect(() => {
    if (!menu) {
      setMenuUp(false);
      setMenuRight(false);
      return;
    }
    const toolbar = toolbarRef.current;
    const menuElement = toolbar?.querySelector<HTMLElement>(".sujian-ink-menu");
    if (!toolbar || !menuElement) {
      return;
    }
    const bounds = measureBounds();
    const toolbarRect = toolbar.getBoundingClientRect();
    const menuRect = menuElement.getBoundingClientRect();
    const spaceAbove = toolbarRect.top - bounds.top;
    const spaceBelow = bounds.bottom - menuRect.bottom;
    setMenuUp(menuRect.bottom > bounds.bottom - EDGE_PAD && spaceAbove > spaceBelow);
    setMenuRight(menuRect.right > bounds.right - EDGE_PAD);
  }, [measureBounds, menu]);

  const collapseToFab = () => {
    const toolbar = toolbarRef.current;
    if (!toolbar) {
      return;
    }
    const bounds = measureBounds();
    const rect = toolbar.getBoundingClientRect();
    toolbarSizeRef.current = { width: rect.width, height: rect.height };
    setFabPos(
      clampPoint(rect.right - FAB_SIZE, rect.top, FAB_SIZE, FAB_SIZE, bounds),
    );
    fabMovedRef.current = false;
    setMenu(null);
    setConfirmClear(false);
    setDragging(null);
    setCollapsed(true);
  };

  const expandFromFab = () => {
    if (!collapsed) {
      return;
    }
    const fab = fabRef.current;
    const bounds = measureBounds();
    const size = toolbarSizeRef.current;
    const width = size.width > 0 ? size.width : Math.min(470, bounds.right - bounds.left - EDGE_PAD * 2);
    const height = size.height > 0 ? size.height : 74;
    let target = toolbarPos ?? {
      x: bounds.right - width - EDGE_PAD,
      y: bounds.top + EDGE_PAD,
    };
    if (fabMovedRef.current && fab) {
      const rect = fab.getBoundingClientRect();
      const areaWidth = bounds.right - bounds.left;
      const alignRight = rect.right > bounds.left + areaWidth * 0.6;
      target = {
        x: alignRight ? rect.right - width : rect.left,
        y: rect.top,
      };
    }
    const next = clampPoint(target.x, target.y, width, height, bounds);
    fabMovedRef.current = false;
    setCollapsed(false);
    setToolbarPos(next);
    setMenu(null);
    setConfirmClear(false);
  };

  const startToolbarDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (
      !props.active ||
      collapsed ||
      (event.pointerType === "mouse" && event.button !== 0)
    ) {
      return;
    }
    const target = event.target;
    if (
      target instanceof Element &&
      target.closest("button, input, textarea, select, .sujian-ink-menu")
    ) {
      return;
    }
    const element = event.currentTarget;
    const rect = element.getBoundingClientRect();
    const origin = toolbarPos ?? { x: rect.left, y: rect.top };
    toolbarDragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      originX: origin.x,
      originY: origin.y,
      width: rect.width,
      height: rect.height,
      moved: false,
    };
    try {
      element.setPointerCapture(event.pointerId);
    } catch {
      // 旧内核不支持指针捕获时，仍可依靠元素自身的 move/up 事件。
    }
    event.preventDefault();
    setMenu(null);
    setDragging("toolbar");
  };

  const moveToolbarDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = toolbarDragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) {
      return;
    }
    const dx = event.clientX - drag.startX;
    const dy = event.clientY - drag.startY;
    if (!drag.moved) {
      if (Math.hypot(dx, dy) < DRAG_THRESHOLD) {
        return;
      }
      drag.moved = true;
    }
    const next = clampPoint(
      drag.originX + dx,
      drag.originY + dy,
      drag.width,
      drag.height,
      measureBounds(),
    );
    setToolbarPos((previous) => (samePoint(previous, next) ? previous : next));
  };

  const endToolbarDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = toolbarDragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) {
      return;
    }
    toolbarDragRef.current = null;
    setDragging(null);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  };

  const startFabDrag = (event: ReactPointerEvent<HTMLButtonElement>) => {
    if (
      !props.active ||
      !collapsed ||
      (event.pointerType === "mouse" && event.button !== 0)
    ) {
      return;
    }
    const element = event.currentTarget;
    const rect = element.getBoundingClientRect();
    fabDragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      originX: rect.left,
      originY: rect.top,
      width: FAB_SIZE,
      height: FAB_SIZE,
      moved: false,
    };
    try {
      element.setPointerCapture(event.pointerId);
    } catch {
      // 同上。
    }
    event.preventDefault();
    setDragging("fab");
  };

  const moveFabDrag = (event: ReactPointerEvent<HTMLButtonElement>) => {
    const drag = fabDragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) {
      return;
    }
    const dx = event.clientX - drag.startX;
    const dy = event.clientY - drag.startY;
    if (!drag.moved) {
      if (Math.hypot(dx, dy) < DRAG_THRESHOLD) {
        return;
      }
      drag.moved = true;
      fabMovedRef.current = true;
    }
    const next = clampPoint(
      drag.originX + dx,
      drag.originY + dy,
      FAB_SIZE,
      FAB_SIZE,
      measureBounds(),
    );
    setFabPos((previous) => (samePoint(previous, next) ? previous : next));
  };

  const endFabDrag = (event: ReactPointerEvent<HTMLButtonElement>) => {
    const drag = fabDragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) {
      return;
    }
    fabDragRef.current = null;
    setDragging(null);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    if (!drag.moved) {
      expandFromFab();
    }
  };

  const cancelFabDrag = (event: ReactPointerEvent<HTMLButtonElement>) => {
    const drag = fabDragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) {
      return;
    }
    fabDragRef.current = null;
    setDragging(null);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  };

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
      setDragging(null);
      toolbarDragRef.current = null;
      fabDragRef.current = null;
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

  if (collapsed) {
    const label = toolLabel(props.tool, props.penKind, props.shapeKind);
    return (
      <button
        ref={fabRef}
        type="button"
        className={
          "sujian-ink-fab" + (dragging === "fab" ? " is-dragging" : "")
        }
        style={
          fabPos
            ? { left: fabPos.x, top: fabPos.y }
            : { visibility: "hidden" }
        }
        title={t("editor.ink.expand") + "（" + label + "） · " + t("editor.ink.drag")}
        aria-label={t("editor.ink.expand") + "（" + label + "）"}
        aria-expanded={false}
        onPointerDown={startFabDrag}
        onPointerMove={moveFabDrag}
        onPointerUp={endFabDrag}
        onPointerCancel={cancelFabDrag}
        onClick={(event) => {
          if (event.detail === 0) {
            expandFromFab();
          }
        }}
      >
        {toolIcon(props.tool, props.penKind, props.shapeKind)}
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
    <div
      ref={toolbarRef}
      className={
        "sujian-ink-toolbar" + (dragging === "toolbar" ? " is-dragging" : "")
      }
      style={
        toolbarPos
          ? { left: toolbarPos.x, top: toolbarPos.y, maxWidth: maxWidth ?? undefined }
          : { visibility: "hidden" }
      }
      role="toolbar"
      aria-label={t("editor.ink.active")}
      onPointerDown={startToolbarDrag}
      onPointerMove={moveToolbarDrag}
      onPointerUp={endToolbarDrag}
      onPointerCancel={endToolbarDrag}
    >
      <span className="sujian-ink-grip" title={t("editor.ink.drag")} aria-hidden="true">
        <GripVertical size={14} aria-hidden="true" />
      </span>
      <div className="sujian-ink-toolbar-body">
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
              <div
                className={
                  "sujian-ink-menu" +
                  (menuUp ? " is-up" : "") +
                  (menuRight ? " is-right" : "")
                }
              >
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
              <div
                className={
                  "sujian-ink-menu" +
                  (menuUp ? " is-up" : "") +
                  (menuRight ? " is-right" : "")
                }
              >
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
          >
            <MousePointer2 size={15} aria-hidden="true" />
            <span>{t("editor.ink.done")}</span>
          </button>
          <span className="sujian-ink-divider" />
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
              <div
                className={
                  "sujian-ink-menu" +
                  (menuUp ? " is-up" : "") +
                  (menuRight ? " is-right" : "")
                }
              >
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
              <div
                className={
                  "sujian-ink-menu" +
                  (menuUp ? " is-up" : "") +
                  (menuRight ? " is-right" : "")
                }
              >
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
          <span className="sujian-ink-divider sujian-ink-collapse-divider" />
          <button
            type="button"
            className="sujian-ink-collapse"
            onClick={collapseToFab}
            title={t("editor.ink.collapse")}
            aria-label={t("editor.ink.collapse")}
          >
            <ChevronUp size={15} aria-hidden="true" />
          </button>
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
    </div>
  );
}

