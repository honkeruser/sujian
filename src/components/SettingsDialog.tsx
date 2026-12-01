import { Check, X } from "lucide-react";
import type { ThemeMode } from "../app/theme";
import { cn } from "../lib/format";
import { t } from "../locales/zh-CN";
import { Dialog } from "./Dialog";

interface SettingsDialogProps {
  open: boolean;
  onClose: () => void;
  theme: ThemeMode;
  onThemeChange: (theme: ThemeMode) => void;
}

const THEME_OPTIONS: ReadonlyArray<{ value: ThemeMode; label: string }> = [
  { value: "system", label: t("settings.themeSystem") },
  { value: "light", label: t("settings.themeLight") },
  { value: "dark", label: t("settings.themeDark") },
];

export function SettingsDialog({
  open,
  onClose,
  theme,
  onThemeChange,
}: SettingsDialogProps) {
  return (
    <Dialog
      open={open}
      onClose={onClose}
      labelledBy="settings-title"
      className="max-w-[440px]"
    >
      <header className="flex items-center justify-between border-b border-line px-5 py-4">
        <h2 id="settings-title" className="text-sm font-semibold text-primary">
          {t("settings.title")}
        </h2>
        <button
          type="button"
          onClick={onClose}
          aria-label={t("common.close")}
          className="flex h-7 w-7 items-center justify-center rounded-md text-tertiary hover:bg-subtle hover:text-primary"
        >
          <X size={15} aria-hidden="true" />
        </button>
      </header>

      <div className="px-5 py-5">
        <section>
          <h3 className="text-xs font-medium text-secondary">
            {t("settings.appearance")}
          </h3>
          <div
            role="radiogroup"
            aria-label={t("settings.appearance")}
            className="mt-2 grid grid-cols-3 gap-2"
          >
            {THEME_OPTIONS.map((option, index) => {
              const active = option.value === theme;
              return (
                <button
                  key={option.value}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  autoFocus={index === 0}
                  onClick={() => onThemeChange(option.value)}
                  className={cn(
                    "flex h-9 items-center justify-center gap-1.5 rounded-lg border text-xs",
                    active
                      ? "border-accent bg-selected text-accent"
                      : "border-line text-secondary hover:bg-subtle hover:text-primary",
                  )}
                >
                  <span className="flex w-3.5 justify-center">
                    {active ? (
                      <Check size={12} aria-hidden="true" />
                    ) : null}
                  </span>
                  {option.label}
                </button>
              );
            })}
          </div>
        </section>

        <p className="mt-6 text-xs leading-6 text-tertiary">
          {t("settings.note")}
        </p>
      </div>

      <footer className="flex justify-end border-t border-line px-5 py-3">
        <button
          type="button"
          onClick={onClose}
          className="h-8 rounded-md bg-accent px-4 text-xs font-medium text-white hover:bg-[var(--accent-strong)]"
        >
          {t("common.close")}
        </button>
      </footer>
    </Dialog>
  );
}
