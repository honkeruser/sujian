import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from "react";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { save } from "@tauri-apps/plugin-dialog";
import {
  AlertTriangle,
  ArrowUpRight,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  Eraser,
  FileText,
  Focus,
  Highlighter,
  LayoutGrid,
  Loader2,
  Maximize2,
  Minus,
  MousePointer2,
  PanelRight,
  PenLine,
  Plus,
  Redo2,
  SlidersHorizontal,
  Scan,
  Settings2,
  StickyNote,
  Undo2,
  X,
} from "lucide-react";
import type { PageMeta, PdfDocumentInfo } from "../../lib/storage";
import * as storage from "../../lib/storage";
import { t } from "../../locales/zh-CN";
import { notifyError, notifySuccess } from "../../stores/toast-store";
import { useWheelZoom } from "../../app/use-wheel-zoom";
import {
  INK_COLORS,
  createInkId,
  isInkShape,
  type InkColor,
  type InkItem,
  type InkShape,
  type InkShapeStyle,
} from "../../blocks/ink/ink-model";
import { inkSizeFromScreen } from "./pdf-ink";
import {
  PDF_SHAPE_PRESET_MAP,
  PDF_SHAPE_PRESETS,
  POPULAR_SHAPE_IDS,
  presetShapeStyle,
} from "./pdf-shape-catalog";
import { PdfShapeIcon } from "./PdfShapeIcon";
import { PdfShapePanel } from "./PdfShapePanel";
import {
  buildMarkdownSummary,
  countAnnotations,
  pageAnnotations,
  sidebarEntries,
  PDF_MARKUP_COLORS,
  PDF_MARKUP_FILL,
  PDF_MARKUP_STROKE,
  type PdfAnnotationPages,
  type PdfMarkup,
  type PdfMarkupColor,
  type PdfMarkupKind,
  type PdfNote,
  type PdfSidebarEntry,
  type PdfSidebarFilter,
  type PdfTool,
} from "./pdf-model";
import { isEncryptedError, pdfjsLib, PDF_ASSET_URLS, sha256Hex } from "./pdf-runtime";
import { pageLabel } from "./pdf-ink";
import { PdfPage, type PdfNoteDraft, type PdfSelectionPayload } from "./PdfPage";
import { PdfSidebar } from "./PdfSidebar";
import { PdfLeaderLayer } from "./PdfLeaderLayer";
import { PdfExportDialog } from "./PdfExportDialog";
import {
  annotationNumbers,
  exportTextEntries,
  filterSidebarEntries,
  sidebarStats,
} from "./pdf-annotation-view";
import {
  buildPdfExport,
  bytesToBase64,
  exportFileName,
  PdfExportError,
  type PdfExportMode,
  type PdfExportRange,
} from "../export/pdf-export";
import { usePdfAnnotations } from "./usePdfAnnotations";
import type { PdfLeaderLines } from "./pdf-preferences";

interface PdfReaderProps {
  meta: PageMeta;
  pdfInfo: PdfDocumentInfo;
  registerFlush?: (flush: (() => Promise<boolean>) | null) => void;
  sidebarMode: "docked" | "overlay";
  sidebarOpen: boolean;
  onToggleSidebar: () => void;
  onCloseSidebar: () => void;
  annotationFocus: boolean;
  onAnnotationFocusChange: (value: boolean) => void;
  autoFocusStrokes: boolean;
  onAutoFocusStrokesChange: (value: boolean) => void;
  manualLayout: boolean;
  onManualLayoutChange: (value: boolean) => void;
  inlineNumbers: boolean;
  onInlineNumbersChange: (value: boolean) => void;
  pageNumbers: boolean;
  onPageNumbersChange: (value: boolean) => void;
  leaderLines: PdfLeaderLines;
  onLeaderLinesChange: (value: PdfLeaderLines) => void;
}

interface NoteEditorState {
  token: number;
  id: string | null;
  page: number;
  x: number;
  y: number;
  quote: string;
  content: string;
  left: number;
  top: number;
}

const DEFAULT_PAGE_WIDTH = 595;
const DEFAULT_PAGE_HEIGHT = 842;
const PAGE_GAP = 28;
/** 视口上下各多留几页，滚动时不会刚露头就白页。 */
const PAGE_WINDOW = 2;
const MIN_ZOOM = 0.3;
const MAX_ZOOM = 3;
const ZOOM_STEP = 0.1;

type FitMode = "width" | "page" | "custom";
type ToolbarLevel = "full" | "compact" | "tight";

const PEN_SIZES = [1.6, 2.6, 4.2];
const HIGHLIGHTER_SIZES = [10, 16, 24];
const ERASER_SIZES = [8, 14, 22];

const TOOLS: { id: PdfTool; label: string; shortcut: string; icon: typeof PenLine }[] = [
  { id: "select", label: t("pdf.tool.select"), shortcut: "V", icon: MousePointer2 },
  { id: "pen", label: t("pdf.tool.pen"), shortcut: "P", icon: PenLine },
  { id: "highlighter", label: t("pdf.tool.highlighter"), shortcut: "H", icon: Highlighter },
  { id: "eraser", label: t("pdf.tool.eraser"), shortcut: "E", icon: Eraser },
  { id: "shape", label: t("pdf.tool.shape"), shortcut: "S", icon: ArrowUpRight },
  { id: "note", label: t("pdf.tool.note"), shortcut: "N", icon: StickyNote },
];

const TOOL_HINTS: Record<PdfTool, string> = {
  select: t("pdf.hintSelect"),
  pen: t("pdf.hintPen"),
  highlighter: t("pdf.hintHighlighter"),
  eraser: t("pdf.hintEraser"),
  shape: t("pdf.hintShape"),
  note: t("pdf.hintNote"),
};

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function safeFileBase(title: string): string {
  return (
    title
      .replace(/[\\/:*?"<>|]/g, "_")
      .replace(/\s+/g, " ")
      .trim()
      .replace(/\.+$/, "") || "未命名"
  );
}

async function writeClipboard(text: string): Promise<void> {
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return;
    } catch {
      // Fall back to the selection-based copy path used elsewhere in the app.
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

function withPage(
  pages: PdfAnnotationPages,
  page: number,
  mutate: (current: ReturnType<typeof pageAnnotations>) => ReturnType<typeof pageAnnotations>,
): PdfAnnotationPages {
  const current = pageAnnotations(pages, page);
  const nextPage = mutate(current);
  const next = { ...pages };
  if (
    nextPage.items.length === 0 &&
    nextPage.markups.length === 0 &&
    nextPage.notes.length === 0
  ) {
    delete next[String(page)];
  } else {
    next[String(page)] = nextPage;
  }
  return next;
}

function findShape(
  pages: PdfAnnotationPages,
  id: string,
): { page: number; shape: InkShape } | null {
  for (const [key, page] of Object.entries(pages)) {
    const shape = page.items.find(
      (item): item is InkShape => item.id === id && isInkShape(item),
    );
    if (shape) {
      return { page: Number(key), shape };
    }
  }
  return null;
}

interface PdfPagePlaceholderProps {
  pageNumber: number;
  width: number;
  height: number;
}

/**
 * 离屏页只保留占位，撑住滚动高度并维持页面锚点，不分配任何画布。
 */
const PdfPagePlaceholder = memo(function PdfPagePlaceholder({
  pageNumber,
  width,
  height,
}: PdfPagePlaceholderProps) {
  return (
    <div
      id={"sujian-pdf-page-" + pageNumber}
      className="sujian-pdf-page is-placeholder"
      data-page={pageNumber}
      aria-hidden="true"
      style={{ width: width + "px", height: height + "px" }}
    />
  );
});

export function PdfReader({
  meta,
  pdfInfo,
  registerFlush,
  sidebarMode,
  sidebarOpen,
  onToggleSidebar,
  onCloseSidebar,
  annotationFocus,
  onAnnotationFocusChange,
  autoFocusStrokes,
  onAutoFocusStrokesChange,
  manualLayout,
  onManualLayoutChange,
  inlineNumbers,
  onInlineNumbersChange,
  pageNumbers,
  onPageNumbersChange,
  leaderLines,
  onLeaderLinesChange,
}: PdfReaderProps) {
  const [pdfDoc, setPdfDoc] = useState<PDFDocumentProxy | null>(null);
  const [numPages, setNumPages] = useState(0);
  const [loading, setLoading] = useState(true);
  const [progress, setProgress] = useState(0);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loadNonce, setLoadNonce] = useState(0);
  const [shaMismatch, setShaMismatch] = useState(false);
  const [pageSizes, setPageSizes] = useState<Record<number, { width: number; height: number }>>({});
  const [layoutReady, setLayoutReady] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [fitMode, setFitMode] = useState<FitMode>("width");
  const [fitNonce, setFitNonce] = useState(0);
  const [toolbarLevel, setToolbarLevel] = useState<ToolbarLevel>("full");
  const [tool, setTool] = useState<PdfTool>("select");
  const [shapePresetId, setShapePresetId] = useState("arrow");
  const [shapeStyle, setShapeStyle] = useState<InkShapeStyle>(() =>
    presetShapeStyle(PDF_SHAPE_PRESET_MAP.get("arrow") ?? { id: "arrow", kind: "arrow", label: "实心箭头", group: "arrows", icon: "arrow" }),
  );
  const [shapeMenuOpen, setShapeMenuOpen] = useState(false);
  const [shapePanelOpen, setShapePanelOpen] = useState(!sidebarOpen);
  const [selectedShapeId, setSelectedShapeId] = useState<string | null>(null);
  const [editingShapeId, setEditingShapeId] = useState<string | null>(null);
  const [shapeText, setShapeText] = useState("");
  const [color, setColor] = useState<InkColor>("red");
  const [sizeLevel, setSizeLevel] = useState(1);
  const [filter, setFilter] = useState<PdfSidebarFilter>("all");
  const [showPure, setShowPure] = useState(false);
  const [hoverId, setHoverId] = useState<string | null>(null);
  const [activePage, setActivePage] = useState(1);
  const [selection, setSelection] = useState<PdfSelectionPayload | null>(null);
  const [noteEditor, setNoteEditor] = useState<NoteEditorState | null>(null);
  const [noteError, setNoteError] = useState<string | null>(null);
  const [flash, setFlash] = useState<string | null>(null);
  const [exportOpen, setExportOpen] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [exportMode, setExportMode] = useState<PdfExportMode>("combined");
  const [exportRange, setExportRange] = useState<PdfExportRange>("all");
  const [exportMargin, setExportMargin] = useState(true);
  const [exportSummaryPage, setExportSummaryPage] = useState(true);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const bodyRef = useRef<HTMLDivElement | null>(null);
  const [scrollEl, setScrollEl] = useState<HTMLDivElement | null>(null);
  const flashTimerRef = useRef<number | null>(null);
  const frameRef = useRef(0);
  const sizeFrameRef = useRef(0);
  const pendingSizesRef = useRef<Record<number, { width: number; height: number }>>({});
  const exportRef = useRef<HTMLDivElement | null>(null);
  const shapeMenuRef = useRef<HTMLDivElement | null>(null);
  const shapeInputRef = useRef<HTMLInputElement | null>(null);
  const settingsRef = useRef<HTMLDivElement | null>(null);
  const noteRef = useRef<HTMLTextAreaElement | null>(null);
  const store = usePdfAnnotations(meta.relPath, pdfInfo.sha256);
  const activePageRef = useRef(activePage);
  activePageRef.current = activePage;
  /** `store` 每次渲染都是新对象，这里用 ref 让事件回调保持稳定。 */
  const pagesRef = useRef(store.pages);
  pagesRef.current = store.pages;

  const penPx = PEN_SIZES[sizeLevel] ?? 2.6;
  const highlighterPx = HIGHLIGHTER_SIZES[sizeLevel] ?? 16;
  const eraserPx = ERASER_SIZES[sizeLevel] ?? 14;
  const shapePreset =
    PDF_SHAPE_PRESET_MAP.get(shapePresetId) ??
    PDF_SHAPE_PRESET_MAP.get("arrow") ?? {
      id: "arrow",
      kind: "arrow" as const,
      label: "实心箭头",
      group: "arrows",
      icon: "arrow",
    };
  const selectedShapeLocation = useMemo(
    () => (selectedShapeId ? findShape(store.pages, selectedShapeId) : null),
    [selectedShapeId, store.pages],
  );
  const selectedShape = selectedShapeLocation?.shape ?? null;
  /** 选中形状时面板跟随形状类型，绘制工具仍使用当前预设。 */
  const shapeKind = selectedShape?.shape ?? shapePreset.kind;
  const panelPreset = useMemo(() => {
    if (!selectedShape) {
      return shapePreset;
    }
    return (
      PDF_SHAPE_PRESETS.find(
        (preset) =>
          preset.kind === selectedShape.shape &&
          (preset.dash ?? "solid") === (selectedShape.dash ?? "solid"),
      ) ??
      PDF_SHAPE_PRESETS.find((preset) => preset.kind === selectedShape.shape) ??
      shapePreset
    );
  }, [selectedShape, shapePreset]);
  const panelStyle = useMemo<InkShapeStyle>(() => {
    if (!selectedShape) {
      return shapeStyle;
    }
    return {
      dash: selectedShape.dash ?? "solid",
      double: selectedShape.double ?? false,
      fill: selectedShape.fill ?? "none",
      startCap: selectedShape.startCap ?? "none",
      endCap: selectedShape.endCap ?? "none",
      radius: selectedShape.radius ?? 12,
      text: selectedShape.text,
    };
  }, [selectedShape, shapeStyle]);
  const styleTarget = selectedShape
    ? t("pdf.shapeEditing") + panelPreset.label
    : t("pdf.shapeTargetDefault");
  const selectedSizeLabel = useMemo(() => {
    if (!selectedShape) {
      return "";
    }
    const location = findShape(store.pages, selectedShape.id);
    const size = location ? pageSizes[location.page] : undefined;
    if (!size) {
      return "";
    }
    const width = Math.abs(selectedShape.x2 - selectedShape.x1) * size.width;
    const height = Math.abs(selectedShape.y2 - selectedShape.y1) * size.height;
    return Math.round(width) + " × " + Math.round(height) + " px";
  }, [pageSizes, selectedShape, store.pages]);

  const flushRef = useRef(store.flush);
  flushRef.current = store.flush;

  useEffect(() => {
    setScrollEl(scrollRef.current);
  }, [loading, pdfDoc]);

  const resolvePdfZoomAnchor = useCallback((target: EventTarget | null) => {
    const page =
      target instanceof Element
        ? target.closest<HTMLElement>(".sujian-pdf-page")
        : null;
    return (
      page ?? document.getElementById("sujian-pdf-page-" + activePageRef.current)
    );
  }, []);

  const handleWheelZoom = useCallback((next: number) => {
    setFitMode("custom");
    setZoom(next);
  }, []);

  useWheelZoom({
    scroller: scrollEl,
    zoom,
    onZoom: handleWheelZoom,
    resolveAnchor: resolvePdfZoomAnchor,
  });

  useEffect(() => {
    if (sidebarOpen) {
      setShapePanelOpen(false);
    }
  }, [sidebarOpen]);

  useEffect(() => {
    let cancelled = false;
    let task: ReturnType<typeof pdfjsLib.getDocument> | null = null;
    setLoading(true);
    setLayoutReady(false);
    setLoadError(null);
    setPdfDoc(null);
    setNumPages(0);
    setProgress(0);
    setPageSizes({});
    storage
      .pdfRead(meta.relPath)
      .then(async (buffer) => {
        const actual = await sha256Hex(buffer);
        if (cancelled) {
          return;
        }
        setShaMismatch(actual !== null && actual !== pdfInfo.sha256);
        task = pdfjsLib.getDocument({
          data: new Uint8Array(buffer),
          cMapUrl: PDF_ASSET_URLS.cMapUrl,
          cMapPacked: PDF_ASSET_URLS.cMapPacked,
          standardFontDataUrl: PDF_ASSET_URLS.standardFontDataUrl,
          isEvalSupported: false,
        });
        task.onProgress = (data: { loaded: number; total: number }) => {
          if (!cancelled && data.total > 0) {
            setProgress(Math.round((data.loaded / data.total) * 100));
          }
        };
        task.onPassword = () => {
          if (!cancelled) {
            setLoadError(t("pdf.encrypted"));
          }
          void task?.destroy();
        };
        const document = await task.promise;
        if (cancelled) {
          void document.destroy();
          return;
        }
        try {
          const first = await document.getPage(1);
          if (!cancelled) {
            const viewport = first.getViewport({ scale: 1 });
            setPageSizes({ 1: { width: viewport.width, height: viewport.height } });
          }
        } catch {
          // 首页元数据拿不到时退回默认纸张尺寸，交给页面自身回报。
        }
        if (cancelled) {
          return;
        }
        setPdfDoc(document);
        setNumPages(document.numPages);
        setLoading(false);
      })
      .catch((error: unknown) => {
        if (cancelled) {
          return;
        }
        setLoading(false);
        setLoadError(
          isEncryptedError(error) ? t("pdf.encrypted") : t("pdf.loadFailed"),
        );
      });
    return () => {
      cancelled = true;
      void task?.destroy();
    };
  }, [meta.relPath, pdfInfo.sha256, loadNonce]);

  useEffect(() => {
    if (!registerFlush) {
      return;
    }
    registerFlush(async () => {
      await flushRef.current();
      return true;
    });
    return () => registerFlush(null);
  }, [registerFlush]);

  useEffect(() => {
    const onBeforeUnload = () => {
      void flushRef.current();
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => {
      window.removeEventListener("beforeunload", onBeforeUnload);
      void flushRef.current();
    };
  }, []);

  const onPageSize = useCallback((page: number, width: number, height: number) => {
    const pending = pendingSizesRef.current;
    const existing = pending[page];
    if (existing && existing.width === width && existing.height === height) {
      return;
    }
    pending[page] = { width, height };
    if (sizeFrameRef.current !== 0) {
      return;
    }
    // 一次加载会连续回报几十甚至几百页尺寸，合并到一帧里只触发一次重渲染。
    sizeFrameRef.current = requestAnimationFrame(() => {
      sizeFrameRef.current = 0;
      const updates = pendingSizesRef.current;
      pendingSizesRef.current = {};
      setPageSizes((current) => {
        let next: Record<number, { width: number; height: number }> | null = null;
        for (const [key, size] of Object.entries(updates)) {
          const page = Number(key);
          const previous = current[page];
          if (previous && previous.width === size.width && previous.height === size.height) {
            continue;
          }
          next ??= { ...current };
          next[page] = size;
        }
        return next ?? current;
      });
    });
  }, []);

  const maxBaseWidth = useMemo(() => {
    let widest = DEFAULT_PAGE_WIDTH;
    for (const size of Object.values(pageSizes)) {
      widest = Math.max(widest, size.width);
    }
    return widest;
  }, [pageSizes]);

  const activeColor = selectedShape?.color ?? color;
  const activeSizeLevel = useMemo(() => {
    if (!selectedShape) {
      return sizeLevel;
    }
    const location = findShape(store.pages, selectedShape.id);
    const width = (location ? pageSizes[location.page]?.width : undefined) ?? maxBaseWidth;
    const target = (selectedShape.size / 1000) * width * zoom;
    let best = 0;
    let bestDistance = Infinity;
    PEN_SIZES.forEach((px, level) => {
      const distance = Math.abs(px - target);
      if (distance < bestDistance) {
        bestDistance = distance;
        best = level;
      }
    });
    return best;
  }, [maxBaseWidth, pageSizes, selectedShape, sizeLevel, store.pages, zoom]);

  const applyFit = useCallback(() => {
    const scroller = scrollEl ?? scrollRef.current;
    if (!scroller || fitMode === "custom") {
      return;
    }
    const width = scroller.clientWidth;
    if (width <= 0) {
      return;
    }
    const pages = scroller.querySelector<HTMLElement>(".sujian-pdf-pages");
    const styles = pages ? getComputedStyle(pages) : null;
    const padX = styles
      ? (Number.parseFloat(styles.paddingLeft) || 0) +
        (Number.parseFloat(styles.paddingRight) || 0)
      : 0;
    const padY = styles
      ? (Number.parseFloat(styles.paddingTop) || 0) +
        (Number.parseFloat(styles.paddingBottom) || 0)
      : 0;
    const availableWidth = Math.max(120, width - padX);
    const availableHeight = Math.max(120, scroller.clientHeight - padY);
    const currentPage = pageSizes[activePage] ?? pageSizes[1];
    const pageWidth =
      fitMode === "page"
        ? Math.max(1, currentPage?.width ?? maxBaseWidth)
        : Math.max(1, maxBaseWidth);
    const pageHeight = Math.max(1, currentPage?.height ?? DEFAULT_PAGE_HEIGHT);
    const next =
      fitMode === "page"
        ? Math.min(availableWidth / pageWidth, availableHeight / pageHeight)
        : availableWidth / pageWidth;
    const clamped = clamp(next, MIN_ZOOM, MAX_ZOOM);
    setZoom((current) =>
      Math.abs(current - clamped) < 0.001 ? current : clamped,
    );
  }, [activePage, fitMode, maxBaseWidth, pageSizes, scrollEl]);

  /**
   * 首帧先量好容器宽度并算好适宽比例，再挂载页面。否则页面会先按
   * zoom=1 分配一遍画布，紧接着 fit 放大又分配一遍，直接翻倍开销。
   */
  useLayoutEffect(() => {
    if (loading || !pdfDoc || layoutReady) {
      return;
    }
    applyFit();
    setLayoutReady(true);
  }, [applyFit, layoutReady, loading, pdfDoc]);

  useEffect(() => {
    applyFit();
  }, [applyFit, fitNonce]);

  useEffect(() => {
    if (!scrollEl) {
      return;
    }
    const updateToolbar = () => {
      const width = scrollEl.clientWidth;
      setToolbarLevel(width >= 860 ? "full" : width >= 660 ? "compact" : "tight");
    };
    const observer = new ResizeObserver(() => {
      updateToolbar();
      applyFit();
    });
    observer.observe(scrollEl);
    updateToolbar();
    return () => observer.disconnect();
  }, [applyFit, scrollEl]);

  const zoomBy = useCallback((delta: number) => {
    setFitMode("custom");
    setZoom((current) => clamp(current + delta, MIN_ZOOM, MAX_ZOOM));
  }, []);

  const setFit = useCallback((mode: Exclude<FitMode, "custom">) => {
    setFitMode(mode);
    setFitNonce((value) => value + 1);
  }, []);

  const resetZoom = useCallback(() => {
    setFitMode("custom");
    setZoom(1);
  }, []);

  const goToPage = useCallback(
    (page: number, smooth = true) => {
      const target = clamp(page, 1, Math.max(1, numPages));
      const distance = Math.abs(target - activePageRef.current);
      setActivePage(target);
      const element = document.getElementById("sujian-pdf-page-" + target);
      // 跨越大半本书的平滑滚动会沿途逐页挂载再卸载，直接在目标位置落点更稳。
      element?.scrollIntoView({
        block: "start",
        behavior: smooth && distance <= 3 ? "smooth" : "auto",
      });
    },
    [numPages],
  );

  const handleScroll = useCallback(() => {
    if (frameRef.current !== 0) {
      return;
    }
    frameRef.current = requestAnimationFrame(() => {
      frameRef.current = 0;
      const element = scrollRef.current;
      if (!element) {
        return;
      }
      const y = element.scrollTop + 140;
      let top = 8;
      let current = 1;
      // 窗口外的页面还没回报真实尺寸，这里必须和占位高度用同一套兜底，
      // 否则混合纸张尺寸的文档会算出错误的当前页。
      const fallbackHeight = pageSizes[1]?.height ?? DEFAULT_PAGE_HEIGHT;
      for (let page = 1; page <= numPages; page += 1) {
        const size = pageSizes[page];
        const height = (size?.height ?? fallbackHeight) * zoom;
        if (y < top + height) {
          current = page;
          break;
        }
        top += height + PAGE_GAP;
        current = page;
      }
      setActivePage((value) => (value === current ? value : current));
    });
  }, [numPages, pageSizes, zoom]);

  useEffect(() => {
    return () => {
      if (frameRef.current !== 0) {
        cancelAnimationFrame(frameRef.current);
      }
      if (sizeFrameRef.current !== 0) {
        cancelAnimationFrame(sizeFrameRef.current);
      }
    };
  }, []);

  const flashEntry = useCallback((id: string) => {
    setFlash(id);
    if (flashTimerRef.current !== null) {
      window.clearTimeout(flashTimerRef.current);
    }
    flashTimerRef.current = window.setTimeout(() => {
      setFlash(null);
      flashTimerRef.current = null;
    }, 1800);
  }, []);

  useEffect(() => {
    return () => {
      if (flashTimerRef.current !== null) {
        window.clearTimeout(flashTimerRef.current);
      }
    };
  }, []);

  const handleItemsChange = useCallback(
    (page: number, items: InkItem[]) => {
      store.commit(withPage(pagesRef.current, page, (current) => ({ ...current, items })));
    },
    [store.commit],
  );

  const updateSelectedShape = useCallback(
    (patch: Partial<InkShape>) => {
      if (!selectedShapeId) {
        return;
      }
      const location = findShape(store.pages, selectedShapeId);
      if (!location) {
        return;
      }
      store.commit(
        withPage(store.pages, location.page, (current) => ({
          ...current,
          items: current.items.map((item) =>
            item.id === selectedShapeId && isInkShape(item)
              ? { ...item, ...patch }
              : item,
          ),
        })),
      );
    },
    [selectedShapeId, store],
  );

  const applyShapeStyle = useCallback(
    (patch: Partial<InkShapeStyle>) => {
      setShapeStyle((current) => ({ ...current, ...patch }));
      updateSelectedShape(patch);
    },
    [updateSelectedShape],
  );

  const handleColorChange = useCallback(
    (nextColor: InkColor) => {
      setColor(nextColor);
      updateSelectedShape({ color: nextColor });
    },
    [updateSelectedShape],
  );

  const handleSizeLevel = useCallback(
    (level: number) => {
      setSizeLevel(level);
      if (!selectedShapeId) {
        return;
      }
      const location = findShape(store.pages, selectedShapeId);
      if (!location) {
        return;
      }
      const width = pageSizes[location.page]?.width ?? maxBaseWidth;
      updateSelectedShape({
        size: inkSizeFromScreen(PEN_SIZES[level] ?? 2.6, zoom, width),
      });
    },
    [maxBaseWidth, pageSizes, selectedShapeId, store.pages, updateSelectedShape, zoom],
  );

  const selectShapePreset = useCallback((id: string) => {
    const preset = PDF_SHAPE_PRESET_MAP.get(id);
    if (!preset) {
      return;
    }
    setShapePresetId(id);
    setShapeStyle(presetShapeStyle(preset));
    setTool("shape");
    setShapeMenuOpen(false);
    setSelectedShapeId(null);
  }, []);

  const handleSelectShape = useCallback(
    (id: string | null) => {
      setSelectedShapeId(id);
    },
    [],
  );

  const openShapeTextEditor = useCallback(
    (id: string, fallbackText?: string) => {
      const location = findShape(store.pages, id);
      setSelectedShapeId(id);
      setEditingShapeId(id);
      setShapeText(location?.shape.text ?? fallbackText ?? "标注文字");
    },
    [store.pages],
  );

  const closeShapeTextEditor = useCallback(() => {
    setEditingShapeId(null);
    setShapeText("");
  }, []);

  const saveShapeText = useCallback(() => {
    if (!editingShapeId) {
      return;
    }
    const location = findShape(store.pages, editingShapeId);
    const text = shapeText.slice(0, 500) || "标注文字";
    if (location) {
      store.commit(
        withPage(store.pages, location.page, (current) => ({
          ...current,
          items: current.items.map((item) =>
            item.id === editingShapeId && isInkShape(item)
              ? { ...item, text }
              : item,
          ),
        })),
      );
    }
    closeShapeTextEditor();
  }, [closeShapeTextEditor, editingShapeId, shapeText, store]);

  const duplicateSelectedShape = useCallback(() => {
    if (!selectedShapeId) {
      return;
    }
    const location = findShape(store.pages, selectedShapeId);
    if (!location) {
      return;
    }
    const copy: InkShape = {
      ...location.shape,
      id: createInkId("sh"),
      x1: clamp(location.shape.x1 + 0.02, 0, 1),
      y1: clamp(location.shape.y1 + 0.02, 0, 1),
      x2: clamp(location.shape.x2 + 0.02, 0, 1),
      y2: clamp(location.shape.y2 + 0.02, 0, 1),
    };
    store.commit(
      withPage(store.pages, location.page, (current) => ({
        ...current,
        items: [...current.items, copy],
      })),
    );
    setSelectedShapeId(copy.id);
  }, [selectedShapeId, store]);

  const bringSelectedShapeToFront = useCallback(() => {
    if (!selectedShapeId) {
      return;
    }
    const location = findShape(store.pages, selectedShapeId);
    if (!location) {
      return;
    }
    store.commit(
      withPage(store.pages, location.page, (current) => ({
        ...current,
        items: [
          ...current.items.filter((item) => item.id !== selectedShapeId),
          location.shape,
        ],
      })),
    );
  }, [selectedShapeId, store]);

  const deleteSelectedShape = useCallback(() => {
    if (!selectedShapeId) {
      return;
    }
    const location = findShape(store.pages, selectedShapeId);
    if (!location) {
      return;
    }
    store.commit(
      withPage(store.pages, location.page, (current) => ({
        ...current,
        items: current.items.filter((item) => item.id !== selectedShapeId),
      })),
    );
    if (editingShapeId === selectedShapeId) {
      closeShapeTextEditor();
    }
    setSelectedShapeId(null);
  }, [closeShapeTextEditor, editingShapeId, selectedShapeId, store]);

  const nudgeSelectedShape = useCallback(
    (dx: number, dy: number) => {
      if (!selectedShapeId) {
        return;
      }
      const location = findShape(store.pages, selectedShapeId);
      if (!location) {
        return;
      }
      const next: InkShape = {
        ...location.shape,
        x1: clamp(location.shape.x1 + dx, 0, 1),
        y1: clamp(location.shape.y1 + dy, 0, 1),
        x2: clamp(location.shape.x2 + dx, 0, 1),
        y2: clamp(location.shape.y2 + dy, 0, 1),
      };
      store.commit(
        withPage(store.pages, location.page, (current) => ({
          ...current,
          items: current.items.map((item) =>
            item.id === selectedShapeId ? next : item,
          ),
        })),
      );
    },
    [selectedShapeId, store],
  );

  const handleSelection = useCallback((payload: PdfSelectionPayload | null) => {
    setSelection(payload);
  }, []);

  const openNoteEditor = useCallback((note: PdfNote, clientX: number, clientY: number) => {
    const width = 300;
    setNoteError(null);
    setNoteEditor({
      token: Date.now(),
      id: note.id,
      page: note.page,
      x: note.x,
      y: note.y,
      quote: note.quote,
      content: note.content,
      left: clamp(clientX - width / 2, 12, window.innerWidth - width - 12),
      top: clamp(clientY - 40, 72, window.innerHeight - 340),
    });
  }, []);

  const handleNoteOpen = useCallback(
    (note: PdfNote, clientX: number, clientY: number) => {
      goToPage(note.page, true);
      openNoteEditor(note, clientX, clientY);
    },
    [goToPage, openNoteEditor],
  );

  const handleNoteDraft = useCallback((draft: PdfNoteDraft) => {
    const width = 300;
    setNoteError(null);
    setNoteEditor({
      token: Date.now(),
      id: null,
      page: draft.page,
      x: draft.x,
      y: draft.y,
      quote: draft.quote,
      content: "",
      left: clamp(draft.clientX - width / 2, 12, window.innerWidth - width - 12),
      top: clamp(draft.clientY - 40, 72, window.innerHeight - 340),
    });
  }, []);

  useEffect(() => {
    if (noteEditor) {
      noteRef.current?.focus();
    }
  }, [noteEditor?.token]);

  const closeNoteEditor = useCallback(() => {
    setNoteEditor(null);
    setNoteError(null);
  }, []);

  const saveNote = useCallback(() => {
    if (!noteEditor) {
      return;
    }
    const content = noteEditor.content.trim();
    if (content.length === 0) {
      setNoteError(t("pdf.noteEmpty"));
      return;
    }
    const now = new Date().toISOString();
    const next = withPage(store.pages, noteEditor.page, (current) => {
      if (noteEditor.id) {
        return {
          ...current,
          notes: current.notes.map((note) =>
            note.id === noteEditor.id
              ? { ...note, content, updatedAt: now }
              : note,
          ),
        };
      }
      const note: PdfNote = {
        id: createInkId("note"),
        page: noteEditor.page,
        x: noteEditor.x,
        y: noteEditor.y,
        content,
        quote: noteEditor.quote,
        createdAt: now,
        updatedAt: now,
        resolved: false,
      };
      return { ...current, notes: [...current.notes, note] };
    });
    store.commit(next);
    closeNoteEditor();
  }, [closeNoteEditor, noteEditor, store]);

  const deleteNote = useCallback(() => {
    if (!noteEditor?.id) {
      return;
    }
    const id = noteEditor.id;
    const page = noteEditor.page;
    store.commit(
      withPage(store.pages, page, (current) => ({
        ...current,
        notes: current.notes.filter((note) => note.id !== id),
      })),
    );
    closeNoteEditor();
  }, [closeNoteEditor, noteEditor, store]);

  const applyMarkup = useCallback(
    (kind: PdfMarkupKind, markupColor: PdfMarkupColor) => {
      if (!selection) {
        return;
      }
      const markup: PdfMarkup = {
        id: createInkId("mk"),
        page: selection.page,
        kind,
        color: markupColor,
        rects: selection.rects,
        text: selection.text,
        createdAt: new Date().toISOString(),
        resolved: false,
      };
      store.commit(
        withPage(store.pages, selection.page, (current) => ({
          ...current,
          markups: [...current.markups, markup],
        })),
      );
      setSelection(null);
    },
    [selection, store],
  );

  const startSelectionNote = useCallback(() => {
    if (!selection) {
      return;
    }
    const first = selection.rects[0];
    if (!first) {
      return;
    }
    handleNoteDraft({
      page: selection.page,
      x: clamp(first.x + first.w / 2, 0, 1),
      y: clamp(first.y + first.h, 0, 1),
      quote: selection.text,
      clientX: selection.clientX,
      clientY: selection.clientY,
    });
    setSelection(null);
  }, [handleNoteDraft, selection]);

  const handleLocate = useCallback(
    (entry: PdfSidebarEntry) => {
      goToPage(entry.page, true);
      flashEntry(entry.id);
    },
    [flashEntry, goToPage],
  );

  const handleSidebarNote = useCallback(
    (noteId: string, page: number) => {
      const note = pageAnnotations(store.pages, page).notes.find((item) => item.id === noteId);
      if (!note) {
        return;
      }
      goToPage(page, true);
      openNoteEditor(note, window.innerWidth / 2, window.innerHeight / 2);
    },
    [goToPage, openNoteEditor, store.pages],
  );

  const handleDeleteEntry = useCallback(
    (entry: PdfSidebarEntry) => {
      if (entry.kind === "ink") {
        const count = pageAnnotations(store.pages, entry.page).items.length;
        if (count > 0 && !window.confirm(t("pdf.clearInk") + "？")) {
          return;
        }
        store.commit(
          withPage(store.pages, entry.page, (current) => ({ ...current, items: [] })),
        );
      } else if (entry.kind === "markup") {
        store.commit(
          withPage(store.pages, entry.page, (current) => ({
            ...current,
            markups: current.markups.filter((markup) => markup.id !== entry.id),
          })),
        );
      } else {
        store.commit(
          withPage(store.pages, entry.page, (current) => ({
            ...current,
            notes: current.notes.filter((note) => note.id !== entry.id),
          })),
        );
      }
      if (flash === entry.id) {
        setFlash(null);
      }
    },
    [flash, store],
  );

  const handleToggleResolved = useCallback(
    (entry: PdfSidebarEntry) => {
      if (entry.kind === "ink") {
        return;
      }
      store.commit(
        withPage(store.pages, entry.page, (current) =>
          entry.kind === "markup"
            ? {
                ...current,
                markups: current.markups.map((markup) =>
                  markup.id === entry.id
                    ? { ...markup, resolved: !markup.resolved }
                    : markup,
                ),
              }
            : {
                ...current,
                notes: current.notes.map((note) =>
                  note.id === entry.id
                    ? { ...note, resolved: !note.resolved, updatedAt: new Date().toISOString() }
                    : note,
                ),
              },
        ),
      );
    },
    [store],
  );

  const allEntries = useMemo(() => sidebarEntries(store.pages), [store.pages]);
  const windowStart = Math.max(1, activePage - PAGE_WINDOW);
  const windowEnd = Math.min(numPages, activePage + PAGE_WINDOW);
  const numberedEntries = useMemo(
    () => filterSidebarEntries(allEntries, "all", showPure),
    [allEntries, showPure],
  );
  const entryNumbers = useMemo(
    () => annotationNumbers(numberedEntries),
    [numberedEntries],
  );
  const visibleEntries = useMemo(
    () => filterSidebarEntries(allEntries, filter, showPure),
    [allEntries, filter, showPure],
  );
  const stats = useMemo(() => sidebarStats(allEntries), [allEntries]);
  const exportEntries = useMemo(() => exportTextEntries(store.pages), [store.pages]);
  const counts = useMemo(() => countAnnotations(store.pages), [store.pages]);
  const totalAnnotations = counts.ink + counts.markup + counts.notes;

  const handleBadgeClick = useCallback(
    (id: string) => {
      const entry =
        visibleEntries.find((item) => item.id === id) ??
        numberedEntries.find((item) => item.id === id);
      if (!entry) {
        return;
      }
      flashEntry(entry.id);
      const card = Array.from(
        document.querySelectorAll<HTMLElement>("[data-pdf-card]"),
      ).find((element) => element.dataset.pdfCard === id);
      card?.scrollIntoView({ block: "nearest", behavior: "smooth" });
    },
    [flashEntry, numberedEntries, visibleEntries],
  );

  const markdown = useMemo(
    () => buildMarkdownSummary(meta.title, pdfInfo.sourceName, numPages, store.pages),
    [meta.title, numPages, pdfInfo.sourceName, store.pages],
  );

  const exportSummary = useCallback(async () => {
    if (totalAnnotations === 0) {
      notifySuccess(t("pdf.exportEmpty"));
      return;
    }
    setExportOpen(false);
    setExporting(true);
    try {
      const selected = await save({
        defaultPath: safeFileBase(meta.title) + "-批注摘要.md",
        filters: [{ name: "Markdown", extensions: ["md"] }],
      });
      if (!selected) {
        return;
      }
      await storage.pdfSummaryExport(meta.relPath, selected, markdown);
      notifySuccess(t("pdf.exported"), selected);
    } catch (error: unknown) {
      notifyError(t("pdf.exportFailed"), error);
    } finally {
      setExporting(false);
    }
  }, [markdown, meta.relPath, meta.title, totalAnnotations]);

  const copySummary = useCallback(async () => {
    setExportOpen(false);
    try {
      await writeClipboard(markdown);
      notifySuccess(t("pdf.copied"));
    } catch (error: unknown) {
      notifyError(t("pdf.copyFailed"), error);
    }
  }, [markdown]);

  const handleExportPdf = useCallback(async () => {
    if (exporting) {
      return;
    }
    if (exportMode === "notes" && exportEntries.length === 0) {
      notifySuccess(t("pdf.exportEmptyText"));
      return;
    }
    setExporting(true);
    try {
      const buffer = await storage.pdfRead(meta.relPath);
      const result = await buildPdfExport({
        sourceBytes: new Uint8Array(buffer),
        pages: store.pages,
        pageCount: numPages,
        activePage,
        title: meta.title,
        sourceName: pdfInfo.sourceName,
        mode: exportMode,
        range: exportRange,
        margin: exportMargin,
        summary: exportSummaryPage,
      });
      const selected = await save({
        defaultPath: exportFileName(meta.title, exportMode),
        filters: [{ name: "PDF", extensions: ["pdf"] }],
      });
      if (!selected) {
        return;
      }
      await storage.pdfExport(meta.relPath, selected, bytesToBase64(result));
      notifySuccess(t("pdf.exportedPdf"), selected);
      setExportOpen(false);
    } catch (error: unknown) {
      if (error instanceof PdfExportError && error.code === "empty") {
        notifySuccess(t("pdf.exportEmptyText"));
      } else if (error instanceof PdfExportError && error.code === "encrypted") {
        notifyError(t("pdf.exportEncrypted"), error);
      } else {
        notifyError(t("pdf.exportPdfFailed"), error);
      }
    } finally {
      setExporting(false);
    }
  }, [
    activePage,
    exportEntries.length,
    exportMargin,
    exportMode,
    exportRange,
    exportSummaryPage,
    exporting,
    meta.relPath,
    meta.title,
    numPages,
    pdfInfo.sourceName,
    store.pages,
  ]);

  useEffect(() => {
    if (!settingsOpen) {
      return;
    }
    const handler = (event: PointerEvent) => {
      if (!settingsRef.current?.contains(event.target as Node)) {
        setSettingsOpen(false);
      }
    };
    window.addEventListener("pointerdown", handler);
    return () => window.removeEventListener("pointerdown", handler);
  }, [settingsOpen]);

  useEffect(() => {
    if (tool !== "select") {
      setSelection(null);
    }
    if (tool !== "shape") {
      setShapeMenuOpen(false);
    }
  }, [tool]);

  const handleSurfacePointerDown = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      if (!autoFocusStrokes || annotationFocus) {
        return;
      }
      if (tool === "select" || tool === "note") {
        return;
      }
      const target = event.target;
      if (
        target instanceof Element &&
        target.closest("button, a, input, textarea, select")
      ) {
        return;
      }
      onAnnotationFocusChange(true);
    },
    [annotationFocus, autoFocusStrokes, onAnnotationFocusChange, tool],
  );

  useEffect(() => {
    if (!editingShapeId) {
      return;
    }
    shapeInputRef.current?.focus();
    shapeInputRef.current?.select();
  }, [editingShapeId]);

  useEffect(() => {
    if (!shapeMenuOpen) {
      return;
    }
    const handler = (event: PointerEvent) => {
      if (!shapeMenuRef.current?.contains(event.target as Node)) {
        setShapeMenuOpen(false);
      }
    };
    window.addEventListener("pointerdown", handler);
    return () => window.removeEventListener("pointerdown", handler);
  }, [shapeMenuOpen]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.isContentEditable)
      ) {
        return;
      }
      const key = event.key.toLowerCase();
      if ((event.ctrlKey || event.metaKey) && key === "z") {
        event.preventDefault();
        if (event.shiftKey) {
          store.redo();
        } else {
          store.undo();
        }
        return;
      }
      if ((event.ctrlKey || event.metaKey) && key === "y") {
        event.preventDefault();
        store.redo();
        return;
      }
      if ((event.ctrlKey || event.metaKey) && key === "d") {
        event.preventDefault();
        duplicateSelectedShape();
        return;
      }
      if (event.key === "Delete" || event.key === "Backspace") {
        if (selectedShapeId) {
          event.preventDefault();
          deleteSelectedShape();
        }
        return;
      }
      if (event.ctrlKey || event.metaKey || event.altKey) {
        return;
      }
      if (event.key === "Escape") {
        if (exportOpen) {
          setExportOpen(false);
        } else if (editingShapeId) {
          closeShapeTextEditor();
        } else if (shapeMenuOpen) {
          setShapeMenuOpen(false);
        } else if (selectedShapeId) {
          setSelectedShapeId(null);
        } else if (shapePanelOpen) {
          setShapePanelOpen(false);
        } else if (settingsOpen) {
          setSettingsOpen(false);
        } else if (noteEditor) {
          closeNoteEditor();
        } else if (selection) {
          setSelection(null);
        } else if (annotationFocus) {
          onAnnotationFocusChange(false);
        } else if (tool !== "select") {
          setTool("select");
        }
        return;
      }
      if (event.key === "[" || event.key === "]") {
        event.preventDefault();
        const next = clamp(activeSizeLevel + (event.key === "]" ? 1 : -1), 0, 2);
        handleSizeLevel(next);
        return;
      }
      if (selectedShapeId && event.key.startsWith("Arrow")) {
        const step = event.shiftKey ? 0.01 : 0.001;
        const delta =
          event.key === "ArrowLeft"
            ? [-step, 0]
            : event.key === "ArrowRight"
              ? [step, 0]
              : event.key === "ArrowUp"
                ? [0, -step]
                : event.key === "ArrowDown"
                  ? [0, step]
                  : null;
        if (delta) {
          event.preventDefault();
          nudgeSelectedShape(delta[0] ?? 0, delta[1] ?? 0);
        }
        return;
      }
      const found = TOOLS.find((item) => item.shortcut.toLowerCase() === key);
      if (found) {
        event.preventDefault();
        setTool(found.id);
        if (found.id === "select" && annotationFocus) {
          onAnnotationFocusChange(false);
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    closeNoteEditor,
    closeShapeTextEditor,
    activeSizeLevel,
    deleteSelectedShape,
    duplicateSelectedShape,
    editingShapeId,
    exportOpen,
    handleSizeLevel,
    noteEditor,
    nudgeSelectedShape,
    selection,
    selectedShapeId,
    shapeMenuOpen,
    shapePanelOpen,
    annotationFocus,
    onAnnotationFocusChange,
    settingsOpen,
    store,
    tool,
  ]);

  const saveLabel =
    store.status === "saving"
      ? t("pdf.saving")
      : store.status === "dirty" || store.status === "error"
        ? t("pdf.unsaved")
        : t("pdf.saved");


  if (loadError) {
    return (
      <div className="sujian-pdf-reader">
        <div className="sujian-pdf-state">
          <FileText size={34} />
          <h2>{meta.title}</h2>
          <p>{loadError}</p>
          <button type="button" className="sujian-pdf-primary" onClick={() => setLoadNonce((value) => value + 1)}>
            重试
          </button>
        </div>
      </div>
    );
  }

  if (loading || !pdfDoc) {
    return (
      <div className="sujian-pdf-reader">
        <div className="sujian-pdf-state">
          <Loader2 size={30} className="sujian-pdf-spin" />
          <h2>{meta.title}</h2>
          <p>{t("pdf.loading")} {progress > 0 ? progress + "%" : ""}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="sujian-pdf-reader" data-toolbar={toolbarLevel}>
      <header className="sujian-pdf-header">
        <div className="sujian-pdf-file">
          <FileText size={18} />
          <div>
            <strong>{meta.title}</strong>
            <span>
              {pdfInfo.sourceName} · {numPages} 页 · {t("pdf.source")}
            </span>
          </div>
        </div>
        <div className="sujian-pdf-header-actions">
          {exporting ? <Loader2 size={15} className="sujian-pdf-spin" /> : null}
          <button
            type="button"
            className={"sujian-pdf-tool" + (shapePanelOpen ? " is-active" : "")}
            title={t("pdf.shapeLibrary")}
            aria-pressed={shapePanelOpen}
            onClick={() => {
              const next = !shapePanelOpen;
              setShapePanelOpen(next);
              if (next) {
                onCloseSidebar();
              }
            }}
          >
            <LayoutGrid size={16} />
            <span>{t("pdf.shapeLibrary")}</span>
          </button>
          <div className="sujian-pdf-menu-anchor" ref={exportRef}>
            <button
              type="button"
              className={
                "sujian-pdf-tool sujian-pdf-export" +
                (exportOpen ? " is-active" : "")
              }
              title={t("pdf.export")}
              onClick={() => {
                setSettingsOpen(false);
                setExportOpen((value) => !value);
              }}
            >
              <Download size={16} />
              <span>{t("pdf.export")}</span>
            </button>
            {exportOpen ? (
              <div className="sujian-pdf-menu">
                <button type="button" onClick={() => void exportSummary()}>
                  <Download size={14} />
                  {t("pdf.exportMarkdown")}
                </button>
                <button type="button" onClick={() => void copySummary()}>
                  <Copy size={14} />
                  {t("pdf.copyMarkdown")}
                </button>
              </div>
            ) : null}
          </div>

          <button
            type="button"
            className={
              "sujian-pdf-tool sujian-pdf-focus" +
              (annotationFocus ? " is-active" : "")
            }
            title={t("pdf.annotationFocusHint")}
            aria-pressed={annotationFocus}
            onClick={() => onAnnotationFocusChange(!annotationFocus)}
          >
            <Focus size={15} />
            <span>
              {annotationFocus
                ? t("pdf.exitAnnotationFocus")
                : t("pdf.annotationFocus")}
            </span>
          </button>

          <button
            type="button"
            className={"sujian-pdf-tool" + (sidebarOpen ? " is-active" : "")}
            title={t("pdf.toggleSidebar")}
            aria-pressed={sidebarOpen}
            onClick={() => {
              if (!sidebarOpen) {
                setShapePanelOpen(false);
              }
              onToggleSidebar();
            }}
          >
            <PanelRight size={16} />
            <span>{totalAnnotations}</span>
          </button>

          <div className="sujian-pdf-menu-anchor" ref={settingsRef}>
            <button
              type="button"
              className={
                "sujian-pdf-icon-button" + (settingsOpen ? " is-active" : "")
              }
              title={t("pdf.settings")}
              aria-label={t("pdf.settings")}
              aria-expanded={settingsOpen}
              onClick={() => {
                setExportOpen(false);
                setSettingsOpen((value) => !value);
              }}
            >
              <Settings2 size={16} />
            </button>
            {settingsOpen ? (
              <div
                className="sujian-pdf-settings"
                role="dialog"
                aria-label={t("pdf.settings")}
              >
                <p className="sujian-pdf-settings-head">{t("pdf.settings")}</p>
                <label className="sujian-pdf-settings-option">
                  <input
                    type="checkbox"
                    checked={autoFocusStrokes}
                    onChange={(event) =>
                      onAutoFocusStrokesChange(event.currentTarget.checked)
                    }
                  />
                  <span>{t("pdf.autoFocus")}</span>
                </label>
                <p className="sujian-pdf-settings-hint">
                  {t("pdf.autoFocusHint")}
                </p>
                <label className="sujian-pdf-settings-option">
                  <input
                    type="checkbox"
                    checked={manualLayout}
                    onChange={(event) =>
                      onManualLayoutChange(event.currentTarget.checked)
                    }
                  />
                  <span>{t("pdf.manualLayout")}</span>
                </label>
                <p className="sujian-pdf-settings-hint">
                  {t("pdf.manualLayoutHint")}
                </p>
                <div className="sujian-pdf-settings-sep" />
                <p className="sujian-pdf-settings-head">
                  {t("pdf.numberSettings")}
                </p>
                <label className="sujian-pdf-settings-option">
                  <input
                    type="checkbox"
                    checked={inlineNumbers}
                    onChange={(event) =>
                      onInlineNumbersChange(event.currentTarget.checked)
                    }
                  />
                  <span>{t("pdf.inlineNumbers")}</span>
                </label>
                <p className="sujian-pdf-settings-hint">
                  {t("pdf.inlineNumbersHint")}
                </p>
                <label className="sujian-pdf-settings-option">
                  <input
                    type="checkbox"
                    checked={pageNumbers}
                    onChange={(event) =>
                      onPageNumbersChange(event.currentTarget.checked)
                    }
                  />
                  <span>{t("pdf.pageNumbers")}</span>
                </label>
                <p className="sujian-pdf-settings-hint">
                  {t("pdf.pageNumbersHint")}
                </p>
                <label className="sujian-pdf-settings-field">
                  <span>{t("pdf.leaderLines")}</span>
                  <select
                    value={leaderLines}
                    onChange={(event) =>
                      onLeaderLinesChange(
                        event.currentTarget.value as PdfLeaderLines,
                      )
                    }
                  >
                    <option value="hover">{t("pdf.leaderHover")}</option>
                    <option value="always">{t("pdf.leaderAlways")}</option>
                    <option value="off">{t("pdf.leaderOff")}</option>
                  </select>
                </label>
                <p className="sujian-pdf-settings-hint">
                  {t("pdf.leaderLinesHint")}
                </p>
              </div>
            ) : null}
          </div>
        </div>
      </header>

      <div className="sujian-pdf-toolbar" role="toolbar" aria-label="PDF 批注工具">
        <div className="sujian-pdf-toolgroup nav">
          <button
            type="button"
            className="sujian-pdf-icon-button"
            title={t("pdf.previousPage")}
            disabled={activePage <= 1}
            onClick={() => goToPage(activePage - 1)}
          >
            <ChevronLeft size={16} />
          </button>
          <span className="sujian-pdf-page-number">
            {activePage} / {numPages}
          </span>
          <button
            type="button"
            className="sujian-pdf-icon-button"
            title={t("pdf.nextPage")}
            disabled={activePage >= numPages}
            onClick={() => goToPage(activePage + 1)}
          >
            <ChevronRight size={16} />
          </button>
        </div>

        <div className="sujian-pdf-toolgroup tools">
          {TOOLS.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                className={"sujian-pdf-tool" + (tool === item.id ? " is-active" : "")}
                title={item.label + " (" + item.shortcut + ")"}
                aria-pressed={tool === item.id}
                onClick={() => {
                  setTool(item.id);
                  if (item.id === "select" && annotationFocus) {
                    onAnnotationFocusChange(false);
                  }
                }}
              >
                <Icon size={15} />
              </button>
            );
          })}
          {tool === "shape" ? (
            <div className="sujian-pdf-menu-anchor" ref={shapeMenuRef}>
              <button
                type="button"
                className="sujian-pdf-tool sujian-pdf-shape-trigger"
                title={t("pdf.shapeLibrary")}
                aria-expanded={shapeMenuOpen}
                onClick={() => setShapeMenuOpen((value) => !value)}
              >
                <PdfShapeIcon id={shapePreset.icon} width={18} height={14} />
                <span>{shapePreset.label}</span>
                <ChevronDown size={11} />
              </button>
              {shapeMenuOpen ? (
                <div className="sujian-pdf-menu sujian-pdf-shape-menu">
                  <div className="sujian-pdf-shape-menu-grid">
                    {POPULAR_SHAPE_IDS.map((id) => {
                      const preset = PDF_SHAPE_PRESET_MAP.get(id);
                      if (!preset) {
                        return null;
                      }
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          className={"sujian-pdf-shape-option" + (shapePresetId === preset.id ? " is-active" : "")}
                          onClick={() => selectShapePreset(preset.id)}
                        >
                          <PdfShapeIcon id={preset.icon} width={24} height={18} />
                          <span>{preset.label}</span>
                        </button>
                      );
                    })}
                  </div>
                  <button
                    type="button"
                    className="sujian-pdf-shape-more"
                    onClick={() => {
                      setShapeMenuOpen(false);
                      setShapePanelOpen(true);
                      onCloseSidebar();
                    }}
                  >
                    {t("pdf.shapeAll")}
                    <ChevronRight size={13} />
                  </button>
                </div>
              ) : null}
            </div>
          ) : null}
          {tool === "shape" ? (
            <button
              type="button"
              className={"sujian-pdf-tool" + (shapePanelOpen ? " is-active" : "")}
              title={t("pdf.shapeStyle")}
              aria-pressed={shapePanelOpen}
              onClick={() => {
                const next = !shapePanelOpen;
                setShapePanelOpen(next);
                if (next) {
                  onCloseSidebar();
                }
              }}
            >
              <SlidersHorizontal size={15} />
            </button>
          ) : null}
        </div>

        {(tool === "pen" || tool === "highlighter" || tool === "shape") ? (
          <div className="sujian-pdf-toolgroup colors">
            {INK_COLORS.map((ink) => (
              <button
                key={ink.id}
                type="button"
                className={"sujian-pdf-swatch" + (activeColor === ink.id ? " is-active" : "")}
                title={ink.id}
                style={{ background: "var(" + ink.cssVar + ")" }}
                onClick={() => handleColorChange(ink.id)}
              />
            ))}
          </div>
        ) : null}

        {tool === "pen" || tool === "highlighter" || tool === "eraser" || tool === "shape" ? (
          <div className="sujian-pdf-toolgroup sizes" title={t("pdf.size")}>
            {[0, 1, 2].map((level) => (
              <button
                key={level}
                type="button"
                className={"sujian-pdf-size-dot" + (activeSizeLevel === level ? " is-active" : "")}
                title={["细", "中", "粗"][level]}
                onClick={() => handleSizeLevel(level)}
              >
                <span style={{ width: 4 + level * 3, height: 4 + level * 3 }} />
              </button>
            ))}
          </div>
        ) : null}

        <div className="sujian-pdf-toolgroup history">
          <button
            type="button"
            className="sujian-pdf-icon-button"
            title={t("pdf.undo")}
            disabled={!store.canUndo}
            onClick={store.undo}
          >
            <Undo2 size={15} />
          </button>
          <button
            type="button"
            className="sujian-pdf-icon-button"
            title={t("pdf.redo")}
            disabled={!store.canRedo}
            onClick={store.redo}
          >
            <Redo2 size={15} />
          </button>
        </div>

        <div className="sujian-pdf-toolgroup zoom">
          <button
            type="button"
            className="sujian-pdf-icon-button"
            title={t("pdf.zoomOut")}
            onClick={() => zoomBy(-ZOOM_STEP)}
          >
            <Minus size={14} />
          </button>
          <button
            type="button"
            className="sujian-pdf-zoom-value"
            title={t("pdf.zoomReset")}
            onClick={resetZoom}
          >
            {Math.round(zoom * 100)}%
          </button>
          <button
            type="button"
            className="sujian-pdf-icon-button"
            title={t("pdf.zoomIn")}
            onClick={() => zoomBy(ZOOM_STEP)}
          >
            <Plus size={14} />
          </button>
          <button
            type="button"
            className={
              "sujian-pdf-icon-button" +
              (fitMode === "width" ? " is-active" : "")
            }
            title={t("pdf.fitWidth")}
            onClick={() => setFit("width")}
          >
            <Maximize2 size={14} />
          </button>
          <button
            type="button"
            className={
              "sujian-pdf-icon-button" +
              (fitMode === "page" ? " is-active" : "")
            }
            title={t("pdf.fitPage")}
            onClick={() => setFit("page")}
          >
            <Scan size={14} />
          </button>
        </div>
      </div>

      <div
        ref={bodyRef}
        className="sujian-pdf-body"
        data-sidebar={sidebarMode}
        data-open={sidebarOpen ? "true" : "false"}
      >
        <div
          ref={scrollRef}
          className="sujian-pdf-scroll"
          onScroll={handleScroll}
          onPointerDownCapture={handleSurfacePointerDown}
        >
          {shaMismatch ? (
            <div className="sujian-pdf-warning">
              <AlertTriangle size={15} />
              {t("pdf.shaMismatch")}
            </div>
          ) : null}
          <div className="sujian-pdf-pages">
            {layoutReady
              ? Array.from({ length: numPages }, (_, index) => {
                  const pageNumber = index + 1;
                  const visible =
                    pageNumber >= windowStart && pageNumber <= windowEnd;
                  if (!visible) {
                    // 窗口外的页面只占位，撑住滚动高度和锚点，不挂画布。
                    const size = pageSizes[pageNumber] ?? pageSizes[1];
                    return (
                      <PdfPagePlaceholder
                        key={loadNonce + "-" + pageNumber}
                        pageNumber={pageNumber}
                        width={(size?.width ?? DEFAULT_PAGE_WIDTH) * zoom}
                        height={(size?.height ?? DEFAULT_PAGE_HEIGHT) * zoom}
                      />
                    );
                  }
                  return (
                    <PdfPage
                      key={loadNonce + "-" + pageNumber}
                      pdf={pdfDoc}
                      pageNumber={pageNumber}
                      zoom={zoom}
                      tool={tool}
                      shapeKind={shapePreset.kind}
                      shapeStyle={shapeStyle}
                      color={color}
                      penPx={penPx}
                      highlighterPx={highlighterPx}
                      eraserPx={eraserPx}
                      annotations={pageAnnotations(store.pages, pageNumber)}
                      annotationNumbers={entryNumbers}
                      showInlineNumbers={sidebarOpen && inlineNumbers}
                      showPageNumbers={sidebarOpen && pageNumbers}
                      hoverId={hoverId}
                      scrollRoot={scrollEl}
                      flashId={flash}
                      selectedId={selectedShapeId}
                      onSize={onPageSize}
                      onSelection={handleSelection}
                      onItemsChange={handleItemsChange}
                      onNoteDraft={handleNoteDraft}
                      onNoteOpen={handleNoteOpen}
                      onHover={setHoverId}
                      onBadgeClick={handleBadgeClick}
                      onSelect={handleSelectShape}
                      onEditShapeText={openShapeTextEditor}
                      onToolChange={setTool}
                    />
                  );
                })
              : null}
          </div>
        </div>

        {shapePanelOpen ? (
          <PdfShapePanel
            selectedShape={selectedShape}
            panelPreset={panelPreset}
            panelStyle={panelStyle}
            shapeKind={shapeKind}
            shapePresetId={shapePresetId}
            activeColor={activeColor}
            activeSizeLevel={activeSizeLevel}
            selectedSizeLabel={selectedSizeLabel}
            styleTarget={styleTarget}
            onClose={() => setShapePanelOpen(false)}
            onSelectPreset={selectShapePreset}
            onColor={handleColorChange}
            onSize={handleSizeLevel}
            onStyle={applyShapeStyle}
            onDuplicate={duplicateSelectedShape}
            onFront={bringSelectedShapeToFront}
            onDelete={deleteSelectedShape}
          />
        ) : null}

        {sidebarOpen ? (
          <PdfSidebar
            entries={visibleEntries}
            numbers={entryNumbers}
            stats={stats}
            activePage={activePage}
            filter={filter}
            showPure={showPure}
            hoverId={hoverId}
            onFilter={setFilter}
            onTogglePure={setShowPure}
            onHover={setHoverId}
            onLocate={handleLocate}
            onDelete={handleDeleteEntry}
            onToggleResolved={handleToggleResolved}
            onOpenNote={handleSidebarNote}
            onClose={onCloseSidebar}
          />
        ) : null}
        {sidebarOpen ? (
          <PdfLeaderLayer
            containerRef={bodyRef}
            entries={visibleEntries}
            hoverId={hoverId}
            zoom={zoom}
            mode={leaderLines}
            inlineNumbers={inlineNumbers}
            pageNumbers={pageNumbers}
          />
        ) : null}
        {sidebarMode === "overlay" && sidebarOpen ? (
          <div
            className="sujian-pdf-drawer-scrim"
            aria-hidden="true"
            onClick={onCloseSidebar}
          />
        ) : null}

      </div>

      <footer className="sujian-pdf-footer">
        <span>{pageLabel(activePage, numPages)}</span>
        <span className={"sujian-pdf-help tool-" + tool}>{TOOL_HINTS[tool]}</span>
        <span className={"sujian-pdf-save is-" + store.status} title={store.error ?? undefined}>
          {store.status === "error" ? (
            <button type="button" onClick={store.retry}>
              {saveLabel} · 重试
            </button>
          ) : (
            saveLabel
          )}
        </span>
      </footer>

      {exportOpen ? (
        <PdfExportDialog
          mode={exportMode}
          range={exportRange}
          margin={exportMargin}
          summary={exportSummaryPage}
          pageCount={numPages}
          activePage={activePage}
          pages={store.pages}
          entries={exportEntries}
          fileName={exportFileName(meta.title, exportMode)}
          exporting={exporting}
          onMode={setExportMode}
          onRange={setExportRange}
          onMargin={setExportMargin}
          onSummary={setExportSummaryPage}
          onCancel={() => setExportOpen(false)}
          onConfirm={() => void handleExportPdf()}
          onExportMarkdown={() => void exportSummary()}
          onCopyMarkdown={() => void copySummary()}
        />
      ) : null}

      {editingShapeId ? (
        <div
          className="sujian-pdf-shape-dialog"
          onPointerDown={(event) => event.stopPropagation()}
        >
          <header>
            <span>{t("pdf.shapeText")}</span>
            <button
              type="button"
              className="sujian-pdf-icon-button"
              onClick={closeShapeTextEditor}
            >
              <X size={14} />
            </button>
          </header>
          <input
            ref={shapeInputRef}
            type="text"
            value={shapeText}
            placeholder={t("pdf.shapeTextPlaceholder")}
            onChange={(event) => setShapeText(event.currentTarget.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                saveShapeText();
              } else if (event.key === "Escape") {
                event.preventDefault();
                closeShapeTextEditor();
              }
            }}
          />
          <footer>
            <button type="button" className="sujian-pdf-secondary" onClick={closeShapeTextEditor}>
              {t("common.cancel")}
            </button>
            <button type="button" className="sujian-pdf-primary" onClick={saveShapeText}>
              <Check size={14} />
              {t("pdf.shapeTextSave")}
            </button>
          </footer>
        </div>
      ) : null}

      {selection && !noteEditor ? (
        <div
          className="sujian-pdf-selection-menu"
          style={{
            left: clamp(selection.clientX, 170, window.innerWidth - 170),
            top: clamp(selection.clientY - 12, 76, window.innerHeight - 60),
          }}
          onPointerDown={(event) => event.preventDefault()}
        >
          <div className="sujian-pdf-selection-colors">
            {PDF_MARKUP_COLORS.map((markupColor) => (
              <button
                key={markupColor}
                type="button"
                className="sujian-pdf-markup-dot"
                title={t("pdf.selectionHighlight") + " · " + markupColor}
                style={{
                  background: PDF_MARKUP_FILL[markupColor],
                  borderColor: PDF_MARKUP_STROKE[markupColor],
                }}
                onClick={() => applyMarkup("highlight", markupColor)}
              />
            ))}
          </div>
          <span className="sujian-pdf-selection-divider" />
          <button
            type="button"
            className="sujian-pdf-selection-action"
            onClick={() => applyMarkup("underline", "yellow")}
          >
            {t("pdf.selectionUnderline")}
          </button>
          <button
            type="button"
            className="sujian-pdf-selection-action"
            onClick={() => applyMarkup("strike", "yellow")}
          >
            {t("pdf.selectionStrike")}
          </button>
          <button
            type="button"
            className="sujian-pdf-selection-action"
            onClick={startSelectionNote}
          >
            <StickyNote size={13} />
            {t("pdf.selectionNote")}
          </button>
        </div>
      ) : null}

      {noteEditor ? (
        <div
          className="sujian-pdf-note-editor"
          style={{ left: noteEditor.left, top: noteEditor.top }}
          onPointerDown={(event) => event.stopPropagation()}
        >
          <header>
            <span>
              {t("pdf.kind.note")} · {t("pdf.page")} {noteEditor.page}
            </span>
            <button type="button" className="sujian-pdf-icon-button" onClick={closeNoteEditor}>
              <X size={14} />
            </button>
          </header>
          {noteEditor.quote ? (
            <blockquote>{noteEditor.quote}</blockquote>
          ) : null}
          <textarea
            ref={noteRef}
            value={noteEditor.content}
            placeholder={t("pdf.notePlaceholder")}
            onChange={(event) => {
              const value = event.currentTarget.value;
              setNoteEditor((current) => (current ? { ...current, content: value } : current));
              setNoteError(null);
            }}
            onKeyDown={(event) => {
              if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
                event.preventDefault();
                saveNote();
              } else if (event.key === "Escape") {
                event.preventDefault();
                closeNoteEditor();
              }
            }}
          />
          {noteError ? <p className="sujian-pdf-note-error">{noteError}</p> : null}
          <footer>
            {noteEditor.id ? (
              <button type="button" className="sujian-pdf-danger-link" onClick={deleteNote}>
                {t("pdf.noteDelete")}
              </button>
            ) : (
              <span />
            )}
            <div>
              <button type="button" className="sujian-pdf-secondary" onClick={closeNoteEditor}>
                {t("common.cancel")}
              </button>
              <button type="button" className="sujian-pdf-primary" onClick={saveNote}>
                <Check size={14} />
                {t("pdf.noteSave")}
              </button>
            </div>
          </footer>
        </div>
      ) : null}
    </div>
  );
}

