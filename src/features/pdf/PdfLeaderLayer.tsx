import { useLayoutEffect, useRef, type RefObject } from "react";
import { PDF_MARKUP_STROKE, PDF_NOTE_COLOR, type PdfSidebarEntry } from "./pdf-model";
import type { PdfLeaderLines } from "./pdf-preferences";

interface PdfLeaderLayerProps {
  entries: PdfSidebarEntry[];
  hoverId: string | null;
  zoom: number;
  containerRef: RefObject<HTMLDivElement | null>;
  mode: PdfLeaderLines;
  inlineNumbers: boolean;
  pageNumbers: boolean;
}

function escapeAttribute(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
}

function leaderColor(entry: PdfSidebarEntry): string {
  if (entry.kind === "note") {
    return PDF_NOTE_COLOR;
  }
  if (entry.kind === "markup" && entry.color) {
    return PDF_MARKUP_STROKE[entry.color];
  }
  return "var(--text-3)";
}

function svgNode<K extends keyof SVGElementTagNameMap>(
  name: K,
  attributes: Record<string, string | number>,
): SVGElementTagNameMap[K] {
  const node = document.createElementNS("http://www.w3.org/2000/svg", name);
  for (const [key, value] of Object.entries(attributes)) {
    node.setAttribute(key, String(value));
  }
  return node;
}

export function PdfLeaderLayer({
  entries,
  hoverId,
  zoom,
  containerRef,
  mode,
  inlineNumbers,
  pageNumbers,
}: PdfLeaderLayerProps) {
  const svgRef = useRef<SVGSVGElement | null>(null);

  useLayoutEffect(() => {
    const container = containerRef.current;
    const svg = svgRef.current;
    if (!container || !svg) {
      return;
    }

    const draw = () => {
      svg.replaceChildren();
      if (mode === "off") {
        return;
      }
      const scroll = container.querySelector<HTMLElement>(".sujian-pdf-scroll");
      const list = container.querySelector<HTMLElement>(".sujian-pdf-sidebar-list");
      if (!scroll || !list) {
        return;
      }
      const containerRect = container.getBoundingClientRect();
      const scrollRect = scroll.getBoundingClientRect();
      const listRect = list.getBoundingClientRect();

      const targets =
        mode === "hover"
          ? hoverId
            ? entries.filter((entry) => entry.id === hoverId)
            : []
          : entries;

      for (const entry of targets) {
        const id = escapeAttribute(entry.id);
        // Follow the prototype: when the page-edge number column is visible,
        // leaders start there instead of at the inline number inside the text.
        const badge = pageNumbers
          ? container.querySelector<HTMLElement>('[data-pdf-badge="' + id + '"]')
          : null;
        const anchor =
          badge ??
          (inlineNumbers
            ? container.querySelector<HTMLElement>('[data-pdf-inline="' + id + '"]')
            : null) ??
          container.querySelector<HTMLElement>('[data-pdf-anchor="' + id + '"]') ??
          container.querySelector<HTMLElement>('[data-pdf-pin="' + id + '"]');
        const card = container.querySelector<HTMLElement>('[data-pdf-card-num="' + id + '"]');
        if (!anchor || !card) {
          continue;
        }
        const anchorRect = anchor.getBoundingClientRect();
        const cardRect = card.getBoundingClientRect();
        if (
          cardRect.bottom < listRect.top + 2 ||
          cardRect.top > listRect.bottom - 2
        ) {
          continue;
        }
        // The page can be wider than the scroll viewport when zoomed in or
        // when the sidebar is open. Clamp the start point to the visible page
        // edge so the leader still points at the annotation instead of being
        // dropped entirely.
        const viewportLeft = scrollRect.left + 6 - containerRect.left;
        const viewportRight = scrollRect.right - 6 - containerRect.left;
        const viewportTop = scrollRect.top + 6 - containerRect.top;
        const viewportBottom = scrollRect.bottom - 6 - containerRect.top;
        const startX = Math.min(
          Math.max(anchorRect.right - containerRect.left, viewportLeft),
          viewportRight,
        );
        const startY = Math.min(
          Math.max(
            anchorRect.top + anchorRect.height / 2 - containerRect.top,
            viewportTop,
          ),
          viewportBottom,
        );
        // End exactly on the left edge of the sidebar number so the leader
        // visually plugs into the ring instead of stopping outside the card.
        const endX = cardRect.left - containerRect.left;
        const endY = cardRect.top + cardRect.height / 2 - containerRect.top;
        const dx = endX - startX;
        if (dx < 4) {
          continue;
        }
        const control = Math.max(18, dx * 0.42);
        const active = hoverId === entry.id;
        const color = leaderColor(entry);
        const dimmed = hoverId !== null && !active;
        const curve =
          "M " +
          startX +
          " " +
          startY +
          " C " +
          (startX + control) +
          " " +
          startY +
          ", " +
          (endX - control) +
          " " +
          endY +
          ", " +
          endX +
          " " +
          endY;
        if (active) {
          const glow = svgNode("path", {
            d: curve,
            fill: "none",
            stroke: color,
            "stroke-width": 6,
            "stroke-linecap": "round",
            opacity: 0.12,
          });
          glow.style.stroke = color;
          svg.append(glow);
        }
        const path = svgNode("path", {
          d: curve,
          fill: "none",
          stroke: color,
          "stroke-width": active ? 1.9 : 1.15,
          "stroke-linecap": "round",
          opacity: active ? 0.96 : dimmed ? 0.22 : 0.56,
        });
        path.style.stroke = color;
        svg.append(path);
        if (!anchor.hasAttribute("data-pdf-badge")) {
          const startDot = svgNode("circle", {
            cx: startX,
            cy: startY,
            r: 2,
            fill: color,
            opacity: 0.8,
          });
          startDot.style.fill = color;
          svg.append(startDot);
        }
        const endDot = svgNode("circle", {
          cx: endX,
          cy: endY,
          r: active ? 3 : 2.3,
          fill: color,
          stroke: "var(--surface)",
          "stroke-width": 1.1,
        });
        endDot.style.fill = color;
        endDot.style.stroke = "var(--surface)";
        svg.append(endDot);
      }
    };

    let frame = 0;
    let disposed = false;
    const schedule = () => {
      if (disposed || frame) {
        return;
      }
      frame = window.requestAnimationFrame(() => {
        frame = 0;
        draw();
      });
    };

    schedule();
    const scroll = container.querySelector<HTMLElement>(".sujian-pdf-scroll");
    const list = container.querySelector<HTMLElement>(".sujian-pdf-sidebar-list");
    scroll?.addEventListener("scroll", schedule, { passive: true });
    list?.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    const observer =
      typeof ResizeObserver === "undefined" ? null : new ResizeObserver(schedule);
    observer?.observe(container);
    if (scroll) {
      observer?.observe(scroll);
    }
    if (list) {
      observer?.observe(list);
    }
    void document.fonts?.ready
      .then(() => {
        if (!disposed) {
          schedule();
        }
      })
      .catch(() => undefined);

    return () => {
      disposed = true;
      if (frame) {
        window.cancelAnimationFrame(frame);
      }
      scroll?.removeEventListener("scroll", schedule);
      list?.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
      observer?.disconnect();
    };
  }, [containerRef, entries, hoverId, inlineNumbers, mode, pageNumbers, zoom]);

  return (
    <svg
      ref={svgRef}
      className="sujian-pdf-leaders"
      aria-hidden="true"
      focusable="false"
    />
  );
}
