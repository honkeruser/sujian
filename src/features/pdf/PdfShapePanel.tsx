import { ArrowUp, Copy, Info, Trash2, X } from "lucide-react";

import { t, type MessageKey } from "../../locales/zh-CN";
import {
  INK_COLORS,
  type InkColor,
  type InkShape,
  type InkShapeCap,
  type InkShapeDash,
  type InkShapeFill,
  type InkShapeKind,
  type InkShapeStyle,
} from "../../blocks/ink/ink-model";
import { isOpenShapeKind, supportsShapeDouble } from "../../blocks/ink/ink-shape";
import {
  PDF_SHAPE_GROUPS,
  PDF_SHAPE_PRESETS,
  type PdfShapePreset,
} from "./pdf-shape-catalog";
import { PdfShapeIcon } from "./PdfShapeIcon";

interface PdfShapePanelProps {
  selectedShape: InkShape | null;
  panelPreset: PdfShapePreset;
  panelStyle: InkShapeStyle;
  shapeKind: InkShapeKind;
  shapePresetId: string;
  activeColor: string;
  activeSizeLevel: number;
  selectedSizeLabel: string;
  styleTarget: string;
  onClose: () => void;
  onSelectPreset: (id: string) => void;
  onColor: (color: InkColor) => void;
  onSize: (level: number) => void;
  onStyle: (patch: Partial<InkShapeStyle>) => void;
  onDuplicate: () => void;
  onFront: () => void;
  onDelete: () => void;
}

const DASH_OPTIONS: [InkShapeDash, MessageKey][] = [
  ["solid", "pdf.shapeSolid"],
  ["dashed", "pdf.shapeDashed"],
  ["dotted", "pdf.shapeDotted"],
];

const FILL_OPTIONS: [InkShapeFill, MessageKey][] = [
  ["none", "pdf.shapeFillNone"],
  ["soft", "pdf.shapeFillSoft"],
  ["hatch", "pdf.shapeFillHatch"],
];

const CAP_OPTIONS: [InkShapeCap, MessageKey][] = [
  ["none", "pdf.shapeCapNone"],
  ["arrow", "pdf.shapeCapArrow"],
  ["open", "pdf.shapeCapOpen"],
  ["dot", "pdf.shapeCapDot"],
];

export function PdfShapePanel({
  selectedShape,
  panelPreset,
  panelStyle,
  shapeKind,
  shapePresetId,
  activeColor,
  activeSizeLevel,
  selectedSizeLabel,
  styleTarget,
  onClose,
  onSelectPreset,
  onColor,
  onSize,
  onStyle,
  onDuplicate,
  onFront,
  onDelete,
}: PdfShapePanelProps) {
  return (
    <aside className="sujian-pdf-shape-panel" aria-label={t("pdf.shapeLibrary")}>
      <header className="sujian-pdf-shape-panel-head">
        <div>
          <span className="sujian-pdf-shape-panel-kicker">SHAPE LIBRARY</span>
          <h2>
            {t("pdf.shapeLibrary")}
            <span className="sujian-pdf-shape-count">{PDF_SHAPE_PRESETS.length}</span>
          </h2>
        </div>
        <button
          type="button"
          className="sujian-pdf-icon-button"
          title={t("pdf.shapeCloseLibrary")}
          onClick={onClose}
        >
          <X size={14} />
        </button>
      </header>

      <div className="sujian-pdf-shape-panel-scroll">
        <div className="sujian-pdf-shape-panel-tip">
          <Info size={12} />
          <span>{t("pdf.shapeTip")}</span>
        </div>

        <div className="sujian-pdf-shape-catalog">
          {PDF_SHAPE_GROUPS.map((group) => (
            <section key={group.id} className="sujian-pdf-shape-catalog-group">
              <h3>{group.label}</h3>
              <div className="sujian-pdf-shape-catalog-grid">
                {group.items.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    className={
                      "sujian-pdf-shape-card" +
                      (shapePresetId === preset.id ? " is-active" : "")
                    }
                    title={preset.label}
                    onClick={() => onSelectPreset(preset.id)}
                  >
                    <PdfShapeIcon id={preset.icon} width={30} height={24} />
                    <span>{preset.label}</span>
                  </button>
                ))}
              </div>
            </section>
          ))}
        </div>

        <section className="sujian-pdf-shape-style-panel">
          <div className="sujian-pdf-shape-section-head">
            <h3>{t("pdf.shapeStyle")}</h3>
            <span>{styleTarget}</span>
          </div>

          <div className="sujian-pdf-shape-field">
            <label>{t("pdf.shapeColor")}</label>
            <div className="sujian-pdf-shape-swatches">
              {INK_COLORS.map((ink) => (
                <button
                  key={ink.id}
                  type="button"
                  className={"sujian-pdf-swatch" + (activeColor === ink.id ? " is-active" : "")}
                  title={ink.id}
                  style={{ background: "var(" + ink.cssVar + ")" }}
                  onClick={() => onColor(ink.id)}
                />
              ))}
            </div>
          </div>

          <div className="sujian-pdf-shape-field">
            <label>{t("pdf.shapeStroke")}</label>
            <div className="sujian-pdf-segmented">
              {[0, 1, 2].map((level) => (
                <button
                  key={level}
                  type="button"
                  className={activeSizeLevel === level ? "is-active" : ""}
                  onClick={() => onSize(level)}
                >
                  {["细", "中", "粗"][level]}
                </button>
              ))}
            </div>
          </div>

          <div className="sujian-pdf-shape-field">
            <label>{t("pdf.shapeDash")}</label>
            <div className="sujian-pdf-segmented">
              {DASH_OPTIONS.map(([id, key]) => (
                <button
                  key={id}
                  type="button"
                  className={panelStyle.dash === id ? "is-active" : ""}
                  onClick={() => onStyle({ dash: id })}
                >
                  {t(key)}
                </button>
              ))}
            </div>
          </div>

          {supportsShapeDouble(shapeKind) ? (
            <div className="sujian-pdf-shape-field sujian-pdf-shape-field-inline">
              <label htmlFor="sujian-pdf-shape-double">{t("pdf.shapeDouble")}</label>
              <button
                id="sujian-pdf-shape-double"
                type="button"
                role="switch"
                aria-checked={panelStyle.double}
                className={"sujian-pdf-shape-switch" + (panelStyle.double ? " is-on" : "")}
                onClick={() => onStyle({ double: !panelStyle.double })}
              >
                <span />
              </button>
            </div>
          ) : null}

          {!isOpenShapeKind(shapeKind) ? (
            <div className="sujian-pdf-shape-field">
              <label>{t("pdf.shapeFill")}</label>
              <div className="sujian-pdf-segmented">
                {FILL_OPTIONS.map(([id, key]) => (
                  <button
                    key={id}
                    type="button"
                    className={panelStyle.fill === id ? "is-active" : ""}
                    disabled={shapeKind === "highlight-box" && id !== "soft"}
                    onClick={() => onStyle({ fill: id })}
                  >
                    {t(key)}
                  </button>
                ))}
              </div>
            </div>
          ) : null}

          {isOpenShapeKind(shapeKind) ? (
            <div className="sujian-pdf-shape-field">
              <label>{t("pdf.shapeCaps")}</label>
              <div className="sujian-pdf-shape-cap-row">
                <span>{t("pdf.shapeStartCap")}</span>
                <select
                  aria-label={t("pdf.shapeStartCap")}
                  value={panelStyle.startCap ?? "none"}
                  onChange={(event) =>
                    onStyle({ startCap: event.currentTarget.value as InkShapeCap })
                  }
                >
                  {CAP_OPTIONS.map(([id, key]) => (
                    <option key={id} value={id}>
                      {t(key)}
                    </option>
                  ))}
                </select>
                <span>{t("pdf.shapeEndCap")}</span>
                <select
                  aria-label={t("pdf.shapeEndCap")}
                  value={panelStyle.endCap ?? "none"}
                  onChange={(event) =>
                    onStyle({ endCap: event.currentTarget.value as InkShapeCap })
                  }
                >
                  {CAP_OPTIONS.map(([id, key]) => (
                    <option key={id} value={id}>
                      {t(key)}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          ) : null}

          {shapeKind === "round-rect" ? (
            <div className="sujian-pdf-shape-field">
              <label>
                {t("pdf.shapeRadius")} <b>{Math.round(panelStyle.radius)}</b>
              </label>
              <input
                type="range"
                min={2}
                max={40}
                value={panelStyle.radius}
                onChange={(event) => onStyle({ radius: Number(event.currentTarget.value) })}
              />
            </div>
          ) : null}

          {shapeKind === "callout" ? (
            <div className="sujian-pdf-shape-field">
              <label>{t("pdf.shapeText")}</label>
              <input
                type="text"
                value={panelStyle.text ?? ""}
                placeholder={t("pdf.shapeTextPlaceholder")}
                maxLength={80}
                onChange={(event) => onStyle({ text: event.currentTarget.value })}
              />
            </div>
          ) : null}
        </section>

        {selectedShape ? (
          <section className="sujian-pdf-shape-selection-panel">
            <div className="sujian-pdf-shape-section-head">
              <h3>{t("pdf.shapeSelected")}</h3>
              <span>{panelPreset.label}</span>
            </div>
            <div className="sujian-pdf-shape-selection-card">
              <span className="sujian-pdf-shape-selection-preview">
                <PdfShapeIcon id={panelPreset.icon} width={30} height={24} />
              </span>
              <span className="sujian-pdf-shape-selection-meta">
                <b>{panelPreset.label}</b>
                <span>{selectedSizeLabel || selectedShape.size.toFixed(1) + " ‰"}</span>
              </span>
            </div>
            <div className="sujian-pdf-shape-selection-actions">
              <button type="button" onClick={onDuplicate} title={t("pdf.shapeDuplicate")}>
                <Copy size={12} />
                {t("pdf.shapeDuplicate")}
              </button>
              <button type="button" onClick={onFront} title={t("pdf.shapeFront")}>
                <ArrowUp size={12} />
                {t("pdf.shapeFront")}
              </button>
              <button
                type="button"
                className="is-danger"
                onClick={onDelete}
                title={t("pdf.shapeDelete")}
              >
                <Trash2 size={12} />
                {t("pdf.shapeDelete")}
              </button>
            </div>
          </section>
        ) : null}
      </div>

      <footer className="sujian-pdf-shape-panel-foot">
        <span>V 选择</span>
        <span>S 形状</span>
        <span>方向键微调</span>
      </footer>
    </aside>
  );
}

