/** Reads a design token so canvas/Excalidraw content follows the active theme. */
export function cssColor(name: string): string {
  return getComputedStyle(document.documentElement)
    .getPropertyValue(name)
    .trim();
}

