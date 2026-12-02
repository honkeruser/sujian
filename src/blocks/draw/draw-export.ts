import { cssColor } from "../../lib/css-color";

const PNG_SCALE = 2;
const MAX_CANVAS_EDGE = 4096;

export function isDarkTheme(): boolean {
  const mode = document.documentElement.dataset.theme;
  if (mode === "dark") {
    return true;
  }
  if (mode === "light") {
    return false;
  }
  return window.matchMedia("(prefers-color-scheme: dark)").matches;
}

export function drawCanvasBackground(): string {
  return cssColor("--draw-canvas-bg");
}

export function safeDrawFileName(title: string): string {
  const cleaned = title
    .replace(/[\\/:*?"<>|]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80);
  return cleaned || "draw";
}

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.rel = "noopener";
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function downloadDrawSvg(svg: string, title: string): void {
  downloadBlob(
    new Blob([svg], { type: "image/svg+xml;charset=utf-8" }),
    safeDrawFileName(title) + ".svg",
  );
}

function svgSize(svg: string): { width: number; height: number } {
  const doc = new DOMParser().parseFromString(svg, "image/svg+xml");
  const root = doc.documentElement;
  const width = Number(root.getAttribute("width"));
  const height = Number(root.getAttribute("height"));
  if (width > 0 && height > 0) {
    return { width, height };
  }
  const viewBox = root.getAttribute("viewBox");
  const parts = viewBox?.split(/[\s,]+/).map(Number) ?? [];
  const viewWidth = parts[2];
  const viewHeight = parts[3];
  return {
    width: viewWidth && viewWidth > 0 ? viewWidth : 1200,
    height: viewHeight && viewHeight > 0 ? viewHeight : 800,
  };
}

export async function drawSvgToPngBlob(svg: string): Promise<Blob> {
  const { width, height } = svgSize(svg);
  const scale = Math.min(
    PNG_SCALE,
    MAX_CANVAS_EDGE / Math.max(width, height),
  );
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const context = canvas.getContext("2d");
  if (!context) {
    throw new Error("canvas is unavailable");
  }

  const url = URL.createObjectURL(
    new Blob([svg], { type: "image/svg+xml;charset=utf-8" }),
  );
  try {
    const image = new Image();
    image.decoding = "async";
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(new Error("drawing preview could not be decoded"));
      image.src = url;
    });
    context.fillStyle = drawCanvasBackground();
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
  } finally {
    URL.revokeObjectURL(url);
  }

  return await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) {
        resolve(blob);
      } else {
        reject(new Error("PNG encoding failed"));
      }
    }, "image/png");
  });
}

export async function copyDrawPng(blob: Blob): Promise<void> {
  if (!navigator.clipboard?.write || typeof ClipboardItem === "undefined") {
    throw new Error("clipboard image writing is unsupported");
  }
  await navigator.clipboard.write([
    new ClipboardItem({ "image/png": blob }),
  ]);
}
