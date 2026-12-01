import { useEffect } from "react";

interface ShortcutHandlers {
  onToggleSidebar: () => void;
  onOpenPalette: () => void;
  onCloseOverlay: () => void;
}

export function useGlobalShortcuts({
  onToggleSidebar,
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

      if (modifier && !event.altKey && !event.shiftKey && key === "b") {
        event.preventDefault();
        onToggleSidebar();
        return;
      }

      if (modifier && !event.altKey && !event.shiftKey && key === "k") {
        event.preventDefault();
        onOpenPalette();
        return;
      }

      if (event.key === "Escape") {
        onCloseOverlay();
      }
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onCloseOverlay, onOpenPalette, onToggleSidebar]);
}
