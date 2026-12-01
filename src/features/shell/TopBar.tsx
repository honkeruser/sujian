import { ChevronRight, Focus, Minimize2 } from "lucide-react";
import type { ThemeMode } from "../../app/theme";
import { MoreMenu } from "../../components/MoreMenu";
import type { PageLocation } from "../../fixtures/mock-data";
import { cn } from "../../lib/format";
import { t } from "../../locales/zh-CN";

interface TopBarProps {
  location: PageLocation | null;
  focusMode: boolean;
  onToggleFocus: () => void;
  theme: ThemeMode;
  onThemeChange: (theme: ThemeMode) => void;
  inspectorOpen: boolean;
  onToggleInspector: () => void;
  onOpenSettings: () => void;
}

export function TopBar({
  location,
  focusMode,
  onToggleFocus,
  theme,
  onThemeChange,
  inspectorOpen,
  onToggleInspector,
  onOpenSettings,
}: TopBarProps) {
  const pageTitle = location?.page.title.trim() || t("page.untitled");

  return (
    <header className="flex h-12 shrink-0 items-center gap-4 border-b border-line bg-app px-4">
      <nav
        aria-label="面包屑"
        className="flex min-w-0 flex-1 items-center gap-1.5 text-[13px] text-secondary"
      >
        {location ? (
          <>
            <span className="min-w-0 truncate">{location.notebook.name}</span>
            <ChevronRight
              size={12}
              className="shrink-0 text-tertiary"
              aria-hidden="true"
            />
            <span className="min-w-0 truncate">{location.section.name}</span>
            <ChevronRight
              size={12}
              className="shrink-0 text-tertiary"
              aria-hidden="true"
            />
            <span
              aria-current="page"
              className="min-w-0 truncate font-medium text-primary"
            >
              {pageTitle}
            </span>
          </>
        ) : (
          <span className="font-medium text-primary">{t("app.name")}</span>
        )}
      </nav>

      <div className="flex shrink-0 items-center gap-1">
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
            <Minimize2 size={15} aria-hidden="true" />
          ) : (
            <Focus size={15} aria-hidden="true" />
          )}
          <span>{focusMode ? t("layout.exitFocus") : t("layout.focus")}</span>
        </button>

        <MoreMenu
          theme={theme}
          onThemeChange={onThemeChange}
          inspectorOpen={inspectorOpen}
          onToggleInspector={onToggleInspector}
          onOpenSettings={onOpenSettings}
        />
      </div>
    </header>
  );
}
