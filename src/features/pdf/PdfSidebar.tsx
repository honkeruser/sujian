import {
  Check,
  Highlighter,
  Info,
  MapPin,
  Pencil,
  StickyNote,
  Trash2,
  X,
} from "lucide-react";
import { formatTimestamp } from "../../lib/format";
import { t } from "../../locales/zh-CN";
import type { CSSProperties } from "react";
import type { PdfSidebarStats } from "./pdf-annotation-view";
import { entryHasText } from "./pdf-annotation-view";
import {
  PDF_MARKUP_STROKE,
  PDF_NOTE_COLOR,
  type PdfSidebarEntry,
  type PdfSidebarFilter,
} from "./pdf-model";

export type { PdfSidebarFilter } from "./pdf-model";

interface PdfSidebarProps {
  entries: PdfSidebarEntry[];
  numbers: Map<string, number>;
  stats: PdfSidebarStats;
  activePage: number;
  filter: PdfSidebarFilter;
  showPure: boolean;
  hoverId: string | null;
  onFilter: (filter: PdfSidebarFilter) => void;
  onTogglePure: (showPure: boolean) => void;
  onHover: (id: string | null) => void;
  onLocate: (entry: PdfSidebarEntry) => void;
  onDelete: (entry: PdfSidebarEntry) => void;
  onToggleResolved: (entry: PdfSidebarEntry) => void;
  onOpenNote: (noteId: string, page: number) => void;
  onClose: () => void;
}

const FILTERS: { id: PdfSidebarFilter; label: string }[] = [
  { id: "all", label: t("pdf.filterAll") },
  { id: "ink", label: t("pdf.filterInk") },
  { id: "markup", label: t("pdf.filterMarkup") },
  { id: "note", label: t("pdf.filterNote") },
];

function cardNumberStyle(entry: PdfSidebarEntry): CSSProperties | undefined {
  const color =
    entry.kind === "markup" && entry.color
      ? PDF_MARKUP_STROKE[entry.color]
      : entry.kind === "note"
        ? PDF_NOTE_COLOR
        : null;
  if (!color) {
    return undefined;
  }
  return {
    background: "color-mix(in srgb, " + color + " 9%, var(--surface))",
    borderColor: "color-mix(in srgb, " + color + " 42%, transparent)",
    color,
  };
}

function entryIcon(entry: PdfSidebarEntry) {
  if (entry.kind === "ink") {
    return <Pencil size={13} aria-hidden="true" />;
  }
  if (entry.kind === "note") {
    return <StickyNote size={13} aria-hidden="true" />;
  }
  return <Highlighter size={13} aria-hidden="true" />;
}

export function PdfSidebar({
  entries,
  numbers,
  stats,
  activePage,
  filter,
  showPure,
  hoverId,
  onFilter,
  onTogglePure,
  onHover,
  onLocate,
  onDelete,
  onToggleResolved,
  onOpenNote,
  onClose,
}: PdfSidebarProps) {
  const empty = stats.total === 0;
  const pureHidden =
    !showPure &&
    entries.length === 0 &&
    (filter === "ink" || filter === "markup") &&
    stats.withText > 0;
  const countFor = (id: PdfSidebarFilter): number => {
    if (id === "all") {
      return stats.withText + (showPure ? stats.pure : 0);
    }
    if (id === "ink") {
      return showPure ? stats.ink : 0;
    }
    if (id === "markup") {
      return stats.textMarkup + (showPure ? stats.pureMarkup : 0);
    }
    return stats.textNotes;
  };

  return (
    <aside className="sujian-pdf-sidebar" aria-label={t("pdf.annotations")}>
      <header className="sujian-pdf-sidebar-head">
        <div>
          <h2>
            {t("pdf.annotations")}
            <span className="sujian-pdf-sidebar-total">{entries.length}</span>
          </h2>
          <p>
            {showPure
              ? t("pdf.sidebarSubtitleAll")
                  .replace("{total}", String(stats.total))
                  .replace("{withText}", String(stats.withText))
              : t("pdf.sidebarSubtitle")
                  .replace("{withText}", String(stats.withText))
                  .replace("{pure}", String(stats.pure))}
          </p>
        </div>
        <button
          type="button"
          className="sujian-pdf-icon-button"
          title={t("common.close")}
          onClick={onClose}
        >
          <X size={16} />
        </button>
      </header>

      <div className="sujian-pdf-sidebar-tabs" role="tablist">
        {FILTERS.map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={filter === item.id}
            className={"sujian-pdf-sidebar-tab" + (filter === item.id ? " is-active" : "")}
            onClick={() => onFilter(item.id)}
          >
            {item.label}
            <span className="sujian-pdf-sidebar-tab-count">{countFor(item.id)}</span>
          </button>
        ))}
      </div>

      <button
        type="button"
        role="switch"
        aria-checked={showPure}
        className={"sujian-pdf-pure-toggle" + (showPure ? " is-on" : "")}
        onClick={() => onTogglePure(!showPure)}
      >
        <span className="sujian-pdf-pure-copy">
          {t("pdf.showPure")}
          <b>{stats.pure}</b>
        </span>
        <span className="sujian-pdf-switch" aria-hidden="true">
          <span />
        </span>
      </button>

      <div className="sujian-pdf-sidebar-list">
        {empty ? <p className="sujian-pdf-sidebar-empty">{t("pdf.emptyAnnotations")}</p> : null}
        {!empty && entries.length === 0 ? (
          <p className="sujian-pdf-sidebar-empty">
            {pureHidden ? t("pdf.sidebarPureHidden") : t("pdf.emptyFilter")}
          </p>
        ) : null}
        {entries.map((entry, index) => {
          const pure = !entryHasText(entry);
          const number = numbers.get(entry.id) ?? index + 1;
          return (
            <article
              key={entry.id}
              className={
                "sujian-pdf-card" +
                (pure ? " is-pure" : "") +
                (entry.resolved ? " is-resolved" : "") +
                (entry.page === activePage ? " is-current" : "") +
                (hoverId === entry.id ? " is-linked" : "")
              }
              data-pdf-card={entry.id}
              onMouseEnter={() => onHover(entry.id)}
              onMouseLeave={() => onHover(null)}
              onFocus={() => onHover(entry.id)}
              onBlur={() => onHover(null)}
            >
              <span
                className={"sujian-pdf-card-num kind-" + entry.kind}
                data-pdf-card-num={entry.id}
                style={cardNumberStyle(entry)}
                aria-hidden="true"
              >
                {number}
              </span>
              <button
                type="button"
                className="sujian-pdf-card-main"
                title={t("pdf.locate")}
                onClick={() => {
                  if (entry.kind === "note") {
                    onOpenNote(entry.id, entry.page);
                  } else {
                    onLocate(entry);
                  }
                }}
              >
                <span className="sujian-pdf-card-meta">
                  <span className={"sujian-pdf-card-kind kind-" + entry.kind}>
                    {entryIcon(entry)}
                    {entry.kind === "ink" ? t("pdf.inkGroup") : entry.title}
                  </span>
                  <span className="sujian-pdf-card-page">P{entry.page}</span>
                  {entry.createdAt ? (
                    <span className="sujian-pdf-card-time">
                      {formatTimestamp(entry.createdAt)}
                    </span>
                  ) : null}
                </span>
                {entry.kind === "ink" ? (
                  <span className="sujian-pdf-card-text">
                    {t("pdf.inkStrokes").replace("{count}", String(entry.count))}
                  </span>
                ) : (
                  <span className="sujian-pdf-card-text">
                    {entry.text || t("pdf.noText")}
                  </span>
                )}
              </button>
              <div className="sujian-pdf-card-actions">
                {entry.kind !== "ink" ? (
                  <button
                    type="button"
                    className={"sujian-pdf-card-action" + (entry.resolved ? " is-on" : "")}
                    title={entry.resolved ? t("pdf.unresolve") : t("pdf.resolve")}
                    onClick={() => onToggleResolved(entry)}
                  >
                    <Check size={13} />
                  </button>
                ) : (
                  <span className="sujian-pdf-card-locate" aria-hidden="true">
                    <MapPin size={12} />
                  </span>
                )}
                <button
                  type="button"
                  className="sujian-pdf-card-action is-danger"
                  title={entry.kind === "ink" ? t("pdf.clearInk") : t("pdf.delete")}
                  onClick={() => onDelete(entry)}
                >
                  <Trash2 size={13} />
                </button>
              </div>
            </article>
          );
        })}
      </div>

      <footer className="sujian-pdf-sidebar-foot">
        <Info size={12} aria-hidden="true" />
        {t("pdf.sidebarTextOnly")}
      </footer>
    </aside>
  );
}
