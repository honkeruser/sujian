import {
  ArrowLeftRight,
  MoveLeft,
  MoveRight,
  type LucideIcon,
} from "lucide-react";

import { Dialog } from "../../components/Dialog";
import { cn } from "../../lib/format";
import { t, type MessageKey } from "../../locales/zh-CN";
import {
  MINDMAP_LAYOUT_IDS,
  MINDMAP_THEME_IDS,
  createMindmapTheme,
  type MindmapLayoutId,
  type MindmapThemeId,
} from "./mindmap-themes";

const LAYOUT_ICONS: Record<MindmapLayoutId, LucideIcon> = {
  side: ArrowLeftRight,
  right: MoveRight,
  left: MoveLeft,
};

interface MindmapCreateDialogProps {
  open: boolean;
  title: string;
  layout: MindmapLayoutId;
  themeId: MindmapThemeId;
  busy: boolean;
  onTitleChange: (title: string) => void;
  onLayoutChange: (layout: MindmapLayoutId) => void;
  onThemeChange: (themeId: MindmapThemeId) => void;
  onConfirm: () => void;
  onCancel: () => void;
}

export function MindmapCreateDialog({
  open,
  title,
  layout,
  themeId,
  busy,
  onTitleChange,
  onLayoutChange,
  onThemeChange,
  onConfirm,
  onCancel,
}: MindmapCreateDialogProps) {
  return (
    <Dialog
      open={open}
      onClose={() => {
        if (!busy) {
          onCancel();
        }
      }}
      labelledBy="sujian-mindmap-create-title"
      className="max-w-xl p-6"
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (!busy) {
            onConfirm();
          }
        }}
      >
        <h2
          id="sujian-mindmap-create-title"
          className="text-base font-semibold text-primary"
        >
          {t("editor.mindmap.createTitle")}
        </h2>
        <p className="mt-1 text-sm leading-6 text-secondary">
          {t("editor.mindmap.createDesc")}
        </p>

        <label
          htmlFor="sujian-mindmap-create-name"
          className="mt-4 block text-xs font-medium text-secondary"
        >
          {t("editor.mindmap.fieldTitle")}
        </label>
        <input
          id="sujian-mindmap-create-name"
          value={title}
          maxLength={120}
          autoFocus
          disabled={busy}
          onChange={(event) => onTitleChange(event.currentTarget.value)}
          placeholder={t("editor.mindmap.untitled")}
          className="mt-1.5 w-full rounded-md border border-line bg-app px-3 py-2 text-sm text-primary outline-none transition-colors focus:border-accent"
        />

        <p className="mt-4 text-xs font-medium text-secondary">
          {t("editor.mindmap.layout")}
        </p>
        <div className="mt-1.5 grid grid-cols-3 gap-2">
          {MINDMAP_LAYOUT_IDS.map((id) => {
            const Icon = LAYOUT_ICONS[id];
            return (
              <button
                key={id}
                type="button"
                disabled={busy}
                onClick={() => onLayoutChange(id)}
                aria-pressed={layout === id}
                className={cn(
                  "flex flex-col items-start gap-1 rounded-lg border p-2.5 text-left transition-colors",
                  layout === id
                    ? "border-accent bg-subtle"
                    : "border-line hover:bg-subtle",
                )}
              >
                <span className="flex items-center gap-1.5 text-xs font-medium text-primary">
                  <Icon size={15} aria-hidden="true" />
                  {t(("editor.mindmap.layout." + id) as MessageKey)}
                </span>
                <span className="text-[11px] leading-4 text-tertiary">
                  {t(("editor.mindmap.layoutDesc." + id) as MessageKey)}
                </span>
              </button>
            );
          })}
        </div>

        <p className="mt-4 text-xs font-medium text-secondary">
          {t("editor.mindmap.theme")}
        </p>
        <div className="mt-1.5 grid grid-cols-2 gap-2 sm:grid-cols-4">
          {MINDMAP_THEME_IDS.map((id) => {
            const theme = createMindmapTheme(id);
            return (
              <button
                key={id}
                type="button"
                disabled={busy}
                onClick={() => onThemeChange(id)}
                aria-pressed={themeId === id}
                title={t(("editor.mindmap.theme." + id) as MessageKey)}
                className={cn(
                  "flex items-center gap-2 rounded-lg border p-2 text-left transition-colors",
                  themeId === id
                    ? "border-accent bg-subtle"
                    : "border-line hover:bg-subtle",
                )}
              >
                <span className="flex shrink-0 -space-x-1" aria-hidden="true">
                  {theme.palette.slice(0, 4).map((color, index) => (
                    <span
                      key={index}
                      className="h-3.5 w-3.5 rounded-full border border-white/80"
                      style={{ backgroundColor: color }}
                    />
                  ))}
                </span>
                <span className="truncate text-xs text-secondary">
                  {t(("editor.mindmap.theme." + id) as MessageKey)}
                </span>
              </button>
            );
          })}
        </div>

        <div className="mt-6 flex justify-end gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            className="rounded-md border border-line px-3 py-1.5 text-xs text-secondary hover:bg-subtle disabled:cursor-not-allowed disabled:opacity-50"
          >
            {t("common.cancel")}
          </button>
          <button
            type="submit"
            disabled={busy}
            className="rounded-md bg-accent px-3 py-1.5 text-xs font-medium text-on-accent hover:bg-accent-strong disabled:cursor-not-allowed disabled:opacity-60"
          >
            {busy
              ? t("editor.mindmap.creating")
              : t("editor.mindmap.createConfirm")}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
