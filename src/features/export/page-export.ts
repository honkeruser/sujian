import { save } from "@tauri-apps/plugin-dialog";
import MarkdownIt from "markdown-it";

import { LIGHT_INK_PALETTE } from "../../blocks/ink/ink-render";
import { INK_SVG_PADDING, inkSvgHeight, inkToSvg } from "../../blocks/ink/ink-svg";
import {
  parseInkDocument,
  parseInkReference,
  type InkDocumentReference,
  type InkItem,
} from "../../blocks/ink/ink-model";
import { HIGHLIGHT_COLORS } from "../../editor/markdown-codec";
import { createMarkdownTokenizer } from "../../editor/markdown-codec";
import * as storage from "../../lib/storage";
import type { WorkspaceSettings } from "../../lib/ipc/types";
import { t } from "../../locales/zh-CN";

interface EmbedAsset {
  svg: string;
  title: string;
}

interface ExportAssets {
  images: Map<string, string>;
  embeds: Map<string, EmbedAsset>;
}

export interface ExportTypography {
  fontFamily: string;
  fontSize: number;
  lineHeight: number;
  accent: string;
}

const PAGE_ID = /^[A-Za-z0-9_-]{1,64}$/;
const DEFAULT_BODY_WIDTH = 760;
const MIN_BODY_WIDTH = 320;
const MAX_BODY_WIDTH = 1600;
/** 与 .sujian-export 的左右内边距保持一致。 */
const INK_SIDE_PADDING = 28;
/** .sujian-editor 的 py-7：手写坐标从编辑器容器顶部起算，首行在 28px 之后。 */
const EDITOR_TOP_PADDING = 28;

const READING_FONTS: Record<string, string> = {
  system:
    '"Segoe UI", "Microsoft YaHei UI", "PingFang SC", "Noto Sans SC", sans-serif',
  serif:
    '"Noto Serif SC", "Source Han Serif SC", "Songti SC", SimSun, serif',
  song: 'SimSun, "Songti SC", "Noto Serif SC", serif',
  mono: '"Cascadia Code", "Cascadia Mono", Consolas, "Courier New", monospace',
};

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function normalizeAssetPath(raw: string): string {
  const slashed = raw.trim().replace(/\\/g, "/");
  return slashed.startsWith("./") ? slashed.slice(2) : slashed;
}

function mimeForPath(relPath: string): string {
  const lower = relPath.toLowerCase();
  if (lower.endsWith(".png")) {
    return "image/png";
  }
  if (lower.endsWith(".gif")) {
    return "image/gif";
  }
  if (lower.endsWith(".webp")) {
    return "image/webp";
  }
  if (lower.endsWith(".svg")) {
    return "image/svg+xml";
  }
  return "image/jpeg";
}

function bytesToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = "";
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + chunkSize));
  }
  return btoa(binary);
}

function svgDataUrl(svg: string): string {
  return "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
}

function typographyFor(settings: WorkspaceSettings): ExportTypography {
  const fontFamily =
    READING_FONTS[settings.readingFont] ?? READING_FONTS.system ?? "serif";
  const accent = /^#[0-9a-f]{6}$/i.test(settings.accentColor)
    ? settings.accentColor
    : "#8a5a3c";
  return {
    fontFamily,
    fontSize: Math.min(20, Math.max(14, settings.editorFontSize || 16)),
    lineHeight: Math.min(2, Math.max(1.4, settings.editorLineHeight || 1.75)),
    accent,
  };
}

export interface LoadedPageInk {
  items: InkItem[];
  reference: InkDocumentReference;
}

/** 手写文件缺失或损坏时退化为纯文字导出，不能让整页导出失败。 */
export async function loadPageInk(
  pageId: string | null,
): Promise<LoadedPageInk> {
  if (!pageId || !PAGE_ID.test(pageId)) {
    return { items: [], reference: {} };
  }
  try {
    const file = await storage.inkLoad(pageId);
    if (!file) {
      return { items: [], reference: {} };
    }
    return {
      items: parseInkDocument(file.data),
      reference: parseInkReference(file.data),
    };
  } catch {
    return { items: [], reference: {} };
  }
}

/**
 * 旧 ink.json 没有记录宽度/字号/行高，只能用当前工作区设置兜底。
 * 这是近似值：落笔时的窗口更窄或设置不同，手写都可能整体偏移。
 */
export function inkBodyWidth(
  reference: InkDocumentReference,
  settings: WorkspaceSettings,
): number {
  const fallback = settings.editorLineWidth || DEFAULT_BODY_WIDTH;
  const width = reference.width ?? fallback;
  return Math.min(MAX_BODY_WIDTH, Math.max(MIN_BODY_WIDTH, width));
}

export function inkTypography(
  base: ExportTypography,
  reference: InkDocumentReference,
): ExportTypography {
  return {
    fontFamily: reference.fontFamily || base.fontFamily,
    fontSize: reference.fontSize ?? base.fontSize,
    lineHeight: reference.lineHeight ?? base.lineHeight,
    accent: base.accent,
  };
}

function cssPx(value: number): string {
  const rounded = Math.round(value * 100) / 100;
  return String(Number.isFinite(rounded) ? rounded : 0) + "px";
}

function collectAssets(md: MarkdownIt, body: string): {
  imagePaths: Set<string>;
  embeds: Array<{ file: string; kind: "mindmap" | "draw"; title: string }>;
} {
  const imagePaths = new Set<string>();
  const embeds: Array<{
    file: string;
    kind: "mindmap" | "draw";
    title: string;
  }> = [];
  const tokens = md.parse(body, {});
  for (const token of tokens) {
    if (token.type === "inline") {
      for (const child of token.children ?? []) {
        if (child.type !== "image") {
          continue;
        }
        const src = normalizeAssetPath(child.attrGet("src") ?? "");
        if (src.startsWith(".sujian/assets/")) {
          imagePaths.add(src);
        }
      }
      continue;
    }
    if (token.type !== "mindmap_block" && token.type !== "draw_block") {
      continue;
    }
    const file = token.attrGet("file") ?? "";
    if (!file) {
      continue;
    }
    embeds.push({
      file,
      kind: token.type === "mindmap_block" ? "mindmap" : "draw",
      title: token.attrGet("title") ?? "",
    });
  }
  return { imagePaths, embeds };
}

async function loadAssets(
  imagePaths: Set<string>,
  embeds: Array<{ file: string; kind: "mindmap" | "draw"; title: string }>,
): Promise<ExportAssets> {
  const images = new Map<string, string>();
  const loadedEmbeds = new Map<string, EmbedAsset>();

  await Promise.all(
    [...imagePaths].map(async (relPath) => {
      try {
        const bytes = await storage.imageRead(relPath);
        images.set(
          relPath,
          `data:${mimeForPath(relPath)};base64,${bytesToBase64(bytes)}`,
        );
      } catch {
        // A missing image must not block exporting the rest of the page.
      }
    }),
  );

  await Promise.all(
    embeds.map(async ({ file, kind, title }) => {
      const key = `${kind}:${file}`;
      try {
        const info =
          kind === "mindmap"
            ? await storage.mindmapLoad(file)
            : await storage.drawLoad(file);
        if (!info.thumbnailSvg) {
          return;
        }
        loadedEmbeds.set(key, {
          svg: info.thumbnailSvg,
          title: title || info.title,
        });
      } catch {
        // Missing mindmap/draw files degrade to a caption instead of failing.
      }
    }),
  );

  return { images, embeds: loadedEmbeds };
}

function installRenderers(
  md: MarkdownIt,
  assets: ExportAssets,
  options: { ink?: boolean } = {},
): void {
  md.renderer.rules.image = (tokens, idx, _options, _env, _self) => {
    const token = tokens[idx];
    if (!token) {
      return "";
    }
    const rawSrc = normalizeAssetPath(token.attrGet("src") ?? "");
    let source = rawSrc;
    try {
      source = decodeURI(rawSrc);
    } catch {
      source = rawSrc;
    }
    const embedded = assets.images.get(source) ?? assets.images.get(rawSrc);
    const rawAlt = token.content;
    const sizeMatch = /^(.*)\|(\d{1,4})$/.exec(rawAlt);
    const alt = sizeMatch ? (sizeMatch[1] ?? "") : rawAlt;
    const width = sizeMatch ? Number(sizeMatch[2]) : 0;
    if (!embedded) {
      return `<span class="sujian-missing-image">${escapeHtml(alt || t("export.imageMissing"))}</span>`;
    }
    const widthAttr = width > 0 ? ` width="${width}"` : "";
    return `<img src="${embedded}" alt="${escapeHtml(alt)}"${widthAttr}>`;
  };

  md.renderer.rules.link_open = (tokens, idx, options, _env, self) => {
    const token = tokens[idx];
    const href = token?.attrGet("href") ?? "";
    if (/^https?:/i.test(href)) {
      token?.attrSet("target", "_blank");
      token?.attrSet("rel", "noreferrer noopener");
    }
    return self.renderToken(tokens, idx, options);
  };

  md.renderer.rules.task_list_open = () => '<ul class="sujian-task-list">\n';
  md.renderer.rules.task_list_close = () => "</ul>\n";
  md.renderer.rules.task_item_open = (tokens, idx) => {
    const checked = tokens[idx]?.attrGet("checked") === "true";
    return `<li class="sujian-task-item${checked ? " is-checked" : ""}"><input type="checkbox" disabled${checked ? " checked" : ""}>
`;
  };
  md.renderer.rules.task_item_close = () => "</li>\n";

  md.renderer.rules.sujian_highlight_open = (tokens, idx) => {
    const raw = tokens[idx]?.attrGet("color") ?? "yellow";
    const color = (HIGHLIGHT_COLORS as readonly string[]).includes(raw)
      ? raw
      : "yellow";
    return `<mark class="hl-${color}">`;
  };
  md.renderer.rules.sujian_highlight_close = () => "</mark>";

  const renderEmbed = (kind: "mindmap" | "draw") =>
    (tokens: Parameters<NonNullable<MarkdownIt["renderer"]["rules"][string]>>[0], idx: number): string => {
      const file = tokens[idx]?.attrGet("file") ?? "";
      const asset = assets.embeds.get(`${kind}:${file}`);
      if (!asset) {
        return `<figure class="sujian-embed is-missing"><figcaption>${escapeHtml(t("export.embedMissing"))}</figcaption></figure>`;
      }
      const caption = asset.title
        ? `<figcaption>${escapeHtml(asset.title)}</figcaption>`
        : "";
      return `<figure class="sujian-embed"><img src="${svgDataUrl(asset.svg)}" alt="${escapeHtml(asset.title)}">${caption}</figure>`;
    };
  md.renderer.rules.mindmap_block = renderEmbed("mindmap");
  md.renderer.rules.draw_block = renderEmbed("draw");

  if (options.ink) {
    // 编辑器把 > [!TIP] 渲染成独立的提示块；导出也保持同样的块结构和高度。
    md.renderer.rules.highlight_block_open = () => '<div class="sujian-callout">\n';
    md.renderer.rules.highlight_block_close = () => "</div>\n";
  }
}

export function exportPageCss(typography: ExportTypography): string {
  return `
* { box-sizing: border-box; }
.sujian-export {
  color: #2b2b2b;
  font-family: ${typography.fontFamily};
  font-size: ${typography.fontSize}px;
  line-height: ${typography.lineHeight};
  margin: 0 auto;
  max-width: 760px;
  padding: 48px 28px 64px;
  overflow-wrap: break-word;
}
.sujian-export .sujian-doc-title { font-size: 1.9em; line-height: 1.25; margin: 0 0 1.1em; letter-spacing: -0.02em; }
.sujian-export > :first-child { margin-top: 0; }
.sujian-export p { margin: 0.65em 0; }
.sujian-export h1, .sujian-export h2, .sujian-export h3, .sujian-export h4, .sujian-export h5, .sujian-export h6 {
  color: #1f1f1f;
  font-weight: 600;
  line-height: 1.35;
  margin: 1.45em 0 0.5em;
  break-after: avoid-page;
}
.sujian-export h1 { font-size: 1.7em; letter-spacing: -0.022em; }
.sujian-export h2 { font-size: 1.38em; letter-spacing: -0.014em; }
.sujian-export h3 { font-size: 1.18em; }
.sujian-export h4 { font-size: 1.05em; }
.sujian-export h5, .sujian-export h6 { color: #5f5d57; font-size: 1em; }
.sujian-export ul, .sujian-export ol { margin: 0.45em 0 0.8em; padding-left: 1.6em; }
.sujian-export ul { list-style: disc; }
.sujian-export ol { list-style: decimal; }
.sujian-export li { margin: 0.18em 0; }
.sujian-export li > p { margin: 0; }
.sujian-export blockquote {
  background: #faf6ec;
  border-left: 3px solid ${typography.accent};
  color: #5f5d57;
  margin: 1em 0;
  padding: 0.55em 1em;
  break-inside: avoid-page;
}
.sujian-export blockquote p { margin: 0.25em 0; }
.sujian-export a { color: ${typography.accent}; text-decoration: none; }
.sujian-export code {
  background: #f3f1eb;
  border: 1px solid #e6e2d8;
  border-radius: 4px;
  font-family: "Cascadia Code", Consolas, "Courier New", monospace;
  font-size: 0.9em;
  padding: 0.1em 0.34em;
}
.sujian-export pre {
  background: #f8f6f0;
  border: 1px solid #e6e2d8;
  border-radius: 8px;
  font-family: "Cascadia Code", Consolas, "Courier New", monospace;
  font-size: 0.88em;
  line-height: 1.55;
  overflow-x: auto;
  padding: 0.9em 1em;
  white-space: pre-wrap;
  break-inside: avoid-page;
}
.sujian-export pre code { background: transparent; border: 0; padding: 0; }
.sujian-export hr { border: 0; border-top: 1px solid #ded9cc; margin: 1.8em 0; }
.sujian-export img { border-radius: 6px; display: block; height: auto; margin: 1em auto; max-width: 100%; }
.sujian-export table { border-collapse: collapse; font-size: 0.95em; margin: 1.1em 0; width: 100%; break-inside: avoid-page; }
.sujian-export th, .sujian-export td { border: 1px solid #ded9cc; padding: 6px 9px; text-align: left; vertical-align: top; }
.sujian-export th { background: #f3f1eb; font-weight: 600; }
.sujian-export tbody tr:nth-child(even) td { background: #faf8f2; }
.sujian-export .sujian-task-list { list-style: none; padding-left: 0.2em; }
.sujian-export .sujian-task-item { display: flex; gap: 0.5em; align-items: flex-start; }
.sujian-export .sujian-task-item > input { margin-top: 0.35em; accent-color: ${typography.accent}; }
.sujian-export .sujian-task-item > p { margin: 0; }
.sujian-export .sujian-task-item.is-checked > p { color: #8c8981; text-decoration: line-through; }
.sujian-export mark { border-radius: 2px; padding: 0.05em 0.12em; }
.sujian-export .hl-yellow { background: #fff2a8; }
.sujian-export .hl-green { background: #ccebd4; }
.sujian-export .hl-blue { background: #cfe5f7; }
.sujian-export .hl-pink { background: #f8d5df; }
.sujian-export .hl-purple { background: #e4d5f5; }
.sujian-export .hl-orange { background: #ffe0bd; }
.sujian-export .hl-red { background: #f8d0cc; }
.sujian-export .hl-gray { background: #e4e1db; }
.sujian-export .sujian-embed { margin: 1.2em 0; text-align: center; break-inside: avoid-page; }
.sujian-export .sujian-embed img { margin: 0 auto; max-height: 420px; object-fit: contain; width: auto; }
.sujian-export .sujian-embed figcaption { color: #6f6a60; font-size: 0.82em; margin-top: 0.45em; }
.sujian-export .sujian-embed.is-missing { background: #f8f6f0; border: 1px dashed #ded9cc; padding: 1.2em; }
.sujian-export .sujian-missing-image { color: #8c8981; font-style: italic; }
@media print {
  .sujian-export { max-width: none; padding: 0; }
  .sujian-export a { color: inherit; text-decoration: underline; }
  .sujian-export h1, .sujian-export h2, .sujian-export h3 { break-after: avoid; }
  .sujian-export img, .sujian-export figure, .sujian-export table { break-inside: avoid; }
}
@page { size: A4; margin: 18mm 16mm; }
`.trim();
}

/**
 * 只有页面存在手写时才追加的样式。
 *
 * 导出正文的行距、块间距、标题间距和列表缩进都显式对齐 .sujian-editor，
 * 这样在相同宽度和字号下，文字换行位置才会和落笔时一致。手写 SVG 绝对
 * 定位在正文容器左上角，标题始终留在容器之外。
 */
export function exportInkPageCss(): string {
  return `
.sujian-export--ink { background: #fff; max-width: none; }
.sujian-export--ink .sujian-export-body {
  margin: 0;
  padding-top: ${EDITOR_TOP_PADDING}px;
  position: relative;
}
.sujian-export--ink .sujian-export-body > * { margin-top: 0.7em; }
.sujian-export--ink .sujian-export-body > :first-child { margin-top: 0; }
.sujian-export--ink .sujian-export-body > p + p { margin-top: 0.6em; }
.sujian-export--ink .sujian-export-body p { margin-bottom: 0; }
.sujian-export--ink .sujian-export-body h1,
.sujian-export--ink .sujian-export-body h2,
.sujian-export--ink .sujian-export-body h3,
.sujian-export--ink .sujian-export-body h4,
.sujian-export--ink .sujian-export-body h5,
.sujian-export--ink .sujian-export-body h6 { margin-bottom: 0.5em; }
.sujian-export--ink .sujian-export-body ul,
.sujian-export--ink .sujian-export-body ol { margin-bottom: 0.75em; padding-left: 1.5em; }
.sujian-export--ink .sujian-export-body li { margin: 0.16em 0; padding-left: 0.18em; }
.sujian-export--ink .sujian-export-body li > p { margin: 0; }
.sujian-export--ink .sujian-export-body li > ul,
.sujian-export--ink .sujian-export-body li > ol {
  border-left: 1px solid #ded9cc;
  margin: 0.2em 0 0.2em 0.15em;
  padding-left: 1.15em;
}
.sujian-export--ink .sujian-export-body blockquote {
  border-radius: 0 4px 4px 0;
  margin-bottom: 0.9em;
  padding: 0.55em 0.95em;
}
.sujian-export--ink .sujian-export-body blockquote p { margin: 0.25em 0; }
.sujian-export--ink .sujian-export-body code { font-size: 0.88em; padding: 0.1em 0.32em; }
.sujian-export--ink .sujian-export-body pre {
  font-size: 0.84em;
  line-height: 1.65;
  margin-bottom: 0;
  padding: 14px 16px;
  tab-size: 2;
}
.sujian-export--ink .sujian-export-body pre code {
  background: transparent;
  border: 0;
  font-size: inherit;
  padding: 0;
}
.sujian-export--ink .sujian-export-body pre code:empty::after { content: "\u00a0"; }
.sujian-export--ink .sujian-export-body hr { margin-bottom: 1.6em; }
.sujian-export--ink .sujian-export-body img { display: inline-block; margin: 0.2em 0; vertical-align: middle; }
.sujian-export--ink .sujian-export-body table {
  font-size: 1em;
  margin-bottom: 1em;
  table-layout: fixed;
}
.sujian-export--ink .sujian-export-body th,
.sujian-export--ink .sujian-export-body td { min-width: 60px; }
.sujian-export--ink .sujian-export-body th:empty::after,
.sujian-export--ink .sujian-export-body td:empty::after { content: "\u00a0"; }
.sujian-export--ink .sujian-export-body .sujian-callout {
  background: #faf6ec;
  border: 1px solid #ded9cc;
  border-radius: 12px;
  margin: 0.9em 0;
  padding: 13px 16px 13px 46px;
  position: relative;
}
.sujian-export--ink .sujian-export-body .sujian-callout::before {
  content: "💡";
  font-size: 17px;
  left: 16px;
  line-height: 1;
  position: absolute;
  top: 14px;
}
.sujian-export--ink .sujian-export-body .sujian-callout > :first-child { margin-top: 0; }
.sujian-export--ink .sujian-export-body .sujian-callout > * + * { margin-top: 0.55em; }
.sujian-export--ink .sujian-export-body .sujian-callout p { margin: 0; }
.sujian-export--ink .sujian-export-body .sujian-embed {
  align-items: center;
  border: 1px solid #ded9cc;
  border-radius: 12px;
  box-sizing: border-box;
  display: flex;
  gap: 14px;
  height: 120px;
  margin-bottom: 1em;
  padding: 10px 12px;
  text-align: left;
}
.sujian-export--ink .sujian-export-body .sujian-embed img {
  background: #fff;
  border: 1px solid #ded9cc;
  border-radius: 8px;
  flex: 0 0 auto;
  height: 96px;
  margin: 0;
  object-fit: contain;
  width: 196px;
}
.sujian-export--ink .sujian-export-body .sujian-embed figcaption {
  font-size: 14px;
  font-weight: 650;
  margin: 0;
  overflow: hidden;
  padding-right: 54px;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.sujian-export--ink .sujian-export-body .sujian-task-list { padding-left: 0.2em; }
.sujian-export--ink .sujian-export-body .sujian-task-item { align-items: flex-start; display: flex; gap: 0.5em; }
.sujian-export--ink .sujian-export-body .sujian-task-item > input { height: 14px; margin-top: 0.28em; width: 14px; }
.sujian-export--ink .sujian-export-body .sujian-export-ink {
  margin: 0;
  pointer-events: none;
}
`.trim();
}

function standaloneDocument(
  title: string,
  content: string,
  typography: ExportTypography,
): string {
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
<style>
html, body { background: #fff; margin: 0; }
body { -webkit-font-smoothing: antialiased; }
${exportPageCss(typography)}
</style>
</head>
<body>
<article class="sujian-export">
<h1 class="sujian-doc-title">${escapeHtml(title)}</h1>
${content}
</article>
</body>
</html>
`;
}

function standaloneInkDocument(
  title: string,
  content: string,
  svg: string,
  typography: ExportTypography,
  bodyWidth: number,
  bodyHeight: number,
): string {
  const articleWidth = bodyWidth + INK_SIDE_PADDING * 2;
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
<style>
html, body { background: #fff; margin: 0; }
body { -webkit-font-smoothing: antialiased; overflow-x: auto; }
${exportPageCss(typography)}
${exportInkPageCss()}
</style>
</head>
<body>
<article class="sujian-export sujian-export--ink" style="width: ${cssPx(articleWidth)}; max-width: none; margin: 0 auto;">
<h1 class="sujian-doc-title">${escapeHtml(title)}</h1>
<div class="sujian-export-body" style="position: relative; width: ${cssPx(bodyWidth)}; min-height: ${cssPx(bodyHeight)};">
${content}
${svg}
</div>
</article>
</body>
</html>
`;
}

export async function buildExport(
  body: string,
  settings: WorkspaceSettings,
  options: { ink?: boolean } = {},
): Promise<{ content: string; typography: ExportTypography }> {
  const md = createMarkdownTokenizer();
  if (options.ink) {
    // 编辑器把 Markdown 软换行解析成 hardBreak，导出也保持同样的换行行为。
    md.set({ breaks: true });
  }
  const collected = collectAssets(md, body);
  const assets = await loadAssets(collected.imagePaths, collected.embeds);
  installRenderers(md, assets, options);
  return {
    content: md.render(body),
    typography: typographyFor(settings),
  };
}

export function safeFileBase(title: string): string {
  return (
    title
      .replace(/[\\/:*?"<>|]/g, "_")
      .replace(/\s+/g, " ")
      .trim()
      .replace(/\.+$/, "") || "未命名"
  );
}

export async function exportPageAsHtml(
  relPath: string,
  pageId: string | null,
  title: string,
  body: string,
  settings: WorkspaceSettings,
): Promise<string | null> {
  const selected = await save({
    defaultPath: `${safeFileBase(title)}.html`,
    filters: [{ name: t("export.htmlFilter"), extensions: ["html"] }],
  });
  if (!selected) {
    return null;
  }
  const ink = await loadPageInk(pageId);
  const inkDraft =
    ink.items.length > 0
      ? {
          width: inkBodyWidth(ink.reference, settings),
          height: inkSvgHeight(ink.items, INK_SVG_PADDING),
          svg: "",
        }
      : null;
  if (inkDraft) {
    inkDraft.svg = inkToSvg(ink.items, {
      width: inkDraft.width,
      height: inkDraft.height,
      padding: INK_SVG_PADDING,
      palette: LIGHT_INK_PALETTE,
    });
  }
  const { content, typography } = await buildExport(body, settings, {
    ink: Boolean(inkDraft?.svg),
  });
  if (inkDraft?.svg) {
    const inkType = inkTypography(typography, ink.reference);
    return storage.pageExportHtml(
      relPath,
      selected,
      standaloneInkDocument(
        title,
        content,
        inkDraft.svg,
        inkType,
        inkDraft.width,
        inkDraft.height,
      ),
    );
  }
  return storage.pageExportHtml(
    relPath,
    selected,
    standaloneDocument(title, content, typography),
  );
}

export async function printPageAsPdf(
  title: string,
  body: string,
  settings: WorkspaceSettings,
): Promise<void> {
  if (typeof window.print !== "function") {
    throw new Error(t("export.printUnavailable"));
  }
  const { content, typography } = await buildExport(body, settings);
  const root = document.createElement("article");
  root.id = "sujian-print-root";
  root.className = "sujian-export";
  root.innerHTML = `<h1 class="sujian-doc-title">${escapeHtml(title)}</h1>${content}`;

  const style = document.createElement("style");
  style.id = "sujian-print-style";
  style.textContent = `${exportPageCss(typography)}
@media screen { #sujian-print-root { display: none; } }
@media print {
  html, body { background: #fff !important; height: auto !important; overflow: visible !important; }
  body > #root { display: none !important; }
  #sujian-print-root { display: block !important; }
}
`;

  const previousTitle = document.title;
  document.title = title || previousTitle;
  document.body.append(style, root);

  let timer = 0;
  let finish = (): void => {};
  const cleanup = () => {
    window.clearTimeout(timer);
    window.removeEventListener("afterprint", finish);
    style.remove();
    root.remove();
    document.title = previousTitle;
  };
  const finished = new Promise<void>((resolve) => {
    finish = () => {
      resolve();
    };
    window.addEventListener("afterprint", finish);
    timer = window.setTimeout(finish, 120_000);
  });

  try {
    await document.fonts?.ready;
    await Promise.all(
      Array.from(root.querySelectorAll("img")).map((image) =>
        image.decode().catch(() => undefined),
      ),
    );
    window.print();
  } catch (error) {
    cleanup();
    throw error;
  }
  await finished;
  cleanup();
}
