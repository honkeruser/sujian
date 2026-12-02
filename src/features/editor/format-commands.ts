import type { Editor } from "@tiptap/core";

export type HeadingLevel = 1 | 2 | 3 | 4;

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
  | { type: "clear" };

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
};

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
  };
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
  }
}
