import {
  useCallback,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from "react";

import { t } from "../../locales/zh-CN";
import * as storage from "../../lib/storage";
import { notifyError } from "../../stores/toast-store";
import { InkToolbar, type InkPenKind, type InkTool } from "./InkToolbar";
import {
  INK_LIMITS,
  createInkId,
  parseInkDocument,
  parseInkReference,
  serializeInkDocument,
  type InkDocumentReference,
  type InkColor,
  type InkItem,
  type InkShape,
  type InkShapeKind,
  type InkStroke,
  type InkStrokeTool,
} from "./ink-model";
import {
  clampInkTranslation,
  distanceToBounds,
  expandSelectionToGroups,
  findErasedIds,
  hitItem,
  lassoSelect,
  marqueeSelect,
  pointInBounds,
  translateItem,
  unionBounds,
  type InkBounds,
  type InkPoint2D,
} from "./ink-geometry";
import { INITIAL_INK_HISTORY, inkHistoryReducer } from "./ink-history";
import {
  invalidateInkPaths,
  inkBlendMode,
  readAccentColor,
  renderInkLayer,
  renderLiveLayer,
  renderOverlayLayer,
} from "./ink-render";

export interface InkLayerProps {
  pageId: string;
  visible: boolean;
  interactive: boolean;
  active: boolean;
  onActiveChange: (active: boolean) => void;
  onDirty: () => void;
  onRegisterFlush: (flush: (() => Promise<boolean>) | null) => void;
}

interface InkLayout {
  left: number;
  top: number;
  width: number;
  height: number;
  originY: number;
  contentBounds: InkBounds;
}

const EMPTY_LAYOUT: InkLayout = {
  left: 0,
  top: 0,
  width: 0,
  height: 0,
  originY: 0,
  contentBounds: { minX: 0, minY: 0, maxX: 0, maxY: 0 },
};

/** 与 Rust 端的页面 id 校验保持一致；没有有效 id 的裸 Markdown 页不提供墨迹。 */
const INK_PAGE_ID = /^[A-Za-z0-9_-]{1,64}$/;

interface StrokeDrag {
  kind: "stroke";
  pointerId: number;
  stroke: InkStroke;
  lastTime: number;
}

interface ShapeDrag {
  kind: "shape";
  pointerId: number;
  shape: InkShape;
  startX: number;
  startY: number;
}

interface EraseDrag {
  kind: "erase";
  pointerId: number;
  changed: boolean;
  historyStarted: boolean;
}

interface LassoDrag {
  kind: "lasso";
  pointerId: number;
  points: InkPoint2D[];
}

interface MoveDrag {
  kind: "move";
  pointerId: number;
  startX: number;
  startY: number;
  ids: Set<string>;
  origin: InkItem[];
  bounds: InkBounds | null;
  changed: boolean;
  historyStarted: boolean;
}

interface MarqueeDrag {
  kind: "marquee";
  pointerId: number;
  startX: number;
  startY: number;
  currentX: number;
  currentY: number;
  moved: boolean;
}

type InkDrag = StrokeDrag | ShapeDrag | EraseDrag | LassoDrag | MoveDrag | MarqueeDrag;

/** 连续书写自动成组的窗口：同工具、同色、同粗细，且落笔靠近上一组。 */
const AUTO_GROUP_GAP = 52;
const AUTO_GROUP_WINDOW = 3000;

interface InkGroupHint {
  groupId: string;
  signature: string;
  color: string;
  size: number;
  time: number;
  bounds: InkBounds;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function inkCursorFor(tool: InkTool, selectionCount: number): string {
  if (tool === "eraser") {
    return "none";
  }
  if (tool === "move") {
    return selectionCount > 0 ? "grab" : "default";
  }
  if (tool === "lasso" && selectionCount > 0) {
    return "grab";
  }
  return "crosshair";
}

/** getComputedStyle 的 line-height 可能是 px，也可能是无单位数值。 */
function parseComputedLineHeight(value: string, fontSize: number): number | null {
  const parsed = Number.parseFloat(value);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    return null;
  }
  const ratio = value.trim().endsWith("px") ? parsed / fontSize : parsed;
  return Number.isFinite(ratio) && ratio >= 0.5 && ratio <= 5 ? ratio : null;
}

function findScrollParent(element: HTMLElement): HTMLElement {
  let node = element.parentElement;
  while (node) {
    const style = getComputedStyle(node);
    if (/(auto|scroll)/.test(style.overflowY)) {
      return node;
    }
    node = node.parentElement;
  }
  const scrolling = document.scrollingElement;
  return scrolling instanceof HTMLElement ? scrolling : document.documentElement;
}

export function InkLayer({
  pageId,
  visible,
  interactive,
  active,
  onActiveChange,
  onDirty,
  onRegisterFlush,
}: InkLayerProps) {
  const [history, dispatch] = useReducer(inkHistoryReducer, INITIAL_INK_HISTORY);
  const items = history.items;
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [tool, setTool] = useState<InkTool>("pen");
  const [penKind, setPenKind] = useState<InkPenKind>("pen");
  const [shapeKind, setShapeKind] = useState<InkShapeKind>("line");
  const [color, setColor] = useState<InkColor>("ink");
  const [penSize, setPenSize] = useState(3);
  const [highlighterSize, setHighlighterSize] = useState(18);
  const [eraserSize, setEraserSize] = useState(18);
  const [loading, setLoading] = useState(true);

  const hostRef = useRef<HTMLDivElement>(null);
  const surfaceRef = useRef<HTMLDivElement>(null);
  const penCanvasRef = useRef<HTMLCanvasElement>(null);
  const highlighterCanvasRef = useRef<HTMLCanvasElement>(null);
  const liveCanvasRef = useRef<HTMLCanvasElement>(null);
  const selectionCanvasRef = useRef<HTMLCanvasElement>(null);
  const scrollRef = useRef<HTMLElement | null>(null);
  const layoutRef = useRef<InkLayout>(EMPTY_LAYOUT);
  const referenceRef = useRef<InkDocumentReference>({});
  const dprRef = useRef(1);
  const itemsRef = useRef<InkItem[]>(items);
  const dragRef = useRef<InkDrag | null>(null);
  const liveItemRef = useRef<InkItem | null>(null);
  const liveHighlighterRef = useRef(false);
  const lassoRef = useRef<InkPoint2D[] | null>(null);
  const marqueeRef = useRef<InkBounds | null>(null);
  const eraserRef = useRef<InkPoint2D | null>(null);
  const lastGroupRef = useRef<InkGroupHint | null>(null);
  const nudgeTimeRef = useRef(0);
  const liveFrameRef = useRef<number | null>(null);
  const saveTimerRef = useRef<number | null>(null);
  const saveChainRef = useRef<Promise<boolean> | null>(null);
  const dirtyRef = useRef(false);
  const revisionRef = useRef(0);
  const onDirtyRef = useRef(onDirty);

  itemsRef.current = items;
  onDirtyRef.current = onDirty;

  const selectedItems = useMemo(
    () => items.filter((item) => selectedIds.has(item.id)),
    [items, selectedIds],
  );
  const selectionBounds = useMemo(() => unionBounds(selectedItems), [selectedItems]);

  const currentSize =
    tool === "eraser" ? eraserSize : tool === "highlighter" ? highlighterSize : penSize;
  const sizePresets =
    tool === "eraser" ? [10, 18, 28] : tool === "highlighter" ? [12, 20, 30] : [2, 4, 7];
  const inkEnabled = INK_PAGE_ID.test(pageId);

  /**
   * 记录落笔时正文的宽度和排版。导出 HTML 时只有在同宽度、同字号下重排，
   * 手写坐标才能继续落在原来的文字上。
   */
  const measureReference = useCallback((): InkDocumentReference => {
    const reference: InkDocumentReference = { ...referenceRef.current };
    const width = layoutRef.current.width;
    if (Number.isFinite(width) && width >= 1) {
      reference.width = width;
    }
    const content = hostRef.current?.parentElement?.querySelector<HTMLElement>(
      ".sujian-editor",
    );
    if (!content) {
      return reference;
    }
    const style = getComputedStyle(content);
    const fontSize = Number.parseFloat(style.fontSize);
    if (Number.isFinite(fontSize) && fontSize > 0) {
      reference.fontSize = fontSize;
      const lineHeight = parseComputedLineHeight(style.lineHeight, fontSize);
      if (lineHeight !== null) {
        reference.lineHeight = lineHeight;
      }
    }
    const fontFamily = style.fontFamily.trim();
    if (fontFamily) {
      reference.fontFamily = fontFamily;
    }
    return reference;
  }, []);

  const saveNow = useCallback(async (): Promise<boolean> => {
    if (!inkEnabled) {
      return true;
    }
    if (saveTimerRef.current !== null) {
      window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    if (saveChainRef.current) {
      await saveChainRef.current;
    }
    if (!dirtyRef.current) {
      return true;
    }
    const revision = revisionRef.current;
    const reference = measureReference();
    referenceRef.current = reference;
    const documentToSave = serializeInkDocument(itemsRef.current, reference);
    dirtyRef.current = false;
    const task = (async () => {
      try {
        await storage.inkSave(pageId, documentToSave);
        return true;
      } catch (error) {
        dirtyRef.current = true;
        notifyError(t("editor.ink.saveFailed"), error);
        return false;
      }
    })();
    saveChainRef.current = task;
    const ok = await task;
    if (saveChainRef.current === task) {
      saveChainRef.current = null;
    }
    if (ok && revisionRef.current !== revision) {
      dirtyRef.current = true;
    }
    return ok;
  }, [inkEnabled, measureReference, pageId]);

  const scheduleSave = useCallback(() => {
    if (saveTimerRef.current !== null) {
      window.clearTimeout(saveTimerRef.current);
    }
    saveTimerRef.current = window.setTimeout(() => {
      saveTimerRef.current = null;
      void saveNow();
    }, 700);
  }, [saveNow]);

  const markChanged = useCallback(() => {
    dirtyRef.current = true;
    revisionRef.current += 1;
    onDirtyRef.current();
    scheduleSave();
  }, [scheduleSave]);

  useEffect(() => {
    onRegisterFlush(saveNow);
    return () => onRegisterFlush(null);
  }, [onRegisterFlush, saveNow]);

  useEffect(() => {
    return () => {
      if (saveTimerRef.current !== null) {
        window.clearTimeout(saveTimerRef.current);
      }
      if (dirtyRef.current) {
        void saveNow();
      }
    };
  }, [saveNow]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    invalidateInkPaths();
    lastGroupRef.current = null;
    nudgeTimeRef.current = 0;
    if (!inkEnabled) {
      itemsRef.current = [];
      referenceRef.current = {};
      dispatch({ type: "load", items: [] });
      setSelectedIds(new Set());
      setLoading(false);
      return;
    }
    storage
      .inkLoad(pageId)
      .then((file) => {
        if (cancelled) {
          return;
        }
        const next = file ? parseInkDocument(file.data) : [];
        referenceRef.current = file ? parseInkReference(file.data) : {};
        itemsRef.current = next;
        dispatch({ type: "load", items: next });
        setSelectedIds(new Set());
        setLoading(false);
      })
      .catch((error) => {
        if (cancelled) {
          return;
        }
        itemsRef.current = [];
        referenceRef.current = {};
        dispatch({ type: "load", items: [] });
        setLoading(false);
        notifyError(t("editor.ink.loadFailed"), error);
      });
    return () => {
      cancelled = true;
    };
  }, [inkEnabled, pageId]);

  useEffect(() => {
    if (!interactive && active) {
      onActiveChange(false);
      void saveNow();
    }
  }, [active, interactive, onActiveChange, saveNow]);

  useEffect(() => {
    if (!active) {
      return;
    }
    const frame = window.requestAnimationFrame(() => {
      surfaceRef.current?.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [active]);

  useEffect(() => {
    if (selectedIds.size === 0) {
      return;
    }
    const alive = new Set(items.map((item) => item.id));
    let changed = false;
    const next = new Set<string>();
    for (const id of selectedIds) {
      if (alive.has(id)) {
        next.add(id);
      } else {
        changed = true;
      }
    }
    if (changed) {
      setSelectedIds(next);
    }
  }, [items, selectedIds]);

  // 换了一组选中对象后，方向键微调应开始新的一步撤销。
  useEffect(() => {
    nudgeTimeRef.current = 0;
  }, [selectedIds]);

  const clearLive = useCallback(() => {
    const geometry = { ...layoutRef.current, dpr: dprRef.current };
    if (geometry.width < 1 || geometry.height < 1) {
      return;
    }
    renderLiveLayer(liveCanvasRef.current, null, geometry);
  }, []);

  const scheduleLive = useCallback(() => {
    if (liveFrameRef.current !== null) {
      return;
    }
    liveFrameRef.current = window.requestAnimationFrame(() => {
      liveFrameRef.current = null;
      const item = liveItemRef.current;
      if (!item) {
        return;
      }
      const geometry = { ...layoutRef.current, dpr: dprRef.current };
      if (geometry.width < 1 || geometry.height < 1) {
        return;
      }
      // 实时笔画在不断追加采样点，路径缓存必须随帧失效，否则会只画出最早的几段。
      invalidateInkPaths([item.id]);
      renderLiveLayer(liveCanvasRef.current, item, geometry);
    });
  }, []);

  const redrawCommitted = useCallback(() => {
    if (!visible) {
      return;
    }
    const geometry = { ...layoutRef.current, dpr: dprRef.current };
    if (geometry.width < 1 || geometry.height < 1) {
      return;
    }
    renderInkLayer(penCanvasRef.current, itemsRef.current, geometry, "pen");
    renderInkLayer(highlighterCanvasRef.current, itemsRef.current, geometry, "highlighter");
  }, [visible]);

  const redrawOverlay = useCallback(() => {
    if (!visible) {
      return;
    }
    const geometry = { ...layoutRef.current, dpr: dprRef.current };
    if (geometry.width < 1 || geometry.height < 1) {
      return;
    }
    renderOverlayLayer(selectionCanvasRef.current, {
      ...geometry,
      items: itemsRef.current,
      selectedIds,
      lasso: lassoRef.current,
      marquee: marqueeRef.current,
      eraser: eraserRef.current,
      eraserRadius: eraserSize / 2,
      accent: readAccentColor(),
    });
  }, [eraserSize, selectedIds, visible]);

  const redrawRef = useRef<() => void>(() => undefined);
  redrawRef.current = () => {
    redrawCommitted();
    redrawOverlay();
  };

  const updateLayout = useCallback(() => {
    const host = hostRef.current;
    if (!host) {
      return;
    }
    const surface = host.parentElement;
    if (!surface || !visible) {
      host.style.display = "none";
      return;
    }
    const editorRect = surface.getBoundingClientRect();
    if (editorRect.width < 2 || editorRect.height < 2) {
      host.style.display = "none";
      return;
    }
    // 只覆盖正文区域，避免手写层压住底部的状态栏与保存按钮。
    const content = surface.querySelector<HTMLElement>(".sujian-editor");
    const contentRect = content ? content.getBoundingClientRect() : editorRect;
    if (contentRect.height < 2) {
      host.style.display = "none";
      return;
    }
    const scroller = scrollRef.current ?? findScrollParent(surface);
    scrollRef.current = scroller;
    const scrollerRect =
      scroller === document.documentElement
        ? { top: 0, left: 0, bottom: window.innerHeight, right: window.innerWidth }
        : scroller.getBoundingClientRect();
    const top = Math.max(editorRect.top, scrollerRect.top);
    const bottom = Math.min(contentRect.bottom, scrollerRect.bottom);
    const left = Math.max(editorRect.left, scrollerRect.left);
    const right = Math.min(editorRect.right, scrollerRect.right);
    const width = right - left;
    const height = bottom - top;
    if (width < 4 || height < 4) {
      host.style.display = "none";
      return;
    }
    host.style.display = "block";
    host.style.left = Math.round(left) + "px";
    host.style.top = Math.round(top) + "px";
    host.style.width = Math.round(width) + "px";
    host.style.height = Math.round(height) + "px";
    dprRef.current = Math.min(window.devicePixelRatio || 1, 2);
    layoutRef.current = {
      left,
      top,
      width,
      height,
      originY: top - editorRect.top,
      contentBounds: {
        minX: contentRect.left - left,
        minY: contentRect.top - editorRect.top,
        maxX: contentRect.right - left,
        maxY: contentRect.bottom - editorRect.top,
      },
    };
    redrawRef.current();
  }, [visible]);

  const updateLayoutRef = useRef(updateLayout);
  updateLayoutRef.current = updateLayout;

  useEffect(() => {
    const host = hostRef.current;
    const surface = host?.parentElement;
    if (!host || !surface) {
      return;
    }
    let disposed = false;
    let frame: number | null = null;
    const schedule = () => {
      if (frame !== null) {
        return;
      }
      frame = window.requestAnimationFrame(() => {
        frame = null;
        if (!disposed) {
          updateLayoutRef.current();
        }
      });
    };
    const scroller = findScrollParent(surface);
    scrollRef.current = scroller;
    scroller.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    const observer = new ResizeObserver(schedule);
    observer.observe(surface);
    observer.observe(scroller);
    if (document.fonts) {
      void document.fonts.ready.then(schedule).catch(() => undefined);
    }
    schedule();
    return () => {
      disposed = true;
      if (frame !== null) {
        window.cancelAnimationFrame(frame);
      }
      scroller.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
      observer.disconnect();
    };
  }, []);

  useEffect(() => {
    if (visible) {
      updateLayoutRef.current();
    } else {
      const host = hostRef.current;
      if (host) {
        host.style.display = "none";
      }
    }
  }, [visible]);

  useEffect(() => {
    redrawCommitted();
    redrawOverlay();
  }, [items, selectedIds, tool, redrawCommitted, redrawOverlay]);

  useEffect(() => {
    const observer = new MutationObserver(() => {
      redrawRef.current();
    });
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-theme", "data-style", "data-density"],
    });
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const surface = surfaceRef.current;
    if (!surface) {
      return;
    }
    if (!active) {
      surface.style.cursor = "";
    } else {
      surface.style.cursor = inkCursorFor(tool, selectedIds.size);
    }
  }, [active, selectedIds, tool]);

  const pointFromClient = useCallback((clientX: number, clientY: number): InkPoint2D => {
    const layout = layoutRef.current;
    return {
      x: clamp(clientX - layout.left, 0, layout.width),
      y: clamp(clientY - layout.top, 0, layout.height) + layout.originY,
    };
  }, []);

  const pressureFor = useCallback(
    (
      event: PointerEvent,
      point: InkPoint2D,
      last: { x: number; y: number; time: number } | null,
    ): number => {
      if (event.pointerType === "pen" && event.pressure > 0) {
        return clamp(event.pressure, 0.05, 1);
      }
      if (!last) {
        return 0.6;
      }
      const now = performance.now();
      const deltaTime = Math.max(1, now - last.time);
      const speed = Math.hypot(point.x - last.x, point.y - last.y) / deltaTime;
      return clamp(0.9 - speed * 0.42, 0.22, 0.9);
    },
    [],
  );

  /** 连续书写自动分组：同工具、同色、同粗细，且落笔靠近上一组。 */
  const nextGroupId = useCallback(
    (signature: string, inkColor: string, size: number, point: InkPoint2D): string => {
      const last = lastGroupRef.current;
      if (
        last &&
        performance.now() - last.time <= AUTO_GROUP_WINDOW &&
        last.signature === signature &&
        last.color === inkColor &&
        Math.abs(last.size - size) < 0.01 &&
        distanceToBounds(point.x, point.y, last.bounds) <= AUTO_GROUP_GAP
      ) {
        return last.groupId;
      }
      return createInkId("g");
    },
    [],
  );

  const rememberGroup = useCallback((item: InkItem, signature: string) => {
    if (!item.groupId) {
      return;
    }
    // 记整组当前的包围盒，而不是最后一笔的包围盒；连续书写时新笔画
    // 可以靠近组内任意一部分继续成组。
    const bounds = unionBounds(
      itemsRef.current.filter((candidate) => candidate.groupId === item.groupId),
    );
    if (!bounds) {
      return;
    }
    lastGroupRef.current = {
      groupId: item.groupId,
      signature,
      color: item.color,
      size: item.size,
      time: performance.now(),
      bounds,
    };
  }, []);

  /** 选中任意一笔时，整组一起选中；旧数据没有 groupId，行为不变。 */
  const applySelection = useCallback((ids: ReadonlySet<string>) => {
    setSelectedIds(expandSelectionToGroups(itemsRef.current, ids));
  }, []);

  const beginMoveDrag = useCallback(
    (point: InkPoint2D, pointerId: number, ids: ReadonlySet<string>): boolean => {
      const moving = itemsRef.current.filter((item) => ids.has(item.id));
      const bounds = unionBounds(moving);
      if (!bounds) {
        return false;
      }
      dragRef.current = {
        kind: "move",
        pointerId,
        startX: point.x,
        startY: point.y,
        ids: new Set(ids),
        origin: itemsRef.current,
        bounds,
        changed: false,
        historyStarted: false,
      };
      return true;
    },
    [],
  );

  const beginMarqueeDrag = useCallback((point: InkPoint2D, pointerId: number) => {
    marqueeRef.current = null;
    dragRef.current = {
      kind: "marquee",
      pointerId,
      startX: point.x,
      startY: point.y,
      currentX: point.x,
      currentY: point.y,
      moved: false,
    };
  }, []);

  const beginStroke = useCallback(
    (point: InkPoint2D, event: PointerEvent) => {
      const strokeTool: InkStrokeTool = tool === "highlighter" ? "highlighter" : penKind;
      const size = tool === "highlighter" ? highlighterSize : penSize;
      const groupId = nextGroupId(strokeTool, color, size, point);
      const stroke: InkStroke = {
        id: createInkId(tool === "highlighter" ? "hl" : "s"),
        groupId,
        type: "stroke",
        tool: strokeTool,
        color,
        size,
        points: [
          [
            point.x,
            point.y,
            pressureFor(event, point, null),
          ],
        ],
      };
      dragRef.current = {
        kind: "stroke",
        pointerId: event.pointerId,
        stroke,
        lastTime: performance.now(),
      };
      liveItemRef.current = stroke;
      liveHighlighterRef.current = tool === "highlighter";
      const canvas = liveCanvasRef.current;
      if (canvas) {
        canvas.style.mixBlendMode = tool === "highlighter" ? inkBlendMode() : "normal";
      }
      scheduleLive();
    },
    [
      color,
      highlighterSize,
      nextGroupId,
      penKind,
      penSize,
      pressureFor,
      scheduleLive,
      tool,
    ],
  );

  const appendStrokePoint = useCallback(
    (event: PointerEvent) => {
      const drag = dragRef.current;
      if (!drag || drag.kind !== "stroke") {
        return;
      }
      const point = pointFromClient(event.clientX, event.clientY);
      const last = drag.stroke.points[drag.stroke.points.length - 1];
      if (last && Math.hypot(point.x - last[0], point.y - last[1]) < 0.6) {
        return;
      }
      if (drag.stroke.points.length >= INK_LIMITS.maxPoints) {
        return;
      }
      const pressure = pressureFor(
        event,
        point,
        last ? { x: last[0], y: last[1], time: drag.lastTime } : null,
      );
      drag.stroke.points.push([point.x, point.y, pressure]);
      drag.lastTime = performance.now();
      scheduleLive();
    },
    [pointFromClient, pressureFor, scheduleLive],
  );

  const beginShape = useCallback(
    (point: InkPoint2D, event: PointerEvent) => {
      const groupId = nextGroupId("shape:" + shapeKind, color, penSize, point);
      const shape: InkShape = {
        id: createInkId("sh"),
        groupId,
        type: "shape",
        shape: shapeKind,
        color,
        size: penSize,
        x1: point.x,
        y1: point.y,
        x2: point.x,
        y2: point.y,
      };
      dragRef.current = {
        kind: "shape",
        pointerId: event.pointerId,
        shape,
        startX: point.x,
        startY: point.y,
      };
      liveItemRef.current = shape;
      liveHighlighterRef.current = false;
      const canvas = liveCanvasRef.current;
      if (canvas) {
        canvas.style.mixBlendMode = "normal";
      }
      scheduleLive();
    },
    [color, nextGroupId, penSize, scheduleLive, shapeKind],
  );

  const eraseAt = useCallback(
    (point: InkPoint2D, drag: EraseDrag) => {
      const hits = findErasedIds(itemsRef.current, point.x, point.y, eraserSize / 2);
      if (hits.size === 0) {
        return;
      }
      if (!drag.historyStarted) {
        dispatch({ type: "begin" });
        drag.historyStarted = true;
      }
      const next = itemsRef.current.filter((item) => !hits.has(item.id));
      itemsRef.current = next;
      invalidateInkPaths(hits);
      dispatch({ type: "update", items: next });
      drag.changed = true;
      lastGroupRef.current = null;
      setSelectedIds((previous) => {
        let changed = false;
        const nextSelection = new Set<string>();
        for (const id of previous) {
          if (hits.has(id)) {
            changed = true;
          } else {
            nextSelection.add(id);
          }
        }
        return changed ? nextSelection : previous;
      });
      redrawOverlay();
    },
    [eraserSize, redrawOverlay],
  );

  const handlePointerDown = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      if (!active || loading || dragRef.current) {
        return;
      }
      if (event.pointerType === "mouse" && event.button !== 0) {
        return;
      }
      event.preventDefault();
      event.currentTarget.focus({ preventScroll: true });
      event.currentTarget.setPointerCapture(event.pointerId);
      const point = pointFromClient(event.clientX, event.clientY);
      if (tool === "eraser") {
        const drag: EraseDrag = {
          kind: "erase",
          pointerId: event.pointerId,
          changed: false,
          historyStarted: false,
        };
        dragRef.current = drag;
        eraserRef.current = point;
        eraseAt(point, drag);
        redrawOverlay();
        return;
      }
      if (tool === "lasso") {
        if (selectionBounds && pointInBounds(point.x, point.y, selectionBounds, 6)) {
          if (beginMoveDrag(point, event.pointerId, selectedIds)) {
            event.currentTarget.style.cursor = "grabbing";
            return;
          }
        }
        setSelectedIds(new Set());
        const points = [point];
        lassoRef.current = points;
        dragRef.current = { kind: "lasso", pointerId: event.pointerId, points };
        redrawOverlay();
        return;
      }
      if (tool === "move") {
        const onSelection =
          selectionBounds && pointInBounds(point.x, point.y, selectionBounds, 6);
        if (
          onSelection &&
          beginMoveDrag(point, event.pointerId, selectedIds)
        ) {
          event.currentTarget.style.cursor = "grabbing";
          return;
        }
        const hit = [...itemsRef.current]
          .reverse()
          .find((item) => hitItem(item, point.x, point.y, 4));
        if (hit) {
          const ids = expandSelectionToGroups(
            itemsRef.current,
            new Set([hit.id]),
          );
          applySelection(ids);
          if (beginMoveDrag(point, event.pointerId, ids)) {
            event.currentTarget.style.cursor = "grabbing";
            return;
          }
        }
        applySelection(new Set());
        beginMarqueeDrag(point, event.pointerId);
        event.currentTarget.style.cursor = "crosshair";
        redrawOverlay();
        return;
      }
      if (selectedIds.size > 0) {
        setSelectedIds(new Set());
      }
      if (tool === "shape") {
        beginShape(point, event.nativeEvent);
        return;
      }
      beginStroke(point, event.nativeEvent);
    },
    [
      active,
      applySelection,
      beginMarqueeDrag,
      beginMoveDrag,
      beginShape,
      beginStroke,
      eraseAt,
      loading,
      pointFromClient,
      redrawOverlay,
      selectedIds,
      selectionBounds,
      tool,
    ],
  );

  const handlePointerMove = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      if (!active) {
        return;
      }
      const point = pointFromClient(event.clientX, event.clientY);
      const drag = dragRef.current;
      if (!drag) {
        if (tool === "eraser") {
          eraserRef.current = point;
          redrawOverlay();
        }
        return;
      }
      if (drag.pointerId !== event.pointerId) {
        return;
      }
      event.preventDefault();
      if (drag.kind === "stroke") {
        const native = event.nativeEvent;
        const coalesced =
          typeof native.getCoalescedEvents === "function" ? native.getCoalescedEvents() : [];
        const samples = coalesced.length > 0 ? coalesced : [native];
        for (const sample of samples) {
          appendStrokePoint(sample);
        }
        return;
      }
      if (drag.kind === "shape") {
        drag.shape.x2 = point.x;
        drag.shape.y2 = point.y;
        scheduleLive();
        return;
      }
      if (drag.kind === "erase") {
        eraserRef.current = point;
        eraseAt(point, drag);
        return;
      }
      if (drag.kind === "lasso") {
        const last = drag.points[drag.points.length - 1];
        if (!last || Math.hypot(point.x - last.x, point.y - last.y) >= 2) {
          drag.points.push(point);
          lassoRef.current = drag.points;
          redrawOverlay();
        }
        return;
      }
      if (drag.kind === "marquee") {
        drag.currentX = point.x;
        drag.currentY = point.y;
        if (Math.hypot(point.x - drag.startX, point.y - drag.startY) >= 2) {
          drag.moved = true;
        }
        marqueeRef.current = drag.moved
          ? {
              minX: Math.min(drag.startX, point.x),
              minY: Math.min(drag.startY, point.y),
              maxX: Math.max(drag.startX, point.x),
              maxY: Math.max(drag.startY, point.y),
            }
          : null;
        redrawOverlay();
        return;
      }
      const rawDx = point.x - drag.startX;
      const rawDy = point.y - drag.startY;
      const { dx, dy } = clampInkTranslation(
        drag.bounds,
        rawDx,
        rawDy,
        layoutRef.current.contentBounds,
      );
      if (Math.abs(dx) < 0.3 && Math.abs(dy) < 0.3) {
        return;
      }
      if (!drag.historyStarted) {
        dispatch({ type: "begin" });
        drag.historyStarted = true;
      }
      const next = drag.origin.map((item) =>
        drag.ids.has(item.id) ? translateItem(item, dx, dy) : item,
      );
      itemsRef.current = next;
      invalidateInkPaths(drag.ids);
      drag.changed = true;
      dispatch({ type: "update", items: next });
      redrawRef.current();
    },
    [
      active,
      appendStrokePoint,
      eraseAt,
      pointFromClient,
      redrawOverlay,
      scheduleLive,
      tool,
    ],
  );

  const finishDrag = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      const drag = dragRef.current;
      if (!drag || drag.pointerId !== event.pointerId) {
        return;
      }
      event.preventDefault();
      dragRef.current = null;
      if (drag.kind === "stroke") {
        if (drag.stroke.points.length === 1) {
          const point = drag.stroke.points[0];
          if (point) {
            drag.stroke.points.push([point[0] + 0.01, point[1] + 0.01, point[2]]);
          }
        }
        const next = [...itemsRef.current, drag.stroke];
        itemsRef.current = next;
        invalidateInkPaths([drag.stroke.id]);
        dispatch({ type: "commit", items: next });
        rememberGroup(drag.stroke, drag.stroke.tool);
        markChanged();
      } else if (drag.kind === "shape") {
        if (
          Math.hypot(drag.shape.x2 - drag.shape.x1, drag.shape.y2 - drag.shape.y1) >= 2
        ) {
          const next = [...itemsRef.current, drag.shape];
          itemsRef.current = next;
          dispatch({ type: "commit", items: next });
          rememberGroup(drag.shape, "shape:" + drag.shape.shape);
          markChanged();
        }
      } else if (drag.kind === "erase") {
        eraserRef.current = null;
        if (drag.changed) {
          markChanged();
        }
        redrawOverlay();
      } else if (drag.kind === "lasso") {
        const selected =
          drag.points.length >= 3 ? lassoSelect(itemsRef.current, drag.points) : new Set<string>();
        const expanded = expandSelectionToGroups(itemsRef.current, selected);
        setSelectedIds(expanded);
        lassoRef.current = null;
        redrawOverlay();
        if (surfaceRef.current) {
          surfaceRef.current.style.cursor = inkCursorFor(tool, expanded.size);
        }
      } else if (drag.kind === "marquee") {
        const bounds: InkBounds = {
          minX: Math.min(drag.startX, drag.currentX),
          minY: Math.min(drag.startY, drag.currentY),
          maxX: Math.max(drag.startX, drag.currentX),
          maxY: Math.max(drag.startY, drag.currentY),
        };
        const selected = drag.moved ? marqueeSelect(itemsRef.current, bounds) : new Set<string>();
        const expanded = expandSelectionToGroups(itemsRef.current, selected);
        setSelectedIds(expanded);
        marqueeRef.current = null;
        redrawOverlay();
        if (surfaceRef.current) {
          surfaceRef.current.style.cursor = inkCursorFor(tool, expanded.size);
        }
      } else {
        if (drag.changed) {
          markChanged();
          lastGroupRef.current = null;
          nudgeTimeRef.current = 0;
        }
        redrawOverlay();
        if (surfaceRef.current) {
          surfaceRef.current.style.cursor = inkCursorFor("move", drag.ids.size);
        }
      }
      liveItemRef.current = null;
      liveHighlighterRef.current = false;
      clearLive();
      if (event.currentTarget.hasPointerCapture(event.pointerId)) {
        event.currentTarget.releasePointerCapture(event.pointerId);
      }
    },
    [clearLive, markChanged, redrawOverlay, rememberGroup, tool],
  );

  const cancelDrag = useCallback(() => {
    const drag = dragRef.current;
    dragRef.current = null;
    liveItemRef.current = null;
    liveHighlighterRef.current = false;
    lassoRef.current = null;
    marqueeRef.current = null;
    eraserRef.current = null;
    clearLive();
    if (drag && (drag.kind === "erase" || drag.kind === "move") && drag.changed) {
      markChanged();
      lastGroupRef.current = null;
      nudgeTimeRef.current = 0;
    }
    if (surfaceRef.current) {
      surfaceRef.current.style.cursor = active ? inkCursorFor(tool, selectedIds.size) : "";
    }
    redrawOverlay();
  }, [active, clearLive, markChanged, redrawOverlay, selectedIds.size, tool]);

  const handlePointerCancel = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      if (dragRef.current?.pointerId === event.pointerId) {
        cancelDrag();
      }
    },
    [cancelDrag],
  );

  const handlePointerLeave = useCallback(() => {
    if (dragRef.current) {
      return;
    }
    if (eraserRef.current) {
      eraserRef.current = null;
      redrawOverlay();
    }
  }, [redrawOverlay]);

  /** 方向键微调；650ms 内的连续按键合并成一步撤销。 */
  const nudgeSelection = useCallback(
    (dx: number, dy: number) => {
      if (selectedIds.size === 0 || dragRef.current) {
        return;
      }
      const moving = itemsRef.current.filter((item) => selectedIds.has(item.id));
      const bounds = unionBounds(moving);
      const { dx: moveX, dy: moveY } = clampInkTranslation(
        bounds,
        dx,
        dy,
        layoutRef.current.contentBounds,
      );
      if (moveX === 0 && moveY === 0) {
        return;
      }
      const now = performance.now();
      if (now - nudgeTimeRef.current > 650) {
        dispatch({ type: "begin" });
      }
      nudgeTimeRef.current = now;
      const next = itemsRef.current.map((item) =>
        selectedIds.has(item.id) ? translateItem(item, moveX, moveY) : item,
      );
      itemsRef.current = next;
      invalidateInkPaths(selectedIds);
      dispatch({ type: "update", items: next });
      lastGroupRef.current = null;
      markChanged();
      redrawRef.current();
    },
    [markChanged, selectedIds],
  );

  const deleteSelection = useCallback(() => {
    if (selectedIds.size === 0 || dragRef.current) {
      return;
    }
    const ids = selectedIds;
    const next = itemsRef.current.filter((item) => !ids.has(item.id));
    itemsRef.current = next;
    invalidateInkPaths(ids);
    dispatch({ type: "commit", items: next });
    setSelectedIds(new Set());
    lastGroupRef.current = null;
    nudgeTimeRef.current = 0;
    markChanged();
  }, [markChanged, selectedIds]);

  const undo = useCallback(() => {
    if (dragRef.current) {
      return;
    }
    const previous = history.past[history.past.length - 1];
    if (!previous) {
      return;
    }
    itemsRef.current = previous;
    dispatch({ type: "undo" });
    invalidateInkPaths();
    setSelectedIds(new Set());
    lastGroupRef.current = null;
    nudgeTimeRef.current = 0;
    markChanged();
  }, [history.past, markChanged]);

  const redo = useCallback(() => {
    if (dragRef.current) {
      return;
    }
    const next = history.future[0];
    if (!next) {
      return;
    }
    itemsRef.current = next;
    dispatch({ type: "redo" });
    invalidateInkPaths();
    setSelectedIds(new Set());
    lastGroupRef.current = null;
    nudgeTimeRef.current = 0;
    markChanged();
  }, [history.future, markChanged]);

  const clearAll = useCallback(() => {
    if (itemsRef.current.length === 0) {
      return;
    }
    itemsRef.current = [];
    invalidateInkPaths();
    dispatch({ type: "commit", items: [] });
    setSelectedIds(new Set());
    lastGroupRef.current = null;
    nudgeTimeRef.current = 0;
    markChanged();
  }, [markChanged]);

  const selectTool = useCallback((next: InkTool) => {
    setTool(next);
    lastGroupRef.current = null;
    nudgeTimeRef.current = 0;
    if (next !== "lasso" && next !== "move") {
      setSelectedIds(new Set());
    }
  }, []);

  const selectPenKind = useCallback((kind: InkPenKind) => {
    setPenKind(kind);
    setTool(kind);
    lastGroupRef.current = null;
    nudgeTimeRef.current = 0;
    setSelectedIds(new Set());
  }, []);

  const chooseColor = useCallback(
    (next: InkColor) => {
      setColor(next);
      lastGroupRef.current = null;
      if (selectedIds.size === 0) {
        return;
      }
      const nextItems = itemsRef.current.map((item) =>
        selectedIds.has(item.id) ? { ...item, color: next } : item,
      );
      itemsRef.current = nextItems;
      dispatch({ type: "commit", items: nextItems });
      markChanged();
    },
    [markChanged, selectedIds],
  );

  const chooseSize = useCallback(
    (size: number) => {
      lastGroupRef.current = null;
      if (tool === "eraser") {
        setEraserSize(size);
      } else if (tool === "highlighter") {
        setHighlighterSize(size);
      } else {
        setPenSize(size);
      }
    },
    [tool],
  );

  const exit = useCallback(() => {
    cancelDrag();
    setSelectedIds(new Set());
    lastGroupRef.current = null;
    nudgeTimeRef.current = 0;
    onActiveChange(false);
    void saveNow();
  }, [cancelDrag, onActiveChange, saveNow]);

  const enter = useCallback(() => {
    if (!interactive || loading) {
      return;
    }
    lastGroupRef.current = null;
    nudgeTimeRef.current = 0;
    onActiveChange(true);
  }, [interactive, loading, onActiveChange]);

  useEffect(() => {
    if (!active) {
      return;
    }
    const handler = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing) {
        return;
      }
      const target = event.target;
      if (
        target instanceof Element &&
        target.closest(
          "input, textarea, [contenteditable='true'], [role='dialog'], .sujian-draw-overlay, .sujian-mindmap-overlay",
        )
      ) {
        return;
      }
      if ((event.ctrlKey || event.metaKey) && !event.altKey) {
        const key = event.key.toLowerCase();
        if (key === "z") {
          event.preventDefault();
          if (event.shiftKey) {
            redo();
          } else {
            undo();
          }
          return;
        }
        if (key === "y") {
          event.preventDefault();
          redo();
          return;
        }
      }
      const nudge: Record<string, [number, number]> = {
        ArrowLeft: [-1, 0],
        ArrowRight: [1, 0],
        ArrowUp: [0, -1],
        ArrowDown: [0, 1],
      };
      const direction = nudge[event.key];
      if (direction && selectedIds.size > 0) {
        event.preventDefault();
        const step = event.shiftKey ? 10 : 1;
        nudgeSelection(direction[0] * step, direction[1] * step);
        return;
      }
      if (event.key === "Escape") {
        event.preventDefault();
        if (dragRef.current) {
          cancelDrag();
          return;
        }
        if (selectedIds.size > 0) {
          nudgeTimeRef.current = 0;
          setSelectedIds(new Set());
          return;
        }
        exit();
        return;
      }
      if (event.key === "Delete" || event.key === "Backspace") {
        if (selectedIds.size > 0) {
          event.preventDefault();
          deleteSelection();
        }
        return;
      }
      if (!event.ctrlKey && !event.metaKey && !event.altKey) {
        const key = event.key.toLowerCase();
        if (key === "p") {
          event.preventDefault();
          selectPenKind("pen");
        } else if (key === "b") {
          event.preventDefault();
          selectPenKind("ballpoint");
        } else if (key === "h") {
          event.preventDefault();
          selectTool("highlighter");
        } else if (key === "e") {
          event.preventDefault();
          selectTool("eraser");
        } else if (key === "l") {
          event.preventDefault();
          selectTool("lasso");
        } else if (key === "v") {
          event.preventDefault();
          selectTool("move");
        } else if (key === "s") {
          event.preventDefault();
          selectTool("shape");
        }
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [
    active,
    cancelDrag,
    deleteSelection,
    exit,
    nudgeSelection,
    redo,
    selectPenKind,
    selectTool,
    selectedIds.size,
    undo,
  ]);

  return (
    <div
      ref={hostRef}
      className="sujian-ink-host"
      aria-hidden={!visible}
      data-ink-active={active ? "true" : "false"}
    >
      <canvas
        ref={penCanvasRef}
        className="sujian-ink-canvas sujian-ink-pen"
        aria-hidden="true"
      />
      <canvas
        ref={highlighterCanvasRef}
        className="sujian-ink-canvas sujian-ink-highlighter"
        aria-hidden="true"
      />
      <canvas
        ref={liveCanvasRef}
        className="sujian-ink-canvas sujian-ink-live"
        aria-hidden="true"
      />
      <canvas
        ref={selectionCanvasRef}
        className="sujian-ink-canvas sujian-ink-selection"
        aria-hidden="true"
      />
      <div
        ref={surfaceRef}
        className={
          "sujian-ink-surface" +
          (active ? " is-active" : "") +
          (tool === "move" ? " is-move" : "") +
          (tool === "eraser" ? " is-eraser" : "") +
          (tool === "lasso" && selectedIds.size > 0 ? " is-lasso" : "")
        }
        tabIndex={active ? 0 : -1}
        aria-label={active ? t("editor.ink.active") : undefined}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={finishDrag}
        onPointerCancel={handlePointerCancel}
        onPointerLeave={handlePointerLeave}
        onLostPointerCapture={handlePointerCancel}
      />
      <InkToolbar
        active={active}
        interactive={interactive && inkEnabled}
        loading={loading}
        tool={tool}
        penKind={penKind}
        shapeKind={shapeKind}
        color={color}
        size={currentSize}
        sizePresets={sizePresets}
        canUndo={history.past.length > 0}
        canRedo={history.future.length > 0}
        selectionCount={selectedIds.size}
        onEnter={enter}
        onExit={exit}
        onTool={selectTool}
        onPenKind={selectPenKind}
        onShapeKind={setShapeKind}
        onColor={chooseColor}
        onSize={chooseSize}
        onUndo={undo}
        onRedo={redo}
        onClear={clearAll}
      />
    </div>
  );
}

