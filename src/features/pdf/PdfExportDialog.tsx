import {
  Check,
  Download,
  FileText,
  Info,
  Layers,
  List,
  Loader2,
  X,
} from "lucide-react";
import { t } from "../../locales/zh-CN";
import type { PdfExportMode, PdfExportRange } from "../export/pdf-export";
import { pageAnchorY } from "./pdf-annotation-view";
import {
  PDF_MARKUP_FILL,
  PDF_MARKUP_STROKE,
  type PdfAnnotationPages,
  type PdfSidebarEntry,
} from "./pdf-model";

interface PdfExportDialogProps {
  mode: PdfExportMode;
  range: PdfExportRange;
  margin: boolean;
  summary: boolean;
  pageCount: number;
  activePage: number;
  pages: PdfAnnotationPages;
  entries: PdfSidebarEntry[];
  fileName: string;
  exporting: boolean;
  onMode: (mode: PdfExportMode) => void;
  onRange: (range: PdfExportRange) => void;
  onMargin: (margin: boolean) => void;
  onSummary: (summary: boolean) => void;
  onCancel: () => void;
  onConfirm: () => void;
  onExportMarkdown: () => void;
  onCopyMarkdown: () => void;
}

const MODES: {
  id: PdfExportMode;
  label: string;
  hint: string;
  icon: typeof FileText;
}[] = [
  {
    id: "original",
    label: t("pdf.exportOriginal"),
    hint: t("pdf.exportOriginalHint"),
    icon: FileText,
  },
  {
    id: "combined",
    label: t("pdf.exportCombined"),
    hint: t("pdf.exportCombinedHint"),
    icon: Layers,
  },
  {
    id: "notes",
    label: t("pdf.exportNotes"),
    hint: t("pdf.exportNotesHint"),
    icon: List,
  },
];

function previewMeta(mode: PdfExportMode, pageCount: number, activePage: number, count: number): string {
  if (mode === "original") {
    return t("pdf.exportPreviewMetaOriginal")
      .replace("{page}", String(activePage))
      .replace("{count}", String(pageCount));
  }
  if (mode === "combined") {
    return t("pdf.exportPreviewMetaCombined")
      .replace("{page}", String(activePage))
      .replace("{count}", String(pageCount));
  }
  return t("pdf.exportPreviewMetaNotes").replace("{count}", String(count));
}

function previewCaption(mode: PdfExportMode, margin: boolean): string {
  if (mode === "original") {
    return t("pdf.exportPreviewCaptionOriginal");
  }
  if (mode === "notes") {
    return t("pdf.exportPreviewCaptionNotes");
  }
  return margin
    ? t("pdf.exportPreviewCaptionCombined")
    : t("pdf.exportPreviewCaptionCombinedNoMargin");
}

function pageCards(
  entries: PdfSidebarEntry[],
  page: number,
  numbers: Map<string, number>,
): { entry: PdfSidebarEntry; number: number }[] {
  return entries
    .filter((entry) => entry.page === page)
    .map((entry) => ({ entry, number: numbers.get(entry.id) ?? 1 }));
}

function PreviewSheet({
  mode,
  margin,
  pages,
  entries,
  numbers,
  activePage,
}: {
  mode: PdfExportMode;
  margin: boolean;
  pages: PdfAnnotationPages;
  entries: PdfSidebarEntry[];
  numbers: Map<string, number>;
  activePage: number;
}) {
  if (mode === "notes") {
    const cards = entries.slice(0, 5);
    return (
      <div className="sujian-pdf-export-sheet is-summary">
        <header>
          <b>PDF 批注摘要</b>
          <span>{entries.length} 条文字批注</span>
        </header>
        <div className="sujian-pdf-export-summary-list">
          {cards.map((entry, index) => (
            <div key={entry.id} className="sujian-pdf-export-summary-card">
              <span className="sujian-pdf-export-summary-num">
                {numbers.get(entry.id) ?? index + 1}
              </span>
              <div>
                <b>{entry.kind === "note" ? t("pdf.kind.note") : entry.title}</b>
                <small>第 {entry.page} 页</small>
                <p>{entry.text}</p>
              </div>
            </div>
          ))}
        </div>
        {entries.length > cards.length ? (
          <span className="sujian-pdf-export-more">还有 {entries.length - cards.length} 条</span>
        ) : null}
      </div>
    );
  }

  const cards = pageCards(entries, activePage, numbers);
  return (
    <div className={"sujian-pdf-export-sheet" + (mode === "combined" && margin ? " is-wide" : "")}>
      <div className="sujian-pdf-export-page">
        <div className="sujian-pdf-export-page-head">
          <span>素笺 · PDF 批注</span>
          <span>PRD-2026-014</span>
        </div>
        <div className="sujian-pdf-export-page-title" />
        <div className="sujian-pdf-export-page-sub" />
        <div className="sujian-pdf-export-lines">
          {Array.from({ length: 11 }, (_, index) => (
            <i key={index} />
          ))}
        </div>
        {mode === "combined"
          ? cards.map(({ entry, number }) => {
              const anchor = pageAnchorY(entry, pages);
              const notePage = pages[String(entry.page)];
              const note = notePage?.notes.find((item) => item.id === entry.id);
              if (entry.kind === "note") {
                return (
                  <span
                    key={entry.id}
                    className="sujian-pdf-export-pin"
                    style={{
                      left: (note?.x ?? 0.86) * 100 + "%",
                      top: anchor * 100 + "%",
                      background: PDF_MARKUP_FILL.yellow,
                    }}
                  >
                    {number}
                  </span>
                );
              }
              return (
                <span
                  key={entry.id}
                  className={"sujian-pdf-export-markup is-" + entry.kind}
                  style={{
                    top: anchor * 100 + "%",
                    borderColor: entry.color
                      ? PDF_MARKUP_STROKE[entry.color]
                      : PDF_MARKUP_STROKE.yellow,
                    background: entry.kind === "markup" && entry.color
                      ? PDF_MARKUP_FILL[entry.color]
                      : "transparent",
                  }}
                />
              );
            })
          : null}
      </div>
      {mode === "combined" && margin ? (
        <>
          <div className="sujian-pdf-export-gutter">
            {cards.slice(0, 4).map(({ entry, number }) => (
              <div key={entry.id} className="sujian-pdf-export-card">
                <span className="sujian-pdf-export-card-num">{number}</span>
                <div>
                  <b>{entry.kind === "note" ? t("pdf.kind.note") : entry.title}</b>
                  <small>P{entry.page}</small>
                  <p>{entry.text || t("pdf.noText")}</p>
                </div>
              </div>
            ))}
            {cards.length > 4 ? (
              <span className="sujian-pdf-export-more">还有 {cards.length - 4} 条</span>
            ) : null}
          </div>
          <svg
            className="sujian-pdf-export-leaders"
            viewBox="0 0 100 100"
            preserveAspectRatio="none"
            aria-hidden="true"
          >
            {cards.slice(0, 4).map(({ entry }, index) => {
              const anchor = pageAnchorY(entry, pages) * 100;
              const cardY = 16 + index * 20;
              return (
                <path
                  key={entry.id}
                  d={
                    "M 68 " +
                    anchor +
                    " C 70 " +
                    anchor +
                    ", 71 " +
                    cardY +
                    ", 73 " +
                    cardY
                  }
                  fill="none"
                  stroke={PDF_MARKUP_STROKE[entry.color ?? "yellow"]}
                  strokeWidth="0.45"
                  opacity="0.65"
                />
              );
            })}
          </svg>
        </>
      ) : null}
    </div>
  );
}

export function PdfExportDialog({
  mode,
  range,
  margin,
  summary,
  pageCount,
  activePage,
  pages,
  entries,
  fileName,
  exporting,
  onMode,
  onRange,
  onMargin,
  onSummary,
  onCancel,
  onConfirm,
  onExportMarkdown,
  onCopyMarkdown,
}: PdfExportDialogProps) {
  const selectedEntries =
    range === "current" ? entries.filter((entry) => entry.page === activePage) : entries;
  const numbers = new Map(
    selectedEntries.map((entry, index) => [entry.id, index + 1]),
  );
  return (
    <div
      className="sujian-pdf-export-mask"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) {
          onCancel();
        }
      }}
    >
      <div
        className="sujian-pdf-export-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="pdf-export-title"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <header className="sujian-pdf-export-head">
          <div>
            <span className="sujian-pdf-export-kicker">{t("pdf.exportDialogKicker")}</span>
            <h2 id="pdf-export-title">{t("pdf.exportDialogTitle")}</h2>
          </div>
          <button type="button" className="sujian-pdf-icon-button" onClick={onCancel}>
            <X size={16} />
          </button>
        </header>

        <div className="sujian-pdf-export-body">
          <div className="sujian-pdf-export-options">
            <p className="sujian-pdf-export-label">{t("pdf.exportContent")}</p>
            <div className="sujian-pdf-export-modes" role="radiogroup">
              {MODES.map((item) => {
                const Icon = item.icon;
                const active = mode === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    className={"sujian-pdf-export-mode" + (active ? " is-active" : "")}
                    onClick={() => onMode(item.id)}
                  >
                    <span className="sujian-pdf-export-mode-icon">
                      <Icon size={16} />
                    </span>
                    <span className="sujian-pdf-export-mode-copy">
                      <b>{item.label}</b>
                      <small>{item.hint}</small>
                    </span>
                    {item.id === "combined" ? (
                      <span className="sujian-pdf-export-tag">{t("pdf.exportRecommended")}</span>
                    ) : null}
                    <span className="sujian-pdf-export-check" aria-hidden="true">
                      {active ? <Check size={12} /> : null}
                    </span>
                  </button>
                );
              })}
            </div>

            {mode === "combined" ? (
              <div className="sujian-pdf-export-sub">
                <label className="sujian-pdf-export-checkrow">
                  <input
                    type="checkbox"
                    checked={margin}
                    onChange={(event) => onMargin(event.currentTarget.checked)}
                  />
                  <span>
                    <b>{t("pdf.exportMargin")}</b>
                    <small>{t("pdf.exportMarginHint")}</small>
                  </span>
                </label>
                <label className="sujian-pdf-export-checkrow">
                  <input
                    type="checkbox"
                    checked={summary}
                    onChange={(event) => onSummary(event.currentTarget.checked)}
                  />
                  <span>
                    <b>{t("pdf.exportSummaryPage")}</b>
                    <small>{t("pdf.exportSummaryPageHint")}</small>
                  </span>
                </label>
              </div>
            ) : null}

            <div className="sujian-pdf-export-range">
              <label htmlFor="pdf-export-range">{t("pdf.exportRange")}</label>
              <select
                id="pdf-export-range"
                value={range}
                onChange={(event) => onRange(event.currentTarget.value as PdfExportRange)}
              >
                <option value="all">
                  {t("pdf.exportRangeAll").replace("{count}", String(pageCount))}
                </option>
                <option value="current">
                  {t("pdf.exportRangeCurrent").replace("{page}", String(activePage))}
                </option>
              </select>
            </div>

            <p className="sujian-pdf-export-note">
              <Info size={13} />
              {t("pdf.exportNote")}
            </p>

            <div className="sujian-pdf-export-extra">
              <button type="button" onClick={onExportMarkdown}>
                {t("pdf.exportMarkdown")}
              </button>
              <button type="button" onClick={onCopyMarkdown}>
                {t("pdf.copyMarkdown")}
              </button>
            </div>
          </div>

          <div className="sujian-pdf-export-preview">
            <div className="sujian-pdf-export-preview-head">
              <span>{t("pdf.exportPreview")}</span>
              <span>{previewMeta(mode, pageCount, activePage, selectedEntries.length)}</span>
            </div>
            <PreviewSheet
              mode={mode}
              margin={margin}
              pages={pages}
              entries={selectedEntries}
              numbers={numbers}
              activePage={activePage}
            />
            <p className="sujian-pdf-export-caption">{previewCaption(mode, margin)}</p>
          </div>
        </div>

        <footer className="sujian-pdf-export-foot">
          <span className="sujian-pdf-export-file">
            <FileText size={14} />
            {fileName}
          </span>
          <div className="sujian-pdf-export-actions">
            <button type="button" className="sujian-pdf-secondary" onClick={onCancel}>
              {t("pdf.exportCancel")}
            </button>
            <button
              type="button"
              className="sujian-pdf-primary"
              disabled={exporting}
              onClick={onConfirm}
            >
              {exporting ? <Loader2 size={14} className="sujian-pdf-spin" /> : <Download size={14} />}
              {exporting ? t("pdf.exporting") : t("pdf.exportConfirm")}
            </button>
          </div>
        </footer>
      </div>
    </div>
  );
}
