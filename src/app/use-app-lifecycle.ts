import { useEffect } from "react";
import { listen } from "@tauri-apps/api/event";

import { flushRegisteredChanges } from "../lib/app-lifecycle";
import * as storage from "../lib/storage";
import { onWindowCloseRequested } from "../lib/window";

function isTauri(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

/** Flushes edits, then exits or hides to the tray according to app settings. */
export function useAppLifecycle(): void {
  useEffect(() => {
    if (!isTauri()) {
      return;
    }
    let disposed = false;
    let busy = false;
    let unlistenClose: (() => void) | null = null;
    let unlistenQuit: (() => void) | null = null;

    async function leaveApp(forceExit: boolean): Promise<boolean> {
      if (busy) {
        return false;
      }
      busy = true;
      try {
        const saved = await flushRegisteredChanges();
        if (!saved) {
          return false;
        }
        let minimize = false;
        try {
          minimize = (await storage.appSettingsGet()).minimizeToTray;
        } catch {
          minimize = false;
        }
        if (minimize && !forceExit) {
          await storage.windowHideToTray();
        } else {
          await storage.appExit();
        }
        return true;
      } finally {
        busy = false;
      }
    }

    void onWindowCloseRequested(async (request) => {
      request.preventDefault();
      await leaveApp(false);
    })
      .then((stop) => {
        if (disposed) {
          stop();
        } else {
          unlistenClose = stop;
        }
      })
      .catch(() => {
        // Browser preview has no Tauri window.
      });

    void listen("app://quit", async () => {
      const left = await leaveApp(true);
      if (!left) {
        await storage.windowShow().catch(() => undefined);
      }
    })
      .then((stop) => {
        if (disposed) {
          stop();
        } else {
          unlistenQuit = stop;
        }
      })
      .catch(() => undefined);

    return () => {
      disposed = true;
      unlistenClose?.();
      unlistenQuit?.();
    };
  }, []);
}
