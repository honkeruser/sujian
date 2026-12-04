import { Focus, Minimize2, Network, PenTool } from "lucide-react";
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
  onToggleFocus: () => void;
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
  onToggleFocus,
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
    <header className="flex h-12 shrink-0 items-center gap-3 border-b border-line bg-chrome px-3">
      <div className="flex h-full min-w-0 max-w-[260px] shrink items-center">
        <NotebookSwitcher />
      </div>

      <div className="h-5 w-px shrink-0 bg-line" aria-hidden="true" />

      <div className="flex min-w-0 flex-1 items-center gap-1">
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
        <span className="mx-0.5 h-5 w-px shrink-0 bg-line" aria-hidden="true" />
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
          onOpenSearch={onOpenSearch}
          onOpenPalette={onOpenPalette}
          onOpenTrash={onOpenTrash}
          onOpenSettings={onOpenSettings}
        />
      </div>
    </header>
  );
}
