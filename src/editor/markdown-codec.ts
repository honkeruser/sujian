import type { Mark, Node as PMNode, Schema } from "@tiptap/pm/model";
import MarkdownIt from "markdown-it";
import {
  MarkdownParser,
  MarkdownSerializer,
  type MarkdownSerializerState,
  type ParseSpec,
} from "prosemirror-markdown";
import {
  parseDrawPayload,
  parseMindmapPayload,
  serializeSujianPayload,
  sujianExtra,
} from "./sujian-assets";

const NL = "\n";
const BACKTICK = "`";
const TASK_MARKER_PATTERN = /^\[([ xX])\]\s+/;
const HIGHLIGHT_BLOCK_MARKER = /^\[!(?:tip|note|highlight)\]\s*/i;
const TABLE_BACKGROUND_PATTERN = /^\{bg:([a-z]+)\}\s?/;
const TABLE_BACKGROUNDS = ["gray", "yellow", "blue", "green", "red"] as const;

function parseExtraAttr(raw: string | null | undefined): Record<string, unknown> {
  if (!raw) {
    return {};
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    return sujianExtra(parsed);
  } catch {
    return {};
  }
}

export const HIGHLIGHT_COLORS = [
  "yellow",
  "red",
  "green",
  "blue",
  "purple",
  "pink",
  "orange",
  "gray",
] as const;

export type HighlightColor = (typeof HIGHLIGHT_COLORS)[number];

export interface MarkdownCodec {
  schema: Schema;
  parse: (markdown: string) => PMNode;
  serialize: (doc: PMNode) => string;
}

interface MarkSerializer {
  open:
    | string
    | ((
        state: MarkdownSerializerState,
        mark: Mark,
        parent: PMNode,
        index: number,
      ) => string);
  close:
    | string
    | ((
        state: MarkdownSerializerState,
        mark: Mark,
        parent: PMNode,
        index: number,
      ) => string);
  mixable?: boolean;
  expelEnclosingWhitespace?: boolean;
  escape?: boolean;
}

type NodeSerializer = (
  state: MarkdownSerializerState,
  node: PMNode,
  parent: PMNode,
  index: number,
) => void;

function isEscaped(source: string, position: number): boolean {
  let count = 0;
  for (let index = position - 1; index >= 0; index -= 1) {
    if (source.charAt(index) !== "\\") {
      break;
    }
    count += 1;
  }
  return count % 2 === 1;
}

/**
 * Adds Obsidian-style ==highlight== syntax. An optional =={color} prefix
 * selects one of the eight supported highlight colors.
 */
function installHighlight(md: MarkdownIt): void {
  md.inline.ruler.before("emphasis", "sujian_highlight", (state, silent) => {
    const start = state.pos;
    if (state.src.slice(start, start + 2) !== "==") {
      return false;
    }
    if (isEscaped(state.src, start)) {
      return false;
    }

    let innerStart = start + 2;
    let color = "yellow";
    if (state.src.charAt(innerStart) === "{") {
      const colorEnd = state.src.indexOf("}", innerStart + 1);
      if (colorEnd > innerStart) {
        const candidate = state.src.slice(innerStart + 1, colorEnd);
        if (HIGHLIGHT_COLORS.some((value) => value === candidate)) {
          color = candidate;
          innerStart = colorEnd + 1;
        }
      }
    }

    if (state.src.slice(innerStart, innerStart + 2) === "==") {
      return false;
    }

    let end = state.src.indexOf("==", innerStart);
    while (end >= 0 && isEscaped(state.src, end)) {
      end = state.src.indexOf("==", end + 2);
    }
    if (end < 0) {
      return false;
    }

    if (!silent) {
      const open = state.push("sujian_highlight_open", "mark", 1);
      open.attrs = [["color", color]];
      const innerTokens: typeof state.tokens = [];
      state.md.inline.parse(
        state.src.slice(innerStart, end),
        state.md,
        state.env,
        innerTokens,
      );
      for (const inner of innerTokens) {
        inner.level += state.level;
        state.tokens.push(inner);
        state.tokens_meta.push(null);
      }
      state.push("sujian_highlight_close", "mark", -1);
    }

    state.pos = end + 2;
    return true;
  });
}

function installSujianBlocks(md: MarkdownIt): void {
  md.core.ruler.push("sujian_blocks", (state) => {
    for (const token of state.tokens) {
      if (token.type !== "fence") {
        continue;
      }
      const info = token.info.trim();
      if (info !== "sujian:mindmap" && info !== "sujian:draw") {
        continue;
      }
      const payload =
        info === "sujian:mindmap"
          ? parseMindmapPayload(token.content)
          : parseDrawPayload(token.content);
      if (!payload) {
        continue;
      }
      token.type = info === "sujian:mindmap" ? "mindmap_block" : "draw_block";
      token.attrSet("file", payload.file);
      token.attrSet("title", payload.title);
      token.attrSet("extra", JSON.stringify(payload.extra));
    }
  });
}

/**
 * Recognises GitHub/Obsidian callout blockquotes:
 *
 * > [!TIP]
 * > 内容
 *
 * They become a dedicated highlight block node so they can be styled and
 * edited independently from ordinary quotes.
 */
function installHighlightBlocks(md: MarkdownIt): void {
  md.core.ruler.push("sujian_highlight_blocks", (state) => {
    const tokens = state.tokens;
    for (let index = 0; index < tokens.length; index += 1) {
      const open = tokens[index];
      if (!open || open.type !== "blockquote_open") {
        continue;
      }
      let depth = 0;
      let closeIndex = -1;
      for (let cursor = index; cursor < tokens.length; cursor += 1) {
        const token = tokens[cursor];
        if (!token) {
          continue;
        }
        if (token.nesting === 1) {
          depth += 1;
        } else if (token.nesting === -1) {
          depth -= 1;
          if (depth === 0) {
            closeIndex = cursor;
            break;
          }
        }
      }
      if (closeIndex < 0) {
        continue;
      }

      const paragraphOpen = tokens[index + 1];
      const inline = tokens[index + 2];
      const paragraphClose = tokens[index + 3];
      if (
        !paragraphOpen ||
        !inline ||
        !paragraphClose ||
        paragraphOpen.type !== "paragraph_open" ||
        inline.type !== "inline" ||
        paragraphClose.type !== "paragraph_close"
      ) {
        continue;
      }
      const match = HIGHLIGHT_BLOCK_MARKER.exec(inline.content);
      if (!match) {
        continue;
      }

      open.type = "highlight_block_open";
      const close = tokens[closeIndex];
      if (close) {
        close.type = "highlight_block_close";
      }

      const rest = inline.content.slice(match[0].length);
      if (rest.length === 0) {
        inline.content = "";
        inline.children = [];
        tokens.splice(index + 1, 3);
      } else {
        inline.content = rest;
        const children: NonNullable<typeof inline.children> = [];
        state.md.inline.parse(rest, state.md, state.env, children);
        inline.children = children;
      }
    }
  });
}

/**
 * Reads the optional `{bg:color}` prefix used to persist a table cell
 * background. The marker is removed before the content is parsed.
 */
function installTableBackgrounds(md: MarkdownIt): void {
  md.core.ruler.push("sujian_table_backgrounds", (state) => {
    const tokens = state.tokens;
    for (let index = 0; index < tokens.length; index += 1) {
      const cell = tokens[index];
      const tag = cell?.type.replace(/_open$/, "");
      if (
        !cell ||
        (tag !== "th" && tag !== "td") ||
        cell.nesting !== 1
      ) {
        continue;
      }
      let inline: (typeof tokens)[number] | null = null;
      for (let cursor = index + 1; cursor < tokens.length; cursor += 1) {
        const token = tokens[cursor];
        if (!token) {
          continue;
        }
        if (token.type === "inline") {
          inline = token;
          break;
        }
        if (token.nesting === -1) {
          break;
        }
      }
      if (!inline) {
        continue;
      }
      const match = TABLE_BACKGROUND_PATTERN.exec(inline.content);
      if (!match) {
        continue;
      }
      const background = match[1] ?? "";
      if (
        !TABLE_BACKGROUNDS.some((value) => value === background)
      ) {
        continue;
      }
      cell.attrSet("background", background);
      const rest = inline.content.slice(match[0].length);
      inline.content = rest;
      const first = inline.children?.[0];
      if (first && first.type === "text") {
        first.content = rest;
      }
    }
  });
}

/**
 * Converts bullet lists whose direct items all start with [ ] or [x] into
 * task list tokens. Mixed lists keep their literal markers.
 */
function installTaskLists(md: MarkdownIt): void {
  md.core.ruler.push("sujian_task_lists", (state) => {
    const tokens = state.tokens;

    for (let listIndex = tokens.length - 1; listIndex >= 0; listIndex -= 1) {
      const listOpen = tokens[listIndex];
      if (!listOpen || listOpen.type !== "bullet_list_open") {
        continue;
      }

      let listDepth = 0;
      let listClose = -1;
      for (let index = listIndex; index < tokens.length; index += 1) {
        const token = tokens[index];
        if (!token) {
          continue;
        }
        if (token.nesting === 1) {
          listDepth += 1;
        } else if (token.nesting === -1) {
          listDepth -= 1;
          if (listDepth === 0) {
            listClose = index;
            break;
          }
        }
      }
      if (listClose < 0) {
        continue;
      }

      const items: { start: number; end: number; checked: boolean }[] = [];
      let depth = 0;
      let allTasks = true;

      for (let index = listIndex + 1; index < listClose; index += 1) {
        const token = tokens[index];
        if (!token) {
          continue;
        }
        if (depth === 0 && token.type === "list_item_open") {
          let itemDepth = 0;
          let itemEnd = -1;
          for (let innerIndex = index; innerIndex < listClose; innerIndex += 1) {
            const inner = tokens[innerIndex];
            if (!inner) {
              continue;
            }
            if (inner.nesting === 1) {
              itemDepth += 1;
            } else if (inner.nesting === -1) {
              itemDepth -= 1;
              if (itemDepth === 0) {
                itemEnd = innerIndex;
                break;
              }
            }
          }
          if (itemEnd < 0) {
            allTasks = false;
            break;
          }

          let inlineToken: (typeof tokens)[number] | null = null;
          for (let innerIndex = index + 1; innerIndex < itemEnd; innerIndex += 1) {
            const inner = tokens[innerIndex];
            if (inner?.type === "inline") {
              inlineToken = inner;
              break;
            }
          }
          const match = inlineToken
            ? TASK_MARKER_PATTERN.exec(inlineToken.content)
            : null;
          if (!inlineToken || !match) {
            allTasks = false;
            break;
          }
          items.push({
            start: index,
            end: itemEnd,
            checked: (match[1] ?? " ").toLowerCase() === "x",
          });
          index = itemEnd;
          continue;
        }
        if (token.nesting === 1) {
          depth += 1;
        } else if (token.nesting === -1) {
          depth -= 1;
        }
      }

      if (!allTasks || items.length === 0) {
        continue;
      }

      listOpen.type = "task_list_open";
      const closeToken = tokens[listClose];
      if (closeToken) {
        closeToken.type = "task_list_close";
      }

      for (const item of items) {
        const openToken = tokens[item.start];
        const itemCloseToken = tokens[item.end];
        if (openToken) {
          openToken.type = "task_item_open";
          openToken.attrSet("checked", item.checked ? "true" : "false");
        }
        if (itemCloseToken) {
          itemCloseToken.type = "task_item_close";
        }
        for (let innerIndex = item.start + 1; innerIndex < item.end; innerIndex += 1) {
          const inner = tokens[innerIndex];
          if (inner?.type !== "inline") {
            continue;
          }
          inner.content = inner.content.replace(TASK_MARKER_PATTERN, "");
          const firstChild = inner.children?.[0];
          if (firstChild && firstChild.type === "text") {
            firstChild.content = firstChild.content.replace(
              TASK_MARKER_PATTERN,
              "",
            );
          }
          break;
        }
      }
    }
  });
}

function createTokenizer(): MarkdownIt {
  const md = new MarkdownIt("default", {
    html: false,
    breaks: false,
    linkify: false,
    typographer: false,
  });
  installHighlight(md);
  installSujianBlocks(md);
  installTaskLists(md);
  installHighlightBlocks(md);
  installTableBackgrounds(md);
  return md;
}

/** Creates the same Markdown dialect used by the editor, for exporters. */
export function createMarkdownTokenizer(): MarkdownIt {
  return createTokenizer();
}

function createTokenSpecs(): Record<string, ParseSpec> {
  return {
    blockquote: { block: "blockquote" },
    paragraph: { block: "paragraph" },
    list_item: { block: "listItem" },
    bullet_list: { block: "bulletList" },
    ordered_list: {
      block: "orderedList",
      getAttrs: (token) => {
        const parsed = Number(token.attrGet("start") ?? 1);
        return { start: Number.isFinite(parsed) && parsed > 0 ? parsed : 1 };
      },
    },
    heading: {
      block: "heading",
      getAttrs: (token) => {
        const level = Number(token.tag.slice(1));
        return { level: Number.isFinite(level) && level > 0 ? level : 1 };
      },
    },
    code_block: {
      block: "codeBlock",
      noCloseToken: true,
      getAttrs: () => ({ language: null }),
    },
    fence: {
      block: "codeBlock",
      noCloseToken: true,
      getAttrs: (token) => ({
        language: token.info.trim() || null,
      }),
    },
    hr: { node: "horizontalRule" },
    image: {
      node: "image",
      getAttrs: (token) => {
        const rawAlt = (token.children ?? [])
          .map((child) => child.content)
          .join("");
        const widthMatch = /^(.*)\|(\d{1,4})$/.exec(rawAlt);
        const width = widthMatch ? Number(widthMatch[2]) : 0;
        return {
          src: token.attrGet("src") ?? "",
          alt: widthMatch ? (widthMatch[1] ?? "") : rawAlt,
          title: token.attrGet("title") || null,
          width: Number.isFinite(width) && width > 0 ? width : null,
        };
      },
    },
    hardbreak: { node: "hardBreak" },
    softbreak: { node: "hardBreak" },
    task_list: { block: "taskList" },
    task_item: {
      block: "taskItem",
      getAttrs: (token) => ({
        checked: token.attrGet("checked") === "true",
      }),
    },
    mindmap_block: {
      node: "mindmapBlock",
      getAttrs: (token) => ({
        file: token.attrGet("file") ?? "",
        title: token.attrGet("title") ?? "",
        extra: parseExtraAttr(token.attrGet("extra")),
      }),
    },
    draw_block: {
      node: "drawBlock",
      getAttrs: (token) => ({
        file: token.attrGet("file") ?? "",
        title: token.attrGet("title") ?? "",
        extra: parseExtraAttr(token.attrGet("extra")),
      }),
    },
    highlight_block: { block: "highlightBlock" },
    table: { block: "table" },
    thead: { ignore: true },
    tbody: { ignore: true },
    tr: { block: "tableRow" },
    th: {
      block: "tableHeader",
      getAttrs: (token) => {
        const style = token.attrGet("style") ?? "";
        const match = /text-align:\s*(left|center|right)/.exec(style);
        return {
          align: match ? (match[1] ?? null) : null,
          background: token.attrGet("background") ?? null,
        };
      },
    },
    td: {
      block: "tableCell",
      getAttrs: (token) => {
        const style = token.attrGet("style") ?? "";
        const match = /text-align:\s*(left|center|right)/.exec(style);
        return {
          align: match ? (match[1] ?? null) : null,
          background: token.attrGet("background") ?? null,
        };
      },
    },
    em: { mark: "italic" },
    strong: { mark: "bold" },
    s: { mark: "strike" },
    link: {
      mark: "link",
      getAttrs: (token) => ({
        href: token.attrGet("href") ?? "",
        title: token.attrGet("title") || null,
      }),
    },
    code_inline: { mark: "code", noCloseToken: true },
    sujian_highlight: {
      mark: "highlight",
      getAttrs: (token) => ({
        color: token.attrGet("color") || "yellow",
      }),
    },
  };
}

function backticksFor(node: PMNode, side: number): string {
  const ticks = /`+/g;
  let length = 0;
  if (node.isText && node.text) {
    let match = ticks.exec(node.text);
    while (match) {
      length = Math.max(length, match[0].length);
      match = ticks.exec(node.text);
    }
  }
  let result = length > 0 && side > 0 ? " " + BACKTICK : BACKTICK;
  result += BACKTICK.repeat(length);
  if (length > 0 && side < 0) {
    result += " ";
  }
  return result;
}

function longestFence(text: string): string {
  const matches = text.match(new RegExp(BACKTICK + "{3,}", "g")) ?? [];
  const longest = matches.reduce(
    (max, value) => Math.max(max, value.length),
    2,
  );
  return BACKTICK.repeat(longest + 1);
}

export function createMarkdownCodec(schema: Schema): MarkdownCodec {
  const tokenizer = createTokenizer();
  const parser = new MarkdownParser(schema, tokenizer, createTokenSpecs());

  const nodes: Record<string, NodeSerializer> = {
    text(state, node) {
      state.text(node.text ?? "", true);
    },
    blockquote(state, node) {
      state.wrapBlock("> ", null, node, () => state.renderContent(node));
    },
    paragraph(state, node) {
      state.renderInline(node);
      state.closeBlock(node);
    },
    heading(state, node) {
      const level = Number(node.attrs.level) || 1;
      state.write(state.repeat("#", Math.min(Math.max(level, 1), 6)) + " ");
      state.renderInline(node, false);
      state.closeBlock(node);
    },
    horizontalRule(state, node) {
      state.write("---");
      state.closeBlock(node);
    },
    bulletList(state, node) {
      state.renderList(node, "  ", () => "- ");
    },
    orderedList(state, node) {
      const start = Number(node.attrs.start) || 1;
      const maxWidth = String(start + node.childCount - 1).length;
      const space = state.repeat(" ", maxWidth + 2);
      state.renderList(node, space, (index) => {
        const number = String(start + index);
        return state.repeat(" ", maxWidth - number.length) + number + ". ";
      });
    },
    listItem(state, node) {
      state.renderContent(node);
    },
    taskList(state, node) {
      state.renderList(node, "  ", () => "- ");
    },
    taskItem(state, node) {
      state.write(node.attrs.checked ? "[x] " : "[ ] ");
      state.renderContent(node);
    },
    codeBlock(state, node) {
      const text = node.textContent;
      const language =
        typeof node.attrs.language === "string" ? node.attrs.language : "";
      const fence = longestFence(text);
      state.write(fence + language + NL);
      if (text.length > 0) {
        state.text(text, false);
        state.ensureNewLine();
      }
      state.write(fence);
      state.closeBlock(node);
    },
    image(state, node) {
      const alt = typeof node.attrs.alt === "string" ? node.attrs.alt : "";
      const width =
        typeof node.attrs.width === "number" && node.attrs.width > 0
          ? node.attrs.width
          : null;
      const label = width ? alt + "|" + String(width) : alt;
      const src = typeof node.attrs.src === "string" ? node.attrs.src : "";
      const title =
        typeof node.attrs.title === "string" && node.attrs.title.length > 0
          ? ' "' + node.attrs.title.replace(/"/g, '\\"') + '"'
          : "";
      const destination = /[\s()]/.test(src) ? "<" + src + ">" : src;
      state.write(
        "![" + state.esc(label) + "](" + destination + title + ")",
      );
    },
    hardBreak(state) {
      state.write("  " + NL);
    },
    table(state, node) {
      const rows: PMNode[] = [];
      node.forEach((row) => {
        rows.push(row);
      });
      const header = rows[0];
      if (!header) {
        return;
      }
      const columnCount = rows.reduce(
        (max, row) => Math.max(max, row.childCount),
        0,
      );
      if (columnCount === 0) {
        return;
      }

      const serializeCell = (cell: PMNode): string => {
        const temporary = schema.node("doc", null, [
          schema.node("paragraph", null, cell.content),
        ]);
        const background =
          typeof cell.attrs.background === "string" &&
          cell.attrs.background.length > 0
            ? "{bg:" + cell.attrs.background + "} "
            : "";
        return background + serializer
          .serialize(temporary, { tightLists: true })
          .trim()
          .replace(/\|/g, "\\|")
          .replace(/\n+/g, " ");
      };

      const serializeRow = (row: PMNode): string => {
        const cells: string[] = [];
        for (let index = 0; index < columnCount; index += 1) {
          const cell = index < row.childCount ? row.child(index) : null;
          cells.push(cell ? serializeCell(cell) : "");
        }
        return "| " + cells.join(" | ") + " |";
      };

      state.write(serializeRow(header));
      state.write(NL);

      const alignments: string[] = [];
      for (let index = 0; index < columnCount; index += 1) {
        const cell = index < header.childCount ? header.child(index) : null;
        const align =
          cell && typeof cell.attrs.align === "string" ? cell.attrs.align : null;
        alignments.push(
          align === "left"
            ? ":---"
            : align === "center"
              ? ":---:"
              : align === "right"
                ? "---:"
                : "---",
        );
      }
      state.write("| " + alignments.join(" | ") + " |");

      for (let index = 1; index < rows.length; index += 1) {
        const row = rows[index];
        if (!row) {
          continue;
        }
        state.write(NL);
        state.write(serializeRow(row));
      }
      state.closeBlock(node);
    },
    tableRow(state, node) {
      state.renderContent(node);
    },
    tableHeader(state, node) {
      state.renderInline(node);
    },
    tableCell(state, node) {
      state.renderInline(node);
    },
    drawBlock(state, node) {
      const file = typeof node.attrs.file === "string" ? node.attrs.file : "";
      const title =
        typeof node.attrs.title === "string" ? node.attrs.title : "";
      const extra = sujianExtra(node.attrs.extra);
      const payload = serializeSujianPayload(file, title, extra);
      const fence = longestFence(payload);
      state.write(fence + "sujian:draw" + NL);
      state.text(payload, false);
      state.ensureNewLine();
      state.write(fence);
      state.closeBlock(node);
    },
    mindmapBlock(state, node) {
      const file = typeof node.attrs.file === "string" ? node.attrs.file : "";
      const title =
        typeof node.attrs.title === "string" ? node.attrs.title : "";
      const extra = sujianExtra(node.attrs.extra);
      const payload = serializeSujianPayload(file, title, extra);
      const fence = longestFence(payload);
      state.write(fence + "sujian:mindmap" + NL);
      state.text(payload, false);
      state.ensureNewLine();
      state.write(fence);
      state.closeBlock(node);
    },
    highlightBlock(state, node) {
      state.wrapBlock("> ", null, node, () => {
        state.write("[!TIP]");
        state.ensureNewLine();
        state.renderContent(node);
      });
    },
  };

  const marks: Record<string, MarkSerializer> = {
    bold: {
      open: "**",
      close: "**",
      mixable: true,
      expelEnclosingWhitespace: true,
    },
    italic: {
      open: "*",
      close: "*",
      mixable: true,
      expelEnclosingWhitespace: true,
    },
    strike: {
      open: "~~",
      close: "~~",
      mixable: true,
      expelEnclosingWhitespace: true,
    },
    highlight: {
      open: (_state, mark) => {
        const color = typeof mark.attrs.color === "string" ? mark.attrs.color : "yellow";
        return color === "yellow" ? "==" : "=={" + color + "}";
      },
      close: "==",
      mixable: true,
      expelEnclosingWhitespace: true,
    },
    code: {
      open(_state, _mark, parent, index) {
        return backticksFor(parent.child(index), -1);
      },
      close(_state, _mark, parent, index) {
        return backticksFor(parent.child(index - 1), 1);
      },
      escape: false,
      mixable: true,
    },
    link: {
      open: "[",
      close: (_state, mark) => {
        const href =
          typeof mark.attrs.href === "string"
            ? mark.attrs.href.replace(/[()"]/g, "\\$&")
            : "";
        const title =
          typeof mark.attrs.title === "string" && mark.attrs.title.length > 0
            ? ' "' + mark.attrs.title.replace(/"/g, '\\"') + '"'
            : "";
        return "](" + href + title + ")";
      },
      mixable: true,
    },
  };

  const serializer = new MarkdownSerializer(nodes, marks, {
    hardBreakNodeName: "hardBreak",
  });

  return {
    schema,
    parse(markdown: string): PMNode {
      return parser.parse(markdown);
    },
    serialize(doc: PMNode): string {
      return serializer.serialize(doc, { tightLists: true }).replace(/\n+$/, "");
    },
  };
}
