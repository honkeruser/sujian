import {
  Check,
  Highlighter,
  MapPin,
  Pencil,
  StickyNote,
  Trash2,
  X,
} from "lucide-react";
import { formatTimestamp } from "../../lib/format";
import { t } from "../../locales/zh-CN";
import {
  countAnnotations,
  sidebarEntries,
  type PdfAnnotationPages,
  type PdfSidebarEntry,
} from "./pdf-model";

export type PdfSidebarFilter = "all" | "ink" | "markup" | "note";

interface PdfSidebarProps {
  pages: PdfAnnotationPages;
  activePage: number;
  filter: PdfSidebarFilter;
  onFilter: (filter: PdfSidebarFilter) => void;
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
  pages,
  activePage,
  filter,
  onFilter,
  onLocate,
  onDelete,
  onToggleResolved,
  onOpenNote,
  onClose,
}: PdfSidebarProps) {
  const counts = countAnnotations(pages);
  const entries = sidebarEntries(pages).filter(
    (entry) => filter === "all" || entry.kind === filter,
  );
  const empty = counts.ink + counts.markup + counts.notes === 0;

  return (
    <aside className="sujian-pdf-sidebar" aria-label={t("pdf.annotations")}>
      <header className="sujian-pdf-sidebar-head">
        <div>
          <h2>{t("pdf.annotations")}</h2>
          <p>
            {t("pdf.counts")
              .replace("{ink}", String(counts.ink))
              .replace("{markup}", String(counts.markup))
              .replace("{notes}", String(counts.notes))}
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
          </button>
        ))}
      </div>

      <div className="sujian-pdf-sidebar-list">
        {empty ? <p className="sujian-pdf-sidebar-empty">{t("pdf.emptyAnnotations")}</p> : null}
        {!empty && entries.length === 0 ? (
          <p className="sujian-pdf-sidebar-empty">这一类还没有批注。</p>
        ) : null}
        {entries.map((entry) => (
          <article
            key={entry.id}
            className={
              "sujian-pdf-card" +
              (entry.resolved ? " is-resolved" : "") +
              (entry.page === activePage ? " is-current" : "")
            }
          >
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
                <span className="sujian-pdf-card-text">{entry.text || "（无文字）"}</span>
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
        ))}
      </div>
    </aside>
  );
}

