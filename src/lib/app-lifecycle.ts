let flushHandler: (() => Promise<boolean>) | null = null;

/** Registers the editor flush used before closing, hiding, or quitting. */
export function registerFlushHandler(
  handler: () => Promise<boolean>,
): () => void {
  flushHandler = handler;
  return () => {
    if (flushHandler === handler) {
      flushHandler = null;
    }
  };
}

export async function flushRegisteredChanges(): Promise<boolean> {
  if (!flushHandler) {
    return true;
  }
  try {
    return await flushHandler();
  } catch {
    return false;
  }
}
