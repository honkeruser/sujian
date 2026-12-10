import {
  defaultShapeStyle,
  type InkShapeCap,
  type InkShapeDash,
  type InkShapeFill,
  type InkShapeKind,
  type InkShapeStyle,
} from "../../blocks/ink/ink-model";

export interface PdfShapePreset {
  id: string;
  kind: InkShapeKind;
  label: string;
  group: string;
  icon: string;
  dash?: InkShapeDash;
  fill?: InkShapeFill;
  startCap?: InkShapeCap;
  endCap?: InkShapeCap;
  text?: string;
}

export interface PdfShapeGroup {
  id: string;
  label: string;
  items: PdfShapePreset[];
}

export const PDF_SHAPE_GROUPS: PdfShapeGroup[] = [
  {
    id: "lines",
    label: "线条",
    items: [
      { id: "line", kind: "line", label: "直线", group: "lines", icon: "line" },
      { id: "double-line", kind: "double-line", label: "双实线", group: "lines", icon: "double-line" },
      { id: "dashed", kind: "line", label: "虚线", group: "lines", icon: "dashed", dash: "dashed" },
      { id: "wavy", kind: "wavy", label: "波浪线", group: "lines", icon: "wavy" },
    ],
  },
  {
    id: "arrows",
    label: "箭头",
    items: [
      { id: "arrow", kind: "arrow", label: "实心箭头", group: "arrows", icon: "arrow", endCap: "arrow" },
      { id: "arrow-open", kind: "arrow-open", label: "开放箭头", group: "arrows", icon: "arrow-open", endCap: "open" },
      {
        id: "arrow-double",
        kind: "arrow-double",
        label: "双向箭头",
        group: "arrows",
        icon: "arrow-double",
        startCap: "arrow",
        endCap: "arrow",
      },
      { id: "arrow-elbow", kind: "arrow-elbow", label: "折线箭头", group: "arrows", icon: "arrow-elbow", endCap: "arrow" },
      { id: "arrow-curve", kind: "arrow-curve", label: "弧线箭头", group: "arrows", icon: "arrow-curve", endCap: "arrow" },
    ],
  },
  {
    id: "shapes",
    label: "基本图形",
    items: [
      { id: "rect", kind: "rect", label: "矩形", group: "shapes", icon: "rect" },
      { id: "square", kind: "square", label: "正方形", group: "shapes", icon: "square" },
      { id: "round-rect", kind: "round-rect", label: "圆角矩形", group: "shapes", icon: "round-rect" },
      { id: "ellipse", kind: "ellipse", label: "椭圆", group: "shapes", icon: "ellipse" },
      { id: "circle", kind: "circle", label: "圆形", group: "shapes", icon: "circle" },
      { id: "triangle", kind: "triangle", label: "三角形", group: "shapes", icon: "triangle" },
      { id: "diamond", kind: "diamond", label: "菱形", group: "shapes", icon: "diamond" },
      { id: "star", kind: "star", label: "五角星", group: "shapes", icon: "star" },
    ],
  },
  {
    id: "annotation",
    label: "标注",
    items: [
      { id: "callout", kind: "callout", label: "标注框", group: "annotation", icon: "callout", text: "标注文字" },
      {
        id: "highlight-box",
        kind: "highlight-box",
        label: "高亮框",
        group: "annotation",
        icon: "highlight-box",
        fill: "soft",
      },
    ],
  },
];

export const PDF_SHAPE_PRESETS: PdfShapePreset[] = PDF_SHAPE_GROUPS.flatMap(
  (group) => group.items,
);

export const PDF_SHAPE_PRESET_MAP = new Map(
  PDF_SHAPE_PRESETS.map((preset) => [preset.id, preset]),
);

/** 工具栏下拉只放最常用的八个，完整 19 种在右侧形状库里。 */
export const POPULAR_SHAPE_IDS = [
  "arrow",
  "line",
  "rect",
  "ellipse",
  "arrow-double",
  "triangle",
  "callout",
  "highlight-box",
] as const;

export const SHAPE_LABELS: Record<InkShapeKind, string> = {
  line: "直线",
  "double-line": "双实线",
  wavy: "波浪线",
  arrow: "实心箭头",
  "arrow-open": "开放箭头",
  "arrow-double": "双向箭头",
  "arrow-elbow": "折线箭头",
  "arrow-curve": "弧线箭头",
  rect: "矩形",
  square: "正方形",
  "round-rect": "圆角矩形",
  ellipse: "椭圆",
  circle: "圆形",
  triangle: "三角形",
  diamond: "菱形",
  star: "五角星",
  callout: "标注框",
  "highlight-box": "高亮框",
};

export function shapeLabel(kind: InkShapeKind): string {
  return SHAPE_LABELS[kind];
}

export function presetShapeStyle(preset: PdfShapePreset): InkShapeStyle {
  const defaults = defaultShapeStyle(preset.kind);
  return {
    ...defaults,
    ...(preset.dash ? { dash: preset.dash } : {}),
    ...(preset.fill ? { fill: preset.fill } : {}),
    ...(preset.startCap ? { startCap: preset.startCap } : {}),
    ...(preset.endCap ? { endCap: preset.endCap } : {}),
    ...(preset.text ? { text: preset.text } : {}),
  };
}
