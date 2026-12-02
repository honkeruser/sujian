import { useCallback, useEffect, useMemo, useState } from "react";
import type { Editor } from "@tiptap/core";
import {
  Code2,
  Heading1,
  Heading2,
  Heading3,
  Image as ImageIcon,
  List,
  ListChecks,
  ListOrdered,
  Minus,
  Network,
  PenTool,
  Pilcrow,
  Quote,
  Table2,
  type LucideIcon,
} from "lucide-react";
import { createPortal } from "react-dom";
import { t, type MessageKey } from "../../locales/zh-CN";
import { cn } from "../../lib/format";

type SlashGroup = "basic" | "list" | "insert";

interface SlashItem {
  id: string;
  label: string;
  description: string;
  group: SlashGroup;
  keywords: string;
  icon: LucideIcon;
  run: () => void;
}

interface SlashMenuProps {
  editor: Editor;
  onPickImage: () => void;
  onInsertMindmap: () => Promise<void>;
  onInsertDraw: () => Promise<void>;
  enabled: boolean;
}

interface MenuState {
  open: boolean;
  query: string;
  from: number;
  to: number;
  top: number;
  left: number;
}

const CLOSED_MENU: MenuState = {
  open: false,
  query: "",
  from: 0,
  to: 0,
  top: 0,
  left: 0,
};

const GROUP_LABELS: Record<SlashGroup, MessageKey> = {
  basic: "editor.slash.groupBasic",
  list: "editor.slash.groupList",
  insert: "editor.slash.groupInsert",
};

function matches(item: SlashItem, query: string): boolean {
  if (query.length === 0) {
    return true;
  }
  const needle = query.toLowerCase();
  return (
    item.label.toLowerCase().includes(needle) ||
    item.description.toLowerCase().includes(needle) ||
    item.keywords.toLowerCase().includes(needle)
  );
}

export function SlashMenu({
  editor,
  onPickImage,
  onInsertMindmap,
  onInsertDraw,
  enabled,
}: SlashMenuProps) {
  const [menu, setMenu] = useState<MenuState>(CLOSED_MENU);
  const [activeIndex, setActiveIndex] = useState(0);

  const close = useCallback(() => {
    setMenu((current) => (current.open ? CLOSED_MENU : current));
    setActiveIndex(0);
  }, []);

  const inspect = useCallback(() => {
    if (!enabled || !editor.isEditable) {
      close();
      return;
    }
    const { state } = editor;
    const selection = state.selection;
    if (!selection.empty) {
      close();
      return;
    }
    const parent = selection.$from.parent;
    if (parent.type.name !== "paragraph") {
      close();
      return;
    }
    const text = parent.textContent;
    if (!text.startsWith("/") || selection.$from.parentOffset !== parent.content.size) {
      close();
      return;
    }
    const query = text.slice(1);
    if (query.includes("\n")) {
      close();
      return;
    }

    const coords = editor.view.coordsAtPos(selection.from);
    const width = 308;
    const height = 340;
    const left = Math.min(
      Math.max(8, coords.left),
      Math.max(8, window.innerWidth - width - 8),
    );
    const below = coords.bottom + 8;
    const top =
      below + height > window.innerHeight
        ? Math.max(8, coords.top - height - 8)
        : below;

    const from = selection.$from.start();
    const next: MenuState = {
      open: true,
      query,
      from,
      to: from + text.length,
      top,
      left,
    };
    setMenu((current) => {
      if (
        current.open &&
        current.query === next.query &&
        current.from === next.from &&
        current.to === next.to &&
        current.top === next.top &&
        current.left === next.left
      ) {
        return current;
      }
      return next;
    });
  }, [close, editor, enabled]);

  useEffect(() => {
    if (!enabled) {
      close();
    }
  }, [close, enabled]);

  useEffect(() => {
    editor.on("update", inspect);
    editor.on("selectionUpdate", inspect);
    editor.on("focus", inspect);
    return () => {
      editor.off("update", inspect);
      editor.off("selectionUpdate", inspect);
      editor.off("focus", inspect);
    };
  }, [editor, inspect]);

  const items = useMemo<SlashItem[]>(
    () => [
      {
        id: "paragraph",
        label: t("editor.slash.paragraph"),
        description: t("editor.slash.paragraphDesc"),
        group: "basic",
        keywords: "paragraph p text",
        icon: Pilcrow,
        run: () => editor.chain().focus().setParagraph().run(),
      },
      {
        id: "heading1",
        label: t("editor.slash.h1"),
        description: t("editor.slash.h1Desc"),
        group: "basic",
        keywords: "h1 heading title 标题",
        icon: Heading1,
        run: () => editor.chain().focus().toggleHeading({ level: 1 }).run(),
      },
      {
        id: "heading2",
        label: t("editor.slash.h2"),
        description: t("editor.slash.h2Desc"),
        group: "basic",
        keywords: "h2 heading title 标题",
        icon: Heading2,
        run: () => editor.chain().focus().toggleHeading({ level: 2 }).run(),
      },
      {
        id: "heading3",
        label: t("editor.slash.h3"),
        description: t("editor.slash.h3Desc"),
        group: "basic",
        keywords: "h3 heading title 标题",
        icon: Heading3,
        run: () => editor.chain().focus().toggleHeading({ level: 3 }).run(),
      },
      {
        id: "blockquote",
        label: t("editor.slash.blockquote"),
        description: t("editor.slash.blockquoteDesc"),
        group: "basic",
        keywords: "quote blockquote 引用",
        icon: Quote,
        run: () => editor.chain().focus().toggleBlockquote().run(),
      },
      {
        id: "divider",
        label: t("editor.slash.divider"),
        description: t("editor.slash.dividerDesc"),
        group: "basic",
        keywords: "hr divider line 分割线",
        icon: Minus,
        run: () => editor.chain().focus().setHorizontalRule().run(),
      },
      {
        id: "bulletList",
        label: t("editor.slash.bulletList"),
        description: t("editor.slash.bulletListDesc"),
        group: "list",
        keywords: "bullet list ul 无序列表",
        icon: List,
        run: () => editor.chain().focus().toggleBulletList().run(),
      },
      {
        id: "orderedList",
        label: t("editor.slash.orderedList"),
        description: t("editor.slash.orderedListDesc"),
        group: "list",
        keywords: "ordered list ol 有序列表",
        icon: ListOrdered,
        run: () => editor.chain().focus().toggleOrderedList().run(),
      },
      {
        id: "taskList",
        label: t("editor.slash.taskList"),
        description: t("editor.slash.taskListDesc"),
        group: "list",
        keywords: "task todo checklist 任务",
        icon: ListChecks,
        run: () => editor.chain().focus().toggleTaskList().run(),
      },
      {
        id: "codeBlock",
        label: t("editor.slash.codeBlock"),
        description: t("editor.slash.codeBlockDesc"),
        group: "insert",
        keywords: "code block pre 代码",
        icon: Code2,
        run: () => editor.chain().focus().toggleCodeBlock().run(),
      },
      {
        id: "table",
        label: t("editor.slash.table"),
        description: t("editor.slash.tableDesc"),
        group: "insert",
        keywords: "table grid 表格",
        icon: Table2,
        run: () =>
          editor
            .chain()
            .focus()
            .insertTable({ rows: 3, cols: 3, withHeaderRow: true })
            .run(),
      },
      {
        id: "image",
        label: t("editor.slash.image"),
        description: t("editor.slash.imageDesc"),
        group: "insert",
        keywords: "image picture photo 图片",
        icon: ImageIcon,
        run: onPickImage,
      },
      {
        id: "mindmap",
        label: t("editor.slash.mindmap"),
        description: t("editor.slash.mindmapDesc"),
        group: "insert",
        keywords: "mindmap mind 脑图 思维导图",
        icon: Network,
        run: () => {
          void onInsertMindmap();
        },
      },
      {
        id: "draw",
        label: t("editor.slash.draw"),
        description: t("editor.slash.drawDesc"),
        group: "insert",
        keywords: "draw canvas excalidraw 画板",
        icon: PenTool,
        run: () => {
          void onInsertDraw();
        },
      },
    ],
    [editor, onInsertDraw, onInsertMindmap, onPickImage],
  );

  const filtered = useMemo(
    () => items.filter((item) => matches(item, menu.query)),
    [items, menu.query],
  );

  useEffect(() => {
    setActiveIndex(0);
  }, [menu.query]);

  useEffect(() => {
    if (!menu.open) {
      return;
    }
    const item = filtered[activeIndex];
    if (!item) {
      return;
    }
    const element = document.getElementById("sujian-slash-" + item.id);
    element?.scrollIntoView({ block: "nearest" });
  }, [activeIndex, filtered, menu.open]);

  const runItem = useCallback(
    (item: SlashItem) => {
      const range = { from: menu.from, to: menu.to };
      close();
      editor.chain().focus().deleteRange(range).run();
      item.run();
    },
    [close, editor, menu.from, menu.to],
  );

  useEffect(() => {
    if (!menu.open) {
      return;
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.isComposing || event.defaultPrevented) {
        return;
      }
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        close();
        return;
      }
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        event.stopPropagation();
        if (filtered.length === 0) {
          return;
        }
        const direction = event.key === "ArrowDown" ? 1 : -1;
        setActiveIndex((current) => {
          const next = (current + direction + filtered.length) % filtered.length;
          return next;
        });
        return;
      }
      if (event.key === "Enter") {
        const item = filtered[activeIndex];
        if (!item) {
          return;
        }
        event.preventDefault();
        event.stopPropagation();
        runItem(item);
      }
    };

    window.addEventListener("keydown", handleKeyDown, true);
    return () => window.removeEventListener("keydown", handleKeyDown, true);
  }, [activeIndex, close, filtered, menu.open, runItem]);

  useEffect(() => {
    if (!menu.open) {
      return;
    }
    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (target instanceof HTMLElement && target.closest("[data-sujian-slash-menu]")) {
        return;
      }
      close();
    };
    window.addEventListener("pointerdown", handlePointerDown, true);
    return () => window.removeEventListener("pointerdown", handlePointerDown, true);
  }, [close, menu.open]);

  if (!menu.open) {
    return null;
  }

  let lastGroup: SlashGroup | null = null;

  return createPortal(
    <div
      data-sujian-slash-menu="true"
      role="listbox"
      aria-label={t("editor.slash.title")}
      className="fixed z-50 w-[308px] overflow-hidden rounded-xl border border-line bg-surface shadow-[var(--shadow-menu)]"
      style={{ top: menu.top, left: menu.left }}
      onMouseDown={(event) => event.preventDefault()}
    >
      <div className="border-b border-line px-3 py-2">
        <p className="text-[11px] font-medium text-tertiary">
          {t("editor.slash.title")}
        </p>
        {menu.query ? (
          <p className="mt-0.5 truncate text-xs text-secondary">
            /{menu.query}
          </p>
        ) : null}
      </div>
      <div className="max-h-[276px] overflow-y-auto p-1.5">
        {filtered.length === 0 ? (
          <p className="px-2 py-4 text-center text-xs text-tertiary">
            {t("editor.slash.empty")}
          </p>
        ) : (
          filtered.map((item, index) => {
            const showGroup = item.group !== lastGroup;
            lastGroup = item.group;
            const Icon = item.icon;
            return (
              <div key={item.id}>
                {showGroup ? (
                  <p className="px-2 pb-1 pt-2 text-[10px] font-medium tracking-wide text-tertiary">
                    {t(GROUP_LABELS[item.group])}
                  </p>
                ) : null}
                <button
                  type="button"
                  id={"sujian-slash-" + item.id}
                  role="option"
                  aria-selected={index === activeIndex}
                  onMouseEnter={() => setActiveIndex(index)}
                  onClick={() => runItem(item)}
                  className={cn(
                    "flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left",
                    index === activeIndex
                      ? "bg-selected text-primary"
                      : "text-secondary hover:bg-subtle",
                  )}
                >
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-line bg-app text-tertiary">
                    <Icon size={16} aria-hidden="true" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-xs font-medium text-primary">
                      {item.label}
                    </span>
                    <span className="block truncate text-[11px] text-tertiary">
                      {item.description}
                    </span>
                  </span>
                </button>
              </div>
            );
          })
        )}
      </div>
    </div>,
    document.body,
  );
}
