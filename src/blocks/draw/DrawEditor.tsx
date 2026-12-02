import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ArrowLeft, Download, Loader2, PenTool, RotateCcw } from "lucide-react";
import type {
  BinaryFiles,
  ExcalidrawImperativeAPI,
  ExcalidrawInitialDataState,
} from "@excalidraw/excalidraw/types/types";
import { t, type MessageKey } from "../../locales/zh-CN";
import * as storage from "../../lib/storage";
import { notifyError, notifySuccess } from "../../stores/toast-store";
import type { DrawOpenRequest } from "./DrawBlock";
import { DrawCanvas } from "./DrawCanvas";
import { DrawTemplateDialog } from "./DrawTemplateDialog";
import { applyDrawStats } from "./draw-events";
import {
  drawCanvasBackground,
  downloadBlob,
  downloadDrawSvg,
  drawSvgToPngBlob,
  isDarkTheme,
  safeDrawFileName,
} from "./draw-export";
import { hydrateDrawFiles, persistDrawFiles } from "./draw-files";
import {
  isDrawScene,
  normalizeDrawTitle,
  type DrawScene,
  type DrawTemplateId,
} from "./draw-model";
import { createDrawTemplateScene } from "./draw-templates";

type LoadState = "loading" | "ready" | "missing" | "error";
type SaveStatus = "loading" | "ready" | "dirty" | "saving" | "saved" | "error";

const STATUS_LABELS: Record<SaveStatus, MessageKey> = {
  loading: "editor.draw.statusLoading",
  ready: "editor.draw.statusReady",
  dirty: "editor.draw.statusDirty",
  saving: "editor.draw.statusSaving",
  saved: "editor.draw.statusSaved",
  error: "editor.draw.statusError",
};

interface DrawEditorProps {
  request: DrawOpenRequest;
  pageId: string;
  pageTitle: string;
  onClose: (result: { file: string; title: string }) => void;
  onRegisterFlush: (flush: (() => Promise<boolean>) | null) => void;
}

function normalizeLoadedScene(value: unknown): DrawScene | null {
  if (!isDrawScene(value)) {
    return null;
  }
  const raw = value as unknown as {
    elements: unknown[];
    appState: Record<string, unknown>;
    files?: unknown;
  };
  const gridSize =
    typeof raw.appState.gridSize === "number" && raw.appState.gridSize > 0
      ? raw.appState.gridSize
      : 20;
  const viewBackgroundColor =
    typeof raw.appState.viewBackgroundColor === "string"
      ? raw.appState.viewBackgroundColor
      : drawCanvasBackground();
  const files =
    typeof raw.files === "object" && raw.files !== null
      ? (raw.files as Record<string, unknown>)
      : {};
  return {
    type: "excalidraw",
    version: 2,
    source: "sujian",
    elements: raw.elements,
    appState: {
      viewBackgroundColor,
      gridSize,
    },
    files,
  };
}

function buildInitialData(
  scene: DrawScene,
  files: BinaryFiles,
): ExcalidrawInitialDataState {
  return {
    elements: scene.elements as ExcalidrawInitialDataState["elements"],
    appState: {
      viewBackgroundColor: drawCanvasBackground(),
      gridSize: scene.appState.gridSize,
    },
    files,
  };
}

function pageIdFromFile(file: string): string {
  const segments = file.split(/[\\/]+/);
  return segments[1] ?? "";
}

export function DrawEditor({
  request,
  pageId,
  pageTitle,
  onClose,
  onRegisterFlush,
}: DrawEditorProps) {
  const apiRef = useRef<ExcalidrawImperativeAPI | null>(null);
  const fileRef = useRef(request.file);
  const titleRef = useRef(request.title || pageTitle || t("editor.draw.untitled"));
  const sceneRef = useRef<DrawScene | null>(null);
  const saveTimerRef = useRef<number | null>(null);
  const saveChainRef = useRef<Promise<boolean>>(Promise.resolve(true));
  const saveNowRef = useRef<() => Promise<boolean>>(async () => true);
  const aliveRef = useRef(true);
  const exitingRef = useRef(false);
  const [reloadToken, setReloadToken] = useState(0);
  const [canvasVersion, setCanvasVersion] = useState(0);

  const [title, setTitle] = useState(titleRef.current);
  const [scene, setScene] = useState<DrawScene | null>(null);
  const [initialData, setInitialData] =
    useState<ExcalidrawInitialDataState | null>(null);
  const [loadState, setLoadState] = useState<LoadState>("loading");
  const [templateOpen, setTemplateOpen] = useState(false);
  const [templateBusy, setTemplateBusy] = useState(false);
  const [status, setStatus] = useState<SaveStatus>("loading");
  const [theme, setTheme] = useState<"light" | "dark">(() =>
    isDarkTheme() ? "dark" : "light",
  );
  const [exporting, setExporting] = useState(false);

  const updateStatus = useCallback((next: SaveStatus) => {
    if (aliveRef.current) {
      setStatus(next);
    }
  }, []);

  const saveNow = useCallback((): Promise<boolean> => {
    if (saveTimerRef.current !== null) {
      window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    const api = apiRef.current;
    const base = sceneRef.current;
    if (!api || !base) {
      return Promise.resolve(true);
    }
    const normalizedTitle = normalizeDrawTitle(titleRef.current);
    titleRef.current = normalizedTitle;
    if (aliveRef.current) {
      setTitle(normalizedTitle);
    }

    const run = async (): Promise<boolean> => {
      updateStatus("saving");
      try {
        const elements = api.getSceneElements();
        const appState = api.getAppState();
        const files = api.getFiles();
        const persistedFiles = await persistDrawFiles(files, pageId);
        const sceneToSave: DrawScene = {
          type: "excalidraw",
          version: base.version,
          source: base.source,
          elements: Array.from(elements),
          appState: {
            viewBackgroundColor: appState.viewBackgroundColor,
            gridSize: appState.gridSize ?? 20,
          },
          files: persistedFiles,
        };

        let svg: string | null = null;
        try {
          const { exportToSvg } = await import("@excalidraw/excalidraw");
          svg = (await exportToSvg({ elements, appState, files })).outerHTML;
        } catch {
          svg = null;
        }

        const saved = await storage.drawSave(
          pageId,
          fileRef.current,
          sceneToSave,
          normalizedTitle,
          svg,
        );
        fileRef.current = saved.file;
        sceneRef.current = sceneToSave;
        if (!request.editor.isDestroyed) {
          applyDrawStats(request.editor, {
            file: saved.file,
            title: saved.title,
            thumbnailSvg: svg,
            mtimeMs: saved.mtimeMs,
            elementCount: saved.elementCount,
          });
        }
        updateStatus("saved");
        return true;
      } catch (error) {
        updateStatus("error");
        notifyError(t("editor.draw.saveFailed"), error);
        return false;
      }
    };

    const next = saveChainRef.current.then(run, run);
    saveChainRef.current = next;
    return next;
  }, [pageId, request.editor, updateStatus]);

  saveNowRef.current = saveNow;

  const scheduleSave = useCallback(() => {
    if (!apiRef.current || !sceneRef.current) {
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
      title: normalizeDrawTitle(titleRef.current),
    });
  }, [flushAll, onClose]);

  useEffect(() => {
    aliveRef.current = true;
    let disposed = false;
    const startTitle = request.title || pageTitle || t("editor.draw.untitled");
    fileRef.current = request.file;
    titleRef.current = startTitle;
    sceneRef.current = null;
    setTitle(startTitle);
    setScene(null);
    setInitialData(null);
    setTemplateOpen(false);
    setLoadState("loading");
    setStatus("loading");

    void (async () => {
      if (!request.file) {
        if (!disposed) {
          setLoadState("missing");
          setTemplateOpen(true);
        }
        return;
      }
      try {
        const info = await storage.drawLoad(request.file);
        const loaded = normalizeLoadedScene(info.scene);
        if (!loaded) {
          throw new Error("invalid draw scene");
        }
        const files = await hydrateDrawFiles(loaded.files);
        if (disposed) {
          return;
        }
        const nextScene: DrawScene = { ...loaded, files };
        sceneRef.current = nextScene;
        setScene(nextScene);
        setInitialData(buildInitialData(nextScene, files));
        setCanvasVersion((value) => value + 1);
        const nextTitle = info.title || startTitle;
        titleRef.current = nextTitle;
        setTitle(nextTitle);
        setLoadState("ready");
        setStatus("saved");
        if (request.isNew) {
          setTemplateOpen(true);
        }
      } catch (error) {
        if (disposed) {
          return;
        }
        if (
          storage.isStorageError(error) &&
          error.code === "ASSET_NOT_FOUND"
        ) {
          setLoadState("missing");
          setTemplateOpen(true);
          return;
        }
        setLoadState("error");
        setStatus("error");
        notifyError(t("editor.draw.loadFailed"), error);
      }
    })();

    return () => {
      disposed = true;
      aliveRef.current = false;
    };
  }, [reloadToken, request.file, request.isNew, request.title, pageTitle]);

  useEffect(() => {
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const update = () => setTheme(isDarkTheme() ? "dark" : "light");
    media.addEventListener("change", update);
    const observer = new MutationObserver(update);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-theme"],
    });
    return () => {
      media.removeEventListener("change", update);
      observer.disconnect();
    };
  }, []);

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
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      void handleExit();
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [handleExit]);

  const handleApiReady = useCallback((api: ExcalidrawImperativeAPI) => {
    apiRef.current = api;
  }, []);

  const handleTitleChange = useCallback(
    (value: string) => {
      titleRef.current = value;
      setTitle(value);
      if (sceneRef.current) {
        updateStatus("dirty");
      }
    },
    [updateStatus],
  );

  const commitTitle = useCallback(() => {
    const normalized = normalizeDrawTitle(titleRef.current);
    titleRef.current = normalized;
    setTitle(normalized);
    scheduleSave();
  }, [scheduleSave]);

  const chooseTemplate = useCallback(
    async (template: DrawTemplateId): Promise<void> => {
      if (templateBusy) {
        return;
      }
      setTemplateBusy(true);
      try {
        const created = await createDrawTemplateScene(template);
        const files = await hydrateDrawFiles(created.files);
        const nextScene: DrawScene = {
          ...created,
          appState: {
            ...created.appState,
            viewBackgroundColor: drawCanvasBackground(),
          },
          files,
        };
        sceneRef.current = nextScene;
        setScene(nextScene);
        setInitialData(buildInitialData(nextScene, files));
        setCanvasVersion((value) => value + 1);
        setTemplateOpen(false);
        setLoadState("ready");
        setStatus("dirty");

        // Persist immediately so closing before the runtime mounts cannot lose
        // the newly created drawing file.
        const normalizedTitle = normalizeDrawTitle(titleRef.current);
        titleRef.current = normalizedTitle;
        const saved = await storage.drawSave(
          pageId || pageIdFromFile(request.file),
          fileRef.current,
          nextScene,
          normalizedTitle,
          null,
        );
        fileRef.current = saved.file;
        if (!request.editor.isDestroyed) {
          applyDrawStats(request.editor, {
            file: saved.file,
            title: saved.title,
            thumbnailSvg: null,
            mtimeMs: saved.mtimeMs,
            elementCount: saved.elementCount,
          });
        }
        setStatus("saved");
      } catch (error) {
        setStatus("error");
        notifyError(t("editor.draw.templateFailed"), error);
      } finally {
        setTemplateBusy(false);
      }
    },
    [pageId, request.editor, request.file, templateBusy],
  );

  const exportCurrent = useCallback(
    async (kind: "png" | "svg"): Promise<void> => {
      const api = apiRef.current;
      if (!api || exporting) {
        return;
      }
      setExporting(true);
      try {
        const elements = api.getSceneElements();
        const appState = api.getAppState();
        const files = api.getFiles();
        const { exportToSvg } = await import("@excalidraw/excalidraw");
        const svg = (await exportToSvg({ elements, appState, files }))
          .outerHTML;
        if (kind === "svg") {
          downloadDrawSvg(svg, titleRef.current);
        } else {
          const blob = await drawSvgToPngBlob(svg);
          downloadBlob(blob, safeDrawFileName(titleRef.current) + ".png");
        }
        notifySuccess(t("editor.draw.exported"));
      } catch (error) {
        notifyError(t("editor.draw.exportFailed"), error);
      } finally {
        setExporting(false);
      }
    },
    [exporting],
  );

  return createPortal(
    <div
      className="sujian-draw-overlay"
      role="dialog"
      aria-modal="true"
      aria-label={t("editor.draw.overlayLabel")}
    >
      <header className="sujian-draw-toolbar">
        <div className="sujian-draw-toolbar-top">
          <button
            type="button"
            className="sujian-draw-back"
            onClick={() => void handleExit()}
            title={t("editor.draw.back")}
          >
            <ArrowLeft size={16} aria-hidden="true" />
            <span>{t("editor.draw.back")}</span>
          </button>
          <div className="sujian-draw-title-wrap">
            <PenTool size={16} aria-hidden="true" />
            <input
              value={title}
              maxLength={120}
              aria-label={t("editor.draw.titleLabel")}
              placeholder={t("editor.draw.untitled")}
              onChange={(event) => handleTitleChange(event.currentTarget.value)}
              onBlur={commitTitle}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  event.currentTarget.blur();
                }
              }}
            />
          </div>
          <span className="sujian-draw-status-text" data-status={status}>
            {t(STATUS_LABELS[status])}
          </span>
        </div>

        <div className="sujian-draw-toolbar-actions">
          <button
            type="button"
            className="sujian-draw-tool"
            onClick={() => void exportCurrent("png")}
            disabled={!scene || exporting}
            title={t("editor.draw.exportPng")}
          >
            <Download size={16} aria-hidden="true" />
            <span>{t("editor.draw.exportPng")}</span>
          </button>
          <button
            type="button"
            className="sujian-draw-tool"
            onClick={() => void exportCurrent("svg")}
            disabled={!scene || exporting}
            title={t("editor.draw.exportSvg")}
          >
            <Download size={16} aria-hidden="true" />
            <span>{t("editor.draw.exportSvg")}</span>
          </button>
          <button
            type="button"
            className="sujian-draw-tool"
            onClick={() => {
              setInitialData(null);
              setScene(null);
              sceneRef.current = null;
              setReloadToken((value) => value + 1);
            }}
            title={t("editor.draw.reload")}
          >
            <RotateCcw size={16} aria-hidden="true" />
            <span>{t("editor.draw.reload")}</span>
          </button>
        </div>
      </header>

      <div className="sujian-draw-stage">
        {loadState === "ready" && initialData ? (
          <DrawCanvas
            key={"draw-" + String(canvasVersion)}
            initialData={initialData}
            pageId={pageId || pageIdFromFile(fileRef.current)}
            theme={theme}
            onApiReady={handleApiReady}
            onDirty={scheduleSave}
          />
        ) : null}
        {loadState === "loading" ? (
          <div className="sujian-draw-loading" role="status">
            <Loader2 size={18} className="sujian-draw-spin" aria-hidden="true" />
            <span>{t("editor.draw.loading")}</span>
          </div>
        ) : null}
        {loadState === "error" ? (
          <div className="sujian-draw-error" role="alert">
            <span>{t("editor.draw.loadFailed")}</span>
            <button
              type="button"
              onClick={() => setReloadToken((value) => value + 1)}
            >
              {t("editor.draw.retry")}
            </button>
          </div>
        ) : null}
      </div>

      <footer className="sujian-draw-hint">
        {t("editor.draw.shortcutHint")}
      </footer>

      <DrawTemplateDialog
        open={templateOpen}
        mode={loadState === "missing" ? "recreate" : "create"}
        busy={templateBusy}
        onSelect={(template) => void chooseTemplate(template)}
        onCancel={() => void handleExit()}
      />
    </div>,
    document.body,
  );
}
