import {
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import type { PDFDocumentProxy, PDFPageProxy, RenderTask } from "pdfjs-dist";
import {
  inkBlendMode,
  invalidateInkPaths,
  renderInkLayer,
  renderLiveLayer,
  renderSelectionLayer,
  type InkCanvasGeometry,
} from "../../blocks/ink/ink-render";
import {
  isInkShape,
  isInkStroke,
  type InkItem,
  type InkPoint,
  type InkShape,
  type InkShapeKind,
  type InkShapeStyle,
  type InkStroke,
} from "../../blocks/ink/ink-model";
import {
  constrainShapePoint,
  isOpenShapeKind,
  resizeShapePixels,
  shapeBox,
  shapeHandles,
  shapePathData,
  translateShape,
} from "../../blocks/ink/ink-shape";
import type {
  PdfMarkup,
  PdfNote,
  PdfPageAnnotations,
  PdfRect,
  PdfTool,
} from "./pdf-model";
import { t } from "../../locales/zh-CN";
import {
  PDF_MARKUP_FILL,
  PDF_MARKUP_LABEL,
  PDF_MARKUP_PEN,
  PDF_MARKUP_STROKE,
} from "./pdf-model";
import {
  inkAnchorY,
  markupAnchorPoint,
  markupAnchorY,
  pageBadgeTops,
} from "./pdf-annotation-view";
import {
  hitTestItems,
  hitTestTopItem,
  inkSizeFromScreen,
  makeShape,
  makeStroke,
  normalizedPoint,
  removeItems,
  toPixelItem,
  toPixelItems,
} from "./pdf-ink";
import { pdfjsLib } from "./pdf-runtime";

export interface PdfSelectionPayload {
  page: number;
  rects: PdfRect[];
  text: string;
  clientX: number;
  clientY: number;
}

export interface PdfNoteDraft {
  page: number;
  x: number;
  y: number;
  quote: string;
  clientX: number;
  clientY: number;
}

interface PdfPageProps {
  pdf: PDFDocumentProxy;
  pageNumber: number;
  zoom: number;
  tool: PdfTool;
  shapeKind: InkShapeKind;
  shapeStyle: InkShapeStyle;
  color: string;
  penPx: number;
  highlighterPx: number;
  eraserPx: number;
  annotations: PdfPageAnnotations;
  annotationNumbers: Map<string, number>;
  showInlineNumbers: boolean;
  showPageNumbers: boolean;
  hoverId: string | null;
  scrollRoot: HTMLElement | null;
  flashId: string | null;
  selectedId: string | null;
  onSize: (page: number, width: number, height: number) => void;
  onSelection: (payload: PdfSelectionPayload | null) => void;
  onItemsChange: (page: number, items: InkItem[]) => void;
  onNoteDraft: (draft: PdfNoteDraft) => void;
  onNoteOpen: (note: PdfNote, clientX: number, clientY: number) => void;
  onHover: (id: string | null) => void;
  onBadgeClick: (id: string) => void;
  onSelect: (id: string | null) => void;
  onEditShapeText: (id: string, text?: string) => void;
  onToolChange: (tool: PdfTool) => void;
}

interface DragState {
  pointerId: number;
  tool: "pen" | "highlighter" | "shape" | "eraser";
  mode: "stroke" | "erase" | "draw" | "move" | "resize";
  stroke?: InkStroke;
  shape?: InkShape;
  originShape?: InkShape;
  handle?: string;
  eraserPoints?: InkPoint[];
  originPx: { x: number; y: number };
  changed?: boolean;
}

const EMPTY_DIMENSIONS = { width: 595, height: 842 };
const MAX_DPR = 2;
/** 批注层是透明覆盖层，1.5 倍已经足够清晰，能省下约一半显存。 */
const MAX_INK_DPR = 1.5;

function releaseCanvas(canvas: HTMLCanvasElement | null): void {
  if (canvas && (canvas.width !== 0 || canvas.height !== 0)) {
    canvas.width = 0;
    canvas.height = 0;
  }
}

function dimensionsFor(zoom: number) {
  return {
    width: EMPTY_DIMENSIONS.width * zoom,
    height: EMPTY_DIMENSIONS.height * zoom,
  };
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function toCssColor(value: string): string {
  return value;
}

function markupStyle(markup: PdfMarkup, rect: PdfRect): CSSProperties {
  const left = rect.x * 100;
  const top = rect.y * 100;
  const width = rect.w * 100;
  const height = rect.h * 100;
  if (markup.kind === "highlight") {
    return {
      left: "calc(" + left + "% - 1px)",
      top: "calc(" + top + "% - 2px)",
      width: "calc(" + width + "% + 2px)",
      height: "calc(" + height + "% + 4px)",
      ["--markup-pen" as string]: PDF_MARKUP_PEN[markup.color],
    } as CSSProperties;
  }
  return {
    left: left + "%",
    top: (top + (markup.kind === "underline" ? height : height * 0.52)) + "%",
    width: width + "%",
    height: "0px",
    ["--markup-pen" as string]: PDF_MARKUP_PEN[markup.color],
    borderTop:
      (markup.kind === "underline" ? "2px" : "1.5px") +
      " solid " +
      PDF_MARKUP_STROKE[markup.color],
  };
}

function PdfPageComponent({
  pdf,
  pageNumber,
  zoom,
  tool,
  shapeKind,
  shapeStyle,
  color,
  penPx,
  highlighterPx,
  eraserPx,
  annotations,
  annotationNumbers,
  showInlineNumbers,
  showPageNumbers,
  hoverId,
  scrollRoot,
  flashId,
  selectedId,
  onSize,
  onSelection,
  onItemsChange,
  onNoteDraft,
  onNoteOpen,
  onHover,
  onBadgeClick,
  onSelect,
  onEditShapeText,
  onToolChange,
}: PdfPageProps) {
  const pageBoxRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const textLayerRef = useRef<HTMLDivElement | null>(null);
  const penCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const highlighterCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const liveCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const selectionCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const surfaceRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<DragState | null>(null);
  const liveItemRef = useRef<InkItem | null>(null);
  const [page, setPage] = useState<PDFPageProxy | null>(null);
  const [baseSize, setBaseSize] = useState<{ width: number; height: number } | null>(
    null,
  );
  const [shouldRender, setShouldRender] = useState(false);
  const [inView, setInView] = useState(false);
  const [renderError, setRenderError] = useState(false);
  const [suppressedId, setSuppressedId] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setPage(null);
    setRenderError(false);
    pdf
      .getPage(pageNumber)
      .then((loaded) => {
        if (cancelled) {
          return;
        }
        const viewport = loaded.getViewport({ scale: 1 });
        setBaseSize({ width: viewport.width, height: viewport.height });
        onSize(pageNumber, viewport.width, viewport.height);
        setPage(loaded);
      })
      .catch(() => {
        if (!cancelled) {
          setRenderError(true);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [pdf, pageNumber, onSize]);

  useEffect(() => {
    const element = pageBoxRef.current;
    if (!element) {
      return;
    }
    if (typeof IntersectionObserver === "undefined") {
      setShouldRender(true);
      setInView(true);
      return;
    }
    if (!scrollRoot) {
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries.some((entry) => entry.isIntersecting);
        setInView(visible);
        if (visible) {
          setShouldRender(true);
        }
      },
      { root: scrollRoot, rootMargin: "1200px 0px" },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [scrollRoot]);

  const display = baseSize
    ? { width: baseSize.width * zoom, height: baseSize.height * zoom }
    : dimensionsFor(zoom);

  const geometry = useMemo<InkCanvasGeometry>(
    () => ({
      width: display.width,
      height: display.height,
      dpr: Math.min(MAX_DPR, globalThis.devicePixelRatio || 1),
      originY: 0,
    }),
    [display.width, display.height],
  );

  const inkGeometry = useMemo<InkCanvasGeometry>(
    () => ({
      ...geometry,
      dpr: Math.min(MAX_INK_DPR, geometry.dpr),
    }),
    [geometry],
  );

  const penItems = useMemo(
    () =>
      annotations.items.filter(
        (item) =>
          item.id !== suppressedId && (!isInkStroke(item) || item.tool !== "highlighter"),
      ),
    [annotations.items, suppressedId],
  );
  const highlighterItems = useMemo(
    () => annotations.items.filter((item) => isInkStroke(item) && item.tool === "highlighter"),
    [annotations.items],
  );
  const inkAnchor = useMemo(() => inkAnchorY(annotations.items), [annotations.items]);
  const selectedShape = useMemo(
    () =>
      annotations.items.find(
        (item): item is InkShape => item.id === selectedId && isInkShape(item),
      ) ?? null,
    [annotations.items, selectedId],
  );
  /** 选中形状排在最后，保证它的路径在命中层里压住其它形状。 */
  const selectableShapes = useMemo(() => {
    const shapes = annotations.items.filter(isInkShape);
    return [...shapes].sort((left, right) => {
      if (left.id === selectedId) {
        return 1;
      }
      if (right.id === selectedId) {
        return -1;
      }
      return 0;
    });
  }, [annotations.items, selectedId]);

  const badgeTops = useMemo(
    () => pageBadgeTops(annotations, annotationNumbers, pageNumber, display.height),
    [annotations, annotationNumbers, display.height, pageNumber],
  );

  useEffect(() => {
    if (!page || !shouldRender || !canvasRef.current) {
      return;
    }
    const canvas = canvasRef.current;
    const viewport = page.getViewport({ scale: zoom });
    const dpr = geometry.dpr;
    canvas.width = Math.floor(viewport.width * dpr);
    canvas.height = Math.floor(viewport.height * dpr);
    canvas.style.width = viewport.width + "px";
    canvas.style.height = viewport.height + "px";
    const context = canvas.getContext("2d", { alpha: false });
    if (!context) {
      return;
    }
    let task: RenderTask | null = null;
    setRenderError(false);
    const paper = getComputedStyle(document.documentElement)
      .getPropertyValue("--pdf-paper")
      .trim();
    task = page.render({
      canvasContext: context,
      viewport,
      transform: dpr === 1 ? undefined : [dpr, 0, 0, dpr, 0, 0],
      background: paper || "#ffffff",
    });
    task.promise.catch((error: unknown) => {
      const name = (error as { name?: string } | null)?.name;
      if (name !== "RenderingCancelledException") {
        setRenderError(true);
      }
    });
    return () => {
      task?.cancel();
    };
  }, [page, shouldRender, zoom, geometry.dpr]);

  useEffect(() => {
    const container = textLayerRef.current;
    if (!page || !shouldRender || !container) {
      return;
    }
    let cancelled = false;
    let layer: pdfjsLib.TextLayer | null = null;
    const viewport = page.getViewport({ scale: zoom });
    container.replaceChildren();
    container.style.setProperty("--scale-factor", String(zoom));
    page
      .getTextContent()
      .then((textContent) => {
        if (cancelled) {
          return;
        }
        layer = new pdfjsLib.TextLayer({
          textContentSource: textContent,
          container,
          viewport,
        });
        return layer.render();
      })
      .catch(() => {
        // A page may legitimately contain no extractable text (scans).
      });
    return () => {
      cancelled = true;
      layer?.cancel();
      container.replaceChildren();
    };
  }, [page, shouldRender, zoom]);

  useEffect(() => {
    const penCanvas = penCanvasRef.current;
    const highlighterCanvas = highlighterCanvasRef.current;
    if (!penCanvas || !highlighterCanvas) {
      return;
    }
    // 空页面或离屏页面不分配整页画布。没有笔迹的页面只保留 PDF 主画布，
    // 批注层保持 0×0，滚回可视区时再按需重建。
    if (!inView || penItems.length === 0) {
      releaseCanvas(penCanvas);
    } else {
      renderInkLayer(
        penCanvas,
        toPixelItems(penItems, display.width, display.height),
        inkGeometry,
        "pen",
      );
    }
    if (!inView || highlighterItems.length === 0) {
      releaseCanvas(highlighterCanvas);
    } else {
      renderInkLayer(
        highlighterCanvas,
        toPixelItems(highlighterItems, display.width, display.height),
        inkGeometry,
        "highlighter",
      );
    }
  }, [
    penItems,
    highlighterItems,
    display.width,
    display.height,
    inView,
    inkGeometry,
  ]);

  useEffect(() => {
    if (inView) {
      return;
    }
    releaseCanvas(liveCanvasRef.current);
    releaseCanvas(selectionCanvasRef.current);
  }, [inView]);

  const renderLive = useCallback(() => {
    const canvas = liveCanvasRef.current;
    if (!canvas) {
      return;
    }
    const item = liveItemRef.current;
    if (!inView || !item) {
      releaseCanvas(canvas);
      return;
    }
    canvas.style.mixBlendMode =
      item && isInkStroke(item) && item.tool === "highlighter"
        ? inkBlendMode()
        : "normal";
    if (item) {
      invalidateInkPaths([item.id]);
    }
    renderLiveLayer(
      canvas,
      toPixelItem(item, display.width, display.height),
      inkGeometry,
    );
  }, [display.width, display.height, inView, inkGeometry]);

  useEffect(() => {
    const canvas = selectionCanvasRef.current;
    if (!canvas) {
      return;
    }
    if (!inView || !selectedShape || suppressedId) {
      releaseCanvas(canvas);
      return;
    }
    renderSelectionLayer(canvas, {
      ...inkGeometry,
      item: toPixelItem(selectedShape, display.width, display.height) as InkShape,
    });
  }, [display.width, display.height, inView, inkGeometry, selectedShape, suppressedId]);

  const finishDrag = useCallback(
    (event: ReactPointerEvent<Element>) => {
      const drag = dragRef.current;
      if (!drag || drag.pointerId !== event.pointerId) {
        return;
      }
      dragRef.current = null;
      const surface = surfaceRef.current;
      if (surface?.hasPointerCapture(event.pointerId)) {
        surface.releasePointerCapture(event.pointerId);
      }
      const live = liveItemRef.current;
      liveItemRef.current = null;
      setSuppressedId(null);
      renderLive();
      if (drag.tool === "eraser") {
        const box = pageBoxRef.current?.getBoundingClientRect();
        const points = drag.eraserPoints ?? [];
        if (box && points.length > 0) {
          const hits = new Set<string>();
          for (const point of points) {
            for (const id of hitTestItems(
              annotations.items,
              point[0] * box.width,
              point[1] * box.height,
              eraserPx,
              box.width,
              box.height,
            )) {
              hits.add(id);
            }
          }
          if (hits.size > 0) {
            invalidateInkPaths(hits);
            onItemsChange(pageNumber, removeItems(annotations.items, hits));
          }
        }
        return;
      }
      if (!live) {
        return;
      }
      // 笔迹与形状共用这条提交路径；早先只判断 "draw"，导致钢笔/荧光笔
      // 画完后不落墨。
      if (drag.mode === "draw" || drag.mode === "stroke") {
        setSuppressedId(null);
        if (isInkShape(live)) {
          const box = shapeBox(live);
          const length = Math.hypot(live.x2 - live.x1, live.y2 - live.y1);
          if (length < 0.004 || (box.width < 0.004 && box.height < 0.004)) {
            return;
          }
        } else if (live.points.length < 2) {
          return;
        }
        invalidateInkPaths([live.id]);
        onItemsChange(pageNumber, [...annotations.items, live]);
        onSelect(live.id);
        if (isInkShape(live)) {
          // 和原型一致：画完自动选中并切回选择工具，接着就能移动或缩放。
          onToolChange("select");
        }
        if (isInkShape(live) && live.shape === "callout") {
          onEditShapeText(live.id, live.text);
        }
        return;
      }
      if (!drag.changed) {
        return;
      }
      invalidateInkPaths([live.id]);
      onItemsChange(
        pageNumber,
        annotations.items.map((item) => (item.id === live.id ? live : item)),
      );
    },
    [
      annotations.items,
      eraserPx,
      onEditShapeText,
      onItemsChange,
      onSelect,
      onToolChange,
      pageNumber,
      renderLive,
    ],
  );

  const shapePointerDown = useCallback(
    (event: ReactPointerEvent<SVGPathElement>, shape: InkShape) => {
      if (event.button !== 0 || dragRef.current || tool !== "select") {
        return;
      }
      const box = pageBoxRef.current?.getBoundingClientRect();
      if (!box) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      const point = normalizedPoint(box, event.clientX, event.clientY);
      const px = { x: point.x * box.width, y: point.y * box.height };
      const width = box.width;
      const height = box.height;
      const current =
        selectedShape && selectedShape.id === shape.id ? selectedShape : shape;
      const pixelSelected = toPixelItem(current, width, height) as InkShape;
      const handle = shapeHandles(pixelSelected).find(
        (candidate) => Math.hypot(px.x - candidate.x, px.y - candidate.y) <= 8,
      );
      event.currentTarget.setPointerCapture(event.pointerId);
      setSuppressedId(current.id);
      onSelect(current.id);
      liveItemRef.current = current;
      dragRef.current = handle
        ? {
            pointerId: event.pointerId,
            tool: "shape",
            mode: "resize",
            shape: current,
            originShape: current,
            handle: handle.id,
            originPx: px,
          }
        : {
            pointerId: event.pointerId,
            tool: "shape",
            mode: "move",
            shape: current,
            originShape: current,
            originPx: px,
          };
      renderLive();
    },
    [onSelect, renderLive, selectedShape, tool],
  );

  const pointerDown = useCallback(
    (event: ReactPointerEvent<Element>) => {
      if (event.button !== 0 || dragRef.current) {
        return;
      }
      const box = pageBoxRef.current?.getBoundingClientRect();
      if (!box) {
        return;
      }
      const point = normalizedPoint(box, event.clientX, event.clientY);
      if (tool === "note") {
        event.preventDefault();
        onNoteDraft({
          page: pageNumber,
          x: point.x,
          y: point.y,
          quote: "",
          clientX: event.clientX,
          clientY: event.clientY,
        });
        return;
      }
      if (tool === "select") {
        return;
      }
      event.preventDefault();
      const surface = surfaceRef.current;
      if (!surface) {
        return;
      }
      surface.setPointerCapture(event.pointerId);
      const width = box.width;
      const height = box.height;
      const px = { x: point.x * width, y: point.y * height };
      const size = inkSizeFromScreen(
        tool === "highlighter" ? highlighterPx : penPx,
        zoom,
        width,
      );
      if (tool === "eraser") {
        dragRef.current = {
          pointerId: event.pointerId,
          tool: "eraser",
          mode: "erase",
          eraserPoints: [[point.x, point.y, 0.5]],
          originPx: px,
        };
        return;
      }
      if (tool === "shape") {
        const shape = makeShape(shapeKind, color, size, point, point, shapeStyle);
        onSelect(null);
        liveItemRef.current = shape;
        dragRef.current = {
          pointerId: event.pointerId,
          tool: "shape",
          mode: "draw",
          shape,
          originPx: px,
        };
        renderLive();
        return;
      }
      {
        const stroke = makeStroke(tool, color, size, [point.x, point.y, 0.5]);
        liveItemRef.current = stroke;
        dragRef.current = {
          pointerId: event.pointerId,
          tool,
          mode: "stroke",
          stroke,
          originPx: px,
        };
      }
      renderLive();
    },
    [
      color,
      highlighterPx,
      onNoteDraft,
      onSelect,
      pageNumber,
      penPx,
      renderLive,
      shapeKind,
      shapeStyle,
      tool,
      zoom,
    ],
  );

  const pointerMove = useCallback(
    (event: ReactPointerEvent<Element>) => {
      const drag = dragRef.current;
      if (!drag || drag.pointerId !== event.pointerId) {
        return;
      }
      const box = pageBoxRef.current?.getBoundingClientRect();
      if (!box) {
        return;
      }
      const point = normalizedPoint(box, event.clientX, event.clientY);
      const px = { x: point.x * box.width, y: point.y * box.height };
      if (drag.mode === "erase") {
        drag.eraserPoints?.push([point.x, point.y, 0.5]);
        return;
      }
      if (drag.mode === "draw" && drag.shape) {
        const constrained = constrainShapePoint(
          drag.shape.shape,
          drag.originPx,
          px,
          event.shiftKey,
          event.altKey,
        );
        const next: InkShape = {
          ...drag.shape,
          x1: clamp(constrained.x1 / box.width, 0, 1),
          y1: clamp(constrained.y1 / box.height, 0, 1),
          x2: clamp(constrained.x2 / box.width, 0, 1),
          y2: clamp(constrained.y2 / box.height, 0, 1),
        };
        drag.shape = next;
        drag.changed = true;
        liveItemRef.current = next;
        renderLive();
        return;
      }
      if (drag.mode === "move" && drag.originShape) {
        const origin = drag.originShape;
        const left = Math.min(origin.x1, origin.x2);
        const right = Math.max(origin.x1, origin.x2);
        const top = Math.min(origin.y1, origin.y2);
        const bottom = Math.max(origin.y1, origin.y2);
        const rawDx = (px.x - drag.originPx.x) / box.width;
        const rawDy = (px.y - drag.originPx.y) / box.height;
        const dx = clamp(rawDx, -left, Math.max(-left, 1 - right));
        const dy = clamp(rawDy, -top, Math.max(-top, 1 - bottom));
        if (Math.abs(dx) > 0.0001 || Math.abs(dy) > 0.0001) {
          drag.changed = true;
        }
        const next = translateShape(origin, dx, dy);
        drag.shape = next;
        liveItemRef.current = next;
        renderLive();
        return;
      }
      if (drag.mode === "resize" && drag.originShape && drag.handle) {
        const pixelOrigin = toPixelItem(drag.originShape, box.width, box.height) as InkShape;
        const resized = resizeShapePixels(pixelOrigin, drag.handle, px, event.shiftKey);
        const next: InkShape = {
          ...drag.originShape,
          x1: clamp(resized.x1 / box.width, 0, 1),
          y1: clamp(resized.y1 / box.height, 0, 1),
          x2: clamp(resized.x2 / box.width, 0, 1),
          y2: clamp(resized.y2 / box.height, 0, 1),
        };
        drag.shape = next;
        drag.changed = true;
        liveItemRef.current = next;
        renderLive();
        return;
      }
      if (drag.mode === "stroke" && drag.stroke) {
        const last = drag.stroke.points[drag.stroke.points.length - 1];
        if (last) {
          const dx = (point.x - last[0]) * box.width;
          const dy = (point.y - last[1]) * box.height;
          if (Math.hypot(dx, dy) < 1.2) {
            return;
          }
        }
        const pressure =
          typeof event.pressure === "number" && event.pressure > 0
            ? Math.min(1, Math.max(0.15, event.pressure))
            : 0.5;
        const next: InkStroke = {
          ...drag.stroke,
          points: [...drag.stroke.points, [point.x, point.y, pressure]],
        };
        drag.stroke = next;
        liveItemRef.current = next;
        renderLive();
      }
    },
    [renderLive],
  );

  const pointerUp = useCallback(
    (event: ReactPointerEvent<Element>) => {
      finishDrag(event);
    },
    [finishDrag],
  );

  const handleDoubleClick = useCallback(
    (event: ReactMouseEvent<HTMLDivElement>) => {
      if (tool !== "shape" && tool !== "select") {
        return;
      }
      const box = pageBoxRef.current?.getBoundingClientRect();
      if (!box) {
        return;
      }
      const point = normalizedPoint(box, event.clientX, event.clientY);
      const hit = hitTestTopItem(
        annotations.items,
        point.x * box.width,
        point.y * box.height,
        4,
        box.width,
        box.height,
      );
      if (hit && isInkShape(hit)) {
        onSelect(hit.id);
        if (hit.shape === "callout") {
          onEditShapeText(hit.id, hit.text);
        }
      }
    },
    [annotations.items, onEditShapeText, onSelect, tool],
  );

  const handleSelection = useCallback(() => {
    if (tool !== "select") {
      return;
    }
    const selection = window.getSelection();
    const container = textLayerRef.current;
    const box = pageBoxRef.current?.getBoundingClientRect();
    if (!selection || !container || !box || selection.isCollapsed || selection.rangeCount === 0) {
      onSelection(null);
      onSelect(null);
      return;
    }
    const range = selection.getRangeAt(0);
    if (!container.contains(range.commonAncestorContainer)) {
      onSelection(null);
      onSelect(null);
      return;
    }
    const text = selection.toString().replace(/\s+/g, " ").trim();
    if (text.length === 0) {
      onSelection(null);
      onSelect(null);
      return;
    }
    const rects: PdfRect[] = [];
    let first: DOMRect | null = null;
    let last: DOMRect | null = null;
    for (const rect of Array.from(range.getClientRects())) {
      if (rect.width < 1 || rect.height < 1) {
        continue;
      }
      const left = Math.max(rect.left, box.left);
      const right = Math.min(rect.right, box.right);
      const top = Math.max(rect.top, box.top);
      const bottom = Math.min(rect.bottom, box.bottom);
      if (right - left < 1 || bottom - top < 1) {
        continue;
      }
      rects.push({
        x: (left - box.left) / box.width,
        y: (top - box.top) / box.height,
        w: (right - left) / box.width,
        h: (bottom - top) / box.height,
      });
      if (!first) {
        first = rect;
      }
      last = rect;
    }
    if (rects.length === 0 || !first || !last) {
      onSelection(null);
      onSelect(null);
      return;
    }
    onSelection({
      page: pageNumber,
      rects: rects.slice(0, 400),
      text: text.slice(0, 5000),
      clientX: clamp(last.right, 16, window.innerWidth - 16),
      clientY: first.top,
    });
    selection.removeAllRanges();
  }, [onSelect, onSelection, pageNumber, tool]);

  const pageStyle: CSSProperties = {
    width: display.width + "px",
    height: display.height + "px",
    ["--scale-factor" as string]: String(zoom),
  };

  const surfaceActive = tool !== "select";
  const pageFlash = flashId === "ink-" + pageNumber;

  return (
    <div
      ref={pageBoxRef}
      id={"sujian-pdf-page-" + pageNumber}
      className={"sujian-pdf-page" + (pageFlash ? " is-flash" : "")}
      data-page={pageNumber}
      style={pageStyle}
      onMouseUp={handleSelection}
    >
      <div className="sujian-pdf-page-paper">
        <canvas ref={canvasRef} className="sujian-pdf-canvas" />
        {!page && !renderError ? (
          <div className="sujian-pdf-page-loading">
            <span className="sujian-pdf-spinner" />
          </div>
        ) : null}
        {renderError ? <div className="sujian-pdf-page-error">第 {pageNumber} 页渲染失败</div> : null}

        <div className="sujian-pdf-markup-layer" aria-hidden="true">
          {annotations.markups.map((markup) =>
            markup.rects.map((rect, index) => (
              <div
                key={markup.id + "-" + index}
                className={
                  "sujian-pdf-markup is-" +
                  markup.kind +
                  (flashId === markup.id ? " is-flash" : "") +
                  (hoverId === markup.id ? " is-linked" : "") +
                  (markup.resolved ? " is-resolved" : "")
                }
                style={markupStyle(markup, rect)}
              />
            )),
          )}
        </div>

        <div
          ref={textLayerRef}
          className="textLayer sujian-pdf-text-layer"
          style={{ pointerEvents: tool === "select" ? "auto" : "none" }}
        />

        <canvas ref={penCanvasRef} className="sujian-pdf-ink-layer" />
        <canvas
          ref={highlighterCanvasRef}
          className="sujian-pdf-ink-layer sujian-pdf-highlighter-layer"
        />
        <canvas ref={liveCanvasRef} className="sujian-pdf-ink-layer sujian-pdf-live-layer" />
        <canvas
          ref={selectionCanvasRef}
          className="sujian-pdf-ink-layer sujian-pdf-selection-layer"
        />

        <div className="sujian-pdf-note-layer">
          {annotations.notes.map((note) => (
            <button
              key={note.id}
              type="button"
              className={
                "sujian-pdf-note-pin" +
                (note.resolved ? " is-resolved" : "") +
                (flashId === note.id ? " is-flash" : "") +
                (hoverId === note.id ? " is-linked" : "")
              }
              data-pdf-pin={note.id}
              style={{
                left: note.x * 100 + "%",
                top: note.y * 100 + "%",
                background: toCssColor(PDF_MARKUP_FILL.yellow),
              }}
              title={note.content.slice(0, 120)}
              onPointerDown={(event) => event.stopPropagation()}
              onMouseEnter={() => onHover(note.id)}
              onMouseLeave={() => onHover(null)}
              onFocus={() => onHover(note.id)}
              onBlur={() => onHover(null)}
              onClick={(event) => {
                event.stopPropagation();
                onNoteOpen(note, event.clientX, event.clientY);
              }}
            >
              {annotationNumbers.get(note.id) ?? 1}
            </button>
          ))}
        </div>

        <div
          ref={surfaceRef}
          className={
            "sujian-pdf-surface" +
            (surfaceActive ? " is-active" : "") +
            " tool-" +
            tool
          }
          style={{
            pointerEvents: surfaceActive ? "auto" : "none",
            cursor:
              tool === "eraser"
                ? "cell"
                : tool === "note"
                  ? "copy"
                  : tool === "select"
                    ? "default"
                    : "crosshair",
          }}
          onPointerDown={pointerDown}
          onPointerMove={pointerMove}
          onPointerUp={pointerUp}
          onPointerCancel={pointerUp}
          onLostPointerCapture={pointerUp}
          onDoubleClick={handleDoubleClick}
        />

        <svg
          className="sujian-pdf-shape-hit-layer"
          viewBox={"0 0 " + display.width + " " + display.height}
          aria-hidden={tool !== "select"}
          onPointerMove={pointerMove}
          onPointerUp={pointerUp}
          onPointerCancel={pointerUp}
          onLostPointerCapture={pointerUp}
          onMouseUp={(event) => event.stopPropagation()}
        >
          {tool === "select"
            ? selectableShapes.map((shape) => {
                const pixel = toPixelItem(shape, display.width, display.height) as InkShape;
                const data = shapePathData(pixel);
                if (!data) {
                  return null;
                }
                const open = isOpenShapeKind(shape.shape);
                return (
                  <path
                    key={shape.id}
                    d={data}
                    className={
                      "sujian-pdf-shape-hit" +
                      (shape.id === selectedId ? " is-selected" : "")
                    }
                    fill={open ? "none" : "transparent"}
                    stroke="transparent"
                    strokeWidth={open ? Math.max(12, pixel.size + 12) : 1}
                    style={{ pointerEvents: open ? "stroke" : "all" }}
                    onPointerDown={(event) => shapePointerDown(event, shape)}
                    onDoubleClick={(event) => {
                      event.stopPropagation();
                      onSelect(shape.id);
                      if (shape.shape === "callout") {
                        onEditShapeText(shape.id, shape.text);
                      }
                    }}
                  />
                );
              })
            : null}
        </svg>
      </div>

      <div className="sujian-pdf-inline-layer">
        {annotations.items.length > 0 ? (
          <span
            className="sujian-pdf-ann-anchor"
            data-pdf-anchor={"ink-" + pageNumber}
            style={{ right: 0, top: inkAnchor * 100 + "%" }}
          />
        ) : null}
        {annotations.markups.map((markup) => {
          const point = markupAnchorPoint(markup);
          if (!point) {
            return null;
          }
          return (
            <span
              key={"anchor-" + markup.id}
              className="sujian-pdf-ann-anchor"
              data-pdf-anchor={markup.id}
              style={{
                left:
                  "min(calc(" +
                  point.x * 100 +
                  "% + 4px), calc(100% - 1px))",
                top: point.y * 100 + "%",
              }}
            />
          );
        })}
        {showInlineNumbers
          ? annotations.markups.map((markup) => {
              const number = annotationNumbers.get(markup.id);
              const point = markupAnchorPoint(markup);
              if (!number || !point) {
                return null;
              }
              return (
                <button
                  key={"inline-" + markup.id}
                  type="button"
                  className={
                    "sujian-pdf-inline-badge kind-markup is-" +
                    markup.color +
                    (hoverId === markup.id ? " is-linked" : "")
                  }
                  data-pdf-inline={markup.id}
                  style={{
                    left:
                      "min(calc(" +
                      point.x * 100 +
                      "% + 4px), calc(100% - 19px))",
                    top:
                      "clamp(10px, " +
                      point.y * 100 +
                      "%, calc(100% - 10px))",
                    borderColor: PDF_MARKUP_STROKE[markup.color],
                    color: PDF_MARKUP_STROKE[markup.color],
                  }}
                  title={
                    t("pdf.locate") + " · " + PDF_MARKUP_LABEL[markup.kind]
                  }
                  onPointerDown={(event) => event.stopPropagation()}
                  onMouseEnter={() => onHover(markup.id)}
                  onMouseLeave={() => onHover(null)}
                  onFocus={() => onHover(markup.id)}
                  onBlur={() => onHover(null)}
                  onClick={(event) => {
                    event.stopPropagation();
                    onBadgeClick(markup.id);
                  }}
                >
                  {number}
                </button>
              );
            })
          : null}
      </div>

      {showPageNumbers ? (
        <div className="sujian-pdf-badge-layer">
          {annotations.items.length > 0 && annotationNumbers.get("ink-" + pageNumber) ? (
            <button
              type="button"
              className={
                "sujian-pdf-ann-badge kind-ink" +
                (hoverId === "ink-" + pageNumber ? " is-linked" : "")
              }
              data-pdf-badge={"ink-" + pageNumber}
              style={{
                top:
                  (badgeTops.get("ink-" + pageNumber) ??
                    inkAnchor * display.height) + "px",
              }}
              title={t("pdf.locate")}
              onPointerDown={(event) => event.stopPropagation()}
              onMouseEnter={() => onHover("ink-" + pageNumber)}
              onMouseLeave={() => onHover(null)}
              onFocus={() => onHover("ink-" + pageNumber)}
              onBlur={() => onHover(null)}
              onClick={(event) => {
                event.stopPropagation();
                onBadgeClick("ink-" + pageNumber);
              }}
            >
              {annotationNumbers.get("ink-" + pageNumber)}
            </button>
          ) : null}
          {annotations.markups.map((markup) => {
            const number = annotationNumbers.get(markup.id);
            if (!number) {
              return null;
            }
            return (
              <button
                key={markup.id}
                type="button"
                className={
                  "sujian-pdf-ann-badge kind-markup is-" +
                  markup.color +
                  (hoverId === markup.id ? " is-linked" : "")
                }
                data-pdf-badge={markup.id}
                style={{
                  top:
                    (badgeTops.get(markup.id) ??
                      markupAnchorY(markup) * display.height) + "px",
                  borderColor: PDF_MARKUP_STROKE[markup.color],
                  color: PDF_MARKUP_STROKE[markup.color],
                }}
                title={t("pdf.locate") + " · " + PDF_MARKUP_LABEL[markup.kind]}
                onPointerDown={(event) => event.stopPropagation()}
                onMouseEnter={() => onHover(markup.id)}
                onMouseLeave={() => onHover(null)}
                onFocus={() => onHover(markup.id)}
                onBlur={() => onHover(null)}
                onClick={(event) => {
                  event.stopPropagation();
                  onBadgeClick(markup.id);
                }}
              >
                {number}
              </button>
            );
          })}
          {annotations.notes.map((note) => {
            const number = annotationNumbers.get(note.id);
            if (!number) {
              return null;
            }
            return (
              <button
                key={note.id}
                type="button"
                className={
                  "sujian-pdf-ann-badge kind-note" +
                  (hoverId === note.id ? " is-linked" : "")
                }
                data-pdf-badge={note.id}
                style={{
                  top: (badgeTops.get(note.id) ?? note.y * display.height) + "px",
                }}
                title={t("pdf.locate") + " · " + t("pdf.kind.note")}
                onPointerDown={(event) => event.stopPropagation()}
                onMouseEnter={() => onHover(note.id)}
                onMouseLeave={() => onHover(null)}
                onFocus={() => onHover(note.id)}
                onBlur={() => onHover(null)}
                onClick={(event) => {
                  event.stopPropagation();
                  onBadgeClick(note.id);
                }}
              >
                {number}
              </button>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}

/**
 * 页面组件接收的 props 在 `PdfReader` 里已做稳定化处理，浅比较即可避免
 * 任一页尺寸变化导致整本书重渲染。
 */
export const PdfPage = memo(PdfPageComponent);

