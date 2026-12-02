import { listen } from "@tauri-apps/api/event";

import type { IndexStatusView } from "./storage";

/** Subscribes to background index rebuild progress emitted by the backend. */
export function onIndexStatus(
  handler: (status: IndexStatusView) => void,
): Promise<() => void> {
  return listen<IndexStatusView>("index-status", (event) => {
    handler(event.payload);
  });
}

