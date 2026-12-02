import { useEffect, useRef, useState, type ReactNode } from "react";
import type { Editor } from "@tiptap/core";
import { BubbleMenu } from "@tiptap/react";
import {
  Bold,
  ChevronDown,
  Code,
  Eraser,
  Highlighter,
  Italic,
  Link2,
  MoreHorizontal,
  Pilcrow,
  Strikethrough,
} from "lucide-react";
import { t, type MessageKey } from "../../locales/zh-CN";
import {
  HIGHLIGHT_COLORS,
  type HighlightColor,
} from "../../editor/markdown-codec";
import { cn } from "../../lib/format";

interface BubbleMenuBarProps {
  editor: Editor;
}

interface ToolButtonProps {
  label: string;
  shortcut?: string;
  active?: boolean;
  onClick: () => void;
  children: ReactNode;
}

const COLOR_LABELS: Record<HighlightColor, MessageKey> = {
  yellow: "editor.color.yellow",
  red: "editor.color.red",
  green: "editor.color.green",
  blue: "editor.color.blue",
  purple: "editor.color.purple",
  pink: "editor.color.pink",
  orange: "editor.color.orange",
  gray: "editor.color.gray",
};

function ToolButton({
  label,
  shortcut,
  active = false,
  onClick,
  children,
}: ToolButtonProps) {
  return (
    <button
      type="button"
      aria-label={label}
      title={shortcut ? label + " (" + shortcut + ")" : label}
      aria-pressed={active}
      onMouseDown={(event) => event.preventDefault()}
      onClick={onClick}
      className={cn(
        "flex h-7 w-7 items-center justify-center rounded-md transition-colors",
        active
          ? "bg-selected text-accent"
          : "text-secondary hover:bg-subtle hover:text-primary",
      )}
    >
      {children}
    </button>
  );
}

function normalizeHref(value: string): string | null {
  const href = value.trim();
  if (href.length === 0) {
    return "";
  }
  if (/^(https?:|mailto:|#|\/|\.)/i.test(href)) {
    return href;
  }
  if (/^[^\s/]+\.[^\s/]+/.test(href)) {
    return "https://" + href;
  }
  return null;
}

export function BubbleMenuBar({ editor }: BubbleMenuBarProps) {
  const [headingOpen, setHeadingOpen] = useState(false);
  const [linkOpen, setLinkOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [linkValue, setLinkValue] = useState("");
  const [linkError, setLinkError] = useState("");
  const linkInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const reset = () => {
      setHeadingOpen(false);
      setLinkOpen(false);
      setMoreOpen(false);
      setLinkError("");
    };
    editor.on("selectionUpdate", reset);
    return () => {
      editor.off("selectionUpdate", reset);
    };
  }, [editor]);

  useEffect(() => {
    if (linkOpen) {
      linkInputRef.current?.focus();
      linkInputRef.current?.select();
    }
  }, [linkOpen]);

  const headingLevel = ([1, 2, 3, 4] as const).find((level) =>
    editor.isActive("heading", { level }),
  );
  const headingLabel = headingLevel
    ? t(
        ("editor.bubble.h" + headingLevel) as MessageKey,
      )
    : t("editor.bubble.paragraph");

  function openLink() {
    const href = editor.getAttributes("link").href;
    setLinkValue(typeof href === "string" ? href : "");
    setLinkError("");
    setLinkOpen((value) => !value);
    setHeadingOpen(false);
    setMoreOpen(false);
  }

  function applyLink() {
    const href = normalizeHref(linkValue);
    if (href === null) {
      setLinkError(t("editor.bubble.linkInvalid"));
      return;
    }
    if (href.length === 0) {
      editor.chain().focus().extendMarkRange("link").unsetLink().run();
    } else {
      editor
        .chain()
        .focus()
        .extendMarkRange("link")
        .setLink({ href })
        .run();
    }
    setLinkOpen(false);
    setLinkError("");
  }

  return (
    <BubbleMenu
      editor={editor}
      shouldShow={({ editor: current, from, to }) =>
        current.isEditable && from !== to
      }
      tippyOptions={{
        duration: 120,
        placement: "top",
        offset: [0, 10],
        maxWidth: "none",
      }}
    >
      <div
        role="toolbar"
        aria-label={t("editor.bubble.more")}
        className="relative flex items-center gap-0.5 rounded-lg border border-line bg-surface p-1 shadow-[var(--shadow-menu)]"
      >
        <div className="relative">
          <button
            type="button"
            aria-label={t("editor.bubble.heading")}
            aria-haspopup="menu"
            aria-expanded={headingOpen}
            title={t("editor.bubble.heading")}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => {
              setHeadingOpen((value) => !value);
              setLinkOpen(false);
              setMoreOpen(false);
            }}
            className="flex h-7 items-center gap-1 rounded-md px-1.5 text-xs text-secondary hover:bg-subtle hover:text-primary"
          >
            <span className="min-w-[2.5rem] text-left">{headingLabel}</span>
            <ChevronDown size={16} aria-hidden="true" />
          </button>
          {headingOpen ? (
            <div
              role="menu"
              className="absolute left-0 top-8 z-10 w-32 rounded-lg border border-line bg-surface p-1 shadow-[var(--shadow-menu)]"
            >
              <button
                type="button"
                role="menuitem"
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => {
                  editor.chain().focus().setParagraph().run();
                  setHeadingOpen(false);
                }}
                className="flex w-full items-center gap-2 rounded-md px-2 py-1 text-left text-xs text-secondary hover:bg-subtle hover:text-primary"
              >
                <Pilcrow size={16} aria-hidden="true" />
                {t("editor.bubble.paragraph")}
              </button>
              {([1, 2, 3, 4] as const).map((level) => (
                <button
                  key={level}
                  type="button"
                  role="menuitem"
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => {
                    editor
                      .chain()
                      .focus()
                      .toggleHeading({ level })
                      .run();
                    setHeadingOpen(false);
                  }}
                  className={cn(
                    "flex w-full items-center gap-2 rounded-md px-2 py-1 text-left text-xs hover:bg-subtle hover:text-primary",
                    editor.isActive("heading", { level })
                      ? "text-accent"
                      : "text-secondary",
                  )}
                >
                  <span className="w-4 text-center font-semibold">
                    H{level}
                  </span>
                  {t(("editor.bubble.h" + level) as MessageKey)}
                </button>
              ))}
            </div>
          ) : null}
        </div>

        <span className="mx-0.5 h-4 w-px bg-line" aria-hidden="true" />

        <ToolButton
          label={t("editor.bubble.bold")}
          shortcut="Ctrl+B"
          active={editor.isActive("bold")}
          onClick={() => editor.chain().focus().toggleBold().run()}
        >
          <Bold size={16} aria-hidden="true" />
        </ToolButton>
        <ToolButton
          label={t("editor.bubble.italic")}
          shortcut="Ctrl+I"
          active={editor.isActive("italic")}
          onClick={() => editor.chain().focus().toggleItalic().run()}
        >
          <Italic size={16} aria-hidden="true" />
        </ToolButton>
        <ToolButton
          label={t("editor.bubble.strike")}
          shortcut="Ctrl+Shift+X"
          active={editor.isActive("strike")}
          onClick={() => editor.chain().focus().toggleStrike().run()}
        >
          <Strikethrough size={16} aria-hidden="true" />
        </ToolButton>
        <ToolButton
          label={t("editor.bubble.highlight")}
          shortcut="Ctrl+Shift+H"
          active={editor.isActive("highlight")}
          onClick={() =>
            editor.chain().focus().toggleHighlight({ color: "yellow" }).run()
          }
        >
          <Highlighter size={16} aria-hidden="true" />
        </ToolButton>
        <ToolButton
          label={t("editor.bubble.code")}
          active={editor.isActive("code")}
          onClick={() => editor.chain().focus().toggleCode().run()}
        >
          <Code size={16} aria-hidden="true" />
        </ToolButton>
        <ToolButton
          label={t("editor.bubble.link")}
          active={editor.isActive("link")}
          onClick={openLink}
        >
          <Link2 size={16} aria-hidden="true" />
        </ToolButton>
        <ToolButton
          label={t("editor.bubble.more")}
          active={moreOpen}
          onClick={() => {
            setMoreOpen((value) => !value);
            setHeadingOpen(false);
            setLinkOpen(false);
          }}
        >
          <MoreHorizontal size={16} aria-hidden="true" />
        </ToolButton>

        {moreOpen ? (
          <div
            role="menu"
            className="absolute right-0 top-9 z-20 w-52 rounded-lg border border-line bg-surface p-2 shadow-[var(--shadow-menu)]"
          >
            <p className="px-1 pb-1 text-[10px] text-tertiary">
              {t("editor.bubble.highlightColor")}
            </p>
            <div className="grid grid-cols-4 gap-1">
              {HIGHLIGHT_COLORS.map((color) => (
                <button
                  key={color}
                  type="button"
                  aria-label={t(COLOR_LABELS[color])}
                  title={t(COLOR_LABELS[color])}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => {
                    editor
                      .chain()
                      .focus()
                      .setHighlight({ color })
                      .run();
                    setMoreOpen(false);
                  }}
                  className={cn(
                    "h-6 rounded-md border border-line",
                    "sujian-color-" + color,
                  )}
                />
              ))}
            </div>
            <button
              type="button"
              role="menuitem"
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => {
                editor.chain().focus().unsetAllMarks().clearNodes().run();
                setMoreOpen(false);
              }}
              className="mt-2 flex w-full items-center gap-2 rounded-md px-2 py-1 text-left text-xs text-secondary hover:bg-subtle hover:text-primary"
            >
              <Eraser size={16} aria-hidden="true" />
              {t("editor.bubble.clear")}
            </button>
          </div>
        ) : null}

        {linkOpen ? (
          <div className="absolute left-0 top-9 z-20 w-72 rounded-lg border border-line bg-surface p-2 shadow-[var(--shadow-menu)]">
            <div className="flex items-center gap-1.5">
              <input
                ref={linkInputRef}
                type="url"
                value={linkValue}
                onChange={(event) => {
                  setLinkValue(event.currentTarget.value);
                  setLinkError("");
                }}
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    event.preventDefault();
                    applyLink();
                  } else if (event.key === "Escape") {
                    event.preventDefault();
                    setLinkOpen(false);
                  }
                }}
                placeholder={t("editor.bubble.linkPlaceholder")}
                aria-label={t("editor.bubble.linkPlaceholder")}
                className="h-7 min-w-0 flex-1 rounded-md border border-line bg-app px-2 text-xs text-primary outline-none focus:border-accent"
              />
              <button
                type="button"
                onMouseDown={(event) => event.preventDefault()}
                onClick={applyLink}
                className="h-7 rounded-md bg-accent px-2 text-xs text-on-accent hover:bg-accent-strong"
              >
                {t("editor.bubble.linkApply")}
              </button>
            </div>
            {linkError ? (
              <p className="mt-1 text-[11px] text-danger">{linkError}</p>
            ) : null}
            {editor.isActive("link") ? (
              <button
                type="button"
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => {
                  editor.chain().focus().unsetLink().run();
                  setLinkOpen(false);
                }}
                className="mt-1 text-[11px] text-tertiary hover:text-danger"
              >
                {t("editor.bubble.linkRemove")}
              </button>
            ) : null}
          </div>
        ) : null}
      </div>
    </BubbleMenu>
  );
}
