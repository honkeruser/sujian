import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import {
  ArrowLeft,
  Brush,
  ChevronDown,
  CornerDownRight,
  Download,
  GitFork,
  ListTree,
  Loader2,
  Network,
  Palette,
  Plus,
  Redo2,
  Sparkles,
  Trash2,
  Undo2,
} from "lucide-react";
import type {
  MindElixirData,
  MindElixirInstance,
} from "mind-elixir";
import { Dialog } from "../../components/Dialog";
import { cssColor } from "../../lib/css-color";
import { cn } from "../../lib/format";
import * as storage from "../../lib/storage";
import { t, type MessageKey } from "../../locales/zh-CN";
import { notifyError, notifyInfo, notifySuccess } from "../../stores/toast-store";
import type { MindmapOpenRequest } from "./MindmapBlock";
import { emitMindmapSaved, type MindmapAssetStats } from "./mindmap-events";
import {
  MINDMAP_THEME_IDS,
  createMindmapTheme,
  layoutDirection,
  layoutFromDirection,
  resolveMindmapTheme,
  type MindmapLayoutId,
  type MindmapThemeId,
} from "./mindmap-themes";
import {
  collectDocumentHeadings,
  createMindmapData,
  generateFromHeadings,
  isMindmapData,
  normalizeMindmapTitle,
  type DocumentHeading,
} from "./mindmap-model";

type SaveStatus = "loading" | "ready" | "dirty" | "saving" | "saved" | "error";

const STATUS_LABELS: Record<SaveStatus, MessageKey> = {
  loading: "editor.mindmap.statusLoading",
  ready: "editor.mindmap.statusReady",
  dirty: "editor.mindmap.statusDirty",
  saving: "editor.mindmap.statusSaving",
  saved: "editor.mindmap.statusReady",
  error: "editor.mindmap.statusError",
};

function readStyleColors(): string[] {
  return Array.from({ length: 8 }, (_, index) =>
    cssColor("--mindmap-color-" + (index + 1)),
  );
}

const FONT_SIZES = ["12px", "14px", "16px", "18px", "20px", "24px", "28px"];

interface MindmapEditorProps {
  request: MindmapOpenRequest;
  pageId: string;
  pageTitle: string;
  onClose: (result: { file: string; title: string }) => void;
  onConvertOutline: (
    data: MindElixirData,
    file: string,
  ) => Promise<boolean>;
  onRegisterFlush: (flush: (() => Promise<boolean>) | null) => void;
}

function isInteractiveTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) {
    return false;
  }
  return Boolean(
    target.closest(
      "input, textarea, select, button, a, [contenteditable]:not([contenteditable='false']), [role='button']",
    ),
  );
}

function safeFileName(title: string): string {
  const cleaned = title
    .replace(/[\\/:*?"<>|]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80);
  return cleaned || "mindmap";
}

function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.rel = "noopener";
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

interface ToolbarButtonProps {
  label: string;
  onClick: () => void;
  children: ReactNode;
  disabled?: boolean;
}

function ToolbarButton({
  label,
  onClick,
  children,
  disabled = false,
}: ToolbarButtonProps) {
  return (
    <button
      type="button"
      className="sujian-mindmap-tool"
      onClick={onClick}
      onMouseDown={(event) => event.preventDefault()}
      disabled={disabled}
      title={label}
    >
      {children}
      <span>{label}</span>
    </button>
  );
}

export function MindmapEditor({
  request,
  pageId,
  pageTitle,
  onClose,
  onConvertOutline,
  onRegisterFlush,
}: MindmapEditorProps) {
  const mountRef = useRef<HTMLDivElement>(null);
  const mindRef = useRef<MindElixirInstance | null>(null);
  const fileRef = useRef(request.file);
  const titleRef = useRef(request.title || pageTitle);
  const scheduleRef = useRef<() => void>(() => undefined);
  const saveNowRef = useRef<() => Promise<boolean>>(async () => true);
  const saveTimerRef = useRef<number | null>(null);
  const saveChainRef = useRef<Promise<boolean>>(Promise.resolve(true));
  const aliveRef = useRef(true);
  const exitingRef = useRef(false);
  const styleRef = useRef<HTMLDivElement>(null);
  const themeRef = useRef<HTMLDivElement>(null);
  const pendingHeadingsRef = useRef<DocumentHeading[]>([]);

  const [title, setTitle] = useState(request.title || pageTitle);
  const [ready, setReady] = useState(false);
  const [status, setStatus] = useState<SaveStatus>("loading");
  const [loadMessage, setLoadMessage] = useState<string | null>(null);
  const [initError, setInitError] = useState<string | null>(null);
  const [styleOpen, setStyleOpen] = useState(false);
  const [styleColor, setStyleColor] = useState("");
  const [fontSize, setFontSize] = useState("");
  const [themeOpen, setThemeOpen] = useState(false);
  const [themeId, setThemeId] = useState<MindmapThemeId>("sujian");
  const [layout, setLayout] = useState<MindmapLayoutId>("side");
  const [confirmGenerate, setConfirmGenerate] = useState(false);
  const [headingCount, setHeadingCount] = useState(0);
  const [busy, setBusy] = useState(false);
  const styleColors = readStyleColors();

  const updateStatus = useCallback((next: SaveStatus) => {
    if (!aliveRef.current) {
      return;
    }
    setStatus(next);
  }, []);

  const syncStyle = useCallback(() => {
    const current = mindRef.current?.currentNode;
    setStyleColor(current?.nodeObj.style?.color ?? "");
    setFontSize(current?.nodeObj.style?.fontSize ?? "");
  }, []);

  const saveNow = useCallback((): Promise<boolean> => {
    if (saveTimerRef.current !== null) {
      window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    // Capture the live model before the save is queued so a page switch or
    // unmount cannot discard edits that are already waiting in the chain.
    const mind = mindRef.current;
    const data = mind ? mind.getData() : null;
    const run = async (): Promise<boolean> => {
      if (!mind || !data) {
        return true;
      }
      const normalizedTitle = normalizeMindmapTitle(titleRef.current);
      if (normalizedTitle !== titleRef.current) {
        titleRef.current = normalizedTitle;
        if (aliveRef.current) {
          setTitle(normalizedTitle);
        }
      }
      let svg: string | null = null;
      try {
        svg = (await mind.exportSvg(true).text()).trim() || null;
      } catch {
        svg = null;
      }
      updateStatus("saving");
      try {
        const saved = await storage.mindmapSave(
          pageId,
          fileRef.current,
          data,
          normalizedTitle,
          svg,
        );
        fileRef.current = saved.file;
        const stats: MindmapAssetStats = {
          file: saved.file,
          title: saved.title,
          thumbnailSvg: svg,
          mtimeMs: saved.mtimeMs,
          nodeCount: saved.nodeCount,
        };
        emitMindmapSaved(stats);
        updateStatus("saved");
        return true;
      } catch (error) {
        updateStatus("error");
        notifyError(t("editor.mindmap.saveFailed"), error);
        return false;
      }
    };
    const next = saveChainRef.current.then(run, run);
    saveChainRef.current = next;
    return next;
  }, [pageId, updateStatus]);

  saveNowRef.current = saveNow;

  const scheduleSave = useCallback(() => {
    if (!mindRef.current) {
      return;
    }
    updateStatus("dirty");
    if (saveTimerRef.current !== null) {
      window.clearTimeout(saveTimerRef.current);
    }
    saveTimerRef.current = window.setTimeout(() => {
      saveTimerRef.current = null;
      void saveNowRef.current();
    }, 800);
  }, [updateStatus]);

  scheduleRef.current = scheduleSave;

  const flushAll = useCallback(async (): Promise<boolean> => {
    if (saveTimerRef.current !== null) {
      window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    return saveNowRef.current();
  }, []);

  const handleExit = useCallback(async (): Promise<void> => {
    if (exitingRef.current) {
      return;
    }
    exitingRef.current = true;
    const ok = await flushAll();
    if (!ok) {
      exitingRef.current = false;
      return;
    }
    onClose({
      file: fileRef.current,
      title: normalizeMindmapTitle(titleRef.current),
    });
  }, [flushAll, onClose]);

  useEffect(() => {
    aliveRef.current = true;
    const priorFile = request.file;
    fileRef.current = priorFile;
    const startTitle = request.title || pageTitle;
    titleRef.current = startTitle;
    setTitle(startTitle);
    setReady(false);
    setStatus("loading");
    setLoadMessage(null);
    setInitError(null);
    setStyleOpen(false);
    setStyleColor("");
    setFontSize("");
    setThemeOpen(false);
    setThemeId("sujian");
    setLayout("side");

    let disposed = false;
    let mind: MindElixirInstance | null = null;

    void (async () => {
      let data: MindElixirData | null = null;
      let loadedTitle = "";
      let missing = false;
      if (priorFile) {
        try {
          const info = await storage.mindmapLoad(priorFile);
          if (!isMindmapData(info.data)) {
            throw new Error("invalid mindmap data");
          }
          data = info.data;
          loadedTitle = info.title;
        } catch (error) {
          if (storage.isStorageError(error) && error.code === "ASSET_NOT_FOUND") {
            missing = true;
          } else {
            setLoadMessage(t("editor.mindmap.loadFallback"));
          }
        }
      }

      const { default: MindElixir } = await import("mind-elixir");
      if (disposed || !mountRef.current) {
        return;
      }

      const initial = data ?? createMindmapData(startTitle || pageTitle);
      const initialTheme = resolveMindmapTheme(initial.theme);
      const initialLayout = layoutFromDirection(initial.direction);
      if (!request.title && loadedTitle) {
        titleRef.current = loadedTitle;
        setTitle(loadedTitle);
      }
      mind = new MindElixir({
        el: mountRef.current,
        direction: layoutDirection(initialLayout),
        editable: true,
        keypress: true,
        toolBar: false,
        contextMenu: false,
        allowUndo: true,
        // mind-elixir 4.5.2 only binds click selection, inline editing and
        // dragging when overflowHidden is false. The injected stylesheet hides
        // the scrollbars, so keep the default scrolling behaviour.
        theme: initialTheme.theme,
      });
      const initResult = mind.init(initial);
      if (initResult) {
        throw initResult;
      }
      mindRef.current = mind;
      setThemeId(initialTheme.id);
      setLayout(initialLayout);
      mind.bus.addListener("operation", () => scheduleRef.current());
      mind.bus.addListener("selectNode", syncStyle);
      mind.bus.addListener("selectNewNode", syncStyle);
      mind.bus.addListener("unselectNode", () => {
        setStyleColor("");
        setFontSize("");
      });
      // Select the root so the toolbar actions work right after insertion,
      // instead of silently doing nothing when currentNode is null.
      try {
        mind.selectNode(mind.findEle(initial.nodeData.id));
      } catch {
        // Selection is only a convenience; never block editor setup.
      }
      // Route keyboard shortcuts to the canvas as soon as the editor opens.
      mind.map.focus({ preventScroll: true });
      if (missing) {
        setLoadMessage(t("editor.mindmap.missingRecreateHint"));
      }
      setReady(true);
      setStatus(missing ? "dirty" : "saved");
      window.requestAnimationFrame(() => {
        try {
          mind?.scaleFit();
        } catch {
          // Layout is only cosmetic; a failed fit must not block editing.
        }
      });
      if (missing) {
        void saveNowRef.current();
      }
    })().catch((error: unknown) => {
      if (disposed) {
        return;
      }
      setInitError(t("editor.mindmap.initFailed"));
      setStatus("error");
      notifyError(t("editor.mindmap.initFailed"), error);
    });

    return () => {
      disposed = true;
      aliveRef.current = false;
      mindRef.current = null;
      mind?.destroy();
    };
  }, [pageId, pageTitle, request.file, request.title, syncStyle]);

  useEffect(() => {
    onRegisterFlush(flushAll);
    return () => onRegisterFlush(null);
  }, [flushAll, onRegisterFlush]);

  useEffect(() => {
    return () => {
      if (saveTimerRef.current !== null) {
        window.clearTimeout(saveTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (!styleOpen) {
      return;
    }
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (target instanceof Node && styleRef.current?.contains(target)) {
        return;
      }
      setStyleOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown, true);
    return () => document.removeEventListener("pointerdown", onPointerDown, true);
  }, [styleOpen]);

  useEffect(() => {
    if (!themeOpen) {
      return;
    }
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (target instanceof Node && themeRef.current?.contains(target)) {
        return;
      }
      setThemeOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown, true);
    return () => document.removeEventListener("pointerdown", onPointerDown, true);
  }, [themeOpen]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        if (confirmGenerate) {
          return;
        }
        if (themeOpen) {
          event.preventDefault();
          event.stopPropagation();
          setThemeOpen(false);
          return;
        }
        if (styleOpen) {
          event.preventDefault();
          event.stopPropagation();
          setStyleOpen(false);
          return;
        }
        if (isInteractiveTarget(event.target)) {
          return;
        }
        event.preventDefault();
        event.stopPropagation();
        void handleExit();
        return;
      }
      if (
        (event.key === "Tab" || event.key === "Enter") &&
        !event.ctrlKey &&
        !event.metaKey &&
        !event.altKey
      ) {
        if (
          event.defaultPrevented ||
          event.isComposing ||
          confirmGenerate ||
          isInteractiveTarget(event.target)
        ) {
          return;
        }
        const current = mindRef.current;
        if (!current?.currentNode) {
          return;
        }
        if (event.key === "Tab") {
          if (event.shiftKey) {
            return;
          }
          event.preventDefault();
          event.stopPropagation();
          void current.addChild().catch((error: unknown) => {
            notifyError(t("editor.mindmap.nodeActionFailed"), error);
          });
          return;
        }
        event.preventDefault();
        event.stopPropagation();
        void current
          .insertSibling(event.shiftKey ? "before" : "after")
          .catch((error: unknown) => {
            notifyError(t("editor.mindmap.nodeActionFailed"), error);
          });
        return;
      }
      if (event.key !== "Delete" && event.key !== "Backspace") {
        return;
      }
      if (event.defaultPrevented || event.isComposing || isInteractiveTarget(event.target)) {
        return;
      }
      const mind = mindRef.current;
      if (!mind?.currentNode) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      void mind.removeNode().catch((error: unknown) => {
        notifyError(t("editor.mindmap.nodeActionFailed"), error);
      });
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [confirmGenerate, handleExit, styleOpen, themeOpen]);

  const applyStyle = useCallback(
    (patch: { color?: string | null; fontSize?: string | null }) => {
      const mind = mindRef.current;
      const current = mind?.currentNode;
      if (!mind || !current) {
        notifyInfo(t("editor.mindmap.selectNodeFirst"));
        return;
      }
      const next = { ...(current.nodeObj.style ?? {}) };
      if (patch.color !== undefined) {
        if (patch.color === null) {
          delete next.color;
        } else {
          next.color = patch.color;
        }
      }
      if (patch.fontSize !== undefined) {
        if (patch.fontSize === null) {
          delete next.fontSize;
        } else {
          next.fontSize = patch.fontSize;
        }
      }
      current.nodeObj.style = next;
      setStyleColor(next.color ?? "");
      setFontSize(next.fontSize ?? "");
      void mind.reshapeNode(current, { style: next }).catch((error: unknown) => {
        notifyError(t("editor.mindmap.styleFailed"), error);
      });
      scheduleSave();
    },
    [scheduleSave],
  );

  const openStylePanel = useCallback(() => {
    if (!mindRef.current?.currentNode) {
      notifyInfo(t("editor.mindmap.selectNodeFirst"));
      return;
    }
    syncStyle();
    setStyleOpen((value) => !value);
  }, [syncStyle]);

  const exportImage = useCallback(
    async (kind: "png" | "svg") => {
      const mind = mindRef.current;
      if (!mind || busy) {
        return;
      }
      setBusy(true);
      try {
        const name = safeFileName(titleRef.current) + "." + kind;
        if (kind === "svg") {
          downloadBlob(mind.exportSvg(), name);
        } else {
          const blob = await mind.exportPng();
          if (!blob) {
            throw new Error("empty png blob");
          }
          downloadBlob(blob, name);
        }
        notifySuccess(t("editor.mindmap.exported"));
      } catch (error) {
        notifyError(t("editor.mindmap.exportFailed"), error);
      } finally {
        setBusy(false);
      }
    },
    [busy],
  );

  const convertOutline = useCallback(async () => {
    const mind = mindRef.current;
    if (!mind) {
      return;
    }
    const data = mind.getData();
    const ok = await flushAll();
    if (!ok) {
      return;
    }
    const inserted = await onConvertOutline(data, fileRef.current);
    if (inserted) {
      notifySuccess(t("editor.mindmap.generatedOutline"));
      onClose({
        file: fileRef.current,
        title: normalizeMindmapTitle(titleRef.current),
      });
    }
  }, [flushAll, onClose, onConvertOutline]);

  const requestGenerate = useCallback(() => {
    const headings = collectDocumentHeadings(request.editor.state.doc);
    if (headings.length === 0) {
      notifyInfo(t("editor.mindmap.generateNoHeadings"));
      return;
    }
    pendingHeadingsRef.current = headings;
    setHeadingCount(headings.length);
    setConfirmGenerate(true);
  }, [request.editor]);

  const confirmGenerateFromHeadings = useCallback(() => {
    const mind = mindRef.current;
    if (!mind) {
      setConfirmGenerate(false);
      return;
    }
    const data = generateFromHeadings(
      mind.getData(),
      titleRef.current,
      pendingHeadingsRef.current,
    );
    mind.refresh(data);
    setConfirmGenerate(false);
    setStyleColor("");
    setFontSize("");
    scheduleSave();
    window.requestAnimationFrame(() => {
      try {
        mind.scaleFit();
      } catch {
        // Fitting is cosmetic.
      }
    });
    notifySuccess(t("editor.mindmap.generateSuccess"));
  }, [scheduleSave]);

  const toggleCollapse = useCallback(() => {
    const mind = mindRef.current;
    const current = mind?.currentNode;
    if (!mind || !current) {
      notifyInfo(t("editor.mindmap.selectNodeFirst"));
      return;
    }
    const expanded = current.nodeObj.expanded !== false;
    mind.expandNode(current, !expanded);
    scheduleSave();
  }, [scheduleSave]);

  const applyLayout = useCallback(
    (next: MindmapLayoutId) => {
      const mind = mindRef.current;
      if (!mind || next === layout) {
        return;
      }
      // Refresh rebuilds every node element, so re-select the previous node (or
      // the root) to keep shortcuts and the style panel pointing at live DOM.
      const selectedId = mind.currentNode?.nodeObj.id ?? mind.nodeData.id;
      if (next === "side") {
        // Side mode balances root branches from their existing direction.
        // Clear the assignments made while every branch lived on one side so
        // switching back produces an even split again.
        for (const child of mind.nodeData.children ?? []) {
          delete child.direction;
        }
        mind.initSide();
      } else if (next === "right") {
        mind.initRight();
      } else {
        mind.initLeft();
      }
      setLayout(next);
      try {
        const selected = mind.findEle(selectedId);
        if (selected) {
          mind.selectNode(selected);
        }
      } catch {
        // Selection restoration is cosmetic.
      }
      mind.map.focus({ preventScroll: true });
      scheduleSave();
      window.requestAnimationFrame(() => {
        try {
          mind.scaleFit();
        } catch {
          // Fitting is cosmetic.
        }
      });
    },
    [layout, scheduleSave],
  );

  const applyTheme = useCallback(
    (next: MindmapThemeId) => {
      const mind = mindRef.current;
      if (!mind) {
        return;
      }
      const selectedId = mind.currentNode?.nodeObj.id ?? mind.nodeData.id;
      mind.changeTheme(createMindmapTheme(next));
      setThemeId(next);
      setThemeOpen(false);
      try {
        const selected = mind.findEle(selectedId);
        if (selected) {
          mind.selectNode(selected);
        }
      } catch {
        // Selection restoration is cosmetic.
      }
      mind.map.focus({ preventScroll: true });
      scheduleSave();
    },
    [scheduleSave],
  );

  const addChild = useCallback(() => {
    const mind = mindRef.current;
    if (!mind) {
      return;
    }
    void mind.addChild().catch((error: unknown) => {
      notifyError(t("editor.mindmap.nodeActionFailed"), error);
    });
  }, []);

  const addSibling = useCallback(() => {
    const mind = mindRef.current;
    if (!mind) {
      return;
    }
    void mind.insertSibling("after").catch((error: unknown) => {
      notifyError(t("editor.mindmap.nodeActionFailed"), error);
    });
  }, []);

  const deleteNode = useCallback(() => {
    const mind = mindRef.current;
    if (!mind) {
      return;
    }
    void mind.removeNode().catch((error: unknown) => {
      notifyError(t("editor.mindmap.nodeActionFailed"), error);
    });
  }, []);

  const undo = useCallback(() => {
    const mind = mindRef.current;
    if (!mind) {
      return;
    }
    mind.undo();
    scheduleSave();
  }, [scheduleSave]);

  const redo = useCallback(() => {
    const mind = mindRef.current;
    if (!mind) {
      return;
    }
    mind.redo();
    scheduleSave();
  }, [scheduleSave]);

  return createPortal(
    <div
      className="sujian-mindmap-overlay"
      role="dialog"
      aria-modal="true"
      aria-label={t("editor.mindmap.overlayLabel")}
    >
      <header className="sujian-mindmap-toolbar">
        <div className="sujian-mindmap-toolbar-top">
          <button
            type="button"
            className="sujian-mindmap-back"
            onClick={() => void handleExit()}
            title={t("editor.mindmap.back")}
          >
            <ArrowLeft size={16} aria-hidden="true" />
            <span>{t("editor.mindmap.back")}</span>
          </button>
          <div className="sujian-mindmap-title-wrap">
            <Network size={16} aria-hidden="true" />
            <input
              value={title}
              maxLength={120}
              aria-label={t("editor.mindmap.titleLabel")}
              placeholder={t("editor.mindmap.untitled")}
              onChange={(event) => {
                setTitle(event.currentTarget.value);
                titleRef.current = event.currentTarget.value;
                updateStatus("dirty");
              }}
              onBlur={() => {
                const normalized = normalizeMindmapTitle(titleRef.current);
                titleRef.current = normalized;
                setTitle(normalized);
                scheduleSave();
              }}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  event.currentTarget.blur();
                }
              }}
            />
          </div>
          <span className="sujian-mindmap-status-text" data-status={status}>
            {t(STATUS_LABELS[status])}
          </span>
        </div>

        <div className="sujian-mindmap-toolbar-actions">
          <div className="sujian-mindmap-group">
            <ToolbarButton label={t("editor.mindmap.addChild")} onClick={addChild}>
              <Plus size={16} aria-hidden="true" />
            </ToolbarButton>
            <ToolbarButton
              label={t("editor.mindmap.addSibling")}
              onClick={addSibling}
            >
              <CornerDownRight size={16} aria-hidden="true" />
            </ToolbarButton>
            <ToolbarButton label={t("editor.mindmap.deleteNode")} onClick={deleteNode}>
              <Trash2 size={16} aria-hidden="true" />
            </ToolbarButton>
            <ToolbarButton label={t("editor.mindmap.collapse")} onClick={toggleCollapse}>
              <ChevronDown size={16} aria-hidden="true" />
            </ToolbarButton>
          </div>

          <div className="sujian-mindmap-group">
            <ToolbarButton label={t("editor.mindmap.undo")} onClick={undo}>
              <Undo2 size={16} aria-hidden="true" />
            </ToolbarButton>
            <ToolbarButton label={t("editor.mindmap.redo")} onClick={redo}>
              <Redo2 size={16} aria-hidden="true" />
            </ToolbarButton>
            <div className="sujian-mindmap-style-wrap" ref={styleRef}>
              <button
                type="button"
                className="sujian-mindmap-tool"
                onClick={openStylePanel}
                title={t("editor.mindmap.style")}
                aria-expanded={styleOpen}
              >
                <Palette size={16} aria-hidden="true" />
                <span>{t("editor.mindmap.style")}</span>
              </button>
              {styleOpen ? (
                <div className="sujian-mindmap-style-panel" role="dialog" aria-label={t("editor.mindmap.style")}>
                  <p className="sujian-mindmap-style-label">{t("editor.mindmap.color")}</p>
                  <div className="sujian-mindmap-swatches">
                    <button
                      type="button"
                      className={cn(
                        "sujian-mindmap-swatch sujian-mindmap-swatch-default",
                        styleColor === "" && "is-active",
                      )}
                      onClick={() => applyStyle({ color: null })}
                      title={t("editor.mindmap.defaultColor")}
                      aria-label={t("editor.mindmap.defaultColor")}
                    />
                    {styleColors.map((color) => (
                      <button
                        key={color}
                        type="button"
                        className={cn(
                          "sujian-mindmap-swatch",
                          styleColor === color && "is-active",
                        )}
                        style={{ backgroundColor: color }}
                        onClick={() => applyStyle({ color })}
                        title={color}
                        aria-label={color}
                      />
                    ))}
                  </div>
                  <label className="sujian-mindmap-style-label" htmlFor="sujian-mindmap-font-size">
                    {t("editor.mindmap.fontSize")}
                  </label>
                  <select
                    id="sujian-mindmap-font-size"
                    className="sujian-mindmap-select"
                    value={fontSize}
                    onChange={(event) =>
                      applyStyle({ fontSize: event.currentTarget.value || null })
                    }
                  >
                    <option value="">{t("editor.mindmap.defaultSize")}</option>
                    {FONT_SIZES.map((size) => (
                      <option key={size} value={size}>
                        {size.replace("px", "")}
                      </option>
                    ))}
                  </select>
                </div>
              ) : null}
            </div>
          </div>

          <div className="sujian-mindmap-group">
            <label
              className="sujian-mindmap-layout"
              title={t("editor.mindmap.layout")}
            >
              <GitFork size={15} aria-hidden="true" />
              <select
                className="sujian-mindmap-layout-select"
                aria-label={t("editor.mindmap.layout")}
                value={layout}
                onChange={(event) =>
                  applyLayout(event.currentTarget.value as MindmapLayoutId)
                }
              >
                <option value="side">{t("editor.mindmap.layout.side")}</option>
                <option value="right">{t("editor.mindmap.layout.right")}</option>
                <option value="left">{t("editor.mindmap.layout.left")}</option>
              </select>
            </label>
            <div className="sujian-mindmap-style-wrap" ref={themeRef}>
              <button
                type="button"
                className={cn("sujian-mindmap-tool", themeOpen && "is-active")}
                onClick={() => setThemeOpen((value) => !value)}
                title={t("editor.mindmap.theme")}
                aria-expanded={themeOpen}
              >
                <Brush size={16} aria-hidden="true" />
                <span>{t("editor.mindmap.theme")}</span>
              </button>
              {themeOpen ? (
                <div
                  className="sujian-mindmap-theme-panel"
                  role="dialog"
                  aria-label={t("editor.mindmap.theme")}
                >
                  <p className="sujian-mindmap-style-label">
                    {t("editor.mindmap.theme")}
                  </p>
                  <div className="sujian-mindmap-theme-grid">
                    {MINDMAP_THEME_IDS.map((id) => {
                      const option = createMindmapTheme(id);
                      const label = t(
                        ("editor.mindmap.theme." + id) as MessageKey,
                      );
                      return (
                        <button
                          key={id}
                          type="button"
                          className={cn(
                            "sujian-mindmap-theme-option",
                            themeId === id && "is-active",
                          )}
                          onClick={() => applyTheme(id)}
                          title={label}
                          aria-pressed={themeId === id}
                        >
                          <span
                            className="sujian-mindmap-theme-dots"
                            aria-hidden="true"
                          >
                            {option.palette.slice(0, 4).map((color, index) => (
                              <span
                                key={index}
                                style={{ backgroundColor: color }}
                              />
                            ))}
                          </span>
                          <span>{label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ) : null}
            </div>
          </div>

          <div className="sujian-mindmap-group">
            <ToolbarButton
              label={t("editor.mindmap.exportPng")}
              onClick={() => void exportImage("png")}
              disabled={busy}
            >
              <Download size={16} aria-hidden="true" />
            </ToolbarButton>
            <ToolbarButton
              label={t("editor.mindmap.exportSvg")}
              onClick={() => void exportImage("svg")}
              disabled={busy}
            >
              <Download size={16} aria-hidden="true" />
            </ToolbarButton>
          </div>

          <div className="sujian-mindmap-group">
            <ToolbarButton label={t("editor.mindmap.toOutline")} onClick={() => void convertOutline()}>
              <ListTree size={16} aria-hidden="true" />
            </ToolbarButton>
            <ToolbarButton label={t("editor.mindmap.generate")} onClick={requestGenerate}>
              <Sparkles size={16} aria-hidden="true" />
            </ToolbarButton>
          </div>
        </div>
      </header>

      <div className="sujian-mindmap-canvas">
        <div ref={mountRef} className="sujian-mindmap-mount" />
        {!ready && !initError ? (
          <div className="sujian-mindmap-loading">
            <Loader2 size={18} className="sujian-mindmap-spin" aria-hidden="true" />
            <span>{t("editor.mindmap.loading")}</span>
          </div>
        ) : null}
        {initError ? (
          <div className="sujian-mindmap-loading">
            <span>{initError}</span>
          </div>
        ) : null}
        {loadMessage ? (
          <div className="sujian-mindmap-banner" role="status">
            {loadMessage}
          </div>
        ) : null}
      </div>

      <footer className="sujian-mindmap-hint">
        {t("editor.mindmap.shortcutHint")}
      </footer>

      <Dialog
        open={confirmGenerate}
        onClose={() => setConfirmGenerate(false)}
        labelledBy="sujian-mindmap-generate-title"
        className="max-w-md p-6"
      >
        <h2
          id="sujian-mindmap-generate-title"
          className="text-base font-semibold text-primary"
        >
          {t("editor.mindmap.generateConfirmTitle")}
        </h2>
        <p className="mt-2 text-sm leading-6 text-secondary">
          {t("editor.mindmap.generateConfirmDesc")}
        </p>
        <p className="mt-2 text-xs text-tertiary">
          {t("editor.mindmap.headingCount").replace(
            "{count}",
            String(headingCount),
          )}
        </p>
        <div className="mt-5 flex justify-end gap-2">
          <button
            type="button"
            className="rounded-md border border-line px-3 py-1.5 text-xs text-secondary hover:bg-subtle"
            onClick={() => setConfirmGenerate(false)}
          >
            {t("common.cancel")}
          </button>
          <button
            type="button"
            className="rounded-md bg-accent px-3 py-1.5 text-xs font-medium text-on-accent hover:bg-accent-strong"
            onClick={confirmGenerateFromHeadings}
          >
            {t("editor.mindmap.generateConfirm")}
          </button>
        </div>
      </Dialog>
    </div>,
    document.body,
  );
}

