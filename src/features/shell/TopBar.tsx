import {
  ChevronRight,
  Focus,
  Minimize2,
  Network,
  PenTool,
} from "lucide-react";
import { MoreMenu } from "../../components/MoreMenu";
import { cn } from "../../lib/format";
import { t } from "../../locales/zh-CN";
import { FormatToolbar } from "../editor/FormatToolbar";
import type {
  EditorFormatCommand,
  EditorFormatState,
} from "../editor/format-commands";

interface TopBarProps {
  notebookName: string | null;
  sectionName: string | null;
  pageTitle: string | null;
  canInsertMindmap: boolean;
  onInsertMindmap: () => void;
  canInsertDraw: boolean;
  onInsertDraw: () => void;
  focusMode: boolean;
  onToggleFocus: () => void;
  inspectorOpen: boolean;
  onToggleInspector: () => void;
  onOpenSettings: () => void;
  formatState: EditorFormatState;
  onFormatCommand: (command: EditorFormatCommand) => void;
}

export function TopBar({
  notebookName,
  sectionName,
  pageTitle,
  canInsertMindmap,
  onInsertMindmap,
  canInsertDraw,
  onInsertDraw,
  focusMode,
  onToggleFocus,
  inspectorOpen,
  onToggleInspector,
  onOpenSettings,
  formatState,
  onFormatCommand,
}: TopBarProps) {
  const title = pageTitle?.trim() || t("page.untitled");
  const hasContext = Boolean(notebookName);

  return (
    <header className="flex h-12 shrink-0 items-center gap-4 border-b border-line bg-app px-4">
      <nav
        aria-label={t("nav.breadcrumb")}
        className="flex min-w-0 max-w-[30%] shrink items-center gap-1.5 text-[13px] text-secondary"
        className="flex min-w-0 flex-1 items-center gap-1.5 text-[13px] text-secondary"
      >
        {hasContext ? (
          <>
            <span className="min-w-0 truncate">{notebookName}</span>
            {sectionName ? (
              <>
                <ChevronRight
                  size={16}
                  className="shrink-0 text-tertiary"
                  aria-hidden="true"
                />
                <span className="min-w-0 truncate">{sectionName}</span>
              </>
            ) : null}
            {pageTitle ? (
              <>
                <ChevronRight
                  size={16}
                  className="shrink-0 text-tertiary"
                  aria-hidden="true"
                />
                <span
                  aria-current="page"
                  className="min-w-0 truncate font-medium text-primary"
                >
                  {title}
                </span>
              </>
            ) : null}
          </>
        ) : (
          <span className="font-medium text-primary">{t("app.name")}</span>
        )}
      </nav>

      <div className="flex min-w-0 flex-1 items-center">
        <FormatToolbar state={formatState} onCommand={onFormatCommand} />
      </div>

      <div className="flex shrink-0 items-center gap-1">
        <button
          type="button"
          onClick={onInsertMindmap}
          disabled={!canInsertMindmap}
          title={t("editor.mindmap.insert")}
          className="inline-flex h-8 items-center gap-1.5 rounded-md px-2.5 text-xs text-secondary hover:bg-subtle hover:text-primary disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent disabled:hover:text-secondary"
        >
          <Network size={16} aria-hidden="true" />
          <span>{t("editor.mindmap.insert")}</span>
        </button>

        <button
          type="button"
          onClick={onInsertDraw}
          disabled={!canInsertDraw}
          title={t("editor.draw.insert")}
          className="inline-flex h-8 items-center gap-1.5 rounded-md px-2.5 text-xs text-secondary hover:bg-subtle hover:text-primary disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:bg-transparent disabled:hover:text-secondary"
        >
          <PenTool size={16} aria-hidden="true" />
          <span>{t("editor.draw.insert")}</span>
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
          <span>{focusMode ? t("layout.exitFocus") : t("layout.focus")}</span>
        </button>

        <MoreMenu
          inspectorOpen={inspectorOpen}
          onToggleInspector={onToggleInspector}
          onOpenSettings={onOpenSettings}
        />
      </div>
    </header>
  );
}
