import type { Editor, JSONContent } from "@tiptap/core";
import type { Node as PMNode } from "@tiptap/pm/model";

export type HeadingLevel = 1 | 2 | 3 | 4;
export type TableAlign = "left" | "center" | "right";
export const TABLE_BACKGROUNDS = [
  "gray",
  "yellow",
  "blue",
  "green",
  "red",
] as const;
export type TableBackground = (typeof TABLE_BACKGROUNDS)[number];

export interface EditorFormatState {
  enabled: boolean;
  heading: HeadingLevel | null;
  bold: boolean;
  italic: boolean;
  strike: boolean;
  highlight: boolean;
  code: boolean;
  bulletList: boolean;
  orderedList: boolean;
  taskList: boolean;
  blockquote: boolean;
  codeBlock: boolean;
  inTable: boolean;
  tableAlign: TableAlign | null;
  tableBackground: TableBackground | null;
  canMergeCells: boolean;
  canSplitCell: boolean;
}

export type EditorFormatCommand =
  | { type: "paragraph" }
  | { type: "heading"; level: HeadingLevel }
  | { type: "bold" }
  | { type: "italic" }
  | { type: "strike" }
  | { type: "highlight" }
  | { type: "code" }
  | { type: "bulletList" }
  | { type: "orderedList" }
  | { type: "taskList" }
  | { type: "blockquote" }
  | { type: "codeBlock" }
  | { type: "clear" }
  | { type: "insertTable"; rows: number; cols: number }
  | { type: "insertHighlightBlock" }
  | { type: "tableAlign"; align: TableAlign }
  | { type: "tableBackground"; background: TableBackground | null }
  | { type: "tableRow"; position: "before" | "after" }
  | { type: "tableColumn"; position: "before" | "after" }
  | { type: "tableDeleteRow" }
  | { type: "tableDeleteColumn" }
  | { type: "tableDelete" }
  | { type: "tableMerge" }
  | { type: "tableSplit" };

export const EMPTY_FORMAT_STATE: EditorFormatState = {
  enabled: false,
  heading: null,
  bold: false,
  italic: false,
  strike: false,
  highlight: false,
  code: false,
  bulletList: false,
  orderedList: false,
  taskList: false,
  blockquote: false,
  codeBlock: false,
  inTable: false,
  tableAlign: null,
  tableBackground: null,
  canMergeCells: false,
  canSplitCell: false,
};

interface TableCellContext {
  tablePos: number;
  tableNode: PMNode;
  colIndex: number;
  cell: PMNode;
}

function findTableCellContext(editor: Editor): TableCellContext | null {
  const { $from } = editor.state.selection;
  for (let depth = $from.depth; depth > 0; depth -= 1) {
    const cell = $from.node(depth);
    if (cell.type.name !== "tableCell" && cell.type.name !== "tableHeader") {
      continue;
    }
    const row = $from.node(depth - 1);
    const table = $from.node(depth - 2);
    if (!row || !table || row.type.name !== "tableRow" || table.type.name !== "table") {
      return null;
    }
    return {
      tablePos: $from.before(depth - 2),
      tableNode: table,
      colIndex: $from.index(depth - 1),
      cell,
    };
  }
  return null;
}

function setColumnAlign(
  editor: Editor,
  context: TableCellContext,
  align: TableAlign,
): void {
  const tr = editor.state.tr;
  let rowPos = context.tablePos + 1;
  context.tableNode.forEach((row) => {
    if (context.colIndex < row.childCount) {
      let cellPos = rowPos + 1;
      for (let index = 0; index < context.colIndex; index += 1) {
        cellPos += row.child(index).nodeSize;
      }
      const cell = row.child(context.colIndex);
      tr.setNodeMarkup(cellPos, undefined, { ...cell.attrs, align });
    }
    rowPos += row.nodeSize;
  });
  editor.view.dispatch(tr);
}

export function readEditorFormatState(
  editor: Editor | null,
  enabled: boolean,
): EditorFormatState {
  if (!editor || !enabled) {
    return EMPTY_FORMAT_STATE;
  }
  const heading = ([1, 2, 3, 4] as const).find((level) =>
    editor.isActive("heading", { level }),
  );
  const inTable = editor.isActive("table");
  const context = inTable ? findTableCellContext(editor) : null;
  const align = context?.cell.attrs.align;
  const background = context?.cell.attrs.background;
  return {
    enabled: true,
    heading: heading ?? null,
    bold: editor.isActive("bold"),
    italic: editor.isActive("italic"),
    strike: editor.isActive("strike"),
    highlight: editor.isActive("highlight"),
    code: editor.isActive("code"),
    bulletList: editor.isActive("bulletList"),
    orderedList: editor.isActive("orderedList"),
    taskList: editor.isActive("taskList"),
    blockquote: editor.isActive("blockquote"),
    codeBlock: editor.isActive("codeBlock"),
    inTable,
    tableAlign:
      align === "left" || align === "center" || align === "right"
        ? align
        : null,
    tableBackground: TABLE_BACKGROUNDS.some((value) => value === background)
      ? (background as TableBackground)
      : null,
    canMergeCells: Boolean(context) && editor.can().mergeCells(),
    canSplitCell: Boolean(context) && editor.can().splitCell(),
  };
}

function insertTable(editor: Editor, rows: number, cols: number): void {
  const context = findTableCellContext(editor);
  const safeRows = Math.min(Math.max(Math.round(rows), 1), 10);
  const safeCols = Math.min(Math.max(Math.round(cols), 1), 10);
  if (context) {
    const insertAt = context.tablePos + context.tableNode.nodeSize;
    editor
      .chain()
      .focus()
      .insertContentAt(insertAt, buildTableContent(safeRows, safeCols))
      .run();
    return;
  }
  editor
    .chain()
    .focus()
    .insertTable({ rows: safeRows, cols: safeCols, withHeaderRow: true })
    .run();
}

function buildTableContent(rows: number, cols: number): JSONContent {
  return {
    type: "table",
    content: Array.from({ length: rows }, (_, rowIndex) => ({
      type: "tableRow",
      content: Array.from({ length: cols }, () => ({
        type: rowIndex === 0 ? "tableHeader" : "tableCell",
        content: [],
      })),
    })),
  };
}

function insertHighlightBlock(editor: Editor): void {
  const content = {
    type: "highlightBlock",
    content: [{ type: "paragraph" }],
  };
  const context = findTableCellContext(editor);
  if (context) {
    const insertAt = context.tablePos + context.tableNode.nodeSize;
    editor
      .chain()
      .focus()
      .insertContentAt(insertAt, [content, { type: "paragraph" }])
      .run();
    return;
  }
  editor.chain().focus().insertContent(content).run();
}

export function applyEditorFormatCommand(
  editor: Editor,
  command: EditorFormatCommand,
): void {
  switch (command.type) {
    case "paragraph":
      editor.chain().focus().setParagraph().run();
      return;
    case "heading":
      editor.chain().focus().setHeading({ level: command.level }).run();
      return;
    case "bold":
      editor.chain().focus().toggleBold().run();
      return;
    case "italic":
      editor.chain().focus().toggleItalic().run();
      return;
    case "strike":
      editor.chain().focus().toggleStrike().run();
      return;
    case "highlight":
      editor.chain().focus().toggleHighlight({ color: "yellow" }).run();
      return;
    case "code":
      editor.chain().focus().toggleCode().run();
      return;
    case "bulletList":
      editor.chain().focus().toggleBulletList().run();
      return;
    case "orderedList":
      editor.chain().focus().toggleOrderedList().run();
      return;
    case "taskList":
      editor.chain().focus().toggleTaskList().run();
      return;
    case "blockquote":
      editor.chain().focus().toggleBlockquote().run();
      return;
    case "codeBlock":
      editor.chain().focus().toggleCodeBlock().run();
      return;
    case "clear":
      editor.chain().focus().unsetAllMarks().clearNodes().run();
      return;
    case "insertTable":
      insertTable(editor, command.rows, command.cols);
      return;
    case "insertHighlightBlock":
      insertHighlightBlock(editor);
      return;
    case "tableAlign": {
      const context = findTableCellContext(editor);
      if (context) {
        setColumnAlign(editor, context, command.align);
      }
      return;
    }
    case "tableBackground":
      editor
        .chain()
        .focus()
        .setCellAttribute("background", command.background)
        .run();
      return;
    case "tableRow":
      if (command.position === "before") {
        editor.chain().focus().addRowBefore().run();
      } else {
        editor.chain().focus().addRowAfter().run();
      }
      return;
    case "tableColumn":
      if (command.position === "before") {
        editor.chain().focus().addColumnBefore().run();
      } else {
        editor.chain().focus().addColumnAfter().run();
      }
      return;
    case "tableDeleteRow":
      editor.chain().focus().deleteRow().run();
      return;
    case "tableDeleteColumn":
      editor.chain().focus().deleteColumn().run();
      return;
    case "tableDelete":
      editor.chain().focus().deleteTable().run();
      return;
    case "tableMerge":
      editor.chain().focus().mergeCells().run();
      return;
    case "tableSplit":
      editor.chain().focus().splitCell().run();
      return;
  }
}
