import { lazy, Suspense, useCallback, useEffect, useRef } from "react";
import type {
  ExcalidrawImperativeAPI,
  ExcalidrawInitialDataState,
  UIOptions,
} from "@excalidraw/excalidraw/types/types";
import { t } from "../../locales/zh-CN";
import { drawCanvasBackground } from "./draw-export";
import { saveDrawImageFile } from "./draw-files";

const Excalidraw = lazy(async () => {
  const target = window as Window & { EXCALIDRAW_ASSET_PATH?: string };
  target.EXCALIDRAW_ASSET_PATH = "./excalidraw-assets/";
  const module = await import("@excalidraw/excalidraw");
  return { default: module.Excalidraw };
});

const UI_OPTIONS: UIOptions = {
  canvasActions: {
    changeViewBackgroundColor: false,
    clearCanvas: true,
    export: { saveFileToDisk: true },
    loadScene: false,
    saveToActiveFile: false,
    toggleTheme: false,
    saveAsImage: true,
  },
  tools: {
    image: true,
  },
};

interface DrawCanvasProps {
  initialData: ExcalidrawInitialDataState;
  pageId: string;
  theme: "light" | "dark";
  onApiReady: (api: ExcalidrawImperativeAPI) => void;
  onDirty: () => void;
}

export function DrawCanvas({
  initialData,
  pageId,
  theme,
  onApiReady,
  onDirty,
}: DrawCanvasProps) {
  const apiRef = useRef<ExcalidrawImperativeAPI | null>(null);
  const generateIdForFile = useCallback(
    (file: File) => saveDrawImageFile(pageId, file),
    [pageId],
  );
  const handleChange = useCallback(() => onDirty(), [onDirty]);
  const handleApiReady = useCallback(
    (api: ExcalidrawImperativeAPI) => {
      apiRef.current = api;
      onApiReady(api);
    },
    [onApiReady],
  );

  useEffect(() => {
    const api = apiRef.current;
    if (api) {
      api.updateScene({
        appState: { viewBackgroundColor: drawCanvasBackground() },
      });
    }
  }, [theme]);

  return (
    <div className="sujian-draw-canvas">
      <Suspense
        fallback={
          <div className="sujian-draw-loading" role="status">
            {t("editor.draw.loading")}
          </div>
        }
      >
        <Excalidraw
          initialData={initialData}
          theme={theme}
          langCode="zh-CN"
          gridModeEnabled
          autoFocus
          handleKeyboardGlobally={false}
          UIOptions={UI_OPTIONS}
          generateIdForFile={generateIdForFile}
          excalidrawAPI={handleApiReady}
          onChange={handleChange}
        />
      </Suspense>
    </div>
  );
}
