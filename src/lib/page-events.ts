const PAGE_SAVED_EVENT = "sujian:page-saved";

interface PageSavedDetail {
  relPath: string;
}

export function emitPageSaved(relPath: string): void {
  window.dispatchEvent(
    new CustomEvent<PageSavedDetail>(PAGE_SAVED_EVENT, {
      detail: { relPath },
    }),
  );
}

export function onPageSaved(handler: (relPath: string) => void): () => void {
  const listener = (event: Event) => {
    const detail = (event as CustomEvent<PageSavedDetail>).detail;
    if (detail && typeof detail.relPath === "string") {
      handler(detail.relPath);
    }
  };
  window.addEventListener(PAGE_SAVED_EVENT, listener);
  return () => window.removeEventListener(PAGE_SAVED_EVENT, listener);
}

