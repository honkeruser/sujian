import { Check, RotateCcw, X } from "lucide-react";
import {
  ACCENT_PRESETS,
  DEFAULT_APPEARANCE,
  FONT_OPTIONS,
  THEME_OPTIONS,
  currentAccent,
  type UiDensity,
} from "../app/appearance";
import { cn } from "../lib/format";
import type { WorkspaceInfo } from "../lib/ipc/types";
import { t } from "../locales/zh-CN";
import { useAppearanceStore } from "../stores/appearance-store";
import { Dialog } from "./Dialog";
import { AboutSettings } from "./settings/AboutSettings";
import { StorageSettings } from "./settings/StorageSettings";
import { WindowSettings } from "./settings/WindowSettings";

interface SettingsDialogProps {
  open: boolean;
  onClose: () => void;
  onWorkspaceRestored: (workspace: WorkspaceInfo) => void;
}

const DENSITY_OPTIONS: ReadonlyArray<{
  value: UiDensity;
  labelKey: "settings.densityCompact" | "settings.densityComfortable";
}> = [
  { value: "compact", labelKey: "settings.densityCompact" },
  { value: "comfortable", labelKey: "settings.densityComfortable" },
];

function SliderRow({
  id,
  label,
  value,
  display,
  min,
  max,
  step,
  onChange,
}: {
  id: string;
  label: string;
  value: number;
  display: string;
  min: number;
  max: number;
  step: number;
  onChange: (value: number) => void;
}) {
  return (
    <div className="settings-row">
      <div className="flex items-baseline justify-between gap-3">
        <label htmlFor={id} className="text-xs text-secondary">
          {label}
        </label>
        <span className="font-mono text-[11px] tabular-nums text-tertiary">
          {display}
        </span>
      </div>
      <input
        id={id}
        type="range"
        className="settings-range mt-2 w-full"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(event) => onChange(Number(event.target.value))}
      />
    </div>
  );
}

export function SettingsDialog({
  open,
  onClose,
  onWorkspaceRestored,
}: SettingsDialogProps) {
  const appearance = useAppearanceStore((state) => state.settings);
  const update = useAppearanceStore((state) => state.update);
  const replace = useAppearanceStore((state) => state.replace);
  const accent = appearance.accentColor || currentAccent();
  const customAccent = appearance.accentColor.length > 0;

  return (
    <Dialog
      open={open}
      onClose={onClose}
      labelledBy="settings-title"
      className="max-w-[560px]"
    >
      <header className="sticky top-0 z-10 flex items-center justify-between border-b border-line bg-surface px-5 py-4">
        <div>
          <h2 id="settings-title" className="text-sm font-semibold text-primary">
            {t("settings.title")}
          </h2>
          <p className="mt-0.5 text-[11px] text-tertiary">
            {t("settings.subtitle")}
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label={t("common.close")}
          className="flex h-8 w-8 items-center justify-center rounded-md text-tertiary hover:bg-subtle hover:text-primary active:translate-y-px"
        >
          <X size={16} aria-hidden="true" />
        </button>
      </header>

      <div className="space-y-6 px-5 py-5">
        <section aria-labelledby="settings-theme">
          <h3 id="settings-theme" className="settings-section-title">
            {t("settings.theme")}
          </h3>
          <div
            role="radiogroup"
            aria-labelledby="settings-theme"
            className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4"
          >
            {THEME_OPTIONS.map((option) => {
              const active = option.value === appearance.theme;
              return (
                <button
                  key={option.value}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => update({ theme: option.value })}
                  className={cn(
                    "settings-choice flex h-10 items-center justify-center gap-1.5 text-xs",
                    active ? "settings-choice-active" : "",
                  )}
                >
                  <span className="flex w-4 justify-center">
                    {active ? (
                      <Check size={16} strokeWidth={1.75} aria-hidden="true" />
                    ) : null}
                  </span>
                  {t(option.labelKey)}
                </button>
              );
            })}
          </div>
        </section>

        <section aria-labelledby="settings-accent">
          <div className="flex items-baseline justify-between gap-3">
            <h3 id="settings-accent" className="settings-section-title">
              {t("settings.accent")}
            </h3>
            <button
              type="button"
              onClick={() => update({ accentColor: "" })}
              disabled={!customAccent}
              className="inline-flex items-center gap-1 text-[11px] text-tertiary hover:text-primary disabled:cursor-not-allowed disabled:opacity-40"
            >
              <RotateCcw size={16} strokeWidth={1.75} aria-hidden="true" />
              {t("settings.accentReset")}
            </button>
          </div>
          <div className="mt-2.5 flex flex-wrap items-center gap-2.5">
            {ACCENT_PRESETS.map((preset) => {
              const active = accent === preset.value;
              return (
                <button
                  key={preset.value}
                  type="button"
                  title={preset.name}
                  aria-label={preset.name}
                  aria-pressed={active}
                  onClick={() => update({ accentColor: preset.value })}
                  className={cn(
                    "flex h-7 w-7 items-center justify-center rounded-full border transition-[transform,border-color] duration-150 ease-out hover:scale-105 active:translate-y-px",
                    active ? "border-text-2" : "border-transparent",
                  )}
                  style={{ backgroundColor: preset.value }}
                >
                  {active ? (
                    <Check
                      size={16}
                      strokeWidth={1.75}
                      aria-hidden="true"
                      className="text-on-accent"
                    />
                  ) : null}
                </button>
              );
            })}
            <label className="ml-1 inline-flex h-7 items-center gap-2 rounded-full border border-line px-2.5 text-[11px] text-secondary hover:border-border-strong">
              <input
                type="color"
                value={accent}
                onChange={(event) => update({ accentColor: event.target.value })}
                className="settings-color h-4 w-4 cursor-pointer border-0 bg-transparent p-0"
                aria-label={t("settings.accentCustom")}
              />
              {t("settings.accentCustom")}
            </label>
            <span className="font-mono text-[11px] text-tertiary">
              {accent.toUpperCase()}
            </span>
          </div>
        </section>

        <section aria-labelledby="settings-typography">
          <h3 id="settings-typography" className="settings-section-title">
            {t("settings.typography")}
          </h3>
          <div className="mt-2 space-y-3">
            <div className="settings-row">
              <label
                htmlFor="settings-font"
                className="text-xs text-secondary"
              >
                {t("settings.font")}
              </label>
              <select
                id="settings-font"
                value={appearance.readingFont}
                onChange={(event) =>
                  update({
                    readingFont: event.target
                      .value as typeof appearance.readingFont,
                  })
                }
                className="settings-select mt-1.5 w-full"
              >
                {FONT_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {t(option.labelKey)}
                  </option>
                ))}
              </select>
            </div>

            <SliderRow
              id="settings-font-size"
              label={t("settings.fontSize")}
              value={appearance.fontSize}
              display={appearance.fontSize + " px"}
              min={14}
              max={20}
              step={1}
              onChange={(value) => update({ fontSize: value })}
            />
            <SliderRow
              id="settings-line-width"
              label={t("settings.lineWidth")}
              value={appearance.lineWidth}
              display={appearance.lineWidth + " px"}
              min={640}
              max={900}
              step={20}
              onChange={(value) => update({ lineWidth: value })}
            />
            <SliderRow
              id="settings-line-height"
              label={t("settings.lineHeight")}
              value={appearance.lineHeight}
              display={appearance.lineHeight.toFixed(2)}
              min={1.4}
              max={2}
              step={0.05}
              onChange={(value) => update({ lineHeight: value })}
            />
            <SliderRow
              id="settings-radius"
              label={t("settings.radius")}
              value={appearance.radius}
              display={appearance.radius + " px"}
              min={0}
              max={16}
              step={1}
              onChange={(value) => update({ radius: value })}
            />
          </div>
        </section>

        <section aria-labelledby="settings-density">
          <h3 id="settings-density" className="settings-section-title">
            {t("settings.density")}
          </h3>
          <div
            role="radiogroup"
            aria-labelledby="settings-density"
            className="mt-2 grid grid-cols-2 gap-2"
          >
            {DENSITY_OPTIONS.map((option) => {
              const active = option.value === appearance.density;
              return (
                <button
                  key={option.value}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => update({ density: option.value })}
                  className={cn(
                    "settings-choice flex h-9 items-center justify-center gap-1.5 text-xs",
                    active ? "settings-choice-active" : "",
                  )}
                >
                  {active ? (
                    <Check size={16} strokeWidth={1.75} aria-hidden="true" />
                  ) : null}
                  {t(option.labelKey)}
                </button>
              );
            })}
          </div>
        </section>

        <WindowSettings />

        <StorageSettings onWorkspaceRestored={onWorkspaceRestored} />

        <AboutSettings />

        <section aria-labelledby="settings-preview">
          <h3 id="settings-preview" className="settings-section-title">
            {t("settings.preview")}
          </h3>
          <div className="settings-preview mt-2 rounded-lg border border-line bg-surface-2 px-4 py-3.5">
            <p className="settings-preview-title">
              {t("settings.previewTitle")}
            </p>
            <p className="settings-preview-body">
              {t("settings.previewBody")}
            </p>
            <blockquote className="settings-preview-quote">
              {t("settings.previewQuote")}
            </blockquote>
          </div>
        </section>
      </div>

      <footer className="sticky bottom-0 flex items-center justify-between gap-3 border-t border-line bg-surface px-5 py-3">
        <button
          type="button"
          onClick={() => replace(DEFAULT_APPEARANCE)}
          className="text-xs text-tertiary hover:text-primary"
        >
          {t("settings.reset")}
        </button>
        <button
          type="button"
          onClick={onClose}
          className="h-8 rounded-md bg-accent px-4 text-xs font-medium text-on-accent hover:bg-accent-strong active:translate-y-px"
        >
          {t("settings.done")}
        </button>
      </footer>
    </Dialog>
  );
}

