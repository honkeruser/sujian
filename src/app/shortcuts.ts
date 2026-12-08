import { useEffect } from "react";

interface ShortcutHandlers {
  onNewPage: () => void;
  onToggleSidebar: () => void;
  onToggleSectionSidebar: () => void;
  onOpenSearch: () => void;
  onOpenPalette: () => void;
  onCloseOverlay: () => void;
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) {
    return false;
  }
  return (
    target.isContentEditable ||
    target.tagName === "INPUT" ||
    target.tagName === "TEXTAREA" ||
    target.tagName === "SELECT"
  );
}

export function useGlobalShortcuts({
  onNewPage,
  onToggleSidebar,
  onToggleSectionSidebar,
  onOpenSearch,
  onOpenPalette,
  onCloseOverlay,
}: ShortcutHandlers): void {
  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.defaultPrevented || event.isComposing) {
        return;
      }

      const modifier = event.ctrlKey || event.metaKey;
      const key = event.key.toLowerCase();

      if (modifier && !event.altKey && !event.shiftKey && key === "n") {
        event.preventDefault();
        onNewPage();
        return;
      }

      if (modifier && !event.altKey && !event.shiftKey && key === "b") {
        if (isEditableTarget(event.target)) {
          return;
        }
        event.preventDefault();
        onToggleSidebar();
        return;
      }

      if (modifier && !event.altKey && event.shiftKey && key === "b") {
        event.preventDefault();
        onToggleSectionSidebar();
        return;
      }

      if (modifier && !event.altKey && !event.shiftKey && key === "k") {
        event.preventDefault();
        onOpenPalette();
        return;
      }

      if (modifier && !event.altKey && event.shiftKey && key === "f") {
        event.preventDefault();
        onOpenSearch();
        return;
      }

      if (event.key === "Escape") {
        onCloseOverlay();
      }
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [
    onCloseOverlay,
    onNewPage,
    onOpenPalette,
    onOpenSearch,
    onToggleSidebar,
    onToggleSectionSidebar,
  ]);
}
