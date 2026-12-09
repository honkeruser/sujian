import {
  FileText,
  Focus,
  Grid3X3,
  Minimize2,
  MoveHorizontal,
  Network,
  PanelLeft,
  PenTool,
} from "lucide-react";
import type { PageWidth } from "../../app/page-width";
import { MoreMenu } from "../../components/MoreMenu";
import { cn } from "../../lib/format";
import { t } from "../../locales/zh-CN";
import { FormatToolbar } from "../editor/FormatToolbar";
import { InsertMenu } from "../editor/InsertMenu";
import type {
  EditorFormatCommand,
  EditorFormatState,
} from "../editor/format-commands";
import { NotebookSwitcher } from "./NotebookSwitcher";

interface TopBarProps {
  canInsert: boolean;
  onInsertImage: () => void;
  canInsertMindmap: boolean;
  onInsertMindmap: () => void;
  canInsertDraw: boolean;
  onInsertDraw: () => void;
  focusMode: boolean;
  isPdf: boolean;
  pageListOpen: boolean;
  onTogglePageList: () => void;
  onToggleFocus: () => void;
  pageWidth: PageWidth;
  onPageWidthChange: (value: PageWidth) => void;
  paperBackgroundOpen: boolean;
  onTogglePaperBackground: () => void;
  inspectorOpen: boolean;
  onToggleInspector: () => void;
  onOpenSearch: () => void;
  onOpenPalette: () => void;
  onOpenSettings: () => void;
  onOpenTrash: () => void;
  formatState: EditorFormatState;
  onFormatCommand: (command: EditorFormatCommand) => void;
}

export function TopBar({
  canInsert,
  onInsertImage,
  canInsertMindmap,
  onInsertMindmap,
  canInsertDraw,
  onInsertDraw,
  focusMode,
  isPdf,
  pageListOpen,
  onTogglePageList,
  onToggleFocus,
  pageWidth,
  onPageWidthChange,
  paperBackgroundOpen,
  onTogglePaperBackground,
  inspectorOpen,
  onToggleInspector,
  onOpenSearch,
  onOpenPalette,
  onOpenSettings,
  onOpenTrash,
  formatState,
  onFormatCommand,
}: TopBarProps) {
  return (
    <header className="sujian-topbar flex h-12 shrink-0 items-center gap-3 border-b border-line bg-chrome px-3">
      <div className="flex h-full min-w-0 max-w-[260px] shrink items-center max-[980px]:max-w-[170px]">
        <NotebookSwitcher />
      </div>

      <div className="h-5 w-px shrink-0 bg-line" aria-hidden="true" />

      <div className="flex min-w-0 flex-1 items-center gap-1">
        {isPdf ? null : (
          <>
            <InsertMenu
              disabled={!canInsert || !formatState.enabled}
              onInsertTable={(rows, cols) =>
                onFormatCommand({ type: "insertTable", rows, cols })
              }
              onInsertHighlightBlock={() =>
                onFormatCommand({ type: "insertHighlightBlock" })
              }
              onInsertImage={onInsertImage}
              onInsertMindmap={onInsertMindmap}
              onInsertDraw={onInsertDraw}
            />
            <span
              className="mx-0.5 h-5 w-px shrink-0 bg-line"
              aria-hidden="true"
            />
            <FormatToolbar
              className="sujian-format-toolbar"
              state={formatState}
              onCommand={onFormatCommand}
            />
          </>
        )}
      </div>

      <div className="flex shrink-0 items-center gap-1">
        {isPdf ? null : (
          <>
            <button
              type="button"
              onClick={onInsertMindmap}
              disabled={!canInsertMindmap}
              title={t("editor.mindmap.insert")}
              className="inline-flex h-8 items-center gap-1.5 rounded-md px-2.5 text-xs text-secondary hover:bg-subtle hover:text-primary disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent disabled:hover:text-secondary max-[980px]:px-2"
            >
              <Network size={16} aria-hidden="true" />
              <span className="max-[980px]:hidden">
                {t("editor.mindmap.insert")}
              </span>
            </button>

            <button
              type="button"
              onClick={onInsertDraw}
              disabled={!canInsertDraw}
              title={t("editor.draw.insert")}
              className="inline-flex h-8 items-center gap-1.5 rounded-md px-2.5 text-xs text-secondary hover:bg-subtle hover:text-primary disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent disabled:hover:text-secondary max-[980px]:px-2"
            >
              <PenTool size={16} aria-hidden="true" />
              <span className="max-[980px]:hidden">
                {t("editor.draw.insert")}
              </span>
            </button>
          </>
        )}

        <div
          role="group"
          aria-label={t("layout.pageWidth")}
          className="flex h-8 shrink-0 items-center gap-0.5 rounded-lg border border-line bg-surface-2 p-0.5 max-[1100px]:hidden"
        >
          <button
            type="button"
            aria-pressed={pageWidth === "standard"}
            aria-label={t("layout.standardWidth")}
            title={t("layout.standardWidthHint")}
            onClick={() => onPageWidthChange("standard")}
            className={cn(
              "inline-flex h-6 items-center gap-1.5 rounded-md px-2 text-xs transition-colors",
              pageWidth === "standard"
                ? "bg-surface text-primary shadow-[var(--shadow-sm)]"
                : "text-tertiary hover:text-primary",
            )}
          >
            <FileText size={14} aria-hidden="true" />
            <span className="hidden 2xl:inline">
              {t("layout.standardWidth")}
            </span>
          </button>
          <button
            type="button"
            aria-pressed={pageWidth === "wide"}
            aria-label={t("layout.wideWidth")}
            title={t("layout.wideWidthHint")}
            onClick={() => onPageWidthChange("wide")}
            className={cn(
              "inline-flex h-6 items-center gap-1.5 rounded-md px-2 text-xs transition-colors",
              pageWidth === "wide"
                ? "bg-surface text-primary shadow-[var(--shadow-sm)]"
                : "text-tertiary hover:text-primary",
            )}
          >
            <MoveHorizontal size={14} aria-hidden="true" />
            <span className="hidden 2xl:inline">{t("layout.wideWidth")}</span>
          </button>
        </div>

        <button
          type="button"
          aria-expanded={paperBackgroundOpen}
          aria-label={t("paper.title")}
          title={t("paper.title")}
          onClick={onTogglePaperBackground}
          className={cn(
            "inline-flex h-8 items-center gap-1.5 rounded-md px-2.5 text-xs",
            paperBackgroundOpen
              ? "bg-selected text-accent"
              : "text-secondary hover:bg-subtle hover:text-primary",
          )}
        >
          <Grid3X3 size={16} aria-hidden="true" />
          <span className="hidden 2xl:inline">{t("paper.title")}</span>
        </button>

        <button
          type="button"
          aria-pressed={focusMode}
          onClick={onToggleFocus}
          className={cn(
            "inline-flex h-8 items-center gap-1.5 rounded-md px-2.5 text-xs",
            focusMode
              ? "bg-selected text-accent"
              : "text-secondary hover:bg-subtle hover:text-primary",
          )}
        >
          {focusMode ? (
            <Minimize2 size={16} aria-hidden="true" />
          ) : (
            <Focus size={16} aria-hidden="true" />
          )}
          <span className="max-[900px]:hidden">
            {focusMode ? t("layout.exitFocus") : t("layout.focus")}
          </span>
        </button>

        <button
          type="button"
          aria-pressed={pageListOpen}
          aria-label={
            pageListOpen ? t("layout.hidePageList") : t("layout.showPageList")
          }
          title={
            pageListOpen ? t("layout.hidePageList") : t("layout.showPageList")
          }
          onClick={onTogglePageList}
          className={cn(
            "inline-flex h-8 w-8 items-center justify-center rounded-md",
            pageListOpen
              ? "bg-selected text-accent"
              : "text-secondary hover:bg-subtle hover:text-primary",
          )}
        >
          <PanelLeft size={16} aria-hidden="true" />
        </button>

        <MoreMenu
          inspectorOpen={inspectorOpen}
          onToggleInspector={onToggleInspector}
          pageListOpen={pageListOpen}
          onTogglePageList={onTogglePageList}
          onOpenSearch={onOpenSearch}
          onOpenPalette={onOpenPalette}
          onOpenTrash={onOpenTrash}
          onOpenSettings={onOpenSettings}
        />
      </div>
    </header>
  );
}
