import { useEffect, useRef, useState } from "react";
import type { PageContent, PageNode } from "../../lib/storage";
import { formatTimestamp } from "../../lib/format";
import * as storage from "../../lib/storage";
import { t } from "../../locales/zh-CN";
import { notifyError } from "../../stores/toast-store";
import { EditorPane, type EditorPaneHandle } from "../editor/EditorPane";
import { PdfReader } from "../pdf/PdfReader";
import type { PdfLeaderLines } from "../pdf/pdf-preferences";
import type {
  EditorFormatCommand,
  EditorFormatState,
} from "../editor/format-commands";
import type { OutlineHeading } from "../outline/outline-model";
import type { RevealRequest } from "../search/search-types";

interface PageViewProps {
  page: PageNode | null;
  focusToken: number;
  reloadToken: number;
  registerFlush?: (flush: (() => Promise<boolean>) | null) => void;
  registerInsertMindmap?: (insert: (() => Promise<void>) | null) => void;
  registerInsertDraw?: (insert: (() => Promise<void>) | null) => void;
  registerPickImage?: (pick: (() => void) | null) => void;
  registerFormat?: (
    apply: ((command: EditorFormatCommand) => void) | null,
  ) => void;
  registerOutlineJump?: (
    jump: ((pos: number) => void) | null,
  ) => void;
  revealRequest?: RevealRequest | null;
  onOutlineChange?: (headings: OutlineHeading[]) => void;
  onActiveHeadingChange?: (pos: number | null) => void;
  onFormatStateChange?: (state: EditorFormatState) => void;
  onRename: (relPath: string, title: string) => Promise<boolean>;
  pdfSidebarMode: "docked" | "overlay";
  pdfSidebarOpen: boolean;
  onTogglePdfSidebar: () => void;
  onClosePdfSidebar: () => void;
  annotationFocus: boolean;
  onAnnotationFocusChange: (value: boolean) => void;
  autoFocusStrokes: boolean;
  onAutoFocusStrokesChange: (value: boolean) => void;
  manualLayout: boolean;
  onManualLayoutChange: (value: boolean) => void;
  inlineNumbers: boolean;
  onInlineNumbersChange: (value: boolean) => void;
  pageNumbers: boolean;
  onPageNumbersChange: (value: boolean) => void;
  leaderLines: PdfLeaderLines;
  onLeaderLinesChange: (value: PdfLeaderLines) => void;
}

export function PageView({
  page,
  focusToken,
  reloadToken,
  registerFlush,
  registerInsertMindmap,
  registerInsertDraw,
  registerPickImage,
  registerFormat,
  registerOutlineJump,
  revealRequest,
  onOutlineChange,
  onActiveHeadingChange,
  onFormatStateChange,
  onRename,
  pdfSidebarMode,
  pdfSidebarOpen,
  onTogglePdfSidebar,
  onClosePdfSidebar,
  annotationFocus,
  onAnnotationFocusChange,
  autoFocusStrokes,
  onAutoFocusStrokesChange,
  manualLayout,
  onManualLayoutChange,
  inlineNumbers,
  onInlineNumbersChange,
  pageNumbers,
  onPageNumbersChange,
  leaderLines,
  onLeaderLinesChange,
}: PageViewProps) {
  const titleRef = useRef<HTMLInputElement>(null);
  const editorRef = useRef<EditorPaneHandle>(null);
  const cancelRef = useRef(false);
  const handledFocusToken = useRef(0);
  const handledRevealNonce = useRef(0);
  const [draft, setDraft] = useState(page?.title ?? "");
  const [content, setContent] = useState<PageContent | null>(null);
  const [loading, setLoading] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [titleFlash, setTitleFlash] = useState(false);

  const readyContent =
    content && page && content.meta.relPath === page.relPath ? content : null;

  useEffect(() => {
    if (!registerFlush) {
      return;
    }
    if (readyContent?.pdf) {
      return;
    }
    registerFlush(() => editorRef.current?.flush() ?? Promise.resolve(true));
    return () => registerFlush(null);
  }, [registerFlush, readyContent?.pdf]);

  useEffect(() => {
    if (!registerInsertMindmap) {
      return;
    }
    registerInsertMindmap(
      () => editorRef.current?.insertMindmap() ?? Promise.resolve(),
    );
    return () => registerInsertMindmap(null);
  }, [registerInsertMindmap]);

  useEffect(() => {
    if (!registerInsertDraw) {
      return;
    }
    registerInsertDraw(
      () => editorRef.current?.insertDraw() ?? Promise.resolve(),
    );
    return () => registerInsertDraw(null);
  }, [registerInsertDraw]);

  useEffect(() => {
    if (!registerPickImage) {
      return;
    }
    registerPickImage(() => {
      editorRef.current?.pickImage();
    });
    return () => registerPickImage(null);
  }, [registerPickImage]);

  useEffect(() => {
    if (!registerOutlineJump) {
      return;
    }
    registerOutlineJump((pos) => {
      editorRef.current?.scrollToHeading(pos);
    });
    return () => registerOutlineJump(null);
  }, [registerOutlineJump]);

  useEffect(() => {
    if (!registerFormat) {
      return;
    }
    registerFormat((command) => {
      editorRef.current?.applyFormat(command);
    });
    return () => registerFormat(null);
  }, [registerFormat]);

  useEffect(() => {
    setDraft(page?.title ?? "");
    setTitleFlash(false);
  }, [page?.relPath, page?.title]);

  useEffect(() => {
    if (
      !page ||
      focusToken === 0 ||
      focusToken === handledFocusToken.current
    ) {
      return;
    }
    handledFocusToken.current = focusToken;
    const input = titleRef.current;
    if (!input) {
      return;
    }
    input.focus();
    let timer = 0;
    const selectAll = () => {
      input.focus();
      input.setSelectionRange(0, input.value.length);
    };
    const frame = window.requestAnimationFrame(() => {
      selectAll();
      timer = window.setTimeout(selectAll, 0);
    });
    return () => {
      window.cancelAnimationFrame(frame);
      window.clearTimeout(timer);
    };
  }, [focusToken, page?.relPath]);

  useEffect(() => {
    if (!page) {
      setContent(null);
      return;
    }
    let cancelled = false;
    setLoading(true);
    storage
      .pageRead(page.relPath)
      .then((next) => {
        if (!cancelled) {
          setContent(next);
        }
      })
      .catch((error) => {
        if (!cancelled) {
          setContent(null);
          notifyError(t("page.loading"), error);
        }
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [page?.relPath, reloadToken]);

  useEffect(() => {
    if (
      !page ||
      !readyContent ||
      !revealRequest ||
      revealRequest.relPath !== page.relPath ||
      revealRequest.nonce === handledRevealNonce.current
    ) {
      return;
    }
    handledRevealNonce.current = revealRequest.nonce;
    let cancelled = false;
    let timer = 0;
    let flashTimer = 0;
    const attempt = (remaining: number) => {
      if (cancelled) {
        return;
      }
      const found =
        editorRef.current?.revealMatch(revealRequest.term) ?? false;
      if (found) {
        return;
      }
      if (remaining > 0) {
        timer = window.setTimeout(() => attempt(remaining - 1), 60);
        return;
      }
      const container = titleRef.current?.closest("main");
      container?.scrollTo({ top: 0, behavior: "smooth" });
      setTitleFlash(true);
      flashTimer = window.setTimeout(() => {
        if (!cancelled) {
          setTitleFlash(false);
        }
      }, 2000);
    };
    timer = window.setTimeout(() => attempt(3), 40);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      window.clearTimeout(flashTimer);
    };
  }, [page, readyContent, revealRequest]);

  if (!page) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-2 px-6 text-center">
        <p className="text-sm text-tertiary">{t("layout.noPage")}</p>
        <p className="text-xs text-tertiary">{t("layout.noPageHint")}</p>
      </div>
    );
  }

  if (readyContent?.pdf) {
    return (
      <PdfReader
        key={`${readyContent.meta.relPath}:${reloadToken}`}
        meta={readyContent.meta}
        pdfInfo={readyContent.pdf}
        registerFlush={registerFlush}
        sidebarMode={pdfSidebarMode}
        sidebarOpen={pdfSidebarOpen}
        onToggleSidebar={onTogglePdfSidebar}
        onCloseSidebar={onClosePdfSidebar}
        annotationFocus={annotationFocus}
        onAnnotationFocusChange={onAnnotationFocusChange}
        autoFocusStrokes={autoFocusStrokes}
        onAutoFocusStrokesChange={onAutoFocusStrokesChange}
        manualLayout={manualLayout}
        onManualLayoutChange={onManualLayoutChange}
        inlineNumbers={inlineNumbers}
        onInlineNumbersChange={onInlineNumbersChange}
        pageNumbers={pageNumbers}
        onPageNumbersChange={onPageNumbersChange}
        leaderLines={leaderLines}
        onLeaderLinesChange={onLeaderLinesChange}
      />
    );
  }

  return (
    <div className="sujian-page mx-auto flex min-h-full w-full flex-col px-6 py-8">
      <input
        ref={titleRef}
        value={draft}
        readOnly={renaming}
        onChange={(event) => setDraft(event.currentTarget.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            event.currentTarget.blur();
          } else if (event.key === "Escape") {
            event.preventDefault();
            cancelRef.current = true;
            setDraft(page.title);
            event.currentTarget.blur();
          }
        }}
        onBlur={() => {
          if (cancelRef.current) {
            cancelRef.current = false;
            return;
          }
          if (draft.trim() === page.title.trim()) {
            setDraft(page.title);
            return;
          }
          void (async () => {
            const saved = (await editorRef.current?.flush()) ?? true;
            if (!saved) {
              setDraft(page.title);
              return;
            }
            setRenaming(true);
            const ok = await onRename(page.relPath, draft);
            setRenaming(false);
            if (!ok) {
              setDraft(page.title);
            }
          })();
        }}
        aria-label={t("page.titleLabel")}
        title={t("page.titleHint")}
        placeholder={t("page.titlePlaceholder")}
        maxLength={120}
        spellCheck={false}
        className={
          "w-full rounded-md border-0 bg-transparent px-0 py-0 font-serif text-[30px] font-semibold leading-tight tracking-tight text-primary caret-accent placeholder:text-tertiary" +
          (titleFlash ? " sujian-title-hit" : "")
        }
      />

      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-tertiary">
        <span>
          {t("page.created")} {formatTimestamp(page.created)}
        </span>
        <span>
          {t("page.updated")} {formatTimestamp(page.updated)}
        </span>
      </div>

      <div className="mt-5 flex min-h-[420px] flex-1 flex-col">
        {loading && !readyContent ? (
          <p className="py-8 text-sm text-tertiary">{t("page.loading")}</p>
        ) : readyContent ? (
          <EditorPane
            key={`${readyContent.meta.relPath}:${reloadToken}`}
            ref={editorRef}
            meta={readyContent.meta}
            initialBody={readyContent.body}
            onOutlineChange={onOutlineChange}
            onActiveHeadingChange={onActiveHeadingChange}
            onFormatStateChange={onFormatStateChange}
          />
        ) : (
          <p className="py-8 text-sm text-tertiary">{t("page.emptyBody")}</p>
        )}
      </div>
    </div>
  );
}
