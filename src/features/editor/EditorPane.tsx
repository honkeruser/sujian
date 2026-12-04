import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  type FocusEvent,
} from "react";
import { EditorContent, useEditor } from "@tiptap/react";
import { getSchema, type Editor, type JSONContent } from "@tiptap/core";
import { NodeSelection } from "@tiptap/pm/state";
import type { MindElixirData } from "mind-elixir";
import type { PageMeta } from "../../lib/storage";
import * as storage from "../../lib/storage";
import { t } from "../../locales/zh-CN";
import { notifyError, notifyInfo } from "../../stores/toast-store";
import { createEditorExtensions } from "../../editor/extensions";
import { createMarkdownCodec } from "../../editor/markdown-codec";
import { MindmapEditor } from "../../blocks/mindmap/MindmapEditor";
import { MindmapCreateDialog } from "../../blocks/mindmap/MindmapCreateDialog";
import type { MindmapOpenRequest } from "../../blocks/mindmap/MindmapBlock";
import { DrawEditor } from "../../blocks/draw/DrawEditor";
import type { DrawOpenRequest } from "../../blocks/draw/DrawBlock";
import { InkLayer } from "../../blocks/ink/InkLayer";
import {
  buildDrawFence,
  parseDrawFenceText,
} from "../../blocks/draw/draw-clipboard";
import {
  createEmptyDrawScene,
  normalizeDrawTitle,
} from "../../blocks/draw/draw-model";
import { findDrawNode, updateDrawNode } from "../../blocks/draw/draw-events";
import {
  applyMindmapStats,
  findMindmapNode,
  subscribeMindmapSaved,
  updateMindmapNode,
} from "../../blocks/mindmap/mindmap-events";
import {
  buildMindmapFence,
  parseMindmapFenceText,
} from "../../blocks/mindmap/mindmap-clipboard";
import {
  createMindmapData,
  mindmapToMarkdown,
  normalizeMindmapTitle,
} from "../../blocks/mindmap/mindmap-model";
import {
  createMindmapTheme,
  layoutDirection,
  type MindmapLayoutId,
  type MindmapThemeId,
} from "../../blocks/mindmap/mindmap-themes";
import { sujianExtra, type SujianAssetPayload } from "../../editor/sujian-assets";
import {
  assetExtension,
  imageAltFromFile,
  saveImageFile,
} from "../../editor/image-assets";
import { emitPageSaved } from "../../lib/page-events";
import type { OutlineHeading } from "../outline/outline-model";
import {
  applySearchHighlight,
  clearSearchHighlight,
  findSearchRange,
} from "../../editor/extensions/search-highlight";
import { BubbleMenuBar } from "./BubbleMenuBar";
import { SlashMenu } from "./SlashMenu";
import { SourceMode } from "./SourceMode";
import { StatusBar, type EditorMode } from "./StatusBar";
import { countText, type TextCounts } from "./counts";
import { useAutosave } from "./use-autosave";
import {
  EMPTY_FORMAT_STATE,
  applyEditorFormatCommand,
  readEditorFormatState,
  type EditorFormatCommand,
  type EditorFormatState,
} from "./format-commands";

interface EditorPaneProps {
  meta: PageMeta;
  initialBody: string;
  onOutlineChange?: (headings: OutlineHeading[]) => void;
  onActiveHeadingChange?: (pos: number | null) => void;
  onFormatStateChange?: (state: EditorFormatState) => void;
}

export interface EditorPaneHandle {
  flush: () => Promise<boolean>;
  focus: () => void;
  insertMindmap: () => Promise<void>;
  insertDraw: () => Promise<void>;
  pickImage: () => void;
  applyFormat: (command: EditorFormatCommand) => void;
  revealMatch: (term: string) => boolean;
  scrollToHeading: (pos: number) => void;
}

function isImageFile(file: File): boolean {
  return assetExtension(file) !== null;
}

function clipboardImages(data: DataTransfer | null): File[] {
  if (!data) {
    return [];
  }
  const result: File[] = [];
  for (const item of Array.from(data.items)) {
    if (item.kind !== "file" || !item.type.startsWith("image/")) {
      continue;
    }
    const file = item.getAsFile();
    if (file && isImageFile(file)) {
      result.push(file);
    }
  }
  if (result.length > 0) {
    return result;
  }
  return Array.from(data.files).filter(isImageFile);
}

function dropImages(data: DataTransfer | null): File[] {
  if (!data) {
    return [];
  }
  return Array.from(data.files).filter(isImageFile);
}

export const EditorPane = forwardRef<EditorPaneHandle, EditorPaneProps>(
  function EditorPane(
    {
      meta,
      initialBody,
      onOutlineChange,
      onActiveHeadingChange,
      onFormatStateChange,
    },
    ref,
  ) {
    const mindmapRequestRef = useRef<MindmapOpenRequest | null>(null);
    const mindmapOpenRef = useRef(false);
    const mindmapInsertAtRef = useRef<number | null>(null);
    const drawRequestRef = useRef<DrawOpenRequest | null>(null);
    const drawOpenRef = useRef(false);
    const overlayFlushRef = useRef<(() => Promise<boolean>) | null>(null);
    const inkFlushRef = useRef<(() => Promise<boolean>) | null>(null);
    const [inkActive, setInkActive] = useState(false);
    const [mindmapRequest, setMindmapRequest] =
      useState<MindmapOpenRequest | null>(null);
    const [mindmapCreateOpen, setMindmapCreateOpen] = useState(false);
    const [mindmapDraftTitle, setMindmapDraftTitle] = useState("");
    const [mindmapDraftLayout, setMindmapDraftLayout] =
      useState<MindmapLayoutId>("side");
    const [mindmapDraftTheme, setMindmapDraftTheme] =
      useState<MindmapThemeId>("sujian");
    const [mindmapCreating, setMindmapCreating] = useState(false);
    const [drawRequest, setDrawRequest] = useState<DrawOpenRequest | null>(null);

    const openMindmap = useCallback((request: MindmapOpenRequest) => {
      mindmapRequestRef.current = request;
      mindmapOpenRef.current = true;
      setMindmapRequest(request);
    }, []);

    const openDraw = useCallback((request: DrawOpenRequest) => {
      drawRequestRef.current = request;
      drawOpenRef.current = true;
      setDrawRequest(request);
    }, []);

    const extensions = useMemo(
      () =>
        createEditorExtensions({
          onOpenMindmap: openMindmap,
          onOpenDraw: openDraw,
        }),
      [openDraw, openMindmap],
    );
    const codec = useMemo(
      () => createMarkdownCodec(getSchema(extensions)),
      [extensions],
    );
    const initialDoc = useMemo(() => {
      try {
        return codec.parse(initialBody);
      } catch {
        const paragraph = codec.schema.node("paragraph");
        return codec.schema.node("doc", null, [paragraph]);
      }
    }, [codec, initialBody]);

    const editorRef = useRef<Editor | null>(null);
    const rootRef = useRef<HTMLDivElement>(null);
    const fileInputRef = useRef<HTMLInputElement>(null);
    const readyRef = useRef(false);
    const suppressRef = useRef(false);
    const sourceModeRef = useRef(false);
    const previewRef = useRef(false);
    const sourceRef = useRef(initialBody);
    const countTimerRef = useRef<number | null>(null);
    const outlineTimerRef = useRef<number | null>(null);
    const highlightTimerRef = useRef<number | null>(null);
    const formatStateCallbackRef = useRef(onFormatStateChange);
    formatStateCallbackRef.current = onFormatStateChange;
    const formatSignatureRef = useRef("");

    const emitFormatState = useCallback(() => {
      const current = editorRef.current;
      const enabled =
        Boolean(current) && !sourceModeRef.current && !previewRef.current;
      const next = readEditorFormatState(current, enabled);
      const signature = [
        next.enabled,
        next.heading ?? "",
        next.bold,
        next.italic,
        next.strike,
        next.highlight,
        next.code,
        next.bulletList,
        next.orderedList,
        next.taskList,
        next.blockquote,
        next.codeBlock,
        next.inTable,
        next.tableAlign ?? "",
        next.tableBackground ?? "",
        next.canMergeCells,
        next.canSplitCell,
      ].join("|");
      if (signature === formatSignatureRef.current) {
        return;
      }
      formatSignatureRef.current = signature;
      formatStateCallbackRef.current?.(next);
    }, []);

    const [sourceMode, setSourceMode] = useState(false);
    const [preview, setPreview] = useState(false);
    const [counts, setCounts] = useState<TextCounts>(() =>
      countText(initialBody),
    );
    const [sourceLine, setSourceLine] = useState(1);
    const [outlineHeadings, setOutlineHeadings] = useState<OutlineHeading[]>([]);

    const getMarkdown = useCallback((): string => {
      if (sourceModeRef.current) {
        return sourceRef.current;
      }
      const current = editorRef.current;
      if (!current) {
        return initialBody;
      }
      return codec.serialize(current.state.doc);
    }, [codec, initialBody]);

    const save = useCallback(
      async (body: string): Promise<void> => {
        await storage.pageSave(meta.relPath, body);
        emitPageSaved(meta.relPath);
      },
      [meta.relPath],
    );

    const { state, savedAt, markDirty, flush } = useAutosave({
      getMarkdown,
      save,
    });

    const pageFlushRef = useRef(flush);
    pageFlushRef.current = flush;

    const flushAll = useCallback(async (): Promise<boolean> => {
      const ink = inkFlushRef.current;
      if (ink && !(await ink())) {
        return false;
      }
      const overlay = overlayFlushRef.current;
      if (overlay && !(await overlay())) {
        return false;
      }
      return flush();
    }, [flush]);

    const flushRef = useRef(flushAll);
    flushRef.current = flushAll;

    const registerOverlayFlush = useCallback(
      (next: (() => Promise<boolean>) | null) => {
        overlayFlushRef.current = next;
      },
      [],
    );

    const registerInkFlush = useCallback(
      (next: (() => Promise<boolean>) | null) => {
        inkFlushRef.current = next;
      },
      [],
    );

    const scheduleCounts = useCallback(() => {
      if (countTimerRef.current !== null) {
        return;
      }
      countTimerRef.current = window.setTimeout(() => {
        countTimerRef.current = null;
        const current = editorRef.current;
        const text = sourceModeRef.current
          ? sourceRef.current
          : current
            ? current.state.doc.textBetween(
                0,
                current.state.doc.content.size,
                "\n",
                "\ufffc",
              )
            : initialBody;
        setCounts(countText(text));
      }, 180);
    }, [initialBody]);

    const collectOutline = useCallback((current: Editor): OutlineHeading[] => {
      const headings: OutlineHeading[] = [];
      current.state.doc.descendants((node, pos) => {
        if (node.type.name !== "heading") {
          return true;
        }
        const level = Number(node.attrs.level);
        const text = node.textContent.trim();
        if (level >= 1 && level <= 4 && text.length > 0) {
          headings.push({ pos, level, text });
        }
        return true;
      });
      return headings;
    }, []);

    const scheduleOutline = useCallback(() => {
      if (outlineTimerRef.current !== null) {
        return;
      }
      outlineTimerRef.current = window.setTimeout(() => {
        outlineTimerRef.current = null;
        const current = editorRef.current;
        if (!current) {
          return;
        }
        const headings = collectOutline(current);
        setOutlineHeadings(headings);
        onOutlineChange?.(headings);
      }, 200);
    }, [collectOutline, onOutlineChange]);

    const convertMindmapToOutline = useCallback(
      async (data: MindElixirData, file: string): Promise<boolean> => {
        const current = editorRef.current;
        if (!current) {
          return false;
        }
        const location = findMindmapNode(current.state.doc, file);
        if (!location) {
          return false;
        }
        try {
          const outline = codec.parse(mindmapToMarkdown(data));
          const insertAt = location.pos + location.node.nodeSize;
          current.view.dispatch(
            current.state.tr.insert(insertAt, outline.content),
          );
          markDirty();
          scheduleCounts();
          return await pageFlushRef.current();
        } catch (error) {
          notifyError(t("editor.mindmap.outlineInsertFailed"), error);
          return false;
        }
      },
      [codec, markDirty, scheduleCounts],
    );

    const insertMindmap = useCallback(async (): Promise<void> => {
      const current = editorRef.current;
      if (!current) {
        return;
      }
      if (!current.isEditable) {
        notifyInfo(t("editor.mindmap.exitPreviewHint"));
        return;
      }
      mindmapInsertAtRef.current = current.state.selection.from;
      setMindmapDraftTitle(normalizeMindmapTitle(meta.title));
      setMindmapDraftLayout("side");
      setMindmapDraftTheme("sujian");
      setMindmapCreateOpen(true);
    }, [meta.title]);

    const confirmInsertMindmap = useCallback(async (): Promise<void> => {
      const current = editorRef.current;
      if (!current || mindmapCreating) {
        return;
      }
      const title = normalizeMindmapTitle(mindmapDraftTitle);
      const insertAt = mindmapInsertAtRef.current ?? current.state.selection.from;
      setMindmapCreating(true);
      try {
        const theme = createMindmapTheme(mindmapDraftTheme);
        const data = createMindmapData(title, {
          direction: layoutDirection(mindmapDraftLayout),
          theme,
        });
        const saved = await storage.mindmapSave(
          meta.id,
          "",
          data,
          title,
          null,
        );
        const node: JSONContent = {
          type: "mindmapBlock",
          attrs: {
            file: saved.file,
            title: saved.title,
            thumbnailSvg: null,
            mtimeMs: saved.mtimeMs,
            nodeCount: saved.nodeCount,
          },
        };
        if (!current.chain().focus().insertContentAt(insertAt, node).run()) {
          throw new Error("insert mindmap block failed");
        }
        scheduleCounts();
        setMindmapCreateOpen(false);
        mindmapInsertAtRef.current = null;
        const location = findMindmapNode(current.state.doc, saved.file);
        if (location) {
          openMindmap({
            editor: current,
            file: saved.file,
            title: saved.title,
            pos: location.pos,
          });
        }
      } catch (error) {
        notifyError(t("editor.mindmap.insertFailed"), error);
      } finally {
        setMindmapCreating(false);
      }
    }, [
      meta.id,
      mindmapCreating,
      mindmapDraftLayout,
      mindmapDraftTheme,
      mindmapDraftTitle,
      openMindmap,
      scheduleCounts,
    ]);

    const closeMindmapCreate = useCallback(() => {
      if (mindmapCreating) {
        return;
      }
      setMindmapCreateOpen(false);
      mindmapInsertAtRef.current = null;
    }, [mindmapCreating]);

    const pasteMindmap = useCallback(
      async (payload: SujianAssetPayload, insertAt: number): Promise<void> => {
        const current = editorRef.current;
        if (!current) {
          return;
        }
        try {
          const file = await storage.mindmapDuplicate(payload.file, meta.id);
          const info = await storage.mindmapLoad(file);
          const title = normalizeMindmapTitle(payload.title || info.title);
          const node: JSONContent = {
            type: "mindmapBlock",
            attrs: {
              file,
              title,
              extra: payload.extra,
              thumbnailSvg: info.thumbnailSvg,
              mtimeMs: info.mtimeMs,
              nodeCount: info.nodeCount,
            },
          };
          if (!current.chain().focus().insertContentAt(insertAt, node).run()) {
            throw new Error("insert pasted mindmap failed");
          }
          scheduleCounts();
        } catch (error) {
          notifyError(t("editor.mindmap.pasteFailed"), error);
        }
      },
      [meta.id, scheduleCounts],
    );

    const pasteMindmapRef = useRef(pasteMindmap);
    pasteMindmapRef.current = pasteMindmap;

    const insertDraw = useCallback(async (): Promise<void> => {
      const current = editorRef.current;
      if (!current) {
        return;
      }
      if (!current.isEditable) {
        notifyInfo(t("editor.draw.exitPreviewHint"));
        return;
      }
      const title = normalizeDrawTitle(meta.title);
      const insertAt = current.state.selection.from;
      try {
        const saved = await storage.drawSave(
          meta.id,
          "",
          createEmptyDrawScene(),
          title,
          null,
        );
        const node: JSONContent = {
          type: "drawBlock",
          attrs: {
            file: saved.file,
            title: saved.title,
            thumbnailSvg: null,
            mtimeMs: saved.mtimeMs,
            elementCount: saved.elementCount,
          },
        };
        if (!current.chain().focus().insertContentAt(insertAt, node).run()) {
          throw new Error("insert draw block failed");
        }
        scheduleCounts();
        const location = findDrawNode(current.state.doc, saved.file);
        if (location) {
          openDraw({
            editor: current,
            file: saved.file,
            title: saved.title,
            pos: location.pos,
            isNew: true,
          });
        }
      } catch (error) {
        notifyError(t("editor.draw.insertFailed"), error);
      }
    }, [meta.id, meta.title, openDraw, scheduleCounts]);

    const pasteDraw = useCallback(
      async (payload: SujianAssetPayload, insertAt: number): Promise<void> => {
        const current = editorRef.current;
        if (!current) {
          return;
        }
        try {
          const info = await storage.drawLoad(payload.file);
          const title = normalizeDrawTitle(payload.title || info.title);
          const saved = await storage.drawSave(
            meta.id,
            "",
            info.scene,
            title,
            info.thumbnailSvg,
          );
          const node: JSONContent = {
            type: "drawBlock",
            attrs: {
              file: saved.file,
              title: saved.title,
              extra: payload.extra,
              thumbnailSvg: info.thumbnailSvg,
              mtimeMs: saved.mtimeMs,
              elementCount: saved.elementCount,
            },
          };
          if (!current.chain().focus().insertContentAt(insertAt, node).run()) {
            throw new Error("insert pasted draw failed");
          }
          scheduleCounts();
        } catch (error) {
          notifyError(t("editor.draw.pasteFailed"), error);
        }
      },
      [meta.id, scheduleCounts],
    );

    const pasteDrawRef = useRef(pasteDraw);
    pasteDrawRef.current = pasteDraw;

    const closeMindmap = useCallback(() => {
      mindmapOpenRef.current = false;
      mindmapRequestRef.current = null;
      setMindmapRequest(null);
    }, []);

    const closeDraw = useCallback(() => {
      drawOpenRef.current = false;
      drawRequestRef.current = null;
      setDrawRequest(null);
    }, []);

    const handleMindmapClose = useCallback(
      (result: { file: string; title: string }) => {
        const current = editorRef.current;
        const request = mindmapRequestRef.current;
        if (current) {
          let pos = findMindmapNode(current.state.doc, result.file)?.pos ?? null;
          if (pos === null && request) {
            pos = request.pos;
          }
          if (pos !== null) {
            const updated = updateMindmapNode(current, pos, {
              file: result.file,
              title: result.title,
            });
            if (updated) {
              markDirty();
              scheduleCounts();
              void pageFlushRef.current();
            }
          }
          current.commands.focus();
        }
        closeMindmap();
      },
      [closeMindmap, markDirty, scheduleCounts],
    );

    const handleDrawClose = useCallback(
      (result: { file: string; title: string }) => {
        const current = editorRef.current;
        const request = drawRequestRef.current;
        if (current) {
          let pos = findDrawNode(current.state.doc, result.file)?.pos ?? null;
          if (pos === null && request) {
            pos = request.pos;
          }
          if (pos !== null) {
            const updated = updateDrawNode(current, pos, {
              file: result.file,
              title: result.title,
            });
            if (updated) {
              markDirty();
              scheduleCounts();
              void pageFlushRef.current();
            }
          }
          current.commands.focus();
        }
        closeDraw();
      },
      [closeDraw, markDirty, scheduleCounts],
    );

    useEffect(() => {
      return () => {
        if (countTimerRef.current !== null) {
          window.clearTimeout(countTimerRef.current);
        }
      };
    }, []);

    useEffect(() => {
      return () => {
        formatStateCallbackRef.current?.(EMPTY_FORMAT_STATE);
      };
    }, []);

    const insertImages = useCallback(
      async (files: File[], position: number | null): Promise<void> => {
        const current = editorRef.current;
        if (!current || files.length === 0) {
          return;
        }
        let insertAt = position;
        for (const file of files) {
          try {
            const src = await saveImageFile(file, meta.id);
            const node: JSONContent = {
              type: "image",
              attrs: {
                src,
                alt: imageAltFromFile(file),
                title: null,
                width: null,
              },
            };
            if (insertAt === null) {
              current.chain().focus().insertContent(node).run();
            } else {
              current.chain().focus().insertContentAt(insertAt, node).run();
              insertAt += 1;
            }
          } catch (error) {
            notifyError(t("editor.imageInsertFailed"), error);
          }
        }
        scheduleCounts();
      },
      [meta.id, scheduleCounts],
    );

    const insertImagesRef = useRef(insertImages);
    insertImagesRef.current = insertImages;

    const editor = useEditor({
      extensions,
      content: initialDoc.toJSON() as JSONContent,
      editorProps: {
        attributes: {
          class: "sujian-editor-content",
          spellcheck: "false",
          "aria-label": t("page.bodyPlaceholder"),
        },
        handlePaste: (_view, event) => {
          const files = clipboardImages(event.clipboardData);
          if (files.length > 0) {
            event.preventDefault();
            void insertImagesRef.current(files, null);
            return true;
          }
          const text = event.clipboardData?.getData("text/plain") ?? "";
          const current = editorRef.current;
          if (!current) {
            return false;
          }
          const mindmapPayload = parseMindmapFenceText(text);
          if (mindmapPayload) {
            event.preventDefault();
            void pasteMindmapRef.current(
              mindmapPayload,
              current.state.selection.from,
            );
            return true;
          }
          const drawPayload = parseDrawFenceText(text);
          if (drawPayload) {
            event.preventDefault();
            void pasteDrawRef.current(
              drawPayload,
              current.state.selection.from,
            );
            return true;
          }
          return false;
        },
        handleDrop: (_view, event) => {
          const files = dropImages(event.dataTransfer);
          if (files.length === 0) {
            return false;
          }
          event.preventDefault();
          const coords = editorRef.current?.view.posAtCoords({
            left: event.clientX,
            top: event.clientY,
          });
          void insertImagesRef.current(files, coords?.pos ?? null);
          return true;
        },
      },
      onCreate: ({ editor: created }) => {
        editorRef.current = created;
        readyRef.current = true;
        formatSignatureRef.current = "";
        emitFormatState();
        scheduleCounts();
        scheduleOutline();
      },
      onSelectionUpdate: () => {
        emitFormatState();
      },
      onUpdate: ({ editor: updated }) => {
        editorRef.current = updated;
        if (suppressRef.current || !readyRef.current) {
          return;
        }
        if (sourceModeRef.current) {
          return;
        }
        markDirty();
        scheduleCounts();
        scheduleOutline();
        emitFormatState();
      },
    }, [
      codec,
      emitFormatState,
      extensions,
      initialDoc,
      markDirty,
      scheduleCounts,
      scheduleOutline,
    ]);

    if (editor) {
      editorRef.current = editor;
    }

    useEffect(() => {
      return subscribeMindmapSaved((stats) => {
        const current = editorRef.current;
        if (!current) {
          return;
        }
        if (applyMindmapStats(current, stats)) {
          return;
        }
        const request = mindmapRequestRef.current;
        if (request && !request.file) {
          updateMindmapNode(current, request.pos, {
            file: stats.file,
            title: stats.title,
            thumbnailSvg: stats.thumbnailSvg,
            mtimeMs: stats.mtimeMs,
            nodeCount: stats.nodeCount,
          });
        }
      });
    }, []);

    useEffect(() => {
      const onCopy = (event: ClipboardEvent) => {
        const current = editorRef.current;
        if (!current) {
          return;
        }
        const selection = current.state.selection;
        if (!(selection instanceof NodeSelection)) {
          return;
        }
        const nodeType = selection.node.type.name;
        if (nodeType !== "mindmapBlock" && nodeType !== "drawBlock") {
          return;
        }
        const file =
          typeof selection.node.attrs.file === "string"
            ? selection.node.attrs.file
            : "";
        if (!file || !event.clipboardData) {
          return;
        }
        const title =
          typeof selection.node.attrs.title === "string"
            ? selection.node.attrs.title
            : "";
        const extra = sujianExtra(selection.node.attrs.extra);
        event.clipboardData.setData(
          "text/plain",
          nodeType === "drawBlock"
            ? buildDrawFence(file, title, extra)
            : buildMindmapFence(file, title, extra),
        );
        event.preventDefault();
      };
      document.addEventListener("copy", onCopy, true);
      return () => document.removeEventListener("copy", onCopy, true);
    }, []);

    useEffect(() => {
      if (!editor) {
        return;
      }
      editor.setEditable(!sourceMode && !preview && !inkActive);
      emitFormatState();
    }, [editor, emitFormatState, inkActive, preview, sourceMode]);

    const leaveSource = useCallback((): boolean => {
      const current = editorRef.current;
      if (!current) {
        return false;
      }
      try {
        const nextDoc = codec.parse(sourceRef.current);
        suppressRef.current = true;
        current.commands.setContent(
          nextDoc.toJSON() as JSONContent,
          false,
        );
        suppressRef.current = false;
        sourceModeRef.current = false;
        setSourceMode(false);
        setSourceLine(1);
        scheduleCounts();
        scheduleOutline();
        return true;
      } catch (error) {
        suppressRef.current = false;
        notifyError(t("editor.sourceInvalid"), error);
        return false;
      }
    }, [codec, scheduleCounts]);

    const toggleSource = useCallback(() => {
      if (mindmapOpenRef.current || drawOpenRef.current) {
        return;
      }
      const current = editorRef.current;
      if (!current) {
        return;
      }
      if (sourceModeRef.current) {
        leaveSource();
        return;
      }
      sourceRef.current = codec.serialize(current.state.doc);
      sourceModeRef.current = true;
      previewRef.current = false;
      setInkActive(false);
      setSourceMode(true);
      setPreview(false);
      setSourceLine(1);
    }, [codec, leaveSource]);

    const togglePreview = useCallback(() => {
      if (mindmapOpenRef.current || drawOpenRef.current) {
        return;
      }
      if (sourceModeRef.current && !leaveSource()) {
        return;
      }
      const next = !previewRef.current;
      previewRef.current = next;
      setPreview(next);
      if (next) {
        setInkActive(false);
        void flushAll();
      }
    }, [flushAll, leaveSource]);

    const applyFormat = useCallback(
      (command: EditorFormatCommand) => {
        const current = editorRef.current;
        if (
          !current ||
          !current.isEditable ||
          sourceModeRef.current ||
          previewRef.current
        ) {
          return;
        }
        applyEditorFormatCommand(current, command);
        emitFormatState();
      },
      [emitFormatState],
    );

    const onPickImage = useCallback(() => {
      fileInputRef.current?.click();
    }, []);

    const handleFileInput = useCallback(
      (files: FileList | null) => {
        const selected = Array.from(files ?? []).filter(isImageFile);
        if (selected.length > 0) {
          void insertImages(selected, null);
        }
      },
      [insertImages],
    );

    const handleRootBlur = useCallback(
      (event: FocusEvent<HTMLDivElement>) => {
        const next = event.relatedTarget;
        if (
          (mindmapOpenRef.current || drawOpenRef.current) &&
          next instanceof Element &&
          (next.closest(".sujian-mindmap-overlay") ||
            next.closest(".sujian-draw-overlay"))
        ) {
          return;
        }
        if (next instanceof Node && event.currentTarget.contains(next)) {
          return;
        }
        void flushAll();
      },
      [flushAll],
    );

    useEffect(() => {
      const handler = (event: KeyboardEvent) => {
        if (event.defaultPrevented || event.isComposing) {
          return;
        }
        if (!(event.ctrlKey || event.metaKey) || event.altKey) {
          return;
        }
        const key = event.key.toLowerCase();
        if (!event.shiftKey && key === "s") {
          event.preventDefault();
          void flushRef.current();
          return;
        }
        if (!event.shiftKey && key === "e") {
          event.preventDefault();
          togglePreview();
          return;
        }
        if (!event.shiftKey && key === "/") {
          if (
            !(event.target instanceof Node) ||
            !rootRef.current?.contains(event.target)
          ) {
            return;
          }
          const target = event.target;
          if (
            sourceModeRef.current &&
            target instanceof HTMLElement &&
            target.closest(".sujian-source")
          ) {
            return;
          }
          event.preventDefault();
          toggleSource();
        }
      };
      window.addEventListener("keydown", handler, true);
      return () => window.removeEventListener("keydown", handler, true);
    }, [togglePreview, toggleSource]);

    const revealMatch = useCallback((term: string): boolean => {
      const current = editorRef.current;
      if (!current) {
        return false;
      }
      const range = findSearchRange(current.state.doc, term);
      if (!range) {
        return false;
      }
      applySearchHighlight(current, range);
      if (highlightTimerRef.current !== null) {
        window.clearTimeout(highlightTimerRef.current);
      }
      highlightTimerRef.current = window.setTimeout(() => {
        highlightTimerRef.current = null;
        const active = editorRef.current;
        if (active) {
          clearSearchHighlight(active);
        }
      }, 2000);
      const position = current.view.domAtPos(range.from);
      const target =
        position.node instanceof HTMLElement
          ? position.node
          : position.node.parentElement;
      target?.scrollIntoView({ behavior: "smooth", block: "center" });
      return true;
    }, []);

    const scrollToHeading = useCallback((pos: number) => {
      const current = editorRef.current;
      if (!current) {
        return;
      }
      const dom = current.view.nodeDOM(pos);
      if (dom instanceof HTMLElement) {
        dom.scrollIntoView({ behavior: "smooth", block: "start" });
        return;
      }
      const container = rootRef.current?.closest("main");
      if (!container) {
        return;
      }
      const coords = current.view.coordsAtPos(pos);
      container.scrollTo({
        top:
          container.scrollTop +
          coords.top -
          container.getBoundingClientRect().top -
          20,
        behavior: "smooth",
      });
    }, []);

    useEffect(() => {
      if (sourceMode || preview) {
        onActiveHeadingChange?.(null);
        return;
      }
      const current = editorRef.current;
      if (!current || outlineHeadings.length === 0) {
        onActiveHeadingChange?.(null);
        return;
      }
      const container = rootRef.current?.closest("main") ?? null;
      let frame: number | null = null;
      const update = () => {
        const threshold =
          (container?.getBoundingClientRect().top ?? 0) + 96;
        let active: number | null = null;
        for (const heading of outlineHeadings) {
          const dom = current.view.nodeDOM(heading.pos);
          if (
            dom instanceof HTMLElement &&
            dom.getBoundingClientRect().top <= threshold
          ) {
            active = heading.pos;
          }
        }
        onActiveHeadingChange?.(active ?? outlineHeadings[0]?.pos ?? null);
      };
      const schedule = () => {
        if (frame !== null) {
          return;
        }
        frame = window.requestAnimationFrame(() => {
          frame = null;
          update();
        });
      };
      const observer = new IntersectionObserver(schedule, {
        root: container,
        rootMargin: "-8px 0px -70% 0px",
        threshold: [0, 1],
      });
      for (const heading of outlineHeadings) {
        const dom = current.view.nodeDOM(heading.pos);
        if (dom instanceof HTMLElement) {
          observer.observe(dom);
        }
      }
      schedule();
      return () => {
        if (frame !== null) {
          window.cancelAnimationFrame(frame);
        }
        observer.disconnect();
      };
    }, [onActiveHeadingChange, outlineHeadings, preview, sourceMode]);

    useEffect(() => {
      return () => {
        if (outlineTimerRef.current !== null) {
          window.clearTimeout(outlineTimerRef.current);
        }
        if (highlightTimerRef.current !== null) {
          window.clearTimeout(highlightTimerRef.current);
        }
      };
    }, []);

    useImperativeHandle(
      ref,
      () => ({
        flush: flushAll,
        focus: () => {
          editorRef.current?.commands.focus();
        },
        insertMindmap,
        insertDraw,
        pickImage: onPickImage,
        applyFormat,
        revealMatch,
        scrollToHeading,
      }),
      [
        applyFormat,
        flushAll,
        insertDraw,
        insertMindmap,
        onPickImage,
        revealMatch,
        scrollToHeading,
      ],
    );

    const mode: EditorMode = sourceMode
      ? "source"
      : preview
        ? "preview"
        : "edit";

    return (
      <div
        ref={rootRef}
        onBlur={handleRootBlur}
        className="flex min-h-0 flex-1 flex-col"
      >
        <div
          className={
            sourceMode
              ? "hidden"
              : "sujian-editor mx-auto w-full px-0 py-7"
          }
        >
          {editor ? (
            <EditorContent editor={editor} />
          ) : (
            <p className="text-sm text-tertiary">{t("page.loading")}</p>
          )}
        </div>

        <InkLayer
          pageId={meta.id}
          visible={!sourceMode}
          interactive={!sourceMode && !preview}
          active={inkActive && !sourceMode && !preview}
          onActiveChange={setInkActive}
          onDirty={markDirty}
          onRegisterFlush={registerInkFlush}
        />

        <div
          className={
            sourceMode
              ? "sujian-source-wrap sujian-page mx-auto w-full px-0 py-6"
              : "hidden"
          }
        >
          {sourceMode ? (
            <SourceMode
              value={sourceRef.current}
              onChange={(value) => {
                sourceRef.current = value;
                markDirty();
                scheduleCounts();
              }}
              onCursorLine={setSourceLine}
              onExit={toggleSource}
            />
          ) : null}
        </div>

        {editor ? <BubbleMenuBar editor={editor} /> : null}
        {editor ? (
          <SlashMenu
            editor={editor}
            onPickImage={onPickImage}
            onInsertMindmap={insertMindmap}
            onInsertDraw={insertDraw}
            enabled={!sourceMode && !preview}
          />
        ) : null}

        <StatusBar
          state={state}
          savedAt={savedAt}
          counts={counts}
          mode={mode}
          sourceLine={sourceLine}
          onRetry={() => {
            void flushAll();
          }}
          onSave={() => {
            void flushAll();
          }}
          onToggleSource={toggleSource}
          onTogglePreview={togglePreview}
        />

        <input
          ref={fileInputRef}
          type="file"
          accept="image/png,image/jpeg,image/gif,image/webp"
          multiple
          className="hidden"
          onChange={(event) => {
            handleFileInput(event.currentTarget.files);
            event.currentTarget.value = "";
          }}
        />

        <MindmapCreateDialog
          open={mindmapCreateOpen}
          title={mindmapDraftTitle}
          layout={mindmapDraftLayout}
          themeId={mindmapDraftTheme}
          busy={mindmapCreating}
          onTitleChange={setMindmapDraftTitle}
          onLayoutChange={setMindmapDraftLayout}
          onThemeChange={setMindmapDraftTheme}
          onConfirm={() => void confirmInsertMindmap()}
          onCancel={closeMindmapCreate}
        />

        {mindmapRequest ? (
          <MindmapEditor
            request={mindmapRequest}
            pageId={meta.id}
            pageTitle={meta.title}
            onClose={handleMindmapClose}
            onConvertOutline={convertMindmapToOutline}
            onRegisterFlush={registerOverlayFlush}
          />
        ) : null}

        {drawRequest ? (
          <DrawEditor
            request={drawRequest}
            pageId={meta.id}
            pageTitle={meta.title}
            onClose={handleDrawClose}
            onRegisterFlush={registerOverlayFlush}
          />
        ) : null}
      </div>
    );
  },
);
