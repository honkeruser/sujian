import { useEffect, useLayoutEffect, useRef } from "react";
import {
  captureZoomAnchor,
  restoreZoomAnchor,
  wheelZoomStep,
  type ZoomAnchor,
} from "./wheel-zoom";

interface UseWheelZoomOptions {
  scroller: HTMLElement | null;
  zoom: number;
  onZoom: (next: number) => void;
  enabled?: boolean;
  /** 光标所在的内容元素，用来在缩放后保持光标位置。 */
  resolveAnchor?: (target: EventTarget | null) => HTMLElement | null;
}

/** 把 Ctrl+滚轮转换成缩放，并在布局更新后把光标锚点滚回原处。 */
export function useWheelZoom({
  scroller,
  zoom,
  onZoom,
  enabled = true,
  resolveAnchor,
}: UseWheelZoomOptions): void {
  const committedZoomRef = useRef(zoom);
  const lastZoomRef = useRef(zoom);
  const targetZoomRef = useRef(zoom);
  const onZoomRef = useRef(onZoom);
  const pendingAnchorRef = useRef<ZoomAnchor | null>(null);

  committedZoomRef.current = zoom;
  onZoomRef.current = onZoom;
  // 工具栏等外部入口改变缩放时，同步滚轮累积的目标值。
  if (lastZoomRef.current !== zoom) {
    lastZoomRef.current = zoom;
    targetZoomRef.current = zoom;
  }

  useEffect(() => {
    if (!scroller || !enabled) {
      return;
    }
    const handleWheel = (event: WheelEvent) => {
      if (!event.ctrlKey || event.defaultPrevented) {
        return;
      }
      event.preventDefault();
      const current = targetZoomRef.current;
      const next = wheelZoomStep(current, event.deltaY);
      if (Math.abs(next - current) < 0.0005) {
        return;
      }
      targetZoomRef.current = next;
      pendingAnchorRef.current = captureZoomAnchor(
        scroller,
        event.clientX,
        event.clientY,
        committedZoomRef.current,
        resolveAnchor?.(event.target) ?? null,
      );
      onZoomRef.current(next);
    };
    scroller.addEventListener("wheel", handleWheel, { passive: false });
    return () => scroller.removeEventListener("wheel", handleWheel);
  }, [enabled, resolveAnchor, scroller]);

  useLayoutEffect(() => {
    const anchor = pendingAnchorRef.current;
    if (!scroller || !anchor) {
      return;
    }
    pendingAnchorRef.current = null;
    restoreZoomAnchor(scroller, anchor, zoom);
  }, [scroller, zoom]);
}

/** 阻止 WebView 自带的整窗缩放，让 Ctrl+滚轮只作用于页面内容。 */
export function usePreventBrowserZoom(): void {
  useEffect(() => {
    const handleWheel = (event: WheelEvent) => {
      if (event.ctrlKey || event.metaKey) {
        event.preventDefault();
      }
    };
    window.addEventListener("wheel", handleWheel, { passive: false });
    return () => window.removeEventListener("wheel", handleWheel);
  }, []);
}
