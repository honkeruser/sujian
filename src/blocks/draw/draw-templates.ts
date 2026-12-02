import { cssColor } from "../../lib/css-color";
import type { ExcalidrawElementSkeleton } from "@excalidraw/excalidraw/types/data/transform";
import {
  createEmptyDrawScene,
  type DrawScene,
  type DrawTemplateId,
} from "./draw-model";

function drawPalette() {
  return {
    stroke: cssColor("--draw-stroke"),
    arrow: cssColor("--draw-arrow"),
    blue: cssColor("--draw-fill-blue"),
    yellow: cssColor("--draw-fill-yellow"),
    green: cssColor("--draw-fill-green"),
    orange: cssColor("--draw-fill-orange"),
    purple: cssColor("--draw-fill-purple"),
  };
}

function flowchartSkeleton(): ExcalidrawElementSkeleton[] {
  const colors = drawPalette();
  return [
    {
      type: "rectangle",
      id: "flow-start",
      x: 120,
      y: 80,
      width: 200,
      height: 76,
      backgroundColor: colors.blue,
      strokeColor: colors.stroke,
      strokeWidth: 2,
      roughness: 1,
      label: { text: "开始" },
    },
    {
      type: "rectangle",
      id: "flow-step",
      x: 120,
      y: 236,
      width: 200,
      height: 76,
      backgroundColor: colors.yellow,
      strokeColor: colors.stroke,
      strokeWidth: 2,
      roughness: 1,
      label: { text: "处理" },
    },
    {
      type: "rectangle",
      id: "flow-end",
      x: 120,
      y: 392,
      width: 200,
      height: 76,
      backgroundColor: colors.green,
      strokeColor: colors.stroke,
      strokeWidth: 2,
      roughness: 1,
      label: { text: "结束" },
    },
    {
      type: "arrow",
      id: "flow-arrow-1",
      x: 220,
      y: 156,
      width: 0,
      height: 80,
      strokeColor: colors.arrow,
      strokeWidth: 2,
      roughness: 1,
      start: { id: "flow-start" },
      end: { id: "flow-step" },
    },
    {
      type: "arrow",
      id: "flow-arrow-2",
      x: 220,
      y: 312,
      width: 0,
      height: 80,
      strokeColor: colors.arrow,
      strokeWidth: 2,
      roughness: 1,
      start: { id: "flow-step" },
      end: { id: "flow-end" },
    },
  ];
}

function mindmapSkeleton(): ExcalidrawElementSkeleton[] {
  const colors = drawPalette();
  return [
    {
      type: "rectangle",
      id: "mind-center",
      x: 300,
      y: 220,
      width: 200,
      height: 80,
      backgroundColor: colors.orange,
      strokeColor: colors.stroke,
      strokeWidth: 2,
      roughness: 1,
      label: { text: "中心主题" },
    },
    {
      type: "rectangle",
      id: "mind-1",
      x: 40,
      y: 80,
      width: 180,
      height: 68,
      backgroundColor: colors.blue,
      strokeColor: colors.stroke,
      strokeWidth: 2,
      roughness: 1,
      label: { text: "分支一" },
    },
    {
      type: "rectangle",
      id: "mind-2",
      x: 580,
      y: 80,
      width: 180,
      height: 68,
      backgroundColor: colors.green,
      strokeColor: colors.stroke,
      strokeWidth: 2,
      roughness: 1,
      label: { text: "分支二" },
    },
    {
      type: "rectangle",
      id: "mind-3",
      x: 40,
      y: 392,
      width: 180,
      height: 68,
      backgroundColor: colors.yellow,
      strokeColor: colors.stroke,
      strokeWidth: 2,
      roughness: 1,
      label: { text: "分支三" },
    },
    {
      type: "rectangle",
      id: "mind-4",
      x: 580,
      y: 392,
      width: 180,
      height: 68,
      backgroundColor: colors.purple,
      strokeColor: colors.stroke,
      strokeWidth: 2,
      roughness: 1,
      label: { text: "分支四" },
    },
    {
      type: "arrow",
      id: "mind-arrow-1",
      x: 300,
      y: 260,
      width: 100,
      height: 100,
      strokeColor: colors.arrow,
      strokeWidth: 2,
      roughness: 1,
      start: { id: "mind-center" },
      end: { id: "mind-1" },
    },
    {
      type: "arrow",
      id: "mind-arrow-2",
      x: 500,
      y: 260,
      width: 100,
      height: 100,
      strokeColor: colors.arrow,
      strokeWidth: 2,
      roughness: 1,
      start: { id: "mind-center" },
      end: { id: "mind-2" },
    },
    {
      type: "arrow",
      id: "mind-arrow-3",
      x: 300,
      y: 300,
      width: 100,
      height: 100,
      strokeColor: colors.arrow,
      strokeWidth: 2,
      roughness: 1,
      start: { id: "mind-center" },
      end: { id: "mind-3" },
    },
    {
      type: "arrow",
      id: "mind-arrow-4",
      x: 500,
      y: 300,
      width: 100,
      height: 100,
      strokeColor: colors.arrow,
      strokeWidth: 2,
      roughness: 1,
      start: { id: "mind-center" },
      end: { id: "mind-4" },
    },
  ];
}

/**
 * Excalidraw owns element defaults, text metrics and arrow bindings. Loading
 * the converter lazily keeps the card and first paint free of the runtime.
 */
export async function createDrawTemplateScene(
  template: DrawTemplateId,
): Promise<DrawScene> {
  if (template === "blank") {
    return createEmptyDrawScene();
  }
  const { convertToExcalidrawElements } = await import("@excalidraw/excalidraw");
  const skeleton = template === "flowchart" ? flowchartSkeleton() : mindmapSkeleton();
  const scene = createEmptyDrawScene();
  return {
    ...scene,
    elements: convertToExcalidrawElements(skeleton, { regenerateIds: true }),
  };
}
