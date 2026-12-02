import {
  AlertCircle,
  Check,
  CircleDot,
  Code2,
  Eye,
  Loader2,
  Pencil,
  Save,
} from "lucide-react";
import { t } from "../../locales/zh-CN";
import { cn } from "../../lib/format";
import type { TextCounts } from "./counts";
import type { SaveState } from "./use-autosave";

export type EditorMode = "edit" | "source" | "preview";

interface StatusBarProps {
  state: SaveState;
  savedAt: Date | null;
  counts: TextCounts;
  mode: EditorMode;
  sourceLine: number;
  onRetry: () => void;
  onSave: () => void;
  onToggleSource: () => void;
  onTogglePreview: () => void;
}

const NUMBER_FORMAT = new Intl.NumberFormat("zh-CN");

function stateLabel(state: SaveState): string {
  if (state === "saving") {
    return t("editor.saving");
  }
  if (state === "dirty") {
    return t("editor.dirty");
  }
  if (state === "error") {
    return t("editor.saveError");
  }
  return t("editor.saved");
}

function StateIcon({ state }: { state: SaveState }) {
  if (state === "saving") {
    return <Loader2 size={16} className="animate-spin" aria-hidden="true" />;
  }
  if (state === "dirty") {
    return <CircleDot size={16} aria-hidden="true" />;
  }
  if (state === "error") {
    return <AlertCircle size={16} aria-hidden="true" />;
  }
  return <Check size={16} aria-hidden="true" />;
}

export function StatusBar({
  state,
  savedAt,
  counts,
  mode,
  sourceLine,
  onRetry,
  onSave,
  onToggleSource,
  onTogglePreview,
}: StatusBarProps) {
  const savedTitle =
    state === "saved" && savedAt
      ? t("editor.saved") + " " + savedAt.toLocaleTimeString("zh-CN")
      : undefined;

  return (
    <div className="status-bar sticky bottom-0 z-10 flex shrink-0 flex-wrap items-center gap-x-4 gap-y-1.5 border-t border-line bg-app px-1 py-2 text-[11px] text-tertiary">
      <div className="flex min-w-0 items-center gap-2">
        <button
          type="button"
          onClick={state === "error" ? onRetry : undefined}
          title={state === "error" ? t("editor.retrySave") : savedTitle}
          aria-live="polite"
          className={cn(
            "flex items-center gap-1.5 rounded px-1 py-0.5 transition-colors",
            state === "error"
              ? "text-danger hover:bg-selected"
              : "cursor-default",
          )}
        >
          <StateIcon state={state} />
          <span>{stateLabel(state)}</span>
        </button>
        <span className="text-line" aria-hidden="true">
          |
        </span>
        <button
          type="button"
          onClick={onSave}
          title={t("editor.saveNow") + " (Ctrl+S)"}
          aria-label={t("editor.saveNow")}
          className="rounded p-0.5 transition-colors hover:bg-subtle hover:text-secondary"
        >
          <Save size={16} aria-hidden="true" />
        </button>
      </div>

      <div className="ml-auto flex flex-wrap items-center gap-3">
        <span title={t("editor.words")}>
          {t("editor.words")} {NUMBER_FORMAT.format(counts.words)}
        </span>
        <span title={t("editor.chars")}>
          {t("editor.chars")} {NUMBER_FORMAT.format(counts.chars)}
        </span>
        {mode === "source" ? (
          <span title={t("editor.lines")}>
            {t("editor.lines")} {NUMBER_FORMAT.format(sourceLine)}
          </span>
        ) : null}

        <span className="h-3 w-px bg-line" aria-hidden="true" />

        <button
          type="button"
          onClick={onToggleSource}
          title={t("editor.toggleSource") + " (Ctrl+/)"}
          aria-pressed={mode === "source"}
          className={cn(
            "flex items-center gap-1 rounded px-1 py-0.5 transition-colors hover:bg-subtle hover:text-secondary",
            mode === "source" ? "text-accent" : null,
          )}
        >
          <Code2 size={16} aria-hidden="true" />
          {t("editor.sourceMode")}
        </button>
        <button
          type="button"
          onClick={onTogglePreview}
          title={t("editor.togglePreview") + " (Ctrl+E)"}
          aria-pressed={mode === "preview"}
          className={cn(
            "flex items-center gap-1 rounded px-1 py-0.5 transition-colors hover:bg-subtle hover:text-secondary",
            mode === "preview" ? "text-accent" : null,
          )}
        >
          {mode === "preview" ? (
            <Pencil size={16} aria-hidden="true" />
          ) : (
            <Eye size={16} aria-hidden="true" />
          )}
          {mode === "preview"
            ? t("editor.exitPreview")
            : t("editor.previewMode")}
        </button>
      </div>
    </div>
  );
}
