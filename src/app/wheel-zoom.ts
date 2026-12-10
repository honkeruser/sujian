/** Ctrl+滚轮缩放的范围与步进。 */
export const WHEEL_ZOOM_MIN = 0.5;
export const WHEEL_ZOOM_MAX = 3;

// 每 100 单位滚轮约缩放 16%，触控板的细碎增量也能平滑累积。
const WHEEL_ZOOM_SENSITIVITY = 0.0015;

export function normalizeWheelZoom(value: number): number {
  if (!Number.isFinite(value)) {
    return 1;
  }
  const clamped = Math.min(WHEEL_ZOOM_MAX, Math.max(WHEEL_ZOOM_MIN, value));
  return Math.round(clamped * 1000) / 1000;
}

export function wheelZoomStep(current: number, deltaY: number): number {
  if (!Number.isFinite(current)) {
    return 1;
  }
  if (!Number.isFinite(deltaY) || deltaY === 0) {
    return normalizeWheelZoom(current);
  }
  return normalizeWheelZoom(
    current * Math.exp(-deltaY * WHEEL_ZOOM_SENSITIVITY),
  );
}

export interface ZoomAnchor {
  element: HTMLElement | null;
  offsetX: number;
  offsetY: number;
  clientX: number;
  clientY: number;
  scrollLeft: number;
  scrollTop: number;
}

/**
 * 记录光标在缩放容器里的位置：有锚点元素时用元素内偏移，
 * 否则退回到滚动容器的内容坐标。偏移都用缩放前的布局像素表示。
 */
export function captureZoomAnchor(
  scroller: HTMLElement,
  clientX: number,
  clientY: number,
  zoom: number,
  element: HTMLElement | null,
): ZoomAnchor {
  if (element) {
    const rect = element.getBoundingClientRect();
    return {
      element,
      offsetX: (clientX - rect.left) / zoom,
      offsetY: (clientY - rect.top) / zoom,
      clientX,
      clientY,
      scrollLeft: scroller.scrollLeft,
      scrollTop: scroller.scrollTop,
    };
  }
  const rect = scroller.getBoundingClientRect();
  return {
    element: null,
    offsetX: (scroller.scrollLeft + clientX - rect.left) / zoom,
    offsetY: (scroller.scrollTop + clientY - rect.top) / zoom,
    clientX,
    clientY,
    scrollLeft: scroller.scrollLeft,
    scrollTop: scroller.scrollTop,
  };
}

/** 布局更新后滚动容器，让锚点重新落回光标下面。 */
export function restoreZoomAnchor(
  scroller: HTMLElement,
  anchor: ZoomAnchor,
  zoom: number,
): void {
  if (anchor.element && anchor.element.isConnected) {
    const rect = anchor.element.getBoundingClientRect();
    scroller.scrollLeft += rect.left + anchor.offsetX * zoom - anchor.clientX;
    scroller.scrollTop += rect.top + anchor.offsetY * zoom - anchor.clientY;
    return;
  }
  const rect = scroller.getBoundingClientRect();
  scroller.scrollLeft = anchor.offsetX * zoom - (anchor.clientX - rect.left);
  scroller.scrollTop = anchor.offsetY * zoom - (anchor.clientY - rect.top);
}
