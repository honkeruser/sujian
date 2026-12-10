import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
} from "react";
import type { PDFDocumentProxy, PDFPageProxy, RenderTask } from "pdfjs-dist";
import {
  inkBlendMode,
  invalidateInkPaths,
  renderInkLayer,
  renderLiveLayer,
  type InkCanvasGeometry,
} from "../../blocks/ink/ink-render";
import {
  isInkShape,
  isInkStroke,
  type InkItem,
  type InkPoint,
  type InkShape,
  type InkStroke,
} from "../../blocks/ink/ink-model";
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
import { inkAnchorY, markupAnchorY } from "./pdf-annotation-view";
import {
  hitTestItems,
  inkSizeFromScreen,
  makeArrow,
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
  color: string;
  penPx: number;
  highlighterPx: number;
  eraserPx: number;
  annotations: PdfPageAnnotations;
  annotationNumbers: Map<string, number>;
  showAnnotationNumbers: boolean;
  hoverId: string | null;
  scrollRoot: HTMLElement | null;
  flashId: string | null;
  onSize: (page: number, width: number, height: number) => void;
  onSelection: (payload: PdfSelectionPayload | null) => void;
  onItemsChange: (page: number, items: InkItem[]) => void;
  onNoteDraft: (draft: PdfNoteDraft) => void;
  onNoteOpen: (note: PdfNote, clientX: number, clientY: number) => void;
  onHover: (id: string | null) => void;
  onBadgeClick: (id: string) => void;
}

interface DragState {
  pointerId: number;
  tool: "pen" | "highlighter" | "arrow" | "eraser";
  stroke?: InkStroke;
  arrow?: InkShape;
  eraserPoints?: InkPoint[];
  origin: { x: number; y: number };
}

const EMPTY_DIMENSIONS = { width: 595, height: 842 };
const MAX_DPR = 2;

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
    borderTop:
      (markup.kind === "underline" ? "2px" : "1.5px") +
      " solid " +
      PDF_MARKUP_STROKE[markup.color],
  };
}

export function PdfPage({
  pdf,
  pageNumber,
  zoom,
  tool,
  color,
  penPx,
  highlighterPx,
  eraserPx,
  annotations,
  annotationNumbers,
  showAnnotationNumbers,
  hoverId,
  scrollRoot,
  flashId,
  onSize,
  onSelection,
  onItemsChange,
  onNoteDraft,
  onNoteOpen,
  onHover,
  onBadgeClick,
}: PdfPageProps) {
  const pageBoxRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const textLayerRef = useRef<HTMLDivElement | null>(null);
  const penCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const highlighterCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const liveCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const surfaceRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<DragState | null>(null);
  const liveItemRef = useRef<InkItem | null>(null);
  const [page, setPage] = useState<PDFPageProxy | null>(null);
  const [baseSize, setBaseSize] = useState<{ width: number; height: number } | null>(
    null,
  );
  const [shouldRender, setShouldRender] = useState(false);
  const [renderError, setRenderError] = useState(false);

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
    if (!element || shouldRender) {
      return;
    }
    if (typeof IntersectionObserver === "undefined") {
      setShouldRender(true);
      return;
    }
    if (!scrollRoot) {
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setShouldRender(true);
          observer.disconnect();
        }
      },
      { root: scrollRoot, rootMargin: "1200px 0px" },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [scrollRoot, shouldRender]);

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

  const penItems = useMemo(
    () => annotations.items.filter((item) => !isInkStroke(item) || item.tool !== "highlighter"),
    [annotations.items],
  );
  const highlighterItems = useMemo(
    () => annotations.items.filter((item) => isInkStroke(item) && item.tool === "highlighter"),
    [annotations.items],
  );
  const inkAnchor = useMemo(() => inkAnchorY(annotations.items), [annotations.items]);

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
    renderInkLayer(penCanvas, toPixelItems(penItems, display.width, display.height), geometry, "pen");
    renderInkLayer(
      highlighterCanvas,
      toPixelItems(highlighterItems, display.width, display.height),
      geometry,
      "highlighter",
    );
  }, [penItems, highlighterItems, display.width, display.height, geometry]);

  const renderLive = useCallback(() => {
    const canvas = liveCanvasRef.current;
    if (!canvas) {
      return;
    }
    const item = liveItemRef.current;
    canvas.style.mixBlendMode =
      item && isInkStroke(item) && item.tool === "highlighter"
        ? inkBlendMode()
        : "normal";
    if (item) {
      invalidateInkPaths([item.id]);
    }
    renderLiveLayer(
      canvas,
      item ? toPixelItem(item, display.width, display.height) : null,
      geometry,
    );
  }, [display.width, display.height, geometry]);

  const finishDrag = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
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
      if (isInkShape(live)) {
        const length = Math.hypot(live.x2 - live.x1, live.y2 - live.y1);
        if (length < 0.004) {
          return;
        }
      } else if (live.points.length < 2) {
        return;
      }
      invalidateInkPaths([live.id]);
      onItemsChange(pageNumber, [...annotations.items, live]);
    },
    [annotations.items, eraserPx, onItemsChange, pageNumber, renderLive],
  );

  const pointerDown = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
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
      const size = inkSizeFromScreen(
        tool === "highlighter" ? highlighterPx : penPx,
        zoom,
        width,
      );
      if (tool === "eraser") {
        dragRef.current = {
          pointerId: event.pointerId,
          tool: "eraser",
          eraserPoints: [[point.x, point.y, 0.5]],
          origin: point,
        };
        return;
      }
      if (tool === "arrow") {
        const shape = makeArrow(color, size, point, point);
        liveItemRef.current = shape;
        dragRef.current = {
          pointerId: event.pointerId,
          tool: "arrow",
          arrow: shape,
          origin: point,
        };
      } else {
        const stroke = makeStroke(tool, color, size, [point.x, point.y, 0.5]);
        liveItemRef.current = stroke;
        dragRef.current = {
          pointerId: event.pointerId,
          tool,
          stroke,
          origin: point,
        };
      }
      renderLive();
    },
    [color, highlighterPx, onNoteDraft, pageNumber, penPx, renderLive, tool, zoom],
  );

  const pointerMove = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      const drag = dragRef.current;
      if (!drag || drag.pointerId !== event.pointerId) {
        return;
      }
      const box = pageBoxRef.current?.getBoundingClientRect();
      if (!box) {
        return;
      }
      const point = normalizedPoint(box, event.clientX, event.clientY);
      if (drag.tool === "eraser") {
        drag.eraserPoints?.push([point.x, point.y, 0.5]);
        return;
      }
      if (drag.tool === "arrow" && drag.arrow) {
        const next: InkShape = { ...drag.arrow, x2: point.x, y2: point.y };
        drag.arrow = next;
        liveItemRef.current = next;
        renderLive();
        return;
      }
      if (drag.stroke) {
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
    (event: ReactPointerEvent<HTMLDivElement>) => {
      finishDrag(event);
    },
    [finishDrag],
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
      return;
    }
    const range = selection.getRangeAt(0);
    if (!container.contains(range.commonAncestorContainer)) {
      onSelection(null);
      return;
    }
    const text = selection.toString().replace(/\s+/g, " ").trim();
    if (text.length === 0) {
      onSelection(null);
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
  }, [onSelection, pageNumber, tool]);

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

        {showAnnotationNumbers ? (
          <div className="sujian-pdf-badge-layer">
            {annotations.items.length > 0 && annotationNumbers.get("ink-" + pageNumber) ? (
              <button
                type="button"
                className={
                  "sujian-pdf-ann-badge kind-ink" +
                  (hoverId === "ink-" + pageNumber ? " is-linked" : "")
                }
                data-pdf-badge={"ink-" + pageNumber}
                style={{ top: inkAnchor * 100 + "%" }}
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
                    top: markupAnchorY(markup) * 100 + "%",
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
          </div>
        ) : null}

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
        />
      </div>
    </div>
  );
}

