import { useEffect } from "react";

import { onIndexStatus } from "../../lib/index-events";
import { useIndexStore } from "../../stores/index-store";

/** Keeps index status and the tag list in sync with the backend. */
export function useIndexSync(): void {
  const status = useIndexStore((state) => state.status);
  const refreshStatus = useIndexStore((state) => state.refreshStatus);
  const refreshTags = useIndexStore((state) => state.refreshTags);
  const applyStatus = useIndexStore((state) => state.applyStatus);

  useEffect(() => {
    let disposed = false;
    let stop: (() => void) | null = null;
    void refreshStatus();
    void refreshTags();
    onIndexStatus((next) => {
      applyStatus(next);
      if (next.state === "ready") {
        void refreshTags();
      }
    })
      .then((unlisten) => {
        if (disposed) {
          unlisten();
        } else {
          stop = unlisten;
        }
      })
      .catch(() => {
        // Running outside Tauri; polling below still keeps the status fresh.
      });
    return () => {
      disposed = true;
      stop?.();
    };
  }, [applyStatus, refreshStatus, refreshTags]);

  useEffect(() => {
    if (status?.state !== "rebuilding") {
      return;
    }
    const timer = window.setInterval(() => {
      void refreshStatus();
    }, 800);
    return () => window.clearInterval(timer);
  }, [refreshStatus, status?.state]);
}

