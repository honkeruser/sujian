import Placeholder from "@tiptap/extension-placeholder";
import Link from "@tiptap/extension-link";
import Table from "@tiptap/extension-table";
import TableCell from "@tiptap/extension-table-cell";
import TableHeader from "@tiptap/extension-table-header";
import TableRow from "@tiptap/extension-table-row";
import TaskItem from "@tiptap/extension-task-item";
import TaskList from "@tiptap/extension-task-list";
import StarterKit from "@tiptap/starter-kit";
import {
  MindmapBlock,
  type MindmapOpenRequest,
} from "../blocks/mindmap/MindmapBlock";
import {
  DrawBlock,
  type DrawOpenRequest,
} from "../blocks/draw/DrawBlock";
import { t } from "../locales/zh-CN";
import { SujianCodeBlock } from "./extensions/sujian-code-block";
import { SujianHighlight } from "./extensions/sujian-highlight";
import { SujianHighlightBlock } from "./extensions/sujian-highlight-block";
import { SujianImage } from "./extensions/sujian-image";
import { SearchHighlight } from "./extensions/search-highlight";
import { SujianShortcuts } from "./extensions/sujian-shortcuts";

function createCellAttributes() {
  return {
    align: {
      default: null,
      parseHTML: (element: HTMLElement) =>
        element.getAttribute("data-align") ?? element.style.textAlign ?? null,
      renderHTML: (attributes: Record<string, unknown>) =>
        typeof attributes.align === "string" && attributes.align.length > 0
          ? {
              "data-align": attributes.align,
              style: "text-align:" + attributes.align,
            }
          : {},
    },
    background: {
      default: null,
      parseHTML: (element: HTMLElement) =>
        element.getAttribute("data-background") ?? null,
      renderHTML: (attributes: Record<string, unknown>) =>
        typeof attributes.background === "string" &&
        attributes.background.length > 0
          ? {
              "data-background": attributes.background,
              class: "sujian-cell-background",
            }
          : {},
    },
  };
}

interface EditorExtensionOptions {
  onOpenMindmap?: (request: MindmapOpenRequest) => void;
  onOpenDraw?: (request: DrawOpenRequest) => void;
}

export function createEditorExtensions(
  options: EditorExtensionOptions = {},
) {
  const TableCellInline = TableCell.extend({
    content: "inline*",
    addAttributes() {
      return { ...this.parent?.(), ...createCellAttributes() };
    },
  });
  const TableHeaderInline = TableHeader.extend({
    content: "inline*",
    addAttributes() {
      return { ...this.parent?.(), ...createCellAttributes() };
    },
  });

  return [
    StarterKit.configure({
      codeBlock: false,
      heading: { levels: [1, 2, 3, 4, 5, 6] },
    }),
    SujianCodeBlock,
    SujianHighlight.configure({ multicolor: true }),
    SujianHighlightBlock,
    Link.configure({
      openOnClick: false,
      autolink: false,
      linkOnPaste: true,
      HTMLAttributes: {
        rel: "noopener noreferrer",
        target: "_blank",
      },
    }),
    SujianImage,
    Table.configure({
      resizable: false,
      allowTableNodeSelection: true,
    }),
    TableRow,
    TableHeaderInline,
    TableCellInline,
    TaskList,
    TaskItem.configure({ nested: true }),
    MindmapBlock.configure({
      onOpen: options.onOpenMindmap ?? (() => undefined),
    }),
    DrawBlock.configure({
      onOpen: options.onOpenDraw ?? (() => undefined),
    }),
    Placeholder.configure({
      placeholder: t("editor.placeholder"),
      showOnlyWhenEditable: true,
    }),
    SearchHighlight,
    SujianShortcuts,
  ];
}
