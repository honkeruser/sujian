import { useEffect } from "react";
import { LogicalSize } from "@tauri-apps/api/dpi";
import { getCurrentWindow } from "@tauri-apps/api/window";

const STORAGE_KEY = "sujian.window.size";
const MIN_WIDTH = 960;
const MIN_HEIGHT = 600;

interface StoredSize {
  width: number;
  height: number;
}

function isTauri(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

function readStoredSize(): StoredSize | null {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return null;
    }
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null) {
      return null;
    }
    const candidate = parsed as Record<string, unknown>;
    if (
      typeof candidate.width !== "number" ||
      typeof candidate.height !== "number" ||
      !Number.isFinite(candidate.width) ||
      !Number.isFinite(candidate.height)
    ) {
      return null;
    }
    const maxWidth = Math.max(MIN_WIDTH, window.screen.availWidth);
    const maxHeight = Math.max(MIN_HEIGHT, window.screen.availHeight);
    return {
      width: Math.min(Math.max(MIN_WIDTH, Math.round(candidate.width)), maxWidth),
      height: Math.min(
        Math.max(MIN_HEIGHT, Math.round(candidate.height)),
        maxHeight,
      ),
    };
  } catch {
    return null;
  }
}

export function useWindowSizeMemory(): void {
  useEffect(() => {
    if (!isTauri()) {
      return;
    }

    const appWindow = getCurrentWindow();
    let disposed = false;
    let timer: number | undefined;

    async function restoreSize() {
      const size = readStoredSize();
      if (!size || disposed) {
        return;
      }
      try {
        await appWindow.setSize(new LogicalSize(size.width, size.height));
        await appWindow.center();
      } catch {
        // Keep the configured default when window APIs are unavailable.
      }
    }

    function scheduleSave() {
      if (timer !== undefined) {
        window.clearTimeout(timer);
      }
      timer = window.setTimeout(() => {
        void (async () => {
          try {
            if (await appWindow.isMaximized()) {
              return;
            }
            const physicalSize = await appWindow.outerSize();
            const scaleFactor = await appWindow.scaleFactor();
            const logicalSize = physicalSize.toLogical(scaleFactor);
            const size: StoredSize = {
              width: Math.round(logicalSize.width),
              height: Math.round(logicalSize.height),
            };
            window.localStorage.setItem(STORAGE_KEY, JSON.stringify(size));
          } catch {
            // Window size persistence is best-effort.
          }
        })();
      }, 400);
    }

    void restoreSize();
    window.addEventListener("resize", scheduleSave);
    return () => {
      disposed = true;
      window.removeEventListener("resize", scheduleSave);
      if (timer !== undefined) {
        window.clearTimeout(timer);
      }
    };
  }, []);
}
