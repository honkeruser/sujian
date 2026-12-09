import { Check, Upload, X } from "lucide-react";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import {
  PAPER_PRESETS,
  PAPER_TINTS,
  paperPreset,
  type PaperBackground,
  type PaperPresetGroup,
  type PaperPresetId,
} from "../../app/paper-background";
import { cn } from "../../lib/format";
import * as storage from "../../lib/storage";
import { t } from "../../locales/zh-CN";
import { useAppearanceStore } from "../../stores/appearance-store";
import { notifyError } from "../../stores/toast-store";

type PaperFilter = "all" | PaperPresetGroup;

const GROUP_TABS: ReadonlyArray<{
  id: PaperFilter;
  labelKey:
    | "paper.groupAll"
    | "paper.groupLine"
    | "paper.groupTexture"
    | "paper.groupImage";
}> = [
  { id: "all", labelKey: "paper.groupAll" },
  { id: "line", labelKey: "paper.groupLine" },
  { id: "texture", labelKey: "paper.groupTexture" },
  { id: "image", labelKey: "paper.groupImage" },
];

const GAP_OPTIONS: ReadonlyArray<{
  value: number;
  labelKey: "paper.gapCompact" | "paper.gapStandard" | "paper.gapLoose";
}> = [
  { value: 0.8, labelKey: "paper.gapCompact" },
  { value: 1, labelKey: "paper.gapStandard" },
  { value: 1.3, labelKey: "paper.gapLoose" },
];

interface PaperBackgroundPanelProps {
  open: boolean;
  onClose: () => void;
  customImageUrl: string;
}

export function PaperBackgroundPanel({
  open,
  onClose,
  customImageUrl,
}: PaperBackgroundPanelProps) {
  const paper = useAppearanceStore((state) => state.settings.paper);
  const update = useAppearanceStore((state) => state.update);
  const replace = useAppearanceStore((state) => state.replace);
  const [filter, setFilter] = useState<PaperFilter>("all");
  const [busy, setBusy] = useState(false);
  const snapshotRef = useRef<PaperBackground>(paper);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const onCloseRef = useRef(onClose);
  const openRef = useRef(open);
  onCloseRef.current = onClose;
  openRef.current = open;

  useEffect(() => {
    if (!open) {
      return;
    }
    snapshotRef.current = useAppearanceStore.getState().settings.paper;
    setFilter("all");
    const timer = window.setTimeout(() => panelRef.current?.focus(), 30);
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      onCloseRef.current();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  if (!open) {
    return null;
  }

  const currentPreset = paperPreset(paper.preset);
  const canPattern = currentPreset.pattern;

  const setPaper = (patch: Partial<PaperBackground>) => {
    update({ paper: { ...paper, ...patch } });
  };

  const choosePreset = (id: PaperPresetId) => {
    if (id === "custom" && !customImageUrl) {
      fileRef.current?.click();
      return;
    }
    setPaper({ preset: id });
  };

  const handleFile = async (file: File | undefined) => {
    if (!file || busy) {
      return;
    }
    setBusy(true);
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const rawExtension = file.name.split(".").pop()?.toLowerCase() ?? "";
      const extension = ["png", "jpg", "jpeg", "webp", "gif"].includes(
        rawExtension,
      )
        ? rawExtension
        : "png";
      const relPath = await storage.imageSave(
        "paper-background",
        Array.from(bytes),
        extension,
      );
      if (!openRef.current) {
        return;
      }
      update({
        paper: {
          ...useAppearanceStore.getState().settings.paper,
          preset: "custom",
          image: relPath,
        },
      });
    } catch (error) {
      notifyError(t("paper.uploadFailed"), error);
    } finally {
      setBusy(false);
      if (fileRef.current) {
        fileRef.current.value = "";
      }
    }
  };

  const removeImage = () => {
    setPaper({
      image: "",
      preset: paper.preset === "custom" ? "none" : paper.preset,
    });
  };

  const handleCancel = () => {
    const current = useAppearanceStore.getState().settings;
    replace({ ...current, paper: snapshotRef.current });
    onClose();
  };

  const visibleGroups = GROUP_TABS.filter((tab) => tab.id !== "all");

  return (
    <>
      <button
        type="button"
        className="paper-panel-backdrop"
        aria-label={t("common.close")}
        onClick={onClose}
      />
      <aside
        ref={panelRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="false"
        aria-label={t("paper.title")}
        className="paper-panel"
      >
        <header className="paper-panel-head">
          <div className="min-w-0">
            <div className="paper-panel-title">
              {t("paper.title")}
              <span className="paper-panel-badge">
                {t(currentPreset.labelKey)}
              </span>
            </div>
            <p className="paper-panel-sub">{t("paper.subtitle")}</p>
          </div>
          <button
            type="button"
            className="paper-panel-close"
            aria-label={t("common.close")}
            title={t("common.close")}
            onClick={onClose}
          >
            <X size={15} aria-hidden="true" />
          </button>
        </header>

        <div className="paper-panel-tabs" role="tablist" aria-label={t("paper.title")}>
          {GROUP_TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={filter === tab.id}
              className="paper-panel-tab"
              onClick={() => setFilter(tab.id)}
            >
              {t(tab.labelKey)}
            </button>
          ))}
        </div>

        <div className="paper-panel-body">
          {visibleGroups.map((group) => {
            if (filter !== "all" && filter !== group.id) {
              return null;
            }
            const presets = PAPER_PRESETS.filter(
              (preset) => preset.group === group.id,
            );
            return (
              <section key={group.id} className="paper-group">
                <h3 className="paper-group-head">
                  <span>{t(group.labelKey)}</span>
                  <span className="paper-group-count">{presets.length}</span>
                </h3>
                <div className="paper-swatch-grid">
                  {presets.map((preset) => {
                    const isCustom = preset.id === "custom";
                    const hasImage = isCustom && Boolean(customImageUrl);
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        className={cn(
                          "paper-swatch",
                          isCustom && !hasImage && "paper-swatch-upload",
                        )}
                        aria-pressed={paper.preset === preset.id}
                        aria-label={t(preset.labelKey)}
                        title={t(preset.labelKey)}
                        onClick={() => choosePreset(preset.id)}
                      >
                        <span
                          className="paper-mini paper-surface"
                          data-paper={preset.id}
                          data-paper-tint={paper.tint}
                          data-paper-scope="full"
                          style={{
                            "--paper-strength": paper.strength + "%",
                            "--paper-gap-scale": 0.55,
                            "--paper-custom-url": hasImage
                              ? 'url("' + customImageUrl + '")'
                              : "none",
                          } as CSSProperties}
                          aria-hidden="true"
                        >
                          {isCustom && !hasImage ? (
                            <span className="paper-mini-upload">
                              <Upload size={15} aria-hidden="true" />
                            </span>
                          ) : null}
                        </span>
                        <span className="paper-swatch-name">
                          {t(preset.labelKey)}
                        </span>
                        {paper.preset === preset.id ? (
                          <span className="paper-swatch-check" aria-hidden="true">
                            <Check size={9} strokeWidth={2.6} />
                          </span>
                        ) : null}
                      </button>
                    );
                  })}
                </div>
              </section>
            );
          })}

          <div className="paper-panel-divider" />

          <div className="paper-field">
            <div className="paper-field-head">
              <span>{t("paper.tint")}</span>
              <span className="paper-field-value">
                {t(
                  PAPER_TINTS.find((tint) => tint.id === paper.tint)?.labelKey ??
                    "paper.tintAuto",
                )}
              </span>
            </div>
            <div className="paper-tint-row" role="group" aria-label={t("paper.tint")}>
              {PAPER_TINTS.map((tint) => (
                <button
                  key={tint.id}
                  type="button"
                  className="paper-tint-chip"
                  data-token={tint.id}
                  aria-label={t(tint.labelKey)}
                  title={t(tint.labelKey)}
                  aria-pressed={paper.tint === tint.id}
                  onClick={() => setPaper({ tint: tint.id })}
                >
                  {tint.id === "auto" ? "自" : null}
                </button>
              ))}
            </div>
          </div>

          <div className="paper-field">
            <div className="paper-field-head">
              <label htmlFor="paper-strength">{t("paper.strength")}</label>
              <span className="paper-field-value">{paper.strength}%</span>
            </div>
            <input
              id="paper-strength"
              className="paper-range"
              type="range"
              min={8}
              max={60}
              step={1}
              value={paper.strength}
              disabled={!canPattern}
              aria-label={t("paper.strength")}
              onChange={(event) =>
                setPaper({ strength: Number(event.currentTarget.value) })
              }
            />
            {!canPattern ? (
              <p className="paper-scope-hint">{t("paper.strengthHint")}</p>
            ) : null}
          </div>

          <div className="paper-field">
            <div className="paper-field-head">
              <span>{t("paper.gap")}</span>
            </div>
            <div
              className="paper-seg"
              role="group"
              aria-label={t("paper.gap")}
            >
              {GAP_OPTIONS.map((option) => (
                <button
                  key={option.value}
                  type="button"
                  className="paper-seg-btn"
                  aria-pressed={paper.gapScale === option.value}
                  disabled={!canPattern}
                  onClick={() => setPaper({ gapScale: option.value })}
                >
                  {t(option.labelKey)}
                </button>
              ))}
            </div>
          </div>

          <div className="paper-field">
            <div className="paper-field-head">
              <span>{t("paper.scope")}</span>
            </div>
            <div
              className="paper-seg"
              role="group"
              aria-label={t("paper.scope")}
            >
              <button
                type="button"
                className="paper-seg-btn"
                aria-pressed={paper.scope === "full"}
                onClick={() => setPaper({ scope: "full" })}
              >
                {t("paper.scopeFull")}
              </button>
              <button
                type="button"
                className="paper-seg-btn"
                aria-pressed={paper.scope === "sheet"}
                onClick={() => setPaper({ scope: "sheet" })}
              >
                {t("paper.scopeSheet")}
              </button>
            </div>
            <p className="paper-scope-hint">
              {paper.scope === "sheet"
                ? t("paper.scopeSheetHint")
                : t("paper.scopeFullHint")}
            </p>
          </div>

          <div className="paper-field">
            <div className="paper-field-head">
              <span>{t("paper.custom")}</span>
              {paper.image ? (
                <button
                  type="button"
                  className="paper-link-btn"
                  onClick={removeImage}
                >
                  {t("paper.removeImage")}
                </button>
              ) : null}
            </div>
            <input
              ref={fileRef}
              className="hidden"
              type="file"
              accept="image/png,image/jpeg,image/webp,image/gif"
              aria-label={t("paper.upload")}
              onChange={(event) => void handleFile(event.currentTarget.files?.[0])}
            />
            <div className="paper-upload-actions">
              <button
                type="button"
                className="paper-panel-btn ghost"
                disabled={busy}
                onClick={() => fileRef.current?.click()}
              >
                <Upload size={13} aria-hidden="true" />
                {busy
                  ? t("paper.uploading")
                  : paper.image
                    ? t("paper.changeImage")
                    : t("paper.upload")}
              </button>
            </div>
            <p className="paper-upload-hint">{t("paper.uploadHint")}</p>
          </div>
        </div>

        <footer className="paper-panel-foot">
          <button
            type="button"
            className="paper-panel-btn ghost"
            onClick={handleCancel}
          >
            {t("paper.cancel")}
          </button>
          <button
            type="button"
            className="paper-panel-btn primary"
            onClick={onClose}
          >
            {t("paper.done")}
          </button>
        </footer>
      </aside>
    </>
  );
}

